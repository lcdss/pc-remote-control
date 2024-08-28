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
struct ExecuteCommandPayload {
    delay: u32,
}

struct Command<'a> {
    name: &'a str,
    args: [&'a str; 2],
}

static ABORT_HANDLES: LazyLock<Mutex<Vec<AbortHandle>>> = LazyLock::new(|| Mutex::new(Vec::new()));

fn abort_all_handles() {
    ABORT_HANDLES.lock().unwrap().retain(|handle| {
        handle.abort();
        println!("Suspend command aborted successfully!");
        false
    });
}

#[post("/system/{action:poweroff|reboot|suspend}")]
async fn execute_command(
    (action, payload, data): (Path<String>, Json<ExecuteCommandPayload>, Data<AppState>),
) -> HttpResponse {
    let shell = data.tauri.shell();
    let action = action.to_string();
    let delay = payload.delay;
    let delay_arg = format!("+{}", delay);

    let command = match action.as_str() {
        "poweroff" => Command {
            name: "shutdown",
            args: ["--poweroff", &delay_arg],
        },
        "reboot" => Command {
            name: "shutdown",
            args: ["--reboot", &delay_arg],
        },
        "suspend" => Command {
            name: "systemctl",
            args: ["suspend", ""],
        },
        _ => return HttpResponse::BadRequest().finish(),
    };

    let output_future = shell.command(command.name).args(command.args).output();

    if delay > 0 && action == "suspend" {
        let handle = tokio::spawn(async move {
            println!(
                "Waiting {} seconds before executing delayed {action} command...",
                delay
            );

            tokio::time::sleep(Duration::from_secs(delay.into())).await;

            let output = output_future.await;

            match output {
                Ok(_) => println!(
                    "Delayed {} executed successfully after {} seconds!",
                    action, delay
                ),
                Err(err) => eprintln!("Failed to execute delayed {action} command: {err}"),
            }
        });

        abort_all_handles();

        ABORT_HANDLES.lock().unwrap().push(handle.abort_handle());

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

#[get("/system/{action:poweroff|reboot|suspend}/cancel")]
async fn cancel_command((action, data): (Path<String>, Data<AppState>)) -> HttpResponse {
    let shell = data.tauri.shell();
    let action = action.to_string();

    match action.as_str() {
        "suspend" => {
            abort_all_handles();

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
