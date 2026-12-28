use std::{sync::Arc, time::Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Manager, State};

use crate::{
  server::{self, auth::Auth, network::lan_address, settings::Settings, PORT},
  tray,
};

#[derive(Serialize)]
pub struct LocalConnection {
  address: String,
  key: String,
}

#[derive(Serialize)]
pub struct Pairing {
  code: String,
  address: Option<String>,
}

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
  let config_dir = app.path().app_config_dir()?;
  let auth = Arc::new(Auth::load(config_dir.join("key"))?);
  let settings = Settings::load(config_dir.join("settings.json"))?;
  let app_handle = app.handle().clone();

  app.manage(auth.clone());

  std::thread::spawn(move || {
    tauri::async_runtime::block_on(server::init(app_handle, auth, settings))
      .expect("HTTP server failed to start or crashed");
  });

  tray::setup(app)?;

  Ok(())
}

/// How this window reaches the server running in the same app.
#[tauri::command]
pub fn local_connection(auth: State<'_, Arc<Auth>>) -> LocalConnection {
  LocalConnection { address: format!("127.0.0.1:{PORT}"), key: auth.key() }
}

#[tauri::command]
pub async fn start_pairing(app: AppHandle, auth: State<'_, Arc<Auth>>) -> Result<Pairing, String> {
  let code = auth.start_pairing(Instant::now()).map_err(|err| err.to_string())?;

  Ok(Pairing { code, address: lan_address(&app).await.ok() })
}

/// The address other devices use, or nothing while the PC is offline.
#[tauri::command]
pub async fn pc_address(app: AppHandle) -> Option<String> {
  lan_address(&app).await.ok()
}

#[tauri::command]
pub fn reset_access(auth: State<'_, Arc<Auth>>) -> Result<LocalConnection, String> {
  auth.reset().map_err(|err| err.to_string())?;

  Ok(local_connection(auth))
}
