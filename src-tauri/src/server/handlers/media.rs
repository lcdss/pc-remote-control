use actix_web::{get, web, HttpResponse};
use tauri_plugin_shell::ShellExt;

use crate::server::AppState;

#[get("/media/play-pause")]
async fn play_pause(data: web::Data<AppState>) -> HttpResponse {
    let app_handle = data.app_handle.lock().await;
    let shell = app_handle.shell();
    let output = shell
        .command("playerctl")
        .args(["-a", "play-pause"])
        .output()
        .await;

    match output {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::InternalServerError().finish(),
    }
}

#[get("/media/track/{action:next|previous}")]
async fn track((action, data): (web::Path<String>, web::Data<AppState>)) -> HttpResponse {
    let app_handle = data.app_handle.lock().await;
    let shell = app_handle.shell();
    let output = shell
        .command("playerctl")
        .args(["-a", action.as_str()])
        .output()
        .await;

    match output {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::InternalServerError().finish(),
    }
}

#[get("/media/volume/{volume}")]
async fn volume((volume, data): (web::Path<u32>, web::Data<AppState>)) -> HttpResponse {
    let app_handle = data.app_handle.lock().await;
    let shell = app_handle.shell();
    let output = shell
        .command("playerctl")
        .args(["-a", "volume", volume.to_string().as_str()])
        .output()
        .await;

    match output {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::InternalServerError().finish(),
    }
}
