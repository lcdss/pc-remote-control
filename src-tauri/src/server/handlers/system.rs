use std::{
  collections::BTreeMap,
  sync::{LazyLock, Mutex, MutexGuard, PoisonError},
  time::{Duration, SystemTime, UNIX_EPOCH},
};

use actix_web::{
  get, post,
  web::{Data, Json, Path},
  HttpResponse,
};
use lazy_regex::regex_captures;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;
use tokio::task::AbortHandle;

use crate::server::{command::run, error::ApiError, live::Live, settings::SoundChange, AppState};

type ApiResult = Result<HttpResponse, ApiError>;

struct PendingSuspend {
  task: AbortHandle,
  /// Milliseconds since the Unix epoch.
  at: u64,
}

static PENDING_SUSPEND: LazyLock<Mutex<Option<PendingSuspend>>> =
  LazyLock::new(|| Mutex::new(None));

fn pending_suspend() -> MutexGuard<'static, Option<PendingSuspend>> {
  PENDING_SUSPEND.lock().unwrap_or_else(PoisonError::into_inner)
}

fn cancel_pending_suspend() {
  if let Some(pending) = pending_suspend().take() {
    pending.task.abort();
  }
}

/// Only one action can be scheduled, so a new one replaces whatever another device chose.
async fn clear_schedules(tauri: &AppHandle) -> Result<(), ApiError> {
  cancel_pending_suspend();
  run(tauri, "shutdown", &["-c"]).await?;

  Ok(())
}

async fn suspend(tauri: &AppHandle) -> Result<String, ApiError> {
  run(tauri, "systemctl", &["suspend", "--force"]).await
}

fn schedule_suspend(tauri: AppHandle, delay: u32) {
  let wait = Duration::from_secs(u64::from(delay) * 60);
  let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
  let at = u64::try_from((now + wait).as_millis()).unwrap_or(u64::MAX);

  let task = tokio::spawn(async move {
    println!("Waiting {delay} minutes before suspending...");
    tokio::time::sleep(wait).await;
    pending_suspend().take();

    match suspend(&tauri).await {
      Ok(_) => println!("Delayed suspend executed successfully after {delay} minutes!"),
      Err(err) => eprintln!("Failed to execute delayed suspend: {err}"),
    }
  });

  pending_suspend().replace(PendingSuspend { task: task.abort_handle(), at });
}

#[derive(Deserialize)]
struct ExecuteCommandPayload {
  delay: u32,
}

#[post("/state/{action:poweroff|reboot|suspend}")]
async fn execute_command(
  (action, payload, data, live): (
    Path<String>,
    Json<ExecuteCommandPayload>,
    Data<AppState>,
    Data<Live>,
  ),
) -> ApiResult {
  live.stop_waiting_for_track();
  start_action(&data.tauri, &action, payload.delay).await?;
  live.refresh_schedules().await;
  println!("{action} command executed successfully!");
  Ok(HttpResponse::Ok().finish())
}

/// Runs a system action after some minutes.
pub async fn start_action(tauri: &AppHandle, action: &str, delay: u32) -> Result<(), ApiError> {
  let delay_arg = format!("+{delay}");

  clear_schedules(tauri).await?;

  match action {
    "poweroff" => run(tauri, "shutdown", &["--poweroff", &delay_arg]).await?,
    "reboot" => run(tauri, "shutdown", &["--reboot", &delay_arg]).await?,
    _ if delay > 0 => {
      schedule_suspend(tauri.clone(), delay);
      return Ok(());
    }
    _ => suspend(tauri).await?,
  };

  Ok(())
}

#[derive(Deserialize)]
struct AfterTrackPayload {
  /// The player's unique name.
  player: String,
}

#[post("/state/{action:poweroff|reboot|suspend}/after-track")]
async fn execute_after_track(
  (action, payload, data, live): (
    Path<String>,
    Json<AfterTrackPayload>,
    Data<AppState>,
    Data<Live>,
  ),
) -> ApiResult {
  live.wait_for_track(action.into_inner(), &payload.player)?;
  clear_schedules(&data.tauri).await?;
  live.refresh_schedules().await;

  Ok(HttpResponse::Ok().finish())
}

