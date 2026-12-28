pub mod discovery;
mod local;
mod variant;
pub mod wake;

pub use local::{Local, search_port};
pub use variant::{FINAL, TRIAL, Variant};
