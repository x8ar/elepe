//! Where the session stands, told to whoever watches it.
//!
//! The one value is written where the fact is learned, under the lock that
//! protects it, and only when it differs, so every watcher sees the same
//! changes in the same order.

use tokio::sync::watch;

use super::error::LoginStep;

/// What is known about the session.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum SessionState {
    /// Nothing has asked yet.
    #[default]
    Unchecked,
    /// There is no client ID, so there is nothing to ask Spotify with.
    NoClientId,
    /// There is no session.
    LoggedOut {
        /// Spotify rejected the login that was in use.
        ended: bool,
    },
    /// The session works.
    LoggedIn,
    /// Spotify does not know the client ID. The stored login is kept.
    ClientIdUnknown,
}

/// The session as it is, and the login under way.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SessionReport {
    /// Grows by one with each change, so an older report can be told apart.
    pub revision: u64,
    /// Where the session stands.
    pub session: SessionState,
    /// The step of the login under way, if any.
    pub login: Option<LoginStep>,
}

/// Holds the report and wakes its watchers.
pub(super) struct Board(watch::Sender<SessionReport>);

impl Board {
    pub(super) fn new(session: SessionState) -> Self {
        Self(watch::Sender::new(SessionReport {
            session,
            ..SessionReport::default()
        }))
    }

    pub(super) fn watch(&self) -> watch::Receiver<SessionReport> {
        self.0.subscribe()
    }

    fn change(&self, edit: impl FnOnce(&mut SessionReport)) {
        self.0.send_if_modified(|report| {
            let mut next = *report;
            edit(&mut next);
            if next == *report {
                return false;
            }
            next.revision += 1;
            *report = next;
            true
        });
    }

    /// Where the session stands now.
    pub(super) fn current(&self) -> SessionState {
        self.0.borrow().session
    }

    pub(super) fn session(&self, session: SessionState) {
        self.change(|report| report.session = session);
    }

    /// The login under way was kept: one change, not two.
    pub(super) fn connected(&self) {
        self.change(|report| {
            report.session = SessionState::LoggedIn;
            report.login = None;
        });
    }

    /// Nothing is stored. It adds nothing to a session already logged out,
    /// which may be one that ended, nor to one whose client ID is missing or
    /// unknown to Spotify.
    pub(super) fn nothing_stored(&self) {
        self.change(|report| {
            if !matches!(
                report.session,
                SessionState::LoggedOut { .. }
                    | SessionState::NoClientId
                    | SessionState::ClientIdUnknown
            ) {
                report.session = SessionState::LoggedOut { ended: false };
            }
        });
    }

    pub(super) fn login_step(&self, step: Option<LoginStep>) {
        self.change(|report| report.login = step);
    }
}
