use std::{
  io::ErrorKind,
  sync::{Mutex, PoisonError},
  time::Duration,
};

use futures_util::{Stream, StreamExt, future::join_all, stream::select_all};
use tokio::time::timeout;
use zbus::{
  Connection, MatchRule, MessageStream, ObjectPath, OwnedObjectPath, Variant, connection::Builder,
  message::Type, names::OwnedUniqueName, zvariant::DynamicType,
};

use crate::{
  cover_art,
  error::Error,
  pc::{Image, PlayerCommand},
  properties::Properties,
  state::{Player, PlayerStatus},
};

const PATH: &str = "/org/mpris/MediaPlayer2";
const NAMESPACE: &str = "org.mpris.MediaPlayer2";
const PLAYER: &str = "org.mpris.MediaPlayer2.Player";
const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
const BUS: &str = "org.freedesktop.DBus";
/// Repeats the last active player.
const PLAYERCTLD: &str = "org.mpris.MediaPlayer2.playerctld";

/// A frozen player can't hold back the others for longer.
const READ_TIMEOUT: Duration = Duration::from_millis(500);
const COMMAND_TIMEOUT: Duration = Duration::from_secs(5);
const MICROSECONDS: u64 = 1_000_000;

/// Gives the bus of the user's session, also after it restarted.
type Session = Box<dyn Fn() -> Builder<'static> + Send + Sync>;

/// The media players running on this PC.
pub struct Players {
  session: Session,
  bus: Mutex<Connection>,
}

/// A running player by its unique name, without its state when it didn't answer.
pub type Reading = (String, Option<Player>);

impl Players {
  /// `session` gives the bus the players are on.
  pub async fn connect(
    session: impl Fn() -> Builder<'static> + Send + Sync + 'static,
  ) -> zbus::Result<Self> {
    let bus = Mutex::new(connect(&session).await?);

    Ok(Self { session: Box::new(session), bus })
  }

  fn bus(&self) -> Connection {
    self.bus.lock().unwrap_or_else(PoisonError::into_inner).clone()
  }

  /// GNOME restarts the bus when its user logs out, which this service can outlive.
  pub async fn reconnect(&self) -> zbus::Result<()> {
    let bus = connect(&self.session).await?;
    *self.bus.lock().unwrap_or_else(PoisonError::into_inner) = bus;

    Ok(())
  }

  /// Tells that something about the players changed, not what. Ends with the bus.
  pub async fn changes(&self) -> zbus::Result<impl Stream<Item = ()> + Unpin + use<>> {
    let signal = || MatchRule::builder().msg_type(Type::Signal);
    let rules = [
      signal().interface(PROPERTIES).member("PropertiesChanged").path(PATH).build()?,
      signal().interface(PLAYER).member("Seeked").path(PATH).build()?,
      signal().sender(BUS).member("NameOwnerChanged").arg0ns(NAMESPACE).build()?,
    ];
    // Its own connection, because unread signals hold back everything after them
    let signals = (self.session)().build().await?;
    let mut streams = Vec::new();

    for rule in rules {
      streams.push(MessageStream::for_match_rule(rule, &signals, None).await?);
    }

    Ok(select_all(streams).map(drop))
  }

  pub async fn read_all(&self) -> Result<Vec<Reading>, Error> {
    let readings = self.names().await?.into_iter().map(|name| async {
      let player = timeout(READ_TIMEOUT, self.read(&name)).await;
      (name, player.ok().and_then(Result::ok))
    });

    Ok(join_all(readings).await)
  }

  async fn read(&self, name: &str) -> zbus::Result<Player> {
    let (app, player) =
      tokio::try_join!(self.properties(name, NAMESPACE), self.properties(name, PLAYER))?;

    Ok(describe(name, &app, &player))
  }

  /// The unique names of the running players. One player can have several other names.
  async fn names(&self) -> Result<Vec<String>, Error> {
    let reply = self.call(BUS, "/org/freedesktop/DBus", BUS, "ListNames", &()).await?;
    let mut names: Vec<String> = reply.body().deserialize()?;
    names.retain(|name| name.starts_with(NAMESPACE) && name != PLAYERCTLD);
    names.sort();

    let owners = join_all(names.iter().map(|name| self.owner(name))).await;
    let mut unique = Vec::new();

    // A player can close in between
    for owner in owners.into_iter().flatten() {
      if !unique.contains(&owner) {
        unique.push(owner);
      }
    }

    Ok(unique)
  }

