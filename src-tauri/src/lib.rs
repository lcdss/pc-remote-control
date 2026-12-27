#[cfg(target_os = "linux")]
mod desktop;
#[cfg(target_os = "linux")]
mod server;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();

  #[cfg(target_os = "linux")]
  let builder = builder
    .plugin(tauri_plugin_shell::init())
    .invoke_handler(tauri::generate_handler![
      desktop::local_connection,
      desktop::start_pairing,
      desktop::reset_access,
    ])
    .setup(desktop::setup);

  builder.run(tauri::generate_context!()).expect("error while running the application");
}
