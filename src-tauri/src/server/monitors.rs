use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tokio::sync::Mutex;

use super::{command::run, error::ApiError};

const BRIGHTNESS: &str = "10";
const INPUT: &str = "60";
const POWER: &str = "D6";
const POWER_ON: u8 = 0x01;
const POWER_OFF: u8 = 0x04;
/// Older monitors fail some reads with a bus error.
const READ_ATTEMPTS: u8 = 3;

/// Parallel ddcutil calls fail on the locked I2C bus.
static DDCUTIL: Mutex<()> = Mutex::const_new(());

async fn ddcutil(tauri: &AppHandle, args: &[&str]) -> Result<String, ApiError> {
  let _guard = DDCUTIL.lock().await;

  run(tauri, "ddcutil", args).await
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Input {
  code: u8,
  name: String,
}

/// A monitor's current state, as clients see it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Monitor {
  id: String,
  name: String,
  brightness: u8,
  power: bool,
  /// Unset when the monitor reports an input outside its own list.
  input: Option<u8>,
  inputs: Vec<Input>,
}

impl Monitor {
  pub fn id(&self) -> &str {
    &self.id
  }

  /// Replaces input names, keeping the ones that have no replacement.
  pub fn rename_inputs(&mut self, name: impl Fn(u8) -> Option<String>) {
    for input in &mut self.inputs {
      if let Some(name) = name(input.code) {
        input.name = name;
      }
    }
  }

  /// Reflects a change the monitor already accepted.
  pub fn update(&mut self, change: &MonitorChange) {
    self.brightness = change.brightness.unwrap_or(self.brightness);
    self.power = change.power.unwrap_or(self.power);
    self.input = change.input.or(self.input);
  }
}

/// What to change on a monitor. Anything left out stays as it is.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct MonitorChange {
  #[serde(default, skip_serializing_if = "Option::is_none")]
  brightness: Option<u8>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  input: Option<u8>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  power: Option<bool>,
}

impl MonitorChange {
  pub fn validate(&self) -> Result<(), ApiError> {
    if self.brightness.is_some_and(|value| value > 100) {
      return Err(ApiError::BadRequest("Brightness out of bounds".into()));
    }

    Ok(())
  }

  /// The features to write, in an order where the monitor is on for all of them.
  fn steps(&self) -> Vec<(&'static str, u8)> {
    let on = self.power.filter(|on| *on).map(|_| (POWER, POWER_ON));
    let off = self.power.filter(|on| !on).map(|_| (POWER, POWER_OFF));
    let brightness = self.brightness.map(|value| (BRIGHTNESS, value));
    let input = self.input.map(|code| (INPUT, code));

    [on, brightness, input, off].into_iter().flatten().collect()
  }
}

#[derive(Debug, PartialEq)]
struct Detected {
  id: String,
  name: String,
  bus: u32,
}

#[derive(Clone)]
struct Known {
  id: String,
  name: String,
  bus: u32,
  /// Unset until the monitor answers.
  inputs: Option<Vec<Input>>,
}

impl Known {
  fn inputs(&self) -> &[Input] {
    self.inputs.as_deref().unwrap_or_default()
  }
}

#[derive(Debug, PartialEq)]
struct Reading {
  brightness: u8,
  input: u8,
  power: bool,
}

/// Remembers the connected monitors, because detecting them takes longer than changing one.
pub struct Monitors {
  tauri: AppHandle,
  known: Mutex<Vec<Known>>,
}

impl Monitors {
  pub fn new(tauri: AppHandle) -> Self {
    Self { tauri, known: Mutex::default() }
  }

  /// Detects the connected monitors and reads their state. One that doesn't answer keeps its last
  /// known state, or is left out if it has none.
  pub async fn read_all(&self, last_known: &[Monitor]) -> Result<Vec<Monitor>, ApiError> {
    let mut monitors = Vec::new();

    for known in self.detect().await? {
      match self.read_with_retries(&known).await {
        Ok(monitor) => monitors.push(monitor),
        Err(err) => {
          eprintln!("Could not read {}: {err}", known.name);
          monitors.extend(last_known.iter().find(|monitor| monitor.id == known.id).cloned());
        }
      }
    }

    Ok(monitors)
  }

