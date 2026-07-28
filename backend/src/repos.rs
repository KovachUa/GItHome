use crate::auth::get_auth_user;
use crate::AppState;
use axum::{
    extract::{State, Path as AxumPath, Query},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use chrono::{DateTime, Utc};
use tracing::{info, error};
use sqlx::Row;
use std::process::Command;
use std::path::Path;
use axum::body::Bytes;
use tokio::process::Command as TokioCommand;
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use std::net::{IpAddr, ToSocketAddrs};
use url::Url;

fn is_safe_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ipv4) => {
            !ipv4.is_private() && 
            !ipv4.is_loopback() && 
            !ipv4.is_link_local() &&
            !ipv4.is_broadcast() &&
            !ipv4.is_documentation() &&
            !ipv4.is_unspecified()
        },
        IpAddr::V6(ipv6) => {
            if let Some(ipv4) = ipv6.to_ipv4() {
                return is_safe_ip(IpAddr::V4(ipv4));
            }
            // fallback explicit check for mapped ipv4 just in case to_ipv4 doesn't catch it
            let segs = ipv6.segments();
            if segs[0] == 0 && segs[1] == 0 && segs[2] == 0 && segs[3] == 0 && segs[4] == 0 && segs[5] == 0xffff {
                let bytes = ipv6.octets();
                let ipv4 = std::net::Ipv4Addr::new(bytes[12], bytes[13], bytes[14], bytes[15]);
                return is_safe_ip(IpAddr::V4(ipv4));
            }

            !ipv6.is_loopback() &&
            !ipv6.is_unspecified() &&
            !ipv6.is_multicast() &&
            (ipv6.segments()[0] & 0xfe00) != 0xfc00 && // Unique Local Address
            (ipv6.segments()[0] & 0xffc0) != 0xfe80    // Link-Local Unicast
        }
    }
}

fn validate_mirror_url(url_str: &str) -> Result<(), &'static str> {
    let url = Url::parse(url_str).map_err(|_| "Invalid URL format")?;
    
    if url.scheme() != "http" && url.scheme() != "https" && url.scheme() != "git" {
        return Err("Invalid scheme. Must be http, https, or git");
    }

    let host_str = url.host_str().ok_or("URL must have a host")?;
    let port = url.port_or_known_default().unwrap_or(80);
    
    // Resolve the host to IP addresses
    let addrs = format!("{}:{}", host_str, port)
        .to_socket_addrs()
        .map_err(|_| "Failed to resolve host")?;

    for addr in addrs {
        if !is_safe_ip(addr.ip()) {
            return Err("SSRF prevented: resolved to a forbidden internal/private IP address");
        }
    }
    
    Ok(())
}

#[derive(Deserialize)]
pub struct CreateRepoRequest {
    pub name: String,
    pub description: Option<String>,
    pub is_private: Option<bool>,
    pub mirror_url: Option<String>,
    pub init_readme: Option<bool>,
    pub license: Option<String>,
}

#[derive(Serialize)]
pub struct RepoResponse {
    pub id: Uuid,
    pub name: String,
    pub description: Option<String>,
    pub is_private: bool,
    pub is_mirror: bool,
    pub clone_url_ssh: String,
    pub clone_url_http: String,
    pub created_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}


