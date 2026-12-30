//! The service of updates: it owns the clock, asks the source when a look is
//! due or asked for, downloads on a yes, sets the limits of both, installs
//! once everything is put away (see [`super::install`]), and keeps what
//! `update.json` keeps. What may happen is decided by [`Updates`].
//!
//! A copy with no source (every development copy) has no timer, writes nothing
//! and answers that updates are off, so no request can leave it.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::Clock;
use elepe_core::update::{
    Looked, Package, Phase, Problem, Progress, Received, UpdateAnswer, UpdateSource, Updates,
    Version,
};
use tokio::sync::{mpsc, watch};
use tokio::time::{Instant, sleep_until};

use super::file::UpdateFile;
use super::install::Source;
use crate::runtime::Hold;

/// From the showing of the window to the first look.
const FIRST_LOOK: Duration = Duration::from_secs(10);

/// How often the timer asks whether a look is due. Short, so that a computer
/// that slept looks soon after it wakes.
const WAKE: Duration = Duration::from_mins(1);

/// The longest a look may take, also one that never gets an answer.
const LOOK_LIMIT: Duration = Duration::from_secs(15);

/// The longest a download may take, from its start to the whole file.
const DOWNLOAD_LIMIT: Duration = Duration::from_mins(10);

/// The longest a download may go on with no new byte.
const SILENCE_LIMIT: Duration = Duration::from_secs(30);

/// The largest file that is taken. Far above any installer of Elepé: it only
/// ends an endless one, and copies already out cannot be told another number.
const SIZE_LIMIT: u64 = 200 * 1024 * 1024;

/// The least time from one published progress to the next: four a second.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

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
    /// The bytes of the download so far. None outside a download and before
    /// its first report.
    pub received: Option<u64>,
    /// The size the server announced for the download, if it did.
    pub total: Option<u64>,
    /// What went wrong last, if the listener is to be told.
    pub problem: Option<Problem>,
    /// This copy was updated, and its news were not seen yet.
    pub news: bool,
}

/// The updates of one run. A clone is the same service.
#[derive(Clone)]
pub struct UpdateService {
    inner: Arc<Inner>,
}

struct Inner {
    source: Option<Source>,
    file: UpdateFile,
    clock: Arc<dyn Clock>,
    state: Mutex<State>,
    /// The last snapshot, for whoever listens to changes.
    published: watch::Sender<Snapshot>,
}

struct State {
    updates: Updates,
    /// When the last look of this run started.
    last_look: Option<UtcMillis>,
    /// The look under way. Dropping this gives the look up: its task drops the
    /// future of the source, so a late answer is never taken. Whoever waits
    /// for the end of the look is woken by the same drop.
    look: Option<watch::Sender<()>>,
    /// The download under way. Dropping this gives it up, as for a look.
    download: Option<watch::Sender<()>>,
    /// How far the download under way has come.
    received: Option<Received>,
    /// This version is higher than the one whose news were seen.
    news: bool,
    /// The file does not say this version yet.
    keeps_version: bool,
    /// Elepé is closing: nothing starts from here on.
    closed: bool,
}

impl UpdateService {
    /// The service of a copy at version `installed`, which asks `source` and
    /// keeps `update.json` in `dir`. With no source nothing is read either.
    pub fn new(
        installed: Version,
        source: Option<Source>,
        dir: &Path,
        clock: Arc<dyn Clock>,
    ) -> Self {
        let file = UpdateFile::in_dir(dir);
        let remembered = source.as_ref().map(|_| file.load()).unwrap_or_default();
        let seen = remembered.news_seen;
        let state = State {
            // With nothing remembered it is a first install, not an update.
            news: seen
                .as_ref()
                .is_some_and(|seen| installed.cmp_precedence(seen).is_gt()),
            keeps_version: seen.as_ref() != Some(&installed),
            updates: Updates::new(installed, remembered.skipped),
            last_look: None,
            look: None,
            download: None,
            received: None,
            closed: false,
        };
        let published = watch::Sender::new(snapshot_of(source.is_some(), &state));
        Self {
            inner: Arc::new(Inner {
                source,
                file,
                clock,
                state: Mutex::new(state),
                published,
            }),
        }
    }

    /// Where updates stand now.
    pub fn snapshot(&self) -> Snapshot {
        self.snapshot_of(&self.state())
    }

    /// Tells of every change from now on. Progress comes at most four times a
    /// second, and a listener that is slow sees the latest snapshot only.
    pub fn changes(&self) -> watch::Receiver<Snapshot> {
        self.inner.published.subscribe()
    }

