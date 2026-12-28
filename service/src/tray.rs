use std::{process, sync::Arc, time::Duration};

use ksni::{
  Handle, Icon, MenuItem, Tray, TrayMethods,
  menu::{CheckmarkItem, StandardItem},
};
use link::Variant;
use service::Server;
use tokio::{sync::mpsc, time::sleep};

use crate::{systemd, window};

/// 64x64 pixels, drawn from src-tauri/icons/source/tray.svg.
const ICON: &[u8] = include_bytes!("../assets/tray.argb");
const ICON_SIZE: i32 = 64;
/// For the last messages to leave.
const GOODBYE: Duration = Duration::from_millis(200);

enum Choice {
  /// With the token that lets the window come forward.
  Open(Option<String>),
  StartAtLogin(bool),
  Quit,
}

struct AppTray {
  id: &'static str,
  starts_at_login: bool,
  choices: mpsc::UnboundedSender<Choice>,
}

impl AppTray {
  fn choose(&self, choice: Choice) {
    // The receiver lives as long as the program
    let _ = self.choices.send(choice);
  }
}

impl Tray for AppTray {
  fn id(&self) -> String {
    self.id.into()
  }

  fn title(&self) -> String {
    "PC Remote Control".into()
  }

  fn icon_pixmap(&self) -> Vec<Icon> {
    vec![Icon { width: ICON_SIZE, height: ICON_SIZE, data: ICON.into() }]
  }

  fn activate(&mut self, _x: i32, _y: i32, token: Option<String>) {
    self.choose(Choice::Open(token));
  }

  fn menu(&self) -> Vec<MenuItem<Self>> {
    let starts_at_login = self.starts_at_login;

    vec![
      StandardItem {
        label: "Open".into(),
        activate: Box::new(|tray: &mut Self, token| tray.choose(Choice::Open(token))),
        ..Default::default()
      }
      .into(),
      CheckmarkItem {
        label: "Start at login".into(),
        checked: starts_at_login,
        activate: Box::new(move |tray: &mut Self, _| {
          tray.choose(Choice::StartAtLogin(!starts_at_login));
        }),
        ..Default::default()
      }
      .into(),
      StandardItem {
        label: "Quit".into(),
        activate: Box::new(|tray: &mut Self, _| tray.choose(Choice::Quit)),
        ..Default::default()
      }
      .into(),
    ]
  }
}

/// Shows the icon and follows its menu. The PC stays controllable without it.
pub async fn show(variant: &'static Variant, server: Arc<Server>) {
  let (choices, mut chosen) = mpsc::unbounded_channel();
  let starts_at_login = systemd::starts_at_login(variant).await;
  let tray = AppTray { id: variant.id, starts_at_login, choices };

  // At login the desktop can take longer than this service, and the icon shows up once it's there
  let handle = match tray.assume_sni_available(true).spawn().await {
    Ok(handle) => handle,
    Err(err) => {
      eprintln!("No tray icon: {err}");
      return;
    }
  };

  while let Some(choice) = chosen.recv().await {
    match choice {
      Choice::Open(token) => window::open(variant, &server, token).await,
      Choice::StartAtLogin(starts) => change_start(variant, &handle, starts).await,
      Choice::Quit => {
        server.say_goodbye();
        sleep(GOODBYE).await;
        process::exit(0);
      }
    }
  }
}

async fn change_start(variant: &Variant, handle: &Handle<AppTray>, starts: bool) {
  if let Err(err) = systemd::set_start_at_login(variant, starts).await {
    eprintln!("Failed to change start at login: {err}");
  }

  let starts_at_login = systemd::starts_at_login(variant).await;
  handle.update(|tray| tray.starts_at_login = starts_at_login).await;
}
