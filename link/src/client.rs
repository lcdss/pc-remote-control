//! The devices' side of the connection. Everything goes encrypted, to the one PC that has the
//! certificate the device paired with.

use std::{fs, io, net::Ipv4Addr, path::Path, sync::Arc, time::Duration};

use http_body_util::{BodyExt, Full, Limited};
use hyper::{
  Method, Request, StatusCode,
  body::Bytes,
  client::conn::http1::{self, SendRequest},
  header,
};
use hyper_util::rt::TokioIo;
use rustls::{
  CertificateError, ClientConfig, DigitallySignedStruct, SignatureScheme,
  client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
  crypto::{CryptoProvider, ring, verify_tls13_signature},
  pki_types::{CertificateDer, ServerName, UnixTime, pem::PemObject},
};
use serde::{Serialize, de::DeserializeOwned};
use tokio::{
  io::{AsyncRead, AsyncWrite, AsyncWriteExt, copy},
  net::{TcpListener, TcpStream},
  time::timeout,
};
use tokio_rustls::{TlsConnector, client::TlsStream};

use crate::{
  Fingerprint, hex,
  pairing::{
    self, CodeRequest, FinishAnswer, FinishRequest, Side, StartAnswer, StartRequest, WakeTarget,
  },
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// How long the app takes to use a tunnel it asked for, at most.
const TUNNEL_TIMEOUT: Duration = Duration::from_secs(10);
/// How long one direction can go on once the other ended.
const LAST_WORDS: Duration = Duration::from_secs(5);
/// Anyone can pretend to be the PC until it proves itself, and fill the device's memory.
const LONGEST_ANSWER: usize = 64 * 1024;
/// Above the largest cover that the service sends.
const LONGEST_COVER: usize = 11 * 1024 * 1024;

/// Accepts the certificate the device knows, or any when it knows none yet. The names and dates of
/// a certificate don't matter.
#[derive(Debug)]
struct Pin {
  expected: Option<Fingerprint>,
  provider: Arc<CryptoProvider>,
}

impl ServerCertVerifier for Pin {
  fn verify_server_cert(
    &self,
    certificate: &CertificateDer<'_>,
    _: &[CertificateDer<'_>],
    _: &ServerName<'_>,
    _: &[u8],
    _: UnixTime,
  ) -> Result<ServerCertVerified, rustls::Error> {
    if self.expected.is_some_and(|expected| expected != Fingerprint::of(certificate)) {
      return Err(CertificateError::ApplicationVerificationFailure.into());
    }

    Ok(ServerCertVerified::assertion())
  }

  fn verify_tls12_signature(
    &self,
    _: &[u8],
    _: &CertificateDer<'_>,
    _: &DigitallySignedStruct,
  ) -> Result<HandshakeSignatureValid, rustls::Error> {
    Err(rustls::Error::General("Only TLS 1.3 is used".into()))
  }

  // Certificates are public, so this is what proves that the PC owns the one it shows
  fn verify_tls13_signature(
    &self,
    message: &[u8],
    certificate: &CertificateDer<'_>,
    signature: &DigitallySignedStruct,
  ) -> Result<HandshakeSignatureValid, rustls::Error> {
    let algorithms = &self.provider.signature_verification_algorithms;

    verify_tls13_signature(message, certificate, signature, algorithms)
  }

  fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
    self.provider.signature_verification_algorithms.supported_schemes()
  }
}

/// Whether the attempt failed because another PC, or someone pretending to be this one, answered.
pub fn is_other_pc(error: &io::Error) -> bool {
  let cause = error.get_ref().and_then(|cause| cause.downcast_ref::<rustls::Error>());

  matches!(cause, Some(rustls::Error::InvalidCertificate(_)))
}

/// Reads which certificate the service on this PC has.
pub fn read_fingerprint(path: &Path) -> io::Result<Fingerprint> {
  let certificate = CertificateDer::from_pem_slice(&fs::read(path)?).map_err(io::Error::other)?;

  Ok(Fingerprint::of(&certificate))
}

async fn connect(
  address: &str,
  expected: Option<Fingerprint>,
) -> io::Result<(TlsStream<TcpStream>, Fingerprint)> {
  // Deprecated for having no post-quantum algorithms. nsh uses it too, and two of them clash
  #[allow(deprecated)]
  let provider = Arc::new(ring::default_provider());
  let pin = Arc::new(Pin { expected, provider: provider.clone() });
  let config = ClientConfig::builder_with_provider(provider)
    .with_protocol_versions(&[&rustls::version::TLS13])
    .map_err(io::Error::other)?
    .dangerous()
    .with_custom_certificate_verifier(pin)
    .with_no_client_auth();
  let name = ServerName::try_from("pc-remote-control").map_err(io::Error::other)?;

  let connecting = async {
    let stream = TcpStream::connect(address).await?;
    stream.set_nodelay(true)?;
    TlsConnector::from(Arc::new(config)).connect(name, stream).await
  };
  let stream = timeout(CONNECT_TIMEOUT, connecting).await??;
  let shown = stream.get_ref().1.peer_certificates().and_then(|shown| shown.first());
  let shown = shown.ok_or_else(|| io::Error::other("The PC showed no certificate"))?;
  let fingerprint = Fingerprint::of(shown);

  Ok((stream, fingerprint))
}

struct Http(SendRequest<Full<Bytes>>);

struct Response {
  status: StatusCode,
  mime: String,
  body: Bytes,
}

impl Http {
  async fn open(stream: TlsStream<TcpStream>) -> io::Result<Self> {
    let (sender, connection) =
      http1::handshake(TokioIo::new(stream)).await.map_err(io::Error::other)?;
    tokio::spawn(async {
      // Whoever waits for an answer learns it
      let _ = connection.await;
    });

    Ok(Self(sender))
  }

  async fn send(&mut self, request: Request<Full<Bytes>>, longest: usize) -> io::Result<Response> {
    self.0.ready().await.map_err(io::Error::other)?;
    let response = self.0.send_request(request).await.map_err(io::Error::other)?;
    let status = response.status();
    let mime = response.headers().get(header::CONTENT_TYPE).and_then(|value| value.to_str().ok());
    let mime = mime.unwrap_or_default().into();
    let body = Limited::new(response.into_body(), longest).collect().await;
    let body = body.map_err(io::Error::other)?.to_bytes();

    Ok(Response { status, mime, body })
  }

  async fn post(&mut self, path: &str, body: &impl Serialize) -> io::Result<Response> {
    let request = Request::builder()
      .method(Method::POST)
      .uri(path)
      .header(header::HOST, "pc-remote-control")
      .header(header::CONTENT_TYPE, "application/json")
      .body(Full::new(serde_json::to_vec(body)?.into()))
      .map_err(io::Error::other)?;

    self.send(request, LONGEST_ANSWER).await
  }
}

impl Response {
  /// Nothing when the PC refused.
  fn accepted<T: DeserializeOwned>(&self) -> io::Result<Option<T>> {
    if !self.status.is_success() {
      return Ok(None);
    }

    Ok(Some(serde_json::from_slice(&self.body)?))
  }
}

/// Makes the PC show a code for this device, and gives the status of its answer.
pub async fn request_code(address: &str, request: &CodeRequest) -> io::Result<u16> {
  let (stream, _) = connect(address, None).await?;
  let asking = async { Http::open(stream).await?.post("/pair/code", request).await };

  Ok(timeout(REQUEST_TIMEOUT, asking).await??.status.as_u16())
}

/// What a paired device keeps.
#[derive(Debug)]
pub struct Paired {
  pub key: String,
  pub certificate: Fingerprint,
  pub wake: Option<WakeTarget>,
}

/// Nothing when either side finds out that the other used another code.
pub async fn pair(address: &str, code: &str) -> io::Result<Option<Paired>> {
  let (stream, certificate) = connect(address, None).await?;

  timeout(REQUEST_TIMEOUT, exchange(stream, certificate, code)).await?
}

async fn exchange(
  stream: TlsStream<TcpStream>,
  certificate: Fingerprint,
  code: &str,
) -> io::Result<Option<Paired>> {
  let mut http = Http::open(stream).await?;
  let (started, message) = pairing::start(code, &certificate);
  let request = StartRequest { message: hex::encode(&message) };

  let Some(answer) = http.post("/pair/start", &request).await?.accepted::<StartAnswer>()? else {
    return Ok(None);
  };
  let Some(secret) = hex::decode(&answer.message).and_then(|message| started.finish(&message))
  else {
    return Ok(None);
  };

  let proof = hex::encode(&secret.proof(Side::Device));
  let request = FinishRequest { exchange: answer.exchange, proof };

  let Some(answer) = http.post("/pair/finish", &request).await?.accepted::<FinishAnswer>()? else {
    return Ok(None);
  };
  let is_pc = hex::decode(&answer.proof).is_some_and(|proof| secret.accepts(Side::Pc, &proof));

  Ok(is_pc.then_some(Paired { key: answer.key, certificate, wake: answer.wake }))
}

pub struct Cover {
  pub mime: String,
  pub bytes: Vec<u8>,
}

/// `player` goes in a web address as it is.
pub async fn cover_art(
  address: &str,
  certificate: Fingerprint,
  key: &str,
  player: &str,
) -> io::Result<Cover> {
  let (stream, _) = connect(address, Some(certificate)).await?;
  let request = Request::builder()
    .uri(format!("/art/{player}"))
    .header(header::HOST, "pc-remote-control")
    .header(header::AUTHORIZATION, format!("Bearer {key}"))
    .body(Full::default())
    .map_err(io::Error::other)?;
  let asking = async { Http::open(stream).await?.send(request, LONGEST_COVER).await };
  let response = timeout(REQUEST_TIMEOUT, asking).await??;

  if !response.status.is_success() {
    return Err(io::Error::other(format!("No cover art: {}", response.status)));
  }

  Ok(Cover { mime: response.mime, bytes: response.body.into() })
}

/// Connects to the PC and gives a port on this device that leads there, for a single connection.
/// The port stays taken until that one ends, or another program could get the key sent to it.
pub async fn open_tunnel(address: &str, certificate: Fingerprint) -> io::Result<u16> {
  let (pc, _) = connect(address, Some(certificate)).await?;
  let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
  let port = listener.local_addr()?.port();

  tokio::spawn(async move {
    if let Ok(Ok((app, _))) = timeout(TUNNEL_TIMEOUT, listener.accept()).await {
      let _ = app.set_nodelay(true);
      carry(app, pc).await;
    }

    drop(listener);
  });

  Ok(port)
}

async fn carry(
  app: impl AsyncRead + AsyncWrite + Send + 'static,
  pc: impl AsyncRead + AsyncWrite + Send + 'static,
) {
  let (mut from_app, mut to_app) = tokio::io::split(app);
  let (mut from_pc, mut to_pc) = tokio::io::split(pc);
  // Either end can already be gone
  let up = async {
    let _ = copy(&mut from_app, &mut to_pc).await;
    let _ = to_pc.shutdown().await;
  };
  let down = async {
    let _ = copy(&mut from_pc, &mut to_app).await;
    let _ = to_app.shutdown().await;
  };
  let (mut up, mut down) = (Box::pin(up), Box::pin(down));

  // A lost network never ends the other direction
  let _ = tokio::select! {
    () = &mut up => timeout(LAST_WORDS, down).await,
    () = &mut down => timeout(LAST_WORDS, up).await,
  };
}
