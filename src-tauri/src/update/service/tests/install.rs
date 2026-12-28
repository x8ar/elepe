//! The install step against the real driver and recorder, a made-up player
//! and history, and paused time. No file is ever run: the installer is the
//! fake source.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{
    AlbumListenStatus, DeviceVolume, HeardAlbum, ListenId, ListenLog, PlaybackPort,
    PlaybackSnapshot, PortError, PortErrorKind, PortResult, SideListen,
};
use elepe_core::testing::{
    FakeClock, FakePlayback, FakeUpdateSource, InMemoryListenLog, UpdateCall,
};
use elepe_core::turntable::{Command, State, Unpaused};
use elepe_core::update::{Package, Phase, Problem, Progress, UpdateAnswer, UpdateSource, Version};
use tokio::sync::Notify;
use tokio::time::{Duration, Instant, sleep};

use super::{MINUTE, SECOND, START, settle, version, yes};
use crate::runtime::{DriverError, Hold, RuntimeClock, TurntableView, driver, recorder};
use crate::test_log::Log;
use crate::update::install::{Listening, Source};
use crate::update::plugin::installer_starting;
use crate::update::service::UpdateService;

const TRACK: &str = "spotify:track:1";

fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a test runs at a chosen moment of the step, once.
#[derive(Default)]
struct Hook(Mutex<Option<Box<dyn FnOnce() + Send>>>);

impl Hook {
    fn set(&self, hook: impl FnOnce() + Send + 'static) {
        *locked(&self.0) = Some(Box::new(hook));
    }

    fn run(&self) {
        let hook = locked(&self.0).take();
        if let Some(hook) = hook {
            hook();
        }
    }
}

/// The fake player, whose answers can be slow, never come or be errors.
#[derive(Default)]
struct Player {
    inner: FakePlayback,
    release_takes: Mutex<Duration>,
    release_error: Mutex<Option<PortErrorKind>>,
    read_takes: Mutex<Duration>,
    pause_takes: Mutex<Duration>,
}

#[async_trait]
impl PlaybackPort for Player {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        self.inner.play_side(uris, offset, position_ms).await
    }

    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.inner.prime(context_uri, track_uri, position_ms).await
    }

    async fn pause(&self) -> PortResult<()> {
        let takes = *locked(&self.pause_takes);
        sleep(takes).await;
        self.inner.pause().await
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        self.inner.set_volume(percent).await
    }

    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        self.inner.volume().await
    }

    async fn release(&self) -> PortResult<()> {
        let takes = *locked(&self.release_takes);
        sleep(takes).await;
        let error = locked(&self.release_error).clone();
        if let Some(kind) = error {
            return Err(PortError::new(kind, "scripted"));
        }
        self.inner.release().await
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        let takes = *locked(&self.read_takes);
        sleep(takes).await;
        self.inner.state().await
    }
}

/// The history, which can refuse its writes or never answer them.
#[derive(Default)]
struct Books {
    inner: InMemoryListenLog,
    shut: AtomicBool,
    stuck: AtomicBool,
    /// How long a side takes to be written.
    takes: Mutex<Duration>,
    /// Runs when a record is closed in the history, the last thing written.
    on_finish: Hook,
}

impl Books {
    async fn open(&self) -> PortResult<()> {
        if self.stuck.load(Ordering::SeqCst) {
            std::future::pending::<()>().await;
        }
        if self.shut.load(Ordering::SeqCst) {
            return Err(PortError::new(PortErrorKind::Storage, "scripted"));
        }
        Ok(())
    }

    /// How many sides are in the history.
    fn sides(&self) -> usize {
        self.inner.listens().iter().map(|l| l.sides.len()).sum()
    }
}

#[async_trait]
impl ListenLog for Books {
    async fn start_album(&self, album_id: &str, at: UtcMillis) -> PortResult<ListenId> {
        self.open().await?;
        self.inner.start_album(album_id, at).await
    }