  pub async fn apply(&self, id: &str, change: &MonitorChange) -> Result<(), ApiError> {
    change.validate()?;

    let known = self.find(id).await?;
    let is_listed = |code| known.inputs().iter().any(|input| input.code == code);

    if change.input.is_some_and(|code| !is_listed(code)) {
      return Err(ApiError::BadRequest(format!("{} doesn't have this input", known.name)));
    }

    if self.write(&known, change).await.is_ok() {
      return Ok(());
    }

    // The bus number changes when monitors are plugged again
    self.detect().await?;
    let known = self.find(id).await?;

    self.write(&known, change).await
  }

  /// The monitor's own name for an input.
  pub async fn default_input_name(&self, id: &str, code: u8) -> Result<String, ApiError> {
    let known = self.find(id).await?;

    known
      .inputs()
      .iter()
      .find(|input| input.code == code)
      .map(|input| input.name.clone())
      .ok_or_else(|| ApiError::NotFound("Input not found".into()))
  }

  async fn find(&self, id: &str) -> Result<Known, ApiError> {
    let find = |known: &[Known]| known.iter().find(|monitor| monitor.id == id).cloned();
    let remembered = find(&self.known.lock().await);

    if let Some(known) = remembered {
      return Ok(known);
    }

    find(&self.detect().await?).ok_or_else(|| ApiError::NotFound("Monitor not found".into()))
  }

  async fn detect(&self) -> Result<Vec<Known>, ApiError> {
    let mut known = self.known.lock().await;
    let output = ddcutil(&self.tauri, &["detect", "--brief"]).await?;
    let detected = parse_detected(&output)
      .ok_or_else(|| ApiError::Internal("Could not parse ddcutil detect output".into()))?;
    let mut current = Vec::new();

    for Detected { id, name, bus } in detected {
      let remembered = known.iter().find(|monitor| monitor.id == id);
      let inputs = match remembered.and_then(|monitor| monitor.inputs.clone()) {
        Some(inputs) => Some(inputs),
        None => self
          .read_inputs(bus)
          .await
          .inspect_err(|err| eprintln!("Could not read the inputs of {name}: {err}"))
          .ok(),
      };

      current.push(Known { id, name, bus, inputs });
    }

    known.clone_from(&current);
    Ok(current)
  }

  async fn read_inputs(&self, bus: u32) -> Result<Vec<Input>, ApiError> {
    let output = ddcutil(&self.tauri, &["-b", &bus.to_string(), "capabilities"]).await?;

    Ok(parse_inputs(&output))
  }

  async fn read_with_retries(&self, known: &Known) -> Result<Monitor, ApiError> {
    for _ in 1..READ_ATTEMPTS {
      if let Ok(monitor) = self.read(known).await {
        return Ok(monitor);
      }
    }

    self.read(known).await
  }

  async fn read(&self, known: &Known) -> Result<Monitor, ApiError> {
    let bus = known.bus.to_string();
    let args = ["-b", &bus, "getvcp", BRIGHTNESS, INPUT, POWER, "--brief"];
    let output = ddcutil(&self.tauri, &args).await?;
    let reading = parse_reading(&output)
      .ok_or_else(|| ApiError::Internal(format!("Unexpected ddcutil getvcp output: {output}")))?;
    let is_listed = known.inputs().iter().any(|input| input.code == reading.input);

    Ok(Monitor {
      id: known.id.clone(),
      name: known.name.clone(),
      brightness: reading.brightness,
      power: reading.power,
      input: is_listed.then_some(reading.input),
      inputs: known.inputs().to_vec(),
    })
  }

  async fn write(&self, known: &Known, change: &MonitorChange) -> Result<(), ApiError> {
    let bus = known.bus.to_string();

    for (feature, value) in change.steps() {
      // The value read back right after a power or input change can still be the old one
      let args = ["-b", &bus, "setvcp", feature, &format!("0x{value:02x}"), "--noverify"];

      ddcutil(&self.tauri, &args).await?;
    }

    Ok(())
  }
}

/// Every display starts with a "Display <n>" header, or "Invalid display" without DDC support.
fn parse_detected(output: &str) -> Option<Vec<Detected>> {
  let is_header = |line: &str| line.starts_with("Display") || line.starts_with("Invalid display");
  // tauri-plugin-shell doubles line breaks, so blank lines don't separate displays
  let lines: Vec<&str> = output.lines().map(str::trim).filter(|line| !line.is_empty()).collect();

  lines
    .chunk_by(|_, next| !is_header(next))
    .filter(|block| block[0].starts_with("Display"))
    .map(parse_display)
    .collect()
}

