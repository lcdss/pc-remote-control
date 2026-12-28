//! What TSX can't do: read the PC's key, start its service, and find and wake the PC.

use std::{fs, io, process::Command};

use link::{Local, Variant, discovery, search_port, wake};
use nsh_core::prelude::*;

#[native_module("pc-link")]
fn native(registry: &mut Registry) {
  registry.module::<PcLink>();
}

/// The service on this same PC.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct LocalPc {
  pub address: String,
  pub key: String,
}

/// A PC on the local network that this device can pair with.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct FoundPc {
  pub name: String,
  pub address: String,
}

/// Reaches the PC beyond its connection. `id` is the app's own.
#[module]
pub struct PcLink;

#[module]
impl PcLink {
  /// The port the service uses.
  pub fn port(id: String) -> Result<u16, String> {
    Ok(variant(&id).map_err(text)?.port)
  }

  /// Starts the service, which does nothing if it already runs. Resolves once devices can connect.
  pub async fn start_service(id: String) -> Result<(), String> {
    off_thread(move || start_service(variant(&id)?)).await
  }

  /// Reads how to reach the service on this PC.
  pub async fn read_local(id: String) -> Result<LocalPc, String> {
    off_thread(move || read_local(variant(&id)?)).await
  }

  /// The address of the PC with this key on the local network.
  pub async fn find(id: String, key: String) -> Result<Option<String>, String> {
    off_thread(move || discovery::find_pc(&key, search_port(variant(&id)?))).await
  }

  /// The first PC on the local network to answer, other than the known addresses.
  pub async fn find_pairable(id: String, known: Vec<String>) -> Result<Option<FoundPc>, String> {
    off_thread(move || {
      let found = discovery::find_pairable(search_port(variant(&id)?), &known)?;
      Ok(found.map(|pc| FoundPc { name: pc.name, address: pc.address }))
    })
    .await
  }

  /// Turns the PC on.
  pub async fn wake(mac: String, broadcast: String) -> Result<(), String> {
    off_thread(move || {
      let broadcast = broadcast.parse().map_err(io::Error::other)?;
      wake::wake(&mac, broadcast)
    })
    .await
  }
}

async fn off_thread<T: Send + 'static>(
  work: impl FnOnce() -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
  blocking(work).await.map_err(|err| err.to_string())?.map_err(text)
}

#[allow(clippy::needless_pass_by_value)]
fn text(err: io::Error) -> String {
  err.to_string()
}

fn variant(id: &str) -> io::Result<&'static Variant> {
  Variant::by_id(id).ok_or_else(|| io::Error::other(format!("Unknown app: {id}")))
}

fn local(variant: &Variant) -> io::Result<Local> {
  Local::find(variant, cfg!(debug_assertions))
}

fn start_service(variant: &Variant) -> io::Result<()> {
  let Some(unit) = local(variant)?.unit else {
    return Ok(());
  };
  let status = Command::new("systemctl").args(["--user", "start", unit]).status()?;

  if !status.success() {
    return Err(io::Error::other("The service didn't start"));
  }

  Ok(())
}

fn read_local(variant: &Variant) -> io::Result<LocalPc> {
  let local = local(variant)?;
  let key = fs::read_to_string(local.config_dir.join("key"))?;

  Ok(LocalPc { address: local.address.to_string(), key: key.trim().into() })
}