    async fn record_side(&self, listen: ListenId, side: SideListen) -> PortResult<()> {
        self.open().await?;
        let takes = *locked(&self.takes);
        sleep(takes).await;
        self.inner.record_side(listen, side).await
    }

    async fn finish_album(
        &self,
        listen: ListenId,
        status: AlbumListenStatus,
        at: UtcMillis,
    ) -> PortResult<()> {
        self.open().await?;
        self.on_finish.run();
        self.inner.finish_album(listen, status, at).await
    }

    async fn heard_in_full(&self, limit: usize) -> PortResult<Vec<HeardAlbum>> {
        self.inner.heard_in_full(limit).await
    }
}

/// What was so when the file was handed to the installer.
#[derive(Debug)]
struct AtInstall {
    view: TurntableView,
    sides_written: usize,
    load: Result<TurntableView, DriverError>,
    drop: Result<TurntableView, DriverError>,
}

/// The fake source, which looks at the turntable when it is asked to install.
struct Installer {
    fake: Arc<FakeUpdateSource>,
    listening: Listening,
    books: Arc<Books>,
    seen: Mutex<Vec<AtInstall>>,
    /// The install waits here until the test lets it end.
    held: AtomicBool,
    go_on: Notify,
    /// What the next install comes to, when it is not the fake's answer.
    answer: Mutex<Option<Problem>>,
    /// The next download or install panics.
    download_panics: AtomicBool,
    install_panics: AtomicBool,
    /// The install writes the line that the adapter's hook writes before the
    /// installer.
    starts: AtomicBool,
}

#[async_trait]
impl UpdateSource for Installer {
    async fn look(&self) -> Result<Option<Version>, Problem> {
        self.fake.look().await
    }

    async fn download(&self, version: &Version, progress: Progress) -> Result<Package, Problem> {
        assert!(
            !self.download_panics.swap(false, Ordering::SeqCst),
            "a scripted panic"
        );
        self.fake.download(version, progress).await
    }

    async fn install(&self, package: Package) -> Problem {
        let driver = &self.listening.driver;
        let at = AtInstall {
            view: driver.view().await.expect("the driver runs"),
            sides_written: self.books.sides(),
            load: driver.command(load()).await,
            drop: driver.command(Command::DropNeedle { track: None }).await,
        };
        locked(&self.seen).push(at);
        if self.starts.load(Ordering::SeqCst) {
            installer_starting(&AtomicBool::new(false));
        }
        if self.held.load(Ordering::SeqCst) {
            self.go_on.notified().await;
        }
        assert!(
            !self.install_panics.swap(false, Ordering::SeqCst),
            "a scripted panic"
        );
        let fake = self.fake.install(package).await;
        locked(&self.answer).take().unwrap_or(fake)
    }
}

fn record() -> Album {
    Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: TRACK.into(),
            title: "Track 1".into(),
            duration_ms: 60_000,
            disc_number: None,
        }],
    }
}

fn load() -> Command {
    let album = record();
    let plan = pack(&album.tracks, PackingPolicy::default());
    Command::Load { album, plan }
}

/// A service that offers 1.2.0 to a turntable with nothing on it.
struct Bench {
    _dir: tempfile::TempDir,
    fake: Arc<FakeUpdateSource>,
    source: Arc<Installer>,
    player: Arc<Player>,
    books: Arc<Books>,
    listening: Listening,
    clock: Arc<FakeClock>,
    service: UpdateService,
}

