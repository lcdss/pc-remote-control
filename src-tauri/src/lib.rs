#[cfg(target_os = "linux")]
mod server;

#[cfg(target_os = "linux")]
pub fn run() {
    use std::thread;

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init())
        .setup(|app| {
            let app_handle = app.handle().clone();

            thread::spawn(|| {
                server::init(app_handle).expect("HTTP server failed to start or crashed");
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the application");
}

#[cfg(target_os = "android")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
