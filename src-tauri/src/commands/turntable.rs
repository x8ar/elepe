//! `turntable_state`, `turntable_load`, `turntable_choose_side`,
//! `turntable_choose_track`, `turntable_drop_needle`, `turntable_lift_needle`,
//! `turntable_flip` and `turntable_eject`.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{PortError, PortErrorKind, ShelfRepo};
use elepe_core::turntable::{Command, Fault, State, Unpaused};
use serde::Serialize;
use tauri::State as TauriState;
use tokio::time::timeout;
use ts_rs::TS;

use super::error::IpcError;
use super::shelf::AlbumSidesView;
use super::volume::{VolumeView, view_of};
use crate::album_check::AlbumCheck;
use crate::runtime::{DriverHandle, Look, PlayerVolume, TurntableView};

/// Event telling the webview that the turntable changed.
pub const STATE_EVENT: &str = "turntable://state";

/// Where the turntable is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum Phase {
    /// Nothing on the platter.
    Idle,
    /// A record is on, needle up, ready to play a side.
    Cued,
    /// The needle is down and the side is playing.
    Playing,
    /// The needle is lifted: paused.
    NeedleUp,
    /// The side ended and waits for a flip.
    Runout,
}

/// Why playback is not going as the listener asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum FaultCode {
    /// No Spotify device is available (the app is closed).
    NoDevice,
    /// The account needs Premium.
    PremiumRequired,
    /// The session is gone.
    LoggedOut,
    /// Spotify asked Elepé to slow down.
    RateLimited,
    /// Elepé's request quota is used up.
    QuotaExceeded,
    /// The player or the network cannot be reached.
    Unreachable,
    /// Anything else.
    Unexpected,
    /// A pause did not arrive, and Elepé will try again.
    PauseWillRetry,
    /// A pause did not arrive, and Elepé will not try again.
    PauseGivenUp,
}

/// What the turntable shows. Carries no URI, token or provider detail: the
/// record is named by its album id and the UI asks for its sides separately.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct TurntableSnapshot {
    /// Where the turntable is.
    pub phase: Phase,
    /// The album on the platter.
    pub album_id: Option<String>,
    /// Index of the side on the platter, into the album's sides.
    pub side: Option<u32>,
    /// Index of the track under the needle, within the side.
    pub track: Option<u32>,
    /// Position within that track, in milliseconds.
    pub track_ms: Option<u32>,
    /// Position within the side, in milliseconds.
    pub side_ms: Option<u32>,
    /// The problem to tell the listener about, if any.
    pub fault: Option<FaultCode>,
    /// Whether a playable side follows this one (offer the flip).
    pub has_next_side: bool,
    /// Polling is paused after the request quota ran out.
    pub polling_suspended: bool,
    /// The device's volume as the last poll saw it, or `null` until a poll
    /// has seen the player (not "no device": the UI keeps the level it has).
    /// Changing it is `volume_set`, which is not part of the turntable.
    pub volume: Option<VolumeView>,
}

const fn phase_of(state: State) -> Phase {
    match state {
        State::Idle => Phase::Idle,
        State::Cued { .. } => Phase::Cued,
        State::Playing { .. } => Phase::Playing,
        State::NeedleUp { .. } => Phase::NeedleUp,
        State::Runout { .. } => Phase::Runout,
    }
}

const fn fault_code(fault: Fault) -> FaultCode {
    match fault {
        Fault::NoDevice => FaultCode::NoDevice,
        Fault::PremiumRequired => FaultCode::PremiumRequired,
        Fault::Unauthorized => FaultCode::LoggedOut,
        Fault::RateLimited => FaultCode::RateLimited,
        Fault::QuotaExceeded => FaultCode::QuotaExceeded,
        Fault::Unreachable => FaultCode::Unreachable,
        // A fixed volume is reported by `volume_set`; it never reaches a record.
        Fault::VolumeUnsupported | Fault::Unexpected => FaultCode::Unexpected,
    }
}

const fn unpaused_code(unpaused: Unpaused) -> FaultCode {
    match unpaused {
        Unpaused::WillRetry => FaultCode::PauseWillRetry,
        Unpaused::GivenUp => FaultCode::PauseGivenUp,
    }
}

/// A position or index for the wire; a value too large for it saturates.
fn wire<T: TryInto<u32>>(value: T) -> u32 {
    value.try_into().unwrap_or(u32::MAX)
}

