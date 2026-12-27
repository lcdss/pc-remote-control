use std::{
  io,
  sync::{LazyLock, Mutex},
  time::Duration,
};

use actix_web::{
  get, post,
  web::{Data, Json, Path},
  HttpResponse,
};
use lazy_regex::regex_captures;
use serde::{Deserialize, Serialize};
use tauri_plugin_shell::ShellExt;
use tokio::task::AbortHandle;

use crate::server::AppState;

#[derive(Deserialize)]
struct ExecuteCommandPayload {
  delay: u32,
}

struct Command<'a> {
  name: &'a str,
  args: Vec<&'a str>,
}

static SUSPEND_ABORT_HANDLE: LazyLock<Mutex<Option<AbortHandle>>> =
  LazyLock::new(|| Mutex::new(None));

#[post("/state/{action:poweroff|reboot|suspend}")]
async fn execute_command(
  (action, payload, data): (Path<String>, Json<ExecuteCommandPayload>, Data<AppState>),
) -> HttpResponse {
  let shell = data.tauri.shell();
  let action = action.to_string();
  let delay = payload.delay;
  let delay_arg = format!("+{}", delay);

  let command = match action.as_str() {
    "poweroff" => Command { name: "shutdown", args: vec!["--poweroff", &delay_arg] },
    "reboot" => Command { name: "shutdown", args: vec!["--reboot", &delay_arg] },
    "suspend" => Command { name: "systemctl", args: vec!["suspend", "--force"] },
    _ => return HttpResponse::BadRequest().finish(),
  };

  let output_future = shell.command(command.name).args(command.args).output();

  if delay > 0 && action == "suspend" {
    let handle = tokio::spawn(async move {
      println!("Waiting {} minutes before executing delayed {action} command...", delay);

      tokio::time::sleep(Duration::from_secs((delay as u64) * 60)).await;

      let output = output_future.await;

      match output {
        Ok(_) => println!("Delayed {} executed successfully after {} minutes!", action, delay),
        Err(err) => eprintln!("Failed to execute delayed {action} command: {err}"),
      }

      let mut abort_handle = SUSPEND_ABORT_HANDLE
        .lock()
        .expect("Failed to lock SUSPEND_ABORT_HANDLE to untrack the handle");

      *abort_handle = None;
    });

    // Keep track of the abort handle so that we can know there's a pending suspend command and
    // abort it if needed
    let mut abort_handle =
      SUSPEND_ABORT_HANDLE.lock().expect("Failed to lock SUSPEND_ABORT_HANDLE to add a new handle");

    if abort_handle.is_some() && !abort_handle.as_ref().unwrap().is_finished() {
      abort_handle.as_ref().unwrap().abort();
    }

    abort_handle.replace(handle.abort_handle());

    return HttpResponse::Ok().finish();
  }

  match output_future.await {
    Ok(_) => {
      println!("{action} command executed successfully!");
      HttpResponse::Ok().finish()
    }
    Err(err) => {
      eprintln!("Failed to execute {action} command: {err}");
      HttpResponse::InternalServerError().finish()
    }
  }
}

#[get("/state/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel_command((action, data): (Path<String>, Data<AppState>)) -> HttpResponse {
  let shell = data.tauri.shell();
  let action = action.to_string();

  match action.as_str() {
    "suspend" => {
      let mut abort_handle =
        SUSPEND_ABORT_HANDLE.lock().expect("Failed to lock SUSPEND_ABORT_HANDLE");

      if abort_handle.is_some() && !abort_handle.as_ref().unwrap().is_finished() {
        abort_handle.as_ref().unwrap().abort();
      }

      *abort_handle = None;

      println!("Command suspend cancelled successfully!");
      HttpResponse::Ok().finish()
    }
    _ => match shell.command("shutdown").arg("-c").output().await {
      Ok(_) => {
        println!("Command {action} cancelled successfully!");
        HttpResponse::Ok().finish()
      }
      Err(err) => {
        eprintln!("Failed to cancel {action} command: {err}");
        HttpResponse::InternalServerError().finish()
      }
    },
  }
}

#[derive(Debug, Serialize)]
struct SystemSchedule {
  action: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  date: Option<String>,
}

