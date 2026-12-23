//! The recorder: turns the driver's events into the listen log.
//!
//! It never slows the driver down. [`RecorderSink`] stamps each event with the
//! wall-clock time it was emitted and hands it to a channel; [`RecorderTask`]
//! writes to the log at its own pace. Order is kept, so a side's listen always
//! reaches the log before the completion of its album.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::{AlbumListenStatus, Clock, ListenId, ListenLog, SideListen as StoredSide};
use elepe_core::turntable::{SideListen, State};
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;
use tracing::warn;

use super::view::{Event, EventSink};

/// The word the log gets for how a listen ended.
const fn outcome(status: AlbumListenStatus) -> &'static str {
    match status {
        AlbumListenStatus::InProgress => "InProgress",
        AlbumListenStatus::Complete => "Complete",
        AlbumListenStatus::Abandoned => "Abandoned",
    }
}

/// An album listen that has not been closed in the log yet.
struct Open {
    listen: ListenId,
    /// When the whole record was heard in full, once it was.
    completed_at: Option<UtcMillis>,
    /// The log has the final status.
    finished: bool,
}

/// Keeps the listen log in step with what the driver reports.
///
/// One album listen per placement of the record: the first side heard opens
/// it, every side joins it, hearing the whole record completes it and putting
/// the record back closes it as abandoned unless it was completed. A write
/// that fails is logged and never stops the next one.
pub struct Recorder {
    log: Arc<dyn ListenLog>,
    /// When the needle first went down in the run under way. A lift and a
    /// resume keep it; the side's listen ends it.
    run_started: Option<UtcMillis>,
    /// The listens of the placements still on (or just off) the platter.
    albums: HashMap<u64, Open>,
}

impl Recorder {
    /// A recorder writing to `log`.
    pub fn new(log: Arc<dyn ListenLog>) -> Self {
        Self {
            log,
            run_started: None,
            albums: HashMap::new(),
        }
    }

    /// Handles one event that happened at `at`.
    pub async fn record(&mut self, at: UtcMillis, event: Event) {
        match event {
            Event::State(view) => {
                if matches!(view.state, State::Playing { .. }) {
                    self.run_started.get_or_insert(at);
                }
            }
            Event::SideListened(listen) => self.side_listened(at, &listen).await,
            Event::AlbumHeardInFull {
                album_id,
                placement,
            } => self.heard_in_full(at, &album_id, placement).await,
            Event::RecordPutBack { placement, .. } => self.put_back(at, placement).await,
            Event::PauseFailed(_) => {}
        }
    }

    async fn side_listened(&mut self, at: UtcMillis, listen: &SideListen) {
        let started = self.run_started.take().unwrap_or(at);
        let Some(id) = self
            .listen_for(&listen.album_id, listen.placement, started)
            .await
        else {
            return;
        };
        let side = StoredSide {
            side_label: listen.side,
            started_at: started,
            ended_at: at,
            completed: listen.completed,
            skipped: listen.skipped,
        };
        if let Err(error) = self.log.record_side(id, side).await {
            warn!(kind = error.kind.code(), "a side listen was not recorded");
        }
    }

    async fn heard_in_full(&mut self, at: UtcMillis, album_id: &str, placement: u64) {
        let Some(id) = self.listen_for(album_id, placement, at).await else {
            return;
        };
        let finished = self.finish(id, AlbumListenStatus::Complete, at).await;
        if let Some(open) = self.albums.get_mut(&placement) {
            open.completed_at = Some(at);
            open.finished = finished;
        }
    }

    async fn put_back(&mut self, at: UtcMillis, placement: u64) {
        self.run_started = None;
        let Some(open) = self.albums.remove(&placement) else {
            return;
        };
        match open.completed_at {
            // The completion could not be written then: try again.
            Some(done) if !open.finished => {
                self.finish(open.listen, AlbumListenStatus::Complete, done)
                    .await;
            }
            Some(_) => {}
            None => {
                self.finish(open.listen, AlbumListenStatus::Abandoned, at)
                    .await;
            }
        }
    }

    /// The listen of `placement`, opened at `at` if it is the first thing
    /// heard of it. `None` when the log refuses to open it.
    async fn listen_for(
        &mut self,
        album_id: &str,
        placement: u64,
        at: UtcMillis,
    ) -> Option<ListenId> {
        if let Some(open) = self.albums.get(&placement) {
            return Some(open.listen);
        }
        match self.log.start_album(album_id, at).await {
            Ok(listen) => {
                self.albums.insert(
                    placement,
                    Open {
                        listen,
                        completed_at: None,
                        finished: false,
                    },
                );
                Some(listen)
            }
            Err(error) => {
                warn!(kind = error.kind.code(), "an album listen was not started");
                None
            }
        }
    }

    async fn finish(&self, listen: ListenId, status: AlbumListenStatus, at: UtcMillis) -> bool {
        match self.log.finish_album(listen, status, at).await {
            Ok(()) => true,
            Err(error) => {
                warn!(
                    kind = error.kind.code(),
                    outcome = outcome(status),
                    "an album listen was not closed"
                );
                false
            }
        }
    }
}

enum Message {
    Event(UtcMillis, Event),
    Flush(oneshot::Sender<()>),
}

/// The driver's side of the recorder.
pub struct RecorderSink {
    clock: Arc<dyn Clock>,
    sender: mpsc::UnboundedSender<Message>,
}

impl RecorderSink {
    /// Resolves once everything emitted before the call has been recorded.
    pub async fn flush(&self) {
        let (done, wait) = oneshot::channel();
        if self.sender.send(Message::Flush(done)).is_ok() {
            let _ = wait.await;
        }
    }
}

impl RecorderSink {
    /// [`flush`](Self::flush), but gives up after `grace`. Returns whether
    /// everything was written.
    pub async fn flush_within(&self, grace: Duration) -> bool {
        timeout(grace, self.flush()).await.is_ok()
    }
}

impl EventSink for RecorderSink {
    fn emit(&self, event: Event) {
        let _ = self
            .sender
            .send(Message::Event(self.clock.now_utc(), event));
    }
}

/// The task that writes to the log. Run it on the async runtime.
pub struct RecorderTask {
    recorder: Recorder,
    messages: mpsc::UnboundedReceiver<Message>,
}

impl RecorderTask {
    /// Records events until every sink is dropped.
    pub async fn run(mut self) {
        while let Some(message) = self.messages.recv().await {
            match message {
                Message::Event(at, event) => self.recorder.record(at, event).await,
                Message::Flush(done) => {
                    let _ = done.send(());
                }
            }
        }
    }
}

/// Builds a recorder: the sink to give the driver and the task to run.
pub fn recorder(log: Arc<dyn ListenLog>, clock: Arc<dyn Clock>) -> (RecorderSink, RecorderTask) {
    let (sender, messages) = mpsc::unbounded_channel();
    (
        RecorderSink { clock, sender },
        RecorderTask {
            recorder: Recorder::new(log),
            messages,
        },
    )
}

#[cfg(test)]
mod tests;
