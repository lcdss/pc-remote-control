use std::{
  collections::BTreeMap,
  fs,
  io::{self, ErrorKind},
  path::PathBuf,
  sync::{Mutex, MutexGuard, PoisonError},
};

use serde::{Deserialize, Serialize};

use crate::{error::Error, state::MonitorChange};

/// What to change on the sound. Anything left out stays as it is.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SoundChange {
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub output: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub volume: Option<u8>,
}

impl SoundChange {
  pub fn validate(&self) -> Result<(), Error> {
    if self.volume.is_some_and(|volume| volume > 100) {
      return Err(Error::BadRequest("Volume out of bounds".into()));
    }

    Ok(())
  }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct PresetContent {
  name: String,
  /// By monitor id.
  pub monitors: BTreeMap<String, MonitorChange>,
  #[serde(default)]
  pub sound: SoundChange,
}

impl PresetContent {
  fn validate(&self) -> Result<(), Error> {
    if self.name.trim().is_empty() {
      return Err(Error::BadRequest("A preset needs a name".into()));
    }

    self.sound.validate()?;
    self.monitors.values().try_for_each(MonitorChange::validate)
  }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Preset {
  pub id: String,
  #[serde(flatten)]
  pub content: PresetContent,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Data {
  /// By monitor id, then by input code.
  input_names: BTreeMap<String, BTreeMap<u8, String>>,
  presets: Vec<Preset>,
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

  pub fn presets(&self) -> Vec<Preset> {
    self.data().presets.clone()
  }

  pub fn preset(&self, id: &str) -> Result<Preset, Error> {
    self.data().presets.iter().find(|preset| preset.id == id).cloned().ok_or_else(preset_not_found)
  }

  pub fn create_preset(&self, content: PresetContent) -> Result<(), Error> {
    content.validate()?;

    let id = getrandom::u64().map_err(io::Error::from)?;
    let preset = Preset { id: format!("{id:016x}"), content };

    Ok(self.change(|data| data.presets.push(preset))?)
  }

  pub fn replace_preset(&self, id: &str, content: PresetContent) -> Result<(), Error> {
    content.validate()?;

    let replaced = self.change(|data| {
      let preset = data.presets.iter_mut().find(|preset| preset.id == id)?;
      preset.content = content;
      Some(())
    })?;

    replaced.ok_or_else(preset_not_found)
  }

  pub fn remove_preset(&self, id: &str) -> io::Result<()> {
    self.change(|data| data.presets.retain(|preset| preset.id != id))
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

fn preset_not_found() -> Error {
  Error::NotFound("Preset not found".into())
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

  #[test]
  fn presets_survive_a_restart() {
    let path = test_path("presets");
    let settings = Settings::load(path.clone()).unwrap();
    let content: PresetContent = serde_json::from_str(
      r#"{"name":"Movie","monitors":{"DEL:1":{"brightness":10},"GSM:1":{"power":false}}}"#,
    )
    .unwrap();

    settings.create_preset(content.clone()).unwrap();

    let restarted = Settings::load(path).unwrap().presets();

    assert_eq!(restarted, settings.presets());
    assert_eq!(restarted[0].content, content);
  }
}
