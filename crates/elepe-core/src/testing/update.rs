//! A source of updates driven by a script.

use std::collections::VecDeque;
use std::sync::Mutex;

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

#[derive(Debug, Default)]
struct State {
    looks: VecDeque<Result<Option<Version>, Problem>>,
    last: Option<Result<Option<Version>, Problem>>,
    download_problem: Option<Problem>,
    calls: Vec<UpdateCall>,
}

/// Scriptable [`UpdateSource`] that records its calls. `look()` replays queued
/// results in order and then repeats the last one, or finds nothing. A download
/// succeeds unless [`FakeUpdateSource::fail_downloads_with`] is used. Nothing
/// is ever run: `install` answers [`Problem::NotLaunched`].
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

    /// Every call so far, in order.
    pub fn calls(&self) -> Vec<UpdateCall> {
        lock(&self.state).calls.clone()
    }
}

#[async_trait]
impl UpdateSource for FakeUpdateSource {
    async fn look(&self) -> Result<Option<Version>, Problem> {
        let mut state = lock(&self.state);
        state.calls.push(UpdateCall::Look);
        if let Some(next) = state.looks.pop_front() {
            state.last = Some(next);
        }
        state.last.clone().unwrap_or(Ok(None))
    }

    async fn download(&self, version: &Version, progress: Progress) -> Result<Package, Problem> {
        let failed = {
            let mut state = lock(&self.state);
            state.calls.push(UpdateCall::Download(version.clone()));
            state.download_problem
        };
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
