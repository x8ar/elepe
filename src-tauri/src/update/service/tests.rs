//! The service against a fake source, a temporary folder and paused time.

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::ports::Clock;
use elepe_core::testing::{FakeClock, FakeUpdateSource, UpdateCall};
use elepe_core::update::{Phase, Problem, Version, parse_version};
use serde_json::{Value, json};
use tokio::time::{Instant, sleep};

use super::{Snapshot, UpdateService};
use crate::test_log::Log;
use crate::update::file::FILE_NAME;

const START: i64 = 1_766_620_800_000;
const HOUR: Duration = Duration::from_hours(1);
const DAY: Duration = Duration::from_hours(24);
const MINUTE: Duration = Duration::from_mins(1);
const SECOND: Duration = Duration::from_secs(1);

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
            Some(self.source.clone()),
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
        Some(copy.source.clone()),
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
    assert_eq!(copy.file(), json!({ "lastCheck": START }));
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
    assert_eq!(copy.file(), json!({ "lastCheck": START }));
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
    assert_eq!(copy.file(), json!({ "lastCheck": START }));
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
