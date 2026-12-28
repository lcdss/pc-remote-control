use std::{
  fmt::{self, Display, Formatter},
  io,
  str::FromStr,
};

use sha2::{Digest, Sha256};

use crate::hex;

/// Tells one PC's certificate from any other.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fingerprint([u8; 32]);

impl Fingerprint {
  /// `certificate` in DER.
  pub fn of(certificate: &[u8]) -> Self {
    Self(Sha256::digest(certificate).into())
  }

  pub fn as_bytes(&self) -> &[u8] {
    &self.0
  }
}

impl Display for Fingerprint {
  fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
    f.write_str(&hex::encode(&self.0))
  }
}

impl FromStr for Fingerprint {
  type Err = io::Error;

  fn from_str(text: &str) -> io::Result<Self> {
    let bytes = hex::decode(text).and_then(|bytes| bytes.try_into().ok());

    bytes.map(Self).ok_or_else(|| io::Error::other("Not a certificate's fingerprint"))
  }
}
