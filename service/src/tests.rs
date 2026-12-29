use std::{
  convert::Infallible,
  net::SocketAddr,
  path::PathBuf,
  sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
  },
  time::Duration,
};

use axum::{Json, Router, body::Body, routing::post};
use futures_util::{SinkExt, StreamExt, stream};
use link::{
  Fingerprint, client, hex,
  pairing::{self, CodeRequest, FinishAnswer, StartAnswer, StartRequest},
};
use rcgen::KeyPair;
use rustls::{
  ServerConfig,
  crypto::ring,
  sign::{CertifiedKey, SingleCertAndKey},
};
use serde_json::{Value, json};
use tokio::{
  net::{TcpListener, TcpStream},
  sync::oneshot,
  time::{Instant, sleep, timeout},
};
use tokio_rustls::TlsAcceptor;
use tokio_tungstenite::{
  MaybeTlsStream, WebSocketStream, connect_async,
  tungstenite::{self, Message, client::IntoClientRequest},
};

use crate::{
  Server,
  pc::Action,
  pretend::PretendPc,
  requests::{self, Sender},
  state::{PowerAction, State, publish},
  tls::{Certificate, TlsListener},
};

const PATIENCE: Duration = Duration::from_secs(5);

struct TestPc {
  server: Arc<Server>,
  pc: Arc<PretendPc>,
  address: SocketAddr,
}

fn code_request() -> CodeRequest {
  CodeRequest { name: "Phone".into(), wants_new: false }
}

struct Device(WebSocketStream<MaybeTlsStream<TcpStream>>);

async fn test_pc(name: &str) -> TestPc {
  let dir = test_dir(name);
  let state = Arc::new(State::default());
  let pc = PretendPc::new(state.clone());
  let server = Server::new(&dir, state, pc.clone()).unwrap();
  let (ready, is_ready) = oneshot::channel();
  let any_port = "127.0.0.1:0".parse().unwrap();
  let running = server.clone().run(any_port, move |address| ready.send(address).unwrap());
  tokio::spawn(async { running.await.unwrap() });
  let address = is_ready.await.unwrap();

  TestPc { server, pc, address }
}

fn test_dir(name: &str) -> PathBuf {
  std::env::temp_dir().join(format!("pc-remote-service-{}", std::process::id())).join(name)
}

impl TestPc {
  async fn try_connect(&self, app: &str, attempt: u64, key: &str) -> Result<Device, u16> {
    let certificate = self.server.certificate.fingerprint();
    let port = client::open_tunnel(&self.address.to_string(), certificate).await.unwrap();
    let url = format!("ws://127.0.0.1:{port}/socket?app={app}&attempt={attempt}&device=Phone");
    let mut request = url.into_client_request().unwrap();
    request.headers_mut().insert("Authorization", format!("Bearer {key}").parse().unwrap());

    match connect_async(request).await {
      Ok((socket, _)) => Ok(Device(socket)),
      Err(tungstenite::Error::Http(response)) => Err(response.status().as_u16()),
      Err(err) => panic!("{err}"),
    }
  }

  async fn connect(&self) -> Device {
    let mut device = self.try_connect("app", 1, &self.server.auth.key()).await.ok().unwrap();
    // The full state comes first
    device.until("pairing").await;
    device
  }
}

impl Device {
  /// Nothing once the connection ends, with its close code.
  async fn receive(&mut self) -> Result<Value, Option<u16>> {
    loop {
      match timeout(PATIENCE, self.0.next()).await.expect("nothing arrived") {
        Some(Ok(Message::Text(text))) => {
          let event: Value = serde_json::from_str(&text).unwrap();

          if event["type"] != "alive" {
            return Ok(event);
          }
        }
        Some(Ok(Message::Close(frame))) => return Err(frame.map(|frame| frame.code.into())),
        Some(Ok(_)) => {}
        Some(Err(_)) | None => return Err(None),
      }
    }
  }

  async fn until(&mut self, kind: &str) -> Value {
    loop {
      let event = self.receive().await.unwrap();

      if event["type"] == kind {
        return event["data"].clone();
      }
    }
  }

