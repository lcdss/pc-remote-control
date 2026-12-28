use std::{
  sync::{LazyLock, Mutex, MutexGuard, PoisonError},
  time::Duration,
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

use crate::server::{
  command::run,
  display::{detect_monitors, read_brightness},
  error::ApiError,
  live::Live,
  AppState,
};

type ApiResult = Result<HttpResponse, ApiError>;

static PENDING_SUSPEND: LazyLock<Mutex<Option<AbortHandle>>> = LazyLock::new(|| Mutex::new(None));

fn pending_suspend() -> MutexGuard<'static, Option<AbortHandle>> {
  PENDING_SUSPEND.lock().unwrap_or_else(PoisonError::into_inner)
}

fn cancel_pending_suspend() {
  if let Some(handle) = pending_suspend().take() {
    handle.abort();
  }
}

async fn suspend(tauri: &AppHandle) -> Result<String, ApiError> {
  run(tauri, "systemctl", &["suspend", "--force"]).await
}

fn schedule_suspend(tauri: AppHandle, delay: u32) {
  cancel_pending_suspend();

  let task = tokio::spawn(async move {
    println!("Waiting {delay} minutes before suspending...");
    tokio::time::sleep(Duration::from_secs(u64::from(delay) * 60)).await;
    pending_suspend().take();

    match suspend(&tauri).await {
      Ok(_) => println!("Delayed suspend executed successfully after {delay} minutes!"),
      Err(err) => eprintln!("Failed to execute delayed suspend: {err}"),
    }
  });

  pending_suspend().replace(task.abort_handle());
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
  let delay = payload.delay;
  let delay_arg = format!("+{delay}");

  match action.as_str() {
    "poweroff" => run(&data.tauri, "shutdown", &["--poweroff", &delay_arg]).await?,
    "reboot" => run(&data.tauri, "shutdown", &["--reboot", &delay_arg]).await?,
    _ if delay > 0 => {
      schedule_suspend(data.tauri.clone(), delay);
      live.refresh_schedules().await;
      return Ok(HttpResponse::Ok().finish());
    }
    _ => suspend(&data.tauri).await?,
  };

  live.refresh_schedules().await;
  println!("{action} command executed successfully!");
  Ok(HttpResponse::Ok().finish())
}

#[get("/state/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel_command(
  (action, data, live): (Path<String>, Data<AppState>, Data<Live>),
) -> ApiResult {
  if action.as_str() == "suspend" {
    cancel_pending_suspend();
  } else {
    run(&data.tauri, "shutdown", &["-c"]).await?;
  }

  live.refresh_schedules().await;
  println!("Command {action} cancelled successfully!");
  Ok(HttpResponse::Ok().finish())
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SystemSchedule {
  action: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  date: Option<String>,
}

#[get("/schedules")]
async fn schedules(data: Data<AppState>) -> ApiResult {
  Ok(HttpResponse::Ok().json(read_schedules(&data.tauri).await?))
}

pub async fn read_schedules(tauri: &AppHandle) -> Result<Vec<SystemSchedule>, ApiError> {
  let output = tauri.shell().command("shutdown").arg("--show").output().await?;

  if !output.status.success() {
    if pending_suspend().is_none() {
      return Ok(vec![]);
    }

    return Ok(vec![SystemSchedule { action: "suspend".into(), date: None }]);
  }

  let text = String::from_utf8_lossy(&output.stderr);

  // When system suspends and starts again, the 'show' option returns:
  // "suspend scheduled for (null), use 'shutdown -c' to cancel."
  if text.contains("suspend") {
    // Cancel pending shutdown action to reset the 'show' output
    run(tauri, "shutdown", &["-c"]).await?;

    return Ok(vec![]);
  }

  let (_, action, date) =
    regex_captures!(r#"(\w+)\s.+(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}).+"#, &text)
      .ok_or_else(|| ApiError::Internal(format!("Unexpected shutdown --show output: {text}")))?;
  let action = if action == "Reboot" { "reboot" } else { "poweroff" };

  Ok(vec![SystemSchedule { action: action.into(), date: Some(date.into()) }])
}

const DEFAULT_SINK: &str = "@DEFAULT_SINK@";

#[derive(Deserialize, Serialize)]
struct GlobalVolume {
  value: u8,
}

#[get("/volume")]
async fn get_volume(data: Data<AppState>) -> ApiResult {
  Ok(HttpResponse::Ok().json(GlobalVolume { value: read_volume(&data.tauri).await? }))
}

pub async fn read_volume(tauri: &AppHandle) -> Result<u8, ApiError> {
  let text = run(tauri, "pactl", &["get-sink-volume", DEFAULT_SINK]).await?;

  regex_captures!(r#"(\d+)%"#, &text)
    .and_then(|(_, value)| value.parse().ok())
    .ok_or_else(|| ApiError::Internal("Unexpected pactl output".into()))
}

#[post("/volume")]
async fn change_volume((payload, data): (Json<GlobalVolume>, Data<AppState>)) -> ApiResult {
  run(&data.tauri, "pactl", &["set-sink-volume", DEFAULT_SINK, &format!("{}%", payload.value)])
    .await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct SwitchDisplaySource {
  source: String,
}

#[post("/display/source/switch")]
async fn switch_display_source(
  (payload, data): (Json<SwitchDisplaySource>, Data<AppState>),
) -> ApiResult {
  let monitors = detect_monitors(&data.tauri).await?;
  let monitor = monitors
    .iter()
    .find(|monitor| monitor.name.contains("DELL"))
    .ok_or_else(|| ApiError::NotFound("Monitor not found".into()))?;

  monitor.set_feature(&data.tauri, "0x60", &payload.source).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize, Serialize)]
struct Brightness {
  value: u8,
}

#[get("/display/brightness")]
async fn get_display_brightness(data: Data<AppState>) -> ApiResult {
  let value = read_brightness(&data.tauri).await?;

  Ok(HttpResponse::Ok().json(Brightness { value }))
}

#[post("/display/brightness")]
async fn change_display_brightness(
  (payload, data): (Json<Brightness>, Data<AppState>),
) -> ApiResult {
  for monitor in detect_monitors(&data.tauri).await? {
    monitor.set_feature(&data.tauri, "10", &payload.value.to_string()).await?;
  }

  Ok(HttpResponse::Ok().finish())
}
