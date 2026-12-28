use std::{env, io, time::Duration};

use service::Server;
use tokio::{process::Command, time::sleep};

/// How long the window takes to connect, at most.
const START_TIMEOUT: Duration = Duration::from_secs(3);
const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// Opens the window, or brings the open one forward. The token comes from the click, and GNOME
/// ignores the window without it.
pub async fn open(server: &Server, token: Option<String>) {
  if let Err(err) = open_or_retry(server, token.as_deref()).await {
    eprintln!("Failed to open the window: {err}");
  }
}

async fn open_or_retry(server: &Server, token: Option<&str>) -> io::Result<()> {
  launch(token).await?;

  // A window that is still closing takes the request with it
  if !connects(server).await {
    launch(token).await?;
  }

  Ok(())
}

async fn connects(server: &Server) -> bool {
  let polls = START_TIMEOUT.as_millis() / POLL_INTERVAL.as_millis();

  for _ in 0..polls {
    if server.has_window() {
      return true;
    }

    sleep(POLL_INTERVAL).await;
  }

  false
}

/// Runs the window outside of the service's unit, so it survives the service.
async fn launch(token: Option<&str>) -> io::Result<()> {
  // An update replaces this program while it runs, but its folder stays
  let program = env::current_exe()?;
  let window = program.with_file_name("window");
  let mut command = Command::new("systemd-run");
  command.args(["--user", "--quiet", "--collect"]);

  if let Some(token) = token {
    command.arg(format!("--setenv=XDG_ACTIVATION_TOKEN={token}"));
  }

  let status = command.arg("--").arg(window).status().await?;

  if !status.success() {
    return Err(io::Error::other("systemd-run failed"));
  }

  Ok(())
}
