//! The service of updates: it owns the clock, asks the source when a look is
//! due or asked for, and keeps what `update.json` keeps. What may happen is
//! decided by [`Updates`].
//!
//! A copy with no source (every development copy) has no timer, writes nothing
//! and answers that updates are off, so no request can leave it.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::Clock;
use elepe_core::update::{Looked, Phase, Problem, UpdateSource, Updates, Version};
use tokio::sync::watch;

use super::file::UpdateFile;

/// From the showing of the window to the first look.
const FIRST_LOOK: Duration = Duration::from_secs(10);

/// How often the timer asks whether a look is due. Short, so that a computer
/// that slept looks soon after it wakes.
const WAKE: Duration = Duration::from_mins(1);

/// The longest a look may take, also one that never gets an answer.
const LOOK_LIMIT: Duration = Duration::from_secs(15);

/// The wall clock time from one look to the next, in milliseconds.
const DAY_MILLIS: i64 = 24 * 60 * 60 * 1000;

/// Where updates stand, as the screen may learn it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snapshot {
    /// None when this copy has no source: updates are off.
    pub phase: Option<Phase>,
    /// The version of this copy.
    pub installed: Version,
    /// The version that can be chosen, is downloading or is installing.
    pub offered: Option<Version>,
    /// What went wrong last, if the listener is to be told.
    pub problem: Option<Problem>,
}

/// The updates of one run. A clone is the same service.
#[derive(Clone)]
pub struct UpdateService {
    inner: Arc<Inner>,
}

struct Inner {
    source: Option<Arc<dyn UpdateSource>>,
    file: UpdateFile,
    clock: Arc<dyn Clock>,
    state: Mutex<State>,
}

struct State {
    updates: Updates,
    /// When the last look of this run started.
    last_look: Option<UtcMillis>,
    /// The look under way. Dropping this gives the look up: its task drops the
    /// future of the source, so a late answer is never taken. Whoever waits
    /// for the end of the look is woken by the same drop.
    look: Option<watch::Sender<()>>,
}

impl UpdateService {
    /// The service of a copy at version `installed`, which asks `source` and
    /// keeps `update.json` in `dir`. With no source nothing is read either.
    pub fn new(
        installed: Version,
        source: Option<Arc<dyn UpdateSource>>,
        dir: &Path,
        clock: Arc<dyn Clock>,
    ) -> Self {
        let file = UpdateFile::in_dir(dir);
        let skipped = source.as_ref().and_then(|_| file.load().skipped);
        Self {
            inner: Arc::new(Inner {
                source,
                file,
                clock,
                state: Mutex::new(State {
                    updates: Updates::new(installed, skipped),
                    last_look: None,
                    look: None,
                }),
            }),
        }
    }

    /// Where updates stand now.
    pub fn snapshot(&self) -> Snapshot {
        self.snapshot_of(&self.state())
    }

    /// The timer. To be started when the window has been shown: it looks once
    /// shortly after, and again whenever 24 hours have passed since the last
    /// look. Returns at once when this copy has no source.
    pub async fn run(self) {
        if self.inner.source.is_none() {
            return;
        }
        tokio::time::sleep(FIRST_LOOK).await;
        loop {
            if self.due() {
                // Nobody waits for the look of the timer.
                drop(self.begin(false));
            }
            tokio::time::sleep(WAKE).await;
        }
    }

    /// A look that the listener asked for. Returns when it has ended; a look
    /// already under way counts as asked for and is the one waited for.
    pub async fn check(&self) -> Snapshot {
        if let Some(mut end) = self.begin(true) {
            // An error is the end of the look: nothing is ever sent.
            let _ = end.changed().await;
        }
        self.snapshot()
    }

    /// Puts `version` off until the next run, if it is on offer.
    pub fn not_now(&self, version: &Version) -> Snapshot {
        let mut state = self.state();
        state.updates.not_now(version);
        self.snapshot_of(&state)
    }

