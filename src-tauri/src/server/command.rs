use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

use super::error::ApiError;

/// Runs a program and returns its stdout, treating a non-zero exit as an error. The C locale
/// keeps the output parseable.
pub async fn run(tauri: &AppHandle, program: &str, args: &[&str]) -> Result<String, ApiError> {
  let output = tauri.shell().command(program).args(args).env("LC_ALL", "C").output().await?;

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr);

    return Err(ApiError::Internal(format!("{program} failed: {}", stderr.trim())));
  }

  Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}
