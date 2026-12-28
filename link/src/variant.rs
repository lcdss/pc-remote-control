use std::{env, path::PathBuf};

/// The names and places that keep two installed versions of the app apart.
#[derive(Debug, PartialEq)]
pub struct Variant {
  /// Also names the settings folder.
  pub id: &'static str,
  /// For TCP and for the search on the local network.
  pub port: u16,
  /// The systemd user unit.
  pub unit: &'static str,
}

pub const TRIAL: Variant = Variant {
  id: "dev.lcss.pcremotecontrol.next",
  port: 1112,
  unit: "pc-remote-control-next.service",
};

pub const FINAL: Variant =
  Variant { id: "dev.lcss.pcremotecontrol", port: 1111, unit: "pc-remote-control.service" };

impl Variant {
  pub fn by_id(id: &str) -> Option<&'static Self> {
    [&TRIAL, &FINAL].into_iter().find(|variant| variant.id == id)
  }

  /// Holds the key and the settings. Missing without a home folder.
  pub fn config_dir(&self) -> Option<PathBuf> {
    let configured = env::var_os("XDG_CONFIG_HOME").map(PathBuf::from);
    let base = configured
      .filter(|path| path.is_absolute())
      .or_else(|| Some(env::home_dir()?.join(".config")))?;

    Some(base.join(self.id))
  }

  /// Holds the service's program and the window's.
  pub fn install_dir(&self) -> Option<PathBuf> {
    Some(env::home_dir()?.join(".local/apps").join(self.id))
  }
}
