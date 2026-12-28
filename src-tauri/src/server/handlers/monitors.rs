use actix_web::{
  post,
  web::{Data, Json, Path},
  HttpResponse,
};

use crate::server::{error::ApiError, live::Live, monitors::MonitorChange};

#[post("/{id}")]
async fn change(
  (id, change, live): (Path<String>, Json<MonitorChange>, Data<Live>),
) -> Result<HttpResponse, ApiError> {
  live.change_monitor(&id, &change).await?;

  Ok(HttpResponse::Ok().finish())
}
