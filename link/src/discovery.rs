use std::{
  io,
  net::{Ipv4Addr, SocketAddr, UdpSocket},
  time::{Duration, Instant},
};

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

const QUESTION: &[u8] = b"pc-remote-control?";
/// From a device without the key.
const PAIRING_QUESTION: &[u8] = b"pc-remote-control-pairing?";
const NONCE_LENGTH: usize = 16;
const SIGNATURE_LENGTH: usize = 32;
const TIMEOUT: Duration = Duration::from_secs(2);

/// Looks on the local network for the PC this device is paired with, and gives its address.
/// Blocks until the PC answers or the time is up.
pub fn find_pc(key: &str, port: u16) -> io::Result<Option<String>> {
  ask(key, (Ipv4Addr::BROADCAST, port).into(), TIMEOUT)
}

/// A PC that can be paired with.
#[derive(Debug, PartialEq)]
pub struct FoundPc {
  pub name: String,
  pub address: String,
}

/// Looks on the local network for a PC to pair with, other than the known addresses. Nothing proves
/// who answers: the code does that. Blocks until a PC answers or the time is up.
pub fn find_pairable(port: u16, known: &[String]) -> io::Result<Option<FoundPc>> {
  ask_pairable((Ipv4Addr::BROADCAST, port).into(), known, TIMEOUT)
}

fn ask_pairable(
  target: SocketAddr,
  known: &[String],
  timeout: Duration,
) -> io::Result<Option<FoundPc>> {
  question(PAIRING_QUESTION, target, timeout, |nonce, answer, pc| {
    let name = String::from_utf8(answer.strip_prefix(nonce)?.into()).ok()?;
    // The PC answers from the port it serves
    let address = pc.to_string();

    (!known.contains(&address)).then_some(FoundPc { name, address })
  })
}

/// The key never leaves this device. Whoever answers has to prove it knows the key too.
fn ask(key: &str, target: SocketAddr, timeout: Duration) -> io::Result<Option<String>> {
  question(QUESTION, target, timeout, |nonce, answer, _| verify(key, nonce, answer))
}

/// Takes answers until one settles the question or the time is up.
fn question<T>(
  text: &[u8],
  target: SocketAddr,
  timeout: Duration,
  mut take: impl FnMut(&[u8], &[u8], SocketAddr) -> Option<T>,
) -> io::Result<Option<T>> {
  let mut nonce = [0; NONCE_LENGTH];
  getrandom::fill(&mut nonce)?;

  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
  socket.set_broadcast(true)?;
  socket.send_to(&[text, &nonce].concat(), target)?;

  let deadline = Instant::now() + timeout;
  let mut buffer = [0; 128];

  loop {
    let remaining = deadline.saturating_duration_since(Instant::now());

    if remaining.is_zero() {
      return Ok(None);
    }

    socket.set_read_timeout(Some(remaining))?;

    let Ok((length, pc)) = socket.recv_from(&mut buffer) else {
      continue;
    };

    if let Some(settled) = take(&nonce, &buffer[..length], pc) {
      return Ok(Some(settled));
    }
  }
}

fn verify(key: &str, nonce: &[u8], answer: &[u8]) -> Option<String> {
  let (signature, address) = answer.split_at_checked(SIGNATURE_LENGTH)?;

  signer(key, nonce, address).verify_slice(signature).ok()?;
  String::from_utf8(address.into()).ok()
}

/// Signs the address too, so an answer can't be reused to send the device elsewhere.
fn signer(key: &str, nonce: &[u8], address: &[u8]) -> Hmac<Sha256> {
  let mut signer =
    Hmac::<Sha256>::new_from_slice(key.as_bytes()).expect("HMAC takes keys of any length");
  signer.update(nonce);
  signer.update(address);
  signer
}

/// Answers the devices looking for this PC, for as long as the program runs. The socket's port is
/// the one the answers give.
pub fn answer_devices(socket: &UdpSocket, key: impl Fn() -> String, name: impl Fn() -> String) {
  loop {
    if let Err(err) = answer_next(socket, &key, &name) {
      eprintln!("Failed to answer a device looking for this PC: {err}");
      std::thread::sleep(Duration::from_secs(1));
    }
  }
}

fn answer_next(
  socket: &UdpSocket,
  key: impl Fn() -> String,
  name: impl Fn() -> String,
) -> io::Result<()> {
  let mut buffer = [0; 64];
  let (length, device) = socket.recv_from(&mut buffer)?;
  let nonce_of =
    |question| buffer[..length].strip_prefix(question).filter(|nonce| nonce.len() == NONCE_LENGTH);

  if let Some(nonce) = nonce_of(PAIRING_QUESTION) {
    socket.send_to(&[nonce, name().as_bytes()].concat(), device)?;

    return Ok(());
  }

  let Some(nonce) = nonce_of(QUESTION) else {
    return Ok(());
  };

  let port = socket.local_addr()?.port();
  let address = format!("{}:{port}", address_facing(device)?);
  let signature = signer(&key(), nonce, address.as_bytes()).finalize().into_bytes();
  socket.send_to(&[&signature, address.as_bytes()].concat(), device)?;

  Ok(())
}

/// This PC's address on the network it shares with the device.
fn address_facing(device: SocketAddr) -> io::Result<std::net::IpAddr> {
  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
  // Sends nothing, only picks the route
  socket.connect(device)?;

  Ok(socket.local_addr()?.ip())
}

#[cfg(test)]
mod tests {
  use super::*;

  /// The port the PC listens on, and the address the device found.
  fn ask_a_pc_with_key(pc_key: &'static str) -> (u16, Option<String>) {
    let pc = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let target = pc.local_addr().unwrap();
    std::thread::spawn(move || answer_next(&pc, || pc_key.into(), || "pc".into()));

    (target.port(), ask("key", target, Duration::from_millis(300)).unwrap())
  }

  #[test]
  fn finds_only_the_paired_pc() {
    let (port, found) = ask_a_pc_with_key("key");

    assert_eq!(found, Some(format!("127.0.0.1:{port}")));
    assert_eq!(ask_a_pc_with_key("another key").1, None);
  }

  #[test]
  fn a_new_device_finds_each_pc_once() {
    let pc = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let target = pc.local_addr().unwrap();
    std::thread::spawn(move || answer_devices(&pc, || "key".into(), || "my-desktop".into()));
    let look = |known: &[String]| ask_pairable(target, known, Duration::from_millis(300)).unwrap();

    let found = look(&[]).unwrap();

    assert_eq!(found, FoundPc { name: "my-desktop".into(), address: target.to_string() });
    assert_eq!(look(&[found.address]), None);
  }
}
