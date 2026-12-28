use std::{
  collections::HashMap,
  io::{BufRead, BufReader},
  process::{Child, Command, Stdio},
  sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
  },
  time::Duration,
};

use tokio::{sync::watch, time::timeout};
use zbus::{Connection, ObjectPath, OwnedVariant, Variant, connection::Builder, interface};

use crate::{
  ThisPc,
  pc::{Action, Pc, PlayerCommand},
  state::{Player, State},
};

const PATIENCE: Duration = Duration::from_secs(3);

/// A bus of the test's own, so it never meets the real players.
struct Bus {
  daemon: Child,
  address: String,
}

impl Bus {
  fn start() -> Self {
    let mut daemon = Command::new("dbus-daemon")
      .args(["--session", "--nofork", "--print-address"])
      .stdout(Stdio::piped())
      .spawn()
      .unwrap();
    let mut address = String::new();
    BufReader::new(daemon.stdout.take().unwrap()).read_line(&mut address).unwrap();

    Self { daemon, address: address.trim().into() }
  }

  fn session(&self) -> Builder<'static> {
    Builder::address(self.address.as_str())
  }
}

impl Drop for Bus {
  fn drop(&mut self) {
    let _ = self.daemon.kill();
    let _ = self.daemon.wait();
  }
}

#[derive(Clone, Default)]
struct Controls {
  is_frozen: Arc<AtomicBool>,
  calls: Arc<Mutex<Vec<String>>>,
}

impl Controls {
  fn log(&self, call: String) {
    self.calls.lock().unwrap().push(call);
  }
}

struct App;

#[interface(name = "org.mpris.MediaPlayer2")]
impl App {
  #[zbus(property)]
  fn identity(&self) -> &str {
    "VLC media player"
  }
}

struct Media {
  title: &'static str,
  volume: f64,
  controls: Controls,
}

#[interface(name = "org.mpris.MediaPlayer2.Player")]
impl Media {
  fn pause(&self) {
    self.controls.log("pause".into());
  }

  fn set_position(&self, track: ObjectPath<'_>, position: i64) {
    self.controls.log(format!("{track} {position}"));
  }

  #[zbus(property)]
  async fn playback_status(&self) -> &str {
    if self.controls.is_frozen.load(Ordering::Relaxed) {
      std::future::pending::<()>().await;
    }

    "Playing"
  }

  #[zbus(property)]
  fn can_pause(&self) -> bool {
    true
  }

  #[zbus(property)]
  fn position(&self) -> i64 {
    61_900_000
  }

  #[zbus(property)]
  fn volume(&self) -> f64 {
    self.volume
  }

  #[zbus(property)]
  fn set_volume(&mut self, volume: f64) {
    self.volume = volume;
  }

  #[zbus(property)]
  fn metadata(&self) -> HashMap<&str, OwnedVariant> {
    let entry = |value: Variant<'_>| value.try_to_owned().unwrap();

    HashMap::from([
      ("mpris:trackid", entry(ObjectPath::try_from("/track/1").unwrap().into())),
      ("mpris:length", entry(888_000_000_i64.into())),
      ("mpris:artUrl", entry("file:///tmp/cover.png".into())),
      ("xesam:title", entry(self.title.into())),
      ("xesam:artist", entry(vec!["Blender"].into())),
    ])
  }
}

/// Quits once dropped.
async fn open_player(bus: &Bus, name: &str, title: &'static str) -> (Connection, Controls) {
  let controls = Controls::default();
  let media = Media { title, volume: 0.5, controls: controls.clone() };
  let path = "/org/mpris/MediaPlayer2";
  let connection = bus
    .session()
    .name(format!("org.mpris.MediaPlayer2.{name}"))
    .serve_at(path, App)
    .serve_at(path, media)
    .build()
    .await
    .unwrap();

  (connection, controls)
}

async fn follow(bus: &Bus) -> (Arc<ThisPc>, watch::Receiver<Vec<Player>>) {
  let state = Arc::new(State::default());
  let players = state.players.subscribe();
  let pc = ThisPc::start(state, || bus.session()).await.unwrap();
  pc.refresh();

  (pc, players)
}

