mod after_track;
pub mod auth;
mod command;
mod cover_art;
mod devices;
mod error;
mod handlers;
mod live;
mod monitors;
pub mod network;
pub mod settings;

use std::{any::Any, io::Result, sync::Arc, thread, time::Duration};

use actix_cors::Cors;
use actix_web::{
  http::header,
  middleware::from_fn,
  rt::net::TcpStream,
  web::{self, ServiceConfig},
  App, HttpResponse, HttpServer,
};
use socket2::SockRef;
use tauri::AppHandle;

use crate::discovery;
pub use crate::discovery::PORT;

use auth::{require_key, Auth};
use handlers::{media_player, presets, system};
use live::Live;
use settings::Settings;

struct AppState {
  tauri: AppHandle,
}

/// How long a device that lost its network still counts as connected.
const UNACKNOWLEDGED_TIMEOUT: Duration = Duration::from_secs(20);

pub async fn init(tauri: AppHandle, auth: Arc<Auth>, settings: Settings) -> Result<()> {
  let live = web::Data::from(Live::start(tauri.clone(), settings));
  let app_data = web::Data::new(AppState { tauri });
  let discovery_auth = auth.clone();
  let auth = web::Data::from(auth);

  thread::spawn(move || {
    if let Err(err) = discovery::answer_devices(|| discovery_auth.key()) {
      eprintln!("Devices won't find this PC if its address changes: {err}");
    }
  });

  let http_server = HttpServer::new(move || {
    App::new()
      .app_data(app_data.clone())
      .app_data(auth.clone())
      .app_data(live.clone())
      .wrap(cors())
      .configure(routes)
  })
  // Otherwise a closed app stays connected until the next write to it fails
  .h1_allow_half_closed(false)
  .on_connect(|connection, _| drop_when_unreachable(connection))
  .bind(("0.0.0.0", PORT))
  .expect("failed to bind address")
  // Handling SIGTERM here would stop the server and leave the app running without it
  .disable_signals()
  .run();

  println!("Server started at http://0.0.0.0:{PORT}");

  http_server.await
}

fn drop_when_unreachable(connection: &dyn Any) {
  let Some(stream) = connection.downcast_ref::<TcpStream>() else {
    return;
  };

  if let Err(err) = SockRef::from(stream).set_tcp_user_timeout(Some(UNACKNOWLEDGED_TIMEOUT)) {
    eprintln!("A device that loses its network will stay listed for longer: {err}");
  }
}

fn cors() -> Cors {
  Cors::default()
    .allowed_origin_fn(|value, _| {
      [
        "http://localhost:1420",  // Browser and Linux dev builds
        "http://tauri.localhost", // Android dev, debug and release builds; Linux debug build
        "tauri://localhost",      // Linux release build
      ]
      .iter()
      .any(|origin| value == origin)
    })
    .allowed_methods(["GET", "POST", "PUT", "DELETE"])
    .allowed_headers([header::ACCEPT, header::AUTHORIZATION, header::CONTENT_TYPE])
    .max_age(3600)
}

fn routes(config: &mut ServiceConfig) {
  config
    .route("/", web::get().to(HttpResponse::Ok))
    .service(handlers::pairing::pair)
    .service(web::scope("/events").wrap(from_fn(require_key)).service(handlers::events::events))
    .service(
      web::scope("/monitors")
        .wrap(from_fn(require_key))
        .service(handlers::monitors::change)
        .service(handlers::monitors::rename_input),
    )
    .service(
      web::scope("/presets")
        .wrap(from_fn(require_key))
        .service(presets::create)
        .service(presets::replace)
        .service(presets::remove)
        .service(presets::apply),
    )
    .service(
      web::scope("/system")
        .wrap(from_fn(require_key))
        .service(system::execute_command)
        .service(system::execute_after_track)
        .service(system::cancel_command)
        .service(system::lock)
        .service(system::change_volume)
        .service(system::mute)
        .service(system::change_output),
    )
    .service(
      web::scope("/media-players")
        .wrap(from_fn(require_key))
        .service(media_player::show_cover_art)
        .service(media_player::execute_action),
    );
}

#[cfg(test)]
mod tests {
  use actix_web::{
    body::MessageBody,
    dev::ServiceResponse,
    http::{Method, StatusCode},
    test::{call_service, init_service, TestRequest},
  };

  use super::{auth::tests::test_auth, *};

  // Unrouted, so a request that passes the key check does nothing and answers 404
  const PROTECTED: &str = "/system/unrouted";
  const ORIGIN: &str = "http://tauri.localhost";

  async fn send(auth: &Arc<Auth>, request: TestRequest) -> ServiceResponse<impl MessageBody> {
    let auth = web::Data::from(auth.clone());
    let app = init_service(App::new().app_data(auth).wrap(cors()).configure(routes)).await;

    call_service(&app, request.insert_header((header::ORIGIN, ORIGIN)).to_request()).await
  }

  async fn status(auth: &Arc<Auth>, request: TestRequest) -> StatusCode {
    send(auth, request).await.status()
  }

  fn with_key(key: &str) -> TestRequest {
    TestRequest::get()
      .uri(PROTECTED)
      .insert_header((header::AUTHORIZATION, format!("Bearer {key}")))
  }

  #[actix_web::test]
  async fn protected_routes_need_the_current_key() {
    let auth = Arc::new(test_auth("routes"));
    let key = auth.key();

    assert_eq!(status(&auth, TestRequest::get().uri(PROTECTED)).await, StatusCode::UNAUTHORIZED);
    assert_eq!(status(&auth, TestRequest::get().uri("/events")).await, StatusCode::UNAUTHORIZED);
    assert_eq!(status(&auth, with_key(&key)).await, StatusCode::NOT_FOUND);

    auth.reset().unwrap();

    assert_eq!(status(&auth, with_key(&key)).await, StatusCode::UNAUTHORIZED);
  }

  #[actix_web::test]
  async fn rejection_is_readable_by_the_app() {
    let auth = Arc::new(test_auth("cors"));
    let response = send(&auth, TestRequest::get().uri(PROTECTED)).await;

    assert!(response.headers().contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));
  }

  #[actix_web::test]
  async fn preflight_passes_without_a_key() {
    let request = TestRequest::default()
      .method(Method::OPTIONS)
      .uri(PROTECTED)
      .insert_header((header::ACCESS_CONTROL_REQUEST_METHOD, "GET"))
      .insert_header((header::ACCESS_CONTROL_REQUEST_HEADERS, "authorization"));

    assert_eq!(status(&Arc::new(test_auth("preflight")), request).await, StatusCode::OK);
  }
}
