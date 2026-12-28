use std::{
  fs::{self, OpenOptions},
  io::{self, ErrorKind, Write},
  os::unix::fs::OpenOptionsExt,
  path::{Path, PathBuf},
  time::{Duration, Instant},
};

use serde::Serialize;
use tokio::sync::watch;

use crate::error::Error;

const CODE_LIFETIME: Duration = Duration::from_secs(120);
const MAX_ATTEMPTS: u8 = 5;
/// Any device can ask for new codes, so asking for one doesn't give more attempts before this.
const ATTEMPTS_RENEW_AFTER: Duration = Duration::from_secs(30);

pub struct Pairing {
  code: String,
  /// The device that asked. Missing when the PC itself did.
  from: Option<String>,
  expires_at: Instant,
  attempts_left: u8,
  attempts_since: Instant,
}

/// A code as the PC shows it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShownCode {
  pub code: String,
  pub from: Option<String>,
  /// In milliseconds. Zero once the code doesn't work anymore.
  pub expires_in: u64,
}

impl Pairing {
  fn new(code: String, from: Option<String>, now: Instant) -> Self {
    Self {
      code,
      from,
      expires_at: now + CODE_LIFETIME,
      attempts_left: MAX_ATTEMPTS,
      attempts_since: now,
    }
  }

  fn is_waiting(&self, now: Instant) -> bool {
    now < self.expires_at
  }

  pub fn shown(&self, now: Instant) -> ShownCode {
    let expires_in = self.expires_at.saturating_duration_since(now).as_millis();

    ShownCode {
      code: self.code.clone(),
      from: self.from.clone(),
      expires_in: u64::try_from(expires_in).unwrap_or_default(),
    }
  }
}

/// Holds the key shared by every paired device and the code that hands it out.
pub struct Auth {
  path: PathBuf,
  key: watch::Sender<String>,
  /// Empty again once a device pairs. A code that stopped working stays, so the PC can say so.
  pairing: watch::Sender<Option<Pairing>>,
}

impl Auth {
  pub fn load(path: PathBuf) -> io::Result<Self> {
    let key = match fs::read_to_string(&path) {
      Ok(key) if !key.is_empty() => key,
      Ok(_) => create_key(&path)?,
      Err(err) if err.kind() == ErrorKind::NotFound => create_key(&path)?,
      Err(err) => return Err(err),
    };

    Ok(Self { path, key: watch::Sender::new(key), pairing: watch::Sender::new(None) })
  }

  pub fn key(&self) -> String {
    self.key.borrow().clone()
  }

  /// Notifies when the key is replaced.
  pub fn subscribe(&self) -> watch::Receiver<String> {
    self.key.subscribe()
  }

  /// Replaces the key, so every paired device has to pair again.
  pub fn reset(&self) -> io::Result<()> {
    let key = create_key(&self.path)?;

    self.pairing.send_modify(|pairing| {
      if let Some(pairing) = pairing {
        pairing.expires_at = Instant::now();
      }
    });
    self.key.send_replace(key);

    Ok(())
  }

  /// Notifies when a device asks for a code, even one that was already waiting, and when the code
  /// stops working before its time.
  pub fn subscribe_pairing(&self) -> watch::Receiver<Option<Pairing>> {
    self.pairing.subscribe()
  }

  #[cfg(any(test, feature = "pretend"))]
  pub fn shown_code(&self) -> Option<ShownCode> {
    self.pairing.borrow().as_ref().map(|pairing| pairing.shown(Instant::now()))
  }

  #[cfg(any(test, feature = "pretend"))]
  pub fn forget_code(&self) {
    self.pairing.send_replace(None);
  }

  /// Replaces the code with one asked for on the PC itself.
  pub fn start_pairing(&self, now: Instant) -> io::Result<()> {
    self.pairing.send_replace(Some(Pairing::new(create_code()?, None, now)));

    Ok(())
  }

  /// Makes the PC show a code for a device. One that is waiting stays, unless it asks for a new one.
  pub fn request_code(&self, from: String, wants_new: bool, now: Instant) -> Result<(), Error> {
    let mut next = Pairing::new(create_code()?, Some(from), now);
    let mut result = Ok(());

    self.pairing.send_if_modified(|pairing| {
      if let Some(current) = pairing {
        if current.is_waiting(now) && !wants_new {
          current.from = next.from.take();
          return true;
        }

        if now < current.attempts_since + ATTEMPTS_RENEW_AFTER {
          next.attempts_left = current.attempts_left;
          next.attempts_since = current.attempts_since;
        }
      }

      if next.attempts_left == 0 {
        result = Err(Error::TooManyAttempts);
        return false;
      }

      *pairing = Some(next);
      true
    });

    result
  }

