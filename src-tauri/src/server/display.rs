use tauri::AppHandle;

use super::{command::run, error::ApiError};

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
    run(tauri, "ddcutil", &["-b", &self.bus.to_string(), "setvcp", code, value]).await?;

    Ok(())
  }
}

pub async fn detect_monitors(tauri: &AppHandle) -> Result<Vec<Monitor>, ApiError> {
  let output = run(tauri, "ddcutil", &["detect", "--brief"]).await?;

  parse_monitors(&output)
    .ok_or_else(|| ApiError::Internal("Could not parse ddcutil detect output".into()))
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
  fn rejects_a_display_without_a_bus() {
    assert_eq!(parse_monitors("Display 1\n   Monitor:  DEL:DELL:ABC\n"), None);
  }
}