pub async fn create_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateRepoRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    // 1. Authenticate user
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    // 2. Validate repository name
    let name = payload.name.trim();
    if name.len() < 1 || name.len() > 100 {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Repository name must be between 1 and 100 characters" }))));
    }
    if !name.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Repository name can only contain letters, numbers, underscores, and hyphens" }))));
    }

    let is_private = payload.is_private.unwrap_or(true);

    // 3. Check if repo name exists in DB for this user
    let repo_exists = sqlx::query(
        "SELECT 1 FROM repositories WHERE owner_id = $1 AND name = $2 AND deleted_at IS NULL"
    )
    .bind(user.user_id)
    .bind(name)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error checking repo: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    if repo_exists.is_some() {
        return Err((StatusCode::CONFLICT, Json(serde_json::json!({ "error": "You already have a repository with this name" }))));
    }

    // 4. Initialize bare Git repository on disk
    let base_path = Path::new("/data/repos");
    let user_path = base_path.join(&user.username);
    let repo_path = user_path.join(format!("{}.git", name));

    if repo_path.exists() {
        return Err((StatusCode::CONFLICT, Json(serde_json::json!({ "error": "Repository directory already exists on disk" }))));
    }

    if let Err(e) = std::fs::create_dir_all(&user_path) {
        error!("Failed to create user directory on disk: {}", e);
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to create directory on disk" }))));
    }

    // 4. Initialize or Mirror
    if let Some(url) = &payload.mirror_url {
        if let Err(err_msg) = validate_mirror_url(url) {
            return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": err_msg }))));
        }


        let init_output = Command::new("git")
            .arg("clone")
            .arg("--mirror")
            .arg("--")
            .arg(url)
            .arg(&repo_path)
            .output()
            .map_err(|e| {
                error!("Failed to run git clone --mirror: {}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to clone repository" })))
            })?;

        if !init_output.status.success() {
            let stderr = String::from_utf8_lossy(&init_output.stderr);
            error!("git clone --mirror failed: {}", stderr);
            return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": format!("Git clone failed: {}", stderr) }))));
        }
    } else {
        // Run git init --bare
        let init_output = Command::new("git")
            .arg("init")
            .arg("-b")
            .arg("main")
            .arg("--bare")
            .arg(&repo_path)
            .output()
            .map_err(|e| {
                error!("Failed to run git init --bare: {}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to initialize Git repository" })))
            })?;

        if !init_output.status.success() {
            let stderr = String::from_utf8_lossy(&init_output.stderr);
            error!("git init --bare failed: {}", stderr);
            return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": format!("Git init failed: {}", stderr) }))));
        }

        if payload.init_readme.unwrap_or(false) || payload.license.is_some() {
            let tmp_dir = format!("/tmp/repo_init_{}", uuid::Uuid::new_v4());
            let _ = Command::new("git").arg("init").arg("-b").arg("main").arg(&tmp_dir).output();
            
            if payload.init_readme.unwrap_or(false) {
                let readme_content = format!("# {}\n\n{}", name, payload.description.as_deref().unwrap_or(""));
                let _ = std::fs::write(format!("{}/README.md", tmp_dir), readme_content);
            }
            if let Some(lic) = &payload.license {
                let license_text = match lic.as_str() {
                    "mit" => "MIT License\n\nCopyright (c) ...",
                    "apache-2.0" => "Apache License 2.0\n\n...",
                    "gpl-3.0" => "GNU General Public License v3.0\n\n...",
                    _ => "Open Source License",
                };
                let _ = std::fs::write(format!("{}/LICENSE", tmp_dir), license_text);
            }

            let _ = Command::new("git").current_dir(&tmp_dir).arg("add").arg(".").output();
            let _ = Command::new("git").current_dir(&tmp_dir).args(["-c", "user.name=GItHome", "-c", "user.email=noreply@githome.local", "commit", "-m", "Initial commit"]).output();
            let _ = Command::new("git").current_dir(&tmp_dir).arg("push").arg(&repo_path).arg("main:main").output();
            let _ = std::fs::remove_dir_all(&tmp_dir);
        }
    }

    let is_mirror = payload.mirror_url.is_some();

    // 5. Insert metadata into DB
    let row = sqlx::query(
        "INSERT INTO repositories (owner_id, name, description, is_private, is_mirror)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, description, is_private, is_mirror, created_at"
    )
    .bind(user.user_id)
    .bind(name)
    .bind(&payload.description)
    .bind(is_private)
    .bind(is_mirror)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        error!("DB error inserting repository: {}; rolling back disk creation", e);
        // Rollback disk creation
        let _ = std::fs::remove_dir_all(&repo_path);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let repo_id: Uuid = row.get("id");
    let repo_name: String = row.get("name");
    let repo_desc: Option<String> = row.get("description");
    let repo_private: bool = row.get("is_private");
    let repo_mirror: bool = row.get("is_mirror");
    let repo_created_at: DateTime<Utc> = row.get("created_at");

    // Standard clone URL formats
    let clone_url_ssh = format!("ssh://git@127.0.0.1:2222/{}/{}.git", user.username, repo_name);
    let clone_url_http = format!("http://127.0.0.1:3000/{}/{}.git", user.username, repo_name);

    info!("📦 Created repository '{}/{}' successfully", user.username, repo_name);

    Ok((
        StatusCode::CREATED,
        Json(RepoResponse {
            id: repo_id,
            name: repo_name,
            description: repo_desc,
            is_private: repo_private,
            is_mirror: repo_mirror,
            clone_url_ssh,
            clone_url_http,
            created_at: repo_created_at,
            deleted_at: None,
        }),
    ))
}

