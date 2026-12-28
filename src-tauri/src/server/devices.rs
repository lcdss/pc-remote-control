use std::{
  net::IpAddr,
  sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
  },
  time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tokio::sync::watch;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
  id: u64,
  name: Option<String>,
  /// Missing for the PC itself.
  address: Option<IpAddr>,
  /// Milliseconds since the Unix epoch.
  connected_at: u128,
}

/// The devices following the event stream right now.
#[derive(Clone, Default)]
pub struct Devices {
  connected: watch::Sender<Vec<Device>>,
  last_id: Arc<AtomicU64>,
}

/// Keeps a device in the list until dropped.
pub struct Presence {
  id: u64,
  devices: Devices,
}

impl Devices {
  pub fn subscribe(&self) -> watch::Receiver<Vec<Device>> {
    self.connected.subscribe()
  }

  pub fn connect(&self, name: Option<String>, address: Option<IpAddr>) -> Presence {
    let id = self.last_id.fetch_add(1, Ordering::Relaxed);
    let connected_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let address = address.filter(|address| !address.is_loopback());

    self
      .connected
      .send_modify(|connected| connected.push(Device { id, name, address, connected_at }));

    Presence { id, devices: self.clone() }
  }
}

impl Drop for Presence {
  fn drop(&mut self) {
    self.devices.connected.send_modify(|connected| connected.retain(|device| device.id != self.id));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn disconnecting_removes_only_that_device() {
    let devices = Devices::default();
    let names = || -> Vec<_> {
      devices.subscribe().borrow().iter().map(|device| device.name.clone().unwrap()).collect()
    };
    let first = devices.connect(Some("Phone".into()), None);
    let _second = devices.connect(Some("Phone 2".into()), None);

    assert_eq!(names(), ["Phone", "Phone 2"]);

    drop(first);

    assert_eq!(names(), ["Phone 2"]);
  }
}
