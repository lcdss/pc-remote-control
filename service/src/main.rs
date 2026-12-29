mod systemd;
mod tray;
mod window;

use std::{env, io, net::Ipv4Addr, path::Path, sync::Arc};

use link::Variant;
use service::{Server, ThisPc, notification, state::State};
use zbus::connection::Builder;

/// `unit` prints the systemd unit that would run the program.
const USAGE: &str = "pc-remote-service run|install <app id>, or unit <app id> <program>";

#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
  let usage = || io::Error::other(USAGE);
  let mut args = env::args().skip(1);
  let task = args.next().ok_or_else(usage)?;
  let variant = args.next().and_then(|id| Variant::by_id(&id)).ok_or_else(usage)?;

  match task.as_str() {
    "unit" => {
      print!("{}", systemd::unit(variant, Path::new(&args.next().ok_or_else(usage)?)));
      Ok(())
    }
    "run" => run(variant).await,
    "install" => systemd::install(variant).await,
    _ => Err(usage()),
  }
}

async fn run(variant: &'static Variant) -> io::Result<()> {
  let config_dir = variant.config_dir().ok_or_else(|| io::Error::other("No home folder"))?;
  let state = Arc::new(State::default());
  let pc = ThisPc::start(state.clone(), Builder::session, Builder::system())
    .await
    .map_err(io::Error::other)?;
  let has_session = state.has_session.subscribe();
  let server = Server::new(&config_dir, state, pc)?;

  tokio::spawn(notification::show_codes(variant.id, server.clone(), Builder::session));

  // Waits for the desktop, so devices don't wait for it
  tokio::spawn(tray::show(variant, server.clone(), has_session));

  let address = (Ipv4Addr::UNSPECIFIED, variant.port).into();

  server.run(address, |_| systemd::notify_ready()).await
}