/// The snapshot the webview gets for a driver view.
pub fn snapshot_from(view: &TurntableView) -> TurntableSnapshot {
    TurntableSnapshot {
        phase: phase_of(view.state),
        album_id: view.album_id.clone(),
        side: view.state.side().map(wire),
        track: view.position.map(|p| wire(p.track)),
        track_ms: view.position.map(|p| wire(p.track_ms)),
        side_ms: view.position.map(|p| wire(p.side_ms)),
        // What the listener's own command ran into comes first.
        fault: view
            .fault
            .map(fault_code)
            .or_else(|| view.unpaused.map(unpaused_code)),
        has_next_side: view.has_next_side,
        polling_suspended: view.polling_suspended,
        volume: match view.volume {
            PlayerVolume::NotSeen => None,
            PlayerVolume::NoDevice => Some(view_of(None)),
            PlayerVolume::Device(volume) => Some(view_of(Some(volume))),
        },
    }
}

/// An index from the wire. One too large for this platform cannot name a
/// side or track, so it becomes an index that no record has.
fn index(value: u32) -> usize {
    usize::try_from(value).unwrap_or(usize::MAX)
}

/// How long closing the app waits for the record to be put back, and then for
/// the listening history to be written.
pub const EXIT_GRACE: Duration = Duration::from_secs(3);

/// The turntable use cases behind the commands.
///
/// Rust owns the truth: every command returns the turntable as the driver
/// reports it once the command has run, and the same snapshots arrive on
/// [`STATE_EVENT`]. Problems with the player (no device, no Premium, a lost
/// session) are not command failures: they are a [`FaultCode`] on the
/// snapshot, because the record stays on the platter.
pub struct TurntableService {
    driver: DriverHandle,
    repo: Arc<dyn ShelfRepo>,
}

impl TurntableService {
    /// Wires the use cases to the driver and the shelf.
    pub fn new(driver: DriverHandle, repo: Arc<dyn ShelfRepo>) -> Self {
        Self { driver, repo }
    }

    /// The driver of this turntable, for an install, which puts the record
    /// back through it.
    pub(crate) fn driver(&self) -> DriverHandle {
        self.driver.clone()
    }

    async fn run(&self, command: Command) -> Result<TurntableSnapshot, IpcError> {
        let view = self
            .driver
            .command(command)
            .await
            .map_err(|error| IpcError::from(&error))?;
        Ok(snapshot_from(&view))
    }

    /// The turntable as it is now.
    pub async fn state(&self) -> Result<TurntableSnapshot, IpcError> {
        let view = self
            .driver
            .view()
            .await
            .map_err(|error| IpcError::from(&error))?;
        Ok(snapshot_from(&view))
    }

    /// Looks at the player for a window that got the focus:
    /// [`DriverHandle::look`].
    pub async fn look(&self) -> Result<Look, IpcError> {
        self.driver
            .look()
            .await
            .map_err(|error| IpcError::from(&error))
    }

    /// The sides of `album_id` as the record on the platter was pressed, or
    /// `None` when that album is not on the platter.
    pub async fn pressed_sides(&self, album_id: &str) -> Result<Option<AlbumSidesView>, IpcError> {
        let pressing = self
            .driver
            .pressing()
            .await
            .map_err(|error| IpcError::from(&error))?;
        Ok(pressing
            .filter(|(album, _)| album.id == album_id)
            .map(|(album, plan)| AlbumSidesView::pressed(&album, &plan)))
    }

    /// Puts an album from the shelf on the platter. Starts nothing.
    pub async fn load(&self, album_id: &str) -> Result<TurntableSnapshot, IpcError> {
        let album = self
            .repo
            .get(album_id)
            .await
            .map_err(|error| IpcError::from(&error))?
            .ok_or_else(|| {
                IpcError::from(&PortError::new(PortErrorKind::NotFound, "unknown album"))
            })?;
        let plan = pack(&album.tracks, PackingPolicy::default());
        self.run(Command::Load { album, plan }).await
    }

