// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;

fn main() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_shell::init());

    #[cfg(desktop)]
    {
        use std::thread;

        builder = builder.setup(|app| {
            let app_handle = app.handle().clone();

            thread::spawn(|| {
                server::init(app_handle).unwrap();
            });

            Ok(())
        });
    }

    builder
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
