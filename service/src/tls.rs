use std::{
  fs::{self, OpenOptions},
  io::{self, Write},
  net::SocketAddr,
  os::unix::fs::OpenOptionsExt,
  path::Path,
  sync::Arc,
  time::Duration,
};

use axum::{
  extract::connect_info::Connected,
  serve::{IncomingStream, Listener},
};
use link::{CERTIFICATE_FILE, Fingerprint};
use rcgen::{CertificateParams, KeyPair};
use rustls::{
  ServerConfig,
  crypto::ring,
  pki_types::{CertificateDer, PrivateKeyDer, pem::PemObject},
};
use socket2::SockRef;
use tokio::{
  net::{TcpListener, TcpStream},
  sync::{Semaphore, mpsc},
  time::{sleep, timeout},
};
use tokio_rustls::{TlsAcceptor, server::TlsStream};

/// How long a device that lost its network still counts as connected.
const UNACKNOWLEDGED_TIMEOUT: Duration = Duration::from_secs(20);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_HANDSHAKES: usize = 64;
const RETRY_DELAY: Duration = Duration::from_secs(1);

/// What proves to a paired device that this is its PC.
pub struct Certificate {
  pub(crate) certificate: CertificateDer<'static>,
  private_key: PrivateKeyDer<'static>,
}

impl Certificate {
  /// Creates one when there is none that works. Devices then have to pair again.
  pub fn load(config_dir: &Path) -> io::Result<Self> {
    let path = config_dir.join(CERTIFICATE_FILE);

    if let Some(certificate) = Self::read(&path) {
      return Ok(certificate);
    }

    write_secret(&path, &create().map_err(io::Error::other)?)?;

    Self::read(&path).ok_or_else(|| io::Error::other("The new certificate doesn't work"))
  }

  fn read(path: &Path) -> Option<Self> {
    let pem = fs::read(path).ok()?;

    Some(Self {
      certificate: CertificateDer::from_pem_slice(&pem).ok()?,
      private_key: PrivateKeyDer::from_pem_slice(&pem).ok()?,
    })
  }

  pub fn fingerprint(&self) -> Fingerprint {
    Fingerprint::of(&self.certificate)
  }

  fn config(&self) -> Result<ServerConfig, rustls::Error> {
    // Deprecated for having no post-quantum algorithms, which the app's side can't use either
    #[allow(deprecated)]
    let provider = ring::default_provider();

    ServerConfig::builder_with_provider(Arc::new(provider))
      .with_protocol_versions(&[&rustls::version::TLS13])?
      .with_no_client_auth()
      .with_single_cert(vec![self.certificate.clone()], self.private_key.clone_key())
  }
}

fn create() -> Result<String, rcgen::Error> {
  let key = KeyPair::generate()?;
  let certificate = CertificateParams::new(["pc-remote-control".into()])?.self_signed(&key)?;

  Ok(certificate.pem() + &key.serialize_pem())
}

/// Only for the user to read. The window reads these files at any moment, so they are never there
/// half written.
pub fn write_secret(path: &Path, content: &str) -> io::Result<()> {
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir)?;
  }

  let temporary = path.with_extension("tmp");
  let mut file =
    OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&temporary)?;
  file.write_all(content.as_bytes())?;

  fs::rename(&temporary, path)
}

/// The device on the other end.
#[derive(Clone, Copy)]
pub struct Peer(pub SocketAddr);

impl Connected<IncomingStream<'_, TlsListener>> for Peer {
  fn connect_info(stream: IncomingStream<'_, TlsListener>) -> Self {
    Self(*stream.remote_addr())
  }
}

/// Gives connections once they are encrypted, so a device that stalls only holds itself back.
pub struct TlsListener {
  address: SocketAddr,
  encrypted: mpsc::Receiver<(TlsStream<TcpStream>, SocketAddr)>,
}

impl TlsListener {
  pub fn start(listener: TcpListener, certificate: &Certificate) -> io::Result<Self> {
    let address = listener.local_addr()?;
    let acceptor = TlsAcceptor::from(Arc::new(certificate.config().map_err(io::Error::other)?));
    let (sender, encrypted) = mpsc::channel(1);
    tokio::spawn(accept_all(listener, acceptor, sender));

    Ok(Self { address, encrypted })
  }
}

impl Listener for TlsListener {
  type Io = TlsStream<TcpStream>;
  type Addr = SocketAddr;

  async fn accept(&mut self) -> (Self::Io, Self::Addr) {
    match self.encrypted.recv().await {
      Some(connection) => connection,
      // The sender lives as long as this
      None => std::future::pending().await,
    }
  }

  fn local_addr(&self) -> io::Result<SocketAddr> {
    Ok(self.address)
  }
}

async fn accept_all(
  listener: TcpListener,
  acceptor: TlsAcceptor,
  sender: mpsc::Sender<(TlsStream<TcpStream>, SocketAddr)>,
) {
  let slots = Arc::new(Semaphore::new(MAX_HANDSHAKES));

  loop {
    let slot = slots.clone().acquire_owned().await.expect("the slots are never closed");
    let accepted = tokio::select! {
      accepted = listener.accept() => accepted,
      () = sender.closed() => return,
    };
    let (stream, peer) = match accepted {
      Ok(accepted) => accepted,
      Err(err) => {
        eprintln!("Failed to accept a device: {err}");
        sleep(RETRY_DELAY).await;
        continue;
      }
    };
    let (acceptor, sender) = (acceptor.clone(), sender.clone());

    tokio::spawn(async move {
      drop_when_unreachable(&stream);

      // Whatever isn't a device fails here
      if let Ok(Ok(stream)) = timeout(HANDSHAKE_TIMEOUT, acceptor.accept(stream)).await {
        // Fails when the service is ending
        let _ = sender.send((stream, peer)).await;
      }

      drop(slot);
    });
  }
}

fn drop_when_unreachable(stream: &TcpStream) {
  if let Err(err) = SockRef::from(stream).set_tcp_user_timeout(Some(UNACKNOWLEDGED_TIMEOUT)) {
    eprintln!("A device that loses its network will stay listed for longer: {err}");
  }
}
