//! What the driver tells the outside world.

use std::sync::Arc;

use elepe_core::ports::DeviceVolume;
use elepe_core::turntable::{Fault, Position, SideListen, State, Unpaused};

/// What the driver knows of the player's volume.
///
/// `NotSeen` is not `NoDevice`: before a poll has answered (a load, or an
/// eject, early in the session) the driver has not looked, so it must not
/// tell the listener that there is no device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayerVolume {
    /// No poll has answered yet.
    NotSeen,
    /// The last poll found no player.
    NoDevice,
    /// The last poll found a player with this volume.
    Device(DeviceVolume),
}

/// A snapshot of the turntable for the UI, taken at the instant it is emitted.
///
/// `position` is the estimate at that instant; a UI that wants a moving
/// needle interpolates from it until the next event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurntableView {
    /// Where the turntable is.
    pub state: State,
    /// The album on the platter.
    pub album_id: Option<String>,
    /// Where the needle is, when a record is on.
    pub position: Option<Position>,
    /// The problem the listener should be told about, if any.
    pub fault: Option<Fault>,
    /// Whether a playable side follows the current one (offer the flip).
    pub has_next_side: bool,
    /// Polling is suspended after the provider quota ran out.
    pub polling_suspended: bool,
    /// The device's volume as the last poll saw it, `NoDevice` when that poll
    /// found no player and `NotSeen` before any poll answered. The driver only
    /// copies it: volume is never part of the turntable.
    pub volume: PlayerVolume,
    /// What became of a pause that did not arrive, whether or not a record is
    /// on: see [`elepe_core::turntable::Turntable::unpaused`].
    pub unpaused: Option<Unpaused>,
}

/// Something that happened that the rest of the app may care about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// The turntable changed or was polled: the new view.
    State(TurntableView),
    /// A side was listened to (it ran out or the record was ejected). The
    /// history slice persists these.
    SideListened(SideListen),
    /// Every playable side was heard in full, in any order and without a
    /// skip. Sent once per placement of the record.
    AlbumHeardInFull {
        /// The album that was heard.
        album_id: String,
        /// The placement it was heard in; the same number marks its sides.
        placement: u64,
    },
    /// The record went back in its sleeve. Sent after the listen of the side
    /// that was under way, if any.
    RecordPutBack {
        /// The album that went back.
        album_id: String,
        /// The placement that ended; the same number marks its sides.
        placement: u64,
    },
    /// The player could not be paused. What is still to be done about it is in
    /// [`TurntableView::unpaused`].
    PauseFailed(Fault),
}

/// Receives the driver's events. The shell forwards them to the webview.
pub trait EventSink: Send + Sync {
    /// Handles one event. Must not block.
    fn emit(&self, event: Event);
}

/// Delivers every event to each of its sinks, in order.
pub struct Tee {
    sinks: Vec<Arc<dyn EventSink>>,
}

impl Tee {
    /// A sink that forwards to all of `sinks`.
    pub fn new(sinks: Vec<Arc<dyn EventSink>>) -> Self {
        Self { sinks }
    }
}

impl EventSink for Tee {
    fn emit(&self, event: Event) {
        for sink in &self.sinks {
            sink.emit(event.clone());
        }
    }
}
