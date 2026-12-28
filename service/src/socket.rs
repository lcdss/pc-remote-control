use std::{
  net::SocketAddr,
  sync::Arc,
  time::{Duration, Instant},
};

use axum::{
  extract::{
    ConnectInfo, Query, State as Extension,
    ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
  },
  http::HeaderMap,
  response::Response,
};
use futures_util::{StreamExt, future::BoxFuture, stream::FuturesUnordered};
use serde::Deserialize;
use tokio::{
  sync::{broadcast, watch},
  time::{MissedTickBehavior, interval},
};

use crate::{
  auth::Pairing,
  devices::{Attempt, Device, Presence},
  error::Error,
  requests::{self, Sender},
  server::Server,
  settings::Preset,
  state::{Answer, Event, Monitor, Notice, Player, PowerAction, Schedule, Sound},
};

const KEEP_ALIVE: Duration = Duration::from_secs(5);

/// Why a connection ends. The device gets it as the close code.
#[derive(Clone, Copy)]
pub enum Ending {
  KeyReplaced = 4001,
  /// The same app connected again.
  Replaced = 4002,
  /// The service was closed on purpose, so the window closes too.
  Quitting = 4003,
  GoingDown = 4004,
  /// Without telling the device, like a lost network.
  #[cfg(any(test, feature = "pretend"))]
  Dropped = 0,
}

#[derive(Deserialize)]
pub struct ConnectQuery {
  app: String,
  attempt: u64,
  /// The name typed when pairing.
  device: Option<String>,
}

pub async fn connect(
  Extension(server): Extension<Arc<Server>>,
  ConnectInfo(peer): ConnectInfo<SocketAddr>,
  Query(query): Query<ConnectQuery>,
  headers: HeaderMap,
  upgrade: WebSocketUpgrade,
) -> Result<Response, Error> {
  // Before the check, so a key replaced in between still ends the connection
  let key = server.auth.subscribe();
  server.check_key(&headers)?;

  let attempt = Attempt { app: query.app, number: query.attempt };
  let presence = server.devices.connect(attempt, query.device, peer.ip())?;
  let sender = Sender { id: presence.id, is_window: peer.ip().is_loopback() };

  Ok(upgrade.on_upgrade(move |socket| async move {
    let updates = Updates::new(&server, sender.is_window);
    server.pc.refresh();
    let notices = server.state.notices.subscribe();
    let endings = server.endings.subscribe();
    Connection { server, socket, updates, notices, endings, key, sender }.run(presence).await;
  }))
}

/// The state a device hasn't received yet.
struct Updates {
  session: watch::Receiver<bool>,
  players: watch::Receiver<Vec<Player>>,
  sound: watch::Receiver<Option<Sound>>,
  schedules: watch::Receiver<Vec<Schedule>>,
  monitors: watch::Receiver<Vec<Monitor>>,
  presets: watch::Receiver<Vec<Preset>>,
  devices: watch::Receiver<Vec<Device>>,
  going_down: watch::Receiver<Option<PowerAction>>,
  /// Missing for any device but the window on this PC.
  pairing: Option<watch::Receiver<Option<Pairing>>>,
}

impl Updates {
  /// Starts with everything pending, so the device gets the full state first.
  fn new(server: &Server, is_window: bool) -> Self {
    let mut updates = Self {
      session: server.state.has_session.subscribe(),
      players: server.state.players.subscribe(),
      sound: server.state.sound.subscribe(),
      schedules: server.state.schedules.subscribe(),
      monitors: server.state.monitors.subscribe(),
      presets: server.presets.subscribe(),
      devices: server.devices.subscribe(),
      going_down: server.state.going_down.subscribe(),
      pairing: is_window.then(|| server.auth.subscribe_pairing()),
    };

    updates.session.mark_changed();
    updates.players.mark_changed();
    updates.sound.mark_changed();
    updates.schedules.mark_changed();
    updates.monitors.mark_changed();
    updates.presets.mark_changed();
    updates.devices.mark_changed();
    updates.going_down.mark_changed();
    updates.pairing.iter_mut().for_each(watch::Receiver::mark_changed);
    updates
  }

