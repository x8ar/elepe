//! The service against a fake source, a temporary folder and paused time.

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::Clock;
use elepe_core::testing::{FakeClock, FakeUpdateSource, UpdateCall};
use elepe_core::update::{Phase, Problem, Received, UpdateAnswer, Version, parse_version};
use serde_json::{Value, json};
use tokio::time::{Instant, sleep};

use super::{Snapshot, UpdateService};
use crate::test_log::Log;
use crate::update::file::FILE_NAME;
use crate::update::install::{Source, idle_listening};

mod install;
mod news;

const START: i64 = 1_766_620_800_000;
const HOUR: Duration = Duration::from_hours(1);
const DAY: Duration = Duration::from_hours(24);
const MINUTE: Duration = Duration::from_mins(1);
const SECOND: Duration = Duration::from_secs(1);

/// `source` with a turntable that has nothing on it.
fn idle(source: Arc<FakeUpdateSource>) -> Source {
    Source {
        updates: source,
        listening: idle_listening(),
    }
}

fn version(text: &str) -> Version {
    parse_version(text).unwrap()
}

/// The folder, the source and the clock of a copy at version 1.1.0, which
/// outlive one run of its service.
struct Copy {
    dir: tempfile::TempDir,
    source: Arc<FakeUpdateSource>,
    clock: Arc<FakeClock>,
}

impl Copy {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
            source: Arc::default(),
            clock: Arc::new(FakeClock::new(UtcMillis(START))),
        }
    }

    /// The service of one run.
    fn service(&self) -> UpdateService {
        UpdateService::new(
            version("1.1.0"),
            Some(idle(self.source.clone())),
            self.dir.path(),
            self.clock.clone(),
        )
    }

    /// A service whose window has just been shown.
    fn shown(&self) -> UpdateService {
        let service = self.service();
        tokio::spawn(service.clone().run());
        service
    }

    /// Lets `time` pass on the wall clock and for the timer.
    async fn pass(&self, time: Duration) {
        self.clock.advance(time);
        sleep(time).await;
    }

    fn looks(&self) -> usize {
        self.source
            .calls()
            .iter()
            .filter(|call| **call == UpdateCall::Look)
            .count()
    }

    fn downloads(&self) -> usize {
        self.source
            .calls()
            .iter()
            .filter(|call| matches!(call, UpdateCall::Download(_)))
            .count()
    }

    /// A service that offers 1.2.0, over a source that now holds every call.
    async fn offering(&self) -> UpdateService {
        self.source.push_look(Ok(Some(version("1.2.0"))));
        let service = self.service();
        service.check().await;
        self.source.hold();
        service
    }

    /// A service with the yes for 1.2.0, whose download has just started.
    async fn downloading(&self) -> UpdateService {
        let service = self.offering().await;
        yes(&service);
        settle().await;
        service
    }

    fn file(&self) -> Value {
        read(self.dir.path())
    }
}

fn read(dir: &Path) -> Value {
    serde_json::from_slice(&fs::read(dir.join(FILE_NAME)).unwrap()).unwrap()
}

fn offered(snapshot: &Snapshot) -> Option<String> {
    snapshot.offered.as_ref().map(ToString::to_string)
}

/// Lets the tasks that were just started run.
async fn settle() {
    sleep(Duration::from_millis(1)).await;
}

fn yes(service: &UpdateService) {
    let answer = service.start(&version("1.2.0"), false);
    assert_eq!(answer, Some(UpdateAnswer::Started));
}

fn received(bytes: u64) -> Received {
    Received { bytes, total: None }
}

/// The download is over, the offer is back with `problem`, the future of the
/// source is gone and a new yes starts another download.
async fn assert_failed_and_can_be_tried_again(
    copy: &Copy,
    service: &UpdateService,
    problem: Problem,
) {
    let snapshot = service.snapshot();
    assert_eq!(snapshot.phase, Some(Phase::Offered));
    assert_eq!(snapshot.problem, Some(problem));
    assert_eq!((snapshot.received, snapshot.total), (None, None));
    assert_eq!(copy.source.waiting(), 0);
    let before = copy.downloads();
    yes(service);
    settle().await;
    assert_eq!(copy.downloads(), before + 1);
    assert_eq!(service.snapshot().problem, None);
}

/// A wall clock that the test can set, also back.
struct SetClock(AtomicI64);

