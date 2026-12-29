use std::{
  collections::HashMap,
  sync::Arc,
  time::{Duration, Instant},
};

use tokio::{sync::mpsc, time::timeout};
use zbus::{Connection, OwnedVariant, interface};

use crate::{
  Server, auth::tests::redeem, notification::show_codes, pretend::PretendPc, state::State,
  test_bus::Bus,
};

const PATIENCE: Duration = Duration::from_secs(3);

#[derive(Debug, PartialEq)]
enum Shown {
  Notification { title: String, text: String },
  Closed(u32),
}

/// Acts like the desktop, and tells what it would show.
struct Desktop(mpsc::UnboundedSender<Shown>);

#[interface(name = "org.freedesktop.Notifications")]
impl Desktop {
  #[allow(clippy::too_many_arguments)]
  fn notify(
    &self,
    _app_name: String,
    _replaces: u32,
    _app_icon: String,
    title: String,
    text: String,
    _actions: Vec<String>,
    _hints: HashMap<String, OwnedVariant>,
    _expire_timeout: i32,
  ) -> u32 {
    self.0.send(Shown::Notification { title, text }).unwrap();
    7
  }

  fn close_notification(&self, id: u32) {
    self.0.send(Shown::Closed(id)).unwrap();
  }
}

/// Closes once dropped.
async fn open_desktop(bus: &Bus, shown: &mpsc::UnboundedSender<Shown>) -> Connection {
  bus
    .session()
    .name("org.freedesktop.Notifications")
    .serve_at("/org/freedesktop/Notifications", Desktop(shown.clone()))
    .build()
    .await
    .unwrap()
}

#[tokio::test]
async fn a_requested_code_shows_until_a_device_pairs() {
  let mut bus = Bus::start();
  let (sender, mut shown) = mpsc::unbounded_channel();
  let _desktop = open_desktop(&bus, &sender).await;
  let dir = std::env::temp_dir().join(format!("pc-remote-notification-{}", std::process::id()));
  let state = Arc::new(State::default());
  let server = Server::new(&dir, state.clone(), PretendPc::new(state.clone())).unwrap();
  tokio::spawn(show_codes("app", server.clone(), bus.sessions()));
  let mut next = async || timeout(PATIENCE, shown.recv()).await.unwrap().unwrap();
  let auth = &server.auth;

  auth.request_code("Phone".into(), false, Instant::now()).unwrap();
  let code = auth.shown_code().unwrap().code;
  let notification = || Shown::Notification {
    title: "Phone wants to connect".into(),
    text: format!("Type this code on it: <b>{} {}</b>", &code[..3], &code[3..]),
  };
  assert_eq!(next().await, notification());

  // The user can have closed it, so the same code shows again
  auth.request_code("Phone".into(), false, Instant::now()).unwrap();
  assert_eq!(next().await, Shown::Closed(7));
  assert_eq!(next().await, notification());

  redeem(auth, &code, Instant::now()).unwrap();
  assert_eq!(next().await, Shown::Closed(7));

  // Logging out takes the bus down
  state.has_session.send_replace(false);
  bus.restart();
  let _desktop = open_desktop(&bus, &sender).await;
  state.has_session.send_replace(true);
  auth.request_code("Tablet".into(), true, Instant::now()).unwrap();
  let Shown::Notification { title, .. } = next().await else { panic!("nothing new shows") };
  assert_eq!(title, "Tablet wants to connect");
}