  async fn close_code(&mut self) -> Option<u16> {
    loop {
      if let Err(code) = self.receive().await {
        return code;
      }
    }
  }

  async fn send(&mut self, id: u64, kind: &str, data: Value) {
    let request = json!({ "id": id, "type": kind, "data": data });
    self.0.send(Message::text(request.to_string())).await.unwrap();
  }

  async fn ask(&mut self, kind: &str, data: Value) -> Value {
    self.send(1, kind, data).await;
    self.until("answer").await
  }
}

#[tokio::test]
async fn only_the_current_key_connects() {
  let pc = test_pc("key").await;
  let key = pc.server.auth.key();

  assert_eq!(pc.try_connect("app", 1, "wrong").await.err(), Some(401));
  assert!(pc.try_connect("app", 1, &key).await.is_ok());

  pc.server.auth.reset().unwrap();

  assert_eq!(pc.try_connect("app", 2, &key).await.err(), Some(401));
}

#[tokio::test]
async fn a_device_pairs_with_the_code_the_pc_shows() {
  let pc = test_pc("pair").await;
  let address = pc.address.to_string();

  assert_eq!(client::request_code(&address, &code_request()).await.unwrap(), 204);
  let code = pc.server.auth.shown_code().unwrap().code;
  let wrong = if code == "000000" { "000001" } else { "000000" };

  assert!(client::pair(&address, wrong).await.unwrap().is_none());
  let paired = client::pair(&address, &code).await.unwrap().unwrap();

  assert_eq!(paired.key, pc.server.auth.key());
  assert_eq!(paired.certificate, pc.server.certificate.fingerprint());
}

#[tokio::test]
async fn a_device_refuses_a_pc_with_another_certificate() {
  let pc = test_pc("other").await;
  let other = Fingerprint::of(b"other");

  let address = pc.address.to_string();
  let tunnel = client::open_tunnel(&address, other).await.unwrap_err();
  let key = pc.server.auth.key();
  let cover = client::cover_art(&address, other, &key, "vlc").await.err().unwrap();

  assert!(client::is_other_pc(&tunnel));
  assert!(client::is_other_pc(&cover));
}

/// Answers devices without being their PC.
async fn fake_pc(name: &str, routes: impl FnOnce(Fingerprint) -> Router) -> String {
  let certificate = Certificate::load(&test_dir(name)).unwrap();
  let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
  let address = listener.local_addr().unwrap().to_string();
  let listener = TlsListener::start(listener, &certificate).unwrap();
  let routes = routes(certificate.fingerprint());
  tokio::spawn(async { axum::serve(listener, routes).await });

  address
}

#[tokio::test]
async fn a_device_takes_no_key_from_a_pc_that_does_not_know_the_code() {
  let address = fake_pc("guess", |certificate| {
    let start = async move |Json(request): Json<StartRequest>| {
      let message = hex::decode(&request.message).unwrap();
      let (_, answer) = pairing::answer("111111", &certificate, &message).unwrap();
      Json(StartAnswer { exchange: 1, message: hex::encode(&answer) })
    };
    let finish =
      async || Json(FinishAnswer { proof: "00".repeat(32), key: "fake".into(), wake: None });

    Router::new().route("/pair/start", post(start)).route("/pair/finish", post(finish))
  })
  .await;

  assert!(client::pair(&address, "222222").await.unwrap().is_none());
}

#[tokio::test]
async fn a_device_stops_reading_an_endless_answer() {
  let sent = Arc::new(AtomicUsize::new(0));
  let counted = sent.clone();
  let address = fake_pc("endless", |_| {
    let endless = async move || {
      Body::from_stream(stream::repeat_with(move || {
        counted.fetch_add(1, Ordering::Relaxed);
        Ok::<_, Infallible>(vec![0; 1024 * 1024])
      }))
    };

    Router::new().route("/pair/code", post(endless))
  })
  .await;

  assert!(client::request_code(&address, &code_request()).await.is_err());
  assert!(sent.load(Ordering::Relaxed) < 50);
}

