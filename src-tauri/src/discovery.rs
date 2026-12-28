use std::{
  io,
  net::{Ipv4Addr, SocketAddr, UdpSocket},
  time::{Duration, Instant},
};

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

pub const PORT: u16 = 1111;

const QUESTION: &[u8] = b"pc-remote-control?";
const NONCE_LENGTH: usize = 16;
const SIGNATURE_LENGTH: usize = 32;
const TIMEOUT: Duration = Duration::from_secs(2);

/// Looks on the local network for the PC this device is paired with, and gives its address.
#[tauri::command(async)]
pub fn find_pc(key: &str) -> Result<Option<String>, String> {
  let everyone = (Ipv4Addr::BROADCAST, PORT).into();

  ask(key, everyone, TIMEOUT).map_err(|err| err.to_string())
}

/// The key never leaves this device. Whoever answers has to prove it knows the key too.
fn ask(key: &str, target: SocketAddr, timeout: Duration) -> io::Result<Option<String>> {
  let mut nonce = [0; NONCE_LENGTH];
  getrandom::fill(&mut nonce)?;

  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
  socket.set_broadcast(true)?;
  socket.send_to(&[QUESTION, &nonce].concat(), target)?;

  let deadline = Instant::now() + timeout;
  let mut buffer = [0; 128];

  loop {
    let remaining = deadline.saturating_duration_since(Instant::now());

    if remaining.is_zero() {
      return Ok(None);
    }

    socket.set_read_timeout(Some(remaining))?;

    let Ok(length) = socket.recv(&mut buffer) else {
      continue;
    };

    if let Some(address) = verify(key, &nonce, &buffer[..length]) {
      return Ok(Some(address));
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

/// Answers the devices looking for this PC, for as long as the app runs.
#[cfg(target_os = "linux")]
pub fn answer_devices(key: impl Fn() -> String) -> io::Result<()> {
  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT))?;

  loop {
    if let Err(err) = answer_next(&socket, &key()) {
      eprintln!("Failed to answer a device looking for this PC: {err}");
      std::thread::sleep(Duration::from_secs(1));
    }
  }
}

#[cfg(target_os = "linux")]
fn answer_next(socket: &UdpSocket, key: &str) -> io::Result<()> {
  let mut buffer = [0; 64];
  let (length, device) = socket.recv_from(&mut buffer)?;
  let nonce = buffer[..length].strip_prefix(QUESTION);

  let Some(nonce) = nonce.filter(|nonce| nonce.len() == NONCE_LENGTH) else {
    return Ok(());
  };

  let address = format!("{}:{PORT}", address_facing(device)?);
  let signature = signer(key, nonce, address.as_bytes()).finalize().into_bytes();
  socket.send_to(&[&signature, address.as_bytes()].concat(), device)?;

  Ok(())
}

/// This PC's address on the network it shares with the device.
#[cfg(target_os = "linux")]
fn address_facing(device: SocketAddr) -> io::Result<std::net::IpAddr> {
  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
  // Sends nothing, only picks the route
  socket.connect(device)?;

  Ok(socket.local_addr()?.ip())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn ask_a_pc_with_key(pc_key: &'static str) -> Option<String> {
    let pc = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let target = pc.local_addr().unwrap();
    std::thread::spawn(move || answer_next(&pc, pc_key));

    ask("key", target, Duration::from_millis(300)).unwrap()
  }

  #[test]
  fn finds_only_the_paired_pc() {
    assert_eq!(ask_a_pc_with_key("key"), Some(format!("127.0.0.1:{PORT}")));
    assert_eq!(ask_a_pc_with_key("another key"), None);
  }
}
