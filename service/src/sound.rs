use std::collections::BTreeMap;

use serde::Deserialize;
use tokio::{
  io::{AsyncBufReadExt, BufReader},
  process::Command,
};

use crate::{
  command::run,
  error::Error,
  settings::SoundChange,
  state::{Sound, SoundOutput},
};

const DEFAULT_SINK: &str = "@DEFAULT_SINK@";

/// An output as pactl lists it.
#[derive(Deserialize)]
struct Sink {
  name: String,
  description: String,
  mute: bool,
  /// By channel.
  volume: BTreeMap<String, ChannelVolume>,
  ports: Vec<Port>,
  active_port: Option<String>,
}

#[derive(Deserialize)]
struct ChannelVolume {
  value_percent: String,
}

#[derive(Deserialize)]
struct Port {
  name: String,
  availability: String,
}

impl Sink {
  fn is_unplugged(&self) -> bool {
    let active = self.ports.iter().find(|port| Some(&port.name) == self.active_port.as_ref());

    active.is_some_and(|port| port.availability == "not available")
  }

  fn volume(&self) -> Option<u8> {
    let percent = |channel: &ChannelVolume| channel.value_percent.strip_suffix('%')?.parse().ok();

    self.volume.values().filter_map(percent).max()
  }
}

pub async fn read() -> Result<Sound, Error> {
  let output = run("pactl", &["get-default-sink"]).await?;
  let sinks = run("pactl", &["--format=json", "list", "sinks"]).await?;

  parse_sound(&sinks, output.trim())
    .ok_or_else(|| Error::Internal("Unexpected pactl output".into()))
}

fn parse_sound(sinks: &str, output: &str) -> Option<Sound> {
  let sinks: Vec<Sink> = serde_json::from_str(sinks).ok()?;
  let current = sinks.iter().find(|sink| sink.name == output)?;
  let (volume, muted) = (current.volume()?, current.mute);
  let outputs = sinks
    .into_iter()
    .filter(|sink| sink.name == output || !sink.is_unplugged())
    .map(|sink| SoundOutput { name: sink.name, description: sink.description })
    .collect();

  Some(Sound { volume, muted, output: output.into(), outputs })
}

/// The volume was chosen for the output, so it's left alone when switching fails.
pub async fn apply(change: &SoundChange) -> Result<(), Error> {
  if let Some(output) = &change.output {
    switch_output(output).await?;
  }

  if let Some(volume) = change.volume {
    // The default output can still be the old one right after switching
    set_volume(change.output.as_deref().unwrap_or(DEFAULT_SINK), volume).await?;
  }

  Ok(())
}

async fn switch_output(name: &str) -> Result<(), Error> {
  run("pactl", &["set-default-sink", name]).await?;

  Ok(())
}

async fn set_volume(output: &str, volume: u8) -> Result<(), Error> {
  run("pactl", &["set-sink-volume", output, &format!("{volume}%")]).await?;

  Ok(())
}

pub async fn mute(muted: bool) -> Result<(), Error> {
  run("pactl", &["set-sink-mute", DEFAULT_SINK, if muted { "1" } else { "0" }]).await?;

  Ok(())
}

/// Runs `on_change` whenever the sound changes, until pactl exits.
pub async fn follow(on_change: impl Fn()) -> Result<(), Error> {
  let mut pactl = Command::new("pactl")
    .arg("subscribe")
    .env("LC_ALL", "C")
    .stdout(std::process::Stdio::piped())
    .kill_on_drop(true)
    .spawn()?;
  let output = pactl.stdout.take().ok_or_else(|| Error::Internal("No pactl output".into()))?;
  let mut events = BufReader::new(output).lines();

  while let Some(event) = events.next_line().await? {
    // "on server" is the default sink changing
    if event.contains("on sink #") || event.contains("on server") {
      on_change();
    }
  }

  Err(Error::Internal("pactl subscribe exited".into()))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_the_current_output_and_hides_unplugged_ones() {
    let sink = |name: &str, volume: u8, availability: &str| {
      format!(
        r#"{{"index":1,"name":"{name}","description":"The {name}","mute":true,
        "volume":{{"front-left":{{"value":1,"value_percent":"{volume}%"}}}},
        "ports":[{{"name":"out","availability":"{availability}"}}],"active_port":"out"}}"#
      )
    };
    let sinks = format!(
      "[{},{},{}]",
      sink("tv", 10, "not available"),
      sink("monitor", 66, "available"),
      sink("headset", 20, "availability unknown"),
    );
    let output = |name: &str| SoundOutput { name: name.into(), description: format!("The {name}") };

    assert_eq!(
      parse_sound(&sinks, "monitor"),
      Some(Sound {
        volume: 66,
        muted: true,
        output: "monitor".into(),
        outputs: vec![output("monitor"), output("headset")],
      })
    );
  }
}
