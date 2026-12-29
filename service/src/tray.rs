use std::{process, sync::Arc, time::Duration};

use ksni::{
  Handle, Icon, MenuItem, Tray, TrayMethods,
  menu::{CheckmarkItem, StandardItem},
};
use link::Variant;
use service::Server;
use tokio::{
  sync::{mpsc, watch},
  time::sleep,
};

use crate::{systemd, window};

/// 64x64 pixels, ARGB, drawn from assets/tray.svg.
const ICON: &[u8] = include_bytes!("../assets/tray.argb");
const ICON_SIZE: i32 = 64;
/// For the last messages to leave.
const GOODBYE: Duration = Duration::from_millis(200);

enum Choice {
  /// With the token that lets the window come forward.
  Open(Option<String>),
  StartWithPc(bool),
  Quit,
}

struct AppTray {
  id: &'static str,
  starts_with_pc: bool,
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
    let starts_with_pc = self.starts_with_pc;

    vec![
      StandardItem {
        label: "Open".into(),
        activate: Box::new(|tray: &mut Self, token| tray.choose(Choice::Open(token))),
        ..Default::default()
      }
      .into(),
      CheckmarkItem {
        label: "Start with the PC".into(),
        checked: starts_with_pc,
        activate: Box::new(move |tray: &mut Self, _| {
          tray.choose(Choice::StartWithPc(!starts_with_pc));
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
pub async fn show(
  variant: &'static Variant,
  server: Arc<Server>,
  mut has_session: watch::Receiver<bool>,
) {
  // A new icon for each desktop, because the bus can restart with it
  while has_session.wait_for(|has_session| *has_session).await.is_ok() {
    let (choices, chosen) = mpsc::unbounded_channel();
    let starts_with_pc = systemd::starts_with_pc(variant).await;
    let tray = AppTray { id: variant.id, starts_with_pc, choices };

    // The desktop can take a while to have a place for it
    match tray.assume_sni_available(true).spawn().await {
      Ok(handle) => {
        tokio::select! {
          () = follow_menu(variant, &server, &handle, chosen) => {}
          _ = has_session.wait_for(|has_session| !has_session) => {}
        }
        handle.shutdown().await;
      }
      Err(err) => {
        eprintln!("No tray icon: {err}");
        let _ = has_session.wait_for(|has_session| !has_session).await;
      }
    }
  }
}

async fn follow_menu(
  variant: &Variant,
  server: &Arc<Server>,
  handle: &Handle<AppTray>,
  mut chosen: mpsc::UnboundedReceiver<Choice>,
) {
  while let Some(choice) = chosen.recv().await {
    match choice {
      Choice::Open(token) => window::open(server, token).await,
      Choice::StartWithPc(starts) => change_start(variant, handle, starts).await,
      Choice::Quit => {
        server.say_goodbye();
        sleep(GOODBYE).await;
        process::exit(0);
      }
    }
  }
}

async fn change_start(variant: &Variant, handle: &Handle<AppTray>, starts: bool) {
  if let Err(err) = systemd::set_start_with_pc(variant, starts).await {
    eprintln!("Failed to change whether it starts with the PC: {err}");
  }

  let starts_with_pc = systemd::starts_with_pc(variant).await;
  handle.update(|tray| tray.starts_with_pc = starts_with_pc).await;
}
