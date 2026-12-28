//! The recorder against an in-memory listen log: with hand-made events for
//! the rules, and behind the real driver for the whole listen.

use std::sync::{Arc, Mutex, PoisonError};

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{
    AlbumListenStatus, HeardAlbum, ListenId, ListenLog, PortError, PortErrorKind, PortResult,
    SideListen as StoredSide,
};
use elepe_core::testing::{FakeClock, InMemoryListenLog};
use elepe_core::turntable::{Command, SideListen, State};
use tokio::time::{Instant, sleep};

use super::{Recorder, outcome, recorder};
use crate::runtime::tests::{Bench, bench_with, elapse, ms, secs, short_record};
use crate::runtime::{Event, EventSink, PlayerVolume, RuntimeClock, TurntableView};
use crate::test_log::Log;

fn t(millis: i64) -> UtcMillis {
    UtcMillis(millis)
}

fn view(state: State) -> Event {
    Event::State(TurntableView {
        state,
        album_id: Some("lp".into()),
        position: None,
        fault: None,
        has_next_side: false,
        polling_suspended: false,
        volume: PlayerVolume::NotSeen,
        unpaused: None,
    })
}

fn playing() -> Event {
    view(State::Playing { side: 0 })
}

fn listened(album: &str, placement: u64, side: char, completed: bool) -> Event {
    Event::SideListened(SideListen {
        album_id: album.into(),
        placement,
        side,
        completed,
        skipped: false,
    })
}

fn heard(placement: u64) -> Event {
    Event::AlbumHeardInFull {
        album_id: "lp".into(),
        placement,
    }
}

fn put_back(placement: u64) -> Event {
    Event::RecordPutBack {
        album_id: "lp".into(),
        placement,
    }
}

fn side(label: char, started: i64, ended: i64, completed: bool) -> StoredSide {
    StoredSide {
        side_label: label,
        started_at: t(started),
        ended_at: t(ended),
        completed,
        skipped: false,
    }
}

fn rig() -> (Arc<InMemoryListenLog>, Recorder) {
    let log = Arc::new(InMemoryListenLog::default());
    (log.clone(), Recorder::new(log))
}

#[tokio::test]
async fn a_side_is_recorded_from_the_first_playing_state_to_the_end() {
    let (log, mut recorder) = rig();

    recorder
        .record(t(1_000), view(State::Cued { side: 0 }))
        .await;
    recorder.record(t(5_000), playing()).await;
    recorder.record(t(9_000), playing()).await;
    recorder
        .record(t(125_000), listened("lp", 1, 'A', true))
        .await;

    let listens = log.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(listens[0].album_id, "lp");
    assert_eq!(listens[0].started_at, t(5_000));
    assert_eq!(listens[0].status, AlbumListenStatus::InProgress);
    assert_eq!(listens[0].sides, [side('A', 5_000, 125_000, true)]);
}

#[tokio::test]
async fn a_lift_and_resume_keeps_the_moment_the_needle_first_dropped() {
    let (log, mut recorder) = rig();

    recorder.record(t(5_000), playing()).await;
    recorder
        .record(t(20_000), view(State::NeedleUp { side: 0 }))
        .await;
    recorder.record(t(90_000), playing()).await;
    recorder
        .record(t(150_000), listened("lp", 1, 'A', true))
        .await;

    assert_eq!(log.listens()[0].sides, [side('A', 5_000, 150_000, true)]);
}

#[tokio::test]
async fn the_next_side_starts_its_own_run_under_the_same_album_listen() {
    let (log, mut recorder) = rig();

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(70_000), playing()).await;
    recorder
        .record(t(130_000), listened("lp", 1, 'B', true))
        .await;

    let listens = log.listens();
    assert_eq!(listens.len(), 1, "one album listen per placement");
    assert_eq!(
        listens[0].sides,
        [
            side('A', 1_000, 61_000, true),
            side('B', 70_000, 130_000, true)
        ]
    );
}

#[tokio::test]
async fn a_side_without_a_playing_state_is_stamped_with_the_moment_it_was_reported() {
    let (log, mut recorder) = rig();

    recorder
        .record(t(40_000), listened("lp", 1, 'A', false))
        .await;

    let listens = log.listens();
    assert_eq!(listens[0].started_at, t(40_000));
    assert_eq!(listens[0].sides, [side('A', 40_000, 40_000, false)]);
}

#[tokio::test]
async fn a_run_does_not_leak_into_the_next_one() {
    let (log, mut recorder) = rig();

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    // Side B is reported with no Playing state seen since side A ended.
    recorder
        .record(t(200_000), listened("lp", 1, 'B', false))
        .await;

    assert_eq!(
        log.listens()[0].sides[1],
        side('B', 200_000, 200_000, false)
    );
}

