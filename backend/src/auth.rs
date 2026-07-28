use crate::gpg;
use crate::AppState;
use crate::ChallengeInfo;
use axum::{
    extract::{State, Json},
    http::StatusCode,
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use chrono::Utc;
use tracing::{info, error};
use sqlx::Row;
use sha2::{Sha256, Digest};
use std::fmt::Write;

static FAKE_SECRET_FALLBACK: std::sync::OnceLock<String> = std::sync::OnceLock::new();

fn generate_fake_fingerprint(username: &str) -> String {
    let fallback = FAKE_SECRET_FALLBACK.get_or_init(|| uuid::Uuid::new_v4().to_string());
    let secret = std::env::var("SESSION_SECRET").unwrap_or_else(|_| fallback.clone());
    let mut hasher = Sha256::new();
    hasher.update(username.as_bytes());
    hasher.update(secret.as_bytes());
    let result = hasher.finalize();
    
    let mut hex_str = String::with_capacity(40);
    for byte in &result[..20] {
        write!(&mut hex_str, "{:02X}", byte).unwrap();
    }
    hex_str
}

#[derive(Deserialize)]
pub struct RegisterRequest {
    pub username: String,
    pub public_gpg_key: String,
    pub admin_token: Option<String>,
}

#[derive(Serialize)]
pub struct AuthResponse {
    pub user_id: Uuid,
    pub username: String,
    pub gpg_fingerprint: String,
    pub is_admin: bool,
    pub email: Option<String>,
    pub bio: Option<String>,
}

#[derive(Deserialize)]
pub struct ChallengeRequest {
    pub username: String,
}

#[derive(Serialize)]
pub struct ChallengeResponse {
    pub challenge_id: String,
    pub challenge_text: String,
    pub gpg_fingerprint: String,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub challenge_id: String,
    pub signature: String,
}

#[derive(Serialize)]
pub struct LoginResponse {
    pub session_token: String,
    pub user: AuthResponse,
}

pub async fn register(
    State(state): State<AppState>,
    Json(payload): Json<RegisterRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    // 1. Validate username format
    let username = payload.username.trim();
    if username.len() < 3 || username.len() > 30 {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Username must be between 3 and 30 characters" }))));
    }
    if !username.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Username can only contain letters, numbers, underscores, and hyphens" }))));
    }

    // 2. Extract fingerprint from public key
    let fingerprint = gpg::extract_gpg_fingerprint(&payload.public_gpg_key)
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": format!("Invalid GPG public key: {}", e) }))))?;

    // 3. Check if fingerprint is banned
    let banned_exists = sqlx::query(
        "SELECT 1 FROM banned_gpg_keys WHERE gpg_fingerprint = $1"
    )
    .bind(&fingerprint)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error checking ban list: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    if banned_exists.is_some() {
        return Err((StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": "This GPG key has been banned by the administrator" }))));
    }

    // 4. Check if user already exists
    let user_exists = sqlx::query(
        "SELECT 1 FROM users WHERE username = $1 OR gpg_fingerprint = $2"
    )
    .bind(username)
    .bind(&fingerprint)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error checking user existence: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    if user_exists.is_some() {
        return Err((StatusCode::CONFLICT, Json(serde_json::json!({ "error": "Username or GPG key fingerprint is already registered" }))));
    }

    // Admin registration through web forms is disabled for security.
    // Promote users to admin locally via the host CLI.
    let is_admin = false;


    // 6. Insert user into DB
    let row = sqlx::query(
        "INSERT INTO users (username, gpg_fingerprint, public_gpg_key, is_admin)
         VALUES ($1, $2, $3, $4)
         RETURNING id, username, gpg_fingerprint, is_admin, email, bio"
    )
    .bind(username)
    .bind(&fingerprint)
    .bind(&payload.public_gpg_key)
    .bind(is_admin)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        error!("DB error inserting user: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let user_id: Uuid = row.get("id");
    let user_username: String = row.get("username");
    let user_fpr: String = row.get("gpg_fingerprint");
    let user_is_admin: bool = row.get("is_admin");
    let user_email: Option<String> = row.try_get("email").unwrap_or(None);
    let user_bio: Option<String> = row.try_get("bio").unwrap_or(None);

    Ok((
        StatusCode::CREATED,
        Json(AuthResponse {
            user_id,
            username: user_username,
            gpg_fingerprint: user_fpr,
            is_admin: user_is_admin,
            email: user_email,
            bio: user_bio,
        }),
    ))
}

pub async fn get_challenge(
    State(state): State<AppState>,
    Json(payload): Json<ChallengeRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let username = payload.username.trim();

    // 1. Fetch user GPG fingerprint
    let row = sqlx::query(
        "SELECT gpg_fingerprint FROM users WHERE username = $1"
    )
    .bind(username)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error fetching user: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let row = match row {
        Some(r) => r,
        None => {
            // Anti-enumeration: return fake challenge with realistic deterministic fingerprint
            return Ok((
                StatusCode::OK,
                Json(ChallengeResponse {
                    challenge_id: Uuid::new_v4().to_string(),
                    challenge_text: format!("GItHome Challenge: {}", Uuid::new_v4()),
                    gpg_fingerprint: generate_fake_fingerprint(username),
                }),
            ));
        }
    };

    let gpg_fingerprint: String = row.get("gpg_fingerprint");

    // 2. Generate challenge
    let challenge_id = Uuid::new_v4().to_string();
    let challenge_value = format!("GItHome Challenge: {}", Uuid::new_v4());
    let expires_at = Utc::now() + chrono::Duration::minutes(30);

    // 3. Store in AppState
    {
        let mut challenges = state.active_challenges.lock().unwrap();
        let now = Utc::now();
        challenges.retain(|_, v| v.expires_at > now);
        challenges.insert(
            challenge_id.clone(),
            ChallengeInfo {
                gpg_fingerprint: gpg_fingerprint.clone(),
                challenge_value: challenge_value.clone(),
                expires_at,
            },
        );
    }

    Ok((
        StatusCode::OK,
        Json(ChallengeResponse {
            challenge_id,
            challenge_text: challenge_value,
            gpg_fingerprint,
        }),
    ))
}

pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    // 1. Retrieve challenge from AppState
    let challenge = {
        let mut challenges = state.active_challenges.lock().unwrap();
        
        // Cleanup expired challenges
        let now = Utc::now();
        challenges.retain(|_, v| v.expires_at > now);

        challenges.remove(&payload.challenge_id)
    };

    let challenge = match challenge {
        Some(c) => {
            if c.expires_at < Utc::now() {
                return Err((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Challenge expired" }))));
            }
            c
        }
        None => return Err((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Invalid or expired challenge ID" })))),
    };

    // 2. Fetch user's public key from DB
    let row = sqlx::query(
        "SELECT id, username, gpg_fingerprint, public_gpg_key, is_admin, email, bio FROM users WHERE gpg_fingerprint = $1"
    )
    .bind(&challenge.gpg_fingerprint)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        error!("DB error fetching key: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let user_id: Uuid = row.get("id");
    let username: String = row.get("username");
    let gpg_fingerprint: String = row.get("gpg_fingerprint");
    let public_gpg_key: String = row.get("public_gpg_key");
    let is_admin: bool = row.get("is_admin");
    let email: Option<String> = row.try_get("email").unwrap_or(None);
    let bio: Option<String> = row.try_get("bio").unwrap_or(None);

    // 3. Verify signature using GPG
    let verified_text = gpg::verify_gpg_signature(&public_gpg_key, &payload.signature, &challenge.challenge_value)
        .await
        .map_err(|e| {
            info!("Authentication failed: invalid signature: {}", e);
            (StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Signature verification failed" })))
        })?;

    // 4. Ensure verified text exactly matches the challenge value
    if verified_text.trim() != challenge.challenge_value.trim() {
        return Err((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Signature payload does not exactly match the generated challenge" }))));
    }

    // 5. Generate session token
    let session_token = uuid::Uuid::new_v4().to_string();
    let expires_at = Utc::now() + chrono::Duration::hours(24);

    sqlx::query("INSERT INTO web_sessions (session_token, user_id, expires_at) VALUES ($1, $2, $3)")
        .bind(&session_token)
        .bind(user_id)
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error creating session" }))))?;

    Ok((
        StatusCode::OK,
        Json(LoginResponse {
            session_token,
            user: AuthResponse {
                user_id,
                username,
                gpg_fingerprint,
                is_admin,
                email,
                bio,
            },
        }),
    ))
}

#[derive(Deserialize)]
pub struct LogoutRequest {
    pub session_token: String,
}

pub async fn logout(
    State(state): State<AppState>,
    Json(payload): Json<LogoutRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    sqlx::query(
        "DELETE FROM web_sessions WHERE session_token = $1"
    )
    .bind(&payload.session_token)
    .execute(&state.db)
    .await
    .map_err(|e| {
        error!("DB error deleting session: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    Ok((StatusCode::OK, Json(serde_json::json!({ "success": true }))))
}

#[derive(Deserialize)]
pub struct MeRequest {
    pub session_token: String,
}

pub async fn me(
    State(state): State<AppState>,
    Json(payload): Json<MeRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let row = sqlx::query(
        "SELECT u.id, u.username, u.gpg_fingerprint, u.is_admin, u.email, u.bio, s.expires_at
         FROM web_sessions s
         JOIN users u ON s.user_id = u.id
         WHERE s.session_token = $1"
    )
    .bind(&payload.session_token)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        error!("DB error verifying session: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Internal database error" })))
    })?;

    let row = match row {
        Some(r) => {
            let expires_at: chrono::DateTime<Utc> = r.get("expires_at");
            if expires_at < Utc::now() {
                // Cleanup expired session
                let _ = sqlx::query("DELETE FROM web_sessions WHERE session_token = $1")
                    .bind(&payload.session_token)
                    .execute(&state.db)
                    .await;
                return Err((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Session expired" }))));
            }
            r
        }
        None => return Err((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Invalid session" })))),
    };

    let user_id: Uuid = row.get("id");
    let username: String = row.get("username");
    let gpg_fingerprint: String = row.get("gpg_fingerprint");
    let is_admin: bool = row.get("is_admin");
    let email: Option<String> = row.try_get("email").unwrap_or(None);
    let bio: Option<String> = row.try_get("bio").unwrap_or(None);

    Ok((
        StatusCode::OK,
        Json(AuthResponse {
            user_id,
            username,
            gpg_fingerprint,
            is_admin,
            email,
            bio,
        }),
    ))
}

pub async fn get_user_from_session(db: &sqlx::PgPool, token: &str) -> Option<AuthResponse> {
    let row = sqlx::query(
        "SELECT u.id, u.username, u.gpg_fingerprint, u.is_admin, s.expires_at
         FROM web_sessions s
         JOIN users u ON s.user_id = u.id
         WHERE s.session_token = $1"
    )
    .bind(token)
    .fetch_optional(db)
    .await
    .ok()??;

    let expires_at: chrono::DateTime<Utc> = row.get("expires_at");
    if expires_at < Utc::now() {
        let _ = sqlx::query("DELETE FROM web_sessions WHERE session_token = $1")
            .bind(token)
            .execute(db)
            .await;
        return None;
    }

    Some(AuthResponse {
        user_id: row.get("id"),
        username: row.get("username"),
        gpg_fingerprint: row.get("gpg_fingerprint"),
        is_admin: row.get("is_admin"),
        email: row.try_get("email").unwrap_or(None),
        bio: row.try_get("bio").unwrap_or(None),
    })
}

pub async fn get_auth_user(headers: &axum::http::HeaderMap, db: &sqlx::PgPool) -> Result<AuthResponse, StatusCode> {
    // 1. Try Authorization Bearer token
    if let Some(auth_header) = headers.get("Authorization").and_then(|h| h.to_str().ok()) {
        if auth_header.starts_with("Bearer ") {
            let token = &auth_header[7..];
            if let Some(user) = get_user_from_session(db, token).await {
                return Ok(user);
            }
        }
    }

    // 2. Try X-Session-Token custom header
    if let Some(token_header) = headers.get("X-Session-Token").and_then(|h| h.to_str().ok()) {
        if let Some(user) = get_user_from_session(db, token_header).await {
            return Ok(user);
        }
    }

    Err(StatusCode::UNAUTHORIZED)
}

#[derive(Deserialize)]
pub struct UpdateProfileRequest {
    pub email: Option<String>,
    pub bio: Option<String>,
}

pub async fn update_profile(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(payload): Json<UpdateProfileRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    sqlx::query("UPDATE users SET email = $1, bio = $2 WHERE id = $3")
        .bind(&payload.email)
        .bind(&payload.bio)
        .bind(user.user_id)
        .execute(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error updating profile" }))))?;

    Ok((StatusCode::OK, Json(serde_json::json!({ "message": "Profile updated successfully" }))))
}

#[derive(Serialize)]
pub struct SessionInfo {
    pub id: Uuid,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_activity_at: chrono::DateTime<chrono::Utc>,
    pub expires_at: chrono::DateTime<chrono::Utc>,
    pub is_current: bool,
}

pub async fn list_sessions(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<SessionInfo>>, (StatusCode, Json<serde_json::Value>)> {
    let current_token = headers
        .get("Authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or((StatusCode::UNAUTHORIZED, Json(serde_json::json!({ "error": "Missing token" }))))?;

    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let rows = sqlx::query(
        "SELECT id, session_token, created_at, last_activity_at, expires_at FROM web_sessions WHERE user_id = $1"
    )
    .bind(user.user_id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    let mut sessions = Vec::new();
    for r in rows {
        use sqlx::Row;
        sessions.push(SessionInfo {
            id: r.try_get("id").unwrap_or_default(),
            created_at: r.try_get("created_at").unwrap_or_else(|_| chrono::Utc::now()),
            last_activity_at: r.try_get("last_activity_at").unwrap_or_else(|_| chrono::Utc::now()),
            expires_at: r.try_get("expires_at").unwrap_or_else(|_| chrono::Utc::now()),
            is_current: r.try_get::<String, _>("session_token").unwrap_or_default() == current_token,
        });
    }

    Ok(Json(sessions))
}

pub async fn revoke_session(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    axum::extract::Path(session_id): axum::extract::Path<Uuid>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    sqlx::query("DELETE FROM web_sessions WHERE id = $1 AND user_id = $2")
        .bind(session_id)
        .bind(user.user_id)
        .execute(&state.db)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "DB error" }))))?;

    Ok(Json(serde_json::json!({ "message": "Session revoked" })))
}
