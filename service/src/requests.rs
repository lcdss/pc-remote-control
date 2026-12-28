use std::sync::Arc;

use futures_util::{FutureExt, future::BoxFuture};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::oneshot;

use crate::{
  error::Error,
  network::{Wake, lan_address, pc_name, wake},
  pc::{Action, PlayerCommand, PowerCommand},
  server::Server,
  settings::{PresetContent, SoundChange},
  state::{Answer, MonitorChange, PowerAction},
};

/// What a device can ask for.
#[derive(Deserialize)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
enum Request {
  Player {
    name: String,
    #[serde(flatten)]
    command: PlayerCommand,
  },
  Volume(u8),
  Mute(bool),
  Output(String),
  Monitor {
    id: String,
    change: MonitorChange,
  },
  /// An empty name goes back to the monitor's own.
  RenameInput {
    monitor: String,
    code: u8,
    name: String,
  },
  CreatePreset(PresetContent),
  ReplacePreset {
    id: String,
    content: PresetContent,
  },
  RemovePreset(String),
  ApplyPreset(String),
  Lock,
  Power {
    action: PowerAction,
    delay: u32,
  },
  AfterTrack {
    action: PowerAction,
    player: String,
  },
  CancelPower,
  /// Changes how the PC lists the device that asks.
  Rename(String),
  /// Gives what the device needs to turn this PC on, or nothing when that's off on the PC.
  Wake,
  /// Only for the window on the PC itself, like the ones below. Gives its name, its address, and the
  /// network adapter that keeps devices from turning it on.
  ThisPc,
  StartPairing,
  ResetAccess,
}

/// Actions of one lane run in order.
#[derive(Clone, Eq, Hash, PartialEq)]
pub enum Lane {
  Sound,
  Monitors,
  Power,
  Player(String),
}

impl Action {
  fn lane(&self) -> Lane {
    match self {
      Self::Player { name, .. } => Lane::Player(name.clone()),
      Self::Sound(_) | Self::Mute(_) => Lane::Sound,
      Self::Monitor { .. } => Lane::Monitors,
      Self::Power(_) => Lane::Power,
    }
  }
}

type Outcome = Result<Option<Value>, Error>;

/// The device a request came from.
#[derive(Clone, Copy)]
pub struct Sender {
  /// In the list of connected devices.
  pub id: u64,
  pub is_window: bool,
}

/// Takes its place in line right away. The answer comes later, and the work goes on even when
/// nobody waits for it. Nothing comes back for a text without a request's id.
pub fn start(
  server: &Arc<Server>,
  text: &str,
  sender: Sender,
) -> Option<BoxFuture<'static, Answer>> {
  let value: Value = serde_json::from_str(text).ok()?;
  let id = value.get("id")?.as_u64()?;
  let outcome = match Request::deserialize(value) {
    Ok(request) => request.start(server, sender),
    Err(err) => refuse(Error::BadRequest(format!("Unknown request: {err}"))),
  };

  let answer = outcome.map(move |outcome| match outcome {
    Ok(value) => Answer { id, error: None, value },
    Err(err) => {
      eprintln!("Refused a request: {err}");
      Answer { id, error: Some(err.to_string()), value: None }
    }
  });

  Some(answer.boxed())
}

fn refuse(error: Error) -> BoxFuture<'static, Outcome> {
  async { Err(error) }.boxed()
}

fn done(result: Result<(), Error>) -> BoxFuture<'static, Outcome> {
  async { result.map(|()| None) }.boxed()
}

impl Request {
  fn is_for_window(&self) -> bool {
    matches!(self, Self::ThisPc | Self::StartPairing | Self::ResetAccess)
  }

  fn start(self, server: &Arc<Server>, sender: Sender) -> BoxFuture<'static, Outcome> {
    if self.is_for_window() && !sender.is_window {
      return refuse(Error::BadRequest("Only the PC itself can do this".into()));
    }