impl Clock for SetClock {
    fn now_utc(&self) -> UtcMillis {
        UtcMillis(self.0.load(Ordering::SeqCst))
    }

    fn monotonic(&self) -> Duration {
        Duration::ZERO
    }
}

#[tokio::test(start_paused = true)]
async fn one_look_is_made_10_seconds_after_the_window_is_shown_and_none_before() {
    let copy = Copy::new();
    let service = copy.shown();

    sleep(9 * SECOND).await;
    assert_eq!(copy.looks(), 0);
    assert_eq!(service.snapshot().phase, Some(Phase::Idle));

    sleep(2 * SECOND).await;
    assert_eq!(copy.looks(), 1);
    sleep(HOUR).await;
    assert_eq!(copy.looks(), 1);
}

#[tokio::test(start_paused = true)]
async fn the_next_look_is_due_when_24_hours_of_wall_clock_time_have_passed() {
    let copy = Copy::new();
    let _service = copy.shown();
    sleep(11 * SECOND).await;

    copy.pass(Duration::from_mins(24 * 60 - 1)).await;
    assert_eq!(copy.looks(), 1);

    copy.pass(2 * MINUTE).await;
    assert_eq!(copy.looks(), 2);
    // The wall clock had already passed the day when the timer woke.
    let second = START + i64::try_from((DAY + MINUTE).as_millis()).unwrap();
    assert_eq!(copy.file()["lastCheck"], json!(second));
}