pub async fn list_repos(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    // 1. Authenticate user
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    // 2. Fetch repos from DB (excluding soft-deleted ones)
    let rows = sqlx::query(
        "SELECT id, name, description, is_private, is_mirror, created_at, deleted_at
         FROM repositories
         WHERE owner_id = $1 AND deleted_at IS NULL
         ORDER BY name ASC"
    )
    .bind(user.user_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| {
        error!("DB error fetching repos: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let mut repos = Vec::new();
    for row in rows {
        let repo_id: Uuid = row.get("id");
        let repo_name: String = row.get("name");
        let repo_desc: Option<String> = row.get("description");
        let repo_private: bool = row.get("is_private");
        let repo_mirror: bool = row.get("is_mirror");
        let repo_created_at: DateTime<Utc> = row.get("created_at");

        let clone_url_ssh = format!("ssh://git@127.0.0.1:2222/{}/{}.git", user.username, repo_name);
        let clone_url_http = format!("http://127.0.0.1:3000/{}/{}.git", user.username, repo_name);

        repos.push(RepoResponse {
            id: repo_id,
            name: repo_name,
            description: repo_desc,
            is_private: repo_private,
            is_mirror: repo_mirror,
            clone_url_ssh,
            clone_url_http,
            created_at: repo_created_at,
            deleted_at: None,
        });
    }

    Ok((StatusCode::OK, Json(repos)))
}

pub async fn verify_repo_access(
    db: &sqlx::PgPool,
    repo_id: Uuid,
    user: Option<&crate::auth::AuthResponse>,
) -> Result<(String, String), (StatusCode, Json<serde_json::Value>)> {
    let row = sqlx::query(
        "SELECT r.name, u.username as owner_username, r.is_private, r.owner_id 
         FROM repositories r 
         JOIN users u ON r.owner_id = u.id 
         WHERE r.id = $1 AND r.deleted_at IS NULL"
    )
    .bind(repo_id)
    .fetch_optional(db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let row = match row {
        Some(r) => r,
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let name: String = row.get("name");
    let owner_username: String = row.get("owner_username");
    let is_private: bool = row.get("is_private");
    let owner_id: Uuid = row.get("owner_id");

    if is_private {
        if let Some(u) = user {
            if u.user_id != owner_id {
                return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" }))));
            }
        } else {
            return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" }))));
        }
    }

    Ok((owner_username, name))
}

pub async fn verify_repo_write_access(
    db: &sqlx::PgPool,
    repo_id: Uuid,
    user_id: Uuid,
) -> Result<(String, String), (StatusCode, Json<serde_json::Value>)> {
    let row = sqlx::query(
        "SELECT r.name, u.username as owner_username, r.owner_id, r.is_private 
         FROM repositories r 
         JOIN users u ON r.owner_id = u.id 
         WHERE r.id = $1 AND r.deleted_at IS NULL"
    )
    .bind(repo_id)
    .fetch_optional(db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let row = match row {
        Some(r) => r,
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let owner_id: Uuid = row.get("owner_id");
    let is_private: bool = row.get("is_private");
    
    if owner_id != user_id {
        if is_private {
            return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" }))));
        } else {
            return Err((StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": "Write access denied" }))));
        }
    }

    Ok((row.get("owner_username"), row.get("name")))
}


pub async fn delete_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    // 1. Authenticate user
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    // 2. Check if repo exists and user owns it
    let row = sqlx::query(
        "SELECT owner_id, name FROM repositories WHERE id = $1 AND deleted_at IS NULL"
    )
    .bind(repo_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error checking repo owner: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let row = match row {
        Some(r) => r,
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let owner_id: Uuid = row.get("owner_id");
    let name: String = row.get("name");

    if owner_id != user.user_id {
        return Err((StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": "You do not own this repository" }))));
    }

    // 3. Soft delete: set deleted_at to 1 hour in the future
    let delete_time = Utc::now() + chrono::Duration::hours(1);
    sqlx::query(
        "UPDATE repositories SET deleted_at = $1 WHERE id = $2"
    )
    .bind(delete_time)
    .bind(repo_id)
    .execute(&state.db)
    .await
    .map_err(|e| {
        error!("DB error soft-deleting repo: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    info!("🗑️ Repository '{}/{}' soft-deleted. Scheduled for physical removal at {}", user.username, name, delete_time);

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "success": true,
            "message": "Repository soft-deleted. You have 1 hour to restore it before physical deletion.",
            "deleted_at": delete_time
        })),
    ))
}

pub async fn delete_repo_forever(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Path(repo_id): axum::extract::Path<Uuid>,
) -> Result<(StatusCode, Json<serde_json::Value>), (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let row = sqlx::query("SELECT owner_id, name FROM repositories WHERE id = $1")
        .bind(repo_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Database error" }))))?;

    let row = match row {
        Some(r) => r,
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let owner_id: Uuid = row.get("owner_id");
    let name: String = row.get("name");

    if owner_id != user.user_id {
        return Err((StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": "You do not own this repository" }))));
    }

    // Physical deletion
    sqlx::query("DELETE FROM repositories WHERE id = $1")
        .bind(repo_id)
        .execute(&state.db)
        .await
        .map_err(|e| {
            error!("Failed to delete repository from DB: {}", e);
            (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Database error" })))
        })?;

    let repo_dir = format!("/data/repos/{}/{}.git", user.username, name);
    if std::path::Path::new(&repo_dir).exists() {
        let _ = tokio::fs::remove_dir_all(&repo_dir).await;
    }

    info!("🗑️ Repository '{}/{}' physically deleted.", user.username, name);

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "success": true,
            "message": "Repository permanently deleted.",
        })),
    ))
}

#[derive(Serialize)]
pub struct FileNode {
    pub mode: String,
    pub node_type: String,
    pub hash: String,
    pub name: String,
}

#[derive(Deserialize)]
pub struct TreeQuery {
    pub path: Option<String>,
}

pub async fn get_repo_tree(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
    Query(query): Query<TreeQuery>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.ok();
    let (owner_username, repo_name) = verify_repo_access(&state.db, repo_id, user.as_ref()).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);
    
    let mut git_cmd = Command::new("git");
    git_cmd.arg("--git-dir").arg(&repo_dir).arg("ls-tree");
    
    if let Some(p) = &query.path {
        // If path is provided, we want contents of that directory. We pass HEAD:path/
        // Actually, `git ls-tree HEAD path/` works perfectly to list contents of path
        let safe_path = if p.ends_with('/') { p.clone() } else { format!("{}/", p) };
        git_cmd.arg("HEAD").arg(&safe_path);
    } else {
        git_cmd.arg("HEAD");
    }

    let output = git_cmd.output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git command failed" }))))?;

    if !output.status.success() {
        return Ok((StatusCode::OK, Json(Vec::<FileNode>::new())));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut files = Vec::new();
    for line in stdout.lines() {
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() == 2 {
            let meta: Vec<&str> = parts[0].split_whitespace().collect();
            if meta.len() == 3 {
                files.push(FileNode {
                    mode: meta[0].to_string(),
                    node_type: meta[1].to_string(),
                    hash: meta[2].to_string(),
                    name: parts[1].to_string(),
                });
            }
        }
    }

    Ok((StatusCode::OK, Json(files)))
}

pub async fn get_repo_readme(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.ok();
    let (owner_username, repo_name) = verify_repo_access(&state.db, repo_id, user.as_ref()).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);
    
    let output = Command::new("git")
        .arg("--git-dir")
        .arg(&repo_dir)
        .arg("show")
        .arg("HEAD:README.md")
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git command failed" }))))?;

    if !output.status.success() {
        return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "README not found" }))));
    }

    let readme = String::from_utf8_lossy(&output.stdout).to_string();
    Ok((StatusCode::OK, Json(serde_json::json!({ "content": readme }))))
}

#[derive(Deserialize)]
pub struct FileQuery {
    pub path: String,
}

pub async fn get_repo_file(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
    Query(query): Query<FileQuery>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.ok();
    let (owner_username, repo_name) = verify_repo_access(&state.db, repo_id, user.as_ref()).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);
    
    let object_path = format!("HEAD:{}", query.path);
    let output = Command::new("git")
        .arg("--git-dir")
        .arg(&repo_dir)
        .arg("show")
        .arg(&object_path)
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git command failed" }))))?;

    if !output.status.success() {
        return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "File not found" }))));
    }

    let content = String::from_utf8_lossy(&output.stdout).to_string();
    Ok((StatusCode::OK, Json(serde_json::json!({ "content": content }))))
}

