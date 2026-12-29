//! Pairs a device through a short code that is never sent. Each exchange tests a single code: the
//! PC counts the ones it takes part in, and a fake PC gets one each time the user types a code.

use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use spake2::{Ed25519Group, Identity, Password, Spake2};

use crate::Fingerprint;

/// Makes the PC show a code.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeRequest {
  /// How the device calls itself.
  pub name: String,
  /// Whether to replace a code that is already waiting.
  pub wants_new: bool,
}

/// The device's half of an exchange. Bytes go as hexadecimal text.
#[derive(Deserialize, Serialize)]
pub struct StartRequest {
  pub message: String,
}

#[derive(Deserialize, Serialize)]
pub struct StartAnswer {
  pub exchange: u64,
  pub message: String,
}

#[derive(Deserialize, Serialize)]
pub struct FinishRequest {
  pub exchange: u64,
  pub proof: String,
}

#[derive(Deserialize, Serialize)]
pub struct FinishAnswer {
  /// Without it, whoever answered didn't know the code.
  pub proof: String,
  pub key: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub wake: Option<WakeTarget>,
}

/// What a device needs to turn the PC on while it's off.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct WakeTarget {
  pub mac: String,
  pub broadcast: String,
}

/// Each side proves itself with its own, so a proof can't be sent back as an answer.
#[derive(Clone, Copy)]
pub enum Side {
  Device,
  Pc,
}

/// Equal on both sides only if they used the same code and see the same certificate.
pub struct Secret(Vec<u8>);

impl Secret {
  fn signer(&self, side: Side) -> Hmac<Sha256> {
    let label: &[u8] = match side {
      Side::Device => b"pc-remote-control device",
      Side::Pc => b"pc-remote-control pc",
    };
    let mut signer =
      Hmac::<Sha256>::new_from_slice(&self.0).expect("HMAC takes keys of any length");
    signer.update(label);
    signer
  }

  pub fn proof(&self, side: Side) -> Vec<u8> {
    self.signer(side).finalize().into_bytes().to_vec()
  }

  /// Takes the same time for any proof.
  pub fn accepts(&self, side: Side, proof: &[u8]) -> bool {
    self.signer(side).verify_slice(proof).is_ok()
  }
}

/// A device's exchange that waits for the PC's half.
pub struct Started(Spake2<Ed25519Group>);

/// Gives the half that goes to the PC.
pub fn start(code: &str, certificate: &Fingerprint) -> (Started, Vec<u8>) {
  let (state, message) =
    Spake2::start_a(&Password::new(code), &device(), &Identity::new(certificate.as_bytes()));

  (Started(state), message)
}

impl Started {
  /// Nothing when the answer makes no sense.
  pub fn finish(self, answer: &[u8]) -> Option<Secret> {
    self.0.finish(answer).ok().map(Secret)
  }
}

/// The PC's side. Gives the half that goes to the device, or nothing when its half makes no sense.
pub fn answer(code: &str, certificate: &Fingerprint, message: &[u8]) -> Option<(Secret, Vec<u8>)> {
  let (state, answer) = Spake2::<Ed25519Group>::start_b(
    &Password::new(code),
    &device(),
    &Identity::new(certificate.as_bytes()),
  );

  Some((Secret(state.finish(message).ok()?), answer))
}

fn device() -> Identity {
  Identity::new(b"pc-remote-control device")
}

#[cfg(test)]
mod tests {
  use super::*;

  fn exchange(device: (&str, &[u8]), pc: (&str, &[u8])) -> (Secret, Secret) {
    let (started, message) = start(device.0, &Fingerprint::of(device.1));
    let (secret, reply) = answer(pc.0, &Fingerprint::of(pc.1), &message).unwrap();

    (started.finish(&reply).unwrap(), secret)
  }

  fn agree((device, pc): &(Secret, Secret)) -> bool {
    pc.accepts(Side::Device, &device.proof(Side::Device))
      && device.accepts(Side::Pc, &pc.proof(Side::Pc))
  }

  #[test]
  fn agrees_only_with_the_same_code_and_certificate() {
    assert!(agree(&exchange(("123456", b"pc"), ("123456", b"pc"))));
    assert!(!agree(&exchange(("123456", b"pc"), ("123457", b"pc"))));
    assert!(!agree(&exchange(("123456", b"someone else"), ("123456", b"pc"))));
  }

  #[test]
  fn a_proof_sent_back_proves_nothing() {
    let (device, _) = exchange(("123456", b"pc"), ("123456", b"pc"));

    assert!(!device.accepts(Side::Pc, &device.proof(Side::Device)));
  }
}
