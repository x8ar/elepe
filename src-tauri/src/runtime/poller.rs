//! The recently-played poller: keeps the local play log in step with Spotify.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::history::sync_recent_plays;
use elepe_core::ports::{PlayLog, PortErrorKind, RecentPlaysPort, SessionStatus};
use elepe_spotify::auth::{SessionReport, SessionState};
use tokio::sync::watch;
use tokio::time::sleep;
use tracing::{debug, warn};

use crate::auth_backend::AuthBackend;
use crate::store_gate::StoreGate;

/// How long to wait after a successful poll. Spotify keeps the last 50
/// plays, which is far more than anyone plays an album in 15 minutes.
pub const INTERVAL: Duration = Duration::from_mins(15);

/// How long to wait before looking at a logged-out session again. The check
/// reads the credential store and sends no request.
pub const LOGGED_OUT_RECHECK: Duration = Duration::from_mins(1);

/// How long to wait after a failure that may pass: no network, a refused
/// request, a database error. Also the least wait after a rate limit.
pub const RETRY: Duration = Duration::from_mins(5);

/// How long to leave Spotify alone after the quota ran out, as the driver
/// does for its own polling.
pub const QUOTA_SUSPENSION: Duration = crate::runtime::QUOTA_SUSPENSION;

/// Polls recently-played at startup and then on a timer.
pub struct Poller {
    auth: Arc<dyn AuthBackend>,
    plays: Arc<dyn RecentPlaysPort>,
    log: Arc<dyn PlayLog>,
    /// Kept for a whole poll.
    gate: StoreGate,
}

impl Poller {
    /// A poller reading `plays` for a logged-in session of `auth` into `log`.
    pub fn new(
        auth: Arc<dyn AuthBackend>,
        plays: Arc<dyn RecentPlaysPort>,
        log: Arc<dyn PlayLog>,
    ) -> Self {
        Self {
            auth,
            plays,
            log,
            gate: StoreGate::default(),
        }
    }

    /// Stores inside `gate`, which a deletion closes.
    #[must_use]
    pub fn behind(mut self, gate: StoreGate) -> Self {
        self.gate = gate;
        self
    }

    /// Polls now, then again after each wait, for as long as the app runs. A
    /// session that becomes connected ends the wait.
    pub async fn run(self) {
        let mut changes = self.auth.changes();
        loop {
            let wait = self.poll_once().await;
            tokio::select! {
                () = sleep(wait) => {}
                () = becomes_connected(&mut changes) => {}
            }
        }
    }

    /// One poll, if the session allows it. Returns how long to wait before
    /// the next one.
    pub async fn poll_once(&self) -> Duration {
        // Without a client ID there is no session to read, and nothing to say.
        if !self.auth.client_id_configured() {
            return LOGGED_OUT_RECHECK;
        }
        let _storing = self.gate.storing().await;
        match self.auth.status().await {
            Ok(SessionStatus::LoggedIn) => {}
            Ok(SessionStatus::LoggedOut) => return LOGGED_OUT_RECHECK,
            Err(error) => {
                warn!(
                    code = error.code(),
                    "the session could not be read; not polling recently-played"
                );
                return RETRY;
            }
        }
        match sync_recent_plays(&*self.plays, &*self.log).await {
            Ok(sync) => {
                debug!(
                    fetched = sync.fetched,
                    added = sync.added,
                    "recently-played polled"
                );
                INTERVAL
            }
            Err(error) => {
                // One line per failed poll, at most one poll per pause.
                warn!(
                    kind = error.kind.code(),
                    "recently-played could not be polled"
                );
                wait_after(&error.kind)
            }
        }
    }
}

/// Ends when a session that was not connected, as `changes` stands now,
/// becomes connected.
async fn becomes_connected(changes: &mut watch::Receiver<SessionReport>) {
    let mut was = changes.borrow_and_update().session;
    while changes.changed().await.is_ok() {
        let now = changes.borrow_and_update().session;
        if now == SessionState::LoggedIn && was != SessionState::LoggedIn {
            return;
        }
        was = now;
    }
    // Nothing will ever change, so only the wait ends.
    std::future::pending::<()>().await;
}

/// How long to leave Spotify alone after a failure.
fn wait_after(kind: &PortErrorKind) -> Duration {
    match kind {
        PortErrorKind::QuotaExceeded { .. } => QUOTA_SUSPENSION,
        PortErrorKind::RateLimited {
            retry_after: Some(wait),
        } => (*wait).max(RETRY),
        _ => RETRY,
    }
}

#[cfg(test)]
mod tests;
