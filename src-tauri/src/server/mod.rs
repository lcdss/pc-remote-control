mod handlers;

use actix_cors::Cors;
use actix_web::{middleware, web, App, HttpServer};
use std::io;
use tauri::{async_runtime::Mutex, AppHandle};

struct AppState {
    app_handle: Mutex<AppHandle>,
}

#[actix_web::main]
pub async fn init(app_handle: AppHandle) -> io::Result<()> {
    let app_data = web::Data::new(AppState {
        app_handle: Mutex::new(app_handle),
    });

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
            .service(handlers::media::play_pause)
            .service(handlers::media::track)
            .service(handlers::media::volume)
    })
    .bind(("0.0.0.0", 1111))
    .expect("failed to bind address")
    .run();

    println!("Server started at http://0.0.0.0:1111");

    http_server.await
}