#[derive(Deserialize)]
pub struct UpdateFileRequest {
    pub path: String,
    pub content: String,
    pub message: String,
}

pub async fn update_repo_file(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
    Json(payload): Json<UpdateFileRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let row = sqlx::query("SELECT name FROM repositories WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL")
        .bind(repo_id)
        .bind(user.user_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let repo_name: String = match row {
        Some(r) => r.get("name"),
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let bare_repo_dir = format!("/data/repos/{}/{}.git", user.username, repo_name);
    let tmp_dir = format!("/tmp/repo_edit_{}", uuid::Uuid::new_v4());

    // Clone the repo
    let clone_output = Command::new("git")
        .arg("clone")
        .arg(&bare_repo_dir)
        .arg(&tmp_dir)
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to clone repository internally" }))))?;

    if !clone_output.status.success() {
        // Fallback: it might be an empty repo
        let _ = Command::new("git").arg("init").arg("-b").arg("main").arg(&tmp_dir).output();
    }

    if payload.path.contains("..") || payload.path.starts_with('/') {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid file path (path traversal prevented)" }))));
    }

    // Write file - Incrementally build and check path to prevent symlink bypass
    let canonical_tmp = Path::new(&tmp_dir).canonicalize().map_err(|_| {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal error" })))
    })?;
    
    let mut current_path = canonical_tmp.clone();
    let path_to_create = Path::new(&payload.path);
    
    if let Some(parent) = path_to_create.parent() {
        for component in parent.components() {
            if let std::path::Component::Normal(c) = component {
                current_path.push(c);
                if current_path.exists() {
                    current_path = current_path.canonicalize().map_err(|_| {
                        let _ = std::fs::remove_dir_all(&tmp_dir);
                        (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid path component" })))
                    })?;
                    if !current_path.starts_with(&canonical_tmp) {
                        let _ = std::fs::remove_dir_all(&tmp_dir);
                        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Symlink traversal detected" }))));
                    }
                } else {
                    if let Err(_) = std::fs::create_dir(&current_path) {
                        let _ = std::fs::remove_dir_all(&tmp_dir);
                        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to create directory" }))));
                    }
                }
            } else if component == std::path::Component::ParentDir {
                current_path.pop();
                if !current_path.starts_with(&canonical_tmp) {
                    let _ = std::fs::remove_dir_all(&tmp_dir);
                    return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Path traversal detected" }))));
                }
            } else if component != std::path::Component::CurDir {
                let _ = std::fs::remove_dir_all(&tmp_dir);
                return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Absolute paths not allowed" }))));
            }
        }
    }
    
    let file_path = current_path.join(path_to_create.file_name().unwrap_or_default());
    
    if file_path.exists() {
        if let Ok(canon) = file_path.canonicalize() {
            if !canon.starts_with(&canonical_tmp) {
                let _ = std::fs::remove_dir_all(&tmp_dir);
                return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Symlink traversal detected on file" }))));
            }
        }
    }
    
    if let Err(e) = std::fs::write(&file_path, &payload.content) {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        error!("Failed to write file: {}", e);
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to write file" }))));
    }

    // Add and commit
    let _ = Command::new("git").current_dir(&tmp_dir).arg("add").arg("--").arg(&payload.path).output();
    
    let commit_output = Command::new("git")
        .current_dir(&tmp_dir)
        .args(["-c", &format!("user.name={}", user.username), "-c", &format!("user.email={}@githome.local", user.username), "commit", "-m", &payload.message])
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git commit failed" }))))?;

    if !commit_output.status.success() {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        let stderr = String::from_utf8_lossy(&commit_output.stderr);
        // Maybe no changes?
        if stderr.contains("nothing to commit") || stdout_contains(&commit_output.stdout, "nothing to commit") {
            return Ok((StatusCode::OK, Json(serde_json::json!({ "message": "No changes detected" }))));
        }
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": format!("Commit failed: {}", stderr) }))));
    }

    // Push
    let push_output = Command::new("git")
        .current_dir(&tmp_dir)
        .arg("push")
        .arg(&bare_repo_dir)
        .arg("HEAD:main")
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git push failed" }))))?;

    let _ = std::fs::remove_dir_all(&tmp_dir);

    if !push_output.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to push changes" }))));
    }

    Ok((StatusCode::OK, Json(serde_json::json!({ "message": "File updated successfully" }))))
}

#[derive(Deserialize)]
pub struct DeleteFileRequest {
    pub path: String,
    pub message: String,
}

pub async fn delete_repo_file(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
    Json(payload): Json<DeleteFileRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let row = sqlx::query("SELECT name FROM repositories WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL")
        .bind(repo_id)
        .bind(user.user_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let repo_name: String = match row {
        Some(r) => r.get("name"),
        None => return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" })))),
    };

    let bare_repo_dir = format!("/data/repos/{}/{}.git", user.username, repo_name);
    let tmp_dir = format!("/tmp/repo_edit_{}", uuid::Uuid::new_v4());

    let clone_output = Command::new("git").arg("clone").arg(&bare_repo_dir).arg(&tmp_dir).output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to clone repository" }))))?;

    if !clone_output.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to clone repository" }))));
    }

    if payload.path.contains("..") || payload.path.starts_with('/') {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid file path" }))));
    }

    // Git rm
    let rm_output = Command::new("git").current_dir(&tmp_dir).arg("rm").arg("--").arg(&payload.path).output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git rm failed" }))))?;
        
    if !rm_output.status.success() {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "File not found or cannot be removed" }))));
    }

    // Commit
    let commit_output = Command::new("git").current_dir(&tmp_dir)
        .args(["-c", &format!("user.name={}", user.username), "-c", &format!("user.email={}@githome.local", user.username), "commit", "-m", &payload.message])
        .output().map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git commit failed" }))))?;

    if !commit_output.status.success() {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Commit failed" }))));
    }

    // Push
    let push_output = Command::new("git").current_dir(&tmp_dir).arg("push").arg("origin").arg("HEAD:main").output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git push failed" }))))?;

    let _ = std::fs::remove_dir_all(&tmp_dir);

    if !push_output.status.success() {
        let stderr = String::from_utf8_lossy(&push_output.stderr);
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": format!("Push failed: {}", stderr) }))));
    }

    Ok((StatusCode::OK, Json(serde_json::json!({ "message": "File deleted successfully" }))))
}

