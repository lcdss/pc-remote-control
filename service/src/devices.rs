use std::{
  collections::HashMap,
  net::IpAddr,
  sync::{
    Arc, Mutex, MutexGuard, PoisonError,
    atomic::{AtomicU64, Ordering},
  },
  time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tokio::sync::{oneshot, watch};

use crate::error::Error;

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
  id: u64,
  name: Option<String>,
  /// Missing for the PC itself.
  address: Option<IpAddr>,
  /// Milliseconds since the Unix epoch.
  connected_at: u64,
}

const MAX_NAME_LENGTH: usize = 40;

/// The name a device gave itself, fit to show. Nothing when it's empty.
pub fn clean_name(name: &str) -> Option<String> {
  let visible: String = name.chars().filter(|character| !character.is_control()).collect();
  let name: String = visible.trim().chars().take(MAX_NAME_LENGTH).collect();

  Some(name).filter(|name| !name.is_empty())
}

/// Which connection of a running app this is.
pub struct Attempt {
  /// Random, and the same for as long as the app runs.
  pub app: String,
  /// Grows with every attempt.
  pub number: u64,
}

struct Current {
  device: u64,
  attempt: u64,
  _replaced: oneshot::Sender<()>,
}

/// The devices connected right now.
#[derive(Clone, Default)]
pub struct Devices {
  connected: watch::Sender<Vec<Device>>,
  /// By app.
  current: Arc<Mutex<HashMap<String, Current>>>,
  last_id: Arc<AtomicU64>,
}

/// Keeps a device in the list until dropped.
pub struct Presence {
  pub id: u64,
  app: String,
  devices: Devices,
  /// Ends when a newer connection of the same app takes over.
  pub replaced: oneshot::Receiver<()>,
}

impl Devices {
  pub fn subscribe(&self) -> watch::Receiver<Vec<Device>> {
    self.connected.subscribe()
  }

  /// Replaces the app's older connection. An app can't cancel an attempt it gave up on, so one that
  /// arrives after a newer one is refused.
  pub fn connect(
    &self,
    attempt: Attempt,
    name: Option<String>,
    address: IpAddr,
  ) -> Result<Presence, Error> {
    let Attempt { app, number } = attempt;
    let mut current = self.current();
    let latest = current.get(&app).map(|current| current.attempt);

    if latest.is_some_and(|latest| latest >= number) {
      return Err(Error::Outdated);
    }

    let id = self.last_id.fetch_add(1, Ordering::Relaxed);
    let (sender, replaced) = oneshot::channel();
    let older =
      current.insert(app.clone(), Current { device: id, attempt: number, _replaced: sender });
    let since_epoch = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let device = Device {
      id,
      name,
      address: Some(address).filter(|address| !address.is_loopback()),
      connected_at: u64::try_from(since_epoch.as_millis()).unwrap_or_default(),
    };

    self.connected.send_modify(|connected| {
      connected.retain(|device| older.as_ref().is_none_or(|older| older.device != device.id));
      connected.push(device);
    });

    Ok(Presence { id, app, devices: self.clone(), replaced })
  }

  pub fn rename(&self, id: u64, name: &str) -> Result<(), Error> {
    let name = clean_name(name).ok_or_else(|| Error::BadRequest("The name is empty".into()))?;

    self.connected.send_modify(|connected| {
      connected.iter_mut().filter(|device| device.id == id).for_each(|device| {
        device.name = Some(name.clone());
      });
    });

    Ok(())
  }

  /// Whether the window on this PC is connected.
  pub fn has_window(&self) -> bool {
    self.connected.borrow().iter().any(|device| device.address.is_none())
  }

  fn current(&self) -> MutexGuard<'_, HashMap<String, Current>> {
    self.current.lock().unwrap_or_else(PoisonError::into_inner)
  }
}

impl Drop for Presence {
  fn drop(&mut self) {
    let mut current = self.devices.current();

    if current.get(&self.app).is_some_and(|current| current.device == self.id) {
      current.remove(&self.app);
    }

    self.devices.connected.send_if_modified(|connected| {
      let before = connected.len();
      connected.retain(|device| device.id != self.id);
      connected.len() != before
    });
  }
}