  /// Waits until there is something to take.
  async fn wait(&mut self) {
    // changed() marks the value as seen, so each branch marks it again
    tokio::select! {
      Ok(()) = self.session.changed() => self.session.mark_changed(),
      Ok(()) = self.players.changed() => self.players.mark_changed(),
      Ok(()) = self.sound.changed() => self.sound.mark_changed(),
      Ok(()) = self.schedules.changed() => self.schedules.mark_changed(),
      Ok(()) = self.monitors.changed() => self.monitors.mark_changed(),
      Ok(()) = self.presets.changed() => self.presets.mark_changed(),
      Ok(()) = self.devices.changed() => self.devices.mark_changed(),
      Ok(()) = self.going_down.changed() => self.going_down.mark_changed(),
      Some(pairing) = changed(self.pairing.as_mut()) => pairing.mark_changed(),
    }
  }

  fn take(&mut self, server: &Server) -> Vec<Message> {
    let mut messages = Vec::new();

    // First, so a device never opens the remote for a moment without a session
    if self.session.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Session(*self.session.borrow_and_update())));
    }
    if self.players.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Players(&self.players.borrow_and_update())));
    }
    if self.sound.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Sound(self.sound.borrow_and_update().as_ref())));
    }
    if self.schedules.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Schedules(&self.schedules.borrow_and_update())));
    }
    if self.monitors.has_changed().is_ok_and(|changed| changed) {
      let monitors = server.named_monitors(&self.monitors.borrow_and_update());
      messages.push(message(&Event::Monitors(&monitors)));
    }
    if self.presets.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Presets(&self.presets.borrow_and_update())));
    }
    if self.devices.has_changed().is_ok_and(|changed| changed) {
      messages.push(message(&Event::Devices(&self.devices.borrow_and_update())));
    }
    if let Some(pairing) = &mut self.pairing
      && pairing.has_changed().is_ok_and(|changed| changed)
    {
      let code = pairing.borrow_and_update().as_ref().map(|code| code.shown(Instant::now()));
      messages.push(message(&Event::Pairing(code)));
    }

    messages
  }

  fn take_going_down(&mut self) -> Option<PowerAction> {
    *self.going_down.borrow_and_update()
  }
}

/// Waits until the value changes. Nothing when there is none to follow.
async fn changed<T>(value: Option<&mut watch::Receiver<T>>) -> Option<&mut watch::Receiver<T>> {
  let value = value?;
  value.changed().await.ok()?;

  Some(value)
}

struct Connection {
  server: Arc<Server>,
  socket: WebSocket,
  updates: Updates,
  notices: broadcast::Receiver<Notice>,
  endings: broadcast::Receiver<Ending>,
  key: watch::Receiver<String>,
  sender: Sender,
}

impl Connection {
  async fn run(mut self, mut presence: Presence) {
    let mut answers = FuturesUnordered::<BoxFuture<'static, Answer>>::new();
    let mut alive = interval(KEEP_ALIVE);
    alive.set_missed_tick_behavior(MissedTickBehavior::Delay);

    loop {
      let last = tokio::select! {
        biased;
        _ = &mut presence.replaced => return self.end(Ending::Replaced).await,
        // First, so the window that replaced the key learns the new one before the close
        Some(answer) = answers.next() => Some(message(&Event::Answer(&answer))),
        _ = self.key.changed() => return self.end(Ending::KeyReplaced).await,
        Ok(ending) = self.endings.recv() => return self.end(ending).await,
        () = self.updates.wait() => None,
        Ok(notice) = self.notices.recv() => Some(message(&Event::Notice(&notice))),
        received = self.socket.recv() => {
          let Some(Ok(received)) = received else {
            return;
          };

          if let Message::Text(text) = received {
            answers.extend(requests::start(&self.server, &text, self.sender));
          }

          continue;
        }
        _ = alive.tick() => Some(message(&Event::Alive)),
      };

      if let Some(action) = self.updates.take_going_down() {
        // Fails when the device is already gone
        let _ = self.socket.send(message(&Event::GoingDown(action))).await;
        return self.end(Ending::GoingDown).await;
      }

      // An answer never overtakes the state it's about
      let messages = self.updates.take(&self.server).into_iter().chain(last);

      for message in messages {
        if self.socket.send(message).await.is_err() {
          return;
        }
      }
    }
  }

  async fn end(mut self, ending: Ending) {
    #[cfg(any(test, feature = "pretend"))]
    if matches!(ending, Ending::Dropped) {
      return;
    }

    let frame = CloseFrame { code: ending as u16, reason: "".into() };
    // Fails when the device is already gone
    let _ = self.socket.send(Message::Close(Some(frame))).await;
  }
}

fn message(event: &Event) -> Message {
  let json = serde_json::to_string(event).expect("events have only text keys");

  Message::text(json)
}
