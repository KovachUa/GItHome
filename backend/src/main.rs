use axum::{
    routing::{get, post},
    Router,
};
use sqlx::postgres::PgPoolOptions;
use std::env;
use std::net::SocketAddr;
use tracing::{error, info};
use tracing_subscriber::EnvFilter;
use std::sync::{Arc, Mutex};
use std::collections::HashMap;
use chrono::{DateTime, Utc};
use sqlx::Row;

mod gpg;
mod auth;
mod repos;
mod ssh_keys;

#[derive(Clone)]
pub struct AppState {
    pub db: sqlx::PgPool,
    pub active_challenges: Arc<Mutex<HashMap<String, ChallengeInfo>>>,
}

#[derive(Clone)]
pub struct ChallengeInfo {
    pub gpg_fingerprint: String,
    pub challenge_value: String,
    pub expires_at: DateTime<Utc>,
}

#[tokio::main]
async fn main() {
    // 1. Parse command line arguments
    let args: Vec<String> = env::args().collect();
    if args.len() > 1 && args[1] == "make-admin" {
        if args.len() < 3 {
            eprintln!("Usage: githome-backend make-admin <username> [gpg_key_file_or_-]");
            std::process::exit(1);
        }
        let username = &args[2];
        
        let mut key_content = String::new();
        if args.len() >= 4 {
            let key_source = &args[3];
            if key_source == "-" {
                use std::io::Read;
                if let Err(e) = std::io::stdin().read_to_string(&mut key_content) {
                    eprintln!("❌ Error: Failed to read GPG key from stdin: {}", e);
                    std::process::exit(1);
                }
            } else if key_source.starts_with("-----BEGIN PGP PUBLIC KEY BLOCK-----") {
                key_content = key_source.clone();
            } else {
                match std::fs::read_to_string(key_source) {
                    Ok(content) => key_content = content,
                    Err(e) => {
                        eprintln!("❌ Error: Failed to read GPG key file '{}': {}", key_source, e);
                        std::process::exit(1);
                    }
                }
            }
        }
        
        dotenvy::dotenv().ok();
        let db_url = env::var("DATABASE_URL").expect("DATABASE_URL must be set in env");
        
        let pool = PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("Failed to connect to the database");
            
        // Check if user exists
        let existing_user = sqlx::query("SELECT id FROM users WHERE username = $1")
            .bind(username)
            .fetch_optional(&pool)
            .await
            .expect("Failed to query users table");
            
        if let Some(row) = existing_user {
            let user_id: uuid::Uuid = row.get("id");
            sqlx::query("UPDATE users SET is_admin = true WHERE id = $1")
                .bind(user_id)
                .execute(&pool)
                .await
                .expect("Failed to promote user to Administrator");
                
            println!("✅ Success: Existing user '{}' has been promoted to Administrator!", username);
            std::process::exit(0);
        } else {
            if key_content.is_empty() {
                eprintln!("❌ Error: User '{}' not found in database.", username);
                eprintln!("To create a new admin user directly, provide their GPG key:");
                eprintln!("  make-admin <username> <gpg_key_file>");
                eprintln!("  Or pipe it: cat key.pub | githome-backend make-admin <username> -");
                std::process::exit(1);
            }
            
            // Extract GPG fingerprint
            let fingerprint = match gpg::extract_gpg_fingerprint(&key_content).await {
                Ok(fpr) => fpr,
                Err(e) => {
                    eprintln!("❌ Error: Failed to extract GPG fingerprint: {}", e);
                    std::process::exit(1);
                }
            };
            
            // Check if fingerprint is banned
            let banned_exists = sqlx::query(
                "SELECT 1 FROM banned_gpg_keys WHERE gpg_fingerprint = $1"
            )
            .bind(&fingerprint)
            .fetch_optional(&pool)
            .await
            .expect("Failed to check banned list");
            
            if banned_exists.is_some() {
                eprintln!("❌ Error: This GPG key is banned.");
                std::process::exit(1);
            }
            
            // Insert new admin user
            sqlx::query(
                "INSERT INTO users (username, gpg_fingerprint, public_gpg_key, is_admin)
                 VALUES ($1, $2, $3, true)"
            )
            .bind(username)
            .bind(&fingerprint)
            .bind(&key_content)
            .execute(&pool)
            .await
            .expect("Failed to create new admin user");
            
            println!("✅ Success: Created new Administrator '{}' with GPG fingerprint '{}'!", username, fingerprint);
            std::process::exit(0);
        }
    }

    // Load environment variables from .env
    dotenvy::dotenv().ok();

    // Initialize logger using EnvFilter (reads RUST_LOG from .env)
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env())
        .init();

    info!("🚀 Starting GItHome backend...");

    // Read database connection URL
    let db_url = env::var("DATABASE_URL").expect("DATABASE_URL must be set in env");
    info!("⏳ Connecting to PostgreSQL database...");
    
    let pool = match PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
    {
        Ok(pool) => {
            info!("✅ Successfully connected to the database!");
            pool
        }
        Err(e) => {
            error!("❌ Failed to connect to the database: {}", e);
            std::process::exit(1);
        }
    };

    // Run database migrations automatically
    info!("⚙️ Running database migrations...");
    if let Err(e) = sqlx::migrate!("./migrations").run(&pool).await {
        error!("❌ Failed to run database migrations: {}", e);
        std::process::exit(1);
    }
    info!("✅ Database migrations completed successfully!");

    // Setup state
    let state = AppState {
        db: pool,
        active_challenges: Arc::new(Mutex::new(HashMap::new())),
    };

    // Setup router with state sharing
    let app = Router::new()
        .route("/:username/:repo/info/refs", get(repos::git_info_refs))
        .route("/:username/:repo/git-upload-pack", post(repos::git_upload_pack))
        .route("/:username/:repo/git-receive-pack", post(repos::git_receive_pack_reject))
        .nest(
            "/api",
            Router::new()
                .route("/health", get(health_check))
                .route("/auth/register", post(auth::register))
                .route("/auth/challenge", post(auth::get_challenge))
                .route("/auth/login", post(auth::login))
                .route("/auth/logout", post(auth::logout))
                .route("/auth/me", post(auth::me))
                .route("/auth/profile", axum::routing::put(auth::update_profile))
                .route("/auth/sessions", get(auth::list_sessions))
                .route("/auth/sessions/:id", axum::routing::delete(auth::revoke_session))
                .route("/repos", post(repos::create_repo).get(repos::list_repos))
                .route("/repos/:id", axum::routing::delete(repos::delete_repo).put(repos::update_repo))
                .route("/repos/:id/forever", axum::routing::delete(repos::delete_repo_forever))
                .route("/repos/:id/fork", post(repos::fork_repo))
                .route("/repos/:id/watch", post(repos::watch_repo).delete(repos::unwatch_repo))
                .route("/repos/:id/tree", get(repos::get_repo_tree))
                .route("/repos/:id/readme", get(repos::get_repo_readme))
                .route("/repos/:id/commits", get(repos::get_repo_commits))
                .route("/repos/:id/file", get(repos::get_repo_file).post(repos::update_repo_file).delete(repos::delete_repo_file))
                .route("/repos/:id/branches", get(repos::list_branches).post(repos::create_branch))
                .route("/repos/:id/branches/:branch_name", axum::routing::delete(repos::delete_branch))
                .route("/repos/:id/tags", get(repos::list_tags))
                .route("/repos/:id/pulls", post(repos::create_pull_request).get(repos::list_pull_requests))
                .route("/repos/:id/pulls/:pr_id", get(repos::get_pull_request))
                .route("/repos/:id/pulls/:pr_id/diff", get(repos::get_pull_request_diff))
                .route("/repos/:id/pulls/:pr_id/merge", post(repos::merge_pull_request))
                .route("/ssh-keys", get(ssh_keys::list_ssh_keys).post(ssh_keys::add_ssh_key))
                .route("/ssh-keys/:id", axum::routing::delete(ssh_keys::delete_ssh_key))
        )
        .with_state(state);

    // Bind HTTP server (internal container port 8080)
    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    info!("🌐 HTTP API server listening on {}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}

// Health check endpoint
async fn health_check() -> &'static str {
    "OK"
}
