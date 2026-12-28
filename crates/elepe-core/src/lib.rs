//! Sans-IO domain core of Elepé.
//!
//! This crate holds the rules of the vinyl metaphor and nothing else: no
//! network, no database, no UI, no async runtime.
//!
//! - [`history`]: the use case that keeps the play log in step with recently-played.
//! - [`model`]: albums, tracks and the sides they are pressed onto.
//! - [`packing`]: the pure algorithm that splits an album into sides.
//! - [`ports`]: the interfaces adapters must implement.
//! - [`shelf`]: the use case that keeps the local shelf in step with the library.
//! - [`turntable`]: the state machine that plays a record one side at a time.
//! - [`update`]: the rules for finding and installing a newer version.
//! - [`testing`]: in-memory fakes of every port (feature `fakes`).
//! - [`error`]: typed domain errors.

pub mod error;
pub mod history;
pub mod model;
pub mod packing;
pub mod ports;
pub mod shelf;
pub mod turntable;
pub mod update;

#[cfg(any(test, feature = "fakes"))]
pub mod testing;