    /// Lowers the needle: resumes where it was lifted, or starts at the cued
    /// track of the side on the platter. Choosing where is `choose_side` and
    /// `choose_track`, which never play.
    pub async fn drop_needle(&self) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::DropNeedle { track: None }).await
    }

    /// Puts a side on the platter, cued at its first track. Needs the needle
    /// up (cued, lifted or at a runout) and never plays.
    pub async fn choose_side(&self, side: u32) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::SelectSide(index(side))).await
    }

    /// Cues the needle at a track of the side on the platter. Needs the needle
    /// up (cued or lifted) and never plays.
    pub async fn choose_track(&self, track: u32) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::SelectTrack(index(track))).await
    }

    /// Lifts the needle: pause.
    pub async fn lift_needle(&self) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::LiftNeedle).await
    }

    /// Turns the record over after a runout. On the last side there is nothing
    /// to turn to (`NOT_ALLOWED`); putting the record back is [`Self::eject`].
    pub async fn flip(&self) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::Flip).await
    }

    /// Puts the record back in its sleeve.
    pub async fn eject(&self) -> Result<TurntableSnapshot, IpcError> {
        self.run(Command::Eject).await
    }

    /// Closing the app lifts the needle and puts the record back, so the
    /// listener's player settings are handed back too. It then lets the one
    /// try of an owed pause happen, and a read under way end
    /// ([`DriverHandle::settled`]). Best effort and bounded as a whole: a stuck
    /// player never keeps the app from closing.
    pub async fn put_back_for_exit(&self) {
        let closing = async {
            self.driver.command(Command::Eject).await?;
            self.driver.settled().await
        };
        match timeout(EXIT_GRACE, closing).await {
            Ok(Ok(())) => {}
            Ok(Err(error)) => {
                tracing::debug!(code = error.code(), "nothing to put back on exit");
            }
            Err(_) => tracing::warn!("the app closed before it was done with the player"),
        }
    }
}

/// Puts an album on the platter, checking it at use first. With a record
/// already on, the load is refused, so nothing is read for it.
pub async fn load_checked(
    check: &AlbumCheck,
    turntable: &TurntableService,
    album_id: &str,
) -> Result<TurntableSnapshot, IpcError> {
    if turntable.state().await?.album_id.is_none() {
        check.before_use(album_id).await;
    }
    turntable.load(album_id).await
}

/// Command: the turntable as it is now.
#[tauri::command]
pub async fn turntable_state(
    service: TauriState<'_, TurntableService>,
) -> Result<TurntableSnapshot, IpcError> {
    service.state().await
}

/// Command: puts an album from the shelf on the platter. Starts nothing.
#[tauri::command]
pub async fn turntable_load(
    service: TauriState<'_, TurntableService>,
    check: TauriState<'_, AlbumCheck>,
    album_id: String,
) -> Result<TurntableSnapshot, IpcError> {
    load_checked(&check, &service, &album_id).await
}

/// Command: puts a side of the record on the platter, needle up. Plays nothing.
#[tauri::command]
pub async fn turntable_choose_side(
    service: TauriState<'_, TurntableService>,
    side: u32,
) -> Result<TurntableSnapshot, IpcError> {
    service.choose_side(side).await
}

/// Command: cues the needle at a track of the side on the platter. Plays
/// nothing.
#[tauri::command]
pub async fn turntable_choose_track(
    service: TauriState<'_, TurntableService>,
    track: u32,
) -> Result<TurntableSnapshot, IpcError> {
    service.choose_track(track).await
}

/// Command: lowers the needle on the side on the platter, at the cued track
/// (or where it was lifted). It takes no arguments: an older webview that
/// still names a side or a track is tolerated, and the names are not read.
#[tauri::command]
pub async fn turntable_drop_needle(
    service: TauriState<'_, TurntableService>,
) -> Result<TurntableSnapshot, IpcError> {
    service.drop_needle().await
}

/// Command: lifts the needle.
#[tauri::command]
pub async fn turntable_lift_needle(
    service: TauriState<'_, TurntableService>,
) -> Result<TurntableSnapshot, IpcError> {
    service.lift_needle().await
}

/// Command: turns the record to its next side.
#[tauri::command]
pub async fn turntable_flip(
    service: TauriState<'_, TurntableService>,
) -> Result<TurntableSnapshot, IpcError> {
    service.flip().await
}

/// Command: puts the record back in its sleeve.
#[tauri::command]
pub async fn turntable_eject(
    service: TauriState<'_, TurntableService>,
) -> Result<TurntableSnapshot, IpcError> {
    service.eject().await
}

#[cfg(test)]
mod tests;
