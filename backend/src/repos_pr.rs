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

    verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Repository not found or access denied" }))))?;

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
    verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Repository not found or access denied" }))))?;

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
