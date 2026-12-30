//! `update_state`, `update_check`, `update_start`, `update_not_now`,
//! `update_skip` and `update_news_seen`: what the screen can ask about updates.
//!
//! A choice takes only a version, as text, and the version is only compared
//! with the offer: no address, file or signature can come from the screen,
//! and none goes to it. The rules are those of [`UpdateService`].
//!
//! Every change is also sent on [`STATE_EVENT`]. A window that misses one
//! reads the state with `update_state`.

use elepe_core::update::{Phase, Problem, UpdateAnswer as Answer, Version, parse_version};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio::sync::watch;
use ts_rs::TS;

use super::error::IpcError;
use super::turntable::{Phase as TurntablePhase, TurntableService};
use crate::update::service::{Snapshot, UpdateService};

/// Event telling the webview that updates stand elsewhere.
pub const STATE_EVENT: &str = "update://state";

/// Where updates stand.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum UpdatePhase {
    /// This copy does not look for updates.
    Off,
    /// Nothing is offered and nothing is known.
    Idle,
    /// A look is under way.
    Looking,
    /// The last look found nothing higher.
    UpToDate,
    /// A higher version can be chosen.
    Offered,
    /// The chosen version is being downloaded.
    Downloading,
    /// The downloaded version is being installed.
    Installing,
}

/// Why a look, a download or an install did not go through.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum UpdateProblem {
    /// A limit of time was reached.
    TimedOut,
    /// The address could not be reached.
    Unreachable,
    /// The answer is missing, incomplete or not in the expected form.
    BadAnswer,
    /// The file is larger than any installer of Elepé.
    TooLarge,
    /// The signature is missing or does not match the file.
    BadSignature,
    /// The signature does not carry the offered version.
    WrongVersion,
    /// A side is playing.
    SidePlaying,
    /// The player did not answer, so music may still sound.
    PlayerSilent,
    /// The listening history is still waiting to be written.
    HistoryNotWritten,
    /// The installer could not be saved.
    NotSaved,
    /// The installer did not start.
    NotLaunched,
    /// Anything else.
    Unknown,
}

/// What the screen may learn about updates. It carries no address, path or
/// signature.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct UpdateSnapshot {
    /// Where updates stand.
    pub phase: UpdatePhase,
    /// The version of this copy.
    pub installed: String,
    /// The version that can be chosen, is downloading or is installing.
    pub offered: Option<String>,
    /// The bytes of the download so far. `null` outside a download and before
    /// its first report.
    // A size stays far below the largest exact number of the screen.
    #[ts(type = "number | null")]
    pub received: Option<u64>,
    /// The size the server announced for the download, if it did.
    #[ts(type = "number | null")]
    pub total: Option<u64>,
    /// What went wrong last, if the listener is to be told.
    pub problem: Option<UpdateProblem>,
    /// This copy was updated, and its news were not seen yet.
    pub news: bool,
}

/// The answer to a yes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum UpdateAnswer {
    /// The download starts.
    Started,
    /// A download or an install is already under way.
    UnderWay,
    /// A side is playing, so nothing is downloaded.
    SidePlaying,
    /// That version is not on offer.
    NoOffer,
    /// This copy does not look for updates, or Elepé is closing.
    Off,
}

const fn phase_of(phase: Option<Phase>) -> UpdatePhase {
    match phase {
        None => UpdatePhase::Off,
        Some(Phase::Idle) => UpdatePhase::Idle,
        Some(Phase::Looking) => UpdatePhase::Looking,
        Some(Phase::UpToDate) => UpdatePhase::UpToDate,
        Some(Phase::Offered) => UpdatePhase::Offered,
        Some(Phase::Downloading) => UpdatePhase::Downloading,
        Some(Phase::Installing) => UpdatePhase::Installing,
    }
}

const fn problem_of(problem: Problem) -> UpdateProblem {
    match problem {
        Problem::TimedOut => UpdateProblem::TimedOut,
        Problem::Unreachable => UpdateProblem::Unreachable,
        Problem::BadAnswer => UpdateProblem::BadAnswer,
        Problem::TooLarge => UpdateProblem::TooLarge,
        Problem::BadSignature => UpdateProblem::BadSignature,
        Problem::WrongVersion => UpdateProblem::WrongVersion,
        Problem::SidePlaying => UpdateProblem::SidePlaying,
        Problem::PlayerSilent => UpdateProblem::PlayerSilent,
        Problem::HistoryNotWritten => UpdateProblem::HistoryNotWritten,
        Problem::NotSaved => UpdateProblem::NotSaved,
        Problem::NotLaunched => UpdateProblem::NotLaunched,
        Problem::Unknown => UpdateProblem::Unknown,
    }
}

