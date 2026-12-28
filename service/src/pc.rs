use futures_util::future::BoxFuture;
use serde::{Deserialize, Serialize};

use crate::{
  error::Error,
  settings::SoundChange,
  state::{MonitorChange, PowerAction},
};

/// The parts of a PC a device can control. It publishes its own state.
pub trait Pc: Send + Sync {
  /// Finishes once the state it changed is published, except for players, which apply changes on
  /// their own time.
  fn run(&self, action: Action) -> BoxFuture<'_, Result<(), Error>>;

  /// A device connected. State nobody was watching can be old by now.
  fn refresh(&self);

  /// The current artwork of a player, by its unique name.
  fn cover_art(&self, player: String) -> BoxFuture<'_, Result<Image, Error>>;

  /// The monitor's own name for an input.
  fn input_name(&self, monitor: String, code: u8) -> BoxFuture<'_, Result<String, Error>>;
}

pub struct Image {
  pub bytes: Vec<u8>,
  pub mime: &'static str,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
  Player { name: String, command: PlayerCommand },
  Sound(SoundChange),
  Mute(bool),
  Monitor { id: String, change: MonitorChange },
  Power(PowerCommand),
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "command", content = "value", rename_all = "camelCase")]
pub enum PlayerCommand {
  Play,
  Pause,
  Next,
  Previous,
  Quit,
  Raise,
  /// Turns it on or off.
  Fullscreen,
  /// In percent.
  Volume(u8),
  /// In seconds.
  Position(u64),
  Rate(f64),
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PowerCommand {
  Lock,
  /// After some minutes, or now.
  Start {
    action: PowerAction,
    delay: u32,
  },
  /// Once the player's current track ends.
  AfterTrack {
    action: PowerAction,
    player: String,
  },
  Cancel,
}
