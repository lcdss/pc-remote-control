use std::{
  io,
  net::{SocketAddr, UdpSocket},
  path::Path,
  sync::Arc,
  thread,
  time::{Duration, Instant},
};

use axum::{
  Json, Router,
  extract::{Path as Param, State as Extension},
  http::{HeaderMap, StatusCode, header},
  response::{IntoResponse, Response},
  routing::{get, post},
  serve::ListenerExt,
};
use link::discovery;
use serde::{Deserialize, Serialize};
use socket2::SockRef;
use tokio::{
  net::{TcpListener, TcpStream},
  sync::{broadcast, watch},
};

use crate::{
  auth::Auth,
  devices::{Devices, clean_name},
  error::Error,
  lanes::Lanes,
  network::{Wake, WakeTarget, pc_name, wake},
  pc::Pc,
  requests::Lane,
  settings::{Preset, PresetContent, Settings},
  socket::{self, Ending},
  state::{Monitor, State},
};

/// How long a device that lost its network still counts as connected.
const UNACKNOWLEDGED_TIMEOUT: Duration = Duration::from_secs(20);

/// Everything the connected devices share.
pub struct Server {
  pub(crate) auth: Auth,
  pub(crate) settings: Settings,
  pub(crate) state: Arc<State>,
  pub(crate) presets: watch::Sender<Vec<Preset>>,
  pub(crate) devices: Devices,
  pub(crate) pc: Arc<dyn Pc>,
  pub(crate) lanes: Lanes<Lane>,
  /// Ends every connection.
  pub(crate) endings: broadcast::Sender<Ending>,
}

impl Server {
  /// Reads the key and the settings from the folder, and creates what is missing.
  pub fn new(config_dir: &Path, state: Arc<State>, pc: Arc<dyn Pc>) -> io::Result<Arc<Self>> {
    let settings = Settings::load(config_dir.join("settings.json"))?;

    Ok(Arc::new(Self {
      auth: Auth::load(config_dir.join("key"))?,
      presets: watch::Sender::new(settings.presets()),
      settings,
      state,
      devices: Devices::default(),
      pc,
      lanes: Lanes::default(),
      endings: broadcast::Sender::new(1),
    }))
  }

  /// Serves until the program ends. `on_ready` runs once devices can connect.
  pub async fn run(
    self: Arc<Self>,
    address: SocketAddr,
    on_ready: impl FnOnce(),
  ) -> io::Result<()> {
    let listener = TcpListener::bind(address).await?;
    let address = listener.local_addr()?;
    let discovery = UdpSocket::bind(address)?;
    let server = self.clone();
    thread::spawn(move || {
      let name = || pc_name().unwrap_or_else(|_| "PC".into());
      discovery::answer_devices(&discovery, || server.auth.key(), name);
    });

    on_ready();

    let routes = self.routes().into_make_service_with_connect_info::<SocketAddr>();

    axum::serve(listener.tap_io(|stream| drop_when_unreachable(stream)), routes).await
  }

  pub fn has_window(&self) -> bool {
    self.devices.has_window()
  }

  /// Tells every device that the service was closed on purpose.
  pub fn say_goodbye(&self) {
    // Fails when nobody is connected
    let _ = self.endings.send(Ending::Quitting);
  }

  fn routes(self: Arc<Self>) -> Router {
    Router::new()
      .route("/pair", post(pair))
      .route("/pair/code", post(request_code))
      .route("/art/{player}", get(cover_art))
      .route("/socket", get(socket::connect))
      .with_state(self)
  }

  pub(crate) fn check_key(&self, headers: &HeaderMap) -> Result<(), Error> {
    let value = headers.get(header::AUTHORIZATION).and_then(|value| value.to_str().ok());
    let key = value.and_then(|value| value.strip_prefix("Bearer "));

    if key.is_some_and(|key| self.auth.accepts(key)) { Ok(()) } else { Err(Error::Unauthorized) }
  }

  pub(crate) fn create_preset(&self, content: PresetContent) -> Result<(), Error> {
    self.settings.create_preset(content)?;
    self.publish_presets();

    Ok(())
  }

  pub(crate) fn replace_preset(&self, id: &str, content: PresetContent) -> Result<(), Error> {
    self.settings.replace_preset(id, content)?;
    self.publish_presets();

    Ok(())
  }

  pub(crate) fn remove_preset(&self, id: &str) -> Result<(), Error> {
    self.settings.remove_preset(id)?;
    self.publish_presets();

    Ok(())
  }

  fn publish_presets(&self) {
    self.presets.send_replace(self.settings.presets());
  }

  /// The names given here replace the monitors' own, and an empty one brings its own back.
  pub(crate) fn rename_input(&self, monitor: &str, code: u8, name: &str) -> Result<(), Error> {
    let is_known = self
      .state
      .monitors
      .borrow()
      .iter()
      .any(|shown| shown.id == monitor && shown.inputs.iter().any(|input| input.code == code));

    if !is_known {
      return Err(Error::NotFound("Input not found".into()));
    }

    self.settings.rename_input(monitor, code, name)?;
    // The names are only added on the way to a device
    self.state.monitors.send_modify(|_| {});

    Ok(())
  }

  pub(crate) fn named_monitors(&self, monitors: &[Monitor]) -> Vec<Monitor> {
    let mut monitors = monitors.to_vec();

    for monitor in &mut monitors {
      for input in &mut monitor.inputs {
        let given = self.settings.input_name(&monitor.id, input.code);
        input.name = given.unwrap_or_else(|| input.name.clone());
      }
    }

    monitors
  }
}

fn drop_when_unreachable(stream: &TcpStream) {
  if let Err(err) = SockRef::from(stream).set_tcp_user_timeout(Some(UNACKNOWLEDGED_TIMEOUT)) {
    eprintln!("A device that loses its network will stay listed for longer: {err}");
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CodePayload {
  /// How the device calls itself.
  name: String,
  /// Whether to replace a code that is already waiting.
  wants_new: bool,
}

/// Shows a code on the PC, for a device that isn't paired yet.
async fn request_code(
  Extension(server): Extension<Arc<Server>>,
  Json(payload): Json<CodePayload>,
) -> Result<StatusCode, Error> {
  let name =
    clean_name(&payload.name).ok_or_else(|| Error::BadRequest("The device has no name".into()))?;
  server.auth.request_code(name, payload.wants_new, Instant::now())?;

  Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct PairPayload {
  code: String,
}

#[derive(Serialize)]
struct PairResponse {
  key: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  wake: Option<WakeTarget>,
}

async fn pair(
  Extension(server): Extension<Arc<Server>>,
  Json(payload): Json<PairPayload>,
) -> Result<Json<PairResponse>, Error> {
  let key = server
    .auth
    .redeem(&payload.code, Instant::now())
    .ok_or_else(|| Error::BadRequest("Wrong or expired code".into()))?;

  let wake = match wake().await {
    Ok(Wake::By(target)) => Some(target),
    Ok(Wake::Off(_)) => None,
    Err(err) => {
      eprintln!("This device won't be able to turn the PC on: {err}");
      None
    }
  };

  Ok(Json(PairResponse { key, wake }))
}

/// Only the player says which file to read, never the request.
async fn cover_art(
  Extension(server): Extension<Arc<Server>>,
  Param(player): Param<String>,
  headers: HeaderMap,
) -> Result<Response, Error> {
  server.check_key(&headers)?;
  let image = server.pc.cover_art(player).await?;
  let headers = [(header::CONTENT_TYPE, image.mime), (header::CACHE_CONTROL, "no-store")];

  Ok((StatusCode::OK, headers, image.bytes).into_response())
}
