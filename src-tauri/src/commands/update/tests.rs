//! The five requests against a fake source and a real turntable driver.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::ShelfRepo;
use elepe_core::testing::{FakeClock, FakePlayback, FakeUpdateSource, InMemoryShelf, UpdateCall};
use elepe_core::update::{Phase, Received, Version, parse_version};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::time::{Instant, sleep};

use super::*;
use crate::commands::error::ErrorCode;
use crate::runtime::{Event, EventSink, RuntimeClock, driver};
use crate::update::install::{Source, idle_listening};

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

fn version(text: &str) -> Version {
    parse_version(text).unwrap()
}

fn service(source: Option<Arc<FakeUpdateSource>>, dir: &TempDir) -> UpdateService {
    UpdateService::new(
        version("1.1.0"),
        source.map(|source| Source {
            updates: source,
            listening: idle_listening(),
        }),
        dir.path(),
        Arc::new(FakeClock::new(UtcMillis(0))),
    )
}

/// A service that has looked and offers 1.2.0, and holds what comes after.
async fn offering(dir: &TempDir) -> (UpdateService, Arc<FakeUpdateSource>) {
    let source = Arc::new(FakeUpdateSource::default());
    source.push_look(Ok(Some(version("1.2.0"))));
    let service = service(Some(source.clone()), dir);
    service.check().await;
    source.hold();
    (service, source)
}

fn downloads(source: &FakeUpdateSource) -> usize {
    source
        .calls()
        .iter()
        .filter(|call| matches!(call, UpdateCall::Download(_)))
        .count()
}

/// A turntable with a record on, and its side playing if `playing`.
async fn turntable(playing: bool) -> TurntableService {
    let album = Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "Track 1".into(),
            duration_ms: 10 * 60_000,
            disc_number: None,
        }],
    };
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[album]).await.unwrap();
    let (handle, task) = driver(
        Arc::new(FakePlayback::new()),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    let turntable = TurntableService::new(handle, repo);
    turntable.load("lp").await.unwrap();
    if playing {
        turntable.drop_needle().await.unwrap();
    }
    turntable
}