#[tokio::test]
async fn hearing_the_album_in_full_completes_its_listen() {
    let (log, mut recorder) = rig();

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;

    let listens = log.listens();
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    assert_eq!(listens[0].completed_at, Some(t(61_000)));
}

#[tokio::test]
async fn putting_a_finished_record_back_keeps_it_complete() {
    let (log, mut recorder) = rig();
    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;

    recorder.record(t(99_000), put_back(1)).await;

    let listens = log.listens();
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    assert_eq!(listens[0].completed_at, Some(t(61_000)));
}

#[tokio::test]
async fn putting_the_record_back_early_abandons_the_listen() {
    let (log, mut recorder) = rig();
    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;

    recorder.record(t(70_000), put_back(1)).await;

    let listens = log.listens();
    assert_eq!(listens[0].status, AlbumListenStatus::Abandoned);
    assert_eq!(listens[0].sides.len(), 1);
}

#[tokio::test]
async fn a_record_put_back_without_being_played_leaves_no_listen() {
    let (log, mut recorder) = rig();

    recorder
        .record(t(1_000), view(State::Cued { side: 0 }))
        .await;
    recorder.record(t(2_000), put_back(1)).await;

    assert_eq!(log.listens(), []);
}

#[tokio::test]
async fn the_same_record_put_on_again_is_a_new_listen() {
    let (log, mut recorder) = rig();

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;
    recorder.record(t(62_000), put_back(1)).await;
    recorder.record(t(100_000), playing()).await;
    recorder
        .record(t(110_000), listened("lp", 2, 'A', false))
        .await;
    recorder.record(t(111_000), put_back(2)).await;

    let statuses: Vec<_> = log.listens().iter().map(|l| l.status).collect();
    assert_eq!(
        statuses,
        [AlbumListenStatus::Complete, AlbumListenStatus::Abandoned]
    );
}

#[tokio::test]
async fn a_lifted_run_that_is_put_back_is_recorded_with_its_first_moment() {
    let (log, mut recorder) = rig();

    recorder.record(t(5_000), playing()).await;
    recorder
        .record(t(20_000), view(State::NeedleUp { side: 0 }))
        .await;
    recorder
        .record(t(90_000), listened("lp", 1, 'A', false))
        .await;
    recorder.record(t(90_000), put_back(1)).await;

    let listens = log.listens();
    assert_eq!(listens[0].sides, [side('A', 5_000, 90_000, false)]);
    assert_eq!(listens[0].status, AlbumListenStatus::Abandoned);
}

/// A listen log that fails the first calls it is told to, and every start of
/// the album it is told to refuse.
#[derive(Default)]
struct Flaky {
    inner: InMemoryListenLog,
    failures: Mutex<Failures>,
    refused: Mutex<Option<&'static str>>,
}

#[derive(Default)]
struct Failures {
    start: u32,
    side: u32,
    finish: u32,
}

impl Flaky {
    fn failing(failures: Failures) -> Arc<Self> {
        Arc::new(Self {
            failures: Mutex::new(failures),
            ..Self::default()
        })
    }

    fn refuse(&self, album: Option<&'static str>) {
        *self.refused.lock().unwrap_or_else(PoisonError::into_inner) = album;
    }

    fn fail(&self, count: impl FnOnce(&mut Failures) -> &mut u32) -> PortResult<()> {
        let mut failures = self.failures.lock().unwrap_or_else(PoisonError::into_inner);
        let left = count(&mut failures);
        if *left > 0 {
            *left -= 1;
            return Err(PortError::new(PortErrorKind::Storage, "disk full"));
        }
        Ok(())
    }
}

#[async_trait]
impl ListenLog for Flaky {
    async fn start_album(&self, album_id: &str, at: UtcMillis) -> PortResult<ListenId> {
        self.fail(|f| &mut f.start)?;
        if *self.refused.lock().unwrap_or_else(PoisonError::into_inner) == Some(album_id) {
            return Err(PortError::new(PortErrorKind::Storage, "disk full"));
        }
        self.inner.start_album(album_id, at).await
    }

    async fn record_side(&self, listen: ListenId, side: StoredSide) -> PortResult<()> {
        self.fail(|f| &mut f.side)?;
        self.inner.record_side(listen, side).await
    }

