use std::{
  collections::HashMap,
  sync::Arc,
  time::{Duration, Instant},
};

use tokio::time::timeout;
use zbus::{Connection, Variant, connection::Builder, proxy};

use crate::{auth::ShownCode, server::Server};

const CALL_TIMEOUT: Duration = Duration::from_secs(5);
/// Shows over full-screen apps, and stays until it's closed.
const CRITICAL: u8 = 2;

#[proxy(
  interface = "org.freedesktop.Notifications",
  default_service = "org.freedesktop.Notifications",
  default_path = "/org/freedesktop/Notifications"
)]
trait Notifications {
  #[allow(clippy::too_many_arguments)]
  fn notify(
    &self,
    app_name: &str,
    replaces_id: u32,
    app_icon: &str,
    summary: &str,
    body: &str,
    actions: &[&str],
    hints: HashMap<&str, Variant<'_>>,
    expire_timeout: i32,
  ) -> zbus::Result<u32>;

  fn close_notification(&self, id: u32) -> zbus::Result<()>;
}

/// Shows the code each new device asks for, until the device pairs or the code stops working.
/// `app_id` names the app in the desktop, and `session` gives the bus of the user's session.
pub async fn show_codes(
  app_id: &str,
  server: Arc<Server>,
  session: Builder<'static>,
) -> zbus::Result<()> {
  let connection = session.method_timeout(CALL_TIMEOUT).build().await?;
  let mut pairing = server.auth.subscribe_pairing();
  let mut shown = None;

  loop {
    let code = pairing.borrow_and_update().as_ref().map(|code| code.shown(Instant::now()));
    // A code asked for on the PC is already on its screen
    let requested = code.filter(|code| code.expires_in > 0 && code.from.is_some());
    let expiry = requested.as_ref().map(|code| Duration::from_millis(code.expires_in));

    match update(&connection, app_id, shown, requested).await {
      Ok(id) => shown = id,
      Err(err) => eprintln!("Failed to update the notification with the code: {err}"),
    }

    let change = pairing.changed();
    let changed = match expiry {
      // Either way there is something to update
      Some(expiry) => timeout(expiry, change).await.unwrap_or(Ok(())),
      None => change.await,
    };

    if changed.is_err() {
      return Ok(());
    }
  }
}

/// Gives the notification that is shown afterwards.
async fn update(
  connection: &Connection,
  app_id: &str,
  shown: Option<u32>,
  requested: Option<ShownCode>,
) -> zbus::Result<Option<u32>> {
  let notifications = NotificationsProxy::new(connection).await?;

  // GNOME's lock screen keeps the old text of a notification that is replaced
  if let Some(id) = shown {
    notifications.close_notification(id).await?;
  }

  let Some(ShownCode { code, from: Some(from), .. }) = requested else {
    return Ok(None);
  };

  let (start, end) = code.split_at(code.len() / 2);
  let hints = HashMap::from([
    ("urgency", Variant::from(CRITICAL)),
    ("desktop-entry", Variant::from(app_id)),
    // GNOME's lock screen hides the text of any other
    ("x-gnome-privacy-scope", Variant::from("system")),
  ]);
  let id = notifications
    .notify(
      "PC Remote Control",
      0,
      "",
      &format!("{from} wants to connect"),
      &format!("Type this code on it: <b>{start} {end}</b>"),
      &[],
      hints,
      0,
    )
    .await?;

  Ok(Some(id))
}
