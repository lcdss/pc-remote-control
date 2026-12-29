use std::{
  collections::VecDeque,
  fs, io,
  io::ErrorKind,
  path::{Path, PathBuf},
  time::{Duration, Instant},
};

use link::{
  Fingerprint,
  pairing::{self, Secret, Side},
};
use serde::Serialize;
use tokio::sync::watch;

use crate::{error::Error, tls::write_secret};

const CODE_LIFETIME: Duration = Duration::from_secs(120);
const MAX_ATTEMPTS: u8 = 5;
/// Before new attempts. Doubles after wrong codes, or trying nonstop would find one in weeks.
const FIRST_WAIT: Duration = Duration::from_secs(30);
const LONGEST_WAIT: Duration = Duration::from_secs(60 * 60);
/// Devices can start exchanges and leave them.
const MAX_EXCHANGES: usize = 8;

pub struct Pairing {
  code: String,
  /// The device that asked. Missing when the PC itself did.
  from: Option<String>,
  expires_at: Instant,
  attempts_left: u8,
  attempts_since: Instant,
  wait: Duration,
  /// With their numbers. They end with the code.
  exchanges: VecDeque<(u64, Secret)>,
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
      wait: FIRST_WAIT,
      exchanges: VecDeque::new(),
    }
  }

  fn is_waiting(&self, now: Instant) -> bool {
    now < self.expires_at
  }

  /// Counts the attempts and the wait on from the code before.
  fn follow(&mut self, before: &Self, now: Instant) {
    if now < before.attempts_since + before.wait {
      self.attempts_left = before.attempts_left;
      self.attempts_since = before.attempts_since;
      self.wait = before.wait;
    } else {
      self.wait = before.next_wait();
    }
  }

  fn next_wait(&self) -> Duration {
    if self.attempts_left < MAX_ATTEMPTS { LONGEST_WAIT.min(self.wait * 2) } else { self.wait }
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

/// What the PC sends to a device that knew the code.
#[derive(Debug, PartialEq)]
pub struct Redeemed {
  pub proof: Vec<u8>,
  pub key: String,
}

/// Holds the key shared by every paired device and the code that hands it out.
pub struct Auth {
  path: PathBuf,
  certificate: Fingerprint,
  key: watch::Sender<String>,
  /// Empty again once a device pairs. A code that stopped working stays, so the PC can say so.
  pairing: watch::Sender<Option<Pairing>>,
}

impl Auth {
  pub fn load(path: PathBuf, certificate: Fingerprint) -> io::Result<Self> {
    let key = match fs::read_to_string(&path) {
      Ok(key) if !key.is_empty() => key,
      Ok(_) => create_key(&path)?,
      Err(err) if err.kind() == ErrorKind::NotFound => create_key(&path)?,
      Err(err) => return Err(err),
    };

    Ok(Self { path, certificate, key: watch::Sender::new(key), pairing: watch::Sender::new(None) })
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

  /// Replaces the code with one asked for on the PC itself, which always gets all its attempts.
  pub fn start_pairing(&self, now: Instant) -> io::Result<()> {
    let mut next = Pairing::new(create_code()?, None, now);

    self.pairing.send_modify(|pairing| {
      if let Some(before) = pairing {
        next.wait = before.next_wait();
      }

      *pairing = Some(next);
    });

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

        next.follow(current, now);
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

  /// Gives the exchange's number and the PC's half, or nothing while no code is waiting.
  pub fn start_exchange(&self, message: &[u8], now: Instant) -> io::Result<Option<(u64, Vec<u8>)>> {
    let number = getrandom::u64()?;
    let mut started = None;

    self.pairing.send_if_modified(|pairing| {
      let Some(waiting) = pairing.as_mut().filter(|pairing| pairing.is_waiting(now)) else {
        return false;
      };

      if let Some((secret, answer)) = pairing::answer(&waiting.code, &self.certificate, message) {
        waiting.exchanges.truncate(MAX_EXCHANGES - 1);
        waiting.exchanges.push_front((number, secret));
        started = Some((number, answer));
      }

      false
    });

    Ok(started)
  }

  /// Gives the key to a device that proves it knows the code. A code works once.
  pub fn redeem(&self, exchange: u64, proof: &[u8], now: Instant) -> Option<Redeemed> {
    let mut redeemed = None;

    self.pairing.send_if_modified(|pairing| {
      let Some(waiting) = pairing.as_mut().filter(|pairing| pairing.is_waiting(now)) else {
        return false;
      };
      let at = waiting.exchanges.iter().position(|(number, _)| *number == exchange);
      let Some((_, secret)) = at.and_then(|at| waiting.exchanges.remove(at)) else {
        return false;
      };

      waiting.attempts_left -= 1;

      if secret.accepts(Side::Device, proof) {
        *pairing = None;
        redeemed = Some(Redeemed { proof: secret.proof(Side::Pc), key: self.key() });
        return true;
      }

      if waiting.attempts_left == 0 {
        waiting.expires_at = now;
      }

      waiting.attempts_left == 0
    });

    redeemed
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
  let key = link::hex::encode(&bytes);
  write_secret(path, &key)?;

  Ok(key)
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub fn test_auth(name: &str) -> Auth {
    let dir = std::env::temp_dir().join(format!("pc-remote-control-{}", std::process::id()));

    Auth::load(dir.join(name), certificate()).unwrap()
  }

  fn certificate() -> Fingerprint {
    Fingerprint::of(b"this PC")
  }

  fn code(auth: &Auth) -> String {
    auth.pairing.borrow().as_ref().unwrap().code.clone()
  }

  /// What a device does. Gives the key.
  pub fn redeem(auth: &Auth, code: &str, now: Instant) -> Option<String> {
    let (started, message) = pairing::start(code, &auth.certificate);
    let (exchange, answer) = auth.start_exchange(&message, now).unwrap()?;
    let secret = started.finish(&answer).unwrap();
    let redeemed = auth.redeem(exchange, &secret.proof(Side::Device), now)?;

    assert!(secret.accepts(Side::Pc, &redeemed.proof));
    Some(redeemed.key)
  }

  fn wrong(code: &str) -> &'static str {
    if code == "000000" { "000001" } else { "000000" }
  }

  fn try_wrong_codes(auth: &Auth, times: u8, now: Instant) {
    for _ in 0..times {
      assert_eq!(redeem(auth, wrong(&code(auth)), now), None);
    }
  }

  #[test]
  fn code_works_once() {
    let auth = test_auth("once");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let code = code(&auth);

    assert_eq!(redeem(&auth, &code, now), Some(auth.key()));
    assert_eq!(redeem(&auth, &code, now), None);
  }

  #[test]
  fn code_expires() {
    let auth = test_auth("expires");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();

    assert_eq!(redeem(&auth, &code(&auth), now + CODE_LIFETIME), None);
  }

  #[test]
  fn code_stops_working_after_a_reset() {
    let auth = test_auth("reset");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    auth.reset().unwrap();

    assert_eq!(redeem(&auth, &code(&auth), Instant::now()), None);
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
    assert_eq!(redeem(&auth, &first, now), None);
  }

  /// An exchange of a device that knows the code, with the proof it would send.
  fn open_exchange(auth: &Auth, now: Instant) -> (u64, Vec<u8>) {
    let (started, message) = pairing::start(&code(auth), &certificate());
    let (exchange, answer) = auth.start_exchange(&message, now).unwrap().unwrap();

    (exchange, started.finish(&answer).unwrap().proof(Side::Device))
  }

  #[test]
  fn an_exchange_ends_with_its_code_and_its_first_proof() {
    let auth = test_auth("exchange");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();

    let (tried, proof) = open_exchange(&auth, now);
    assert_eq!(auth.redeem(tried, b"wrong", now), None);
    assert_eq!(auth.redeem(tried, &proof, now), None);

    let (late, proof) = open_exchange(&auth, now);
    assert_eq!(auth.redeem(late, &proof, now + CODE_LIFETIME), None);

    let (replaced, proof) = open_exchange(&auth, now);
    auth.request_code("Phone".into(), true, now).unwrap();
    assert_eq!(auth.redeem(replaced, &proof, now), None);
  }

  #[test]
  fn an_open_exchange_gives_no_attempt_beyond_the_last() {
    let auth = test_auth("used-up");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let (exchange, proof) = open_exchange(&auth, now);

    try_wrong_codes(&auth, MAX_ATTEMPTS, now);

    assert_eq!(auth.redeem(exchange, &proof, now), None);
  }

  #[test]
  fn only_the_latest_exchanges_stay_open() {
    let auth = test_auth("latest");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let (oldest, oldest_proof) = open_exchange(&auth, now);
    let (next, next_proof) = open_exchange(&auth, now);

    for _ in 0..MAX_EXCHANGES - 1 {
      open_exchange(&auth, now);
    }

    assert_eq!(auth.redeem(oldest, &oldest_proof, now), None);
    assert!(auth.redeem(next, &next_proof, now).is_some());
  }

  #[test]
  fn two_devices_can_try_at_once() {
    let auth = test_auth("two");
    let now = Instant::now();
    auth.start_pairing(now).unwrap();
    let (started, message) = pairing::start(&code(&auth), &certificate());
    let (exchange, answer) = auth.start_exchange(&message, now).unwrap().unwrap();

    try_wrong_codes(&auth, 1, now);

    let proof = started.finish(&answer).unwrap().proof(Side::Device);
    assert!(auth.redeem(exchange, &proof, now).is_some());
  }

  #[test]
  fn a_new_code_gives_no_more_attempts_until_some_time_passes() {
    let auth = test_auth("attempts");
    let now = Instant::now();
    auth.request_code("Phone".into(), false, now).unwrap();
    try_wrong_codes(&auth, MAX_ATTEMPTS - 1, now);

    auth.request_code("Phone".into(), true, now).unwrap();
    try_wrong_codes(&auth, 1, now);

    assert_eq!(redeem(&auth, &code(&auth), now), None);
    assert!(auth.request_code("Phone".into(), false, now).is_err());

    let later = now + FIRST_WAIT;
    auth.request_code("Phone".into(), false, later).unwrap();
    assert_eq!(redeem(&auth, &code(&auth), later), Some(auth.key()));
  }

  #[test]
  fn wrong_codes_make_the_wait_longer() {
    let auth = test_auth("wait");
    let mut now = Instant::now();
    let mut wait = FIRST_WAIT;
    auth.request_code("Phone".into(), false, now).unwrap();

    for _ in 0..10 {
      // One less than all of them doesn't avoid the longer wait
      try_wrong_codes(&auth, MAX_ATTEMPTS - 1, now);
      auth.request_code("Phone".into(), true, now + wait / 2).unwrap();
      assert_eq!(auth.pairing.borrow().as_ref().unwrap().attempts_left, 1);

      now += wait;
      wait = LONGEST_WAIT.min(wait * 2);
      auth.request_code("Phone".into(), true, now).unwrap();
      assert_eq!(auth.pairing.borrow().as_ref().unwrap().attempts_left, MAX_ATTEMPTS);
    }

    assert_eq!(wait, LONGEST_WAIT);
    try_wrong_codes(&auth, MAX_ATTEMPTS, now);

    auth.start_pairing(now).unwrap();
    assert_eq!(auth.pairing.borrow().as_ref().unwrap().wait, LONGEST_WAIT);
    assert_eq!(redeem(&auth, &code(&auth), now), Some(auth.key()));
  }

  #[test]
  fn key_survives_a_restart() {
    let auth = test_auth("restart");

    assert_eq!(Auth::load(auth.path.clone(), certificate()).unwrap().key(), auth.key());
  }
}
