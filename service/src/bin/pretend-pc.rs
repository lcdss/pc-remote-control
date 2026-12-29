use std::{env, io, net::SocketAddr, path::Path, sync::Arc};

use service::{
  Server,
  pretend::{PretendPc, run_control},
  state::State,
};

/// Usage: pretend-pc <address> <control port> <settings folder>
#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
  let usage = || io::Error::other("pretend-pc <address> <control port> <settings folder>");
  let mut args = env::args().skip(1);
  let address: SocketAddr = args.next().and_then(|arg| arg.parse().ok()).ok_or_else(usage)?;
  let control_port = args.next().and_then(|arg| arg.parse().ok()).ok_or_else(usage)?;
  let config_dir = args.next().ok_or_else(usage)?;

  let state = Arc::new(State::default());
  let pc = PretendPc::new(state.clone());
  let server = Server::new(Path::new(&config_dir), state, pc.clone())?;
  let on_ready =
    |address| println!("The pretend PC is at {address}, controlled on port {control_port}");

  tokio::try_join!(server.clone().run(address, on_ready), run_control(control_port, server, pc))?;
  Ok(())
}