impl Bench {
    async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let player = Arc::new(Player::default());
        let books = Arc::new(Books::default());
        let clock = Arc::new(RuntimeClock::new());
        let (history, recording) = recorder(books.clone(), clock.clone());
        tokio::spawn(recording.run());
        let history = Arc::new(history);
        let (driver, task) = driver(player.clone(), clock, history.clone());
        tokio::spawn(task.run());
        let listening = Listening { driver, history };
        let fake = Arc::new(FakeUpdateSource::default());
        fake.push_look(Ok(Some(version("1.2.0"))));
        let source = Arc::new(Installer {
            fake: fake.clone(),
            listening: listening.clone(),
            books: books.clone(),
            seen: Mutex::default(),
            held: AtomicBool::new(false),
            go_on: Notify::new(),
            answer: Mutex::default(),
            download_panics: AtomicBool::new(false),
            install_panics: AtomicBool::new(false),
            starts: AtomicBool::new(false),
        });
        let clock = Arc::new(FakeClock::new(UtcMillis(START)));
        let service = UpdateService::new(
            version("1.1.0"),
            Some(Source {
                updates: source.clone(),
                listening: listening.clone(),
            }),
            dir.path(),
            clock.clone(),
        );
        service.check().await;
        fake.hold();
        Self {
            _dir: dir,
            fake,
            source,
            player,
            books,
            listening,
            clock,
            service,
        }
    }

    async fn send(&self, command: Command) -> TurntableView {
        self.listening.driver.command(command).await.unwrap()
    }

    async fn view(&self) -> TurntableView {
        self.listening.driver.view().await.unwrap()
    }

    /// The listener's yes, whose download has just started.
    async fn yes(&self) {
        yes(&self.service);
        settle().await;
    }

    /// The whole file arrives, and the install step begins.
    async fn file_arrives(&self) {
        assert!(self.fake.finish_download(Ok(version("1.2.0"))));
        settle().await;
    }

    /// From the yes to well past every limit of the step.
    async fn update(&self) {
        self.yes().await;
        self.file_arrives().await;
        sleep(MINUTE).await;
    }

    fn downloads(&self) -> usize {
        self.fake
            .calls()
            .iter()
            .filter(|call| matches!(call, UpdateCall::Download(_)))
            .count()
    }

    fn installs(&self) -> usize {
        self.fake
            .calls()
            .iter()
            .filter(|call| matches!(call, UpdateCall::Install(_)))
            .count()
    }

    fn seen(&self) -> AtInstall {
        let mut seen = locked(&self.source.seen);
        assert_eq!(seen.len(), 1, "one install: {seen:?}");
        seen.remove(0)
    }

    /// A record with its needle up after 30 seconds of its side.
    async fn needle_up(&self) {
        self.send(load()).await;
        self.send(Command::DropNeedle { track: None }).await;
        sleep(30 * SECOND).await;
        self.send(Command::LiftNeedle).await;
    }

    /// The update stopped with `problem`: nothing was run, the offer is back,
    /// a record can be put on and played, and a new yes downloads again.
    async fn assert_stopped(&self, problem: Problem) {
        let snapshot = self.service.snapshot();
        assert_eq!(snapshot.phase, Some(Phase::Offered));
        assert_eq!(snapshot.problem, Some(problem));
        assert_eq!(self.installs(), 0, "no installer");
        self.assert_usable().await;
    }

    async fn assert_usable(&self) {
        // Whatever was scripted is over, and so is what still waits for it.
        *locked(&self.player.release_takes) = Duration::ZERO;
        *locked(&self.player.read_takes) = Duration::ZERO;
        *locked(&self.player.pause_takes) = Duration::ZERO;
        sleep(MINUTE).await;
        self.send(Command::Eject).await;
        self.send(load()).await;
        let playing = self.send(Command::DropNeedle { track: None }).await;
        assert_eq!(playing.state, State::Playing { side: 0 });
        self.send(Command::Eject).await;
        self.yes().await;
        assert_eq!(self.service.snapshot().phase, Some(Phase::Downloading));
    }
}

fn refused(command: &'static str) -> DriverError {
    DriverError::Domain(elepe_core::error::DomainError::InvalidTransition {
        state: "idle",
        command,
    })
}

#[tokio::test(start_paused = true)]
async fn the_record_is_put_back_and_the_history_written_before_the_installer_starts() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    assert_eq!(bench.books.sides(), 0, "the play is not written yet");

    bench.update().await;

    let at = bench.seen();
    assert_eq!(at.view.state, State::Idle);
    assert_eq!(at.sides_written, 1);
    assert_eq!(
        bench.player.inner.calls().last(),
        Some(&elepe_core::testing::PlaybackCall::Release)
    );
    // Nothing goes on while the installer starts.
    assert_eq!(at.load, Err(refused("load")));
    assert_eq!(at.drop, Err(refused("drop-needle")));
}

