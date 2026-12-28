mod systemd;
mod tray;
mod window;

use std::{env, io, net::Ipv4Addr, path::Path, sync::Arc};

use link::Variant;
use service::{Server, ThisPc, notification, state::State};
use zbus::connection::Builder;

/// Usage: pc-remote-service run|install <app id>, or unit <app id> <program> to print its unit
#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
  let usage = || io::Error::other("pc-remote-service run|install <app id>");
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
  let server = Server::new(&config_dir, state, pc)?;

  let codes = server.clone();
  tokio::spawn(async move {
    if let Err(err) = notification::show_codes(variant.id, codes, Builder::session()).await {
      eprintln!("Pairing codes only show in the window: {err}");
    }
  });

  // Waits for the desktop, so devices don't wait for it
  tokio::spawn(tray::show(variant, server.clone()));

  server.run((Ipv4Addr::UNSPECIFIED, variant.port).into(), systemd::notify_ready).await
}
