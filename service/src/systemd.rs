use std::{env, fs, io, os::unix::net::UnixDatagram, path::Path};

use link::Variant;
use tokio::process::Command;

pub const PROGRAM: &str = "pc-remote-service";

/// Tells systemd that devices can connect. Does nothing outside of a unit.
pub fn notify_ready() {
  let Some(socket) = env::var_os("NOTIFY_SOCKET") else {
    return;
  };
  let sent = UnixDatagram::unbound().and_then(|sender| sender.send_to(b"READY=1", socket));

  if let Err(err) = sent {
    eprintln!("systemd won't know that the service started: {err}");
  }
}

/// Copies this program to its place and writes its unit, without starting it.
pub async fn install(variant: &Variant) -> io::Result<()> {
  let no_home = || io::Error::other("No home folder");
  let program = variant.install_dir().ok_or_else(no_home)?.join(PROGRAM);
  let units = env::home_dir().ok_or_else(no_home)?.join(".config/systemd/user");

  replace(&program, |temporary| fs::copy(env::current_exe()?, temporary).map(drop))?;
  replace(&units.join(variant.unit), |temporary| fs::write(temporary, unit(variant, &program)))?;
  systemctl(&["daemon-reload"]).await?;

  if starts_with_pc(variant).await {
    // The link of an earlier version can hang from another target
    systemctl(&["--quiet", "reenable", variant.unit]).await?;
  }

  println!("Installed {} and {}", program.display(), variant.unit);

  Ok(())
}

/// A running program can't be written over, only replaced.
fn replace(path: &Path, write: impl FnOnce(&Path) -> io::Result<()>) -> io::Result<()> {
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir)?;
  }

  let temporary = path.with_extension("tmp");
  write(&temporary)?;
  fs::rename(&temporary, path)
}

/// Installers of system packages print it too.
pub fn unit(variant: &Variant, program: &Path) -> String {
  format!(
    "[Unit]
Description=PC Remote Control

[Service]
Type=notify
ExecStart=\"{program}\" run {id}
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
",
    program = program.display(),
    id = variant.id,
  )
}

pub async fn starts_with_pc(variant: &Variant) -> bool {
  let status = Command::new("systemctl")
    .args(["--user", "--quiet", "is-enabled", variant.unit])
    .status()
    .await;

  status.is_ok_and(|status| status.success())
}

pub async fn set_start_with_pc(variant: &Variant, starts: bool) -> io::Result<()> {
  systemctl(&["--quiet", if starts { "enable" } else { "disable" }, variant.unit]).await
}

async fn systemctl(args: &[&str]) -> io::Result<()> {
  let status = Command::new("systemctl").arg("--user").args(args).status().await?;

  if !status.success() {
    return Err(io::Error::other(format!("systemctl {} failed", args.join(" "))));
  }

  Ok(())
}