    async fn finish_album(
        &self,
        listen: ListenId,
        status: AlbumListenStatus,
        at: UtcMillis,
    ) -> PortResult<()> {
        self.fail(|f| &mut f.finish)?;
        self.inner.finish_album(listen, status, at).await
    }

    async fn heard_in_full(&self, limit: usize) -> PortResult<Vec<HeardAlbum>> {
        self.inner.heard_in_full(limit).await
    }
}

#[tokio::test]
async fn a_start_that_failed_is_tried_again_and_keeps_its_times() {
    let log = Flaky::failing(Failures {
        start: 1,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    assert_eq!(log.inner.listens(), []);
    // The next event tries it again, long after it happened.
    recorder.record(t(70_000), playing()).await;
    recorder
        .record(t(130_000), listened("lp", 1, 'B', true))
        .await;

    let listens = log.inner.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(listens[0].started_at, t(1_000));
    assert_eq!(
        listens[0].sides,
        [
            side('A', 1_000, 61_000, true),
            side('B', 70_000, 130_000, true)
        ]
    );
}

#[tokio::test]
async fn a_failed_side_holds_the_completion_back_until_it_is_written() {
    let log = Flaky::failing(Failures {
        side: 2,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;
    let listens = log.inner.listens();
    assert_eq!(listens[0].sides, []);
    assert_eq!(listens[0].status, AlbumListenStatus::InProgress);

    recorder.record(t(99_000), put_back(1)).await;

    let listens = log.inner.listens();
    assert_eq!(listens[0].sides, [side('A', 1_000, 61_000, true)]);
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    assert_eq!(listens[0].completed_at, Some(t(61_000)));
}

#[tokio::test]
async fn later_writes_wait_in_order_and_each_is_written_once() {
    let log = Flaky::failing(Failures {
        side: 3,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(70_000), playing()).await;
    recorder
        .record(t(80_000), listened("lp", 1, 'B', false))
        .await;
    assert_eq!(log.inner.listens()[0].sides, []);

    recorder.record(t(90_000), put_back(1)).await;
    recorder.record(t(95_000), playing()).await;

    let listens = log.inner.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(
        listens[0].sides,
        [
            side('A', 1_000, 61_000, true),
            side('B', 70_000, 80_000, false)
        ]
    );
    assert_eq!(listens[0].status, AlbumListenStatus::Abandoned);
}

#[tokio::test]
async fn a_placement_that_cannot_be_written_does_not_hold_up_the_others() {
    let log = Flaky::failing(Failures::default());
    log.refuse(Some("stuck"));
    let mut recorder = Recorder::new(log.clone());

    recorder
        .record(t(1_000), listened("stuck", 1, 'A', false))
        .await;
    recorder
        .record(
            t(2_000),
            Event::RecordPutBack {
                album_id: "stuck".into(),
                placement: 1,
            },
        )
        .await;
    recorder
        .record(t(3_000), listened("lp", 2, 'A', false))
        .await;

    let albums = |log: &Flaky| -> Vec<(String, UtcMillis)> {
        log.inner
            .listens()
            .into_iter()
            .map(|l| (l.album_id, l.started_at))
            .collect()
    };
    assert_eq!(albums(&log), [("lp".to_owned(), t(3_000))]);

    log.refuse(None);
    recorder.record(t(4_000), playing()).await;

    assert_eq!(
        albums(&log),
        [("lp".to_owned(), t(3_000)), ("stuck".to_owned(), t(1_000))]
    );
    let stuck = &log.inner.listens()[1];
    assert_eq!(stuck.sides, [side('A', 1_000, 1_000, false)]);
    assert_eq!(stuck.status, AlbumListenStatus::Abandoned);
}

#[tokio::test]
async fn a_flush_tries_a_waiting_write_again() {
    let log = Flaky::failing(Failures {
        side: 1,
        ..Failures::default()
    });
    let (sink, task) = recorder(log.clone(), Arc::new(FakeClock::new(t(1_000))));
    let running = tokio::spawn(task.run());

    sink.emit(listened("lp", 1, 'A', false));
    sink.flush().await;

    assert_eq!(
        log.inner.listens()[0].sides,
        [side('A', 1_000, 1_000, false)]
    );
    running.abort();
}

#[tokio::test]
async fn a_write_that_keeps_failing_is_warned_about_once_by_its_kind() {
    Log::listen();
    let log = Flaky::failing(Failures {
        side: 4,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());

    recorder
        .record(t(1_000), listened("lp", 1, 'A', true))
        .await;
    for at in 2..5 {
        recorder.record(t(at), playing()).await;
    }

    let warned = Log::shipped();
    assert_eq!(warned.len(), 1, "{warned:?}");
    assert!(warned[0].contains("a side listen was not recorded"));
    assert!(warned[0].contains("kind=\"Storage\""), "{}", warned[0]);
    assert!(!warned[0].contains("disk full"));
    assert!(!warned[0].contains("lp"));

    // Written at last. A later write that fails is warned about in its turn.
    recorder.record(t(5), playing()).await;
    assert_eq!(log.inner.listens()[0].sides.len(), 1);
    log.refuse(Some("other"));
    recorder.record(t(6), listened("other", 2, 'A', true)).await;
    recorder.record(t(7), playing()).await;

    assert_eq!(Log::lines_with("an album listen was not started"), 1);
    assert_eq!(Log::shipped().len(), 2);
}

#[tokio::test]
async fn a_completion_that_failed_is_retried_when_the_record_goes_back() {
    let log = Flaky::failing(Failures {
        finish: 1,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());
    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;
    assert_eq!(log.inner.listens()[0].status, AlbumListenStatus::InProgress);

    recorder.record(t(99_000), put_back(1)).await;

    let listens = log.inner.listens();
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    assert_eq!(listens[0].completed_at, Some(t(61_000)));
}

#[tokio::test]
async fn hearing_in_full_after_a_lost_start_still_records_the_album() {
    let log = Flaky::failing(Failures {
        start: 1,
        ..Failures::default()
    });
    let mut recorder = Recorder::new(log.clone());

    recorder.record(t(1_000), playing()).await;
    recorder
        .record(t(61_000), listened("lp", 1, 'A', true))
        .await;
    recorder.record(t(61_000), heard(1)).await;

    let listens = log.inner.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    assert_eq!(listens[0].completed_at, Some(t(61_000)));
}

#[tokio::test]
async fn events_are_stamped_when_they_are_emitted_not_when_they_are_written() {
    let log = Arc::new(InMemoryListenLog::default());
    let clock = Arc::new(FakeClock::new(t(1_000)));
    let (sink, task) = recorder(log.clone(), clock.clone());

    sink.emit(playing());
    clock.advance(secs(60));
    sink.emit(listened("lp", 1, 'A', true));
    // Nothing has been written yet: the task has not run.
    assert_eq!(log.listens(), []);
    let running = tokio::spawn(task.run());
    sink.flush().await;

    assert_eq!(log.listens()[0].sides, [side('A', 1_000, 61_000, true)]);
    running.abort();
}

#[tokio::test]
async fn flushing_waits_for_the_events_emitted_before_it() {
    let log = Arc::new(InMemoryListenLog::default());
    let (sink, task) = recorder(log.clone(), Arc::new(FakeClock::new(t(0))));
    let running = tokio::spawn(task.run());

    sink.emit(listened("lp", 1, 'A', false));
    sink.emit(listened("lp", 1, 'B', false));
    sink.flush().await;

    assert_eq!(log.listens()[0].sides.len(), 2);
    running.abort();
}

#[tokio::test]
async fn flushing_after_the_task_has_gone_does_not_hang() {
    let (sink, task) = recorder(
        Arc::new(InMemoryListenLog::default()),
        Arc::new(FakeClock::new(t(0))),
    );
    drop(task);

    sink.emit(listened("lp", 1, 'A', false));

    assert!(!sink.flush().await, "nothing took the side");
    assert!(!sink.flush_within(secs(3)).await);
}

/// A listen log whose writes never finish.
struct Stuck;

#[async_trait]
impl ListenLog for Stuck {
    async fn start_album(&self, _album_id: &str, _at: UtcMillis) -> PortResult<ListenId> {
        std::future::pending().await
    }

    async fn record_side(&self, _listen: ListenId, _side: StoredSide) -> PortResult<()> {
        Ok(())
    }

    async fn finish_album(
        &self,
        _listen: ListenId,
        _status: AlbumListenStatus,
        _at: UtcMillis,
    ) -> PortResult<()> {
        Ok(())
    }

    async fn heard_in_full(&self, _limit: usize) -> PortResult<Vec<HeardAlbum>> {
        Ok(Vec::new())
    }
}

#[tokio::test]
async fn flushing_within_the_grace_reports_that_everything_was_written() {
    let log = Arc::new(InMemoryListenLog::default());
    let (sink, task) = recorder(log.clone(), Arc::new(FakeClock::new(t(0))));
    let running = tokio::spawn(task.run());

    sink.emit(listened("lp", 1, 'A', false));
    let written = sink.flush_within(secs(3)).await;

    assert!(written);
    assert_eq!(log.listens()[0].sides.len(), 1);
    running.abort();
}

#[tokio::test(start_paused = true)]
async fn flushing_gives_up_when_the_log_is_stuck() {
    let (sink, task) = recorder(Arc::new(Stuck), Arc::new(FakeClock::new(t(0))));
    let running = tokio::spawn(task.run());

    sink.emit(listened("lp", 1, 'A', false));
    let written = sink.flush_within(secs(3)).await;

    assert!(!written, "the app must be able to close");
    running.abort();
}

#[tokio::test(start_paused = true)]
async fn flushing_reports_a_write_that_is_still_waiting() {
    let log = Flaky::failing(Failures {
        side: 2,
        ..Failures::default()
    });
    let (sink, task) = recorder(log.clone(), Arc::new(FakeClock::new(t(0))));
    let running = tokio::spawn(task.run());
    let before = Instant::now();

    sink.emit(listened("lp", 1, 'A', false));
    let written = sink.flush_within(secs(3)).await;

    assert!(!written, "the side is still waiting");
    assert_eq!(
        before.elapsed(),
        secs(0),
        "a refused write is not waited on"
    );
    // The next flush tries it again, and this time the log takes it.
    assert!(sink.flush_within(secs(3)).await);
    assert_eq!(log.inner.listens()[0].sides.len(), 1);
    running.abort();
}

#[tokio::test]
async fn flushing_counts_a_placement_that_was_put_back_and_never_opened() {
    let log = Flaky::failing(Failures::default());
    log.refuse(Some("lp"));
    let (sink, task) = recorder(log.clone(), Arc::new(FakeClock::new(t(0))));
    let running = tokio::spawn(task.run());

    sink.emit(listened("lp", 1, 'A', false));
    sink.emit(put_back(1));
    sink.emit(listened("other", 2, 'A', false));

    assert!(!sink.flush_within(secs(3)).await);
    running.abort();
}

/// A driver wired to a simulated device and a recorder over `log`.
fn recording(log: &Arc<InMemoryListenLog>) -> Bench {
    let (sink, task) = recorder(log.clone(), Arc::new(RuntimeClock::new()));
    tokio::spawn(task.run());
    bench_with(short_record(), Some(Arc::new(sink)))
}

/// Lets the recorder write what the driver just reported.
async fn settle() {
    sleep(ms(1)).await;
}

#[tokio::test(start_paused = true)]
async fn playing_both_sides_through_the_driver_records_one_complete_listen() {
    let log = Arc::new(InMemoryListenLog::default());
    let bench = recording(&log);
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Eject).await;
    settle().await;

    let listens = log.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(listens[0].album_id, "album-1");
    assert_eq!(listens[0].status, AlbumListenStatus::Complete);
    let sides: Vec<_> = listens[0]
        .sides
        .iter()
        .map(|s| (s.side_label, s.completed, s.skipped))
        .collect();
    assert_eq!(sides, [('A', true, false), ('B', true, false)]);
    assert!(listens[0].sides.iter().all(|s| s.started_at <= s.ended_at));
    assert_eq!(
        log.heard_in_full(10).await.unwrap().len(),
        1,
        "the album shows as heard in full"
    );
}

#[tokio::test(start_paused = true)]
async fn putting_the_record_back_mid_second_side_abandons_the_listen() {
    let log = Arc::new(InMemoryListenLog::default());
    let bench = recording(&log);
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    elapse(secs(30)).await;
    bench.send(Command::Eject).await;
    settle().await;

    let listens = log.listens();
    assert_eq!(listens.len(), 1);
    assert_eq!(listens[0].status, AlbumListenStatus::Abandoned);
    let sides: Vec<_> = listens[0]
        .sides
        .iter()
        .map(|s| (s.side_label, s.completed))
        .collect();
    assert_eq!(sides, [('A', true), ('B', false)]);
    assert_eq!(log.heard_in_full(10).await.unwrap(), []);
}

#[tokio::test(start_paused = true)]
async fn loading_and_ejecting_a_record_that_never_played_records_nothing() {
    let log = Arc::new(InMemoryListenLog::default());
    let bench = recording(&log);

    bench.load().await;
    bench.send(Command::Eject).await;
    settle().await;

    assert_eq!(log.listens(), []);
}

#[test]
fn every_listen_status_has_a_word_for_the_log() {
    for (status, word) in [
        (AlbumListenStatus::InProgress, "InProgress"),
        (AlbumListenStatus::Complete, "Complete"),
        (AlbumListenStatus::Abandoned, "Abandoned"),
    ] {
        assert_eq!(outcome(status), word);
    }
}