#[get("/state/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel_command(
  (action, data, live): (Path<String>, Data<AppState>, Data<Live>),
) -> ApiResult {
  if live.stop_waiting_for_track() {
    live.refresh_schedules().await;
    return Ok(HttpResponse::Ok().finish());
  }

  if action.as_str() == "suspend" {
    cancel_pending_suspend();
  } else {
    run(&data.tauri, "shutdown", &["-c"]).await?;
  }

  live.refresh_schedules().await;
  println!("Command {action} cancelled successfully!");
  Ok(HttpResponse::Ok().finish())
}

#[post("/lock")]
async fn lock(data: Data<AppState>) -> ApiResult {
  run(&data.tauri, "loginctl", &["lock-session"]).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SystemSchedule {
  pub action: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub date: Option<ScheduleDate>,
  /// The title of the track that has to end first.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub track: Option<String>,
  /// The unique name of the player playing it.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub player: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum ScheduleDate {
  /// In the PC's time zone, as shutdown reports it.
  Local(String),
  /// Milliseconds since the Unix epoch.
  Epoch(u64),
}

/// Only reads: shutdown -c also stops a suspend that is just starting.
pub async fn read_schedules(tauri: &AppHandle) -> Result<Vec<SystemSchedule>, ApiError> {
  let output = tauri.shell().command("shutdown").arg("--show").output().await?;
  let shutdown = if output.status.success() {
    parse_shutdown(&String::from_utf8_lossy(&output.stderr))?
  } else {
    None
  };

  let suspend = || {
    pending_suspend().as_ref().map(|pending| SystemSchedule {
      action: "suspend".into(),
      date: Some(ScheduleDate::Epoch(pending.at)),
      track: None,
      player: None,
    })
  };

  Ok(shutdown.or_else(suspend).into_iter().collect())
}

fn parse_shutdown(text: &str) -> Result<Option<SystemSchedule>, ApiError> {
  // "suspend scheduled for (null)" shows while suspending, and stays after waking up
  if text.contains("suspend") {
    return Ok(None);
  }

  let (_, action, date) =
    regex_captures!(r#"(\w+)\s.+(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}).+"#, text)
      .ok_or_else(|| ApiError::Internal(format!("Unexpected shutdown --show output: {text}")))?;
  let action = if action == "Reboot" { "reboot" } else { "poweroff" };

  Ok(Some(SystemSchedule {
    action: action.into(),
    date: Some(ScheduleDate::Local(date.into())),
    track: None,
    player: None,
  }))
}

const DEFAULT_SINK: &str = "@DEFAULT_SINK@";

#[derive(Debug, PartialEq, Serialize)]
pub struct Sound {
  volume: u8,
  muted: bool,
  /// The name of the output in use.
  output: String,
  outputs: Vec<SoundOutput>,
}

#[derive(Debug, PartialEq, Serialize)]
struct SoundOutput {
  name: String,
  description: String,
}

/// An output as pactl lists it.
#[derive(Deserialize)]
struct Sink {
  name: String,
  description: String,
  mute: bool,
  /// By channel.
  volume: BTreeMap<String, ChannelVolume>,
  ports: Vec<Port>,
  active_port: Option<String>,
}

#[derive(Deserialize)]
struct ChannelVolume {
  value_percent: String,
}

#[derive(Deserialize)]
struct Port {
  name: String,
  availability: String,
}

impl Sink {
  fn is_unplugged(&self) -> bool {
    let active = self.ports.iter().find(|port| Some(&port.name) == self.active_port.as_ref());

    active.is_some_and(|port| port.availability == "not available")
  }

  fn volume(&self) -> Option<u8> {
    let percent = |channel: &ChannelVolume| channel.value_percent.strip_suffix('%')?.parse().ok();

    self.volume.values().filter_map(percent).max()
  }
}

pub async fn read_sound(tauri: &AppHandle) -> Result<Sound, ApiError> {
  let output = run(tauri, "pactl", &["get-default-sink"]).await?;
  let sinks = run(tauri, "pactl", &["--format=json", "list", "sinks"]).await?;

  parse_sound(&sinks, output.trim())
    .ok_or_else(|| ApiError::Internal("Unexpected pactl output".into()))
}

fn parse_sound(sinks: &str, output: &str) -> Option<Sound> {
  let sinks: Vec<Sink> = serde_json::from_str(sinks).ok()?;
  let current = sinks.iter().find(|sink| sink.name == output)?;
  let (volume, muted) = (current.volume()?, current.mute);
  let outputs = sinks
    .into_iter()
    .filter(|sink| sink.name == output || !sink.is_unplugged())
    .map(|sink| SoundOutput { name: sink.name, description: sink.description })
    .collect();

  Some(Sound { volume, muted, output: output.into(), outputs })
}

/// The volume was chosen for the output, so it's left alone when switching fails.
pub async fn apply_sound(tauri: &AppHandle, change: &SoundChange) -> Result<(), ApiError> {
  if let Some(output) = &change.output {
    switch_output(tauri, output).await?;
  }

  if let Some(volume) = change.volume {
    // The default output can still be the old one right after switching
    set_volume(tauri, change.output.as_deref().unwrap_or(DEFAULT_SINK), volume).await?;
  }

  Ok(())
}

async fn switch_output(tauri: &AppHandle, name: &str) -> Result<(), ApiError> {
  run(tauri, "pactl", &["set-default-sink", name]).await?;

  Ok(())
}

async fn set_volume(tauri: &AppHandle, output: &str, volume: u8) -> Result<(), ApiError> {
  run(tauri, "pactl", &["set-sink-volume", output, &format!("{volume}%")]).await?;

  Ok(())
}

#[derive(Deserialize)]
struct VolumePayload {
  value: u8,
}

#[post("/volume")]
async fn change_volume((payload, data): (Json<VolumePayload>, Data<AppState>)) -> ApiResult {
  set_volume(&data.tauri, DEFAULT_SINK, payload.value).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct MutePayload {
  muted: bool,
}

#[post("/mute")]
async fn mute((payload, data): (Json<MutePayload>, Data<AppState>)) -> ApiResult {
  let muted = if payload.muted { "1" } else { "0" };
  run(&data.tauri, "pactl", &["set-sink-mute", DEFAULT_SINK, muted]).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct OutputPayload {
  name: String,
}

#[post("/output")]
async fn change_output((payload, data): (Json<OutputPayload>, Data<AppState>)) -> ApiResult {
  switch_output(&data.tauri, &payload.name).await?;

  Ok(HttpResponse::Ok().finish())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_suspend_reported_by_shutdown_is_not_a_schedule() {
    let text = "suspend scheduled for (null), use 'shutdown -c' to cancel.";

    assert_eq!(parse_shutdown(text).ok(), Some(None));
  }

  #[test]
  fn reads_the_current_output_and_hides_unplugged_ones() {
    let sink = |name: &str, volume: u8, availability: &str| {
      format!(
        r#"{{"index":1,"name":"{name}","description":"The {name}","mute":true,
        "volume":{{"front-left":{{"value":1,"value_percent":"{volume}%"}}}},
        "ports":[{{"name":"out","availability":"{availability}"}}],"active_port":"out"}}"#
      )
    };
    let sinks = format!(
      "[{},{},{}]",
      sink("tv", 10, "not available"),
      sink("monitor", 66, "available"),
      sink("headset", 20, "availability unknown"),
    );
    let output = |name: &str| SoundOutput { name: name.into(), description: format!("The {name}") };

    assert_eq!(
      parse_sound(&sinks, "monitor"),
      Some(Sound {
        volume: 66,
        muted: true,
        output: "monitor".into(),
        outputs: vec![output("monitor"), output("headset")],
      })
    );
  }
}
