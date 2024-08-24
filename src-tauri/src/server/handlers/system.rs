use std::{
    sync::{LazyLock, Mutex},
    time::Duration,
};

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

struct Command<'a> {
    name: &'a str,
    args: Vec<String>,
}

static ABORT_HANDLES: LazyLock<Mutex<Vec<AbortHandle>>> = LazyLock::new(|| Mutex::new(Vec::new()));

#[post("/system/{action:poweroff|reboot|suspend}")]
async fn state(
    (action, payload, data): (Path<String>, Json<StatePayload>, Data<AppState>),
) -> HttpResponse {
    let shell = data.tauri.shell();
    let action_name: String = action.to_string();
    let delay_arg = format!("+{}", payload.delay);

    let command = match action_name.as_str() {
        "poweroff" => Command {
            name: "shutdown",
            args: Vec::from(["--poweroff".to_string(), delay_arg]),
        },
        "reboot" => Command {
            name: "shutdown",
            args: Vec::from(["--reboot".to_string(), delay_arg]),
        },
        "suspend" => Command {
            name: "systemctl",
            args: Vec::from(["suspend".to_string()]),
        },
        _ => return HttpResponse::BadRequest().finish(),
    };

    let output_future = shell.command(command.name).args(command.args).output();

    if payload.delay > 0 && action_name == "suspend" {
        let handle = tokio::spawn(async move {
            println!(
                "Waiting {} seconds before executing delayed {action_name} command...",
                payload.delay
            );

            tokio::time::sleep(Duration::from_secs(u64::from(payload.delay))).await;

            let output = output_future.await;

            match output {
                Ok(_) => println!(
                    "Delayed {} executed successfully after {} seconds!",
                    action_name, payload.delay
                ),
                Err(_) => eprintln!("Failed to execute delayed {action_name} command."),
            }
        });

        ABORT_HANDLES.lock().unwrap().push(handle.abort_handle());

        return HttpResponse::Ok().finish();
    }

    match output_future.await {
        Ok(_) => {
            println!("{action_name} command executed successfully!");
            HttpResponse::Ok().finish()
        }
        Err(_) => {
            eprintln!("Failed to execute {action_name} command.");
            HttpResponse::InternalServerError().finish()
        }
    }
}

#[get("/system/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel((action, data): (Path<String>, Data<AppState>)) -> HttpResponse {
    let shell = data.tauri.shell();
    let action_name = action.to_string();

    match action_name.as_str() {
        "suspend" => {
            ABORT_HANDLES.lock().unwrap().retain(|handle| {
                handle.abort();
                println!("Suspend command aborted successfully!");
                false
            });

            HttpResponse::Ok().finish()
        }
        _ => match shell.command("shutdown").arg("-c").output().await {
            Ok(_) => {
                println!("Command {action_name} cancelled successfully!");
                HttpResponse::Ok().finish()
            }
            Err(_) => {
                eprintln!("Failed to cancel {action_name} command.");
                HttpResponse::InternalServerError().finish()
            }
        },
    }
}