async fn wait_for(
  players: &mut watch::Receiver<Vec<Player>>,
  is_ready: impl FnMut(&Vec<Player>) -> bool,
) -> Vec<Player> {
  timeout(PATIENCE, players.wait_for(is_ready)).await.expect("never happened").unwrap().clone()
}

fn command(player: &Player, command: PlayerCommand) -> Action {
  Action::Player { name: player.name.clone(), command }
}

#[tokio::test]
async fn reads_every_player_once() {
  let bus = Bus::start();
  let (vlc, _) = open_player(&bus, "vlc", "Sintel").await;
  vlc.request_name("org.mpris.MediaPlayer2.vlc.instance1").await.unwrap();
  let _repeater = open_player(&bus, "playerctld", "Sintel").await;
  let (_pc, mut players) = follow(&bus).await;

  let found = wait_for(&mut players, |players| !players.is_empty()).await;
  let [player] = &found[..] else { panic!("{found:?}") };

  assert_eq!((&*player.id, &*player.title), ("VLC media player", "Sintel"));
  assert_eq!((player.position, player.length, player.volume), (Some(61), Some(888), Some(50.0)));
  assert_eq!(player.artists.as_deref(), Some(&["Blender".to_owned()][..]));
  assert!(player.art_id.is_some() && player.art_url.is_none());
  assert!(player.can_pause && !player.can_play);
}

#[tokio::test]
async fn a_frozen_player_keeps_its_last_state_and_holds_back_nobody() {
  let bus = Bus::start();
  let (_vlc, controls) = open_player(&bus, "vlc", "Frozen").await;
  let (_pc, mut players) = follow(&bus).await;
  wait_for(&mut players, |players| players.len() == 1).await;

  controls.is_frozen.store(true, Ordering::Relaxed);
  let _spotify = open_player(&bus, "spotify", "Other").await;

  let found = wait_for(&mut players, |players| players.len() == 2).await;
  assert!(found.iter().any(|player| player.title == "Frozen"));
}

#[tokio::test]
async fn a_command_reaches_its_player_and_the_change_comes_back() {
  let bus = Bus::start();
  let (_vlc, controls) = open_player(&bus, "vlc", "Sintel").await;
  let (pc, mut players) = follow(&bus).await;
  let player = wait_for(&mut players, |players| !players.is_empty()).await.remove(0);

  pc.run(command(&player, PlayerCommand::Pause)).await.unwrap();
  pc.run(command(&player, PlayerCommand::Position(90))).await.unwrap();
  pc.run(command(&player, PlayerCommand::Volume(70))).await.unwrap();
  assert!(pc.run(command(&player, PlayerCommand::Next)).await.is_err());
  assert!(pc.run(command(&player, PlayerCommand::Position(889))).await.is_err());

  assert_eq!(*controls.calls.lock().unwrap(), ["pause", "/track/1 90000000"]);
  wait_for(&mut players, |players| players[0].volume == Some(70.0)).await;
}

#[tokio::test]
async fn only_players_can_be_controlled() {
  let bus = Bus::start();
  let (_vlc, _) = open_player(&bus, "vlc", "Sintel").await;
  let other = bus.session().build().await.unwrap();
  let (pc, _players) = follow(&bus).await;
  let name = other.unique_name().unwrap().to_string();

  let refused = pc.run(Action::Player { name, command: PlayerCommand::Pause }).await;

  assert_eq!(refused.unwrap_err().to_string(), "Player not found");
}

#[tokio::test]
async fn a_closed_player_disappears() {
  let bus = Bus::start();
  let (vlc, _) = open_player(&bus, "vlc", "Sintel").await;
  let (_pc, mut players) = follow(&bus).await;
  wait_for(&mut players, |players| !players.is_empty()).await;

  vlc.close().await.unwrap();

  wait_for(&mut players, Vec::is_empty).await;
}
