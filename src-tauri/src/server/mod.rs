mod handlers;

use actix_cors::Cors;
use actix_web::{middleware, web, App, HttpServer};
use std::io;
use tauri::AppHandle;

struct AppState {
    tauri: AppHandle,
}

#[actix_web::main]
pub async fn init(tauri: AppHandle) -> io::Result<()> {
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
            .service(handlers::system::state)
            .service(handlers::system::cancel)
            .service(handlers::media_player::all)
            .service(handlers::media_player::play)
            .service(handlers::media_player::pause)
            .service(handlers::media_player::quit)
            .service(handlers::media_player::next)
            .service(handlers::media_player::previous)
            .service(handlers::media_player::volume)
            .service(handlers::media_player::fullscreen)
    })
    .bind(("0.0.0.0", 1111))
    .expect("failed to bind address")
    .run();

    println!("Server started at http://0.0.0.0:1111");

    http_server.await
}
