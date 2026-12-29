use std::{
  io,
  net::{SocketAddr, UdpSocket},
  path::Path,
  sync::Arc,
  thread,
  time::Instant,
};

use axum::{
  Json, Router,
  extract::{Path as Param, State as Extension},
  http::{HeaderMap, StatusCode, header},
  response::{IntoResponse, Response},
  routing::{get, post},
};
use link::{
  KEY_FILE, discovery, hex,
  pairing::{CodeRequest, FinishAnswer, FinishRequest, StartAnswer, StartRequest},
};
use tokio::{
  net::TcpListener,
  sync::{broadcast, watch},
};

use crate::{
  auth::Auth,
  devices::{Devices, clean_name},
  error::Error,
  lanes::Lanes,
  network::{Wake, pc_name, wake},
  pc::Pc,
  requests::Lane,
  settings::{Preset, PresetContent, Settings},
  socket::{self, Ending},
  state::{Monitor, State},
  tls::{Certificate, Peer, TlsListener},
};

/// Everything the connected devices share.
pub struct Server {
  pub(crate) certificate: Certificate,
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
    let certificate = Certificate::load(config_dir)?;
    let settings = Settings::load(config_dir.join("settings.json"))?;

    Ok(Arc::new(Self {
      auth: Auth::load(config_dir.join(KEY_FILE), certificate.fingerprint())?,
      certificate,
      presets: watch::Sender::new(settings.presets()),
      settings,
      state,
      devices: Devices::default(),
      pc,
      lanes: Lanes::default(),
      endings: broadcast::Sender::new(1),
    }))
  }

  /// Serves until the program ends. `on_ready` gets the address once devices can connect.
  pub async fn run(
    self: Arc<Self>,
    address: SocketAddr,
    on_ready: impl FnOnce(SocketAddr),
  ) -> io::Result<()> {
    let listener = TcpListener::bind(address).await?;
    let address = listener.local_addr()?;
    let listener = TlsListener::start(listener, &self.certificate)?;
    let discovery = UdpSocket::bind(address)?;
    let server = self.clone();
    thread::spawn(move || {
      let name = || pc_name().unwrap_or_else(|_| "PC".into());
      discovery::answer_devices(&discovery, || server.auth.key(), name);
    });

    on_ready(address);

    let routes = self.routes().into_make_service_with_connect_info::<Peer>();

    axum::serve(listener, routes).await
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
      .route("/pair/code", post(request_code))
      .route("/pair/start", post(start_pairing))
      .route("/pair/finish", post(finish_pairing))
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

/// Shows a code on the PC, for a device that isn't paired yet.
async fn request_code(
  Extension(server): Extension<Arc<Server>>,
  Json(request): Json<CodeRequest>,
) -> Result<StatusCode, Error> {
  let name =
    clean_name(&request.name).ok_or_else(|| Error::BadRequest("The device has no name".into()))?;
  server.auth.request_code(name, request.wants_new, Instant::now())?;

  Ok(StatusCode::NO_CONTENT)
}

fn wrong_code() -> Error {
  Error::BadRequest("Wrong or expired code".into())
}

/// A device's code is never sent. Both sides prove they know it.
async fn start_pairing(
  Extension(server): Extension<Arc<Server>>,
  Json(request): Json<StartRequest>,
) -> Result<Json<StartAnswer>, Error> {
  let message = hex::decode(&request.message).ok_or_else(wrong_code)?;
  let started = server.auth.start_exchange(&message, Instant::now())?;
  let (exchange, answer) = started.ok_or_else(wrong_code)?;

  Ok(Json(StartAnswer { exchange, message: hex::encode(&answer) }))
}

async fn finish_pairing(
  Extension(server): Extension<Arc<Server>>,
  Json(request): Json<FinishRequest>,
) -> Result<Json<FinishAnswer>, Error> {
  let proof = hex::decode(&request.proof).ok_or_else(wrong_code)?;
  let redeemed =
    server.auth.redeem(request.exchange, &proof, Instant::now()).ok_or_else(wrong_code)?;

  let wake = match wake().await {
    Ok(Wake::By(target)) => Some(target),
    Ok(Wake::Off(_)) => None,
    Err(err) => {
      eprintln!("This device won't be able to turn the PC on: {err}");
      None
    }
  };

  Ok(Json(FinishAnswer { proof: hex::encode(&redeemed.proof), key: redeemed.key, wake }))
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
