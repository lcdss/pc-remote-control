use std::{
  sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
  },
  thread,
  time::Duration,
};

use dbus::blocking::Connection;
use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_shell::{process::CommandEvent, ShellExt};
use tokio::sync::watch;

use super::{
  devices::{Device, Devices},
  error::ApiError,
  handlers::{
    media_player::{read_players, Player},
    system::{read_schedules, read_sound, Sound, SystemSchedule},
  },
  monitors::{Monitor, MonitorChange, Monitors},
  settings::{Preset, PresetContent, Settings},
};

const RESYNC_INTERVAL: Duration = Duration::from_secs(5);
/// Catches the monitor's own buttons and plugged or unplugged screens.
const MONITOR_RESYNC_INTERVAL: Duration = Duration::from_secs(30);
const RETRY_DELAY: Duration = Duration::from_secs(3);
/// Players send several signals for a single change.
const SIGNAL_BURST: Duration = Duration::from_millis(50);

const PLAYER_SIGNALS: [&str; 3] = [
  "type='signal',interface='org.freedesktop.DBus.Properties',member='PropertiesChanged',\
   path='/org/mpris/MediaPlayer2'",
  "type='signal',interface='org.mpris.MediaPlayer2.Player',member='Seeked',\
   path='/org/mpris/MediaPlayer2'",
  "type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',\
   arg0namespace='org.mpris.MediaPlayer2'",
];