    /// Skips `version` for good, if it is on offer.
    pub fn skip(&self, version: &Version) -> Snapshot {
        let mut state = self.state();
        if state.updates.skip(version) {
            // Under the lock, so that two saves never write at once.
            self.inner.file.save_skipped(version);
        }
        self.snapshot_of(&state)
    }

    /// Whether 24 hours of wall clock time have passed since the last look. A
    /// last look in the future, after a clock that was set back, is due too.
    fn due(&self) -> bool {
        let now = self.inner.clock.now_utc();
        self.state()
            .last_look
            .is_none_or(|last| !(0..DAY_MILLIS).contains(&now.0.saturating_sub(last.0)))
    }

    /// Starts a look unless one is under way, and gives what tells the end of
    /// the one under way. None when there is none to wait for.
    fn begin(&self, asked: bool) -> Option<watch::Receiver<()>> {
        let source = self.inner.source.clone()?;
        let mut state = self.state();
        if state.updates.look(asked) {
            let now = self.inner.clock.now_utc();
            state.last_look = Some(now);
            self.inner.file.save_last_check(now);
            let (end, dropped) = watch::channel(());
            state.look = Some(end);
            tokio::spawn(self.clone().ask(source, dropped));
        }
        state.look.as_ref().map(watch::Sender::subscribe)
    }

    /// Asks the source, and gives the answer to the machine unless the look
    /// was dropped meanwhile.
    async fn ask(self, source: Arc<dyn UpdateSource>, mut dropped: watch::Receiver<()>) {
        let still_wanted = dropped.clone();
        tokio::select! {
            biased;
            _ = dropped.changed() => {}
            // Over the limit, the future of the source is dropped.
            answer = tokio::time::timeout(LOOK_LIMIT, source.look()) => {
                self.looked(&still_wanted, answer.unwrap_or(Err(Problem::TimedOut)));
            }
        }
    }

    fn looked(&self, still_wanted: &watch::Receiver<()>, answer: Result<Option<Version>, Problem>) {
        let mut state = self.state();
        // Checked under the lock: an answer that was ready when the look was
        // dropped must not be taken as the answer of a later look.
        if still_wanted.has_changed().is_err() {
            return;
        }
        match state.updates.looked(answer) {
            Some(Looked::Failed(problem)) => {
                tracing::warn!(code = code(problem), "a look for an update failed");
            }
            Some(looked) => {
                let code = match looked {
                    Looked::Offer => "Offer",
                    Looked::UpToDate => "UpToDate",
                    Looked::Skipped => "Skipped",
                    Looked::PutOff => "PutOff",
                    Looked::Failed(problem) => code(problem),
                };
                tracing::info!(code, "a look for an update ended");
            }
            None => {}
        }
        state.look = None;
    }

    fn snapshot_of(&self, state: &State) -> Snapshot {
        let updates = &state.updates;
        Snapshot {
            phase: self.inner.source.is_some().then(|| updates.phase()),
            installed: updates.installed().clone(),
            offered: updates.offered().cloned(),
            problem: updates.problem(),
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.inner
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// The word of the log for `problem`.
fn code(problem: Problem) -> &'static str {
    match problem {
        Problem::TimedOut => "TimedOut",
        Problem::Unreachable => "Unreachable",
        Problem::BadAnswer => "BadAnswer",
        Problem::TooLarge => "TooLarge",
        Problem::BadSignature => "BadSignature",
        Problem::WrongVersion => "WrongVersion",
        Problem::SidePlaying => "SidePlaying",
        Problem::PlayerSilent => "PlayerSilent",
        Problem::HistoryNotWritten => "HistoryNotWritten",
        Problem::NotSaved => "NotSaved",
        Problem::NotLaunched => "NotLaunched",
        Problem::Unknown => "Unknown",
    }
}

#[cfg(test)]
mod tests;
