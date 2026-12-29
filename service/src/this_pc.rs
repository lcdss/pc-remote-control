use std::{
  sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
  },
  time::Duration,
};

use futures_util::{FutureExt, StreamExt, future::BoxFuture};
use tokio::{
  sync::Notify,
  time::{sleep, timeout},
};
use zbus::connection::Builder;

use crate::{
  error::Error,
  monitors::Monitors,
  pc::{Action, Image, Pc, PowerCommand},
  players::Players,
  power::Power,
  sound,
  state::{Monitor, MonitorChange, Player, State, publish},
};

/// Playing doesn't report the position, and some players forget to report changes.
const RESYNC_INTERVAL: Duration = Duration::from_secs(5);
/// Players send several signals for a single change.
const SIGNAL_BURST: Duration = Duration::from_millis(50);
/// Catches the monitors' own buttons, and plugged or unplugged ones.
const MONITOR_RESYNC_INTERVAL: Duration = Duration::from_secs(30);
const RETRY_DELAY: Duration = Duration::from_secs(3);
/// A new session gets its monitors and sound a while after it starts.
const SESSION_REFRESHES: u8 = 5;

/// The PC the service runs on.
pub struct ThisPc {
  state: Arc<State>,
  players: Players,
  refresh_players: Notify,
  monitors: Monitors,
  refresh_monitors: Notify,
  /// Tells a reading that a change made it outdated.
  monitor_changes: AtomicU64,
  refresh_sound: Notify,
  /// Missing when the system refuses to be controlled.
  power: Option<Arc<Power>>,
}

impl ThisPc {
  /// `session` gives the bus of the user's session, and `system` the one of the whole PC.
  pub async fn start(
    state: Arc<State>,
    session: impl Fn() -> Builder<'static> + Send + Sync + 'static,
    system: Builder<'static>,
  ) -> zbus::Result<Arc<Self>> {
    let players = Players::connect(session).await?;
    let power = Power::connect(state.clone(), system)
      .await
      .inspect_err(|err| eprintln!("Power actions are off: {err}"))
      .ok();
    let pc = Arc::new(Self {
      state,
      players,
      refresh_players: Notify::new(),
      monitors: Monitors::default(),
      refresh_monitors: Notify::new(),
      monitor_changes: AtomicU64::default(),
      refresh_sound: Notify::new(),
      power,
    });
    tokio::spawn(pc.clone().follow_session());
    tokio::spawn(pc.clone().follow_players());
    tokio::spawn(pc.clone().listen_to_sound());
    tokio::spawn(pc.clone().follow_sound());
    tokio::spawn(pc.clone().follow_monitors());

    Ok(pc)
  }

  fn has_session(&self) -> bool {
    *self.state.has_session.borrow()
  }

  async fn wait_for_session(&self, wanted: bool) {
    // The state lives as long as this
    let _ = self.state.has_session.subscribe().wait_for(|has_session| *has_session == wanted).await;
  }

  async fn follow_session(self: Arc<Self>) {
    loop {
      self.wait_for_session(true).await;

      for _ in 0..SESSION_REFRESHES {
        self.refresh();
        sleep(RETRY_DELAY).await;
      }

      self.wait_for_session(false).await;
    }
  }

  async fn follow_players(self: Arc<Self>) {
    loop {
      if let Err(err) = self.listen_to_players().await {
        eprintln!("Lost the media players' signals: {err}");
      }

      sleep(RETRY_DELAY).await;

      while let Err(err) = self.players.reconnect().await {
        eprintln!("Failed to reach the media players again: {err}");
        sleep(RETRY_DELAY).await;
      }
    }
  }

  async fn listen_to_players(&self) -> zbus::Result<()> {
    let mut changes = self.players.changes().await?;

    loop {
      let signaled = tokio::select! {
        change = timeout(RESYNC_INTERVAL, changes.next()) => change,
        () = self.refresh_players.notified() => Ok(Some(())),
      };

      if signaled == Ok(None) {
        return Err(zbus::Error::Failure("the bus closed the connection".into()));
      }

      sleep(SIGNAL_BURST).await;
      while changes.next().now_or_never().flatten().is_some() {}

      let waits_for_track = self.power.as_ref().is_some_and(|power| power.waits_for_track());

      if self.state.players.receiver_count() > 0 || waits_for_track {
        self.read_players().await;
      }
    }
  }

