use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tauri::AppHandle;

use super::{command::run, error::ApiError};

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

/// The address other devices on the network use to reach this PC.
pub async fn lan_address(tauri: &AppHandle) -> Result<String, ApiError> {
  Ok(default_route(tauri).await?.prefsrc)
}

pub async fn wake_target(tauri: &AppHandle) -> Result<WakeTarget, ApiError> {
  let route = default_route(tauri).await?;
  let interface: Interface = first(tauri, &["-j", "addr", "show", "dev", &route.dev]).await?;
  let broadcast = interface
    .addr_info
    .into_iter()
    .find_map(|address| address.broadcast)
    .ok_or_else(|| ApiError::Internal(format!("{} has no broadcast address", route.dev)))?;

  Ok(WakeTarget { mac: interface.address, broadcast })
}

async fn default_route(tauri: &AppHandle) -> Result<Route, ApiError> {
  first(tauri, &["-j", "-4", "route", "show", "default"]).await
}

async fn first<T: DeserializeOwned>(tauri: &AppHandle, args: &[&str]) -> Result<T, ApiError> {
  let output = run(tauri, "ip", args).await?;
  let items: Vec<T> = serde_json::from_str(&output)
    .map_err(|err| ApiError::Internal(format!("Unexpected ip output: {err}")))?;

  items
    .into_iter()
    .next()
    .ok_or_else(|| ApiError::Internal("The PC has no network connection".into()))
}
