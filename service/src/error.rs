use std::fmt::{Display, Formatter, Result};

use axum::{
  http::StatusCode,
  response::{IntoResponse, Response},
};

#[derive(Debug)]
pub enum Error {
  BadRequest(String),
  Unauthorized,
  NotFound(String),
  /// A newer attempt of the same app already connected.
  Outdated,
  /// Too many wrong pairing codes in a short time.
  TooManyAttempts,
  Internal(String),
}

impl Error {
  pub fn internal(error: impl Display) -> Self {
    Self::Internal(error.to_string())
  }

  fn status(&self) -> StatusCode {
    match self {
      Self::BadRequest(_) => StatusCode::BAD_REQUEST,
      Self::Unauthorized => StatusCode::UNAUTHORIZED,
      Self::NotFound(_) => StatusCode::NOT_FOUND,
      Self::Outdated => StatusCode::CONFLICT,
      Self::TooManyAttempts => StatusCode::TOO_MANY_REQUESTS,
      Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
  }
}

impl Display for Error {
  fn fmt(&self, f: &mut Formatter<'_>) -> Result {
    match self {
      Self::Unauthorized => f.write_str("This device isn't paired"),
      Self::Outdated => f.write_str("A newer connection replaced this one"),
      Self::TooManyAttempts => f.write_str("Too many wrong codes"),
      Self::BadRequest(message) | Self::NotFound(message) | Self::Internal(message) => {
        f.write_str(message)
      }
    }
  }
}

impl IntoResponse for Error {
  fn into_response(self) -> Response {
    (self.status(), self.to_string()).into_response()
  }
}

impl From<std::io::Error> for Error {
  fn from(error: std::io::Error) -> Self {
    Self::internal(error)
  }
}
