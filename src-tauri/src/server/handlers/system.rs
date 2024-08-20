use std::time::Duration;

use actix_web::{
    get, post,
    web::{Data, Json, Path},
    HttpResponse,
};
use serde::Deserialize;
use tauri_plugin_shell::ShellExt;
use tokio::task::AbortHandle;

use crate::server::AppState;

#[derive(Deserialize)]
struct StatePayload {
    delay: u32,
}

struct Command {
    name: &'static str,
    args: Vec<String>,
}

static mut ABORT_HANDLES: Vec<AbortHandle> = Vec::new();

#[post("/system/{action:poweroff|reboot|suspend}")]
async fn state(
    (action, payload, data): (Path<String>, Json<StatePayload>, Data<AppState>),
) -> HttpResponse {
    let app_handle = data.app_handle.lock().await;
    let shell = app_handle.shell();
    let action_name = action.parse::<String>().unwrap_or("suspend".to_string());
    let delay_arg = format!("+{}", payload.delay);

    println!("{action_name} {delay_arg}");

    let command = match action_name.as_str() {
        "poweroff" => Command {
            name: "shutdown",
            args: Vec::from(["--poweroff".to_string(), delay_arg]),
        },
        "reboot" => Command {
            name: "shutdown",
            args: Vec::from(["--reboot".to_string(), delay_arg]),
        },
        _ => Command {
            name: "systemctl",
            args: Vec::from(["suspend".to_string()]),
        },
    };

    let output_future = shell.command(command.name).args(command.args).output();

    if payload.delay > 0 {
        let handle = tokio::spawn(async move {
            if action_name == "suspend" {
                tokio::time::sleep(Duration::from_secs(u64::from(payload.delay))).await;
            }

            let output = output_future.await;

            match output {
                Ok(_) => println!("Delayed command executed successfully!"),
                Err(_) => println!("Failed to execute delayed command."),
            }
        });

        unsafe {
            ABORT_HANDLES.push(handle.abort_handle());
        }

        HttpResponse::Ok().finish()
    } else {
        let output = output_future.await;

        match output {
            Ok(_) => HttpResponse::Ok().finish(),
            Err(_) => HttpResponse::InternalServerError().finish(),
        }
    }
}

#[get("/system/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel((action, data): (Path<String>, Data<AppState>)) -> HttpResponse {
    let app_handle = data.app_handle.lock().await;
    let shell = app_handle.shell();
    let action_name = action.parse::<String>().unwrap_or("suspend".to_string());
    let response;

    match action_name.as_str() {
        "suspend" => {
            unsafe {
                ABORT_HANDLES.retain(|handle| {
                    handle.abort();
                    false
                });
            }

            response = HttpResponse::Ok().finish();
        }
        _ => {
            match shell.command("shutdown").arg("-c").output().await {
                Ok(_) => response = HttpResponse::Ok().finish(),
                Err(_) => response = HttpResponse::InternalServerError().finish(),
            };
        }
    };

    response
}