#[tokio::test(start_paused = true)]
async fn with_nothing_on_the_platter_what_waits_is_still_written() {
    let bench = Bench::new().await;
    bench.books.shut.store(true, Ordering::SeqCst);
    bench.needle_up().await;
    bench.send(Command::Eject).await;
    bench.books.shut.store(false, Ordering::SeqCst);
    assert_eq!(bench.books.sides(), 0);

    bench.update().await;

    assert_eq!(bench.seen().sides_written, 1);
}

#[tokio::test(start_paused = true)]
async fn a_needle_dropped_during_the_download_goes_on_and_nothing_installs_later() {
    let bench = Bench::new().await;
    bench.yes().await;
    bench.send(load()).await;
    bench.send(Command::DropNeedle { track: None }).await;
    let calls = bench.player.inner.calls();

    bench.file_arrives().await;

    let snapshot = bench.service.snapshot();
    assert_eq!(snapshot.phase, Some(Phase::Offered));
    assert_eq!(snapshot.problem, Some(Problem::SidePlaying));
    assert_eq!(bench.view().await.state, State::Playing { side: 0 });
    assert_eq!(
        bench.player.inner.calls(),
        calls,
        "the side was not touched"
    );

    // The side ends by itself, and a day passes.
    sleep(Duration::from_hours(24)).await;
    assert_eq!(bench.installs(), 0);
    assert_eq!(bench.service.snapshot().phase, Some(Phase::Offered));
    bench.assert_stopped(Problem::SidePlaying).await;
}

#[tokio::test(start_paused = true)]
async fn a_player_that_does_not_answer_stops_the_update_after_10_seconds() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    *locked(&bench.player.release_takes) = Duration::from_hours(1);
    bench.yes().await;
    let began = Instant::now();
    bench.file_arrives().await;

    tokio::time::sleep_until(began + 9 * SECOND).await;
    assert_eq!(bench.service.snapshot().phase, Some(Phase::Installing));
    sleep(2 * SECOND).await;
    assert_eq!(
        bench.service.snapshot().problem,
        Some(Problem::PlayerSilent)
    );

    // The player answers in the end.
    sleep(Duration::from_hours(2)).await;
    bench.assert_stopped(Problem::PlayerSilent).await;
}