#[tokio::test(start_paused = true)]
async fn a_computer_that_slept_looks_within_a_minute_of_waking() {
    let copy = Copy::new();
    let _service = copy.shown();
    sleep(11 * SECOND).await;

    // The wall clock jumps and the timer hardly moves.
    copy.clock.advance(30 * HOUR);
    sleep(MINUTE).await;

    assert_eq!(copy.looks(), 2);
    sleep(HOUR).await;
    assert_eq!(copy.looks(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_last_look_in_the_future_is_due_and_is_written_over() {
    let copy = Copy::new();
    let later = START + 1_000_000_000;
    fs::write(
        copy.dir.path().join(FILE_NAME),
        json!({ "lastCheck": later }).to_string(),
    )
    .unwrap();
    let _service = copy.shown();

    sleep(11 * SECOND).await;

    assert_eq!(copy.looks(), 1);
    assert_eq!(copy.file()["lastCheck"], json!(START));
}

#[tokio::test(start_paused = true)]
async fn a_clock_set_back_during_a_run_is_due() {
    let copy = Copy::new();
    let clock = Arc::new(SetClock(AtomicI64::new(START)));
    let service = UpdateService::new(
        version("1.1.0"),
        Some(idle(copy.source.clone())),
        copy.dir.path(),
        clock.clone(),
    );
    tokio::spawn(service.run());
    sleep(11 * SECOND).await;

    clock.0.store(START - 3_600_000, Ordering::SeqCst);
    sleep(2 * MINUTE).await;

    assert_eq!(copy.looks(), 2);
    assert_eq!(copy.file()["lastCheck"], json!(START - 3_600_000));
}

#[tokio::test(start_paused = true)]
async fn the_time_of_a_look_is_written_when_it_starts() {
    let copy = Copy::new();
    copy.source.hold();
    let service = copy.shown();

    sleep(11 * SECOND).await;

    assert_eq!(copy.source.waiting(), 1);
    assert_eq!(service.snapshot().phase, Some(Phase::Looking));
    assert_eq!(
        copy.file(),
        json!({ "lastCheck": START, "newsSeen": "1.1.0" })
    );
}

#[tokio::test(start_paused = true)]
async fn a_failed_look_counts_as_a_look_and_is_not_made_again_until_it_is_due() {
    let copy = Copy::new();
    copy.source.push_look(Err(Problem::Unreachable));
    let service = copy.shown();

    sleep(2 * HOUR).await;

    assert_eq!(copy.looks(), 1);
    assert_eq!(service.snapshot().phase, Some(Phase::Idle));
    assert_eq!(service.snapshot().problem, None);
    assert_eq!(
        copy.file(),
        json!({ "lastCheck": START, "newsSeen": "1.1.0" })
    );
}

#[tokio::test(start_paused = true)]
async fn an_asked_look_answers_with_the_offer_up_to_date_or_the_code() {
    let copy = Copy::new();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    copy.source.push_look(Ok(None));
    copy.source.push_look(Err(Problem::Unreachable));
    let service = copy.service();

    let snapshot = service.check().await;
    assert_eq!(snapshot.phase, Some(Phase::Offered));
    assert_eq!(offered(&snapshot), Some("1.2.0".into()));
    assert_eq!(snapshot.installed, version("1.1.0"));

    let snapshot = service.check().await;
    assert_eq!(snapshot.phase, Some(Phase::UpToDate));
    assert_eq!(offered(&snapshot), None);

    let snapshot = service.check().await;
    assert_eq!(snapshot.phase, Some(Phase::UpToDate));
    assert_eq!(snapshot.problem, Some(Problem::Unreachable));
}

#[tokio::test(start_paused = true)]
async fn a_check_during_the_look_of_the_timer_waits_for_it() {
    let copy = Copy::new();
    copy.source.hold();
    let service = copy.shown();
    sleep(11 * SECOND).await;

    let checking = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    sleep(SECOND).await;
    assert_eq!(copy.looks(), 1);
    assert!(!checking.is_finished());

    assert!(copy.source.answer_look(0, Err(Problem::Unreachable)));
    // It counts as asked for, so its failure is told.
    let snapshot = checking.await.unwrap();
    assert_eq!(snapshot.problem, Some(Problem::Unreachable));
}

#[tokio::test(start_paused = true)]
async fn not_now_is_never_written_and_the_offer_returns_with_the_next_run() {
    let copy = Copy::new();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.shown();
    sleep(11 * SECOND).await;

    let snapshot = service.not_now(&version("1.2.0"));

    assert_eq!(offered(&snapshot), None);
    assert_eq!(
        copy.file(),
        json!({ "lastCheck": START, "newsSeen": "1.1.0" })
    );
    copy.pass(DAY + MINUTE).await;
    assert_eq!(copy.looks(), 2);
    assert_eq!(offered(&service.snapshot()), None);

    let next_run = copy.shown();
    sleep(11 * SECOND).await;
    assert_eq!(offered(&next_run.snapshot()), Some("1.2.0".into()));
}

#[tokio::test(start_paused = true)]
async fn a_skipped_version_stays_skipped_after_a_restart() {
    let copy = Copy::new();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.service();
    service.check().await;

    let snapshot = service.skip(&version("1.2.0"));

    assert_eq!(offered(&snapshot), None);
    assert_eq!(copy.file()["skippedVersion"], json!("1.2.0"));
    let next_run = copy.shown();
    sleep(11 * SECOND).await;
    assert_eq!(copy.looks(), 2);
    assert_eq!(next_run.snapshot().phase, Some(Phase::Idle));
    assert_eq!(offered(&next_run.snapshot()), None);
}

#[tokio::test(start_paused = true)]
async fn a_skip_that_is_not_offered_is_not_written() {
    let copy = Copy::new();
    let service = copy.service();

    service.skip(&version("1.2.0"));

    assert!(!copy.dir.path().join(FILE_NAME).exists());
}

#[tokio::test(start_paused = true)]
async fn a_skip_that_cannot_be_saved_holds_for_the_run() {
    let copy = Copy::new();
    fs::create_dir(copy.dir.path().join(FILE_NAME)).unwrap();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.shown();
    sleep(11 * SECOND).await;

    service.skip(&version("1.2.0"));
    copy.pass(DAY + MINUTE).await;

    assert_eq!(copy.looks(), 2);
    assert_eq!(offered(&service.snapshot()), None);
}

#[tokio::test(start_paused = true)]
async fn a_copy_with_no_source_has_no_timer_writes_nothing_and_answers_off() {
    let copy = Copy::new();
    let service = UpdateService::new(version("1.1.0"), None, copy.dir.path(), copy.clock.clone());

    // With no timer the run is over at once.
    let started = Instant::now();
    service.clone().run().await;
    assert_eq!(started.elapsed(), Duration::ZERO);
    copy.pass(2 * DAY).await;

    for snapshot in [
        service.snapshot(),
        service.check().await,
        service.not_now(&version("1.2.0")),
        service.skip(&version("1.2.0")),
    ] {
        assert_eq!(snapshot.phase, None);
        assert_eq!(offered(&snapshot), None);
    }
    assert_eq!(service.start(&version("1.2.0"), false), None);
    assert_eq!(fs::read_dir(copy.dir.path()).unwrap().count(), 0);
}

#[tokio::test(start_paused = true)]
async fn a_look_that_is_never_answered_ends_after_15_seconds() {
    let copy = Copy::new();
    copy.source.hold();
    let service = copy.shown();

    // The look starts 10 seconds after the window is shown.
    sleep(24 * SECOND).await;
    assert_eq!(service.snapshot().phase, Some(Phase::Looking));
    assert_eq!(copy.source.waiting(), 1);

    sleep(2 * SECOND).await;
    assert_eq!(service.snapshot().phase, Some(Phase::Idle));
    assert_eq!(service.snapshot().problem, None);
    // The future of the source was dropped with it.
    assert_eq!(copy.source.waiting(), 0);
    assert!(!copy.source.answer_look(0, Ok(Some(version("1.2.0")))));

    let asked = Instant::now();
    let snapshot = service.check().await;
    assert_eq!(asked.elapsed(), 15 * SECOND);
    assert_eq!(snapshot.problem, Some(Problem::TimedOut));

    let checking = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    sleep(SECOND).await;
    assert!(copy.source.answer_look(2, Ok(Some(version("1.2.0")))));
    assert_eq!(offered(&checking.await.unwrap()), Some("1.2.0".into()));
}

#[tokio::test(start_paused = true)]
async fn each_look_ends_with_one_line_that_holds_a_code_and_no_version() {
    Log::listen();
    let copy = Copy::new();
    for answer in [
        Ok(Some(version("1.2.0"))),
        Ok(Some(version("1.2.0"))),
        Ok(Some(version("1.3.0"))),
        Ok(None),
        Err(Problem::Unreachable),
    ] {
        copy.source.push_look(answer);
    }
    let service = copy.service();

    service.check().await;
    service.not_now(&version("1.2.0"));
    // The looks of the timer, a day apart, and then two asked for.
    let timer = tokio::spawn(service.clone().run());
    copy.pass(DAY + MINUTE).await;
    service.check().await;
    service.skip(&version("1.3.0"));
    timer.abort();
    service.check().await;
    service.check().await;

    let ended = "a look for an update ended";
    let failed = "a look for an update failed";
    let lines: Vec<String> = Log::lines()
        .into_iter()
        .filter(|line| line.contains("a look for an update"))
        .collect();
    let line = |level: &str, sentence: &str, code: &str| {
        format!(r#"{level} elepe_lib::update::service: {sentence} code="{code}""#)
    };
    assert_eq!(
        lines,
        [
            line("INFO", ended, "Offer"),
            line("INFO", ended, "PutOff"),
            line("INFO", ended, "Offer"),
            line("INFO", ended, "UpToDate"),
            line("WARN", failed, "Unreachable"),
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_skipped_version_and_a_look_out_of_time_have_their_codes() {
    Log::listen();
    let copy = Copy::new();
    fs::write(
        copy.dir.path().join(FILE_NAME),
        json!({ "skippedVersion": "1.2.0" }).to_string(),
    )
    .unwrap();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.shown();
    sleep(11 * SECOND).await;
    copy.source.hold();

    service.check().await;

    assert_eq!(Log::lines_with(r#"ended code="Skipped""#), 1);
    assert_eq!(Log::lines_with(r#"failed code="TimedOut""#), 1);
    assert_eq!(Log::lines_with("1.2.0"), 0);
}

const MIB: u64 = 1024 * 1024;

#[tokio::test(start_paused = true)]
async fn nothing_is_downloaded_without_a_yes() {
    let copy = Copy::new();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.shown();

    copy.pass(2 * DAY).await;
    assert_eq!(
        service.start(&version("1.3.0"), false),
        Some(UpdateAnswer::NoOffer)
    );
    assert_eq!(
        service.start(&version("1.2.0"), true),
        Some(UpdateAnswer::SidePlaying)
    );
    sleep(MINUTE).await;

    assert_eq!(copy.downloads(), 0);
    assert_eq!(service.snapshot().problem, Some(Problem::SidePlaying));
}

#[tokio::test(start_paused = true)]
async fn two_presses_give_one_download() {
    let copy = Copy::new();
    let service = copy.offering().await;

    yes(&service);
    let again = service.start(&version("1.2.0"), false);
    sleep(SECOND).await;

    assert_eq!(again, Some(UpdateAnswer::UnderWay));
    assert_eq!(copy.downloads(), 1);
    assert_eq!(service.snapshot().phase, Some(Phase::Downloading));
}

#[tokio::test(start_paused = true)]
async fn a_checked_file_of_the_version_with_the_yes_is_handed_to_the_installer() {
    let copy = Copy::new();
    let service = copy.downloading().await;

    assert!(copy.source.finish_download(Ok(version("1.2.0"))));
    sleep(SECOND).await;

    // The fake installer never starts, so the offer is back at once.
    let snapshot = service.snapshot();
    assert_eq!(snapshot.phase, Some(Phase::Offered));
    assert_eq!(snapshot.problem, Some(Problem::NotLaunched));
    // The look, the download and then the file handed to the source.
    assert_eq!(copy.downloads(), 1);
    assert_eq!(
        copy.source.calls().last(),
        Some(&UpdateCall::Install(version("1.2.0")))
    );
}

#[tokio::test(start_paused = true)]
async fn a_problem_of_the_source_and_a_file_of_another_version_end_the_download() {
    for (answer, problem) in [
        (Err(Problem::BadSignature), Problem::BadSignature),
        (Ok(version("1.3.0")), Problem::WrongVersion),
    ] {
        let copy = Copy::new();
        let service = copy.downloading().await;

        copy.source.finish_download(answer);
        sleep(SECOND).await;

        assert_failed_and_can_be_tried_again(&copy, &service, problem).await;
    }
}

#[tokio::test(start_paused = true)]
async fn a_download_ends_10_minutes_after_it_started() {
    let copy = Copy::new();
    let service = copy.downloading().await;
    let started = Instant::now();

    // A slow transfer that is never silent for 30 seconds.
    for bytes in 1..30 {
        sleep(20 * SECOND).await;
        assert!(copy.source.report(received(bytes)), "{bytes}");
    }
    sleep(19 * SECOND).await;
    assert_eq!(service.snapshot().phase, Some(Phase::Downloading));
    sleep(2 * SECOND).await;

    assert_eq!(started.elapsed(), 10 * MINUTE + SECOND);
    assert_failed_and_can_be_tried_again(&copy, &service, Problem::TimedOut).await;
}

#[tokio::test(start_paused = true)]
async fn a_download_ends_after_30_seconds_with_no_new_bytes() {
    let copy = Copy::new();
    let service = copy.downloading().await;

    sleep(29 * SECOND).await;
    copy.source.report(received(1));
    sleep(29 * SECOND).await;
    // The same count again is no new byte.
    copy.source.report(received(1));
    assert_eq!(service.snapshot().phase, Some(Phase::Downloading));
    sleep(2 * SECOND).await;

    assert_failed_and_can_be_tried_again(&copy, &service, Problem::TimedOut).await;
}

#[tokio::test(start_paused = true)]
async fn a_file_over_200_mib_announced_or_received_ends_the_download() {
    let limit = 200 * MIB;
    let announced = Received {
        bytes: 1,
        total: Some(limit + 1),
    };
    for report in [announced, received(limit + 1)] {
        let copy = Copy::new();
        let service = copy.downloading().await;
        copy.source.report(Received {
            bytes: limit,
            total: Some(limit),
        });
        sleep(SECOND).await;
        assert_eq!(service.snapshot().phase, Some(Phase::Downloading));

        copy.source.report(report);
        sleep(SECOND).await;

        assert_failed_and_can_be_tried_again(&copy, &service, Problem::TooLarge).await;
    }
}

#[tokio::test(start_paused = true)]
async fn a_size_reported_with_the_end_of_the_download_counts_too() {
    let copy = Copy::new();
    let service = copy.downloading().await;

    copy.source.report(received(200 * MIB + 1));
    copy.source.finish_download(Ok(version("1.2.0")));
    sleep(SECOND).await;

    assert_eq!(service.snapshot().phase, Some(Phase::Offered));
    assert_eq!(service.snapshot().problem, Some(Problem::TooLarge));
}

#[tokio::test(start_paused = true)]
async fn after_a_failure_nothing_starts_by_itself_also_after_a_restart() {
    let copy = Copy::new();
    let service = copy.downloading().await;
    copy.source.finish_download(Err(Problem::Unreachable));
    sleep(SECOND).await;

    // The timer finds the same version a day later.
    copy.clock.advance(DAY);
    tokio::spawn(service.clone().run());
    sleep(11 * SECOND).await;
    assert!(copy.source.answer_look(0, Ok(Some(version("1.2.0")))));
    sleep(HOUR).await;
    let next_run = copy.shown();
    sleep(11 * SECOND).await;
    assert!(copy.source.answer_look(1, Ok(Some(version("1.2.0")))));
    sleep(HOUR).await;

    assert_eq!(copy.looks(), 3);
    assert_eq!(copy.downloads(), 1);
    assert_eq!(service.snapshot().problem, Some(Problem::Unreachable));
    assert_eq!(offered(&next_run.snapshot()), Some("1.2.0".into()));
    assert_eq!(next_run.snapshot().phase, Some(Phase::Offered));
    assert_eq!(next_run.snapshot().problem, None);
}

#[tokio::test(start_paused = true)]
async fn a_look_that_is_due_during_a_download_waits_for_its_end() {
    let copy = Copy::new();
    copy.source.push_look(Ok(Some(version("1.2.0"))));
    let service = copy.shown();
    sleep(11 * SECOND).await;
    copy.source.hold();
    // The day is up as the download starts.
    copy.clock.advance(DAY);
    yes(&service);

    sleep(20 * SECOND).await;
    copy.source.report(received(1));
    sleep(20 * SECOND).await;
    copy.source.report(received(2));
    sleep(29 * SECOND).await;
    assert_eq!(copy.looks(), 1);
    assert_eq!(service.check().await.phase, Some(Phase::Downloading));

    copy.source.finish_download(Err(Problem::Unreachable));
    sleep(MINUTE).await;
    assert_eq!(copy.looks(), 2);
}

#[tokio::test(start_paused = true)]
async fn the_late_answer_of_a_look_dropped_by_a_yes_is_never_taken() {
    let copy = Copy::new();
    let service = copy.offering().await;
    let checking = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    sleep(SECOND).await;
    assert_eq!(copy.source.waiting(), 1);

    yes(&service);
    sleep(SECOND).await;
    // The look went with the yes, at once and not by its limit, and whoever
    // waited for it has an answer.
    assert!(!copy.source.answer_look(0, Ok(Some(version("1.3.0")))));
    assert!(checking.is_finished());
    assert_eq!(checking.await.unwrap().phase, Some(Phase::Downloading));

    copy.source.finish_download(Err(Problem::Unreachable));
    sleep(SECOND).await;
    let later = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    sleep(SECOND).await;
    assert!(!copy.source.answer_look(0, Ok(Some(version("1.3.0")))));
    assert_eq!(service.snapshot().phase, Some(Phase::Looking));
    assert!(copy.source.answer_look(1, Ok(Some(version("1.4.0")))));
    assert_eq!(offered(&later.await.unwrap()), Some("1.4.0".into()));
}

#[tokio::test(start_paused = true)]
async fn an_answer_that_is_ready_when_the_yes_comes_is_not_taken() {
    let copy = Copy::new();
    let service = copy.offering().await;
    let checking = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    sleep(SECOND).await;

    // The answer is there before the task of the look has run again.
    assert!(copy.source.answer_look(0, Ok(Some(version("1.3.0")))));
    yes(&service);
    sleep(SECOND).await;

    checking.await.unwrap();
    assert_eq!(service.snapshot().phase, Some(Phase::Downloading));
    assert_eq!(offered(&service.snapshot()), Some("1.2.0".into()));
}

#[tokio::test(start_paused = true)]
async fn every_change_is_published_and_progress_at_most_four_times_a_second() {
    let copy = Copy::new();
    let service = copy.offering().await;
    let mut changes = service.changes();
    let published: Arc<Mutex<Vec<(Instant, Snapshot)>>> = Arc::default();
    let seen = Arc::clone(&published);
    tokio::spawn(async move {
        while changes.changed().await.is_ok() {
            let snapshot = changes.borrow_and_update().clone();
            seen.lock().unwrap().push((Instant::now(), snapshot));
        }
    });

    yes(&service);
    settle().await;
    // Twenty reports in two seconds.
    for bytes in 1..=20 {
        sleep(Duration::from_millis(100)).await;
        copy.source.report(Received {
            bytes,
            total: Some(100),
        });
    }
    sleep(Duration::from_millis(50)).await;
    let last = service.snapshot();
    assert_eq!((last.received, last.total), (Some(20), Some(100)));
    copy.source.finish_download(Err(Problem::Unreachable));
    sleep(SECOND).await;

    let published = published.lock().unwrap();
    let progress: Vec<Instant> = published
        .iter()
        .filter(|(_, snapshot)| snapshot.received.is_some())
        .map(|(at, _)| *at)
        .collect();
    // At 0.1 s, then every third report.
    assert_eq!(progress.len(), 7);
    for pair in progress.windows(2) {
        assert!(pair[1] - pair[0] >= Duration::from_millis(250), "{pair:?}");
    }
    let phases: Vec<_> = published
        .iter()
        .filter(|(_, snapshot)| snapshot.received.is_none())
        .map(|(_, snapshot)| (snapshot.phase, snapshot.problem))
        .collect();
    assert_eq!(
        phases,
        [
            (Some(Phase::Downloading), None),
            (Some(Phase::Offered), Some(Problem::Unreachable)),
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn each_download_ends_with_one_line_that_holds_a_code() {
    Log::listen();
    let copy = Copy::new();
    let service = copy.downloading().await;

    copy.source.finish_download(Err(Problem::BadSignature));
    sleep(SECOND).await;
    yes(&service);
    sleep(31 * SECOND).await;
    yes(&service);
    sleep(SECOND).await;
    copy.source.finish_download(Ok(version("1.2.0")));
    sleep(SECOND).await;

    let lines: Vec<String> = Log::lines()
        .into_iter()
        .filter(|line| line.contains("download"))
        .collect();
    let line = |level: &str, sentence: &str, code: &str| {
        format!(r#"{level} elepe_lib::update::service: {sentence} code="{code}""#)
    };
    let failed = "the download of an update failed";
    assert_eq!(
        lines,
        [
            line("WARN", failed, "BadSignature"),
            line("WARN", failed, "TimedOut"),
            line("INFO", "the download of an update ended", "Done"),
        ]
    );
}

/// The names of the files of the folder.
fn files(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect()
}

#[tokio::test(start_paused = true)]
async fn closing_during_a_look_does_not_wait_for_it_and_ends_the_timer() {
    Log::listen();
    let copy = Copy::new();
    copy.source.hold();
    let service = copy.service();
    let timer = tokio::spawn(service.clone().run());
    sleep(11 * SECOND).await;
    let checking = tokio::spawn({
        let service = service.clone();
        async move { service.check().await }
    });
    settle().await;

    service.close();
    settle().await;

    assert_eq!(copy.source.waiting(), 0);
    assert!(checking.is_finished());
    copy.pass(2 * DAY).await;
    assert!(timer.is_finished());
    assert_eq!(copy.looks(), 1);
    assert_eq!(Log::lines_with("a look for an update"), 0);
}

#[tokio::test(start_paused = true)]
async fn closing_during_a_download_runs_nothing_and_leaves_no_file() {
    Log::listen();
    let copy = Copy::new();
    let service = copy.downloading().await;
    copy.source.report(received(1));
    let closing = Instant::now();

    service.close();
    assert_eq!(closing.elapsed(), Duration::ZERO);
    settle().await;

    assert_eq!(copy.source.waiting(), 0);
    assert!(!copy.source.finish_download(Ok(version("1.2.0"))));
    assert!(
        !copy
            .source
            .calls()
            .iter()
            .any(|call| matches!(call, UpdateCall::Install(_)))
    );
    assert_eq!(files(copy.dir.path()), [FILE_NAME]);
    assert_eq!(
        Log::lines_with(r#"the download of an update ended code="Closed""#),
        1
    );

    // The next run offers the version as new and starts nothing.
    let next_run = copy.shown();
    sleep(11 * SECOND).await;
    assert!(copy.source.answer_look(0, Ok(Some(version("1.2.0")))));
    sleep(HOUR).await;
    let snapshot = next_run.snapshot();
    assert_eq!(snapshot.phase, Some(Phase::Offered));
    assert_eq!(offered(&snapshot), Some("1.2.0".into()));
    assert_eq!((snapshot.received, snapshot.problem), (None, None));
    assert_eq!(copy.downloads(), 1);
}

#[tokio::test(start_paused = true)]
async fn after_closing_no_look_and_no_download_starts() {
    Log::listen();
    let copy = Copy::new();
    let service = copy.offering().await;

    service.close();
    service.close();

    assert_eq!(service.start(&version("1.2.0"), false), None);
    service.check().await;
    settle().await;
    assert_eq!(copy.looks(), 1);
    assert_eq!(copy.downloads(), 0);
    // There was nothing to give up.
    assert_eq!(Log::lines_with("download"), 0);
}
