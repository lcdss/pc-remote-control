mod after_track;
mod auth;
mod command;
mod cover_art;
mod devices;
mod error;
mod lanes;
mod monitors;
mod network;
pub mod notification;
pub mod pc;
mod players;
mod power;
#[cfg(any(test, feature = "pretend"))]
pub mod pretend;
mod properties;
mod requests;
mod server;
mod settings;
mod socket;
mod sound;
pub mod state;
mod this_pc;
mod tls;

pub use error::Error;
pub use server::Server;
pub use settings::SoundChange;
pub use this_pc::ThisPc;

#[cfg(test)]
mod notification_tests;
#[cfg(test)]
mod player_tests;
#[cfg(test)]
mod power_tests;
#[cfg(test)]
mod test_bus;
#[cfg(test)]
mod tests;
