use std::time::{Duration, Instant};

use serde::Serialize;

use super::{error::ApiError, handlers::media_player::Player};

/// Players are read every few seconds, so the last position seen can be this far from the end.
const END_MARGIN: f64 = 6.0;
/// Positions are whole seconds, so a finished track can stop one short of its length.
const ROUNDING: f64 = 1.0;
/// A player can fail a single read, or have no title while it changes tracks.
const MISSING_GRACE: Duration = Duration::from_secs(10);

/// A system action waiting for a track to end.
pub struct AfterTrack {
  pub action: String,
  pub title: String,
  /// The player's unique name.
  pub player: String,
  url: Option<String>,
  length: f64,
  last: Sample,
  missing_since: Option<Instant>,
}

struct Sample {
  position: f64,
  /// Zero while not playing.
  rate: f64,
  at: Instant,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
  Waiting,
  Finished,
  Canceled(Reason),
}

/// What happened to the track before its end.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reason {
  Skipped,
  Stopped,
  /// The player closed.
  Closed,
}

/// Tells the devices that an action won't happen.
#[derive(Clone, Debug, Serialize)]
pub struct Notice {
  pub action: String,
  pub track: String,
  pub reason: Reason,
}

impl AfterTrack {
  pub fn new(action: String, player: &Player, now: Instant) -> Result<Self, ApiError> {
    let unsupported = || ApiError::BadRequest("This player doesn't report when it ends".into());
    let length = player.length.filter(|length| *length > 0).ok_or_else(unsupported)?;
    let last = Sample::new(player, now).ok_or_else(unsupported)?;

    if player.title.is_empty() {
      return Err(unsupported());
    }

    Ok(Self {
      action,
      title: player.title.clone(),
      player: player.name.clone(),
      url: player.url.clone(),
      length: length as f64,
      last,
      missing_since: None,
    })
  }

  pub fn check(&mut self, players: &[Player], now: Instant) -> Outcome {
    let is_ready = |player: &&Player| player.name == self.player && !player.title.is_empty();

    let Some(player) = players.iter().find(is_ready) else {
      let since = *self.missing_since.get_or_insert(now);
      let is_gone = now.duration_since(since) >= MISSING_GRACE;

      return if is_gone { self.outcome_at(since, Reason::Closed) } else { Outcome::Waiting };
    };

    self.missing_since = None;

    let is_same_track = player.title == self.title && player.url == self.url;
    let is_stopped = player.status.as_deref() == Some("stopped");

    if !is_same_track {
      return self.outcome_at(now, Reason::Skipped);
    }

    if is_stopped {
      return self.outcome_at(now, Reason::Stopped);
    }

    let Some(sample) = Sample::new(player, now) else {
      return Outcome::Waiting;
    };
    let ended = sample.rate == 0.0 && sample.position + ROUNDING >= self.length;
    let started_over = sample.position <= END_MARGIN && sample.position < self.last.position;

    if ended || (started_over && self.is_near_end(now)) {
      return Outcome::Finished;
    }

    self.last = sample;
    Outcome::Waiting
  }

  fn outcome_at(&self, moment: Instant, reason: Reason) -> Outcome {
    if self.is_near_end(moment) {
      Outcome::Finished
    } else {
      Outcome::Canceled(reason)
    }
  }

  fn is_near_end(&self, moment: Instant) -> bool {
    let elapsed = moment.duration_since(self.last.at).as_secs_f64();

    self.last.position + elapsed * self.last.rate + END_MARGIN >= self.length
  }
}

impl Sample {
  fn new(player: &Player, at: Instant) -> Option<Self> {
    let is_playing = player.status.as_deref() == Some("playing");
    let rate = if is_playing { player.playback_rate.unwrap_or(1.0) } else { 0.0 };

    Some(Self { position: player.position? as f64, rate, at })
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn player(title: &str, status: &str, position: u64) -> Player {
    let mut player = Player::default();
    player.name = ":1.1".into();
    player.title = title.into();
    player.status = Some(status.into());
    player.position = Some(position);
    player.length = Some(100);
    player
  }

  /// Waits for the end of "Movie" from the given position, then checks what comes later.
  fn outcome(position: u64, seconds: u64, players: &[Player]) -> Outcome {
    let now = Instant::now();
    let mut waiting =
      AfterTrack::new("poweroff".into(), &player("Movie", "playing", position), now).unwrap();

    waiting.check(players, now + Duration::from_secs(seconds))
  }

  #[test]
  fn finishes_when_the_track_ends() {
    assert_eq!(outcome(95, 5, &[player("Movie", "paused", 99)]), Outcome::Finished);
    assert_eq!(outcome(95, 5, &[player("Movie", "stopped", 0)]), Outcome::Finished);
    assert_eq!(outcome(95, 5, &[player("Next", "playing", 0)]), Outcome::Finished);
    assert_eq!(outcome(95, 5, &[player("Movie", "playing", 1)]), Outcome::Finished);
  }

  #[test]
  fn keeps_waiting_while_paused_or_rewound() {
    assert_eq!(outcome(50, 500, &[player("Movie", "paused", 60)]), Outcome::Waiting);
    assert_eq!(outcome(95, 3, &[player("Movie", "playing", 70)]), Outcome::Waiting);
  }

  #[test]
  fn tells_why_the_track_did_not_end() {
    let skipped = outcome(50, 5, &[player("Next", "playing", 0)]);
    let stopped = outcome(50, 5, &[player("Movie", "stopped", 0)]);

    assert_eq!(skipped, Outcome::Canceled(Reason::Skipped));
    assert_eq!(stopped, Outcome::Canceled(Reason::Stopped));
  }

  #[test]
  fn a_missing_player_counts_only_after_a_while() {
    let now = Instant::now();
    let later = |seconds| now + Duration::from_secs(seconds);
    let mut waiting =
      AfterTrack::new("poweroff".into(), &player("Movie", "playing", 80), now).unwrap();

    assert_eq!(waiting.check(&[], later(5)), Outcome::Waiting);
    // The track would have ended by now, but the player closed before that
    assert_eq!(waiting.check(&[], later(20)), Outcome::Canceled(Reason::Closed));
  }
}
