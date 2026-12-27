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

use crate::server::{error::ApiError, AppState};

type ApiResult = Result<HttpResponse, ApiError>;

/// Runs a program and returns its stdout, treating a non-zero exit as an error.
async fn run(tauri: &AppHandle, program: &str, args: &[&str]) -> Result<String, ApiError> {
  let output = tauri.shell().command(program).args(args).output().await?;

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr);

    return Err(ApiError::Internal(format!("{program} failed: {}", stderr.trim())));
  }

  Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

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
  (action, payload, data): (Path<String>, Json<ExecuteCommandPayload>, Data<AppState>),
) -> ApiResult {
  let delay = payload.delay;
  let delay_arg = format!("+{delay}");

  match action.as_str() {
    "poweroff" => run(&data.tauri, "shutdown", &["--poweroff", &delay_arg]).await?,
    "reboot" => run(&data.tauri, "shutdown", &["--reboot", &delay_arg]).await?,
    _ if delay > 0 => {
      schedule_suspend(data.tauri.clone(), delay);
      return Ok(HttpResponse::Ok().finish());
    }
    _ => suspend(&data.tauri).await?,
  };

  println!("{action} command executed successfully!");
  Ok(HttpResponse::Ok().finish())
}

#[get("/state/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel_command((action, data): (Path<String>, Data<AppState>)) -> ApiResult {
  if action.as_str() == "suspend" {
    cancel_pending_suspend();
  } else {
    run(&data.tauri, "shutdown", &["-c"]).await?;
  }

  println!("Command {action} cancelled successfully!");
  Ok(HttpResponse::Ok().finish())
}

#[derive(Debug, Serialize)]
struct SystemSchedule {
  action: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  date: Option<String>,
}

#[get("/schedules")]
async fn schedules(data: Data<AppState>) -> ApiResult {
  Ok(HttpResponse::Ok().json(read_schedules(&data.tauri).await?))
}

async fn read_schedules(tauri: &AppHandle) -> Result<Vec<SystemSchedule>, ApiError> {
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

#[derive(Deserialize, Serialize)]
struct GlobalVolume {
  value: u8,
}

#[get("/volume")]
async fn get_volume(data: Data<AppState>) -> ApiResult {
  let text = run(&data.tauri, "amixer", &["sget", "Master"]).await?;
  let value = regex_captures!(r#"\[(\d+)%\]"#, &text)
    .and_then(|(_, value)| value.parse().ok())
    .ok_or_else(|| ApiError::Internal("Unexpected amixer output".into()))?;

  Ok(HttpResponse::Ok().json(GlobalVolume { value }))
}

#[post("/volume")]
async fn change_volume((payload, data): (Json<GlobalVolume>, Data<AppState>)) -> ApiResult {
  run(&data.tauri, "amixer", &["sset", "Master", &format!("{}%", payload.value)]).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct SwitchDisplaySource {
  source: String,
}

#[derive(Debug)]
struct Monitor {
  name: String,
  bus: u32,
}

#[post("/display/source/switch")]
async fn switch_display_source(
  (payload, data): (Json<SwitchDisplaySource>, Data<AppState>),
) -> ApiResult {
  let shell = data.tauri.shell();
  // Find the bus number of the display we want to change the source input
  let monitors =
    shell.command("ddcutil").args(["detect", "--brief"]).output().await.and_then(|output| {
      let text = String::from_utf8_lossy(&output.stdout);
      let mut items = Vec::new();
      let mut current_bus = 0;
      let mut current_name = String::new();

      for line in text.lines() {
        let line = line.trim();

        if line.starts_with("Display") && (!current_name.is_empty() || current_bus != 0) {
          return Err(tauri_plugin_shell::Error::Io(std::io::Error::other(
            "Could not parse ddcutil detect output",
          )));
        }

        if line.starts_with("I2C bus:") {
          if let Some(pos) = line.find("/dev/i2c-") {
            let num_str = &line[pos + "/dev/i2c-".len()..];
            if let Ok(num) = num_str.parse::<u32>() {
              current_bus = num;
            }
          }
        }

        if line.starts_with("Monitor:") {
          current_name = line.trim_start_matches("Monitor:").trim().to_string();
          items.push(Monitor { name: current_name.clone(), bus: current_bus });
          current_name = "".into();
          current_bus = 0;
        }
      }

      Ok(items)
    })?;

  let bus = monitors.iter().find(|m| m.name.contains("DELL")).map(|m| m.bus);
  let bus = bus.ok_or_else(|| ApiError::NotFound("Monitor not found".into()))?;

  run(&data.tauri, "ddcutil", &["-b", &bus.to_string(), "setvcp", "0x60", &payload.source]).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct Brightness {
  value: u8,
}

#[post("/display/brightness")]
async fn change_display_brightness(
  (payload, data): (Json<Brightness>, Data<AppState>),
) -> ApiResult {
  let shell = data.tauri.shell();
  // Find the bus number of the display we want to change the source input
  let monitors =
    shell.command("ddcutil").args(["detect", "--brief"]).output().await.and_then(|output| {
      let text = String::from_utf8_lossy(&output.stdout);
      let mut items = Vec::new();
      let mut current_bus = 0;
      let mut current_name = String::new();

      for line in text.lines() {
        let line = line.trim();

        if line.starts_with("Display") && (!current_name.is_empty() || current_bus != 0) {
          return Err(tauri_plugin_shell::Error::Io(std::io::Error::other(
            "Could not parse ddcutil detect output",
          )));
        }

        if line.starts_with("I2C bus:") {
          if let Some(pos) = line.find("/dev/i2c-") {
            let num_str = &line[pos + "/dev/i2c-".len()..];
            if let Ok(num) = num_str.parse::<u32>() {
              current_bus = num;
            }
          }
        }

        if line.starts_with("Monitor:") {
          current_name = line.trim_start_matches("Monitor:").trim().to_string();
          items.push(Monitor { name: current_name.clone(), bus: current_bus });
          current_name = "".into();
          current_bus = 0;
        }
      }

      Ok(items)
    })?;

  let mut last_error = None;

  for monitor in &monitors {
    let result = shell
      .command("ddcutil")
      .args(["-b", &monitor.bus.to_string(), "setvcp", "10", &payload.value.to_string()])
      .output()
      .await;

    if let Err(err) = result {
      last_error = Some(err);
      break;
    }
  }

  match last_error {
    None => Ok(HttpResponse::Ok().finish()),
    Some(err) => Err(err.into()),
  }
}
