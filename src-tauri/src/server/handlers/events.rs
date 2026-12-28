use std::{convert::Infallible, time::Duration};

use actix_web::{
  get,
  web::{Bytes, Data},
  HttpResponse,
};
use futures_util::stream::unfold;
use tokio::sync::watch::Receiver;

use crate::server::{
  auth::Auth,
  handlers::{media_player::Player, system::SystemSchedule},
  live::{Event, Live},
  monitors::Monitor,
  settings::Preset,
};

const KEEP_ALIVE: Duration = Duration::from_secs(15);
/// WebKitGTK holds back a write that arrives about 1 ms after another, until the next one.
const LINE_SPACING: Duration = Duration::from_millis(20);

struct Client {
  key: Receiver<String>,
  players: Receiver<Vec<Player>>,
  volume: Receiver<Option<u8>>,
  schedules: Receiver<Vec<SystemSchedule>>,
  monitors: Receiver<Vec<Monitor>>,
  presets: Receiver<Vec<Preset>>,
}

impl Client {
  /// Starts with every value pending, so the client gets the full state first.
  fn new(auth: &Auth, live: &Live) -> Self {
    let mut client = Self {
      key: auth.subscribe(),
      players: live.players.subscribe(),
      volume: live.volume.subscribe(),
      schedules: live.schedules.subscribe(),
      monitors: live.monitors.subscribe(),
      presets: live.presets.subscribe(),
    };

    client.players.mark_changed();
    client.volume.mark_changed();
    client.schedules.mark_changed();
    client.monitors.mark_changed();
    client.presets.mark_changed();
    client
  }

  /// The next line to send, or nothing once the client's key stops working.
  async fn next_line(&mut self) -> Option<Bytes> {
    tokio::time::sleep(LINE_SPACING).await;

    tokio::select! {
      biased;
      _ = self.key.changed() => None,
      Ok(()) = self.players.changed() => line(&Event::Players(&self.players.borrow_and_update())),
      Ok(()) = self.volume.changed() => line(&Event::Volume(*self.volume.borrow_and_update())),
      Ok(()) = self.schedules.changed() => {
        line(&Event::Schedules(&self.schedules.borrow_and_update()))
      }
      Ok(()) = self.monitors.changed() => {
        line(&Event::Monitors(&self.monitors.borrow_and_update()))
      }
      Ok(()) = self.presets.changed() => {
        line(&Event::Presets(&self.presets.borrow_and_update()))
      }
      () = tokio::time::sleep(KEEP_ALIVE) => Some(Bytes::from_static(b"\n")),
    }
  }
}

#[get("")]
async fn events((auth, live): (Data<Auth>, Data<Live>)) -> HttpResponse {
  let client = Client::new(&auth, &live);

  live.clone().into_inner().refresh_all().await;

  let lines = unfold(client, |mut client| async {
    let line = client.next_line().await?;

    Some((Ok::<_, Infallible>(line), client))
  });

  let mut response =
    HttpResponse::Ok().content_type("application/x-ndjson").force_close().streaming(lines);
  // WebKitGTK holds back the end of a chunk until the next one, leaving the window one event behind
  response.head_mut().no_chunking(true);

  response
}

fn line(event: &Event) -> Option<Bytes> {
  let mut json = serde_json::to_vec(event).ok()?;
  json.push(b'\n');

  Some(json.into())
}
