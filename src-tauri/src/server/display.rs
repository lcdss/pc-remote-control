use tauri::AppHandle;
use tokio::sync::Mutex;

use super::{command::run, error::ApiError};

/// Parallel ddcutil calls fail on the locked I2C bus.
static DDCUTIL: Mutex<()> = Mutex::const_new(());

async fn ddcutil(tauri: &AppHandle, args: &[&str]) -> Result<String, ApiError> {
  let _guard = DDCUTIL.lock().await;

  run(tauri, "ddcutil", args).await
}

#[derive(Debug, PartialEq)]
pub struct Monitor {
  pub name: String,
  pub bus: u32,
}

impl Monitor {
  pub async fn set_feature(
    &self,
    tauri: &AppHandle,
    code: &str,
    value: &str,
  ) -> Result<(), ApiError> {
    ddcutil(tauri, &["-b", &self.bus.to_string(), "setvcp", code, value]).await?;

    Ok(())
  }
}

pub async fn detect_monitors(tauri: &AppHandle) -> Result<Vec<Monitor>, ApiError> {
  let output = ddcutil(tauri, &["detect", "--brief"]).await?;

  parse_monitors(&output)
    .ok_or_else(|| ApiError::Internal("Could not parse ddcutil detect output".into()))
}

/// Reads the first monitor, since every monitor is set to the same brightness.
pub async fn read_brightness(tauri: &AppHandle) -> Result<u8, ApiError> {
  let output = ddcutil(tauri, &["getvcp", "10", "--brief"]).await?;

  parse_brightness(&output)
    .ok_or_else(|| ApiError::Internal(format!("Unexpected ddcutil getvcp output: {output}")))
}

/// Brief output is "VCP 10 C <current> <max>".
fn parse_brightness(output: &str) -> Option<u8> {
  output.trim().strip_prefix("VCP 10 C ")?.split(' ').next()?.parse().ok()
}

fn parse_monitors(output: &str) -> Option<Vec<Monitor>> {
  output
    .split("\n\n")
    .map(str::trim)
    // Displays without DDC support are listed as "Invalid display"
    .filter(|block| block.starts_with("Display"))
    .map(parse_monitor)
    .collect()
}

fn parse_monitor(block: &str) -> Option<Monitor> {
  let field = |label| block.lines().find_map(|line| line.trim().strip_prefix(label)).map(str::trim);

  Some(Monitor {
    name: field("Monitor:")?.into(),
    bus: field("I2C bus:")?.strip_prefix("/dev/i2c-")?.parse().ok()?,
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn lists_only_displays_that_support_ddc() {
    let output = "Display 1\n   I2C bus:  /dev/i2c-4\n   DRM connector:  card1-DP-1\n   \
                  Monitor:  DEL:DELL S2721DGF:ABC\n\nInvalid display\n   I2C bus:  /dev/i2c-5\n   \
                  Monitor:  XXX::\n\nDisplay 2\n   I2C bus:  /dev/i2c-7\n   Monitor:  \
                  GSM:LG ULTRAGEAR:DEF\n";

    assert_eq!(
      parse_monitors(output),
      Some(vec![
        Monitor { name: "DEL:DELL S2721DGF:ABC".into(), bus: 4 },
        Monitor { name: "GSM:LG ULTRAGEAR:DEF".into(), bus: 7 },
      ])
    );
  }

  #[test]
  fn reads_the_current_brightness() {
    assert_eq!(parse_brightness("VCP 10 C 26 100\n"), Some(26));
  }

  #[test]
  fn rejects_a_display_without_a_bus() {
    assert_eq!(parse_monitors("Display 1\n   Monitor:  DEL:DELL:ABC\n"), None);
  }
}
