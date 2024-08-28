mod handlers;

use actix_cors::Cors;
use actix_web::{middleware, web, App, HttpServer};
use std::io::Result;
use tauri::AppHandle;

struct AppState {
    tauri: AppHandle,
}

#[actix_web::main]
pub async fn init(tauri: AppHandle) -> Result<()> {
    let app_data = web::Data::new(AppState { tauri });

    let http_server = HttpServer::new(move || {
        let cors = Cors::default()
            .allow_any_origin()
            .allow_any_method()
            .allow_any_header()
            .max_age(3600);

        App::new()
            .app_data(app_data.clone())
            .wrap(cors)
            .wrap(middleware::Logger::default())
            .service(handlers::system::execute_command)
            .service(handlers::system::cancel_command)
            .service(handlers::system::schedules)
            .service(handlers::media_player::list)
            .service(handlers::media_player::execute_action)
    })
    .bind(("0.0.0.0", 1111))
    .expect("failed to bind address")
    .run();

    println!("Server started at http://0.0.0.0:1111");

    http_server.await
}
