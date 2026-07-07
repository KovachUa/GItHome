pub async fn merge_pull_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((id, pr_id)): AxumPath<(Uuid, Uuid)>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let user = get_auth_user(&headers, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Unauthorized" }))))?;
    
    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| (status, Json(serde_json::json!({ "error": "Repository not found or access denied" }))))?;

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
