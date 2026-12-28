use std::{io, net::Ipv4Addr, sync::Arc, time::Duration};

use axum::{
  Router,
  extract::{
    State as Extension,
    ws::{Message, WebSocket, WebSocketUpgrade},
  },
  response::Response,
  routing::get,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use super::PretendPc;
use crate::{
  server::Server,
  socket::Ending,
  state::{Monitor, Notice, Player, PowerAction, Schedule, Sound, publish},
};

/// What a test can do to the PC. Each one is answered with its result.
#[derive(Deserialize)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
enum Control {
  /// Goes back to the first state, and disconnects every device.
  Reset,
  Players(Vec<Player>),
  Sound(Option<Sound>),
  Monitors(Vec<Monitor>),
  Schedules(Vec<Schedule>),
  Notice(Notice),
  Refuse(bool),
  GoingDown(PowerAction),
  /// Logs the user in or out.
  Session(bool),
  /// In milliseconds.
  Delay(u64),
  /// Cuts every connection without a word.
  Drop,
  /// The actions devices asked for since the last reset.
  Log,
  /// Gives the code the PC shows.
  Code,
  /// Gives the key, as if already paired.
  Key,
  /// Gives the fingerprint that comes with the key.
  Certificate,
}

#[derive(Clone)]
struct Controlled {
  server: Arc<Server>,
  pc: Arc<PretendPc>,
}

/// Lets a test control the PC, only from this computer.
pub async fn run(port: u16, server: Arc<Server>, pc: Arc<PretendPc>) -> io::Result<()> {
  let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
  let routes = Router::new().route("/", get(connect)).with_state(Controlled { server, pc });

  axum::serve(listener, routes).await
}

async fn connect(
  Extension(controlled): Extension<Controlled>,
  upgrade: WebSocketUpgrade,
) -> Response {
  upgrade.on_upgrade(|socket| controlled.listen(socket))
}

impl Controlled {
  async fn listen(self, mut socket: WebSocket) {
    while let Some(Ok(message)) = socket.recv().await {
      let Message::Text(text) = message else {
        continue;
      };
      let result = match serde_json::from_str(&text) {
        Ok(control) => self.apply(control),
        Err(err) => json!({ "error": err.to_string() }),
      };

      if socket.send(Message::text(result.to_string())).await.is_err() {
        return;
      }
    }
  }

  fn apply(&self, control: Control) -> Value {
    let state = &self.server.state;

    match control {
      Control::Reset => {
        self.pc.reset();

        for preset in self.server.settings.presets() {
          let _ = self.server.remove_preset(&preset.id);
        }

        self.server.auth.forget_code();
        self.disconnect();
      }
      Control::Players(players) => publish(&state.players, players),
      Control::Sound(sound) => publish(&state.sound, sound),
      Control::Monitors(monitors) => publish(&state.monitors, monitors),
      Control::Schedules(schedules) => publish(&state.schedules, schedules),
      Control::Notice(notice) => {
        // Fails when nobody is connected
        let _ = state.notices.send(notice);
      }
      Control::GoingDown(action) => publish(&state.going_down, Some(action)),
      Control::Session(has_session) => publish(&state.has_session, has_session),
      Control::Refuse(refuses) => self.pc.refuse(refuses),
      Control::Delay(milliseconds) => self.pc.delay(Duration::from_millis(milliseconds)),
      Control::Drop => self.disconnect(),
      Control::Log => return json!(self.pc.log()),
      Control::Code => return json!(self.server.auth.shown_code().map(|shown| shown.code)),
      Control::Key => return json!(self.server.auth.key()),
      Control::Certificate => {
        return json!(self.server.certificate.fingerprint().to_string());
      }
    }

    Value::Null
  }

  fn disconnect(&self) {
    // Fails when nobody is connected
    let _ = self.server.endings.send(Ending::Dropped);
  }
}
