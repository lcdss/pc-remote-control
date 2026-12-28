use std::time::Duration;

use actix_web::{get, post, web, HttpResponse};
use mpris::{PlaybackStatus, PlayerFinder};
use serde::{Deserialize, Serialize};

use crate::server::error::ApiError;

#[derive(PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
  id: String,
  name: String,
  bus_name: String,
  title: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  url: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  art_url: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  artists: Option<Vec<String>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  length: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  position: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  volume: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  playback_rate: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  status: Option<String>,
  fullscreen: bool,
  can_play: bool,
  can_pause: bool,
  can_stop: bool,
  can_go_next: bool,
  can_go_previous: bool,
  can_set_fullscreen: bool,
  can_set_playback_rate: bool,
  can_raise: bool,
  can_control: bool,
  can_quit: bool,
  has_position: bool,
  has_volume: bool,
}

#[get("")]
async fn list() -> Result<HttpResponse, ApiError> {
  Ok(HttpResponse::Ok().json(read_players()?))
}

pub fn read_players() -> Result<Vec<Player>, ApiError> {
  let players = PlayerFinder::new()?.find_all()?;

  let data = players.iter().filter_map(|player| {
    let Ok(metadata) = player.get_metadata() else {
      return None;
    };

    Some(Player {
      id: player.identity().to_string(),
      name: player.unique_name().to_string(),
      bus_name: player.bus_name().to_string(),
      title: metadata.title().unwrap_or("").to_string(),
      url: metadata.url().map(|url| url.to_string()),
      art_url: metadata.art_url().map(|art_url| art_url.to_string()),
      artists: metadata
        .artists()
        .map(|artists| artists.iter().map(|artist| artist.to_string()).collect()),
      length: metadata.length().map(|length| length.as_secs()),
      position: player.checked_get_position().unwrap_or(None).map(|position| position.as_secs()),
      volume: player.checked_get_volume().unwrap_or(None).map(|value| value * 100.0),
      status: player.get_playback_status().map_or(None, |status| {
        Some(match status {
          PlaybackStatus::Playing => "playing".to_string(),
          PlaybackStatus::Paused => "paused".to_string(),
          PlaybackStatus::Stopped => "stopped".to_string(),
        })
      }),
      playback_rate: player.checked_get_playback_rate().unwrap_or(None),
      fullscreen: player.get_fullscreen().is_ok_and(|fullscreen| fullscreen.unwrap_or(false)),
      can_play: player.can_play().unwrap_or(false),
      can_pause: player.can_pause().unwrap_or(false),
      can_stop: player.can_stop().unwrap_or(false),
      can_go_next: player.can_go_next().unwrap_or(false),
      can_go_previous: player.can_go_previous().unwrap_or(false),
      can_set_fullscreen: player.can_set_fullscreen().unwrap_or(false),
      can_set_playback_rate: player.can_set_playback_rate().unwrap_or(false),
      can_raise: player.can_raise().unwrap_or(false),
      can_control: player.can_control().unwrap_or(false),
      can_quit: player.can_quit().unwrap_or(false),
      has_position: player.has_position().unwrap_or(false),
      has_volume: player.has_volume().unwrap_or(false),
    })
  });

  Ok(data.collect())
}

#[derive(Debug, Deserialize)]
struct ExecuteActionPayload {
  #[serde(default)]
  volume: Option<u32>,
  #[serde(default)]
  position: Option<u64>,
  #[serde(default)]
  rate: Option<f64>,
}

#[post(
  "/{id}/{action:play|pause|next|previous|quit|volume|fullscreen|position|raise|playback-rate}"
)]
async fn execute_action(
  (path, payload): (web::Path<(String, String)>, web::Json<ExecuteActionPayload>),
) -> Result<HttpResponse, ApiError> {
  let (id, action) = path.into_inner();
  let player = PlayerFinder::new()?.find_by_name(&id)?;
  let unsupported = || ApiError::BadRequest(format!("The player doesn't support {action}"));

  let result = match action.as_str() {
    "play" => player.checked_play(),
    "pause" => player.checked_pause(),
    "next" => player.checked_next(),
    "previous" => player.checked_previous(),
    "quit" => player.checked_quit(),
    "volume" => {
      let volume = required(payload.volume, "Volume")?;

      if volume > 100 {
        return Err(ApiError::BadRequest("Volume out of bounds".into()));
      }

      player.set_volume_checked(volume as f64 / 100.0)
    }
    "fullscreen" => {
      if !player.can_set_fullscreen().unwrap_or(false) {
        return Err(unsupported());
      }

      let fullscreen_enabled =
        player.get_fullscreen().is_ok_and(|fullscreen| fullscreen.unwrap_or(false));

      player.set_fullscreen(!fullscreen_enabled)
    }
    "position" => {
      let position = Duration::from_secs(required(payload.position, "Position")?);
      let metadata = player.get_metadata()?;
      let (Some(length), Some(track_id)) = (metadata.length(), metadata.track_id()) else {
        return Err(ApiError::BadRequest("The current track can't be seeked".into()));
      };

      if position > length {
        return Err(ApiError::BadRequest("Position out of bounds".into()));
      }

      player.checked_set_position(track_id, &position)
    }
    "raise" => {
      if !player.can_raise().unwrap_or(false) {
        return Err(unsupported());
      }

      player.checked_raise()
    }
    "playback-rate" => {
      let rate = required(payload.rate, "Playback rate")?;

      if !player.can_set_playback_rate().unwrap_or(false) {
        return Err(unsupported());
      }

      player.checked_set_playback_rate(rate)
    }
    _ => return Err(unsupported()),
  };

  result.map_err(|_| unsupported())?;

  Ok(HttpResponse::Ok().finish())
}

fn required<T>(value: Option<T>, name: &str) -> Result<T, ApiError> {
  value.ok_or_else(|| ApiError::BadRequest(format!("{name} not specified")))
}
