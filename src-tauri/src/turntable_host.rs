//! Hosts the turntable driver inside the Tauri app.
//!
//! [`start`] builds the driver around the player it is given and runs it on
//! Tauri's async runtime. It issues no request: the driver does nothing until
//! a command arrives, so opening the app, logging in or loading the shelf
//! never plays anything. The driver's state changes reach the webview through
//! [`ForwardingSink`], and the same events feed the listening history through
//! the recorder (`crate::runtime::recorder`), which writes off the driver's
//! thread of control so a slow disk never delays the needle.
//!
//! Tauri's mock runtime cannot be linked into the unit-test binary on Windows
//! (it needs an application manifest), so the part that touches the real
//! window is one line, [`Broadcast`] for `AppHandle`, and everything around
//! it is tested with a recording stand-in.

use std::sync::Arc;

use elepe_core::ports::{ListenLog, PlaybackPort, ShelfRepo};
use tauri::{AppHandle, Emitter, Runtime};

use crate::commands::turntable::{STATE_EVENT, TurntableService, TurntableSnapshot, snapshot_from};
use crate::runtime::{Event, EventSink, RecorderSink, RuntimeClock, Tee, driver, recorder};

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

/// Starts the driver around `playback`, announcing to the windows through
/// `out` and to the listening history through `listens`. Returns the service
/// the commands use and the recorder, which the app flushes on exit. The
/// driver stops when the service is dropped.
pub fn start_with(
    out: Arc<dyn Broadcast>,
    playback: Arc<dyn PlaybackPort>,
    repo: Arc<dyn ShelfRepo>,
    listens: Arc<dyn ListenLog>,
) -> (TurntableService, Arc<RecorderSink>) {
    let clock = Arc::new(RuntimeClock::new());
    let (recorder, task) = recorder(listens, clock.clone());
    tauri::async_runtime::spawn(task.run());
    let recorder = Arc::new(recorder);
    let events = Tee::new(vec![Arc::new(ForwardingSink::new(out)), recorder.clone()]);
    let (handle, task) = driver(playback, clock, Arc::new(events));
    tauri::async_runtime::spawn(task.run());
    (TurntableService::new(handle, repo), recorder)
}

/// Starts the turntable for `app`: state changes go to its windows.
pub fn start<R: Runtime>(
    app: &AppHandle<R>,
    playback: Arc<dyn PlaybackPort>,
    repo: Arc<dyn ShelfRepo>,
    listens: Arc<dyn ListenLog>,
) -> (TurntableService, Arc<RecorderSink>) {
    start_with(Arc::new(app.clone()), playback, repo, listens)
}

#[cfg(test)]
mod tests;
