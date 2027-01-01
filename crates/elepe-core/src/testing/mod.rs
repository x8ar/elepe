//! In-memory fakes of every port, for deterministic tests.
//!
//! Available with the `fakes` feature (and always in this crate's own tests).
//! Fakes are scriptable where a test needs control (clock, playback, session)
//! and behave like a minimal real implementation elsewhere (idempotent play
//! log, shelf that can drop albums).

mod clock;
mod playback;
mod remote;
mod stores;
mod update;

#[cfg(test)]
mod tests;

pub use clock::FakeClock;
pub use playback::{FakePlayback, PlaybackCall};
pub use remote::{FakeLibrary, FakeRecentPlays, FakeSession};
pub use stores::{
    FakeListenerData, InMemoryListenLog, InMemoryPlayLog, InMemoryQuotaPauses, InMemoryShelf,
};
pub use update::{FakeUpdateSource, UpdateCall};

use std::sync::{Mutex, MutexGuard, PoisonError};

/// Locks a mutex, recovering the data if another test thread panicked.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
