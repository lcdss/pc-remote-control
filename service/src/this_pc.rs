use std::{sync::Arc, time::Duration};

use futures_util::{FutureExt, StreamExt, future::BoxFuture};
use tokio::{
  sync::Notify,
  time::{sleep, timeout},
};
use zbus::connection::Builder;

use crate::{
  error::Error,
  pc::{Action, Image, Pc},
  players::Players,
  state::{Player, State, publish},
};

/// Playing doesn't report the position, and some players forget to report changes.
const RESYNC_INTERVAL: Duration = Duration::from_secs(5);
/// Players send several signals for a single change.
const SIGNAL_BURST: Duration = Duration::from_millis(50);
const RETRY_DELAY: Duration = Duration::from_secs(3);

/// The PC the service runs on.
pub struct ThisPc {
  state: Arc<State>,
  players: Players,
  refresh: Notify,
}

impl ThisPc {
  /// `session` gives the bus of the user's session.
  pub async fn start(
    state: Arc<State>,
    session: impl Fn() -> Builder<'static>,
  ) -> zbus::Result<Arc<Self>> {
    let players = Players::connect(session).await?;
    let pc = Arc::new(Self { state, players, refresh: Notify::new() });
    tokio::spawn(pc.clone().follow_players());

    Ok(pc)
  }

  async fn follow_players(self: Arc<Self>) {
    loop {
      if let Err(err) = self.listen_to_players().await {
        eprintln!("Lost the media players' signals: {err}");
      }

      sleep(RETRY_DELAY).await;
    }
  }

  async fn listen_to_players(&self) -> zbus::Result<()> {
    let mut changes = self.players.changes().await?;

    loop {
      let signaled = tokio::select! {
        change = timeout(RESYNC_INTERVAL, changes.next()) => change,
        () = self.refresh.notified() => Ok(Some(())),
      };

      if signaled == Ok(None) {
        return Err(zbus::Error::Failure("the bus closed the connection".into()));
      }

      sleep(SIGNAL_BURST).await;
      while changes.next().now_or_never().flatten().is_some() {}

      if self.state.players.receiver_count() > 0 {
        self.refresh_players().await;
      }
    }
  }

  /// A player that fails a single read keeps its last state.
  async fn refresh_players(&self) {
    let readings = match self.players.read_all().await {
      Ok(readings) => readings,
      Err(err) => {
        eprintln!("Failed to read the media players: {err}");
        return;
      }
    };
    let last_known = self.state.players.borrow().clone();
    let last_state = |name: &str| last_known.iter().find(|player| player.name == name).cloned();
    let players: Vec<Player> = readings
      .into_iter()
      .filter_map(|(name, player)| player.or_else(|| last_state(&name)))
      .collect();

    publish(&self.state.players, players);
  }
}

impl Pc for ThisPc {
  fn run(&self, action: Action) -> BoxFuture<'_, Result<(), Error>> {
    async move {
      match action {
        Action::Player { name, command } => self.players.run(&name, command).await,
        _ => Err(Error::Internal("The service can't do this yet".into())),
      }
    }
    .boxed()
  }

  fn refresh(&self) {
    self.refresh.notify_one();
  }

  fn cover_art(&self, player: String) -> BoxFuture<'_, Result<Image, Error>> {
    async move { self.players.cover_art(&player).await }.boxed()
  }

  fn input_name(&self, _monitor: String, _code: u8) -> BoxFuture<'_, Result<String, Error>> {
    async { Err(Error::NotFound("Monitor not found".into())) }.boxed()
  }
}
