use actix_web::{
  post, put,
  web::{Data, Json, Path},
  HttpResponse,
};
use serde::Deserialize;

use crate::server::{error::ApiError, live::Live, monitors::MonitorChange};

#[post("/{id}")]
async fn change(
  (id, change, live): (Path<String>, Json<MonitorChange>, Data<Live>),
) -> Result<HttpResponse, ApiError> {
  live.change_monitor(&id, &change).await?;

  Ok(HttpResponse::Ok().finish())
}

#[derive(Deserialize)]
struct InputName {
  name: String,
}

#[put("/{id}/inputs/{code}")]
async fn rename_input(
  (path, payload, live): (Path<(String, u8)>, Json<InputName>, Data<Live>),
) -> Result<HttpResponse, ApiError> {
  let (id, code) = path.into_inner();
  live.rename_input(&id, code, payload.name.trim()).await?;

  Ok(HttpResponse::Ok().finish())
}
