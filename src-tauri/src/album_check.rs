//! The check of an album at use.
//!
//! The list of saved albums does not show a track the listener hid, so the
//! album's own track list is read when the listener uses it: by opening its
//! sleeve or by putting its record on, whichever comes first.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use elepe_core::model::Track;
use elepe_core::ports::{Clock, LibraryPort, ShelfRepo};
use tokio::sync::{Mutex as AsyncMutex, watch};

/// How long one check serves every use, whether it succeeded or failed.
const GOOD_FOR: Duration = Duration::from_mins(10);

/// How long after its start a check is waited for.
const WAIT: Duration = Duration::from_secs(2);

/// Where a check stands. Changed only under the lock of its entry, so that a
/// caller giving up and the task storing cannot both win.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    /// The answer is still awaited.
    Waiting,
    /// The answer replaced the stored tracks.
    Applied,
    /// The read or the store failed: the stored tracks stand.
    Failed,
    /// The 2 seconds passed: nothing may change until the next check.
    GivenUp,
}

/// One check of one album.
struct Entry {
    /// Start of the check on the monotonic clock.
    started: Duration,
    state: Arc<AsyncMutex<State>>,
    /// An answer that came too late, kept for the next check to store.
    late: Mutex<Option<Vec<Track>>>,
    /// Closes when the task of the check ends, however it ends: its sender is
    /// dropped by a return, a panic and a cancelled task alike.
    done: watch::Receiver<()>,
}

impl Entry {
    fn running(&self) -> bool {
        self.done.has_changed().is_ok()
    }

    /// Whether the entry still has something to give: an answer to a use, or a
    /// late answer now or later.
    fn needed(&self, now: Duration) -> bool {
        now.saturating_sub(self.started) < GOOD_FOR || self.running() || lock(&self.late).is_some()
    }
}

/// A panic elsewhere must not stop the checks: neither value can be left half
/// written.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the task of one check works with.
struct Job {
    library: Arc<dyn LibraryPort>,
    repo: Arc<dyn ShelfRepo>,
    clock: Arc<dyn Clock>,
    album_id: String,
}

impl Job {
    /// Replaces the stored tracks. A failure is only logged: the listener keeps
    /// the tracks already stored and is told nothing.
    async fn store(&self, tracks: &[Track]) -> State {
        match self.repo.replace_tracks(&self.album_id, tracks).await {
            // `false` is an album that left the shelf: nothing was written.
            Ok(_) => State::Applied,
            Err(error) => {
                tracing::warn!(
                    kind = error.kind.code(),
                    "a checked track list was not stored"
                );
                State::Failed
            }
        }
    }

    /// Reads the album and stores the answer if it is in time. The lock is not
    /// held while the request runs.
    async fn run(self, entry: Arc<Entry>) {
        let answer = self.library.album_tracks(&self.album_id).await;
        let mut state = entry.state.lock().await;
        // The clock is asked too: every caller may have gone before anyone
        // marked the check as given up.
        if self.clock.monotonic().saturating_sub(entry.started) >= WAIT {
            *state = State::GivenUp;
        }
        match answer {
            Ok(tracks) if *state == State::GivenUp => *lock(&entry.late) = Some(tracks),
            Ok(tracks) => *state = self.store(&tracks).await,
            Err(error) => {
                tracing::debug!(kind = error.kind.code(), "an album check failed");
                if *state == State::Waiting {
                    *state = State::Failed;
                }
            }
        }
    }
}

/// Reads an album's tracks from the provider when the listener uses it, at most
/// once every 10 minutes.
pub struct AlbumCheck {
    library: Arc<dyn LibraryPort>,
    repo: Arc<dyn ShelfRepo>,
    clock: Arc<dyn Clock>,
    /// The last check of each album. Kept in memory only.
    entries: Mutex<HashMap<String, Arc<Entry>>>,
}

impl AlbumCheck {
    /// Wires the check to its ports.
    pub fn new(
        library: Arc<dyn LibraryPort>,
        repo: Arc<dyn ShelfRepo>,
        clock: Arc<dyn Clock>,
    ) -> Self {
        Self {
            library,
            repo,
            clock,
            entries: Mutex::default(),
        }
    }

    /// Forgets every check, and with them the late answers: what they read is
    /// from before a deletion. A read under way ends with nobody to keep it.
    pub(crate) fn forget(&self) {
        lock(&self.entries).clear();
    }

    /// The check that serves this use: the one under 10 minutes old, or a new
    /// one with its own task.
    fn entry(&self, album_id: &str) -> Arc<Entry> {
        let mut entries = lock(&self.entries);
        let now = self.clock.monotonic();
        let previous = entries.get(album_id);
        if let Some(entry) = previous
            && now.saturating_sub(entry.started) < GOOD_FOR
        {
            return entry.clone();
        }
        let late = previous.and_then(|entry| lock(&entry.late).take());
        entries.retain(|_, entry| entry.needed(now));

        let state = Arc::new(AsyncMutex::new(State::Waiting));
        // Taken before anyone else can see the entry, so that a caller whose
        // time is up waits for the late answer to be stored.
        let storing = late.and_then(|tracks| Some((tracks, state.clone().try_lock_owned().ok()?)));
        let (running, done) = watch::channel(());
        let entry = Arc::new(Entry {
            started: now,
            state,
            late: Mutex::default(),
            done,
        });
        entries.insert(album_id.to_owned(), entry.clone());

        let job = Job {
            library: self.library.clone(),
            repo: self.repo.clone(),
            clock: self.clock.clone(),
            album_id: album_id.to_owned(),
        };
        let checked = entry.clone();
        // Detached, so never cancelled: a refreshed token is saved only after
        // its answer arrives.
        tokio::spawn(async move {
            // Held until the task ends; dropping it releases the callers.
            let _running = running;
            // The late answer goes in before the new read starts.
            if let Some((tracks, held)) = storing {
                job.store(&tracks).await;
                drop(held);
            }
            job.run(checked).await;
        });
        entry
    }

    /// Returns when the stored tracks are ready to be read: the check ended, or
    /// 2 seconds have passed since it started. Never fails.
    pub async fn before_use(&self, album_id: &str) {
        let entry = self.entry(album_id);
        let waited = self.clock.monotonic().saturating_sub(entry.started);
        let mut done = entry.done.clone();
        let ended = tokio::time::timeout(WAIT.saturating_sub(waited), done.changed()).await;
        if ended.is_err() {
            // Waits for a store in progress, whose tracks are then the ones.
            let mut state = entry.state.lock().await;
            if *state == State::Waiting {
                *state = State::GivenUp;
            }
        }
    }
}

#[cfg(test)]
mod tests;
