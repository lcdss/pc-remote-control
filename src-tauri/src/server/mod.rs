mod handlers;

use actix_cors::Cors;
use actix_web::{http::header, middleware, web, App, HttpResponse, HttpServer};
use std::io::Result;
use tauri::AppHandle;

struct AppState {
    tauri: AppHandle,
}

const PORT: u16 = 1111;

#[actix_web::main]
pub async fn init(tauri: AppHandle) -> Result<()> {
    let app_data = web::Data::new(AppState { tauri });

    let http_server = HttpServer::new(move || {
        let cors = Cors::default()
            .allow_any_origin()
            // .allowed_origin("http://localhost:1420")
            .allowed_methods(["GET", "POST"])
            .allowed_headers([header::ACCEPT, header::CONTENT_TYPE])
            .max_age(3600);

        App::new()
            .app_data(app_data.clone())
            .wrap(cors)
            .wrap(middleware::Logger::default())
            .route("/", web::get().to(HttpResponse::Ok))
            .service(
                web::scope("/system")
                    .service(handlers::system::execute_command)
                    .service(handlers::system::cancel_command)
                    .service(handlers::system::schedules),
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
