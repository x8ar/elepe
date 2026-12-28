//! A source of updates driven by a script.

use std::collections::VecDeque;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex, Weak};
use std::task::{Context, Poll, Waker};

use async_trait::async_trait;

use super::lock;
use crate::update::{Package, Problem, Progress, Received, UpdateSource, Version};

/// A call received by [`FakeUpdateSource`], recorded for assertions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateCall {
    /// `look()`.
    Look,
    /// `download(version, _)`.
    Download(Version),
    /// `install(package)`, with the version of the package.
    Install(Version),
}

/// What the fake hands out as a downloaded file.
const FILE: &[u8] = b"made-up installer";

type LookResult = Result<Option<Version>, Problem>;

/// The version of the file a download gave, or why it gave none.
type DownloadResult = Result<Version, Problem>;

/// Where a held call waits for its answer.
#[derive(Debug)]
struct Slot<T>(Mutex<(Option<T>, Option<Waker>)>);

impl<T> Default for Slot<T> {
    fn default() -> Self {
        Self(Mutex::new((None, None)))
    }
}

impl<T> Slot<T> {
    fn answer(&self, answer: T) {
        let waker = {
            let mut slot = lock(&self.0);
            slot.0 = Some(answer);
            slot.1.take()
        };
        if let Some(waker) = waker {
            waker.wake();
        }
    }
}

/// The future of a held call. Dropping it gives the call up.
struct Held<T>(Arc<Slot<T>>);

impl<T> Future for Held<T> {
    type Output = T;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<T> {
        let mut slot = lock(&self.0.0);
        if let Some(answer) = slot.0.take() {
            Poll::Ready(answer)
        } else {
            slot.1 = Some(context.waker().clone());
            Poll::Pending
        }
    }
}

#[derive(Debug, Default)]
struct State {
    looks: VecDeque<LookResult>,
    last: Option<LookResult>,
    /// Calls wait for their answer.
    held: bool,
    /// Each held look, in the order of the calls.
    held_looks: Vec<Weak<Slot<LookResult>>>,
    /// The last held download: where it reports and where it waits.
    held_download: Option<(Arc<Progress>, Weak<Slot<DownloadResult>>)>,
    download_problem: Option<Problem>,
    calls: Vec<UpdateCall>,
}

/// Scriptable [`UpdateSource`] that records its calls. `look()` replays queued
/// results in order and then repeats the last one, or finds nothing. A download
/// succeeds unless [`FakeUpdateSource::fail_downloads_with`] is used. Nothing
/// is ever run: `install` answers [`Problem::NotLaunched`].
///
/// After [`FakeUpdateSource::hold`] a call waits until the test answers it,
/// which may be never, and a download reports only what the test says.
#[derive(Debug, Default)]
pub struct FakeUpdateSource {
    state: Mutex<State>,
}

impl FakeUpdateSource {
    /// Queues the next result of `look()`.
    pub fn push_look(&self, result: Result<Option<Version>, Problem>) {
        lock(&self.state).looks.push_back(result);
    }

    /// Makes every download fail with `problem`.
    pub fn fail_downloads_with(&self, problem: Problem) {
        lock(&self.state).download_problem = Some(problem);
    }

    /// Makes every later call wait for its answer.
    pub fn hold(&self) {
        lock(&self.state).held = true;
    }

    /// Answers the held look number `nth`, counted from 0. False when there is
    /// no such look or its future was dropped.
    pub fn answer_look(&self, nth: usize, result: LookResult) -> bool {
        let slot = lock(&self.state)
            .held_looks
            .get(nth)
            .and_then(Weak::upgrade);
        slot.inspect(|slot| slot.answer(result)).is_some()
    }

    /// Reports from the held download. False when there is none or its future
    /// was dropped.
    pub fn report(&self, received: Received) -> bool {
        let progress = lock(&self.state)
            .held_download
            .as_ref()
            .filter(|(_, slot)| slot.strong_count() > 0)
            .map(|(progress, _)| Arc::clone(progress));
        progress
            .inspect(|progress| progress.report(received))
            .is_some()
    }

    /// Ends the held download, with a file of the given version or a problem.
    /// False when there is none or its future was dropped.
    pub fn finish_download(&self, result: DownloadResult) -> bool {
        let slot = lock(&self.state)
            .held_download
            .as_ref()
            .and_then(|(_, slot)| slot.upgrade());
        slot.inspect(|slot| slot.answer(result)).is_some()
    }

    /// How many held calls are still waited for: not dropped.
    pub fn waiting(&self) -> usize {
        let state = lock(&self.state);
        let download = state.held_download.as_ref().map(|(_, slot)| slot);
        state
            .held_looks
            .iter()
            .map(Weak::strong_count)
            .chain(download.map(Weak::strong_count))
            .filter(|count| *count > 0)
            .count()
    }

    /// Every call so far, in order.
    pub fn calls(&self) -> Vec<UpdateCall> {
        lock(&self.state).calls.clone()
    }
}

#[async_trait]
impl UpdateSource for FakeUpdateSource {
    async fn look(&self) -> Result<Option<Version>, Problem> {
        let slot = {
            let mut state = lock(&self.state);
            state.calls.push(UpdateCall::Look);
            if !state.held {
                if let Some(next) = state.looks.pop_front() {
                    state.last = Some(next);
                }
                return state.last.clone().unwrap_or(Ok(None));
            }
            let slot = Arc::new(Slot::default());
            state.held_looks.push(Arc::downgrade(&slot));
            slot
        };
        Held(slot).await
    }

    async fn download(&self, version: &Version, progress: Progress) -> Result<Package, Problem> {
        let slot = Arc::new(Slot::default());
        let progress = Arc::new(progress);
        let (held, failed) = {
            let mut state = lock(&self.state);
            state.calls.push(UpdateCall::Download(version.clone()));
            if state.held {
                state.held_download = Some((Arc::clone(&progress), Arc::downgrade(&slot)));
            }
            (state.held, state.download_problem)
        };
        if held {
            let version = Held(slot).await?;
            return Ok(Package::new(version, FILE.to_vec()));
        }
        if let Some(problem) = failed {
            return Err(problem);
        }
        let size = u64::try_from(FILE.len()).unwrap_or(u64::MAX);
        progress.report(Received {
            bytes: size,
            total: Some(size),
        });
        Ok(Package::new(version.clone(), FILE.to_vec()))
    }

    async fn install(&self, package: Package) -> Problem {
        lock(&self.state)
            .calls
            .push(UpdateCall::Install(package.version().clone()));
        Problem::NotLaunched
    }
}
