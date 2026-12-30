//! The deletion against fakes, with a real driver and a real recorder.

use std::sync::atomic::{AtomicBool, Ordering};

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::{
    AlbumListenStatus, HeardAlbum, LibraryPort, ListenId, ListenLog, Page, PlayLog, PlayRecord,
    PlaySource, PortError, PortErrorKind, PortResult, RecentPlaysPort, SavedAlbum, SessionStatus,
    ShelfRepo, SideListen,
};
use elepe_core::testing::{
    FakeLibrary, FakeListenerData, FakePlayback, InMemoryListenLog, InMemoryPlayLog, InMemoryShelf,
    PlaybackCall,
};
use elepe_spotify::auth::{AuthError, SessionReport, SessionState};
use tokio::sync::{Semaphore, watch};
use tokio::time::sleep;

use super::*;
use crate::auth_backend::{AuthBackend, UnavailableAccount};
use crate::commands::auth::AuthState;
use crate::commands::error::ErrorCode;
use crate::commands::shelf::ShelfSnapshot;
use crate::commands::turntable::TurntableService;
use crate::runtime::{Poller, RuntimeClock, driver, recorder};

/// A session that ends with a log out, unless the log out is refused.
#[derive(Default)]
struct Session {
    out: AtomicBool,
    refuses: AtomicBool,
    told: watch::Sender<SessionReport>,
}

#[async_trait]
impl AuthBackend for Session {
    fn client_id_configured(&self) -> bool {
        true
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        Ok(if self.out.load(Ordering::SeqCst) {
            SessionStatus::LoggedOut
        } else {
            SessionStatus::LoggedIn
        })
    }

    async fn login(&self, _client_id: Option<&str>) -> Result<(), AuthError> {
        Err(AuthError::LoggedOut)
    }

    async fn cancel(&self) {}

    async fn logout(&self) -> Result<(), AuthError> {
        if self.refuses.load(Ordering::SeqCst) {
            return Err(AuthError::LoggedOut);
        }
        self.out.store(true, Ordering::SeqCst);
        self.told
            .send_modify(|report| report.session = SessionState::LoggedOut { ended: false });
        Ok(())
    }

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.told.subscribe()
    }
}

/// Spotify, whose answers wait for the test.
struct Slow {
    asked: Semaphore,
    held: Semaphore,
    library: FakeLibrary,
}

impl Slow {
    async fn answer(&self) {
        self.asked.add_permits(1);
        self.held.acquire().await.unwrap().forget();
    }

    async fn asked(&self) {
        self.asked.acquire().await.unwrap().forget();
    }
}

#[async_trait]
impl LibraryPort for Slow {
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
        self.answer().await;
        self.library.saved_albums(cursor).await
    }

    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
        self.library.album_tracks(album_id).await
    }
}

#[async_trait]
impl RecentPlaysPort for Slow {
    async fn recently_played(&self, _after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        self.answer().await;
        Ok(vec![PlayRecord {
            track_uri: "spotify:track:1".into(),
            title: "One".into(),
            artists: vec!["Artist".into()],
            played_at: UtcMillis(5_000),
            context_uri: None,
            source: PlaySource::RecentlyPlayed,
        }])
    }
}

struct Covers {
    cleared: AtomicBool,
    works: AtomicBool,
}

impl CoverCache for Covers {
    fn clear(&self) -> bool {
        let works = self.works.load(Ordering::SeqCst);
        self.cleared.fetch_or(works, Ordering::SeqCst);
        works
    }
}

struct Bench {
    session: Arc<Session>,
    auth: AuthService,
    spotify: Arc<Slow>,
    shelf: Arc<ShelfService>,
    check: AlbumCheck,
    albums: Arc<InMemoryShelf>,
    plays: Arc<InMemoryPlayLog>,
    poller: Arc<Poller>,
    playback: Arc<FakePlayback>,
    turntable: TurntableService,
    data: Arc<FakeListenerData>,
    covers: Arc<Covers>,
    service: ListenerDataService,
}

