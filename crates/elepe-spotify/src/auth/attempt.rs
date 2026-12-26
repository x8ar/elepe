//! The login under way, and how it is cancelled.
//!
//! One lock holds the step of the login and whether it was cancelled. Cancel
//! takes it to set the mark, and the step that keeps something runs while
//! holding it and looks at the mark first. So one is always wholly before the
//! other: a cancel that came first means that nothing is stored, and a cancel
//! that came second finds nothing left to cancel.
//!
//! The same lock holds whether a cancelled try of the stored login keeps the
//! session on hold: that login is good, and nothing may connect with it until
//! the listener presses again.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tokio::sync::Notify;

use super::error::{AuthError, LoginStep};

struct Current {
    step: LoginStep,
    cancelled: bool,
    signal: Arc<Notify>,
}

#[derive(Default)]
struct State {
    current: Option<Current>,
    held: bool,
}

/// The login under way, or none, and whether the session is on hold.
#[derive(Default)]
pub(super) struct Attempt(Mutex<State>);

impl Attempt {
    fn state(&self) -> MutexGuard<'_, State> {
        // Only plain values are inside, so a poisoned lock is still usable.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Starts a login, in [`LoginStep::Checking`] and not cancelled. The caller
    /// holds the login gate, so only one is under way.
    pub(super) fn begin(&self) -> Running<'_> {
        let signal = Arc::new(Notify::new());
        self.state().current = Some(Current {
            step: LoginStep::Checking,
            cancelled: false,
            signal: Arc::clone(&signal),
        });
        Running {
            attempt: self,
            signal,
        }
    }

    /// Marks the login under way as cancelled and wakes it. `false` when there
    /// is none.
    pub(super) fn cancel(&self) -> bool {
        let mut state = self.state();
        let Some(current) = state.current.as_mut() else {
            return false;
        };
        current.cancelled = true;
        // Kept for the login when it is not waiting at this instant.
        current.signal.notify_one();
        if current.step == LoginStep::Trying {
            state.held = true;
        }
        true
    }

    /// Whether a cancelled try keeps the session on hold.
    pub(super) fn is_held(&self) -> bool {
        self.state().held
    }

    /// Runs `tell` unless the session is on hold. No cancel comes in between,
    /// so `tell` must not wait for anything.
    pub(super) fn unless_held(&self, tell: impl FnOnce()) {
        let state = self.state();
        if !state.held {
            tell();
        }
    }

    /// Like [`unless_held`](Self::unless_held), for a session that now works.
    /// A login that was trying the stored login has connected with that, so
    /// nothing is left to cancel, and `tell` hears `true`.
    pub(super) fn connected_unless_held(&self, tell: impl FnOnce(bool)) {
        let mut state = self.state();
        if state.held {
            return;
        }
        let trying = state
            .current
            .as_ref()
            .is_some_and(|current| current.step == LoginStep::Trying && !current.cancelled);
        if trying {
            state.current = None;
        }
        tell(trying);
    }
}

/// A login under way. Dropping it ends it.
pub(super) struct Running<'a> {
    attempt: &'a Attempt,
    signal: Arc<Notify>,
}

