pub mod discovery;
mod local;
mod variant;
pub mod wake;

pub use local::Local;
pub use variant::{FINAL, TRIAL, Variant};
