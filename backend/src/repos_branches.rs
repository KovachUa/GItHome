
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

    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Repository not found or access denied" })))
    })?;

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

    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Repository not found or access denied" })))
    })?;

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

    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Repository not found or access denied" })))
    })?;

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

    let (repo_name, owner_username) = verify_repo_access(id, user.user_id, &state.db).await.map_err(|status| {
        (status, Json(serde_json::json!({ "error": "Repository not found or access denied" })))
    })?;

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
