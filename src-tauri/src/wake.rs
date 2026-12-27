use std::net::{Ipv4Addr, UdpSocket};

const DISCARD_PORT: u16 = 9;

/// Broadcasts the Wake-on-LAN packet that turns the PC on.
#[tauri::command]
pub fn wake(mac: &str, broadcast: Ipv4Addr) -> Result<(), String> {
  let packet = magic_packet(mac).ok_or("Invalid MAC address")?;

  send(&packet, broadcast).map_err(|err| err.to_string())
}

fn send(packet: &[u8], broadcast: Ipv4Addr) -> std::io::Result<()> {
  let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
  socket.set_broadcast(true)?;
  socket.send_to(packet, (broadcast, DISCARD_PORT))?;
  socket.send_to(packet, (Ipv4Addr::BROADCAST, DISCARD_PORT))?;

  Ok(())
}

/// Six 0xFF bytes followed by the MAC address 16 times.
fn magic_packet(mac: &str) -> Option<Vec<u8>> {
  let bytes: Vec<u8> =
    mac.split(':').map(|part| u8::from_str_radix(part, 16)).collect::<Result<_, _>>().ok()?;

  if bytes.len() != 6 {
    return None;
  }

  Some([vec![0xFF; 6], bytes.repeat(16)].concat())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn builds_the_magic_packet() {
    let packet = magic_packet("01:23:45:67:89:ab").unwrap();

    assert_eq!(packet.len(), 102);
    assert_eq!(packet[..6], [0xFF; 6]);
    assert_eq!(packet[6..12], [0x01, 0x23, 0x45, 0x67, 0x89, 0xAB]);
    assert_eq!(packet[96..], [0x01, 0x23, 0x45, 0x67, 0x89, 0xAB]);
  }

  #[test]
  fn rejects_a_short_mac() {
    assert_eq!(magic_packet("01:23"), None);
  }
}