#[derive(Serialize)]
pub struct CommitNode {
    pub hash: String,
    pub author: String,
    pub date: String,
    pub message: String,
}

pub async fn get_repo_commits(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(repo_id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.ok();
    let (owner_username, repo_name) = verify_repo_access(&state.db, repo_id, user.as_ref()).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);
    
    let output = Command::new("git")
        .arg("--git-dir")
        .arg(&repo_dir)
        .arg("log")
        .arg("--pretty=format:%H|%an|%ad|%s")
        .arg("--date=short")
        .arg("-n")
        .arg("50")
        .output()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git command failed" }))))?;

    if !output.status.success() {
        return Ok((StatusCode::OK, Json(serde_json::json!(Vec::<CommitNode>::new()))));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut commits = Vec::new();
    for line in stdout.lines() {
        let parts: Vec<&str> = line.splitn(4, '|').collect();
        if parts.len() == 4 {
            commits.push(CommitNode {
                hash: parts[0].to_string(),
                author: parts[1].to_string(),
                date: parts[2].to_string(),
                message: parts[3].to_string(),
            });
        }
    }

    Ok((StatusCode::OK, Json(serde_json::json!(commits))))
}

fn stdout_contains(stdout: &[u8], sub: &str) -> bool {
    String::from_utf8_lossy(stdout).contains(sub)
}

#[derive(Deserialize)]
pub struct GitInfoRefsQuery {
    pub service: Option<String>,
}

pub async fn git_info_refs(
    State(state): State<AppState>,
    AxumPath((username, repo_path)): AxumPath<(String, String)>,
    Query(query): Query<GitInfoRefsQuery>,
) -> Result<impl IntoResponse, (StatusCode, &'static str)> {
    let repo_name = repo_path.strip_suffix(".git").unwrap_or(&repo_path);
    
    let row = sqlx::query(
        "SELECT r.is_private FROM repositories r 
         JOIN users u ON r.owner_id = u.id 
         WHERE u.username = $1 AND r.name = $2 AND r.deleted_at IS NULL"
    )
    .bind(&username)
    .bind(&repo_name)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?;

    let row = row.ok_or((StatusCode::NOT_FOUND, "Repository not found"))?;
    let is_private: bool = row.get("is_private");

    if is_private {
        return Err((StatusCode::NOT_FOUND, "Repository not found")); 
    }

    let service = query.service.unwrap_or_default();
    if service != "git-upload-pack" {
        return Err((StatusCode::FORBIDDEN, "Only git-upload-pack (pulling) is allowed over HTTPS"));
    }

    let repo_dir = format!("/data/repos/{}/{}.git", username, repo_name);

    let output = TokioCommand::new("git")
        .arg("upload-pack")
        .arg("--stateless-rpc")
        .arg("--advertise-refs")
        .arg(&repo_dir)
        .output()
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Git error"))?;

    let mut body = Vec::new();
    body.extend_from_slice(b"001e# service=git-upload-pack\n0000");
    body.extend_from_slice(&output.stdout);

    let headers = [
        (axum::http::header::CONTENT_TYPE, "application/x-git-upload-pack-advertisement"),
        (axum::http::header::CACHE_CONTROL, "no-cache"),
    ];

    Ok((headers, body))
}

pub async fn git_upload_pack(
    State(state): State<AppState>,
    AxumPath((username, repo_path)): AxumPath<(String, String)>,
    body: Bytes,
) -> Result<impl IntoResponse, (StatusCode, &'static str)> {
    let repo_name = repo_path.strip_suffix(".git").unwrap_or(&repo_path);
    
    let row = sqlx::query(
        "SELECT r.is_private FROM repositories r 
         JOIN users u ON r.owner_id = u.id 
         WHERE u.username = $1 AND r.name = $2 AND r.deleted_at IS NULL"
    )
    .bind(&username)
    .bind(&repo_name)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?;

    let row = row.ok_or((StatusCode::NOT_FOUND, "Repository not found"))?;
    let is_private: bool = row.get("is_private");

    if is_private {
        return Err((StatusCode::NOT_FOUND, "Repository not found")); 
    }

    let repo_dir = format!("/data/repos/{}/{}.git", username, repo_name);

    let mut child = TokioCommand::new("git")
        .arg("upload-pack")
        .arg("--stateless-rpc")
        .arg(&repo_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Git spawn error"))?;

    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(&body).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Git write error"))?;
    drop(stdin);

    let output = child.wait_with_output().await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Git wait error"))?;

    let headers = [
        (axum::http::header::CONTENT_TYPE, "application/x-git-upload-pack-result"),
        (axum::http::header::CACHE_CONTROL, "no-cache"),
    ];

    Ok((headers, output.stdout))
}

pub async fn git_receive_pack_reject() -> impl IntoResponse {
    (StatusCode::FORBIDDEN, "Pushing code (git-receive-pack) is disabled over HTTPS. Please use SSH.")
}

#[derive(Serialize)]
pub struct BranchInfo {
    pub name: String,
}

pub async fn list_branches(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<Json<Vec<BranchInfo>>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let (owner_username, repo_name) = verify_repo_access(&state.db, id, Some(&user)).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);

    let output = TokioCommand::new("git")
        .arg("branch")
        .arg("--format=%(refname:short)")
        .current_dir(&repo_dir)
        .output()
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git execution failed" }))))?;

    if !output.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git command failed" }))));
    }

    let out_str = String::from_utf8_lossy(&output.stdout);
    let mut branches = Vec::new();
    for line in out_str.lines() {
        let name = line.trim();
        if !name.is_empty() {
            branches.push(BranchInfo { name: name.to_string() });
        }
    }

    Ok(Json(branches))
}

