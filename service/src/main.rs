mod systemd;
mod tray;
mod window;

use std::{env, io, net::Ipv4Addr, sync::Arc};

use futures_util::{FutureExt, future::BoxFuture};
use link::Variant;
use service::{
  Error, Server,
  pc::{Action, Image, Pc},
  state::State,
};

/// Usage: pc-remote-service run|install <app id>
#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
  let usage = || io::Error::other("pc-remote-service run|install <app id>");
  let mut args = env::args().skip(1);
  let task = args.next().ok_or_else(usage)?;
  let variant = args.next().and_then(|id| Variant::by_id(&id)).ok_or_else(usage)?;

  match task.as_str() {
    "run" => run(variant).await,
    "install" => systemd::install(variant).await,
    _ => Err(usage()),
  }
}

async fn run(variant: &'static Variant) -> io::Result<()> {
  let config_dir = variant.config_dir().ok_or_else(|| io::Error::other("No home folder"))?;
  let server = Server::new(&config_dir, Arc::new(State::default()), Arc::new(NoPc))?;

  // Waits for the desktop, so devices don't wait for it
  tokio::spawn(tray::show(variant, server.clone()));

  server.run((Ipv4Addr::UNSPECIFIED, variant.port).into(), systemd::notify_ready).await
}

/// Stands in until the service controls the PC.
struct NoPc;

impl Pc for NoPc {
  fn run(&self, _action: Action) -> BoxFuture<'_, Result<(), Error>> {
    async { Err(unavailable()) }.boxed()
  }

  fn cover_art(&self, _player: String) -> BoxFuture<'_, Result<Image, Error>> {
    async { Err(unavailable()) }.boxed()
  }

  fn input_name(&self, _monitor: String, _code: u8) -> BoxFuture<'_, Result<String, Error>> {
    async { Err(unavailable()) }.boxed()
  }
}

fn unavailable() -> Error {
  Error::Internal("The service can't do this yet".into())
}
