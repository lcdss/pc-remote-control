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
    let mut daemon = Command::new("dbus-daemon")
      .args(["--session", "--nofork", "--print-address"])
      .stdout(Stdio::piped())
      .spawn()
      .unwrap();
    let mut address = String::new();
    BufReader::new(daemon.stdout.take().unwrap()).read_line(&mut address).unwrap();

    Self { daemon, address: address.trim().into() }
  }

  pub fn session(&self) -> Builder<'static> {
    Builder::address(self.address.as_str())
  }
}

impl Drop for Bus {
  fn drop(&mut self) {
    let _ = self.daemon.kill();
    let _ = self.daemon.wait();
  }
}