fn lp() -> Album {
    Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "One".into(),
            duration_ms: 10 * 60_000,
            disc_number: None,
        }],
    }
}

/// Everything wired as the app does it, over a log of listens.
async fn bench_over(listens: Arc<dyn ListenLog>) -> Bench {
    let session = Arc::new(Session::default());
    let spotify = Arc::new(Slow {
        asked: Semaphore::new(0),
        held: Semaphore::new(0),
        library: FakeLibrary::new(5).with_album(lp()),
    });
    let albums = Arc::new(InMemoryShelf::default());
    albums.upsert(&[lp()]).await.unwrap();
    let plays = Arc::new(InMemoryPlayLog::default());
    let gate = StoreGate::default();
    let clock = Arc::new(RuntimeClock::new());
    let (history, recording) = recorder(listens, clock.clone());
    tokio::spawn(recording.run());
    let history = Arc::new(history);
    let playback = Arc::new(FakePlayback::new());
    let (handle, task) = driver(playback.clone(), clock, history.clone());
    tokio::spawn(task.run());
    let data = Arc::new(FakeListenerData::default());
    let covers = Arc::new(Covers {
        cleared: AtomicBool::new(false),
        works: AtomicBool::new(true),
    });
    Bench {
        auth: AuthService::new(session.clone(), Arc::new(UnavailableAccount)),
        shelf: Arc::new(
            ShelfService::new(session.clone(), spotify.clone(), albums.clone())
                .behind(gate.clone()),
        ),
        check: AlbumCheck::new(
            spotify.clone(),
            albums.clone(),
            Arc::new(RuntimeClock::new()),
        ),
        poller: Arc::new(
            Poller::new(session.clone(), spotify.clone(), plays.clone()).behind(gate.clone()),
        ),
        service: ListenerDataService::new(
            data.clone(),
            Listening {
                driver: handle.clone(),
                history,
            },
            gate,
            covers.clone(),
        ),
        turntable: TurntableService::new(handle, albums.clone()),
        session,
        spotify,
        albums,
        plays,
        playback,
        data,
        covers,
    }
}

async fn bench() -> Bench {
    bench_over(Arc::new(InMemoryListenLog::default())).await
}

impl Bench {
    async fn delete(&self) -> Result<AuthSnapshot, IpcError> {
        self.service
            .delete_everything(&self.auth, &self.shelf, &self.check)
            .await
    }

    fn logged_out(&self) -> bool {
        self.session.out.load(Ordering::SeqCst)
    }

    /// It said so, and the listener can ask again.
    async fn assert_refused(&self) {
        let error = self.delete().await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Storage);
        assert!(error.retryable);
        assert!(!self.logged_out());
    }
}

#[tokio::test]
async fn it_deletes_the_data_and_the_covers_and_then_logs_out() {
    let bench = bench().await;

    let snapshot = bench.delete().await.unwrap();

    assert_eq!(snapshot.session, AuthState::LoggedOut { ended: false });
    assert_eq!(bench.data.erased(), 1);
    assert!(bench.covers.cleared.load(Ordering::SeqCst));
    assert!(bench.logged_out());
}

#[tokio::test]
async fn data_that_is_not_deleted_leaves_the_listener_connected_to_try_again() {
    let bench = bench().await;
    bench.data.fail(true);
    bench.assert_refused().await;

    bench.data.fail(false);
    bench.delete().await.unwrap();

    assert!(bench.logged_out());
}

#[tokio::test]
async fn covers_that_are_not_cleared_leave_the_listener_connected() {
    let bench = bench().await;
    bench.covers.works.store(false, Ordering::SeqCst);

    bench.assert_refused().await;
}

#[tokio::test]
async fn a_log_out_that_fails_is_told_and_can_be_tried_again() {
    let bench = bench().await;
    bench.session.refuses.store(true, Ordering::SeqCst);
    assert!(bench.delete().await.is_err());

    bench.session.refuses.store(false, Ordering::SeqCst);
    bench.delete().await.unwrap();

    assert_eq!(bench.data.erased(), 2);
}