#[tokio::test]
async fn a_tunnel_keeps_its_port_while_in_use() {
  let pc = test_pc("tunnel").await;
  let certificate = pc.server.certificate.fingerprint();
  let port = client::open_tunnel(&pc.address.to_string(), certificate).await.unwrap();
  let _app = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
  sleep(Duration::from_millis(50)).await;

  assert!(TcpListener::bind(("127.0.0.1", port)).await.is_err());
}

#[tokio::test]
#[allow(deprecated)]
async fn a_device_refuses_a_pc_that_only_copied_the_certificate() {
  let real = Certificate::load(&test_dir("real")).unwrap();
  let own_key = KeyPair::generate().unwrap().serialize_der().try_into().unwrap();
  let signer = ring::sign::any_supported_type(&own_key).unwrap();
  let copied = CertifiedKey::new(vec![real.certificate.clone()], signer);
  let config = ServerConfig::builder_with_provider(Arc::new(ring::default_provider()))
    .with_protocol_versions(&[&rustls::version::TLS13])
    .unwrap()
    .with_no_client_auth()
    .with_cert_resolver(Arc::new(SingleCertAndKey::from(copied)));
  let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
  let address = listener.local_addr().unwrap().to_string();
  tokio::spawn(async move {
    let (stream, _) = listener.accept().await.unwrap();
    TlsAcceptor::from(Arc::new(config)).accept(stream).await
  });

  let error = client::open_tunnel(&address, real.fingerprint()).await.unwrap_err();

  assert!(client::is_other_pc(&error));
}

#[tokio::test]
async fn nothing_is_said_without_encryption() {
  let pc = test_pc("plain").await;

  let error = connect_async(format!("ws://{}/socket", pc.address)).await.unwrap_err();

  // That one would be an answer
  assert!(!matches!(error, tungstenite::Error::Http(_)));
}

#[tokio::test]
async fn a_device_that_stalls_holds_back_nobody() {
  let pc = test_pc("stall").await;
  let _stalled = TcpStream::connect(pc.address).await.unwrap();
  let start = Instant::now();

  pc.connect().await;

  assert!(start.elapsed() < Duration::from_secs(2));
}

#[tokio::test]
async fn an_answer_comes_after_the_state_it_changed() {
  let pc = test_pc("order").await;
  let mut device = pc.connect().await;

  device.send(7, "volume", json!(65)).await;

  let state = device.receive().await.unwrap();
  let answer = device.receive().await.unwrap();

  assert_eq!((&state["type"], &state["data"]["volume"]), (&json!("sound"), &json!(65)));
  assert_eq!(answer, json!({ "type": "answer", "data": { "id": 7 } }));
}

#[tokio::test]
async fn a_request_that_changes_nothing_is_still_answered() {
  let pc = test_pc("same").await;
  let mut device = pc.connect().await;

  assert_eq!(device.ask("volume", json!(40)).await, json!({ "id": 1 }));
}

#[tokio::test]
async fn a_refusal_tells_why() {
  let pc = test_pc("refusal").await;
  let mut device = pc.connect().await;
  pc.pc.refuse(true);

  assert_eq!(device.ask("mute", json!(true)).await["error"], "The PC said no");
  assert_eq!(device.ask("volume", json!(101)).await["error"], "Volume out of bounds");
}

#[tokio::test]
async fn a_slow_monitor_holds_back_only_monitors() {
  let pc = test_pc("lanes").await;
  let mut device = pc.connect().await;
  let monitor = |brightness: u8| json!({ "id": "m1", "change": { "brightness": brightness } });
  pc.pc.delay(Duration::from_millis(300));
  let start = Instant::now();

  device.send(1, "monitor", monitor(10)).await;
  device.send(2, "monitor", monitor(20)).await;
  device.send(3, "player", json!({ "name": "vlc", "command": "pause" })).await;

  let mut answers = Vec::new();
  while answers.len() < 3 {
    answers.push(device.until("answer").await["id"].as_u64().unwrap());
  }

  assert_eq!(answers.last(), Some(&2));
  assert!(start.elapsed() >= Duration::from_millis(600));
  assert_eq!(pc.server.state.monitors.borrow()[0].brightness, 20);
}

