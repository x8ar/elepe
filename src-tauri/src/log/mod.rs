//! The local log: which lines it keeps and what of them it writes.
//!
//! The core and the adapters only call `tracing` and never learn where a line
//! goes. [`layer`] takes the lines of our own crates and makes one text line of
//! each, and [`fields`] says which values that line may hold. Nothing installs
//! the layer yet, so no line is kept.

pub mod fields;
pub mod layer;
pub mod writer;
