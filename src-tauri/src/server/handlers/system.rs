use std::{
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

static ABORT_HANDLES: LazyLock<Mutex<Vec<AbortHandle>>> = LazyLock::new(|| Mutex::new(Vec::new()));

fn abort_all_handles() {
    ABORT_HANDLES
        .lock()
        .expect("Failed to lock ABORT_HANDLES to abort all handles")
        .retain(|handle| {
            handle.abort();
            println!("Suspend command aborted successfully!");
            false
        });
}

#[post("/{action:poweroff|reboot|suspend}")]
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
            args: vec!["--poweroff", &delay_arg],
        },
        "reboot" => Command {
            name: "shutdown",
            args: vec!["--reboot", &delay_arg],
        },
        "suspend" => Command {
            name: "systemctl",
            args: vec!["suspend"],
        },
        _ => return HttpResponse::BadRequest().finish(),
    };

    let output_future = shell.command(command.name).args(command.args).output();

    if delay > 0 && action == "suspend" {
        let handle = tokio::spawn(async move {
            println!(
                "Waiting {} minutes before executing delayed {action} command...",
                delay
            );

            tokio::time::sleep(Duration::from_secs((delay as u64) * 60)).await;

            let output = output_future.await;

            match output {
                Ok(_) => println!(
                    "Delayed {} executed successfully after {} minutes!",
                    action, delay
                ),
                Err(err) => eprintln!("Failed to execute delayed {action} command: {err}"),
            }
        });

        abort_all_handles();

        ABORT_HANDLES
            .lock()
            .expect("Failed to lock ABORT_HANDLES to add a new handle")
            .push(handle.abort_handle());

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

#[get("/{action:poweroff|reboot|suspend}/cancel")]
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
            let code = output
                .status
                .code()
                .expect("Failed to get code from shutdown --show output");

            if code == 0 {
                let output_text = String::from_utf8(output.stderr)
                    .expect("Failed to convert shutdown --show output to string");

                // When system suspends and starts again, the 'show' option returns:
                // "suspend scheduled for (null), use 'shutdown -c' to cancel."
                if output_text.contains("suspend") {
                    // Cancel pending shutdown action to reset the 'show' output
                    shell
                        .command("shutdown")
                        .arg("-c")
                        .output()
                        .await
                        .expect("Failed to cancel shutdown");

                    return HttpResponse::Ok().json([] as [SystemSchedule; 0]);
                }

                let (_, action, date) = regex_captures!(
                    r#"(\w+)\s.+(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}).+"#,
                    &output_text
                )
                .expect("Failed to extract action and date from shutdown --show output");

                HttpResponse::Ok().json([SystemSchedule {
                    action: match action {
                        "Reboot" => String::from("reboot"),
                        _ => String::from("poweroff"),
                    },
                    date: Some(date.to_string()),
                }])
            } else {
                if ABORT_HANDLES
                    .lock()
                    .expect("Failed to lock ABORT_HANDLES to get its length")
                    .len()
                    > 0
                {
                    return HttpResponse::Ok().json([SystemSchedule {
                        action: String::from("suspend"),
                        date: None,
                    }]);
                };

                HttpResponse::Ok().json([] as [SystemSchedule; 0])
            }
        }
        Err(err) => HttpResponse::InternalServerError().json(err),
    }
}