    /// The listener opened the news of this version: they are not told again.
    pub fn news_seen(&self) -> Snapshot {
        let mut state = self.state();
        if state.news {
            state.news = false;
            self.keep_version(&mut state);
        }
        self.publish(&state)
    }

    /// Writes this version as the one whose news were seen, once.
    fn keep_version(&self, state: &mut State) {
        if state.keeps_version {
            state.keeps_version = false;
            self.inner.file.save_news_seen(state.updates.installed());
        }
    }

    /// The timer. To be started when the window has been shown: it looks once
    /// shortly after, and again whenever 24 hours have passed since the last
    /// look. Returns at once when this copy has no source.
    pub async fn run(self) {
        if self.inner.source.is_none() {
            return;
        }
        {
            // A copy with no news to tell: the next version is an update of it.
            let mut state = self.state();
            if !state.news {
                self.keep_version(&mut state);
            }
        }
        tokio::time::sleep(FIRST_LOOK).await;
        while !self.state().closed {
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

    /// The listener's yes to `version`, which starts its download and returns
    /// at once. To be called from a task of the Tokio runtime. None when this
    /// copy has no source or is closing.
    pub fn start(&self, version: &Version, side_playing: bool) -> Option<UpdateAnswer> {
        let source = self.inner.source.clone()?;
        let mut state = self.state();
        if state.closed {
            return None;
        }
        let answer = state.updates.update(version, side_playing);
        if answer == UpdateAnswer::SidePlaying {
            not_installed(Problem::SidePlaying);
        }
        if answer == UpdateAnswer::Started {
            // The yes dropped a look under way, so its future goes too.
            state.look = None;
            let (end, dropped) = watch::channel(());
            state.download = Some(end);
            tokio::spawn(self.clone().watched(source, version.clone(), dropped));
        }
        self.publish(&state);
        Some(answer)
    }

    /// Puts `version` off until the next run, if it is on offer.
    pub fn not_now(&self, version: &Version) -> Snapshot {
        let mut state = self.state();
        state.updates.not_now(version);
        self.publish(&state)
    }

    /// Skips `version` for good, if it is on offer.
    pub fn skip(&self, version: &Version) -> Snapshot {
        let mut state = self.state();
        if state.updates.skip(version) {
            // Under the lock, so that two saves never write at once.
            self.inner.file.save_skipped(version);
        }
        self.publish(&state)
    }

    /// Elepé is closing: gives up the look or the download under way, without
    /// waiting for it, and starts nothing from here on. An install that is
    /// putting things away goes on to its end but starts no installer. Nothing
    /// of a download is on disk, so the next run finds nothing to resume.
    pub fn close(&self) {
        let mut state = self.state();
        state.closed = true;
        state.look = None;
        if state.download.take().is_some() {
            tracing::info!(code = "Closed", "the download of an update ended");
        }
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
        if state.closed {
            return None;
        }
        if state.updates.look(asked) {
            let now = self.inner.clock.now_utc();
            state.last_look = Some(now);
            self.inner.file.save_last_check(now);
            let (end, dropped) = watch::channel(());
            state.look = Some(end);
            tokio::spawn(self.clone().ask(source.updates, dropped));
            self.publish(&state);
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
        self.publish(&state);
    }

    /// The work of a yes, in a task of its own: a panic in it, or in the
    /// source, brings the offer back and leaves nothing under way.
    async fn watched(self, source: Source, version: Version, dropped: watch::Receiver<()>) {
        let work = tokio::spawn(self.clone().update(source, version, dropped));
        if work.await.is_err() {
            not_installed(Problem::Unknown);
            self.give_back(Problem::Unknown);
        }
    }

    /// Downloads `version` within the limits, unless the download is given up
    /// meanwhile, and installs what came of it.
    async fn update(self, source: Source, version: Version, mut dropped: watch::Receiver<()>) {
        let still_wanted = dropped.clone();
        let package = tokio::select! {
            biased;
            _ = dropped.changed() => None,
            received = self.receive(source.updates.as_ref(), &version) => {
                self.downloaded(&still_wanted, received)
            }
        };
        if let Some(package) = package {
            self.install(&source, package).await;
        }
    }

    /// Puts everything away and hands the file to the installer. When that
    /// cannot be done the file is dropped and the offer comes back.
    async fn install(&self, source: &Source, package: Package) {
        // Kept here and nowhere else: however the step ends, the turntable
        // takes records again.
        let hold = Arc::new(Hold);
        let quiet = source.listening.quiet(&hold).await;
        // Read under the lock, right before the file is handed over. Closing
        // says nothing: the goodbye of a close is under way.
        if self.state().closed {
            return;
        }
        let problem = match quiet {
            // The installer ends the process, so this returns only when it did
            // not start.
            Ok(()) => source.updates.install(package).await,
            Err(problem) => {
                not_installed(problem);
                problem
            }
        };
        // Before the offer is told of: records can go on from then.
        drop(hold);
        self.give_back(problem);
    }

    /// The update did not go through: the offer comes back with `problem`.
    fn give_back(&self, problem: Problem) {
        let mut state = self.state();
        state.download = None;
        state.received = None;
        state.updates.failed(problem);
        self.publish(&state);
    }

    /// The file of `version`, watched as it arrives. Returning drops the
    /// future of the source, and every byte it holds with it. Each download
    /// has its own channel, so a late report reaches no later one.
    async fn receive(
        &self,
        source: &dyn UpdateSource,
        version: &Version,
    ) -> Result<Package, Problem> {
        let (report, mut reports) = mpsc::unbounded_channel();
        let progress = Progress::new(move |received| {
            // Nobody listens once the download is given up.
            let _ = report.send(received);
        });
        let mut download = source.download(version, progress);
        let whole = Instant::now() + DOWNLOAD_LIMIT;
        let mut silent = Instant::now() + SILENCE_LIMIT;
        let mut bytes = 0;
        let mut published: Option<Instant> = None;
        loop {
            tokio::select! {
                biased;
                // First, so that a stream of reports cannot put it off.
                () = sleep_until(whole.min(silent)) => return Err(Problem::TimedOut),
                Some(received) = reports.recv() => {
                    within_size(received)?;
                    if received.bytes > bytes {
                        bytes = received.bytes;
                        silent = Instant::now() + SILENCE_LIMIT;
                    }
                    let due = published.is_none_or(|last| last.elapsed() >= PROGRESS_EVERY);
                    let mut state = self.state();
                    state.received = Some(received);
                    if due {
                        published = Some(Instant::now());
                        self.publish(&state);
                    }
                }
                result = &mut download => {
                    // What was reported with the last step counts too.
                    while let Ok(received) = reports.try_recv() {
                        within_size(received)?;
                    }
                    return result;
                }
            }
        }
    }

    /// Takes what a download came to, and gives the file to install, if any.
    fn downloaded(
        &self,
        still_wanted: &watch::Receiver<()>,
        result: Result<Package, Problem>,
    ) -> Option<Package> {
        let mut state = self.state();
        // As for a look: what was ready when it was given up is not taken.
        if still_wanted.has_changed().is_err() {
            return None;
        }
        state.download = None;
        state.received = None;
        let result = match result {
            // The machine refuses the file of another version.
            Ok(package) => state
                .updates
                .downloaded(package.version())
                .then_some(package)
                .ok_or(Problem::WrongVersion),
            Err(problem) => {
                state.updates.failed(problem);
                Err(problem)
            }
        };
        match &result {
            Ok(_) => tracing::info!(code = "Done", "the download of an update ended"),
            Err(problem) => {
                tracing::warn!(code = code(*problem), "the download of an update failed");
            }
        }
        self.publish(&state);
        result.ok()
    }

    fn snapshot_of(&self, state: &State) -> Snapshot {
        snapshot_of(self.inner.source.is_some(), state)
    }

    /// Tells the listeners, if anything changed, and gives the snapshot.
    /// Called under the lock, so that two changes are told in their order.
    fn publish(&self, state: &State) -> Snapshot {
        let snapshot = self.snapshot_of(state);
        self.inner.published.send_if_modified(|published| {
            let changed = *published != snapshot;
            published.clone_from(&snapshot);
            changed
        });
        snapshot
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.inner
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// Where updates stand, from the machine and the download under way.
fn snapshot_of(has_source: bool, state: &State) -> Snapshot {
    let updates = &state.updates;
    Snapshot {
        phase: has_source.then(|| updates.phase()),
        installed: updates.installed().clone(),
        offered: updates.offered().cloned(),
        received: state.received.map(|received| received.bytes),
        total: state.received.and_then(|received| received.total),
        problem: updates.problem(),
        news: state.news,
    }
}

/// Whether the announced and the received size are those of an installer.
fn within_size(received: Received) -> Result<(), Problem> {
    let largest = received.bytes.max(received.total.unwrap_or(0));
    if largest > SIZE_LIMIT {
        return Err(Problem::TooLarge);
    }
    Ok(())
}

/// The line of an update that the service refused or gave up. An installer
/// that did not start has the line of its source instead.
fn not_installed(problem: Problem) {
    tracing::warn!(code = code(problem), "an update was not installed");
}

/// The word of the log for `problem`.
pub(super) fn code(problem: Problem) -> &'static str {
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
