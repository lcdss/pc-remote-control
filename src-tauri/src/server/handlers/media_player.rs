use actix_web::{get, web, HttpResponse, Responder, Result};
use mpris::{PlaybackStatus, PlayerFinder};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Player {
    id: String,
    name: String,
    bus_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    volume: Option<f64>,
    status: String,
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
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    art_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    artists: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    length: Option<u64>,
}

#[get("/media-player")]
async fn all() -> Result<impl Responder> {
    let player_finder = PlayerFinder::new().unwrap();
    let players = player_finder.find_all().unwrap();

    let data = players.iter().map(|player| {
        let metadata = player.get_metadata().unwrap();

        Player {
            id: player.identity().to_string(),
            name: player.unique_name().to_string(),
            volume: player
                .checked_get_volume()
                .unwrap()
                .map(|value| value * 100.0),
            bus_name: player.bus_name().to_string(),
            status: match player.get_playback_status().unwrap() {
                PlaybackStatus::Playing => String::from("playing"),
                PlaybackStatus::Paused => String::from("paused"),
                PlaybackStatus::Stopped => String::from("stopped"),
            },
            can_play: player.can_play().unwrap(),
            can_pause: player.can_pause().unwrap(),
            can_stop: player.can_stop().unwrap(),
            can_go_next: player.can_go_next().unwrap(),
            can_go_previous: player.can_go_previous().unwrap(),
            can_set_fullscreen: player.can_set_fullscreen().unwrap(),
            can_set_playback_rate: player.can_set_playback_rate().unwrap_or(false),
            can_raise: player.can_raise().unwrap(),
            can_control: player.can_control().unwrap(),
            can_quit: player.can_quit().unwrap(),
            title: metadata.title().unwrap().to_string(),
            url: metadata.url().map(|url| url.to_string()),
            art_url: metadata.art_url().map(|art_url| art_url.to_string()),
            artists: metadata
                .artists()
                .map(|artists| artists.iter().map(|artist| artist.to_string()).collect()),
            length: metadata.length().map(|length| length.as_secs()),
        }
    });

    Ok(web::Json(data.collect::<Vec<Player>>()))
}

#[get("/media-player/{id}/play")]
async fn play(id: web::Path<String>) -> HttpResponse {
    println!("{id}");
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.checked_play() {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/pause")]
async fn pause(id: web::Path<String>) -> HttpResponse {
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.checked_pause() {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/quit")]
async fn quit(id: web::Path<String>) -> HttpResponse {
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.checked_quit() {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/next")]
async fn next(id: web::Path<String>) -> HttpResponse {
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.checked_next() {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/previous")]
async fn previous(id: web::Path<String>) -> HttpResponse {
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.checked_previous() {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/volume/{volume}")]
async fn volume(path: web::Path<(String, u32)>) -> HttpResponse {
    let (id, volume) = path.into_inner();
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    match player.set_volume_checked(volume as f64 / 100.0) {
        Ok(_) => HttpResponse::Ok().finish(),
        Err(_) => HttpResponse::BadRequest().json("The player doesn't support this action"),
    }
}

#[get("/media-player/{id}/fullscreen")]
async fn fullscreen(id: web::Path<String>) -> HttpResponse {
    let player = PlayerFinder::new()
        .unwrap()
        .find_by_name(id.as_str())
        .unwrap();

    if player.can_set_fullscreen().unwrap_or(false) {
        let fullscreen_enabled = player
            .get_fullscreen()
            .map_or(false, |fullscreen| fullscreen.unwrap_or(false));

        match player.set_fullscreen(!fullscreen_enabled) {
            Ok(_) => HttpResponse::Ok().finish(),
            Err(_) => {
                HttpResponse::InternalServerError().json("Couldn't set fullscreen for this player")
            }
        }
    } else {
        HttpResponse::BadRequest().json("The player doesn't support this action")
    }
}