#[tokio::test(start_paused = true)]
async fn an_answer_within_the_10_seconds_is_waited_for() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    *locked(&bench.player.release_takes) = 9 * SECOND;

    bench.update().await;

    assert_eq!(bench.installs(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_driver_that_is_busy_and_the_put_back_share_the_10_seconds() {
    let bench = Bench::new().await;
    bench.send(load()).await;
    bench.send(Command::DropNeedle { track: None }).await;
    *locked(&bench.player.pause_takes) = 6 * SECOND;
    *locked(&bench.player.release_takes) = 6 * SECOND;
    bench.yes().await;
    // A lift that the driver is busy with for 6 seconds, and then 6 more for
    // the put-back: each alone would be in time.
    let driver = bench.listening.driver.clone();
    let lift = tokio::spawn(async move { driver.command(Command::LiftNeedle).await });
    settle().await;

    bench.file_arrives().await;
    sleep(MINUTE).await;

    assert!(lift.await.unwrap().is_ok());
    bench.assert_stopped(Problem::PlayerSilent).await;
}

#[tokio::test(start_paused = true)]
async fn a_read_that_is_still_under_way_is_waited_for_and_no_longer_than_the_limit() {
    for (read, problem) in [(8, None), (60, Some(Problem::PlayerSilent))] {
        let bench = Bench::new().await;
        bench.send(load()).await;
        *locked(&bench.player.read_takes) = read * SECOND;
        bench.send(Command::DropNeedle { track: None }).await;
        // The read of the landing is out; the lift drops it and it runs on.
        sleep(4 * SECOND).await;
        bench.send(Command::LiftNeedle).await;

        bench.yes().await;
        bench.file_arrives().await;
        assert_eq!(bench.installs(), 0, "the read is still out");
        sleep(MINUTE).await;

        assert_eq!(bench.installs(), usize::from(problem.is_none()), "{read}");
        if let Some(problem) = problem {
            assert_eq!(bench.service.snapshot().problem, Some(problem));
        }
    }
}

#[tokio::test(start_paused = true)]
async fn a_runout_pause_that_waits_is_seen_before_the_put_back_forgets_it() {
    let bench = Bench::new().await;
    bench.send(load()).await;
    bench.send(Command::DropNeedle { track: None }).await;
    // The player is stuck at the end of the side and takes no pause.
    bench.player.inner.push_state(Ok(Some(PlaybackSnapshot {
        is_playing: true,
        track_uri: Some(TRACK.into()),
        progress_ms: 59_000,
        volume: DeviceVolume::Percent(50),
    })));
    bench
        .player
        .inner
        .fail_commands_with(PortError::new(PortErrorKind::Network, "scripted"));
    sleep(70 * SECOND).await;
    let view = bench.view().await;
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(view.unpaused, Some(Unpaused::WillRetry));

    bench.yes().await;
    bench.file_arrives().await;
    settle().await;

    assert_eq!(bench.installs(), 0);
    assert_eq!(
        bench.service.snapshot().problem,
        Some(Problem::PlayerSilent)
    );
    // The record stays, so the pause is still tried.
    assert_eq!(bench.view().await.unpaused, Some(Unpaused::WillRetry));
}

#[tokio::test(start_paused = true)]
async fn a_pause_that_fails_as_the_put_back_starts_is_seen_after_it() {
    let bench = Bench::new().await;
    bench.send(load()).await;
    bench.send(Command::DropNeedle { track: None }).await;
    bench
        .player
        .inner
        .fail_commands_with(PortError::new(PortErrorKind::Network, "scripted"));
    // The read before the new try fails too, so the pause stays owed.
    bench
        .player
        .inner
        .push_state(Err(PortError::new(PortErrorKind::Network, "scripted")));
    let hold = Arc::new(Hold);

    // Queued in this order: the look before, a lift, and the put-back.
    let (quiet, lifted) = tokio::join!(
        bench.listening.quiet(&hold),
        bench.listening.driver.command(Command::LiftNeedle),
    );

    assert_eq!(
        lifted.map(|view| view.state),
        Ok(State::NeedleUp { side: 0 })
    );
    assert_eq!(quiet, Err(Problem::PlayerSilent));
    assert_eq!(bench.view().await.state, State::Idle);
}

#[tokio::test(start_paused = true)]
async fn history_that_cannot_be_written_stops_the_update_and_waits_on() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    bench.books.shut.store(true, Ordering::SeqCst);

    bench.update().await;

    bench.assert_stopped(Problem::HistoryNotWritten).await;
    assert_eq!(bench.books.sides(), 0);
    bench.books.shut.store(false, Ordering::SeqCst);
    assert!(bench.listening.history.flush().await);
    assert!(bench.books.sides() >= 1, "it was still waiting");
}

#[tokio::test(start_paused = true)]
async fn a_history_that_never_answers_stops_the_update_after_5_seconds() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    bench.books.stuck.store(true, Ordering::SeqCst);
    bench.yes().await;
    bench.file_arrives().await;

    sleep(4 * SECOND).await;
    assert_eq!(bench.service.snapshot().phase, Some(Phase::Installing));
    sleep(2 * SECOND).await;

    bench.assert_stopped(Problem::HistoryNotWritten).await;
}

