//! Sans-IO domain core of Surco.
//!
//! This crate holds the rules of the vinyl metaphor and nothing else: no
//! network, no database, no UI, no async runtime.
//!
//! - [`model`]: albums, tracks and the sides they are pressed onto.
//! - [`packing`]: the pure algorithm that splits an album into sides.
//! - [`ports`]: the interfaces adapters must implement.
//! - [`testing`]: in-memory fakes of every port (feature `fakes`).
//! - [`error`]: typed domain errors.

pub mod error;
pub mod model;
pub mod packing;
pub mod ports;

#[cfg(any(test, feature = "fakes"))]
pub mod testing;