#[get("/schedules")]
async fn schedules(data: Data<AppState>) -> HttpResponse {
  let shell = data.tauri.shell();
  let output = shell.command("shutdown").arg("--show").output().await;

  match output {
    Ok(output) => {
      let code = output.status.code().expect("Failed to get code from shutdown --show output");

      if code == 0 {
        let output_text = String::from_utf8(output.stderr)
          .expect("Failed to convert shutdown --show output to string");

        // When system suspends and starts again, the 'show' option returns:
        // "suspend scheduled for (null), use 'shutdown -c' to cancel."
        if output_text.contains("suspend") {
          // Cancel pending shutdown action to reset the 'show' output
          shell.command("shutdown").arg("-c").output().await.expect("Failed to cancel shutdown");

          return HttpResponse::Ok().json([] as [SystemSchedule; 0]);
        }

        let (_, action, date) =
          regex_captures!(r#"(\w+)\s.+(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}).+"#, &output_text)
            .expect("Failed to extract action and date from shutdown --show output");

        HttpResponse::Ok().json([SystemSchedule {
          action: match action {
            "Reboot" => String::from("reboot"),
            _ => String::from("poweroff"),
          },
          date: Some(date.to_string()),
        }])
      } else {
        if SUSPEND_ABORT_HANDLE.lock().expect("Failed to lock SUSPEND_ABORT_HANDLE").is_some() {
          return HttpResponse::Ok()
            .json([SystemSchedule { action: String::from("suspend"), date: None }]);
        };

        HttpResponse::Ok().json([] as [SystemSchedule; 0])
      }
    }
    Err(err) => HttpResponse::InternalServerError().json(err),
  }
}

#[derive(Deserialize, Serialize)]
struct GlobalVolume {
  value: u8,
}

#[get("/volume")]
async fn get_volume(data: Data<AppState>) -> HttpResponse {
  let shell = data.tauri.shell();
  let result = shell.command("amixer").args(["sget", "Master"]).output().await.and_then(|output| {
    if output.status.success() {
      let text = String::from_utf8(output.stdout).unwrap();
      let (_, value) = regex_captures!(r#"\[(\d+)%\]"#, &text).unwrap();

      Ok(value.parse::<u8>().unwrap())
    } else {
      let message = String::from_utf8(output.stderr).unwrap();

      Err(tauri_plugin_shell::Error::Io(std::io::Error::other(message)))
    }
  });

  match result {
    Ok(value) => HttpResponse::Ok().json(GlobalVolume { value }),
    Err(err) => HttpResponse::InternalServerError().body(err.to_string()),
  }
}

#[post("/volume")]
async fn change_volume((payload, data): (Json<GlobalVolume>, Data<AppState>)) -> HttpResponse {
  let shell = data.tauri.shell();
  let result = shell
    .command("amixer")
    .args(["sset", "Master", &format!("{}%", payload.value)])
    .output()
    .await
    .and_then(|output| {
      if output.status.success() {
        Ok(())
      } else {
        let message = String::from_utf8(output.stderr).unwrap();
        Err(io::Error::other(message).into())
      }
    });

  match result {
    Ok(_) => HttpResponse::Ok().finish(),
    Err(err) => HttpResponse::InternalServerError().body(err.to_string()),
  }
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
) -> HttpResponse {
  let shell = data.tauri.shell();
  // Find the bus number of the display we want to change the source input
  let monitors = shell
    .command("ddcutil")
    .args(["detect", "--brief"])
    .output()
    .await
    .and_then(|output| {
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
          current_name = line.strip_prefix("Monitor:").unwrap().trim().to_string();
          items.push(Monitor { name: current_name.clone(), bus: current_bus });
          current_name = "".into();
          current_bus = 0;
        }
      }

      Ok(items)
    })
    .unwrap();

  let bus = monitors.iter().find(|m| m.name.contains("DELL")).map(|m| m.bus).unwrap();

  let result = shell
    .command("ddcutil")
    .args(["-b", bus.to_string().as_str(), "setvcp", "0x60", payload.source.as_str()])
    .output()
    .await
    .and_then(|output| {
      if output.status.success() {
        Ok(())
      } else {
        let message = String::from_utf8(output.stderr).unwrap();
        Err(tauri_plugin_shell::Error::Io(std::io::Error::other(message)))
      }
    });

  match result {
    Ok(_) => HttpResponse::Ok().finish(),
    Err(err) => HttpResponse::InternalServerError().body(err.to_string()),
  }
}

#[derive(Deserialize)]
struct Brightness {
  value: u8,
}

#[post("/display/brightness")]
async fn change_display_brightness(
  (payload, data): (Json<Brightness>, Data<AppState>),
) -> HttpResponse {
  let shell = data.tauri.shell();
  // Find the bus number of the display we want to change the source input
  let monitors = shell
    .command("ddcutil")
    .args(["detect", "--brief"])
    .output()
    .await
    .and_then(|output| {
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
          current_name = line.strip_prefix("Monitor:").unwrap().trim().to_string();
          items.push(Monitor { name: current_name.clone(), bus: current_bus });
          current_name = "".into();
          current_bus = 0;
        }
      }

      Ok(items)
    })
    .unwrap();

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
    None => HttpResponse::Ok().finish(),
    Some(err) => HttpResponse::InternalServerError().body(err.to_string()),
  }
}
