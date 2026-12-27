use serde::Deserialize;
use tauri::AppHandle;

use super::{command::run, error::ApiError};

#[derive(Deserialize)]
struct Route {
  prefsrc: String,
}

/// The address other devices on the network use to reach this PC.
pub async fn lan_address(tauri: &AppHandle) -> Result<String, ApiError> {
  let output = run(tauri, "ip", &["-j", "-4", "route", "show", "default"]).await?;
  let routes: Vec<Route> = serde_json::from_str(&output)
    .map_err(|err| ApiError::Internal(format!("Unexpected ip route output: {err}")))?;

  routes
    .into_iter()
    .next()
    .map(|route| route.prefsrc)
    .ok_or_else(|| ApiError::Internal("The PC has no network connection".into()))
}