#[tokio::test(start_paused = true)]
async fn an_error_from_spotify_does_not_stop_the_update() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    *locked(&bench.player.release_error) = Some(PortErrorKind::Unauthorized);

    bench.update().await;

    let at = bench.seen();
    assert_eq!(at.view.state, State::Idle);
    assert_eq!(at.sides_written, 1);
}

#[tokio::test(start_paused = true)]
async fn an_installer_that_does_not_start_brings_the_offer_back_and_is_not_tried_by_itself() {
    for problem in [Problem::NotLaunched, Problem::NotSaved] {
        let bench = Bench::new().await;
        bench.needle_up().await;
        *locked(&bench.source.answer) = Some(problem);

        bench.update().await;

        assert_eq!(bench.seen().view.state, State::Idle);
        let snapshot = bench.service.snapshot();
        assert_eq!(snapshot.phase, Some(Phase::Offered), "{problem:?}");
        assert_eq!(snapshot.problem, Some(problem));
        // The timer finds the same version a day later.
        bench.clock.advance(Duration::from_hours(24));
        tokio::spawn(bench.service.clone().run());
        sleep(11 * SECOND).await;
        assert!(bench.fake.answer_look(0, Ok(Some(version("1.2.0")))));
        sleep(Duration::from_hours(1)).await;
        assert_eq!(bench.installs(), 1);
        assert_eq!(bench.downloads(), 1);

        bench.assert_usable().await;
        bench.file_arrives().await;
        sleep(MINUTE).await;
        assert_eq!(bench.installs(), 2, "a new yes tries again");
    }
}

#[tokio::test(start_paused = true)]
async fn a_panic_of_the_source_brings_the_offer_back_and_ends_the_hold() {
    for in_the_download in [true, false] {
        let bench = Bench::new().await;
        bench.needle_up().await;
        let panics = if in_the_download {
            &bench.source.download_panics
        } else {
            &bench.source.install_panics
        };
        panics.store(true, Ordering::SeqCst);

        bench.yes().await;
        if !in_the_download {
            bench.file_arrives().await;
        }
        sleep(MINUTE).await;

        let snapshot = bench.service.snapshot();
        assert_eq!(snapshot.phase, Some(Phase::Offered), "{in_the_download}");
        assert_eq!(snapshot.problem, Some(Problem::Unknown));
        assert_eq!(snapshot.received, None);
        bench.assert_usable().await;
    }
}

/// Elepé was closed during the step: no installer, no hold, and the goodbye
/// of a close goes through.
async fn assert_closed_and_nothing_run(bench: &Bench) {
    sleep(MINUTE).await;
    assert_eq!(bench.installs(), 0);
    assert_eq!(bench.service.snapshot().problem, None, "nothing is said");
    bench.send(Command::Eject).await;
    assert_eq!(bench.listening.driver.settled().await, Ok(()));
    assert!(bench.listening.history.flush().await);
    assert_eq!(bench.send(load()).await.state, State::Cued { side: 0 });
}

