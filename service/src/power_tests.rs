use std::{
  collections::HashMap,
  io::Read,
  os::unix::net::UnixStream,
  sync::{Arc, Mutex},
  time::{Duration, SystemTime, UNIX_EPOCH},
};

use tokio::{
  sync::watch,
  time::{sleep, timeout},
};
use zbus::{
  Connection, OwnedFd, OwnedObjectPath, OwnedVariant, Variant, interface,
  object_server::SignalEmitter,
};

use crate::{
  ThisPc,
  pc::{Action, Pc, PowerCommand},
  power::PRETEND_MARK,
  state::{PowerAction, Schedule, State},
  test_bus::Bus,
};

/// Longer than the time between two looks at the system.
const PATIENCE: Duration = Duration::from_secs(8);
const PATH: &str = "/org/freedesktop/login1";
const ONLY_SESSION: &str = "/org/freedesktop/login1/session/_34";
/// What logind reports after waking up.
const NOTHING: (&str, u64) = ("suspend", 0);

#[derive(Default)]
struct System {
  calls: Vec<String>,
  scheduled: Option<(String, u64)>,
  is_sleeping: bool,
  /// What kind of session the user has.
  session: Option<&'static str>,
  /// The other end of every hold.
  holds: Vec<UnixStream>,
}

impl System {
  fn active_holds(&mut self) -> usize {
    self.holds.retain_mut(|hold| {
      let ended = hold.read(&mut [0]);
      ended.is_err()
    });
    self.holds.len()
  }
}

/// Acts like logind, without a PC behind it.
#[derive(Clone, Default)]
struct Logind(Arc<Mutex<System>>);

#[interface(name = "org.freedesktop.login1.Manager")]
impl Logind {
  async fn suspend(
    &self,
    _interactive: bool,
    #[zbus(signal_emitter)] emitter: SignalEmitter<'_>,
  ) -> zbus::fdo::Result<()> {
    self.log("suspend");
    self.0.lock().unwrap().is_sleeping = true;
    Self::prepare_for_sleep(&emitter, true).await?;
    Ok(())
  }

  fn power_off(&self, _interactive: bool) {
    self.log("power off");
  }

  fn schedule_shutdown(&self, kind: String, at: u64) {
    self.log(&format!("schedule {kind}"));
    self.0.lock().unwrap().scheduled = Some((kind, at));
  }

  fn cancel_scheduled_shutdown(&self) -> bool {
    self.0.lock().unwrap().scheduled.take().is_some()
  }

  fn inhibit(&self, what: &str, _who: &str, _why: &str, mode: &str) -> OwnedFd {
    assert_eq!((what, mode), ("sleep:shutdown", "delay"));
    let (kept, given) = UnixStream::pair().unwrap();
    kept.set_nonblocking(true).unwrap();
    self.0.lock().unwrap().holds.push(kept);
    std::os::fd::OwnedFd::from(given).into()
  }

  #[zbus(signal)]
  async fn prepare_for_sleep(emitter: &SignalEmitter<'_>, start: bool) -> zbus::Result<()>;

  #[zbus(property)]
  fn preparing_for_sleep(&self) -> bool {
    self.0.lock().unwrap().is_sleeping
  }

  #[zbus(property)]
  fn preparing_for_shutdown_with_metadata(&self) -> HashMap<&str, OwnedVariant> {
    HashMap::from([("preparing", Variant::from(false).try_to_owned().unwrap())])
  }

  #[zbus(property)]
  fn scheduled_shutdown(&self) -> (String, u64) {
    let system = self.0.lock().unwrap();
    system.scheduled.clone().unwrap_or((NOTHING.0.into(), NOTHING.1))
  }
}

impl Logind {
  fn log(&self, call: &str) {
    self.0.lock().unwrap().calls.push(call.into());
  }

  fn calls(&self) -> Vec<String> {
    self.0.lock().unwrap().calls.clone()
  }

