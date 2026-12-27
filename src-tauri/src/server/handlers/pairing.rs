use std::time::Instant;

use actix_web::{
  post,
  web::{Data, Json},
  HttpResponse,
};
use serde::{Deserialize, Serialize};

use crate::server::{auth::Auth, error::ApiError};

#[derive(Deserialize)]
struct PairPayload {
  code: String,
}

#[derive(Serialize)]
struct PairResponse {
  key: String,
}

#[post("/pair")]
async fn pair((payload, auth): (Json<PairPayload>, Data<Auth>)) -> Result<HttpResponse, ApiError> {
  let key = auth
    .redeem(&payload.code, Instant::now())
    .ok_or_else(|| ApiError::BadRequest("Wrong or expired code".into()))?;

  Ok(HttpResponse::Ok().json(PairResponse { key }))
}