#[tokio::test(start_paused = true)]
async fn closing_before_the_file_has_arrived_runs_no_installer() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    bench.yes().await;

    assert!(bench.fake.finish_download(Ok(version("1.2.0"))));
    bench.service.close();

    assert_closed_and_nothing_run(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn closing_during_the_put_back_runs_no_installer_and_says_goodbye_as_usual() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    *locked(&bench.player.release_takes) = 3 * SECOND;
    bench.yes().await;
    bench.file_arrives().await;
    sleep(SECOND).await;

    bench.service.close();
    // What the exit handler does next, while the put-back is still out.
    bench.send(Command::Eject).await;
    assert_eq!(bench.listening.driver.settled().await, Ok(()));
    assert!(bench.listening.history.flush().await);

    assert_eq!(bench.books.sides(), 1);
    assert_closed_and_nothing_run(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn closing_during_the_flush_runs_no_installer() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    *locked(&bench.books.takes) = 3 * SECOND;
    bench.yes().await;
    bench.file_arrives().await;
    sleep(SECOND).await;
    assert_eq!(bench.books.sides(), 0, "the history is being written");

    bench.service.close();

    assert_closed_and_nothing_run(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn closing_right_before_the_file_is_handed_over_runs_no_installer() {
    let bench = Bench::new().await;
    bench.needle_up().await;
    let service = bench.service.clone();
    let closed = Arc::new(AtomicBool::new(false));
    let seen = Arc::clone(&closed);
    bench.books.on_finish.set(move || {
        service.close();
        seen.store(true, Ordering::SeqCst);
    });

    bench.yes().await;
    bench.file_arrives().await;

    assert_closed_and_nothing_run(&bench).await;
    assert!(closed.load(Ordering::SeqCst), "the step came that far");
}

/// The lines of the updates, without those of the turntable and the history.
fn update_lines() -> Vec<String> {
    let mut lines = Log::shipped();
    lines.retain(|line| line.contains("elepe_lib::update::"));
    lines
}

/// The one line of an update that the service refused or gave up.
fn not_installed(code: &str) -> String {
    format!(r#"WARN elepe_lib::update::service: an update was not installed code="{code}""#)
}

fn not_installed_lines() -> Vec<String> {
    let mut lines = update_lines();
    lines.retain(|line| line.contains("an update was not installed"));
    lines
}

#[tokio::test(start_paused = true)]
async fn an_installed_update_writes_the_look_the_download_and_the_installer_in_that_order() {
    Log::listen();
    let bench = Bench::new().await;
    bench.source.starts.store(true, Ordering::SeqCst);

    bench.update().await;

    assert_eq!(
        update_lines(),
        [
            r#"INFO elepe_lib::update::service: a look for an update ended code="Offer""#,
            r#"INFO elepe_lib::update::service: the download of an update ended code="Done""#,
            "INFO elepe_lib::update::plugin: the installer of an update is starting",
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_yes_refused_for_a_side_that_plays_writes_one_line() {
    Log::listen();
    let bench = Bench::new().await;

    let answer = bench.service.start(&version("1.2.0"), true);

    assert_eq!(answer, Some(UpdateAnswer::SidePlaying));
    assert_eq!(not_installed_lines(), [not_installed("SidePlaying")]);
}

#[tokio::test(start_paused = true)]
async fn each_way_the_step_stops_writes_one_line_with_its_code() {
    type Script = fn(&Bench);
    let stops: [(&str, Script); 3] = [
        ("SidePlaying", |_| {}),
        ("PlayerSilent", |bench| {
            *locked(&bench.player.release_takes) = Duration::from_hours(1);
        }),
        ("HistoryNotWritten", |bench| {
            bench.books.shut.store(true, Ordering::SeqCst);
        }),
    ];
    for (code, script) in stops {
        Log::listen();
        let bench = Bench::new().await;
        bench.needle_up().await;
        script(&bench);
        bench.yes().await;
        if code == "SidePlaying" {
            bench.send(Command::DropNeedle { track: None }).await;
        }

        bench.file_arrives().await;
        sleep(MINUTE).await;

        assert_eq!(not_installed_lines(), [not_installed(code)], "{code}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_panic_writes_one_line_and_an_installer_that_does_not_start_writes_none_here() {
    for panics in [true, false] {
        Log::listen();
        let bench = Bench::new().await;
        bench.source.install_panics.store(panics, Ordering::SeqCst);

        bench.update().await;

        // The adapter writes the line for its own failure.
        let expected: Vec<String> = panics
            .then(|| not_installed("Unknown"))
            .into_iter()
            .collect();
        assert_eq!(not_installed_lines(), expected, "{panics}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_step_that_closing_stops_writes_nothing_of_it() {
    Log::listen();
    let bench = Bench::new().await;
    bench.needle_up().await;
    bench.books.shut.store(true, Ordering::SeqCst);
    let service = bench.service.clone();
    *locked(&bench.player.release_takes) = 3 * SECOND;
    bench.yes().await;
    bench.file_arrives().await;

    service.close();
    sleep(MINUTE).await;

    assert_eq!(not_installed_lines(), [""; 0]);
}