/// A turntable whose driver is gone, so that it answers nothing.
fn stopped_turntable() -> TurntableService {
    let (handle, task) = driver(
        Arc::new(FakePlayback::new()),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    drop(task);
    TurntableService::new(handle, Arc::new(InMemoryShelf::default()))
}

#[tokio::test]
async fn with_no_source_every_request_answers_off() {
    let dir = tempfile::tempdir().unwrap();
    let service = service(None, &dir);
    // Not even the turntable is asked.
    let turntable = stopped_turntable();

    for snapshot in [
        state(&service),
        check(&service).await,
        not_now(&service, "1.2.0"),
        skip(&service, "1.2.0"),
    ] {
        assert_eq!(snapshot.phase, UpdatePhase::Off);
        assert_eq!(snapshot.installed, "1.1.0");
        assert_eq!(snapshot.offered, None);
    }
    for text in ["1.2.0", "not a version"] {
        assert_eq!(
            start(&service, &turntable, text).await,
            Ok(UpdateAnswer::Off)
        );
    }
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn an_offer_made_before_anyone_listens_is_in_the_state() {
    let dir = tempfile::tempdir().unwrap();
    let (service, _source) = offering(&dir).await;

    assert_eq!(
        state(&service),
        UpdateSnapshot {
            phase: UpdatePhase::Offered,
            installed: "1.1.0".into(),
            offered: Some("1.2.0".into()),
            received: None,
            total: None,
            problem: None,
            news: false,
        }
    );
}

#[tokio::test]
async fn a_yes_takes_only_the_version_on_offer_and_counts_once() {
    let dir = tempfile::tempdir().unwrap();
    let (service, source) = offering(&dir).await;
    let turntable = turntable(false).await;
    let long = format!("1.2.0+{}", "a".repeat(40));

    for text in ["", "latest", "1.2", " 1.2.0", &long, "1.3.0"] {
        assert_eq!(
            start(&service, &turntable, text).await,
            Ok(UpdateAnswer::NoOffer),
            "{text:?}"
        );
    }
    assert_eq!(downloads(&source), 0);
    assert_eq!(
        start(&service, &turntable, "1.2.0").await,
        Ok(UpdateAnswer::Started)
    );
    assert_eq!(
        start(&service, &turntable, "1.2.0").await,
        Ok(UpdateAnswer::UnderWay)
    );
    tokio::task::yield_now().await;
    assert_eq!(downloads(&source), 1);
    assert_eq!(state(&service).phase, UpdatePhase::Downloading);
}

#[tokio::test]
async fn a_side_that_plays_refuses_the_yes() {
    let dir = tempfile::tempdir().unwrap();
    let (service, source) = offering(&dir).await;
    let turntable = turntable(true).await;

    assert_eq!(
        start(&service, &turntable, "1.2.0").await,
        Ok(UpdateAnswer::SidePlaying)
    );
    tokio::task::yield_now().await;

    assert_eq!(downloads(&source), 0);
    assert_eq!(state(&service).problem, Some(UpdateProblem::SidePlaying));
}

#[tokio::test]
async fn a_turntable_that_does_not_answer_starts_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (service, source) = offering(&dir).await;

    let refused = start(&service, &stopped_turntable(), "1.2.0").await;
    tokio::task::yield_now().await;

    assert_eq!(
        refused.map_err(|error| error.code),
        Err(ErrorCode::TurntableStopped)
    );
    assert_eq!(downloads(&source), 0);
    assert_eq!(state(&service).phase, UpdatePhase::Offered);
}

#[tokio::test]
async fn not_now_and_skip_take_only_the_version_on_offer() {
    for choose in [not_now, skip] {
        let dir = tempfile::tempdir().unwrap();
        let (service, _source) = offering(&dir).await;

        for text in ["", "latest", "1.3.0"] {
            assert_eq!(choose(&service, text).offered, Some("1.2.0".into()));
        }
        let chosen = choose(&service, "1.2.0");

        assert_eq!(chosen.phase, UpdatePhase::Idle);
        assert_eq!(chosen.offered, None);
        assert_eq!(state(&service), chosen);
    }
}

#[tokio::test]
async fn once_closing_a_yes_answers_off() {
    let dir = tempfile::tempdir().unwrap();
    let (service, source) = offering(&dir).await;
    let turntable = turntable(false).await;

    service.close();

    assert_eq!(
        start(&service, &turntable, "1.2.0").await,
        Ok(UpdateAnswer::Off)
    );
    assert_eq!(downloads(&source), 0);
}

/// Everything told to the windows from now on, and when.
type Told = Arc<Mutex<Vec<(Instant, UpdateSnapshot)>>>;

fn listening(service: &UpdateService) -> Told {
    let told = Told::default();
    let heard = Arc::clone(&told);
    tokio::spawn(forward(service.changes(), move |snapshot| {
        heard.lock().unwrap().push((Instant::now(), snapshot));
    }));
    told
}

/// Lets the tasks that have something to do run.
async fn settle() {
    sleep(Duration::from_millis(1)).await;
}

#[tokio::test(start_paused = true)]
async fn every_change_is_told_and_progress_at_most_four_times_a_second() {
    let dir = tempfile::tempdir().unwrap();
    let (service, source) = offering(&dir).await;
    let told = listening(&service);
    let turntable = turntable(false).await;

    start(&service, &turntable, "1.2.0").await.unwrap();
    settle().await;
    // Twenty reports in two seconds.
    for bytes in 1..=20 {
        sleep(Duration::from_millis(100)).await;
        source.report(Received {
            bytes,
            total: Some(100),
        });
    }
    settle().await;
    source.finish_download(Err(Problem::Unreachable));
    settle().await;

    let told = told.lock().unwrap();
    let progress: Vec<Instant> = told
        .iter()
        .filter(|(_, snapshot)| snapshot.received.is_some())
        .map(|(at, _)| *at)
        .collect();
    assert_eq!(progress.len(), 7);
    for pair in progress.windows(2) {
        assert!(pair[1] - pair[0] >= Duration::from_millis(250), "{pair:?}");
    }
    let phases: Vec<_> = told
        .iter()
        .filter(|(_, snapshot)| snapshot.received.is_none())
        .map(|(_, snapshot)| (snapshot.phase, snapshot.problem))
        .collect();
    assert_eq!(
        phases,
        [
            (UpdatePhase::Downloading, None),
            (UpdatePhase::Offered, Some(UpdateProblem::Unreachable)),
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn with_no_source_nothing_is_told() {
    let dir = tempfile::tempdir().unwrap();
    let service = service(None, &dir);
    let told = listening(&service);

    check(&service).await;
    not_now(&service, "1.2.0");
    skip(&service, "1.2.0");
    settle().await;

    assert!(told.lock().unwrap().is_empty());
}

fn wire(value: impl serde::Serialize) -> Value {
    serde_json::to_value(value).unwrap()
}

#[test]
fn the_screen_gets_these_words_and_no_others() {
    let phases = [
        None,
        Some(Phase::Idle),
        Some(Phase::Looking),
        Some(Phase::UpToDate),
        Some(Phase::Offered),
        Some(Phase::Downloading),
        Some(Phase::Installing),
    ];
    assert_eq!(
        wire(phases.map(phase_of)),
        json!([
            "off",
            "idle",
            "looking",
            "upToDate",
            "offered",
            "downloading",
            "installing"
        ])
    );
    let problems = [
        Problem::TimedOut,
        Problem::Unreachable,
        Problem::BadAnswer,
        Problem::TooLarge,
        Problem::BadSignature,
        Problem::WrongVersion,
        Problem::SidePlaying,
        Problem::PlayerSilent,
        Problem::HistoryNotWritten,
        Problem::NotSaved,
        Problem::NotLaunched,
        Problem::Unknown,
    ];
    assert_eq!(
        wire(problems.map(problem_of)),
        json!([
            "timedOut",
            "unreachable",
            "badAnswer",
            "tooLarge",
            "badSignature",
            "wrongVersion",
            "sidePlaying",
            "playerSilent",
            "historyNotWritten",
            "notSaved",
            "notLaunched",
            "unknown"
        ])
    );
    let answers = [
        UpdateAnswer::Started,
        UpdateAnswer::UnderWay,
        UpdateAnswer::SidePlaying,
        UpdateAnswer::NoOffer,
        UpdateAnswer::Off,
    ];
    assert_eq!(
        wire(answers),
        json!(["started", "underWay", "sidePlaying", "noOffer", "off"])
    );
}
