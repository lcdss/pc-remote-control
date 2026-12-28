use std::{
  collections::BTreeMap,
  fs,
  io::{self, ErrorKind},
  path::PathBuf,
  sync::{Mutex, MutexGuard, PoisonError},
};

use serde::{Deserialize, Serialize};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Data {
  /// By monitor id, then by input code.
  input_names: BTreeMap<String, BTreeMap<u8, String>>,
}

/// What the user configured, shared by every paired device.
pub struct Settings {
  path: PathBuf,
  data: Mutex<Data>,
}

impl Settings {
  pub fn load(path: PathBuf) -> io::Result<Self> {
    let data = match fs::read(&path) {
      Ok(json) => serde_json::from_slice(&json)?,
      Err(err) if err.kind() == ErrorKind::NotFound => Data::default(),
      Err(err) => return Err(err),
    };

    Ok(Self { path, data: Mutex::new(data) })
  }

  pub fn input_name(&self, monitor: &str, code: u8) -> Option<String> {
    self.data().input_names.get(monitor)?.get(&code).cloned()
  }

  /// An empty name goes back to the monitor's own name for the input.
  pub fn rename_input(&self, monitor: &str, code: u8, name: &str) -> io::Result<()> {
    self.change(|data| {
      let names = data.input_names.entry(monitor.into()).or_default();

      if name.is_empty() {
        names.remove(&code);
      } else {
        names.insert(code, name.into());
      }
    })
  }

  fn data(&self) -> MutexGuard<'_, Data> {
    self.data.lock().unwrap_or_else(PoisonError::into_inner)
  }

  /// Keeps the change only if it reached the disk.
  fn change<T>(&self, apply: impl FnOnce(&mut Data) -> T) -> io::Result<T> {
    let mut current = self.data();
    let mut changed = current.clone();
    let result = apply(&mut changed);
    let temporary = self.path.with_extension("json.tmp");

    if let Some(dir) = self.path.parent() {
      fs::create_dir_all(dir)?;
    }

    fs::write(&temporary, serde_json::to_vec_pretty(&changed)?)?;
    fs::rename(&temporary, &self.path)?;
    *current = changed;

    Ok(result)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn test_path(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pc-remote-control-{}", std::process::id()));

    dir.join(name).join("settings.json")
  }

  #[test]
  fn input_names_survive_a_restart_until_cleared() {
    let path = test_path("input-names");
    let settings = Settings::load(path.clone()).unwrap();

    settings.rename_input("DEL:1", 0x11, "Xbox").unwrap();
    assert_eq!(Settings::load(path.clone()).unwrap().input_name("DEL:1", 0x11).unwrap(), "Xbox");

    settings.rename_input("DEL:1", 0x11, "").unwrap();
    assert_eq!(Settings::load(path).unwrap().input_name("DEL:1", 0x11), None);
  }
}