/// The snapshot the webview gets for one of the service.
fn snapshot_from(snapshot: &Snapshot) -> UpdateSnapshot {
    UpdateSnapshot {
        phase: phase_of(snapshot.phase),
        installed: snapshot.installed.to_string(),
        offered: snapshot.offered.as_ref().map(Version::to_string),
        received: snapshot.received,
        total: snapshot.total,
        problem: snapshot.problem.map(problem_of),
        news: snapshot.news,
    }
}

/// Hands every change to `tell`, until the service is gone. Changes that come
/// faster than they are taken are told as the latest one only.
async fn forward(mut changes: watch::Receiver<Snapshot>, tell: impl Fn(UpdateSnapshot)) {
    while changes.changed().await.is_ok() {
        let snapshot = snapshot_from(&changes.borrow_and_update());
        tell(snapshot);
    }
}

/// Sends every change of the managed service to the windows from now on.
pub fn tell_windows<R: Runtime>(app: &AppHandle<R>) {
    // Now, so that no change falls between this call and the task's start.
    let changes = app.state::<UpdateService>().changes();
    let app = app.clone();
    tauri::async_runtime::spawn(forward(changes, move |snapshot| {
        if app.emit(STATE_EVENT, snapshot).is_err() {
            tracing::warn!("could not emit the update state event");
        }
    }));
}

/// Where updates stand now.
fn state(service: &UpdateService) -> UpdateSnapshot {
    snapshot_from(&service.snapshot())
}

/// Looks now, and answers when the look has ended.
async fn check(service: &UpdateService) -> UpdateSnapshot {
    snapshot_from(&service.check().await)
}

/// The yes to `version`. Whether a side plays is asked of the turntable; when
/// it does not answer, that error is the answer and nothing starts.
async fn start(
    service: &UpdateService,
    turntable: &TurntableService,
    version: &str,
) -> Result<UpdateAnswer, IpcError> {
    if service.snapshot().phase.is_none() {
        return Ok(UpdateAnswer::Off);
    }
    // A text that is no version names no offer.
    let Ok(version) = parse_version(version) else {
        return Ok(UpdateAnswer::NoOffer);
    };
    let side_playing = turntable.state().await?.phase == TurntablePhase::Playing;
    Ok(match service.start(&version, side_playing) {
        Some(Answer::Started) => UpdateAnswer::Started,
        Some(Answer::UnderWay) => UpdateAnswer::UnderWay,
        Some(Answer::SidePlaying) => UpdateAnswer::SidePlaying,
        Some(Answer::NoOffer) => UpdateAnswer::NoOffer,
        None => UpdateAnswer::Off,
    })
}

/// Puts `version` off until the next run, if it is the one on offer.
fn not_now(service: &UpdateService, version: &str) -> UpdateSnapshot {
    match parse_version(version) {
        Ok(version) => snapshot_from(&service.not_now(&version)),
        Err(_) => state(service),
    }
}

/// Skips `version` for good, if it is the one on offer.
fn skip(service: &UpdateService, version: &str) -> UpdateSnapshot {
    match parse_version(version) {
        Ok(version) => snapshot_from(&service.skip(&version)),
        Err(_) => state(service),
    }
}

/// Command: where updates stand now.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn update_state(service: State<'_, UpdateService>) -> UpdateSnapshot {
    state(&service)
}

/// Command: looks for a newer version, and answers when the look has ended.
#[tauri::command]
pub async fn update_check(service: State<'_, UpdateService>) -> Result<UpdateSnapshot, IpcError> {
    Ok(check(&service).await)
}

/// Command: the listener's yes to `version`. It answers as soon as the
/// download has started. It must stay `async`: the download is a task of the
/// runtime.
#[tauri::command]
pub async fn update_start(
    service: State<'_, UpdateService>,
    turntable: State<'_, TurntableService>,
    version: String,
) -> Result<UpdateAnswer, IpcError> {
    start(&service, &turntable, &version).await
}

/// Command: not now, for `version`.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn update_not_now(service: State<'_, UpdateService>, version: String) -> UpdateSnapshot {
    not_now(&service, &version)
}

/// Command: skip `version`.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn update_skip(service: State<'_, UpdateService>, version: String) -> UpdateSnapshot {
    skip(&service, &version)
}

/// Command: the listener opened the news of this version.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn update_news_seen(service: State<'_, UpdateService>) -> UpdateSnapshot {
    snapshot_from(&service.news_seen())
}

#[cfg(test)]
mod tests;
