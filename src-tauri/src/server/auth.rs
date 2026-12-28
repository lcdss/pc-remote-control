use std::{
  fs::{self, OpenOptions},
  io::{self, ErrorKind, Write},
  os::unix::fs::OpenOptionsExt,
  path::{Path, PathBuf},
  sync::{Mutex, MutexGuard, PoisonError},
  time::{Duration, Instant},
};

use actix_web::{
  body::{BoxBody, MessageBody},
  dev::{ServiceRequest, ServiceResponse},
  http::header,
  middleware::Next,
  web::Data,
  Error, ResponseError,
};

use tokio::sync::watch;

use super::error::ApiError;

const CODE_LIFETIME: Duration = Duration::from_secs(120);
const MAX_ATTEMPTS: u8 = 5;

struct Pairing {
  code: String,
  expires_at: Instant,
  attempts_left: u8,
}

/// Holds the key shared by every paired device and the code that hands it out.
pub struct Auth {
  path: PathBuf,
  key: watch::Sender<String>,
  pairing: Mutex<Option<Pairing>>,
}

impl Auth {
  pub fn load(path: PathBuf) -> io::Result<Self> {
    let key = match fs::read_to_string(&path) {
      Ok(key) if !key.is_empty() => key,
      Ok(_) => create_key(&path)?,
      Err(err) if err.kind() == ErrorKind::NotFound => create_key(&path)?,
      Err(err) => return Err(err),
    };

    Ok(Self { path, key: watch::Sender::new(key), pairing: Mutex::new(None) })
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

    lock(&self.pairing).take();
    self.key.send_replace(key);

    Ok(())
  }

  pub fn start_pairing(&self, now: Instant) -> io::Result<String> {
    let code = format!("{:06}", getrandom::u32()? % 1_000_000);
    let pairing =
      Pairing { code: code.clone(), expires_at: now + CODE_LIFETIME, attempts_left: MAX_ATTEMPTS };

    lock(&self.pairing).replace(pairing);

    Ok(code)
  }

  /// Exchanges a pairing code for the key. A code works once.
  pub fn redeem(&self, code: &str, now: Instant) -> Option<String> {
    let mut slot = lock(&self.pairing);
    let pairing = slot.as_mut()?;

    if now >= pairing.expires_at {
      *slot = None;
      return None;
    }

    if pairing.code != code {
      pairing.attempts_left -= 1;

      if pairing.attempts_left == 0 {
        *slot = None;
      }

      return None;
    }

    *slot = None;
    Some(self.key())
  }

  fn accepts(&self, request: &ServiceRequest) -> bool {
    let header = request.headers().get(header::AUTHORIZATION);
    let key = header.and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "));

    key.is_some_and(|key| key == self.key())
  }
}

pub async fn require_key(
  auth: Data<Auth>,
  request: ServiceRequest,
  next: Next<impl MessageBody + 'static>,
) -> Result<ServiceResponse<BoxBody>, Error> {
  if !auth.accepts(&request) {
    // actix-cors skips Err results, and without its headers the browser hides the 401
    return Ok(request.into_response(ApiError::Unauthorized.error_response()));
  }

  Ok(next.call(request).await?.map_into_boxed_body())
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn create_key(path: &Path) -> io::Result<String> {
  let mut bytes = [0; 32];
  getrandom::fill(&mut bytes)?;
  let key: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();

  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir)?;
  }

  let mut file =
    OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
  file.write_all(key.as_bytes())?;

  Ok(key)
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub fn test_auth(name: &str) -> Auth {
    let dir = std::env::temp_dir().join(format!("pc-remote-control-{}", std::process::id()));

    Auth::load(dir.join(name)).unwrap()
  }

  fn wrong(code: &str) -> &'static str {
    if code == "000000" {
      "000001"
    } else {
      "000000"
    }
  }

  #[test]
  fn code_works_once() {
    let auth = test_auth("once");
    let now = Instant::now();
    let code = auth.start_pairing(now).unwrap();

    assert_eq!(auth.redeem(&code, now), Some(auth.key()));
    assert_eq!(auth.redeem(&code, now), None);
  }

  #[test]
  fn code_expires() {
    let auth = test_auth("expires");
    let now = Instant::now();
    let code = auth.start_pairing(now).unwrap();

    assert_eq!(auth.redeem(&code, now + CODE_LIFETIME), None);
  }

  #[test]
  fn code_is_canceled_after_too_many_wrong_attempts() {
    let auth = test_auth("attempts");
    let now = Instant::now();
    let code = auth.start_pairing(now).unwrap();

    for _ in 0..MAX_ATTEMPTS {
      assert_eq!(auth.redeem(wrong(&code), now), None);
    }

    assert_eq!(auth.redeem(&code, now), None);
  }

  #[test]
  fn key_survives_a_restart() {
    let auth = test_auth("restart");

    assert_eq!(Auth::load(auth.path.clone()).unwrap().key(), auth.key());
  }
}
