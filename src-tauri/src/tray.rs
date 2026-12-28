use tauri::{
  menu::{CheckMenuItem, Menu, MenuItem},
  tray::TrayIconBuilder,
  App, AppHandle, Manager, Window, WindowEvent, Wry,
};
use tauri_plugin_autostart::ManagerExt;

pub const HIDDEN_ARG: &str = "--hidden";

const OPEN: &str = "open";
const AUTOSTART: &str = "autostart";
const QUIT: &str = "quit";

pub fn setup(app: &App) -> tauri::Result<()> {
  let open = MenuItem::with_id(app, OPEN, "Open", true, None::<&str>)?;
  let starts_at_login = app.autolaunch().is_enabled().unwrap_or(false);
  let autostart =
    CheckMenuItem::with_id(app, AUTOSTART, "Start at login", true, starts_at_login, None::<&str>)?;
  let quit = MenuItem::with_id(app, QUIT, "Quit", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&open, &autostart, &quit])?;

  let mut tray =
    TrayIconBuilder::new().menu(&menu).on_menu_event(move |app, event| match event.id().as_ref() {
      OPEN => show_window(app),
      AUTOSTART => toggle_autostart(app, &autostart),
      QUIT => app.exit(0),
      _ => {}
    });

  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }

  tray.build(app)?;

  if !std::env::args().any(|arg| arg == HIDDEN_ARG) {
    show_window(app.handle());
  }

  Ok(())
}

pub fn show_window(app: &AppHandle) {
  let Some(window) = app.get_webview_window("main") else {
    return;
  };

  if let Err(err) = window.show().and_then(|()| window.set_focus()) {
    eprintln!("Failed to show the window: {err}");
  }
}

pub fn hide_on_close(window: &Window, event: &WindowEvent) {
  let WindowEvent::CloseRequested { api, .. } = event else {
    return;
  };

  api.prevent_close();

  if let Err(err) = window.hide() {
    eprintln!("Failed to hide the window: {err}");
  }
}

fn toggle_autostart(app: &AppHandle, item: &CheckMenuItem<Wry>) {
  let autolaunch = app.autolaunch();
  let enabled = autolaunch.is_enabled().unwrap_or(false);
  let result = if enabled { autolaunch.disable() } else { autolaunch.enable() };

  if let Err(err) = result {
    eprintln!("Failed to change start at login: {err}");
  }

  let _ = item.set_checked(autolaunch.is_enabled().unwrap_or(enabled));
}