impl Running<'_> {
    /// Records the step the login is in.
    pub(super) fn reach(&self, step: LoginStep) {
        if let Some(current) = self.attempt.state().current.as_mut() {
            current.step = step;
        }
    }

    /// Records the next step, unless the login was cancelled.
    pub(super) fn advance(&self, next: LoginStep) -> Result<(), AuthError> {
        let mut state = self.attempt.state();
        if let Some(current) = state.current.as_mut() {
            if current.cancelled {
                return Err(AuthError::Cancelled(current.step));
            }
            current.step = next;
        }
        Ok(())
    }

    /// The step the login was cancelled in, if it was.
    pub(super) fn cancelled_at(&self) -> Option<LoginStep> {
        self.attempt
            .state()
            .current
            .as_ref()
            .filter(|current| current.cancelled)
            .map(|current| current.step)
    }

    /// Ends once this login is cancelled, with the step it was in.
    pub(super) async fn cancelled(&self) -> LoginStep {
        loop {
            self.signal.notified().await;
            if let Some(step) = self.cancelled_at() {
                return step;
            }
        }
    }

    /// Runs the step that counts while the login goes on, unless it was
    /// cancelled, records the step it says follows and ends a hold. `step` runs
    /// under the lock, so it must not wait for anything, and a cancel is wholly
    /// before it or finds the login in the step that follows.
    pub(super) fn keep(
        &self,
        step: impl FnOnce() -> Result<LoginStep, AuthError>,
    ) -> Result<LoginStep, AuthError> {
        let mut state = self.attempt.state();
        if let Some(cancelled) = state.current.as_ref().filter(|current| current.cancelled) {
            return Err(AuthError::Cancelled(cancelled.step));
        }
        let next = step()?;
        if let Some(current) = state.current.as_mut() {
            current.step = next;
        }
        state.held = false;
        Ok(next)
    }

    /// Runs the step that keeps the login, unless it was cancelled. Once it
    /// worked there is nothing left to cancel. `step` runs under the lock, so
    /// it must not wait for anything.
    pub(super) fn finish<T>(
        &self,
        step: impl FnOnce() -> Result<T, AuthError>,
    ) -> Result<T, AuthError> {
        let mut state = self.attempt.state();
        if let Some(cancelled) = state.current.as_ref().filter(|current| current.cancelled) {
            return Err(AuthError::Cancelled(cancelled.step));
        }
        let kept = step()?;
        state.current = None;
        Ok(kept)
    }
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.attempt.state().current = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(running: &Running<'_>) -> (bool, Result<(), AuthError>) {
        let mut ran = false;
        let answer = running.finish(|| {
            ran = true;
            Ok(())
        });
        (ran, answer)
    }

    #[test]
    fn a_cancel_before_the_last_step_keeps_nothing() {
        let attempt = Attempt::default();
        let running = attempt.begin();
        running.reach(LoginStep::Finishing);

        assert!(attempt.cancel());

        assert_eq!(
            kept(&running),
            (false, Err(AuthError::Cancelled(LoginStep::Finishing)))
        );
    }

    #[test]
    fn after_the_last_step_there_is_nothing_to_cancel() {
        let attempt = Attempt::default();
        let running = attempt.begin();

        assert_eq!(kept(&running), (true, Ok(())));

        assert!(!attempt.cancel());
        assert_eq!(running.cancelled_at(), None);
    }

    #[test]
    fn a_last_step_that_fails_can_still_be_cancelled() {
        let attempt = Attempt::default();
        let running = attempt.begin();

        let failed: Result<(), _> = running.finish(|| Err(AuthError::Denied));

        assert_eq!(failed, Err(AuthError::Denied));
        assert!(attempt.cancel());
    }

    #[test]
    fn a_step_that_keeps_something_leaves_the_login_to_be_cancelled_later() {
        let attempt = Attempt::default();
        let running = attempt.begin();

        let next = running.keep(|| Ok(LoginStep::Waiting));

        assert_eq!(next, Ok(LoginStep::Waiting));
        assert!(attempt.cancel());

        assert_eq!(running.cancelled_at(), Some(LoginStep::Waiting));
        let refused = running.keep(|| Ok(LoginStep::Finishing));
        assert_eq!(refused, Err(AuthError::Cancelled(LoginStep::Waiting)));
    }

    #[test]
    fn a_cancel_reaches_only_the_login_under_way() {
        let attempt = Attempt::default();
        assert!(!attempt.cancel(), "nothing is under way");
        let first = attempt.begin();
        assert!(attempt.cancel());
        drop(first);

        assert!(!attempt.cancel(), "it ended");
        let next = attempt.begin();

        assert_eq!(next.cancelled_at(), None);
        assert_eq!(kept(&next), (true, Ok(())));
    }
}