#[derive(Deserialize)]
pub struct CreateBranchRequest {
    pub name: String,
    pub base_branch: Option<String>,
}

pub async fn create_branch(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(payload): Json<CreateBranchRequest>,
) -> Result<Json<BranchInfo>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let (owner_username, repo_name) = verify_repo_write_access(&state.db, id, user.user_id).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);
    
    let base = payload.base_branch.unwrap_or_else(|| "main".to_string());

    let output = TokioCommand::new("git")
        .arg("branch")
        .arg(&payload.name)
        .arg(&base)
        .current_dir(&repo_dir)
        .output()
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git execution failed" }))))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": format!("Git branch failed: {}", err) }))));
    }

    Ok(Json(BranchInfo { name: payload.name }))
}

pub async fn delete_branch(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, branch_name)): AxumPath<(Uuid, String)>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let (owner_username, repo_name) = verify_repo_write_access(&state.db, id, user.user_id).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);

    let output = TokioCommand::new("git")
        .arg("branch")
        .arg("-D")
        .arg(&branch_name)
        .current_dir(&repo_dir)
        .output()
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git execution failed" }))))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": format!("Git delete branch failed: {}", err) }))));
    }

    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
pub struct TagInfo {
    pub name: String,
}

pub async fn list_tags(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<Json<Vec<TagInfo>>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let (owner_username, repo_name) = verify_repo_access(&state.db, id, Some(&user)).await?;

    let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);

    let output = TokioCommand::new("git")
        .arg("tag")
        .current_dir(&repo_dir)
        .output()
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git execution failed" }))))?;

    if !output.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git tag command failed" }))));
    }

    let out_str = String::from_utf8_lossy(&output.stdout);
    let mut tags = Vec::new();
    for line in out_str.lines() {
        let name = line.trim();
        if !name.is_empty() {
            tags.push(TagInfo { name: name.to_string() });
        }
    }

    Ok(Json(tags))
}

#[derive(Deserialize)]
pub struct UpdateRepoRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub is_private: Option<bool>,
}

pub async fn update_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(payload): Json<UpdateRepoRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let repo_info = sqlx::query("SELECT name, owner_id FROM repositories WHERE id = $1 AND deleted_at IS NULL")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Database error" }))))?;

    if let Some(repo) = repo_info {
        let owner_id: Uuid = repo.get("owner_id");
        if owner_id != user.user_id {
            return Err((StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": "Only the owner can update the repository" }))));
        }

        let old_name: String = repo.get("name");
        let new_name = payload.name.unwrap_or(old_name.clone());

        if new_name.len() < 1 || new_name.len() > 100 || !new_name.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
            return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid repository name" }))));
        }

        sqlx::query(
            "UPDATE repositories SET name = $1, description = COALESCE($2, description), is_private = COALESCE($3, is_private) WHERE id = $4"
        )
        .bind(&new_name)
        .bind(&payload.description)
        .bind(payload.is_private)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to update database" }))))?;

        if old_name != new_name {
            let base_path = Path::new("/data/repos");
            let user_path = base_path.join(&user.username);
            let old_repo_path = user_path.join(format!("{}.git", old_name));
            let new_repo_path = user_path.join(format!("{}.git", new_name));
            if let Err(e) = std::fs::rename(old_repo_path, new_repo_path) {
                error!("Failed to rename repository directory: {}", e);
            }
        }
        Ok(StatusCode::OK)
    } else {
        Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repository not found" }))))
    }
}

