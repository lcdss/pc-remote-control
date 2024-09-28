use std::time::Duration;

use actix_web::{get, post, web, HttpResponse};
use mpris::{PlaybackStatus, PlayerFinder};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Player {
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
    playback_rate: Option<f64>,
    status: String,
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
async fn list() -> HttpResponse {
    let Ok(player_finder) = PlayerFinder::new() else {
        return HttpResponse::InternalServerError().body("Failed to create player finder");
    };

    let Ok(players) = player_finder.find_all() else {
        return HttpResponse::InternalServerError().body("Failed to find players");
    };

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
            position: player
                .checked_get_position()
                .unwrap_or(None)
                .map(|position| position.as_secs()),
            volume: player
                .checked_get_volume()
                .unwrap_or(None)
                .map(|value| value * 100.0),
            status: match player
                .get_playback_status()
                .expect("Failed to get playback status")
            {
                PlaybackStatus::Playing => String::from("playing"),
                PlaybackStatus::Paused => String::from("paused"),
                PlaybackStatus::Stopped => String::from("stopped"),
            },
            playback_rate: player.checked_get_playback_rate().unwrap_or(None),
            fullscreen: player
                .get_fullscreen()
                .map_or(false, |fullscreen| fullscreen.unwrap_or(false)),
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

    HttpResponse::Ok().json(data.collect::<Vec<Player>>())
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
) -> HttpResponse {
    let (id, action) = path.into_inner();
    let Ok(player_finder) = PlayerFinder::new() else {
        return HttpResponse::InternalServerError().body("Failed to create player finder");
    };
    let Ok(player) = player_finder.find_by_name(id.as_str()) else {
        return HttpResponse::InternalServerError().body(format!("Failed to find the player {id}"));
    };

    let result = match action.as_str() {
        "play" => player.checked_play(),
        "pause" => player.checked_pause(),
        "next" => player.checked_next(),
        "previous" => player.checked_previous(),
        "quit" => player.checked_quit(),
        "volume" => {
            if let Some(volume) = payload.volume {
                if !(0..=100).contains(&volume) {
                    return HttpResponse::BadRequest().body("Volume out of bounds");
                }

                player.set_volume_checked(volume as f64 / 100.0)
            } else {
                return HttpResponse::BadRequest().body("Volume not specified");
            }
        }
        "fullscreen" => {
            if player.can_set_fullscreen().unwrap_or(false) {
                let fullscreen_enabled = player
                    .get_fullscreen()
                    .map_or(false, |fullscreen| fullscreen.unwrap_or(false));

                player.set_fullscreen(!fullscreen_enabled)
            } else {
                return HttpResponse::BadRequest()
                    .body(format!("The player doesn't support {action}"));
            }
        }
        "position" => {
            if let Some(position) = payload.position {
                let Ok(metadata) = player.get_metadata() else {
                    return HttpResponse::InternalServerError()
                        .body(format!("Failed to get metadata of the player {id}"));
                };
                let length = metadata
                    .length()
                    .expect("Failed to get metadata length")
                    .as_secs();
                let track_id = metadata.track_id().expect("Failed to get track id");

                if !(0..=length).contains(&position) {
                    return HttpResponse::BadRequest().body("Position out of bounds");
                }

                player.checked_set_position(track_id, &Duration::from_secs(position))
            } else {
                return HttpResponse::BadRequest().body("Position not specified");
            }
        }
        "raise" => {
            if player.can_raise().unwrap_or(false) {
                player.checked_raise()
            } else {
                return HttpResponse::BadRequest()
                    .body(format!("The player doesn't support {action}"));
            }
        }
        "playback-rate" => {
            if let Some(rate) = payload.rate {
                if player.can_set_playback_rate().unwrap_or(false) {
                    player.checked_set_playback_rate(rate)
                } else {
                    return HttpResponse::BadRequest()
                        .body(format!("The player doesn't support {action}"));
                }
            } else {
                return HttpResponse::BadRequest().body("Playback rate not specified");
            }
        }
        _ => return HttpResponse::InternalServerError().finish(),
    };

    match result {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().body(format!("The player doesn't support {action}")),
    }
}
