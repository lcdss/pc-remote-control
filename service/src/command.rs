use tokio::process::Command;

use crate::error::Error;

/// Runs a program and returns its stdout, treating a non-zero exit as an error. The C locale
/// keeps the output parseable.
pub async fn run(program: &str, args: &[&str]) -> Result<String, Error> {
  let output = Command::new(program).args(args).env("LC_ALL", "C").output().await?;

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr);

    return Err(Error::Internal(format!("{program} failed: {}", stderr.trim())));
  }

  Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}
