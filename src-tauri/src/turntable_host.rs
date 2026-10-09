//! Hosts the turntable driver inside the Tauri app.
//!
//! [`start`] builds the driver around the player it is given and runs it on
//! Tauri's async runtime. It issues no request: the driver does nothing until
//! a command arrives, so opening the app, logging in or loading the shelf
//! never plays anything. The driver's state changes reach the webview through
//! [`ForwardingSink`].
//!
//! Tauri's mock runtime cannot be linked into the unit-test binary on Windows
//! (it needs an application manifest), so the part that touches the real
//! window is one line, [`Broadcast`] for `AppHandle`, and everything around
//! it is tested with a recording stand-in.

use std::sync::Arc;

use elepe_core::ports::{PlaybackPort, ShelfRepo};
use tauri::{AppHandle, Emitter, Runtime};

use crate::commands::turntable::{STATE_EVENT, TurntableService, TurntableSnapshot, snapshot_from};
use crate::runtime::{Event, EventSink, RuntimeClock, driver};

/// Sends a snapshot to every window.
pub trait Broadcast: Send + Sync {
    /// Delivers `snapshot` on [`STATE_EVENT`]. A window that misses it still
    /// gets the truth from the next command result or event.
    fn broadcast(&self, snapshot: TurntableSnapshot);
}

impl<R: Runtime> Broadcast for AppHandle<R> {
    fn broadcast(&self, snapshot: TurntableSnapshot) {
        if let Err(error) = self.emit(STATE_EVENT, snapshot) {
            tracing::warn!(%error, "could not emit the turntable state event");
        }
    }
}

/// The snapshot to send the webview for an event, if the event is one it
/// shows. Listening history is persisted elsewhere; a failed pause is retried
/// by the driver and shows up in the state if it persists.
pub fn forward(event: &Event) -> Option<TurntableSnapshot> {
    match event {
        Event::State(view) => Some(snapshot_from(view)),
        Event::SideListened(_)
        | Event::AlbumHeardInFull { .. }
        | Event::RecordPutBack { .. }
        | Event::PauseFailed(_) => None,
    }
}

/// Forwards the driver's state changes to the windows.
pub struct ForwardingSink {
    out: Arc<dyn Broadcast>,
}

impl ForwardingSink {
    /// Sends what [`forward`] selects through `out`.
    pub fn new(out: Arc<dyn Broadcast>) -> Self {
        Self { out }
    }
}

impl EventSink for ForwardingSink {
    fn emit(&self, event: Event) {
        if let Some(snapshot) = forward(&event) {
            self.out.broadcast(snapshot);
        }
    }
}

/// Starts the driver around `playback`, announcing through `events`, and
/// returns the service the commands use. The driver stops when the service
/// is dropped.
pub fn start_with(
    events: Arc<dyn EventSink>,
    playback: Arc<dyn PlaybackPort>,
    repo: Arc<dyn ShelfRepo>,
) -> TurntableService {
    let (handle, task) = driver(playback, Arc::new(RuntimeClock::new()), events);
    tauri::async_runtime::spawn(task.run());
    TurntableService::new(handle, repo)
}

/// Starts the turntable for `app`: state changes go to its windows.
pub fn start<R: Runtime>(
    app: &AppHandle<R>,
    playback: Arc<dyn PlaybackPort>,
    repo: Arc<dyn ShelfRepo>,
) -> TurntableService {
    let events = ForwardingSink::new(Arc::new(app.clone()));
    start_with(Arc::new(events), playback, repo)
}

#[cfg(test)]
mod tests;
