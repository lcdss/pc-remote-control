use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, watch};

use crate::{auth::ShownCode, devices::Device, settings::Preset};

const NOTICE_BACKLOG: usize = 8;

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Player {
  pub id: String,
  /// Unique among the running players.
  pub name: String,
  pub title: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub url: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub art_url: Option<String>,
  /// Changes with an image that has to be loaded from this server.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub art_id: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub artists: Option<Vec<String>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub length: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub position: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub volume: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub playback_rate: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub status: Option<PlayerStatus>,
  pub fullscreen: bool,
  pub can_play: bool,
  pub can_pause: bool,
  pub can_go_next: bool,
  pub can_go_previous: bool,
  pub can_set_fullscreen: bool,
  pub can_set_playback_rate: bool,
  pub can_raise: bool,
  pub can_control: bool,
  pub can_quit: bool,
  pub has_position: bool,
  pub has_volume: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PlayerStatus {
  Playing,
  Paused,
  Stopped,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Sound {
  pub volume: u8,
  pub muted: bool,
  /// The name of the output in use.
  pub output: String,
  pub outputs: Vec<SoundOutput>,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct SoundOutput {
  pub name: String,
  pub description: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Input {
  pub code: u8,
  pub name: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Monitor {
  pub id: String,
  pub name: String,
  pub brightness: u8,
  pub power: bool,
  /// Unset when the monitor reports an input outside its own list.
  pub input: Option<u8>,
  pub inputs: Vec<Input>,
}

impl Monitor {
  /// Reflects a change the monitor already accepted.
  pub fn update(&mut self, change: &MonitorChange) {
    self.brightness = change.brightness.unwrap_or(self.brightness);
    self.power = change.power.unwrap_or(self.power);
    self.input = change.input.or(self.input);
  }
}

/// What to change on a monitor. Anything left out stays as it is.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct MonitorChange {
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub brightness: Option<u8>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub input: Option<u8>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub power: Option<bool>,
}

impl MonitorChange {
  pub fn validate(&self) -> Result<(), crate::Error> {
    if self.brightness.is_some_and(|value| value > 100) {
      return Err(crate::Error::BadRequest("Brightness out of bounds".into()));
    }

    Ok(())
  }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PowerAction {
  Poweroff,
  Reboot,
  Suspend,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Schedule {
  pub action: PowerAction,
  /// Milliseconds since the Unix epoch.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub date: Option<u64>,
  /// The title of the track that has to end first.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub track: Option<String>,
  /// The unique name of the player playing it.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub player: Option<String>,
}

/// What happened to the track before its end.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reason {
  Skipped,
  Stopped,
  /// The player closed.
  Closed,
}

/// Tells the devices that an action won't happen.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Notice {
  pub action: PowerAction,
  pub track: String,
  pub reason: Reason,
}

/// What a connected device receives.
#[derive(Serialize)]
#[serde(tag = "type", content = "data", rename_all = "lowercase")]
pub enum Event<'a> {
  Players(&'a [Player]),
  Sound(Option<&'a Sound>),
  Schedules(&'a [Schedule]),
  Monitors(&'a [Monitor]),
  Presets(&'a [Preset]),
  Devices(&'a [Device]),
  /// Whether someone is logged in to the desktop. Without it there is nothing to control.
  Session(bool),
  /// The code to type on a new device. Only the window on the PC itself gets it.
  Pairing(Option<ShownCode>),
  /// The last thing a device hears before its connection closes.
  #[serde(rename = "goingDown")]
  GoingDown(PowerAction),
  Notice(&'a Notice),
  Answer(&'a Answer),
  /// Nothing changed, but the PC is still there.
  Alive,
}

/// The outcome of a request, sent after the state it changed.
#[derive(Debug, Serialize)]
pub struct Answer {
  /// The one the device gave its request.
  pub id: u64,
  /// Why the PC refused.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub error: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub value: Option<serde_json::Value>,
}

/// The state every connected device sees. Only a real change notifies them.
pub struct State {
  pub players: watch::Sender<Vec<Player>>,
  pub sound: watch::Sender<Option<Sound>>,
  pub schedules: watch::Sender<Vec<Schedule>>,
  pub monitors: watch::Sender<Vec<Monitor>>,
  /// What takes the PC down right now.
  pub going_down: watch::Sender<Option<PowerAction>>,
  /// Whether the user has a graphical session.
  pub has_session: watch::Sender<bool>,
  /// Unlike the state, a notice only reaches the devices connected at that moment.
  pub notices: broadcast::Sender<Notice>,
}

impl Default for State {
  fn default() -> Self {
    Self {
      players: watch::Sender::default(),
      sound: watch::Sender::default(),
      schedules: watch::Sender::default(),
      monitors: watch::Sender::default(),
      going_down: watch::Sender::default(),
      // Until logind says otherwise, as when it can't be asked
      has_session: watch::Sender::new(true),
      notices: broadcast::Sender::new(NOTICE_BACKLOG),
    }
  }
}

pub fn publish<T: PartialEq>(sender: &watch::Sender<T>, value: T) {
  sender.send_if_modified(|current| {
    let changed = *current != value;
    *current = value;
    changed
  });
}
