use std::fmt::{Display, Formatter, Result};

use actix_web::{http::StatusCode, HttpResponse, ResponseError};
use mpris::{DBusError, FindingError};

#[derive(Debug)]
pub enum ApiError {
  BadRequest(String),
  Unauthorized,
  NotFound(String),
  Internal(String),
}

impl Display for ApiError {
  fn fmt(&self, f: &mut Formatter<'_>) -> Result {
    match self {
      Self::Unauthorized => f.write_str("This device isn't paired"),
      Self::BadRequest(message) | Self::NotFound(message) | Self::Internal(message) => {
        f.write_str(message)
      }
    }
  }
}

impl ResponseError for ApiError {
  fn status_code(&self) -> StatusCode {
    match self {
      Self::BadRequest(_) => StatusCode::BAD_REQUEST,
      Self::Unauthorized => StatusCode::UNAUTHORIZED,
      Self::NotFound(_) => StatusCode::NOT_FOUND,
      Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
  }

  fn error_response(&self) -> HttpResponse {
    if matches!(self, Self::Internal(_)) {
      eprintln!("{self}");
    }

    HttpResponse::build(self.status_code()).body(self.to_string())
  }
}

impl From<tauri_plugin_shell::Error> for ApiError {
  fn from(error: tauri_plugin_shell::Error) -> Self {
    Self::Internal(error.to_string())
  }
}

impl From<std::io::Error> for ApiError {
  fn from(error: std::io::Error) -> Self {
    Self::Internal(error.to_string())
  }
}

impl From<DBusError> for ApiError {
  fn from(error: DBusError) -> Self {
    Self::Internal(error.to_string())
  }
}

impl From<FindingError> for ApiError {
  fn from(error: FindingError) -> Self {
    match error {
      FindingError::NoPlayerFound => Self::NotFound(error.to_string()),
      FindingError::DBusError(error) => error.into(),
    }
  }
}
