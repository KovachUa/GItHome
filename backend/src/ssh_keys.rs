use crate::auth::get_auth_user;
use crate::AppState;
use axum::{
    extract::{State, Path as AxumPath},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use chrono::{DateTime, Utc};
use tracing::error;
use sqlx::Row;
use sha2::{Sha256, Digest};
use base64::{engine::general_purpose::STANDARD, Engine};

#[derive(Serialize)]
pub struct SshKeyResponse {
    pub id: Uuid,
    pub title: String,
    pub ssh_key: String,
    pub fingerprint: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct AddSshKeyRequest {
    pub title: String,
    pub ssh_key: String,
}

pub async fn list_ssh_keys(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let keys_records = sqlx::query(
        "SELECT id, title, ssh_key, fingerprint, created_at FROM ssh_keys WHERE user_id = $1 ORDER BY created_at DESC",
    )
    .bind(user.user_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| {
        error!("Failed to fetch SSH keys: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Database error" })))
    })?;

    let keys: Vec<SshKeyResponse> = keys_records.into_iter().map(|rec| SshKeyResponse {
        id: rec.try_get("id").unwrap_or_default(),
        title: rec.try_get("title").unwrap_or_default(),
        ssh_key: rec.try_get("ssh_key").unwrap_or_default(),
        fingerprint: rec.try_get("fingerprint").unwrap_or_default(),
        created_at: rec.try_get("created_at").unwrap_or_else(|_| Utc::now()),
    }).collect();

    Ok(Json(keys))
}

pub async fn add_ssh_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<AddSshKeyRequest>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let key_parts: Vec<&str> = payload.ssh_key.trim().split_whitespace().collect();
    if key_parts.len() < 2 {
        return Err((StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid SSH key format" }))));
    }
    
    let base64_data = key_parts[1];
    let decoded = STANDARD.decode(base64_data).map_err(|_| {
        (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": "Invalid base64 in SSH key" })))
    })?;
    
    let mut hasher = Sha256::new();
    hasher.update(&decoded);
    let result = hasher.finalize();
    
    // OpenSSH uses base64 without padding for SHA256 fingerprints
    let b64_fingerprint = STANDARD.encode(result).trim_end_matches('=').to_string();
    let fingerprint = format!("SHA256:{}", b64_fingerprint);

    let id: Uuid = sqlx::query(
        "INSERT INTO ssh_keys (user_id, ssh_key, fingerprint, title) VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(user.user_id)
    .bind(payload.ssh_key.trim())
    .bind(&fingerprint)
    .bind(&payload.title)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        error!("Failed to insert SSH key: {}", e);
        (StatusCode::CONFLICT, Json(serde_json::json!({ "error": "This key already exists or invalid" })))
    })?
    .try_get("id")
    .unwrap_or_default();

    Ok((StatusCode::CREATED, Json(serde_json::json!({
        "id": id,
        "title": payload.title,
        "fingerprint": fingerprint
    }))))
}

pub async fn delete_ssh_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Unauthorized" })))
    })?;

    let result = sqlx::query(
        "DELETE FROM ssh_keys WHERE id = $1 AND user_id = $2"
    )
    .bind(id)
    .bind(user.user_id)
    .execute(&state.db)
    .await
    .map_err(|e| {
        error!("Failed to delete SSH key: {}", e);
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "Database error" })))
    })?;

    if result.rows_affected() == 0 {
        return Err((StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "Key not found" }))));
    }

    Ok(Json(serde_json::json!({ "message": "Key deleted successfully" })))
}
