use std::{
  collections::HashMap,
  fs::{self, OpenOptions},
  io::{self, ErrorKind, Write},
  net::{IpAddr, SocketAddr},
  os::unix::fs::OpenOptionsExt,
  path::Path,
  sync::{Arc, Mutex, MutexGuard, PoisonError},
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
  sync::mpsc,
  time::{sleep, timeout},
};
use tokio_rustls::{TlsAcceptor, server::TlsStream};

/// How long a device that lost its network still counts as connected.
const UNACKNOWLEDGED_TIMEOUT: Duration = Duration::from_secs(20);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
/// Connections that say nothing can't keep the others out.
const MAX_HANDSHAKES: usize = 64;
const MAX_HANDSHAKES_PER_DEVICE: usize = 8;
const RETRY_DELAY: Duration = Duration::from_secs(1);

/// What proves to a paired device that this is its PC.
pub struct Certificate {
  pub(crate) certificate: CertificateDer<'static>,
  config: Arc<ServerConfig>,
}

impl Certificate {
  /// Creates one when there is none that works. Devices then have to pair again.
  pub fn load(config_dir: &Path) -> io::Result<Self> {
    let path = config_dir.join(CERTIFICATE_FILE);

    match fs::read(&path) {
      Ok(pem) => match Self::parse(&pem) {
        Ok(certificate) => return Ok(certificate),
        Err(err) => eprintln!("Devices have to pair again, the certificate doesn't work: {err}"),
      },
      Err(err) if err.kind() == ErrorKind::NotFound => {}
      // It can still be good
      Err(err) => return Err(err),
    }

    let pem = create().map_err(io::Error::other)?;
    write_secret(&path, &pem)?;

    Self::parse(pem.as_bytes())
  }

  fn parse(pem: &[u8]) -> io::Result<Self> {
    let certificate = CertificateDer::from_pem_slice(pem).map_err(io::Error::other)?;
    let private_key = PrivateKeyDer::from_pem_slice(pem).map_err(io::Error::other)?;
    let config = configure(certificate.clone(), private_key).map_err(io::Error::other)?;

    Ok(Self { certificate, config: Arc::new(config) })
  }

  pub fn fingerprint(&self) -> Fingerprint {
    Fingerprint::of(&self.certificate)
  }
}

fn configure(
  certificate: CertificateDer<'static>,
  private_key: PrivateKeyDer<'static>,
) -> Result<ServerConfig, rustls::Error> {
  // Deprecated for having no post-quantum algorithms, which the app's side can't use either
  #[allow(deprecated)]
  let provider = ring::default_provider();

  ServerConfig::builder_with_provider(Arc::new(provider))
    .with_protocol_versions(&[&rustls::version::TLS13])?
    .with_no_client_auth()
    .with_single_cert(vec![certificate], private_key)
}

fn create() -> Result<String, rcgen::Error> {
  let key = KeyPair::generate()?;
  let certificate = CertificateParams::new(["pc-remote-control".into()])?.self_signed(&key)?;

  Ok(certificate.pem() + &key.serialize_pem())
}

/// Only for the user to read, and never there half written.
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
    let acceptor = TlsAcceptor::from(certificate.config.clone());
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

/// Counts the connections that aren't encrypted yet, by device.
#[derive(Default)]
struct Handshakes(Mutex<HashMap<IpAddr, usize>>);

/// Counts until dropped.
struct Handshake {
  all: Arc<Handshakes>,
  device: IpAddr,
}

impl Handshakes {
  /// Nothing when there are too many. The window is on this PC, so it's never kept out.
  fn start(self: &Arc<Self>, device: IpAddr) -> Option<Handshake> {
    let mut counts = self.counts();
    let total: usize = counts.values().sum();
    let own = counts.get(&device).copied().unwrap_or_default();
    let has_room = total < MAX_HANDSHAKES && own < MAX_HANDSHAKES_PER_DEVICE;

    if !has_room && !device.is_loopback() {
      return None;
    }

    counts.insert(device, own + 1);

    Some(Handshake { all: self.clone(), device })
  }

