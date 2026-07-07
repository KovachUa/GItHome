pub async fn get_pull_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, pr_id)): AxumPath<(Uuid, Uuid)>,
) -> Result<Json<PullRequestInfo>, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Repository not found or access denied" }))))?;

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
    
    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Repository not found or access denied" }))))?;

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
