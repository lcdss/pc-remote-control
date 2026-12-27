use std::time::Instant;

use actix_web::{
  post,
  web::{Data, Json},
  HttpResponse,
};
use serde::{Deserialize, Serialize};

use crate::server::{
  auth::Auth,
  error::ApiError,
  network::{wake_target, WakeTarget},
  AppState,
};

#[derive(Deserialize)]
struct PairPayload {
  code: String,
}

#[derive(Serialize)]
struct PairResponse {
  key: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  wake: Option<WakeTarget>,
}

#[post("/pair")]
async fn pair(
  (payload, auth, data): (Json<PairPayload>, Data<Auth>, Data<AppState>),
) -> Result<HttpResponse, ApiError> {
  let key = auth
    .redeem(&payload.code, Instant::now())
    .ok_or_else(|| ApiError::BadRequest("Wrong or expired code".into()))?;

  let wake = wake_target(&data.tauri)
    .await
    .inspect_err(|err| eprintln!("This device won't be able to turn the PC on: {err}"))
    .ok();

  Ok(HttpResponse::Ok().json(PairResponse { key, wake }))
}
