use std::{
  io::{BufRead, BufReader},
  process::{Child, Command, Stdio},
};

use zbus::connection::Builder;

/// A bus of the test's own, so it never meets the real programs.
pub struct Bus {
  daemon: Child,
  address: String,
}

impl Bus {
  pub fn start() -> Self {
    Self::listen(&[])
  }

  /// What a desktop does when its user logs out. Everyone loses their connection.
  pub fn restart(&mut self) {
    self.stop();
    *self = Self::listen(&[&format!("--address={}", self.address)]);
  }

  fn listen(options: &[&str]) -> Self {
    let mut daemon = Command::new("dbus-daemon")
      .args(["--session", "--nofork", "--print-address"])
      .args(options)
      .stdout(Stdio::piped())
      .spawn()
      .unwrap();
    let mut address = String::new();
    BufReader::new(daemon.stdout.take().unwrap()).read_line(&mut address).unwrap();

    // The rest identifies this daemon, and one started later has another
    let address = address.trim().split(',').next().unwrap().into();

    Self { daemon, address }
  }

  pub fn session(&self) -> Builder<'static> {
    self.sessions()()
  }

  /// Reaches the bus again after a restart.
  pub fn sessions(&self) -> impl Fn() -> Builder<'static> + Send + Sync + use<> {
    let address = self.address.clone();
    move || Builder::address(address.as_str())
  }

  fn stop(&mut self) {
    let _ = self.daemon.kill();
    let _ = self.daemon.wait();
  }
}

impl Drop for Bus {
  fn drop(&mut self) {
    self.stop();
  }
}