  async fn owner(&self, name: &str) -> zbus::Result<String> {
    let reply = self.call(BUS, "/org/freedesktop/DBus", BUS, "GetNameOwner", &name).await?;
    let owner: OwnedUniqueName = reply.body().deserialize()?;

    Ok(owner.to_string())
  }

  /// Keeps a device from reaching programs that aren't players.
  async fn check(&self, name: &str) -> Result<(), Error> {
    if self.names().await?.iter().any(|player| player == name) {
      Ok(())
    } else {
      Err(Error::NotFound("Player not found".into()))
    }
  }

  /// The state of a player right now.
  pub async fn read_one(&self, name: &str) -> Result<Player, Error> {
    self.check(name).await?;

    timeout(READ_TIMEOUT, self.read(name))
      .await
      .map_err(|_| Error::Internal("The player didn't answer".into()))?
      .map_err(Error::from)
  }

  pub async fn run(&self, name: &str, command: PlayerCommand) -> Result<(), Error> {
    self.check(name).await?;
    let properties = self.properties(name, PLAYER).await?;
    let allows = |property| properties.flag(property);

    match command {
      PlayerCommand::Play if allows("CanPlay") => self.ask(name, PLAYER, "Play").await,
      PlayerCommand::Pause if allows("CanPause") => self.ask(name, PLAYER, "Pause").await,
      PlayerCommand::Next if allows("CanGoNext") => self.ask(name, PLAYER, "Next").await,
      PlayerCommand::Previous if allows("CanGoPrevious") => {
        self.ask(name, PLAYER, "Previous").await
      }
      PlayerCommand::Volume(volume) if properties.has("Volume") => {
        self.set(name, PLAYER, "Volume", f64::from(volume) / 100.0).await
      }
      PlayerCommand::Rate(rate) if can_set_rate(&properties) => {
        self.set(name, PLAYER, "Rate", rate).await
      }
      PlayerCommand::Position(position) => self.seek(name, &properties, position).await,
      PlayerCommand::Quit | PlayerCommand::Raise | PlayerCommand::Fullscreen => {
        self.control_app(name, command).await
      }
      _ => Err(unsupported()),
    }
  }

  async fn control_app(&self, name: &str, command: PlayerCommand) -> Result<(), Error> {
    let properties = self.properties(name, NAMESPACE).await?;
    let allows = |property| properties.flag(property);

    match command {
      PlayerCommand::Quit if allows("CanQuit") => self.ask(name, NAMESPACE, "Quit").await,
      PlayerCommand::Raise if allows("CanRaise") => self.ask(name, NAMESPACE, "Raise").await,
      PlayerCommand::Fullscreen if allows("CanSetFullscreen") => {
        self.set(name, NAMESPACE, "Fullscreen", !allows("Fullscreen")).await
      }
      _ => Err(unsupported()),
    }
  }

  async fn seek(&self, name: &str, properties: &Properties, position: u64) -> Result<(), Error> {
    let metadata = properties.group("Metadata");
    let (Some(length), Some(track)) = (length(&metadata), track(&metadata)) else {
      return Err(Error::BadRequest("The current track can't be seeked".into()));
    };

    if position > length {
      return Err(Error::BadRequest("Position out of bounds".into()));
    }

    let track = ObjectPath::try_from(track).map_err(Error::internal)?;
    let position = i64::try_from(position * MICROSECONDS).map_err(Error::internal)?;
    self.call(name, PATH, PLAYER, "SetPosition", &(track, position)).await?;

    Ok(())
  }

  /// Only the player says which file to read, never the device.
  pub async fn cover_art(&self, name: &str) -> Result<Image, Error> {
    self.check(name).await?;
    let metadata = self.properties(name, PLAYER).await?.group("Metadata");
    let url: String =
      metadata.get("mpris:artUrl").ok_or_else(|| Error::NotFound("No cover art".into()))?;
    let loading = tokio::task::spawn_blocking(move || cover_art::load(&url));

    loading
      .await
      .map_err(Error::internal)?
      .map_err(|err| Error::NotFound(format!("No cover art: {err}")))
  }

