mod control;

use std::{
  sync::{Arc, Mutex, MutexGuard, PoisonError},
  time::{Duration, SystemTime, UNIX_EPOCH},
};

pub use control::run as run_control;
use futures_util::{FutureExt, future::BoxFuture};
use tokio::time::sleep;

use crate::{
  error::Error,
  pc::{Action, Image, Pc, PlayerCommand, PowerCommand},
  state::{Input, Monitor, Player, PlayerStatus, Schedule, Sound, SoundOutput, State, publish},
};

const COVER: &[u8] = include_bytes!("cover.jpg");

#[derive(Default)]
struct Behavior {
  refuses: bool,
  /// Before every action.
  delay: Duration,
  /// Every action so far.
  log: Vec<Action>,
}

/// A PC that only exists in memory. Nothing it does reaches the real one.
pub struct PretendPc {
  state: Arc<State>,
  behavior: Mutex<Behavior>,
}

impl PretendPc {
  pub fn new(state: Arc<State>) -> Arc<Self> {
    let pc = Arc::new(Self { state, behavior: Mutex::default() });
    pc.reset();
    pc
  }

  pub fn reset(&self) {
    *self.behavior() = Behavior::default();
    publish(&self.state.players, players());
    publish(&self.state.sound, Some(sound()));
    publish(&self.state.monitors, monitors());
    publish(&self.state.schedules, Vec::new());
  }

  pub fn refuse(&self, refuses: bool) {
    self.behavior().refuses = refuses;
  }

  pub fn delay(&self, delay: Duration) {
    self.behavior().delay = delay;
  }

  pub fn log(&self) -> Vec<Action> {
    self.behavior().log.clone()
  }

  fn behavior(&self) -> MutexGuard<'_, Behavior> {
    self.behavior.lock().unwrap_or_else(PoisonError::into_inner)
  }

  fn apply(&self, action: Action) -> Result<(), Error> {
    match action {
      Action::Player { name, command } => self.apply_to_player(&name, command)?,
      Action::Sound(change) => self.change_sound(|sound| {
        sound.volume = change.volume.unwrap_or(sound.volume);
        sound.output = change.output.unwrap_or_else(|| sound.output.clone());
      }),
      Action::Mute(muted) => self.change_sound(|sound| sound.muted = muted),
      Action::Monitor { id, change } => {
        let mut monitors = self.state.monitors.borrow().clone();
        let monitor = monitors.iter_mut().find(|monitor| monitor.id == id);
        monitor.ok_or_else(|| Error::NotFound("Monitor not found".into()))?.update(&change);
        publish(&self.state.monitors, monitors);
      }
      Action::Power(command) => self.apply_power(command),
    }

    Ok(())
  }

  fn change_sound(&self, change: impl FnOnce(&mut Sound)) {
    let mut sound = self.state.sound.borrow().clone();
    sound.as_mut().map(change);
    publish(&self.state.sound, sound);
  }

  fn apply_to_player(&self, name: &str, command: PlayerCommand) -> Result<(), Error> {
    let mut players = self.state.players.borrow().clone();
    let index = players.iter().position(|player| player.name == name);
    let index = index.ok_or_else(|| Error::NotFound("Player not found".into()))?;
    let player = &mut players[index];

    match command {
      PlayerCommand::Play => player.status = Some(PlayerStatus::Playing),
      PlayerCommand::Pause => player.status = Some(PlayerStatus::Paused),
      PlayerCommand::Fullscreen => player.fullscreen = !player.fullscreen,
      PlayerCommand::Volume(volume) => player.volume = Some(volume.into()),
      PlayerCommand::Position(position) => player.position = Some(position),
      PlayerCommand::Rate(rate) => player.playback_rate = Some(rate),
      PlayerCommand::Quit => {
        players.remove(index);
      }
      PlayerCommand::Next | PlayerCommand::Previous | PlayerCommand::Raise => {}
    }

    publish(&self.state.players, players);
    Ok(())
  }

  fn apply_power(&self, command: PowerCommand) {
    let schedules = match command {
      PowerCommand::Start { action, delay } if delay > 0 => {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        let at = now + Duration::from_secs(u64::from(delay) * 60);
        let date = u64::try_from(at.as_millis()).ok();

        vec![Schedule { action, date, track: None, player: None }]
      }
      PowerCommand::AfterTrack { action, player } => {
        let players = self.state.players.borrow();
        let track = players.iter().find(|shown| shown.name == player);
        let track = track.map(|player| player.title.clone());

        vec![Schedule { action, date: None, track, player: Some(player) }]
      }
      PowerCommand::Cancel => Vec::new(),
      PowerCommand::Lock | PowerCommand::Start { .. } => return,
    };

    publish(&self.state.schedules, schedules);
  }
}

