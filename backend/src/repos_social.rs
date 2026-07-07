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
        SELECT r.name, r.description, r.is_private, r.is_mirror, u.username as owner_username
        FROM repositories r
        JOIN users u ON r.owner_id = u.id
        WHERE r.id = $1 AND r.deleted_at IS NULL
    ")
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let original = original.ok_or((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Repo not found" }))))?;
    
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
    
    sqlx::query("DELETE FROM repository_watches WHERE user_id = $1 AND repository_id = $2")
        .bind(user.user_id).bind(id).execute(&state.db).await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;
        
    Ok(StatusCode::OK)
}
