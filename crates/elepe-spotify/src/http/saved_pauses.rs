//! The quota pauses that outlive a restart: read once into the limiter, and
//! saved when the provider starts one.
//!
//! Every wait and pause belongs to the Client ID it was asked under. When the
//! ID in force changes, the limiter forgets them all, the pauses of the new ID
//! are read, and a refusal of a request of the old one pauses nothing.
//!
//! The limiter counts a pause on the monotonic clock, so changing the system
//! time does not end it while the app runs. The wall clock is read only to save
//! a pause and to load it.

use std::fmt::Write as _;
use std::sync::{Arc, Mutex as StdMutex, MutexGuard, PoisonError};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::{Clock, QuotaPause, QuotaPauseRepo, RequestKind};
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex, OnceCell};
use tracing::warn;

use super::limiter::RateLimiter;
use crate::auth::ClientIds;

/// What stands for the Client ID a request began under; none without one.
pub(super) type Owner = Option<String>;

/// The owner of what the limiter holds.
struct InForce {
    owner: Owner,
    /// Done once its saved pauses are in the limiter.
    loaded: Arc<OnceCell<()>>,
}

pub(super) struct SavedPauses {
    repo: Arc<dyn QuotaPauseRepo>,
    clock: Arc<dyn Clock>,
    ids: ClientIds,
    /// Taken before the holder's lock and the limiter's, never across an
    /// `await`.
    in_force: StdMutex<InForce>,
    saving: Mutex<()>,
}

impl SavedPauses {
    pub(super) fn new(
        repo: Arc<dyn QuotaPauseRepo>,
        clock: Arc<dyn Clock>,
        ids: ClientIds,
    ) -> Self {
        let in_force = StdMutex::new(InForce {
            owner: owner_in(&ids),
            loaded: Arc::default(),
        });
        Self {
            repo,
            clock,
            ids,
            in_force,
            saving: Mutex::new(()),
        }
    }

    /// The owner in force. What `limiter` holds of another one is forgotten
    /// first.
    fn follow(&self, limiter: &RateLimiter) -> MutexGuard<'_, InForce> {
        // Plain data: a poisoned lock is still consistent.
        let mut in_force = self.in_force.lock().unwrap_or_else(PoisonError::into_inner);
        let owner = owner_in(&self.ids);
        if owner != in_force.owner {
            limiter.clear_pauses();
            *in_force = InForce {
                owner,
                loaded: Arc::default(),
            };
        }
        in_force
    }

    /// The owner a request begins with: see [`Self::under`].
    pub(super) fn owner(&self, limiter: &RateLimiter) -> Owner {
        self.follow(limiter).owner.clone()
    }

    /// Runs `apply` on `limiter` only while `began` is still in force, with no
    /// change of ID possible in between.
    pub(super) fn under<T>(
        &self,
        began: &Owner,
        limiter: &RateLimiter,
        apply: impl FnOnce(&RateLimiter) -> T,
    ) -> Option<T> {
        let in_force = self.follow(limiter);
        (in_force.owner == *began).then(|| apply(limiter))
    }

    /// Puts the saved pauses of the owner in force into `limiter`, the first
    /// time only. Callers that arrive while they are being read wait for them.
    /// A pause longer than `longest` counts as `longest`.
    pub(super) async fn load_into(&self, limiter: &RateLimiter, longest: Duration) {
        let (began, loaded) = {
            let in_force = self.follow(limiter);
            (in_force.owner.clone(), in_force.loaded.clone())
        };
        let Some(owner) = &began else {
            return;
        };
        loaded
            .get_or_init(|| async {
                let Ok(pauses) = self.repo.load(owner).await else {
                    warn!("the saved quota pauses could not be read");
                    return;
                };
                let now = self.clock.now_utc();
                self.under(&began, limiter, |limiter| {
                    for pause in pauses {
                        if let Some(left) = left(&pause, now) {
                            limiter.suspend(Some(pause.kind), left.min(longest));
                        }
                    }
                });
            })
            .await;
    }

    /// Saves the pause of `kind` as `limiter` holds it now, under `began`. The
    /// saves take turns, so that a later and shorter refusal cannot be written
    /// over a longer pause.
    pub(super) async fn save(&self, began: &Owner, kind: RequestKind, limiter: &RateLimiter) {
        let Some(owner) = began else {
            return;
        };
        let _turn = self.saving.lock().await;
        let Some(left) = self
            .under(began, limiter, |limiter| limiter.paused_for(Some(kind)))
            .flatten()
        else {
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
        if self.repo.save(owner, &pause).await.is_err() {
            warn!("a quota pause could not be saved");
        }
    }
}

/// The owner of the Client ID in force.
fn owner_in(ids: &ClientIds) -> Owner {
    ids.current().map(|id| owner_of(id.as_str()))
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
