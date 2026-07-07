use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use uuid::Uuid;

/// Extracts the hex fingerprint of a public GPG key by importing it into a temporary keyring.
/// Returns the fingerprint in uppercase.
pub async fn extract_gpg_fingerprint(public_key: &str) -> Result<String, String> {
    let normalized_key = normalize_public_key(public_key);
    println!("DEBUG: extract_gpg_fingerprint called with key len: {}", normalized_key.len());
    println!("DEBUG: key starts with: {:?}", &normalized_key[..std::cmp::min(100, normalized_key.len())]);
    
    let uuid = Uuid::new_v4();
    let temp_dir = std::env::temp_dir().join(format!("githome_gpg_{}", uuid));
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
    std::fs::set_permissions(&temp_dir, std::fs::Permissions::from_mode(0o700))
        .map_err(|e| e.to_string())?;

    // Run gpg --homedir <dir> --import to import the public key
    let mut child = Command::new("gpg")
        .arg("--homedir")
        .arg(&temp_dir)
        .arg("--import")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to spawn gpg import: {}", e))?;

    {
        let mut stdin = child.stdin.take().ok_or("failed to get stdin for import")?;
        stdin.write_all(normalized_key.as_bytes()).await.map_err(|e| e.to_string())?;
    }

    let output = child.wait_with_output().await.map_err(|e| e.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let _ = std::fs::remove_dir_all(&temp_dir);
        return Err(format!("GPG import failed: {}", stderr));
    }

    // Run gpg --homedir <dir> --list-keys --with-colons to extract the fingerprint
    let list_output = Command::new("gpg")
        .arg("--homedir")
        .arg(&temp_dir)
        .arg("--list-keys")
        .arg("--with-colons")
        .output()
        .await
        .map_err(|e| e.to_string())?;

    let _ = std::fs::remove_dir_all(&temp_dir);

    if !list_output.status.success() {
        return Err("failed to list keys".to_string());
    }

    let stdout = String::from_utf8_lossy(&list_output.stdout);
    for line in stdout.lines() {
        let parts: Vec<&str> = line.split(':').collect();
        if parts.first() == Some(&"fpr") {
            if let Some(fpr) = parts.get(9) {
                if !fpr.is_empty() {
                    return Ok(fpr.to_string().to_uppercase());
                }
            }
        }
    }

    Err("no fingerprint found in public key".to_string())
}

/// Verifies a clearsigned GPG message against a public key.
/// Returns the verified cleartext message contents if the signature is valid.
pub async fn verify_gpg_signature(
    public_key: &str,
    signature_or_message: &str,
    expected_challenge: &str,
) -> Result<String, String> {
    let normalized_key = normalize_public_key(public_key);
    println!("DEBUG: verify_gpg_signature called with signature len: {}", signature_or_message.len());
    println!("DEBUG: signature content:\n{:?}", signature_or_message);
    
    let uuid = Uuid::new_v4();
    let temp_dir = std::env::temp_dir().join(format!("githome_verify_{}", uuid));
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
    std::fs::set_permissions(&temp_dir, std::fs::Permissions::from_mode(0o700))
        .map_err(|e| e.to_string())?;

    // 1. Import public key into temp keyring
    let mut import_child = Command::new("gpg")
        .arg("--homedir")
        .arg(&temp_dir)
        .arg("--import")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to spawn gpg import: {}", e))?;

    {
        let mut stdin = import_child.stdin.take().ok_or("failed to get stdin for import")?;
        stdin.write_all(normalized_key.as_bytes()).await.map_err(|e| e.to_string())?;
    }

    let import_output = import_child.wait_with_output().await.map_err(|e| e.to_string())?;
    if !import_output.status.success() {
        let stderr = String::from_utf8_lossy(&import_output.stderr);
        let _ = std::fs::remove_dir_all(&temp_dir);
        return Err(format!("GPG public key import failed: {}", stderr));
    }

    // Check if it is a clearsigned message
    let is_clearsigned = signature_or_message.contains("-----BEGIN PGP SIGNED MESSAGE-----");

    if is_clearsigned {
        // 2. Decrypt/verify clearsigned message
        let mut verify_child = Command::new("gpg")
            .arg("--homedir")
            .arg(&temp_dir)
            .arg("--decrypt")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("failed to spawn gpg decrypt: {}", e))?;

        {
            let mut stdin = verify_child.stdin.take().ok_or("failed to get stdin for verify")?;
            stdin.write_all(signature_or_message.as_bytes()).await.map_err(|e| e.to_string())?;
        }

        let verify_output = verify_child.wait_with_output().await.map_err(|e| e.to_string())?;
        let _ = std::fs::remove_dir_all(&temp_dir);

        if !verify_output.status.success() {
            let stderr = String::from_utf8_lossy(&verify_output.stderr);
            return Err(format!("GPG signature verification failed: {}", stderr));
        }

        let stdout = String::from_utf8_lossy(&verify_output.stdout);
        Ok(stdout.to_string())
    } else {
        // 2. Verify as detached signature
        let trimmed = signature_or_message.trim();
        let mut formatted_sig = trimmed.to_string();
        if !formatted_sig.starts_with("-----BEGIN PGP SIGNATURE-----") {
            formatted_sig = format!(
                "-----BEGIN PGP SIGNATURE-----\n\n{}\n-----END PGP SIGNATURE-----\n",
                trimmed
            );
        }

        let sig_path = temp_dir.join("signature.sig");
        let data_path = temp_dir.join("data.txt");

        std::fs::write(&sig_path, formatted_sig.as_bytes()).map_err(|e| e.to_string())?;
        std::fs::write(&data_path, expected_challenge.as_bytes()).map_err(|e| e.to_string())?;

        let verify_output = Command::new("gpg")
            .arg("--homedir")
            .arg(&temp_dir)
            .arg("--verify")
            .arg(&sig_path)
            .arg(&data_path)
            .output()
            .await
            .map_err(|e| e.to_string())?;

        let _ = std::fs::remove_dir_all(&temp_dir);

        if !verify_output.status.success() {
            let stderr = String::from_utf8_lossy(&verify_output.stderr);
            return Err(format!("GPG detached signature verification failed: {}", stderr));
        }

        Ok(expected_challenge.to_string())
    }
}

/// Normalizes public key. If it lacks PGP armor headers, it wraps them.
fn normalize_public_key(public_key: &str) -> String {
    let trimmed = public_key.trim();
    if trimmed.starts_with("-----BEGIN PGP") {
        trimmed.to_string()
    } else {
        let mut wrapped = String::new();
        wrapped.push_str("-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n");
        wrapped.push_str(trimmed);
        wrapped.push_str("\n-----END PGP PUBLIC KEY BLOCK-----\n");
        wrapped
    }
}