  fn counts(&self) -> MutexGuard<'_, HashMap<IpAddr, usize>> {
    self.0.lock().unwrap_or_else(PoisonError::into_inner)
  }
}

impl Drop for Handshake {
  fn drop(&mut self) {
    let mut counts = self.all.counts();

    if let Some(count) = counts.get_mut(&self.device) {
      *count -= 1;
    }

    counts.retain(|_, count| *count > 0);
  }
}

async fn accept_all(
  listener: TcpListener,
  acceptor: TlsAcceptor,
  sender: mpsc::Sender<(TlsStream<TcpStream>, SocketAddr)>,
) {
  let handshakes = Arc::new(Handshakes::default());

  loop {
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
    let Some(handshake) = handshakes.start(peer.ip()) else {
      continue;
    };
    let (acceptor, sender) = (acceptor.clone(), sender.clone());

    tokio::spawn(async move {
      drop_when_unreachable(&stream);

      // Whatever isn't a device fails here
      if let Ok(Ok(stream)) = timeout(HANDSHAKE_TIMEOUT, acceptor.accept(stream)).await {
        // Fails when the service is ending
        let _ = sender.send((stream, peer)).await;
      }

      drop(handshake);
    });
  }
}

fn drop_when_unreachable(stream: &TcpStream) {
  if let Err(err) = SockRef::from(stream).set_tcp_user_timeout(Some(UNACKNOWLEDGED_TIMEOUT)) {
    eprintln!("A device that loses its network will stay listed for longer: {err}");
  }
}

#[cfg(test)]
mod tests {
  use std::{os::unix::fs::PermissionsExt, path::PathBuf};

  use super::*;

  fn test_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pc-remote-tls-{}", std::process::id())).join(name);
    fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn a_certificate_lasts_and_only_its_user_reads_it() {
    let dir = test_dir("lasts");
    let first = Certificate::load(&dir).unwrap().fingerprint();
    let mode = fs::metadata(dir.join(CERTIFICATE_FILE)).unwrap().permissions().mode();

    assert_eq!(Certificate::load(&dir).unwrap().fingerprint(), first);
    assert_eq!(mode & 0o777, 0o600);
  }

  #[test]
  fn a_certificate_that_does_not_work_is_replaced() {
    let dir = test_dir("broken");
    let block = |kind: &str| format!("-----BEGIN {kind}-----\nAAAA\n-----END {kind}-----\n");
    let broken = block("CERTIFICATE") + &block("PRIVATE KEY");
    fs::write(dir.join(CERTIFICATE_FILE), &broken).unwrap();

    Certificate::load(&dir).unwrap();

    assert_ne!(fs::read_to_string(dir.join(CERTIFICATE_FILE)).unwrap(), broken);
  }

  #[test]
  fn a_certificate_that_cannot_be_read_stays() {
    let path = test_dir("unreadable").join(CERTIFICATE_FILE);
    // Reading a folder fails for any user
    fs::create_dir_all(&path).unwrap();
    let error = Certificate::load(path.parent().unwrap()).err().unwrap();

    assert_eq!(error.kind(), ErrorKind::IsADirectory);
    assert!(!path.with_extension("tmp").exists());
  }

  #[test]
  fn silent_devices_keep_out_neither_the_others_nor_the_window() {
    let handshakes = Arc::new(Handshakes::default());
    let device = |number: u8| IpAddr::from([192, 168, 1, number]);
    let window = IpAddr::from([127, 0, 0, 1]);
    let mut silent: Vec<_> =
      (0..MAX_HANDSHAKES_PER_DEVICE).map(|_| handshakes.start(device(1)).unwrap()).collect();

    assert!(handshakes.start(device(1)).is_none());
    assert!(handshakes.start(device(2)).is_some());

    silent.pop();
    assert!(handshakes.start(device(1)).is_some());

    silent.extend((2..=u8::MAX).map_while(|number| handshakes.start(device(number))));
    assert_eq!(silent.len(), MAX_HANDSHAKES);
    assert!(handshakes.start(window).is_some());
  }
}
