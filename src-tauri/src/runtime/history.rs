//! The recorder: turns the driver's events into the listen log.
//!
//! It never slows the driver down. [`RecorderSink`] stamps each event with the
//! wall-clock time it was emitted and hands it to a channel; [`RecorderTask`]
//! writes to the log at its own pace. Order is kept, so a side's listen always
//! reaches the log before the completion of its album.
//!
//! A write the log refuses is kept, with its own times, and tried again on the
//! next event and on a flush. What comes after it for the same placement waits
//! behind it; other placements are written as usual. The queue has no limit,
//! because dropping from it would lose history: it grows by a few bytes for
//! each side heard, so only as fast as someone can play records.

use std::collections::{BTreeMap, VecDeque};
use std::mem::replace;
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

/// One write the log still has to take for a listen.
enum Write {
    Side(StoredSide),
    Finish(AlbumListenStatus, UtcMillis),
}

/// The album listen of one placement, and what the log has not taken of it yet.
struct Listen {
    album_id: String,
    started_at: UtcMillis,
    /// `None` until the log has opened it.
    id: Option<ListenId>,
    /// In the order they happened.
    waiting: VecDeque<Write>,
    /// The whole record was heard in full.
    completed: bool,
    put_back: bool,
    /// The write first in line has failed and was warned about.
    warned: bool,
}

impl Listen {
    /// Writes what is waiting, in order, up to the first write that fails. A
    /// write leaves the queue only once the log has taken it, and each one is
    /// all or nothing, so none is made twice. A write that keeps failing is
    /// warned about once, however often it is tried.
    async fn write(&mut self, log: &dyn ListenLog) {
        let id = if let Some(id) = self.id {
            id
        } else {
            match log.start_album(&self.album_id, self.started_at).await {
                Ok(id) => {
                    self.warned = false;
                    *self.id.insert(id)
                }
                Err(error) => {
                    if !replace(&mut self.warned, true) {
                        warn!(kind = error.kind.code(), "an album listen was not started");
                    }
                    return;
                }
            }
        };
        while let Some(write) = self.waiting.front() {
            match write {
                Write::Side(side) => {
                    if let Err(error) = log.record_side(id, side.clone()).await {
                        if !replace(&mut self.warned, true) {
                            warn!(kind = error.kind.code(), "a side listen was not recorded");
                        }
                        return;
                    }
                }
                &Write::Finish(status, at) => {
                    if let Err(error) = log.finish_album(id, status, at).await {
                        if !replace(&mut self.warned, true) {
                            warn!(
                                kind = error.kind.code(),
                                outcome = outcome(status),
                                "an album listen was not closed"
                            );
                        }
                        return;
                    }
                }
            }
            self.waiting.pop_front();
            self.warned = false;
        }
    }

    /// The log has all of it.
    fn written(&self) -> bool {
        self.id.is_some() && self.waiting.is_empty()
    }
}

/// Keeps the listen log in step with what the driver reports.
///
/// One album listen per placement of the record: the first side heard opens
/// it, every side joins it, hearing the whole record completes it and putting
/// the record back closes it as abandoned unless it was completed. A write
/// that fails is logged and waits to be made again.
pub struct Recorder {
    log: Arc<dyn ListenLog>,
    /// When the needle first went down in the run under way. A lift and a
    /// resume keep it; the side's listen ends it.
    run_started: Option<UtcMillis>,
    /// The listens of the placements on the platter, and of those put back
    /// with writes still waiting. Oldest first.
    albums: BTreeMap<u64, Listen>,
}

impl Recorder {
    /// A recorder writing to `log`.
    pub fn new(log: Arc<dyn ListenLog>) -> Self {
        Self {
            log,
            run_started: None,
            albums: BTreeMap::new(),
        }
    }

    /// Handles one event that happened at `at`, then writes what is waiting.
    pub async fn record(&mut self, at: UtcMillis, event: Event) {
        match event {
            Event::State(view) => {
                if matches!(view.state, State::Playing { .. }) {
                    self.run_started.get_or_insert(at);
                }
            }
            Event::SideListened(listen) => self.side_listened(at, &listen),
            Event::AlbumHeardInFull {
                album_id,
                placement,
            } => self.heard_in_full(at, &album_id, placement),
            Event::RecordPutBack { placement, .. } => self.put_back(at, placement),
            Event::PauseFailed(_) => {}
        }
        self.write_waiting().await;
    }

    fn side_listened(&mut self, at: UtcMillis, listen: &SideListen) {
        let started = self.run_started.take().unwrap_or(at);
        let side = StoredSide {
            side_label: listen.side,
            started_at: started,
            ended_at: at,
            completed: listen.completed,
            skipped: listen.skipped,
        };
        self.listen_for(&listen.album_id, listen.placement, started)
            .waiting
            .push_back(Write::Side(side));
    }

    fn heard_in_full(&mut self, at: UtcMillis, album_id: &str, placement: u64) {
        let listen = self.listen_for(album_id, placement, at);
        listen.completed = true;
        listen
            .waiting
            .push_back(Write::Finish(AlbumListenStatus::Complete, at));
    }

    fn put_back(&mut self, at: UtcMillis, placement: u64) {
        self.run_started = None;
        let Some(listen) = self.albums.get_mut(&placement) else {
            return;
        };
        listen.put_back = true;
        if !listen.completed {
            listen
                .waiting
                .push_back(Write::Finish(AlbumListenStatus::Abandoned, at));
        }
    }

    /// The listen of `placement`, started at `at` if it is the first thing
    /// heard of it.
    fn listen_for(&mut self, album_id: &str, placement: u64, at: UtcMillis) -> &mut Listen {
        self.albums.entry(placement).or_insert_with(|| Listen {
            album_id: album_id.to_owned(),
            started_at: at,
            id: None,
            waiting: VecDeque::new(),
            completed: false,
            put_back: false,
            warned: false,
        })
    }

    /// Tries each placement once, and forgets those that are over.
    async fn write_waiting(&mut self) {
        for listen in self.albums.values_mut() {
            listen.write(self.log.as_ref()).await;
        }
        self.albums
            .retain(|_, listen| !(listen.put_back && listen.written()));
    }

    /// Nothing is waiting to be written.
    fn all_written(&self) -> bool {
        self.albums.values().all(Listen::written)
    }
}

enum Message {
    Event(UtcMillis, Event),
    Flush(oneshot::Sender<bool>),
}

/// The driver's side of the recorder.
pub struct RecorderSink {
    clock: Arc<dyn Clock>,
    sender: mpsc::UnboundedSender<Message>,
}

impl RecorderSink {
    /// Resolves once everything emitted before the call has been handled and
    /// what was waiting has been tried again. Returns whether all of it is in
    /// the log now.
    pub async fn flush(&self) -> bool {
        let (done, wait) = oneshot::channel();
        self.sender.send(Message::Flush(done)).is_ok() && wait.await.unwrap_or(false)
    }
}

impl RecorderSink {
    /// [`flush`](Self::flush), but gives up after `grace`, and then answers
    /// that not everything was written.
    pub async fn flush_within(&self, grace: Duration) -> bool {
        timeout(grace, self.flush()).await.unwrap_or(false)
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
                    self.recorder.write_waiting().await;
                    let _ = done.send(self.recorder.all_written());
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