  async fn wait_for_holds(&self, count: usize) {
    let reached = async {
      while self.0.lock().unwrap().active_holds() != count {
        sleep(Duration::from_millis(10)).await;
      }
    };
    timeout(PATIENCE, reached).await.expect("the hold never changed");
  }
}

struct User(Logind);

#[interface(name = "org.freedesktop.login1.User")]
impl User {
  #[zbus(property)]
  fn display(&self) -> (String, OwnedObjectPath) {
    let session = self.0.0.lock().unwrap().session;
    let (id, path) = if session.is_some() { ("4", ONLY_SESSION) } else { ("", "/") };

    (id.into(), path.try_into().unwrap())
  }
}

struct Session(Logind);

#[interface(name = "org.freedesktop.login1.Session")]
impl Session {
  #[zbus(property, name = "Type")]
  fn kind(&self) -> &str {
    self.0.0.lock().unwrap().session.unwrap_or_default()
  }
}

struct TestSystem {
  /// The players of the user's session are on the same one.
  bus: Bus,
  logind: Logind,
  _connection: Connection,
}

async fn test_system() -> TestSystem {
  let bus = Bus::start();
  let logind = Logind::default();
  let connection = bus
    .session()
    .name("org.freedesktop.login1")
    .name(PRETEND_MARK)
    .serve_at(PATH, logind.clone())
    .serve_at("/org/freedesktop/login1/user/self", User(logind.clone()))
    .serve_at(ONLY_SESSION, Session(logind.clone()))
    .build()
    .await
    .unwrap();

  TestSystem { bus, logind, _connection: connection }
}

async fn start(system: &TestSystem) -> (Arc<ThisPc>, Arc<State>) {
  let state = Arc::new(State::default());
  let bus = &system.bus;
  let pc = ThisPc::start(state.clone(), || bus.session(), bus.session()).await.unwrap();
  system.logind.wait_for_holds(1).await;

  (pc, state)
}

async fn wait_for<T: Clone>(sender: &watch::Sender<T>, is_ready: impl FnMut(&T) -> bool) -> T {
  let mut receiver = sender.subscribe();
  timeout(PATIENCE, receiver.wait_for(is_ready)).await.expect("never happened").unwrap().clone()
}

fn after(action: PowerAction, delay: u32) -> Action {
  Action::Power(PowerCommand::Start { action, delay })
}

fn minutes_from_now(schedule: &Schedule) -> u64 {
  let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
  (schedule.date.unwrap() - now).div_ceil(60_000)
}

#[tokio::test]
async fn a_development_build_refuses_a_system_without_the_mark() {
  let bus = Bus::start();
  let logind = Logind::default();
  let _connection = bus
    .session()
    .name("org.freedesktop.login1")
    .serve_at(PATH, logind.clone())
    .build()
    .await
    .unwrap();
  let state = Arc::new(State::default());
  let pc = ThisPc::start(state, || bus.session(), bus.session()).await.unwrap();

  assert!(pc.run(after(PowerAction::Suspend, 0)).await.is_err());
  assert!(logind.calls().is_empty());
}

#[tokio::test]
async fn devices_hear_about_a_suspend_before_it_happens() {
  let system = test_system().await;
  let (_pc, state) = start(&system).await;
  let mut device = state.going_down.subscribe();

  // As from the PC's own menu
  system.logind.0.lock().unwrap().is_sleeping = true;
  Logind::prepare_for_sleep(&SignalEmitter::new(&system._connection, PATH).unwrap(), true)
    .await
    .unwrap();
  timeout(PATIENCE, device.wait_for(|action| *action == Some(PowerAction::Suspend)))
    .await
    .unwrap()
    .unwrap();

  assert_eq!(system.logind.0.lock().unwrap().active_holds(), 1);
  drop(device);
  system.logind.wait_for_holds(0).await;
}

#[tokio::test]
async fn opens_again_after_an_unannounced_end() {
  let system = test_system().await;
  let (pc, state) = start(&system).await;

  pc.run(after(PowerAction::Suspend, 0)).await.unwrap();
  wait_for(&state.going_down, Option::is_some).await;
  system.logind.wait_for_holds(0).await;

  // Woke up or was canceled, and logind says nothing
  system.logind.0.lock().unwrap().is_sleeping = false;

  wait_for(&state.going_down, Option::is_none).await;
  system.logind.wait_for_holds(1).await;
  assert!(state.schedules.borrow().is_empty());
}

#[tokio::test]
async fn a_new_action_replaces_the_one_that_waits() {
  let system = test_system().await;
  let (pc, state) = start(&system).await;

  pc.run(after(PowerAction::Reboot, 5)).await.unwrap();
  let [reboot] = &state.schedules.borrow().clone()[..] else { panic!("nothing waits") };
  assert_eq!((reboot.action, minutes_from_now(reboot)), (PowerAction::Reboot, 5));

  pc.run(after(PowerAction::Suspend, 30)).await.unwrap();
  let [suspend] = &state.schedules.borrow().clone()[..] else { panic!("nothing waits") };
  assert_eq!((suspend.action, minutes_from_now(suspend)), (PowerAction::Suspend, 30));
  assert_eq!(system.logind.0.lock().unwrap().scheduled, None);

  pc.run(Action::Power(PowerCommand::Cancel)).await.unwrap();
  assert!(state.schedules.borrow().is_empty());
}

#[tokio::test]
async fn sees_a_shutdown_scheduled_on_the_pc_itself() {
  let system = test_system().await;
  let (_pc, state) = start(&system).await;

  system.logind.schedule_shutdown("poweroff".into(), 4_000_000_000_000_000);

  let schedules = wait_for(&state.schedules, |schedules| !schedules.is_empty()).await;
  assert_eq!(schedules[0].action, PowerAction::Poweroff);
  assert_eq!(schedules[0].date, Some(4_000_000_000_000));
}

#[tokio::test]
async fn another_suspend_cancels_the_one_that_waits() {
  let system = test_system().await;
  let (pc, state) = start(&system).await;
  pc.run(after(PowerAction::Suspend, 30)).await.unwrap();

  system.logind.0.lock().unwrap().is_sleeping = true;
  pc.refresh();
  wait_for(&state.going_down, Option::is_some).await;

  wait_for(&state.schedules, Vec::is_empty).await;
}

#[tokio::test]
async fn only_a_desktop_counts_as_a_session() {
  let system = test_system().await;
  let (pc, state) = start(&system).await;
  let log_in = |session| {
    system.logind.0.lock().unwrap().session = session;
    pc.refresh();
  };
  assert!(!*state.has_session.borrow());

  log_in(Some("wayland"));
  wait_for(&state.has_session, |has_session| *has_session).await;

  // As over SSH, once the desktop is gone
  log_in(Some("tty"));
  wait_for(&state.has_session, |has_session| !has_session).await;
}