impl Pc for PretendPc {
  fn refresh(&self) {}

  fn run(&self, action: Action) -> BoxFuture<'_, Result<(), Error>> {
    async move {
      let (refuses, delay) = {
        let mut behavior = self.behavior();
        behavior.log.push(action.clone());
        (behavior.refuses, behavior.delay)
      };

      sleep(delay).await;

      if refuses {
        return Err(Error::Internal("The PC said no".into()));
      }

      self.apply(action)
    }
    .boxed()
  }

  fn cover_art(&self, player: String) -> BoxFuture<'_, Result<Image, Error>> {
    async move {
      let players = self.state.players.borrow();
      let has_cover = players.iter().any(|shown| shown.name == player && shown.art_id.is_some());

      if !has_cover {
        return Err(Error::NotFound("No cover art".into()));
      }

      Ok(Image { bytes: COVER.into(), mime: "image/jpeg" })
    }
    .boxed()
  }

  fn input_name(&self, _monitor: String, code: u8) -> BoxFuture<'_, Result<String, Error>> {
    async move {
      let input = inputs().into_iter().find(|input| input.code == code);

      input.map(|input| input.name).ok_or_else(|| Error::NotFound("Input not found".into()))
    }
    .boxed()
  }
}

fn players() -> Vec<Player> {
  let vlc = Player {
    id: "VLC media player".into(),
    name: "vlc".into(),
    title: "Sintel".into(),
    artists: Some(vec!["Blender".into()]),
    art_id: Some("sintel".into()),
    status: Some(PlayerStatus::Playing),
    position: Some(60),
    length: Some(888),
    volume: Some(50.0),
    playback_rate: Some(1.0),
    can_play: true,
    can_pause: true,
    can_go_next: true,
    can_go_previous: true,
    can_set_fullscreen: true,
    can_set_playback_rate: true,
    can_raise: true,
    can_control: true,
    can_quit: true,
    has_position: true,
    has_volume: true,
    ..Player::default()
  };
  let spotify = Player {
    id: "Spotify".into(),
    name: "spotify".into(),
    title: "Nightcall".into(),
    artists: Some(vec!["Kavinsky".into()]),
    art_id: None,
    status: Some(PlayerStatus::Paused),
    volume: Some(80.0),
    can_set_fullscreen: false,
    can_set_playback_rate: false,
    ..vlc.clone()
  };

  vec![vlc, spotify]
}

fn sound() -> Sound {
  let output = |name: &str, description: &str| SoundOutput {
    name: name.into(),
    description: description.into(),
  };

  Sound {
    volume: 40,
    muted: false,
    output: "speakers".into(),
    outputs: vec![output("speakers", "Speakers"), output("headphones", "Headphones")],
  }
}

fn inputs() -> Vec<Input> {
  let input = |code, name: &str| Input { code, name: name.into() };

  vec![input(15, "DisplayPort-1"), input(17, "HDMI-1"), input(18, "HDMI-2")]
}

fn monitors() -> Vec<Monitor> {
  let monitor = |id: &str, name: &str, brightness, input| Monitor {
    id: id.into(),
    name: name.into(),
    brightness,
    power: true,
    input: Some(input),
    inputs: inputs(),
  };

  vec![monitor("m1", "LG UltraFine", 40, 15), monitor("m2", "DELL S2721DGF", 60, 17)]
}