/// The side is paused, and its listen is in the log before the deletion, so
/// nothing of it is written afterwards.
#[tokio::test]
async fn a_side_that_plays_is_stopped_and_its_record_put_back_first() {
    let listens = Arc::new(InMemoryListenLog::default());
    let bench = bench_over(listens).await;
    bench.turntable.load("lp").await.unwrap();
    bench.turntable.drop_needle().await.unwrap();

    bench.delete().await.unwrap();

    assert_eq!(bench.turntable.state().await.unwrap().album_id, None);
    assert!(bench.playback.calls().contains(&PlaybackCall::Pause));
    assert_eq!(bench.data.erased(), 1);
}

#[tokio::test]
async fn a_record_can_go_on_again_once_it_has_ended() {
    let bench = bench().await;
    bench.delete().await.unwrap();

    assert!(bench.turntable.load("lp").await.is_ok());
}

/// Refuses every write, so the recorder keeps them for later.
struct FullDisk;

#[async_trait]
impl ListenLog for FullDisk {
    async fn start_album(&self, _album_id: &str, _at: UtcMillis) -> PortResult<ListenId> {
        Err(PortError::new(PortErrorKind::Storage, "full"))
    }

    async fn record_side(&self, _listen: ListenId, _side: SideListen) -> PortResult<()> {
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
async fn a_listen_still_to_be_written_refuses_the_deletion_that_it_would_outlive() {
    let bench = bench_over(Arc::new(FullDisk)).await;
    bench.turntable.load("lp").await.unwrap();
    bench.turntable.drop_needle().await.unwrap();

    bench.assert_refused().await;

    assert_eq!(bench.data.erased(), 0);
}

#[tokio::test(start_paused = true)]
async fn the_reads_of_spotify_under_way_are_waited_for() {
    let bench = Arc::new(bench().await);
    let (shelf, poller) = (bench.shelf.clone(), bench.poller.clone());
    let syncing = tokio::spawn(async move { shelf.sync().await });
    let polling = tokio::spawn(async move { poller.poll_once().await });
    bench.spotify.asked().await;
    bench.spotify.asked().await;

    let deleting = tokio::spawn({
        let bench = bench.clone();
        async move { bench.delete().await }
    });
    sleep(Duration::from_secs(1)).await;
    assert_eq!(bench.data.erased(), 0);
    bench.spotify.held.add_permits(2);

    deleting.await.unwrap().unwrap();
    assert_eq!(bench.data.erased(), 1);
    // Both had stored what they read by the time it was deleted.
    assert!(syncing.is_finished() && polling.is_finished());
}

#[tokio::test(start_paused = true)]
async fn a_read_of_spotify_that_does_not_end_refuses_the_deletion() {
    let bench = bench().await;
    let shelf = bench.shelf.clone();
    let _syncing = tokio::spawn(async move { shelf.sync().await });
    bench.spotify.asked().await;

    bench.assert_refused().await;

    assert_eq!(bench.data.erased(), 0);
}

/// A sync and a poll asked for during the deletion find the session gone.
#[tokio::test(start_paused = true)]
async fn nothing_is_read_or_stored_by_those_who_waited_for_the_deletion() {
    let bench = bench().await;
    bench.albums.retain_only(&[]).await.unwrap();
    let erasing = bench.service.gate.erasing().await;
    let (shelf, poller) = (bench.shelf.clone(), bench.poller.clone());
    let syncing = tokio::spawn(async move { shelf.sync().await });
    let polling = tokio::spawn(async move { poller.poll_once().await });
    sleep(Duration::from_secs(1)).await;
    bench.auth.logout().await.unwrap();
    drop(erasing);

    // With a limit: a read of Spotify would wait here for ever.
    let synced = timeout(Duration::from_mins(1), syncing).await.unwrap();
    assert_eq!(synced.unwrap(), Ok(ShelfSnapshot::LoggedOut));
    timeout(Duration::from_mins(1), polling)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(bench.spotify.asked.available_permits(), 0);
    assert_eq!(bench.albums.list().await, Ok(Vec::new()));
    assert_eq!(bench.plays.recent(10).await, Ok(Vec::new()));
}
