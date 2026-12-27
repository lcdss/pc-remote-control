mod command;
mod display;
mod error;
mod handlers;

use actix_cors::Cors;
use actix_web::{http::header, web, App, HttpResponse, HttpServer};
use std::io::Result;
use tauri::AppHandle;

struct AppState {
  tauri: AppHandle,
}

pub const PORT: u16 = 1111;

pub async fn init(tauri: AppHandle) -> Result<()> {
  let app_data = web::Data::new(AppState { tauri });

  let http_server = HttpServer::new(move || {
    let cors = Cors::default()
      .allowed_origin_fn(|value, _| {
        [
          "http://localhost:1420",  // Browser and Linux dev builds
          "http://tauri.localhost", // Android dev, debug and release builds; Linux debug build
          "tauri://localhost",      // Linux release build
        ]
        .iter()
        .any(|origin| value == origin)
      })
      .allowed_methods(["GET", "POST"])
      .allowed_headers([header::ACCEPT, header::CONTENT_TYPE])
      .max_age(3600);

    App::new()
      .app_data(app_data.clone())
      .wrap(cors)
      .route("/", web::get().to(HttpResponse::Ok))
      .service(
        web::scope("/system")
          .service(handlers::system::execute_command)
          .service(handlers::system::cancel_command)
          .service(handlers::system::schedules)
          .service(handlers::system::get_volume)
          .service(handlers::system::change_volume)
          .service(handlers::system::switch_display_source)
          .service(handlers::system::change_display_brightness),
      )
      .service(
        web::scope("/media-players")
          .service(handlers::media_player::list)
          .service(handlers::media_player::execute_action),
      )
  })
  .bind(("0.0.0.0", PORT))
  .expect("failed to bind address")
  .run();

  println!("Server started at http://0.0.0.0:{PORT}");

  http_server.await
}
