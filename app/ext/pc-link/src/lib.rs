//! What TSX can't do: talk to the PC over an encrypted connection, read its key, start its service,
//! and find and wake it.

use std::{fs, io, process::Command};

use link::{
  CERTIFICATE_FILE, KEY_FILE, Local, Variant,
  client::{self, is_other_pc},
  discovery,
  pairing::CodeRequest,
  search_port, wake,
};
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
  pub certificate: String,
}

/// What a device keeps once it's paired.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct Paired {
  pub key: String,
  /// The fingerprint of the PC's certificate.
  pub certificate: String,
  pub wake: Option<WakeTarget>,
}

/// What a device needs to turn the PC on while it's off.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct WakeTarget {
  pub mac: String,
  pub broadcast: String,
}

#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct Cover {
  pub mime: String,
  pub bytes: Vec<u8>,
}

/// The `code` of the error when what answers isn't the PC that has the certificate.
const OTHER_PC: &str = "ERR_OTHER_PC";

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

  /// Connects to the PC and gives a port on this device that leads there, for one connection.
  pub async fn open_tunnel(address: String, certificate: String) -> Result<u16, JsError> {
    connected(async move { client::open_tunnel(&address, certificate.parse()?).await }).await
  }

  /// Makes the PC show a code for this device, and gives the HTTP status of its answer.
  pub async fn request_code(
    address: String,
    name: String,
    wants_new: bool,
  ) -> Result<u16, JsError> {
    let request = CodeRequest { name, wants_new };

    connected(async move { client::request_code(&address, &request).await }).await
  }

  /// Exchanges the code the PC shows for its key, without sending the code. Null when it's wrong.
  pub async fn pair(address: String, code: String) -> Result<Option<Paired>, JsError> {
    let paired = connected(async move { client::pair(&address, &code).await }).await?;

    Ok(paired.map(|paired| Paired {
      key: paired.key,
      certificate: paired.certificate.to_string(),
      wake: paired.wake.map(|wake| WakeTarget { mac: wake.mac, broadcast: wake.broadcast }),
    }))
  }

  /// `player` is already encoded for an address.
  pub async fn cover_art(
    address: String,
    certificate: String,
    key: String,
    player: String,
  ) -> Result<Cover, JsError> {
    let cover =
      connected(
        async move { client::cover_art(&address, certificate.parse()?, &key, &player).await },
      )
      .await?;

    Ok(Cover { mime: cover.mime, bytes: cover.bytes })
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

/// Runs where the network works, and keeps the error's code.
async fn connected<T: Send + 'static>(
  work: impl Future<Output = io::Result<T>> + Send + 'static,
) -> Result<T, JsError> {
  let result = background(work).await.map_err(|err| JsError::Error(err.to_string()))?;

  result.map_err(|err| {
    if is_other_pc(&err) {
      return JsError::Error(err.to_string()).with_code(OTHER_PC);
    }

    err.into()
  })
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
  let key = fs::read_to_string(local.config_dir.join(KEY_FILE))?;
  let certificate = client::read_fingerprint(&local.config_dir.join(CERTIFICATE_FILE))?;

  Ok(LocalPc {
    address: local.address.to_string(),
    key: key.trim().into(),
    certificate: certificate.to_string(),
  })
}
