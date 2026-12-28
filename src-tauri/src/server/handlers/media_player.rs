use std::time::Duration;

use actix_web::{get, http::header, post, web, HttpResponse};
use mpris::{Metadata, PlaybackStatus, PlayerFinder};
use serde::{Deserialize, Serialize};

use crate::server::{
  cover_art::{self, Image},
  error::ApiError,
};

/// Repeats the last active player. Opening it fails while no player is running.
const PLAYERCTLD: &str = "org.mpris.MediaPlayer2.playerctld";

#[derive(Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
  id: String,
  /// Unique among the running players.
  pub name: String,
  bus_name: String,
  pub title: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub url: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  art_url: Option<String>,
  /// Changes with an image that has to be loaded from this server.
  #[serde(skip_serializing_if = "Option::is_none")]
  art_id: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  artists: Option<Vec<String>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub length: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub position: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  volume: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub playback_rate: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub status: Option<String>,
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

/// A running player by its unique name, without its state when it didn't answer.
pub type Reading = (String, Option<Player>);

pub fn read_players() -> Result<Vec<Reading>, ApiError> {
  let read = |player: mpris::Player| {
    let state = player.get_metadata().ok().map(|metadata| Player::read(&player, &metadata));

    (player.unique_name().to_owned(), state)
  };

  Ok(running_players()?.map(read).collect())
}

/// One player that fails to open doesn't hide the others.
fn running_players() -> Result<impl Iterator<Item = mpris::Player>, ApiError> {
  let players = PlayerFinder::new()?.iter_players()?;

  Ok(players.filter_map(Result::ok).filter(|player| player.bus_name() != PLAYERCTLD))
}

/// Several players can share a display name, but not a unique name.
fn find_player(unique_name: &str) -> Result<mpris::Player, ApiError> {
  running_players()?
    .find(|player| player.unique_name() == unique_name)
    .ok_or_else(|| ApiError::NotFound("Player not found".into()))
}

impl Player {
  fn read(player: &mpris::Player, metadata: &Metadata) -> Self {
    Self {
      id: player.identity().to_string(),
      name: player.unique_name().to_string(),
      bus_name: player.bus_name().to_string(),
      title: metadata.title().unwrap_or("").to_string(),
      url: metadata.url().map(|url| url.to_string()),
      art_url: metadata.art_url().filter(|url| cover_art::is_web(url)).map(str::to_owned),
      art_id: metadata.art_url().and_then(cover_art::local_id),
      artists: metadata
        .artists()
        .map(|artists| artists.iter().map(|artist| artist.to_string()).collect()),
      length: metadata.length().map(|length| length.as_secs()),
      position: player.checked_get_position().unwrap_or(None).map(|position| position.as_secs()),
      volume: player.checked_get_volume().unwrap_or(None).map(|value| (value * 100.0).round()),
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
    }
  }
}

/// Only the player says which file to read, never the request.
#[get("/{name}/art")]
async fn show_cover_art(name: web::Path<String>) -> Result<HttpResponse, ApiError> {
  let load = move || -> Result<Image, ApiError> {
    let metadata = find_player(&name)?.get_metadata()?;
    let url = metadata.art_url().ok_or_else(|| ApiError::NotFound("No cover art".into()))?;

    cover_art::load(url).map_err(|err| ApiError::NotFound(format!("No cover art: {err}")))
  };
  let image = web::block(load).await.map_err(|err| ApiError::Internal(err.to_string()))??;

  Ok(
    HttpResponse::Ok()
      .content_type(image.mime)
      .insert_header((header::CACHE_CONTROL, "no-store"))
      .insert_header((header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
      .body(image.bytes),
  )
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
  "/{name}/{action:play|pause|next|previous|quit|volume|fullscreen|position|raise|playback-rate}"
)]
async fn execute_action(
  (path, payload): (web::Path<(String, String)>, web::Json<ExecuteActionPayload>),
) -> Result<HttpResponse, ApiError> {
  let (name, action) = path.into_inner();
  let player = find_player(&name)?;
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
