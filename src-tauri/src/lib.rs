#[cfg(target_os = "linux")]
mod server;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "linux")]
  #[allow(unused_mut)]
  let mut builder = tauri::Builder::default();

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
