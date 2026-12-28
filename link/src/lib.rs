#[cfg(feature = "client")]
pub mod client;
pub mod discovery;
mod fingerprint;
pub mod hex;
mod local;
pub mod pairing;
mod variant;
pub mod wake;

pub use fingerprint::Fingerprint;
pub use local::{Local, search_port};
pub use variant::{FINAL, TRIAL, Variant};

/// The service's certificate and its private key, in the settings folder.
pub const CERTIFICATE_FILE: &str = "certificate.pem";
pub const KEY_FILE: &str = "key";