#[tokio::test]
async fn an_accepted_request_finishes_without_its_device() {
  let pc = test_pc("gone").await;
  let mut device = pc.connect().await;
  pc.pc.delay(Duration::from_millis(100));
  let mut sound = pc.server.state.sound.subscribe();

  device.send(1, "volume", json!(12)).await;
  while pc.pc.log().is_empty() {
    tokio::task::yield_now().await;
  }
  drop(device);

  timeout(PATIENCE, sound.changed()).await.unwrap().unwrap();
  assert_eq!(sound.borrow().as_ref().unwrap().volume, 12);
}

#[tokio::test]
async fn a_newer_connection_replaces_the_older_one() {
  let pc = test_pc("replace").await;
  let key = pc.server.auth.key();
  let mut older = pc.connect().await;
  let mut newer = pc.try_connect("app", 3, &key).await.ok().unwrap();

  assert_eq!(older.close_code().await, Some(4002));
  assert_eq!(newer.until("devices").await.as_array().unwrap().len(), 1);
  // Gave up on it before the third one, but it only arrives now
  assert_eq!(pc.try_connect("app", 2, &key).await.err(), Some(409));
  assert!(newer.ask("mute", json!(true)).await["error"].is_null());
}

#[tokio::test]
async fn resetting_gives_the_window_the_new_key_before_the_end() {
  let pc = test_pc("reset").await;
  let mut window = pc.connect().await;

  let key = window.ask("resetAccess", Value::Null).await["value"].clone();

  assert_eq!(key, pc.server.auth.key());
  assert_eq!(window.close_code().await, Some(4001));
}

#[tokio::test]
async fn only_the_pc_itself_can_pair_devices() {
  let pc = test_pc("window").await;
  let request = r#"{"id":1,"type":"startPairing"}"#;

  let ask = |is_window| requests::start(&pc.server, request, Sender { id: 0, is_window }).unwrap();

  assert!(ask(false).await.error.is_some());
  assert!(pc.server.auth.shown_code().is_none());
  assert!(ask(true).await.error.is_none());
  assert!(pc.server.auth.shown_code().is_some());
}

#[tokio::test]
async fn a_renamed_device_shows_its_new_name() {
  let pc = test_pc("rename").await;
  let mut device = pc.connect().await;

  device.send(1, "rename", json!(" Kitchen tablet ")).await;

  assert_eq!(device.until("devices").await[0]["name"], "Kitchen tablet");
}

#[tokio::test]
async fn a_preset_applies_its_sound_and_the_monitors_that_are_there() {
  let pc = test_pc("preset").await;
  let mut device = pc.connect().await;
  let preset = json!({
    "name": "Movie",
    "monitors": { "m1": { "brightness": 5 }, "gone": { "power": false } },
    "sound": { "volume": 30 },
  });

  device.send(1, "createPreset", preset).await;
  let id = device.until("presets").await[0]["id"].clone();
  device.until("answer").await;

  assert_eq!(device.ask("applyPreset", id).await, json!({ "id": 1 }));
  assert_eq!(pc.server.state.monitors.borrow()[0].brightness, 5);
  assert_eq!(pc.server.state.sound.borrow().as_ref().unwrap().volume, 30);
  assert!(
    pc.pc.log().iter().any(|action| matches!(action, Action::Monitor { id, .. } if id == "gone"))
  );
}

#[tokio::test]
async fn a_renamed_input_shows_until_its_name_is_cleared() {
  let pc = test_pc("inputs").await;
  let mut device = pc.connect().await;
  let rename = |name: &str| json!({ "monitor": "m1", "code": 17, "name": name });

  device.send(1, "renameInput", rename("Xbox")).await;
  assert_eq!(device.until("monitors").await[0]["inputs"][1]["name"], "Xbox");

  device.send(2, "renameInput", rename("")).await;
  assert_eq!(device.until("monitors").await[0]["inputs"][1]["name"], "HDMI-1");
}

#[tokio::test]
async fn a_device_learns_why_the_pc_goes_down() {
  let pc = test_pc("down").await;
  let mut device = pc.connect().await;

  publish(&pc.server.state.going_down, Some(PowerAction::Reboot));

  assert_eq!(device.receive().await.unwrap(), json!({ "type": "goingDown", "data": "reboot" }));
  assert_eq!(device.close_code().await, Some(4004));
}