#[derive(Serialize)]
#[serde(tag = "type", content = "data", rename_all = "lowercase")]
pub enum Event<'a> {
  Players(&'a [Player]),
  Sound(Option<&'a Sound>),
  Schedules(&'a [SystemSchedule]),
  Monitors(&'a [Monitor]),
  Presets(&'a [Preset]),
  Devices(&'a [Device]),
}

/// The state every connected client sees. Publishing an equal value notifies nobody.
pub struct Live {
  tauri: AppHandle,
  pub players: watch::Sender<Vec<Player>>,
  pub sound: watch::Sender<Option<Sound>>,
  pub schedules: watch::Sender<Vec<SystemSchedule>>,
  pub monitors: watch::Sender<Vec<Monitor>>,
  pub presets: watch::Sender<Vec<Preset>>,
  pub devices: Devices,
  displays: Monitors,
  settings: Settings,
  monitor_changes: AtomicU64,
}

impl Live {
  pub fn start(tauri: AppHandle, settings: Settings) -> Arc<Self> {
    let live = Arc::new(Self {
      displays: Monitors::new(tauri.clone()),
      tauri,
      players: watch::Sender::default(),
      sound: watch::Sender::default(),
      schedules: watch::Sender::default(),
      monitors: watch::Sender::default(),
      presets: watch::Sender::new(settings.presets()),
      devices: Devices::default(),
      settings,
      monitor_changes: AtomicU64::default(),
    });

    let players = live.clone();
    thread::spawn(move || players.watch_players());
    tokio::spawn(live.clone().watch_sound());
    tokio::spawn(live.clone().resync_schedules());
    tokio::spawn(live.clone().resync_monitors());

    live
  }

  pub async fn refresh_all(self: &Arc<Self>) {
    let live = self.clone();
    // Takes over a second, so the client gets the last known monitors first
    tokio::spawn(async move { live.refresh_monitors().await });

    let live = self.clone();
    let players = tokio::task::spawn_blocking(move || live.refresh_players());

    let _ = tokio::join!(players, self.refresh_sound(), self.refresh_schedules());
  }

  pub async fn refresh_schedules(&self) {
    publish(&self.schedules, read_schedules(&self.tauri).await);
  }

  pub async fn change_monitor(&self, id: &str, change: &MonitorChange) -> Result<(), ApiError> {
    let result = self.displays.apply(id, change).await;
    self.monitor_changes.fetch_add(1, Ordering::Relaxed);
    result?;
    self.update_monitor(id, |monitor| monitor.update(change));

    Ok(())
  }

  /// An empty name goes back to the monitor's own name for the input.
  pub async fn rename_input(&self, id: &str, code: u8, name: &str) -> Result<(), ApiError> {
    let default_name = self.displays.default_input_name(id, code).await?;
    self.settings.rename_input(id, code, name)?;
    self.monitor_changes.fetch_add(1, Ordering::Relaxed);

    let name = self.settings.input_name(id, code).unwrap_or(default_name);
    self.update_monitor(id, |monitor| {
      monitor.rename_inputs(|input| (input == code).then(|| name.clone()));
    });

    Ok(())
  }

  pub fn create_preset(&self, content: PresetContent) -> Result<(), ApiError> {
    self.settings.create_preset(content)?;
    self.publish_presets();

    Ok(())
  }

  pub fn replace_preset(&self, id: &str, content: PresetContent) -> Result<(), ApiError> {
    self.settings.replace_preset(id, content)?;
    self.publish_presets();

    Ok(())
  }

  pub fn remove_preset(&self, id: &str) -> Result<(), ApiError> {
    self.settings.remove_preset(id)?;
    self.publish_presets();

    Ok(())
  }

  /// Skips monitors that aren't connected, and still applies the rest when one fails.
  pub async fn apply_preset(&self, id: &str) -> Result<(), ApiError> {
    let mut failures = Vec::new();

    for (monitor, change) in self.settings.preset(id)?.content.monitors {
      match self.change_monitor(&monitor, &change).await {
        Ok(()) | Err(ApiError::NotFound(_)) => {}
        Err(err) => failures.push(err.to_string()),
      }
    }

    if failures.is_empty() {
      return Ok(());
    }

    Err(ApiError::Internal(failures.join("; ")))
  }

  fn publish_presets(&self) {
    self.presets.send_replace(self.settings.presets());
  }

  fn update_monitor(&self, id: &str, update: impl FnOnce(&mut Monitor)) {
    self.monitors.send_if_modified(|monitors| {
      let Some(monitor) = monitors.iter_mut().find(|monitor| monitor.id() == id) else {
        return false;
      };
      let before = monitor.clone();
      update(monitor);
      *monitor != before
    });
  }

  async fn refresh_monitors(&self) {
    let changes = self.monitor_changes.load(Ordering::Relaxed);
    let last_known = self.monitors.borrow().clone();
    let monitors = self.displays.read_all(&last_known).await.map(|mut monitors| {
      for monitor in &mut monitors {
        let id = monitor.id().to_owned();
        monitor.rename_inputs(|code| self.settings.input_name(&id, code));
      }
      monitors
    });
    let is_outdated = self.monitor_changes.load(Ordering::Relaxed) != changes;

    if !is_outdated {
      publish(&self.monitors, monitors);
    }
  }

  async fn refresh_sound(&self) {
    publish(&self.sound, read_sound(&self.tauri).await.map(Some));
  }

  fn refresh_players(&self) {
    publish(&self.players, read_players());
  }

  fn has_clients(&self) -> bool {
    self.players.receiver_count() > 0
  }

  fn watch_players(&self) {
    loop {
      if let Err(err) = self.listen_to_players() {
        eprintln!("Lost the media player signals: {err}");
      }

      thread::sleep(RETRY_DELAY);
    }
  }

  fn listen_to_players(&self) -> Result<(), dbus::Error> {
    let connection = Connection::new_session()?;

    for rule in PLAYER_SIGNALS {
      connection.add_match_no_cb(rule)?;
    }

    loop {
      // Also wakes up without a signal, because playing doesn't report the position
      connection.channel().blocking_pop_message(RESYNC_INTERVAL)?;
      thread::sleep(SIGNAL_BURST);
      while connection.channel().blocking_pop_message(Duration::ZERO)?.is_some() {}

      if self.has_clients() {
        self.refresh_players();
      }
    }
  }

  async fn watch_sound(self: Arc<Self>) {
    loop {
      if let Err(err) = self.listen_to_sound().await {
        eprintln!("Lost the sound events: {err}");
      }

      tokio::time::sleep(RETRY_DELAY).await;
    }
  }

  async fn listen_to_sound(&self) -> Result<(), ApiError> {
    let command = self.tauri.shell().command("pactl").arg("subscribe").env("LC_ALL", "C");
    let (mut events, _child) = command.spawn()?;

    while let Some(event) = events.recv().await {
      let CommandEvent::Stdout(line) = event else {
        continue;
      };
      let line = String::from_utf8_lossy(&line);
      // "on server" is the default sink changing
      let changes_sound = line.contains("on sink #") || line.contains("on server");

      if changes_sound && self.has_clients() {
        self.refresh_sound().await;
      }
    }

    Err(ApiError::Internal("pactl subscribe exited".into()))
  }

  async fn resync_monitors(self: Arc<Self>) {
    loop {
      tokio::time::sleep(MONITOR_RESYNC_INTERVAL).await;

      if self.has_clients() {
        self.refresh_monitors().await;
      }
    }
  }

  async fn resync_schedules(self: Arc<Self>) {
    loop {
      tokio::time::sleep(RESYNC_INTERVAL).await;

      if self.has_clients() {
        self.refresh_schedules().await;
      }
    }
  }
}

fn publish<T: PartialEq>(sender: &watch::Sender<T>, value: Result<T, ApiError>) {
  match value {
    Ok(value) => {
      sender.send_if_modified(|current| {
        let changed = *current != value;
        *current = value;
        changed
      });
    }
    Err(err) => eprintln!("Failed to refresh the live state: {err}"),
  }
}