pub async fn fork_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<Json<RepoResponse>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;

    let original = sqlx::query("
        SELECT r.name, r.description, r.is_private, r.is_mirror, r.owner_id, u.username as owner_username
        FROM repositories r
        JOIN users u ON r.owner_id = u.id
        WHERE r.id = $1 AND r.deleted_at IS NULL
    ")
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let original = original.ok_or((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repo not found" }))))?;
    
    let is_private: bool = original.get("is_private");
    let owner_id: Uuid = original.get("owner_id");
    if is_private && owner_id != user.user_id {
        return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repo not found" }))));
    }

    let orig_name: String = original.get("name");
    let orig_owner: String = original.get("owner_username");
    
    let repo_exists = sqlx::query("SELECT 1 FROM repositories WHERE owner_id = $1 AND name = $2 AND deleted_at IS NULL")
        .bind(user.user_id).bind(&orig_name).fetch_optional(&state.db).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;
        
    if repo_exists.is_some() {
        return Err((StatusCode::CONFLICT, Json(serde_json::json!({ "error": "You already have a repo with this name" }))));
    }
    
    let new_repo_id = Uuid::new_v4();
    sqlx::query("
        INSERT INTO repositories (id, owner_id, name, description, is_private, forked_from_id)
        VALUES ($1, $2, $3, $4, $5, $6)
    ")
    .bind(new_repo_id)
    .bind(user.user_id)
    .bind(&orig_name)
    .bind::<Option<String>>(original.get("description"))
    .bind::<bool>(original.get("is_private"))
    .bind(id)
    .execute(&state.db).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;
    
    let orig_path = format!("/data/repos/{}/{}.git", orig_owner, orig_name);
    let new_path = format!("/data/repos/{}/{}.git", user.username, orig_name);
    
    std::fs::create_dir_all(format!("/data/repos/{}", user.username)).ok();
    
    let output = TokioCommand::new("cp")
        .arg("-r")
        .arg(&orig_path)
        .arg(&new_path)
        .output().await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Copy failed" }))))?;
        
    if !output.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to copy repo files" }))));
    }
    
    Ok(Json(RepoResponse {
        id: new_repo_id,
        name: orig_name.clone(),
        description: original.get("description"),
        is_private: original.get("is_private"),
        is_mirror: original.get("is_mirror"),
        clone_url_ssh: format!("git@{}:{}/{}.git", std::env::var("SSH_DOMAIN").unwrap_or("localhost".into()), user.username, orig_name),
        clone_url_http: format!("http://{}/{}/{}.git", std::env::var("HTTP_DOMAIN").unwrap_or("localhost:8080".into()), user.username, orig_name),
        created_at: Utc::now(),
        deleted_at: None,
    }))
}

pub async fn watch_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    
    verify_repo_access(&state.db, id, Some(&user)).await?;

    sqlx::query("INSERT INTO repository_watches (user_id, repository_id) VALUES ($1, $2) ON CONFLICT DO NOTHING")
        .bind(user.user_id).bind(id).execute(&state.db).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;
        
    Ok(StatusCode::OK)
}

pub async fn unwatch_repo(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    
    verify_repo_access(&state.db, id, Some(&user)).await?;

    sqlx::query("DELETE FROM repository_watches WHERE user_id = $1 AND repository_id = $2")
        .bind(user.user_id).bind(id).execute(&state.db).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;
        
    Ok(StatusCode::OK)
}

#[derive(Serialize)]
pub struct PullRequestInfo {
    pub id: Uuid,
    pub title: String,
    pub description: Option<String>,
    pub base_branch: String,
    pub head_branch: String,
    pub status: String,
    pub author_id: Uuid,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct CreatePullRequest {
    pub title: String,
    pub description: Option<String>,
    pub base_branch: String,
    pub head_branch: String,
}

pub async fn create_pull_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(payload): Json<CreatePullRequest>,
) -> Result<Json<PullRequestInfo>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;

    verify_repo_access(&state.db, id, Some(&user)).await?;

    if payload.base_branch == payload.head_branch {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Base and head branches must be different" }))));
    }

    let pr_id = Uuid::new_v4();
    sqlx::query("
        INSERT INTO pull_requests (id, repository_id, author_id, title, description, base_branch, head_branch, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
    ")
    .bind(pr_id)
    .bind(id)
    .bind(user.user_id)
    .bind(&payload.title)
    .bind(&payload.description)
    .bind(&payload.base_branch)
    .bind(&payload.head_branch)
    .execute(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to create PR in DB" }))))?;

    Ok(Json(PullRequestInfo {
        id: pr_id,
        title: payload.title,
        description: payload.description,
        base_branch: payload.base_branch,
        head_branch: payload.head_branch,
        status: "open".to_string(),
        author_id: user.user_id,
        created_at: Utc::now(),
    }))
}

pub async fn list_pull_requests(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<Json<Vec<PullRequestInfo>>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    verify_repo_access(&state.db, id, Some(&user)).await?;

    let prs = sqlx::query("SELECT id, title, description, base_branch, head_branch, status, author_id, created_at FROM pull_requests WHERE repository_id = $1 ORDER BY created_at DESC")
        .bind(id)
        .fetch_all(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let mut result = Vec::new();
    for row in prs {
        result.push(PullRequestInfo {
            id: row.get("id"),
            title: row.get("title"),
            description: row.get("description"),
            base_branch: row.get("base_branch"),
            head_branch: row.get("head_branch"),
            status: row.get("status"),
            author_id: row.get("author_id"),
            created_at: row.get("created_at"),
        });
    }

    Ok(Json(result))
}

pub async fn get_pull_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, pr_id)): AxumPath<(Uuid, Uuid)>,
) -> Result<Json<PullRequestInfo>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    verify_repo_access(&state.db, id, Some(&user)).await?;

    let pr = sqlx::query("SELECT id, title, description, base_branch, head_branch, status, author_id, created_at FROM pull_requests WHERE repository_id = $1 AND id = $2")
        .bind(id)
        .bind(pr_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    if let Some(row) = pr {
        Ok(Json(PullRequestInfo {
            id: row.get("id"),
            title: row.get("title"),
            description: row.get("description"),
            base_branch: row.get("base_branch"),
            head_branch: row.get("head_branch"),
            status: row.get("status"),
            author_id: row.get("author_id"),
            created_at: row.get("created_at"),
        }))
    } else {
        Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Pull request not found" }))))
    }
}

pub async fn get_pull_request_diff(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, pr_id)): AxumPath<(Uuid, Uuid)>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    
    let (owner_username, repo_name) = verify_repo_access(&state.db, id, Some(&user)).await?;

    let pr = sqlx::query("SELECT base_branch, head_branch FROM pull_requests WHERE repository_id = $1 AND id = $2")
        .bind(id)
        .bind(pr_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    if let Some(row) = pr {
        let base_branch: String = row.get("base_branch");
        let head_branch: String = row.get("head_branch");

        let repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);

        let output = TokioCommand::new("git")
            .arg("diff")
            .arg(&base_branch)
            .arg(&head_branch)
            .current_dir(&repo_dir)
            .output()
            .await
            .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git execution failed" }))))?;

        if !output.status.success() {
            return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git diff command failed" }))));
        }

        let diff_str = String::from_utf8_lossy(&output.stdout).to_string();

        let mut out_headers = axum::http::HeaderMap::new();
        out_headers.insert(axum::http::header::CONTENT_TYPE, "text/plain; charset=utf-8".parse().unwrap());

        Ok((out_headers, diff_str))
    } else {
        Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Pull request not found" }))))
    }
}