fn parse_display(block: &[&str]) -> Option<Detected> {
  let field = |label| block.iter().find_map(|line| line.strip_prefix(label)).map(str::trim);
  let id = field("Monitor:")?;

  Some(Detected {
    id: id.into(),
    name: id.split(':').nth(1)?.into(),
    bus: field("I2C bus:")?.strip_prefix("/dev/i2c-")?.parse().ok()?,
  })
}

/// Lists the values under "Feature: 60 (Input Source)".
fn parse_inputs(capabilities: &str) -> Vec<Input> {
  capabilities
    .lines()
    .map(str::trim)
    .skip_while(|line| !line.starts_with("Feature: 60 "))
    .skip(1)
    .take_while(|line| !line.starts_with("Feature:"))
    .filter_map(|line| {
      let (code, name) = line.split_once(": ")?;

      Some(Input { code: u8::from_str_radix(code, 16).ok()?, name: name.into() })
    })
    .collect()
}

/// Brief lines are "VCP 10 C <current> <max>" and "VCP 60 SNC x<value>".
fn parse_reading(output: &str) -> Option<Reading> {
  let field = |prefix| output.lines().find_map(|line| line.trim().strip_prefix(prefix));
  let hex = |prefix| u8::from_str_radix(field(prefix)?, 16).ok();

  Some(Reading {
    brightness: field("VCP 10 C ")?.split(' ').next()?.parse().ok()?,
    input: hex("VCP 60 SNC x")?,
    power: hex("VCP D6 SNC x")? == POWER_ON,
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn detects_only_displays_that_support_ddc() {
    let output = "Display 1\n   I2C bus:          /dev/i2c-8\n   DRM connector:    \
                  card1-HDMI-A-1\n   Monitor:          GSM:MP59HT:123\n\nInvalid display\n   I2C \
                  bus:          /dev/i2c-9\n   Monitor:          XXX::\n\nDisplay 2\n   I2C bus:  \
                  /dev/i2c-11\n   Monitor:          DEL:DELL S2721DGF:ABC\n";

    let expected = Some(vec![
      Detected { id: "GSM:MP59HT:123".into(), name: "MP59HT".into(), bus: 8 },
      Detected { id: "DEL:DELL S2721DGF:ABC".into(), name: "DELL S2721DGF".into(), bus: 11 },
    ]);

    assert_eq!(parse_detected(output), expected);
    assert_eq!(parse_detected(&output.replace('\n', "\n\n")), expected);
  }

  #[test]
  fn rejects_a_display_without_a_bus() {
    assert_eq!(parse_detected("Display 1\n   Monitor:  DEL:DELL:ABC\n"), None);
  }

  #[test]
  fn lists_only_the_values_of_the_input_feature() {
    let output = "   Feature: 14 (Select color preset)\n      Values:\n         05: 6500 K\n   \
                  Feature: 60 (Input Source)\n      Values:\n         0f: DisplayPort-1\n         \
                  11: HDMI-1\n   Feature: D6 (Power mode)\n      Values:\n         01: DPM: On\n";

    assert_eq!(
      parse_inputs(output),
      vec![
        Input { code: 0x0F, name: "DisplayPort-1".into() },
        Input { code: 0x11, name: "HDMI-1".into() },
      ]
    );
  }

  #[test]
  fn reads_past_lock_warnings() {
    let output = "(flock_lock_by_fd) Max wait time exceeded\nVCP 10 C 26 100\nVCP 60 SNC \
                  x0f\nVCP D6 SNC x04\n";

    assert_eq!(parse_reading(output), Some(Reading { brightness: 26, input: 0x0F, power: false }));
  }

  #[test]
  fn writes_while_the_monitor_is_on() {
    let change = |power| MonitorChange { brightness: Some(10), input: Some(0x11), power };

    assert_eq!(change(Some(true)).steps(), [(POWER, 1), (BRIGHTNESS, 10), (INPUT, 0x11)]);
    assert_eq!(change(Some(false)).steps(), [(BRIGHTNESS, 10), (INPUT, 0x11), (POWER, 4)]);
  }
}