    let action = match self {
      Self::Player { name, command } => Action::Player { name, command },
      Self::Volume(volume) => Action::Sound(SoundChange { volume: Some(volume), output: None }),
      Self::Output(name) => Action::Sound(SoundChange { output: Some(name), volume: None }),
      Self::Mute(muted) => Action::Mute(muted),
      Self::Monitor { id, change } => Action::Monitor { id, change },
      Self::Lock => Action::Power(PowerCommand::Lock),
      Self::Power { action, delay } => Action::Power(PowerCommand::Start { action, delay }),
      Self::AfterTrack { action, player } => {
        Action::Power(PowerCommand::AfterTrack { action, player })
      }
      Self::CancelPower => Action::Power(PowerCommand::Cancel),
      Self::RenameInput { monitor, code, name } => {
        return done(server.rename_input(&monitor, code, name.trim()));
      }
      Self::CreatePreset(content) => return done(server.create_preset(content)),
      Self::ReplacePreset { id, content } => return done(server.replace_preset(&id, content)),
      Self::RemovePreset(id) => return done(server.remove_preset(&id)),
      Self::ApplyPreset(id) => return apply_preset(server, &id),
      Self::Rename(name) => return done(server.devices.rename(sender.id, &name)),
      Self::Wake => {
        return async {
          Ok(match wake().await? {
            Wake::By(target) => Some(json!(target)),
            Wake::Off(_) => None,
          })
        }
        .boxed();
      }
      Self::ThisPc => return describe_this_pc().boxed(),
      Self::StartPairing => {
        let started = server.auth.start_pairing(std::time::Instant::now());
        return done(started.map_err(Error::from));
      }
      Self::ResetAccess => {
        let reset = server.auth.reset().map(|()| Some(json!(server.auth.key())));
        return async { Ok(reset?) }.boxed();
      }
    };

    let result = queue(server, action);
    async { result.await.map(|()| None) }.boxed()
  }
}

async fn describe_this_pc() -> Outcome {
  let blocked_adapter = match wake().await {
    Ok(Wake::Off(adapter)) => Some(adapter),
    // Without a network there is no address either
    Ok(Wake::By(_)) | Err(_) => None,
  };

  Ok(Some(json!({
    "name": pc_name()?,
    "address": lan_address().await.ok(),
    "adapterWithoutWake": blocked_adapter,
  })))
}

/// The action is in its lane once this returns.
fn queue(server: &Arc<Server>, action: Action) -> BoxFuture<'static, Result<(), Error>> {
  if let Err(err) = validate(&action) {
    return async { Err(err) }.boxed();
  }

  let (sender, result) = oneshot::channel();
  let pc = server.pc.clone();

  server.lanes.add(
    action.lane(),
    async move {
      // Fails when the device that asked is gone
      let _ = sender.send(pc.run(action).await);
    }
    .boxed(),
  );

  async { result.await.unwrap_or_else(|_| Err(Error::Internal("The action was dropped".into()))) }
    .boxed()
}

fn validate(action: &Action) -> Result<(), Error> {
  match action {
    Action::Monitor { change, .. } => change.validate(),
    Action::Sound(change) => change.validate(),
    Action::Player { command: PlayerCommand::Volume(101..), .. } => {
      Err(Error::BadRequest("Volume out of bounds".into()))
    }
    _ => Ok(()),
  }
}

/// Skips monitors that aren't connected, and still applies the rest when one fails.
fn apply_preset(server: &Arc<Server>, id: &str) -> BoxFuture<'static, Outcome> {
  let content = match server.settings.preset(id) {
    Ok(preset) => preset.content,
    Err(err) => return refuse(err),
  };
  let mut results = Vec::new();

  if content.sound != SoundChange::default() {
    results.push(queue(server, Action::Sound(content.sound)));
  }

  for (id, change) in content.monitors {
    let result = queue(server, Action::Monitor { id, change });
    results.push(result.map(ignore_missing).boxed());
  }

  async {
    let mut failures = Vec::new();

    for result in results {
      if let Err(err) = result.await {
        failures.push(err.to_string());
      }
    }

    if failures.is_empty() { Ok(None) } else { Err(Error::Internal(failures.join("; "))) }
  }
  .boxed()
}

fn ignore_missing(result: Result<(), Error>) -> Result<(), Error> {
  if matches!(result, Err(Error::NotFound(_))) { Ok(()) } else { result }
}