pub async fn merge_pull_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, pr_id)): AxumPath<(Uuid, Uuid)>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    
    let (owner_username, repo_name) = verify_repo_write_access(&state.db, id, user.user_id).await?;

    let pr = sqlx::query("SELECT base_branch, head_branch, status FROM pull_requests WHERE repository_id = $1 AND id = $2")
        .bind(id)
        .bind(pr_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let pr = pr.ok_or((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Pull request not found" }))))?;

    let status: String = pr.get("status");
    if status != "open" {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Pull request is not open" }))));
    }

    let base_branch: String = pr.get("base_branch");
    let head_branch: String = pr.get("head_branch");
    let bare_repo_dir = format!("/data/repos/{}/{}.git", owner_username, repo_name);

    let temp_dir = format!("/tmp/merge_{}", Uuid::new_v4());
    
    let clone_out = TokioCommand::new("git")
        .arg("clone")
        .arg(&bare_repo_dir)
        .arg(&temp_dir)
        .output().await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git clone failed" }))))?;

    if !clone_out.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to clone for merging" }))));
    }

    TokioCommand::new("git").arg("checkout").arg(&base_branch).current_dir(&temp_dir).output().await.ok();

    let merge_out = TokioCommand::new("git")
        .arg("-c").arg(format!("user.name={}", user.username))
        .arg("-c").arg("user.email=noreply@githome.local")
        .arg("merge")
        .arg(format!("origin/{}", head_branch))
        .arg("-m")
        .arg(format!("Merge pull request #{} from {}", pr_id, head_branch))
        .current_dir(&temp_dir)
        .output().await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git merge execution failed" }))))?;

    if !merge_out.status.success() {
        std::fs::remove_dir_all(&temp_dir).ok();
        return Err((StatusCode::CONFLICT, Json(serde_json::json!({ "error": "Merge conflict. Please resolve locally." }))));
    }

    let push_out = TokioCommand::new("git")
        .arg("push")
        .arg("origin")
        .arg(&base_branch)
        .current_dir(&temp_dir)
        .output().await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Git push failed" }))))?;

    std::fs::remove_dir_all(&temp_dir).ok();

    if !push_out.status.success() {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to push merged branch" }))));
    }

    sqlx::query("UPDATE pull_requests SET status = 'merged', merged_at = CURRENT_TIMESTAMP WHERE id = $1")
        .bind(pr_id)
        .execute(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Failed to update PR status" }))))?;

    Ok(StatusCode::OK)
}
