use std::{
  sync::{Arc, Mutex, MutexGuard, PoisonError},
  time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use futures_util::{FutureExt, StreamExt, stream::select_all};
use tokio::{
  sync::Notify,
  task::AbortHandle,
  time::{sleep, timeout},
};
use zbus::{
  Connection, MatchRule, MessageStream, OwnedFd, OwnedObjectPath, connection::Builder,
  message::Type, zvariant::DynamicType,
};

use crate::{
  after_track::{AfterTrack, Outcome},
  error::Error,
  properties::Properties,
  state::{Notice, Player, PowerAction, Schedule, State, publish},
};

const LOGIND: &str = "org.freedesktop.login1";
const PATH: &str = "/org/freedesktop/login1";
const MANAGER: &str = "org.freedesktop.login1.Manager";
/// The user's graphical session, wherever this program runs.
const SESSION_PATH: &str = "/org/freedesktop/login1/session/auto";
const SESSION: &str = "org.freedesktop.login1.Session";
/// The user this program runs as.
const USER_PATH: &str = "/org/freedesktop/login1/user/self";
const USER: &str = "org.freedesktop.login1.User";
/// Holds every user.
const USERS_PATH: &str = "/org/freedesktop/login1/user";
/// Owned only on a bus made for tests.
pub const PRETEND_MARK: &str = "dev.lcss.PretendSystem";

const CALL_TIMEOUT: Duration = Duration::from_secs(5);
/// logind doesn't announce everything, like a shutdown canceled in its last seconds.
const RESYNC_INTERVAL: Duration = Duration::from_secs(5);
const RETRY_DELAY: Duration = Duration::from_secs(3);
/// How long the devices have to learn that the PC goes down. logind waits up to 5 seconds.
const GOODBYE_TIMEOUT: Duration = Duration::from_secs(1);
/// Minutes to cancel an action once its track ends.
const AFTER_TRACK_DELAY: u32 = 1;

/// Suspends, reboots and powers off the PC, and tells the devices before it goes down.
pub struct Power {
  system: Connection,
  state: Arc<State>,
  refresh: Notify,
  /// Makes logind wait for the devices. Gone while the PC goes down.
  hold: Mutex<Option<OwnedFd>>,
  suspend: Mutex<Option<PendingSuspend>>,
  after_track: Mutex<Option<AfterTrack>>,
}

/// logind can't schedule a suspend, so this program does.
struct PendingSuspend {
  task: AbortHandle,
  /// Milliseconds since the Unix epoch.
  at: u64,
}

/// What logind reports at this moment.
struct Status {
  going_down: Option<PowerAction>,
  schedule: Option<Schedule>,
}

impl Power {
  /// A development build only takes a pretend system, so no test can suspend the real PC.
  pub async fn connect(state: Arc<State>, system: Builder<'static>) -> Result<Arc<Self>, Error> {
    let system = system.method_timeout(CALL_TIMEOUT).build().await?;

    if cfg!(debug_assertions) && !is_pretend(&system).await? {
      return Err(Error::Internal("Development builds can't control the real system".into()));
    }

    let power = Arc::new(Self {
      system,
      state,
      refresh: Notify::new(),
      hold: Mutex::default(),
      suspend: Mutex::default(),
      after_track: Mutex::default(),
    });
    // Before any device connects, so none takes a login screen for a desktop
    power.update_session().await;
    tokio::spawn(power.clone().follow());

    Ok(power)
  }

  pub fn refresh(&self) {
    self.refresh.notify_one();
  }

  async fn follow(self: Arc<Self>) {
    loop {
      if let Err(err) = self.listen().await {
        eprintln!("Lost the system's signals: {err}");
      }

      sleep(RETRY_DELAY).await;
    }
  }

  async fn listen(&self) -> Result<(), Error> {
    let any_signal = || MatchRule::builder().msg_type(Type::Signal).sender(LOGIND);
    let signal = || any_signal().path(PATH);
    let rules = [
      signal().interface(MANAGER).member("PrepareForSleep").build()?,
      signal().interface(MANAGER).member("PrepareForShutdown").build()?,
      signal().interface(MANAGER).member("SessionNew").build()?,
      signal().interface(MANAGER).member("SessionRemoved").build()?,
      signal().member("PropertiesChanged").build()?,
      any_signal().path_namespace(USERS_PATH).member("PropertiesChanged").build()?,
    ];
    let mut streams = Vec::new();

    for rule in rules {
      streams.push(MessageStream::for_match_rule(rule, &self.system, None).await?);
    }

    let mut signals = select_all(streams);

    loop {
      self.update_session().await;

      if let Err(err) = self.update().await {
        eprintln!("Failed to read the system's state: {err}");
      }

      let signaled = tokio::select! {
        signal = timeout(RESYNC_INTERVAL, signals.next()) => signal.map(|signal| signal.is_some()),
        () = self.refresh.notified() => Ok(true),
      };

      if signaled == Ok(false) {
        return Err(Error::Internal("the bus closed the connection".into()));
      }

      while signals.next().now_or_never().flatten().is_some() {}
    }
  }

  async fn update_session(&self) {
    match self.has_session().await {
      Ok(has_session) => publish(&self.state.has_session, has_session),
      Err(err) => eprintln!("Failed to read the user's session: {err}"),
    }
  }

  async fn has_session(&self) -> Result<bool, Error> {
    let user = self.properties(USER_PATH, USER).await?;
    // The one logind takes as the user's main session, which can be a text one
    let session = user.get::<(String, OwnedObjectPath)>("Display").filter(|(id, _)| !id.is_empty());

    let Some((_, path)) = session else {
      return Ok(false);
    };
    let kind = self.properties(path.as_str(), SESSION).await?.get::<String>("Type");

    Ok(kind.is_some_and(|kind| ["wayland", "x11", "mir"].contains(&&*kind)))
  }

  async fn properties(&self, path: &str, interface: &str) -> Result<Properties, Error> {
    let reply = self.call(path, "org.freedesktop.DBus.Properties", "GetAll", &interface).await?;

    Ok(Properties::new(reply.body().deserialize()?))
  }

  /// Always asks again, because a remembered answer could keep the PC closed to its devices.
  async fn update(&self) -> Result<(), Error> {
    let status = self.read().await?;
    let was_going_down = self.state.going_down.borrow().is_some();

    match status.going_down {
      Some(action) if !was_going_down => self.go_down(action).await,
      Some(_) => {}
      None => {
        publish(&self.state.going_down, None);
        self.take_hold().await?;
      }
    }

    self.publish_schedule(status.schedule);

    Ok(())
  }

  async fn go_down(&self, action: PowerAction) {
    // Otherwise it could suspend the PC long after it woke up
    self.cancel_suspend();
    publish(&self.state.going_down, Some(action));

    // Every connection watches it until it has told its device
    let _ = timeout(GOODBYE_TIMEOUT, self.state.going_down.closed()).await;
    lock(&self.hold).take();
  }

  async fn take_hold(&self) -> Result<(), Error> {
    if lock(&self.hold).is_some() {
      return Ok(());
    }

    let request = ("sleep:shutdown", "PC Remote Control", "Telling the connected devices", "delay");
    let reply = self.call(PATH, MANAGER, "Inhibit", &request).await?;
    lock(&self.hold).replace(reply.body().deserialize()?);

    Ok(())
  }

  async fn read(&self) -> Result<Status, Error> {
    let properties = self.properties(PATH, MANAGER).await?;
    let is_sleeping = properties.flag("PreparingForSleep");
    let shutdown = properties.group("PreparingForShutdownWithMetadata");
    let kind = shutdown.get::<String>("type").unwrap_or_default();
    let shutting_down = shutdown.flag("preparing").then(|| shutdown_action(&kind)).flatten();
    let going_down = if is_sleeping { Some(PowerAction::Suspend) } else { shutting_down };

    // While going down it holds something else, and after a suspend it stays at "suspend" 0
    let schedule = properties
      .get::<(String, u64)>("ScheduledShutdown")
      .filter(|(_, at)| going_down.is_none() && (1..u64::MAX).contains(at))
      .and_then(|(kind, at)| Some((shutdown_action(&kind)?, at / 1_000)))
      .map(|(action, at)| Schedule { action, date: Some(at), track: None, player: None });

    Ok(Status { going_down, schedule })
  }

  fn publish_schedule(&self, shutdown: Option<Schedule>) {
    let after_track = || {
      lock(&self.after_track).as_ref().map(|waiting| Schedule {
        action: waiting.action,
        date: None,
        track: Some(waiting.title.clone()),
        player: Some(waiting.player.clone()),
      })
    };
    let suspend = || {
      lock(&self.suspend).as_ref().map(|pending| Schedule {
        action: PowerAction::Suspend,
        date: Some(pending.at),
        track: None,
        player: None,
      })
    };
    let schedule = shutdown.or_else(after_track).or_else(suspend);

    publish(&self.state.schedules, schedule.into_iter().collect());
  }

  async fn read_schedule(&self) -> Result<(), Error> {
    let status = self.read().await?;
    self.publish_schedule(status.schedule);

    Ok(())
  }

  pub async fn lock(&self) -> Result<(), Error> {
    self.call(SESSION_PATH, SESSION, "Lock", &()).await?;

    Ok(())
  }

  /// Only one action can wait, so a new one replaces whatever another device chose.
  pub async fn start(self: &Arc<Self>, action: PowerAction, minutes: u32) -> Result<(), Error> {
    self.clear().await?;

    match (action, minutes) {
      (_, 0) => self.run(action).await?,
      (PowerAction::Suspend, _) => self.suspend_in(minutes),
      _ => {
        let at = u64::try_from(after(minutes).as_micros()).map_err(Error::internal)?;
        self.call(PATH, MANAGER, "ScheduleShutdown", &(shutdown_name(action), at)).await?;
      }
    }

    self.read_schedule().await
  }

  pub async fn start_after(&self, action: PowerAction, player: &Player) -> Result<(), Error> {
    let waiting = AfterTrack::new(action, player, Instant::now())?;
    self.clear().await?;
    lock(&self.after_track).replace(waiting);

    self.read_schedule().await
  }

  pub async fn cancel(&self) -> Result<(), Error> {
    self.clear().await?;

    self.read_schedule().await
  }

  async fn clear(&self) -> Result<(), Error> {
    lock(&self.after_track).take();
    self.cancel_suspend();
    self.call(PATH, MANAGER, "CancelScheduledShutdown", &()).await?;

    Ok(())
  }

  async fn run(&self, action: PowerAction) -> Result<(), Error> {
    let method = match action {
      PowerAction::Poweroff => "PowerOff",
      PowerAction::Reboot => "Reboot",
      PowerAction::Suspend => "Suspend",
    };
    let asks_for_password = false;
    self.call(PATH, MANAGER, method, &asks_for_password).await?;

    Ok(())
  }

  fn suspend_in(self: &Arc<Self>, minutes: u32) {
    let power = self.clone();
    let wait = minutes_long(minutes);
    let task = tokio::spawn(async move {
      sleep(wait).await;
      lock(&power.suspend).take();

      if let Err(err) = power.run(PowerAction::Suspend).await {
        eprintln!("Failed to suspend after the delay: {err}");
        power.refresh();
      }
    });
    let at = u64::try_from(after(minutes).as_millis()).unwrap_or(u64::MAX);

    lock(&self.suspend).replace(PendingSuspend { task: task.abort_handle(), at });
  }

  fn cancel_suspend(&self) {
    if let Some(pending) = lock(&self.suspend).take() {
      pending.task.abort();
    }
  }

  pub fn waits_for_track(&self) -> bool {
    lock(&self.after_track).is_some()
  }

  /// Only takes players that just answered. A remembered state would never end.
  pub async fn check_track(self: &Arc<Self>, players: &[Player]) {
    let ended = {
      let mut slot = lock(&self.after_track);
      let Some(waiting) = slot.as_mut() else {
        return;
      };

      match waiting.check(players, Instant::now()) {
        Outcome::Waiting => return,
        outcome => slot.take().map(|waiting| (waiting, outcome)),
      }
    };

    let result = match ended {
      Some((waiting, Outcome::Canceled(reason))) => {
        let notice = Notice { action: waiting.action, track: waiting.title, reason };
        // Fails when nobody is connected
        let _ = self.state.notices.send(notice);
        self.read_schedule().await
      }
      Some((waiting, _)) => self.start(waiting.action, AFTER_TRACK_DELAY).await,
      None => Ok(()),
    };

    if let Err(err) = result {
      eprintln!("Failed to act once the track ended: {err}");
    }
  }

  async fn call(
    &self,
    path: &str,
    interface: &str,
    method: &str,
    body: &(impl serde::Serialize + DynamicType),
  ) -> zbus::Result<zbus::Message> {
    self.system.call_method(Some(LOGIND), path, Some(interface), method, body).await
  }
}

async fn is_pretend(system: &Connection) -> zbus::Result<bool> {
  let bus = "org.freedesktop.DBus";
  let reply = system
    .call_method(Some(bus), "/org/freedesktop/DBus", Some(bus), "NameHasOwner", &PRETEND_MARK)
    .await?;

  reply.body().deserialize()
}

fn shutdown_name(action: PowerAction) -> &'static str {
  if action == PowerAction::Reboot { "reboot" } else { "poweroff" }
}

fn shutdown_action(name: &str) -> Option<PowerAction> {
  match name {
    "poweroff" | "halt" => Some(PowerAction::Poweroff),
    "reboot" | "kexec" | "soft-reboot" => Some(PowerAction::Reboot),
    _ => None,
  }
}

fn minutes_long(minutes: u32) -> Duration {
  Duration::from_secs(u64::from(minutes) * 60)
}

/// Since the Unix epoch.
fn after(minutes: u32) -> Duration {
  SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default() + minutes_long(minutes)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
