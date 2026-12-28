use std::{fs, io};

use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::{command::run, error::Error};

#[derive(Deserialize)]
struct Route {
  dev: String,
  prefsrc: String,
}

#[derive(Deserialize)]
struct Interface {
  address: String,
  addr_info: Vec<InterfaceAddress>,
}

#[derive(Deserialize)]
struct InterfaceAddress {
  broadcast: Option<String>,
}

/// What a device needs to turn this PC on while it's off.
#[derive(Serialize)]
pub struct WakeTarget {
  mac: String,
  broadcast: String,
}

/// How this PC calls itself on the network.
pub fn pc_name() -> io::Result<String> {
  Ok(fs::read_to_string("/proc/sys/kernel/hostname")?.trim().into())
}

/// The address other devices on the network use to reach this PC.
pub async fn lan_address() -> Result<String, Error> {
  Ok(default_route().await?.prefsrc)
}

pub async fn wake_target() -> Result<WakeTarget, Error> {
  let route = default_route().await?;
  let interface: Interface = first(&["-j", "addr", "show", "dev", &route.dev]).await?;
  let broadcast = interface
    .addr_info
    .into_iter()
    .find_map(|address| address.broadcast)
    .ok_or_else(|| Error::Internal(format!("{} has no broadcast address", route.dev)))?;

  Ok(WakeTarget { mac: interface.address, broadcast })
}

async fn default_route() -> Result<Route, Error> {
  first(&["-j", "-4", "route", "show", "default"]).await
}

async fn first<T: DeserializeOwned>(args: &[&str]) -> Result<T, Error> {
  let output = run("ip", args).await?;
  let items: Vec<T> = serde_json::from_str(&output)
    .map_err(|err| Error::Internal(format!("Unexpected ip output: {err}")))?;

  items.into_iter().next().ok_or_else(|| Error::Internal("The PC has no network connection".into()))
}