  /// A player that fails a single read keeps its last state.
  async fn read_players(&self) {
    let readings = match self.players.read_all().await {
      Ok(readings) => readings,
      Err(err) => {
        eprintln!("Failed to read the media players: {err}");
        return;
      }
    };

    if let Some(power) = &self.power {
      let fresh: Vec<Player> = readings.iter().filter_map(|(_, player)| player.clone()).collect();
      power.check_track(&fresh).await;
    }

    let last_known = self.state.players.borrow().clone();
    let last_state = |name: &str| last_known.iter().find(|player| player.name == name).cloned();
    let players: Vec<Player> = readings
      .into_iter()
      .filter_map(|(name, player)| player.or_else(|| last_state(&name)))
      .collect();

    publish(&self.state.players, players);
  }

  async fn listen_to_sound(self: Arc<Self>) {
    loop {
      // pactl would start the sound server for the login screen
      self.wait_for_session(true).await;

      tokio::select! {
        result = sound::follow(|| self.refresh_sound.notify_one()) => {
          if let Err(err) = result {
            eprintln!("Lost the sound events: {err}");
          }
        }
        () = self.wait_for_session(false) => {}
      }

      sleep(RETRY_DELAY).await;
    }
  }

  async fn follow_sound(self: Arc<Self>) {
    loop {
      self.refresh_sound.notified().await;

      if self.has_session()
        && self.state.sound.receiver_count() > 0
        && let Err(err) = self.read_sound().await
      {
        eprintln!("Failed to read the sound: {err}");
      }
    }
  }

  async fn read_sound(&self) -> Result<(), Error> {
    publish(&self.state.sound, Some(sound::read().await?));

    Ok(())
  }

  async fn follow_monitors(self: Arc<Self>) {
    loop {
      // Only a session gives access to them
      if self.has_session()
        && self.state.monitors.receiver_count() > 0
        && let Err(err) = self.read_monitors().await
      {
        eprintln!("Failed to read the monitors: {err}");
      }

      // Either way it's time to read again
      let _ = timeout(MONITOR_RESYNC_INTERVAL, self.refresh_monitors.notified()).await;
    }
  }

  async fn read_monitors(&self) -> Result<(), Error> {
    let changes = self.monitor_changes.load(Ordering::Relaxed);
    let last_known = self.state.monitors.borrow().clone();
    let monitors = self.monitors.read_all(&last_known).await?;
    let is_outdated = self.monitor_changes.load(Ordering::Relaxed) != changes;

    if !is_outdated {
      publish(&self.state.monitors, monitors);
    }

    Ok(())
  }

  async fn run_power(&self, command: PowerCommand) -> Result<(), Error> {
    let unavailable = || Error::Internal("Power actions aren't available".into());
    let power = self.power.as_ref().ok_or_else(unavailable)?;

    match command {
      PowerCommand::Lock => power.lock().await,
      PowerCommand::Start { action, delay } => power.start(action, delay).await,
      PowerCommand::AfterTrack { action, player } => {
        power.start_after(action, &self.players.read_one(&player).await?).await
      }
      PowerCommand::Cancel => power.cancel().await,
    }
  }

  async fn change_monitor(&self, id: &str, change: &MonitorChange) -> Result<(), Error> {
    let result = self.monitors.apply(id, change).await;
    self.monitor_changes.fetch_add(1, Ordering::Relaxed);

    if result.is_err() {
      // Part of the change can have worked
      self.refresh_monitors.notify_one();
      return result;
    }

    let mut monitors: Vec<Monitor> = self.state.monitors.borrow().clone();
    monitors.iter_mut().filter(|monitor| monitor.id == id).for_each(|monitor| {
      monitor.update(change);
    });
    publish(&self.state.monitors, monitors);

    Ok(())
  }
}

impl Pc for ThisPc {
  fn run(&self, action: Action) -> BoxFuture<'_, Result<(), Error>> {
    async move {
      match action {
        Action::Player { name, command } => self.players.run(&name, command).await,
        Action::Sound(change) => {
          sound::apply(&change).await?;
          self.read_sound().await
        }
        Action::Mute(muted) => {
          sound::mute(muted).await?;
          self.read_sound().await
        }
        Action::Monitor { id, change } => self.change_monitor(&id, &change).await,
        Action::Power(command) => self.run_power(command).await,
      }
    }
    .boxed()
  }

  fn refresh(&self) {
    self.refresh_players.notify_one();
    self.refresh_sound.notify_one();
    self.refresh_monitors.notify_one();

    if let Some(power) = &self.power {
      power.refresh();
    }
  }

  fn cover_art(&self, player: String) -> BoxFuture<'_, Result<Image, Error>> {
    async move { self.players.cover_art(&player).await }.boxed()
  }
}
