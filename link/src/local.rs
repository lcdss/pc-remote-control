use std::{
  env, io,
  net::{Ipv4Addr, SocketAddr},
  path::PathBuf,
};

use crate::Variant;

const TEST_ADDRESS: &str = "PC_REMOTE_TEST_ADDRESS";
const TEST_CONFIG_DIR: &str = "PC_REMOTE_TEST_CONFIG_DIR";

/// How the window reaches the service on the same PC.
#[derive(Debug, PartialEq)]
pub struct Local {
  pub address: SocketAddr,
  /// Holds the key.
  pub config_dir: PathBuf,
  /// Missing in tests, which start their own.
  pub unit: Option<&'static str>,
}

/// Where devices look for the PC. Tests look for a pretend one.
pub fn search_port(variant: &Variant) -> u16 {
  let test = env::var(TEST_ADDRESS).ok().and_then(|address| address.parse::<SocketAddr>().ok());

  test.map_or(variant.port, |address| address.port())
}

impl Local {
  /// A development build only reaches a pretend PC, named by the environment. Otherwise a test
  /// would control the real one.
  pub fn find(variant: &Variant, is_development: bool) -> io::Result<Self> {
    let address = env::var(TEST_ADDRESS).ok();
    let config_dir = env::var_os(TEST_CONFIG_DIR).map(PathBuf::from);

    match (address, config_dir) {
      (Some(address), Some(config_dir)) => Self::test(&address, config_dir),
      (None, None) if !is_development => Self::real(variant),
      _ => Err(io::Error::other(format!("Set both {TEST_ADDRESS} and {TEST_CONFIG_DIR}"))),
    }
  }

  fn test(address: &str, config_dir: PathBuf) -> io::Result<Self> {
    let address = address.parse().map_err(io::Error::other)?;

    Ok(Self { address, config_dir, unit: None })
  }

  fn real(variant: &Variant) -> io::Result<Self> {
    let config_dir = variant.config_dir().ok_or_else(|| io::Error::other("No home folder"))?;

    Ok(Self {
      address: (Ipv4Addr::LOCALHOST, variant.port).into(),
      config_dir,
      unit: Some(variant.unit),
    })
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::TRIAL;

  #[test]
  fn a_development_build_never_finds_the_real_service() {
    assert!(Local::find(&TRIAL, true).is_err());
    assert_eq!(Local::find(&TRIAL, false).unwrap().unit, Some(TRIAL.unit));
  }
}
