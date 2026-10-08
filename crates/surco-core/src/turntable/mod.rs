//! The turntable: playing a record one side at a time.
//!
//! This module is sans-IO. [`clock`] keeps the side-position clock and
//! interprets what the player reports; [`layout`] describes the timing of a
//! side.

pub mod clock;
pub mod layout;

pub use clock::{Reading, RunoutCause, SideClock};
pub use layout::{SideLayout, layouts};
