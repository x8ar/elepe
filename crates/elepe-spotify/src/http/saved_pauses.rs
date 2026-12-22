//! The quota pauses that outlive a restart: read once into the limiter, and
//! saved when the provider starts one.
//!
//! The limiter counts a pause on the monotonic clock, so changing the system
//! time does not end it while the app runs. The wall clock is read only to save
//! a pause and to load it.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::{Clock, QuotaPause, QuotaPauseRepo, RequestKind};
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex, OnceCell};
use tracing::warn;

use super::limiter::RateLimiter;

pub(super) struct SavedPauses {
    repo: Arc<dyn QuotaPauseRepo>,
    clock: Arc<dyn Clock>,
    owner: String,
    loaded: OnceCell<()>,
    saving: Mutex<()>,
}

impl SavedPauses {
    pub(super) fn new(
        repo: Arc<dyn QuotaPauseRepo>,
        clock: Arc<dyn Clock>,
        client_id: &str,
    ) -> Self {
        Self {
            repo,
            clock,
            owner: owner_of(client_id),
            loaded: OnceCell::new(),
            saving: Mutex::new(()),
        }
    }

    /// Puts the saved pauses into `limiter`, the first time only. Callers that
    /// arrive while they are being read wait for them. A pause longer than
    /// `longest` counts as `longest`.
    pub(super) async fn load_into(&self, limiter: &RateLimiter, longest: Duration) {
        self.loaded
            .get_or_init(|| async {
                let Ok(pauses) = self.repo.load(&self.owner).await else {
                    warn!("the saved quota pauses could not be read");
                    return;
                };
                let now = self.clock.now_utc();
                for pause in pauses {
                    if let Some(left) = left(&pause, now) {
                        limiter.suspend(Some(pause.kind), left.min(longest));
                    }
                }
            })
            .await;
    }

    /// Saves the pause of `kind` as `limiter` holds it now. The saves take
    /// turns, so that a later and shorter refusal cannot be written over a
    /// longer pause.
    pub(super) async fn save(&self, kind: RequestKind, limiter: &RateLimiter) {
        let _turn = self.saving.lock().await;
        let Some(left) = limiter.paused_for(Some(kind)) else {
            return;
        };
        let from = self.clock.now_utc();
        // Rounded up: the time just spent getting here must not shorten it.
        let millis = i64::try_from(left.as_nanos().div_ceil(1_000_000)).unwrap_or(i64::MAX);
        let pause = QuotaPause {
            kind,
            from,
            until: UtcMillis(from.0.saturating_add(millis)),
        };
        if self.repo.save(&self.owner, &pause).await.is_err() {
            warn!("a quota pause could not be saved");
        }
    }
}

/// How much of a saved pause is left at `now`, if it can be trusted: not ended,
/// and not begun after `now`, which means the clock was set back.
fn left(pause: &QuotaPause, now: UtcMillis) -> Option<Duration> {
    if pause.from > now || pause.until <= now {
        return None;
    }
    u64::try_from(pause.until.0.saturating_sub(now.0))
        .ok()
        .map(Duration::from_millis)
}

/// What stands for a Client ID beside a saved pause: the first 16 hex
/// characters of its SHA-256, enough to tell one from another.
fn owner_of(client_id: &str) -> String {
    Sha256::digest(client_id.as_bytes())
        .iter()
        .take(8)
        .fold(String::new(), |mut owner, byte| {
            // Writing into a `String` cannot fail.
            let _ = write!(owner, "{byte:02x}");
            owner
        })
}