  /// Exchanges a pairing code for the key. A code works once.
  pub fn redeem(&self, code: &str, now: Instant) -> Option<String> {
    let mut key = None;

    self.pairing.send_if_modified(|pairing| {
      let Some(waiting) = pairing.as_mut().filter(|pairing| pairing.is_waiting(now)) else {
        return false;
      };

      if waiting.code == code {
        *pairing = None;
        key = Some(self.key());
        return true;
      }

      waiting.attempts_left -= 1;

      if waiting.attempts_left == 0 {
        waiting.expires_at = now;
      }

      waiting.attempts_left == 0
    });

    key
  }

  pub fn accepts(&self, key: &str) -> bool {
    key == *self.key.borrow()
  }
}

fn create_code() -> io::Result<String> {
  Ok(format!("{:06}", getrandom::u32()? % 1_000_000))
}

fn create_key(path: &Path) -> io::Result<String> {
  let mut bytes = [0; 32];
  getrandom::fill(&mut bytes)?;
  let key: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();

  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir)?;
  }

  // The window reads this file at any moment, so it's never there half written
  let temporary = path.with_extension("tmp");
  let mut file =
    OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&temporary)?;
  file.write_all(key.as_bytes())?;
  fs::rename(&temporary, path)?;

  Ok(key)
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub fn test_auth(name: &str) -> Auth {
    let dir = std::env::temp_dir().join(format!("pc-remote-control-{}", std::process::id()));

    Auth::load(dir.join(name)).unwrap()
  }

  fn code(auth: &Auth) -> String {
    auth.pairing.borrow().as_ref().unwrap().code.clone()
  }

  fn wrong(code: &str) -> &'static str {
    if code == "000000" { "000001" } else { "000000" }
  }

  fn try_wrong_codes(auth: &Auth, times: u8, now: Instant) {
    for _ in 0..times {
      assert_eq!(auth.redeem(wrong(&code(auth)), now), None);
    }
  }

  #[test]
  fn code_works_once() {
    let auth = test_auth("once");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let code = code(&auth);

    assert_eq!(auth.redeem(&code, now), Some(auth.key()));
    assert_eq!(auth.redeem(&code, now), None);
  }

  #[test]
  fn code_expires() {
    let auth = test_auth("expires");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();

    assert_eq!(auth.redeem(&code(&auth), now + CODE_LIFETIME), None);
  }

  #[test]
  fn code_stops_working_after_a_reset() {
    let auth = test_auth("reset");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    auth.reset().unwrap();

    assert_eq!(auth.redeem(&code(&auth), Instant::now()), None);
  }

  #[test]
  fn only_a_device_that_wants_a_new_code_replaces_the_waiting_one() {
    let auth = test_auth("waiting");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let first = code(&auth);

    auth.request_code("Phone".into(), false, now).unwrap();
    assert_eq!(code(&auth), first);
    assert_eq!(auth.pairing.borrow().as_ref().unwrap().from.as_deref(), Some("Phone"));

    auth.request_code("Phone".into(), true, now).unwrap();
    assert_eq!(auth.redeem(&first, now), None);
  }

  #[test]
  fn a_new_code_gives_no_more_attempts_until_some_time_passes() {
    let auth = test_auth("attempts");
    let now = Instant::now();
    auth.request_code("Phone".into(), false, now).unwrap();
    try_wrong_codes(&auth, MAX_ATTEMPTS - 1, now);

    auth.request_code("Phone".into(), true, now).unwrap();
    try_wrong_codes(&auth, 1, now);

    assert_eq!(auth.redeem(&code(&auth), now), None);
    assert!(auth.request_code("Phone".into(), false, now).is_err());

    let later = now + ATTEMPTS_RENEW_AFTER;
    auth.request_code("Phone".into(), false, later).unwrap();
    assert_eq!(auth.redeem(&code(&auth), later), Some(auth.key()));
  }

  #[test]
  fn key_survives_a_restart() {
    let auth = test_auth("restart");

    assert_eq!(Auth::load(auth.path.clone()).unwrap().key(), auth.key());
  }
}