  async fn properties(&self, name: &str, interface: &str) -> zbus::Result<Properties> {
    let reply = self.call(name, PATH, PROPERTIES, "GetAll", &interface).await?;

    Ok(Properties::new(reply.body().deserialize()?))
  }

  async fn ask(&self, name: &str, interface: &str, method: &str) -> Result<(), Error> {
    self.call(name, PATH, interface, method, &()).await?;
    Ok(())
  }

  async fn set(
    &self,
    name: &str,
    interface: &str,
    property: &str,
    value: impl Into<Variant<'static>>,
  ) -> Result<(), Error> {
    self.call(name, PATH, PROPERTIES, "Set", &(interface, property, value.into())).await?;
    Ok(())
  }

  async fn call(
    &self,
    name: &str,
    path: &str,
    interface: &str,
    method: &str,
    body: &(impl serde::Serialize + DynamicType),
  ) -> zbus::Result<zbus::Message> {
    self.bus().call_method(Some(name), path, Some(interface), method, body).await
  }
}

async fn connect(session: impl Fn() -> Builder<'static>) -> zbus::Result<Connection> {
  session().method_timeout(COMMAND_TIMEOUT).build().await
}

fn unsupported() -> Error {
  Error::BadRequest("The player doesn't support this".into())
}

impl From<zbus::Error> for Error {
  fn from(error: zbus::Error) -> Self {
    match error {
      zbus::Error::InputOutput(err) if err.kind() == ErrorKind::TimedOut => {
        Self::Internal("It didn't answer in time".into())
      }
      err => Self::internal(err),
    }
  }
}

fn describe(name: &str, app: &Properties, player: &Properties) -> Player {
  let metadata = player.group("Metadata");
  let art: Option<String> = metadata.get("mpris:artUrl");
  let status = player.get::<String>("PlaybackStatus");
  let position = player.get::<i64>("Position").map(|position| seconds(position.max(0) as u64));

  Player {
    id: app.get("Identity").unwrap_or_default(),
    name: name.into(),
    title: metadata.get("xesam:title").unwrap_or_default(),
    url: metadata.get("xesam:url"),
    art_id: art.as_deref().and_then(cover_art::local_id),
    art_url: art.filter(|url| cover_art::is_web(url)),
    artists: metadata.get("xesam:artist"),
    length: length(&metadata),
    position,
    volume: player.get::<f64>("Volume").map(|volume| (volume * 100.0).round()),
    playback_rate: player.get("Rate"),
    status: status.as_deref().and_then(|status| match status {
      "Playing" => Some(PlayerStatus::Playing),
      "Paused" => Some(PlayerStatus::Paused),
      "Stopped" => Some(PlayerStatus::Stopped),
      _ => None,
    }),
    fullscreen: app.flag("Fullscreen"),
    can_play: player.flag("CanPlay"),
    can_pause: player.flag("CanPause"),
    can_go_next: player.flag("CanGoNext"),
    can_go_previous: player.flag("CanGoPrevious"),
    can_set_fullscreen: app.flag("CanSetFullscreen"),
    can_set_playback_rate: can_set_rate(player),
    can_raise: app.flag("CanRaise"),
    can_control: player.flag("CanControl"),
    can_quit: app.flag("CanQuit"),
    has_position: player.has("Position"),
    has_volume: player.has("Volume"),
  }
}

/// Players with a fixed rate report it as both limits.
fn can_set_rate(player: &Properties) -> bool {
  let limits = player.get::<f64>("MinimumRate").zip(player.get::<f64>("MaximumRate"));

  limits.is_some_and(|(min, max)| min < 1.0 || max > 1.0)
}

fn seconds(microseconds: u64) -> u64 {
  microseconds / MICROSECONDS
}

fn length(metadata: &Properties) -> Option<u64> {
  let signed = || u64::try_from(metadata.get::<i64>("mpris:length")?).ok();

  metadata.get("mpris:length").or_else(signed).map(seconds)
}

fn track(metadata: &Properties) -> Option<String> {
  let path = metadata.get::<OwnedObjectPath>("mpris:trackid").map(|path| path.to_string());

  path.or_else(|| metadata.get("mpris:trackid"))
}
