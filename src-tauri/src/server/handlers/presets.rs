use actix_web::{
  delete, post, put,
  web::{Data, Json, Path},
  HttpResponse,
};

use crate::server::{error::ApiError, live::Live, settings::PresetContent};

type ApiResult = Result<HttpResponse, ApiError>;

#[post("")]
async fn create((content, live): (Json<PresetContent>, Data<Live>)) -> ApiResult {
  live.create_preset(content.into_inner())?;

  Ok(HttpResponse::Created().finish())
}

#[put("/{id}")]
async fn replace(
  (id, content, live): (Path<String>, Json<PresetContent>, Data<Live>),
) -> ApiResult {
  live.replace_preset(&id, content.into_inner())?;

  Ok(HttpResponse::Ok().finish())
}

#[delete("/{id}")]
async fn remove((id, live): (Path<String>, Data<Live>)) -> ApiResult {
  live.remove_preset(&id)?;

  Ok(HttpResponse::Ok().finish())
}

#[post("/{id}/apply")]
async fn apply((id, live): (Path<String>, Data<Live>)) -> ApiResult {
  live.apply_preset(&id).await?;

  Ok(HttpResponse::Ok().finish())
}
