//! Domain model: albums, tracks and pressed sides.

mod album;
mod side;

pub use album::{Album, Track};
pub use side::{Side, SidePlan};
