#[cfg(target_os = "linux")]
mod desktop;
mod discovery;
#[cfg(target_os = "linux")]
mod server;
#[cfg(target_os = "linux")]
mod tray;
mod wake;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![discovery::find_pc, wake::wake]);

  #[cfg(target_os = "linux")]
  let builder = builder
    // Has to be the first plugin, so a second launch stops before starting anything else
    .plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show_window(app)))
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_autostart::Builder::new().arg(tray::HIDDEN_ARG).build())
    .invoke_handler(tauri::generate_handler![
      desktop::local_connection,
      desktop::pc_address,
      desktop::start_pairing,
      desktop::reset_access,
      discovery::find_pc,
      wake::wake,
    ])
    .on_window_event(tray::hide_on_close)
    .setup(desktop::setup);

  builder.run(tauri::generate_context!()).expect("error while running the application");
}
