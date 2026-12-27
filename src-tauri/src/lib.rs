#[cfg(target_os = "linux")]
mod server;

#[derive(serde::Serialize)]
struct LocalConnection {
  address: String,
}

/// Where to reach the server running in this same app, if there is one.
#[tauri::command]
fn local_connection() -> Option<LocalConnection> {
  #[cfg(target_os = "linux")]
  return Some(LocalConnection { address: format!("127.0.0.1:{}", server::PORT) });

  #[cfg(not(target_os = "linux"))]
  None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[allow(unused_mut)]
  let mut builder =
    tauri::Builder::default().invoke_handler(tauri::generate_handler![local_connection]);

  #[cfg(target_os = "linux")]
  {
    builder = builder.plugin(tauri_plugin_shell::init()).setup(|app| {
      let app_handle = app.handle().clone();

      std::thread::spawn(|| {
        tauri::async_runtime::block_on(server::init(app_handle))
          .expect("HTTP server failed to start or crashed");
      });

      Ok(())
    });
  }

  builder.run(tauri::generate_context!()).expect("error while running the application");
}
