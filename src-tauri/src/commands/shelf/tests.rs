//! The shelf use cases against fakes: no network, database or Tauri runtime.

use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::{Album, Track};
use elepe_core::ports::{
    AlbumDetails, AlbumSummary, LibraryPort, Page, PortError, PortErrorKind, PortResult,
    SavedAlbum, SessionStatus, ShelfRepo,
};
use elepe_core::shelf::sync_shelf;
use elepe_core::testing::{FakeLibrary, FakePlayback, InMemoryShelf};
use elepe_spotify::auth::AuthError;
use serde_json::{Value, json};

use super::{AlbumSidesView, ShelfAlbum, ShelfService, ShelfSnapshot, sides_of};
use crate::album_check::AlbumCheck;
use crate::auth_backend::AuthBackend;
use crate::commands::error::{ErrorCode, IpcError};
use crate::commands::turntable::{TurntableService, load_checked};
use crate::runtime::{DriverHandle, Event, EventSink, RuntimeClock, driver};
use crate::test_log::Log;

/// A session whose state the test fixes. Login and logout are not used here.
struct StubAuth {
    configured: bool,
    status: Result<SessionStatus, AuthError>,
}

impl StubAuth {
    fn logged_in() -> Arc<Self> {
        Arc::new(Self {
            configured: true,
            status: Ok(SessionStatus::LoggedIn),
        })
    }

    fn answering(status: Result<SessionStatus, AuthError>) -> Arc<Self> {
        Arc::new(Self {
            configured: true,
            status,
        })
    }

    fn without_client_id() -> Arc<Self> {
        Arc::new(Self {
            configured: false,
            status: Ok(SessionStatus::LoggedIn),
        })
    }
}

#[async_trait]
impl AuthBackend for StubAuth {
    fn client_id_configured(&self) -> bool {
        self.configured
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        self.status.clone()
    }

    async fn login(&self, _client_id: Option<&str>) -> Result<(), AuthError> {
        Err(AuthError::LoggedOut)
    }

    async fn logout(&self) -> Result<(), AuthError> {
        Err(AuthError::LoggedOut)
    }

    async fn cancel(&self) {}

    fn changes(&self) -> tokio::sync::watch::Receiver<elepe_spotify::auth::SessionReport> {
        tokio::sync::watch::channel(elepe_spotify::auth::SessionReport::default()).1
    }
}

/// A library that serves a fixed list, can be made to fail, and counts calls.
struct ScriptedLibrary {
    albums: FakeLibrary,
    failure: Mutex<Option<PortError>>,
    /// The failure spares the first page, as a refusal part-way does.
    after_first_page: AtomicBool,
    calls: AtomicUsize,
    /// Track reads, how long each takes, and what the listener has hidden.
    reads: AtomicUsize,
    unreadable: AtomicBool,
    read_takes: Mutex<Duration>,
    hidden: Mutex<Vec<String>>,
}

impl ScriptedLibrary {
    fn serving(albums: Vec<Album>) -> Arc<Self> {
        let albums = albums
            .into_iter()
            .fold(FakeLibrary::new(2), FakeLibrary::with_album);
        Arc::new(Self {
            albums,
            failure: Mutex::new(None),
            after_first_page: AtomicBool::new(false),
            calls: AtomicUsize::new(0),
            reads: AtomicUsize::new(0),
            unreadable: AtomicBool::new(false),
            read_takes: Mutex::default(),
            hidden: Mutex::default(),
        })
    }

    fn failing_with(&self, kind: Option<PortErrorKind>) {
        *self.failure.lock().unwrap() = kind.map(|k| PortError::new(k, "detail"));
    }

    fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    fn hide(&self, n: u32) {
        self.hidden.lock().unwrap().push(track(n, 1).uri);
    }

    fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl LibraryPort for ScriptedLibrary {
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        let spared = cursor.is_none() && self.after_first_page.load(Ordering::SeqCst);
        if let Some(error) = self.failure.lock().unwrap().clone()
            && !spared
        {
            return Err(error);
        }
        self.albums.saved_albums(cursor).await
    }

    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        let takes = *self.read_takes.lock().unwrap();
        tokio::time::sleep(takes).await;
        if self.unreadable.load(Ordering::SeqCst) {
            return Err(PortError::new(PortErrorKind::Network, "down"));
        }
        let mut tracks = self.albums.album_tracks(album_id).await?;
        let hidden = self.hidden.lock().unwrap();
        tracks.retain(|t| !hidden.contains(&t.uri));
        Ok(tracks)
    }
}

fn track(n: u32, minutes: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: minutes * 60_000,
        disc_number: None,
    }
}

fn album(id: &str, title: &str, tracks: Vec<Track>) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: title.into(),
        artists: vec!["Artist".into()],
        image_url: Some(format!("https://i.scdn.co/image/{id}")),
        tracks,
    }
}

/// An album long enough for two sides of two tracks.
fn lp(id: &str, title: &str) -> Album {
    album(
        id,
        title,
        vec![track(1, 10), track(2, 10), track(3, 10), track(4, 10)],
    )
}

async fn cached(albums: Vec<Album>) -> Arc<InMemoryShelf> {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&albums).await.unwrap();
    repo
}

fn service(
    auth: Arc<StubAuth>,
    library: &Arc<ScriptedLibrary>,
    repo: &Arc<InMemoryShelf>,
) -> ShelfService {
    ShelfService::new(auth, library.clone(), repo.clone())
}

fn ready(snapshot: ShelfSnapshot) -> (Vec<String>, bool) {
    match snapshot {
        ShelfSnapshot::Ready { albums, stale, .. } => {
            (albums.into_iter().map(|a| a.title).collect(), stale)
        }
        other @ ShelfSnapshot::LoggedOut => panic!("expected a shelf, got {other:?}"),
    }
}

// ----------------------------------------------------------------- list

#[tokio::test]
async fn list_shows_the_cached_shelf_as_stale_without_calling_spotify() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha"), lp("b", "Bravo")]).await;

    let shelf = service(StubAuth::logged_in(), &library, &repo)
        .list()
        .await
        .unwrap();

    assert_eq!(ready(shelf), (vec!["Alpha".into(), "Bravo".into()], true));
    assert_eq!(library.calls(), 0);
}

#[tokio::test]
async fn list_maps_an_album_for_the_view() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let shelf = service(StubAuth::logged_in(), &library, &repo)
        .list()
        .await
        .unwrap();

    assert_eq!(
        shelf,
        ShelfSnapshot::Ready {
            albums: vec![ShelfAlbum {
                id: "a".into(),
                title: "Alpha".into(),
                artists: vec!["Artist".into()],
                total_tracks: 4,
                image_url: Some("https://i.scdn.co/image/a".into()),
            }],
            stale: true,
            problem: None,
        }
    );
}

#[tokio::test]
async fn an_empty_shelf_and_a_logged_out_session_are_different_states() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![]).await;
    let populated = cached(vec![lp("a", "Alpha")]).await;

    let empty = service(StubAuth::logged_in(), &library, &repo).list().await;
    let out = service(
        StubAuth::answering(Ok(SessionStatus::LoggedOut)),
        &library,
        &populated,
    )
    .list()
    .await;

    assert_eq!(ready(empty.unwrap()), (Vec::<String>::new(), true));
    // Logged out hides even a cached shelf: login is requested instead.
    assert_eq!(out.unwrap(), ShelfSnapshot::LoggedOut);
}

#[tokio::test]
async fn without_a_client_id_there_is_no_shelf_to_show() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let shelf = service(StubAuth::without_client_id(), &library, &repo)
        .list()
        .await;

    assert_eq!(shelf.unwrap(), ShelfSnapshot::LoggedOut);
}

#[tokio::test]
async fn an_offline_start_still_shows_the_cached_shelf_as_stale() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let offline = StubAuth::answering(Err(AuthError::Network("down".into())));

    let shelf = service(offline, &library, &repo).list().await.unwrap();

    assert_eq!(ready(shelf), (vec!["Alpha".into()], true));
}

#[tokio::test]
async fn other_session_failures_are_reported_not_hidden() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let broken = StubAuth::answering(Err(AuthError::Provider("invalid_client".into())));

    let error = service(broken, &library, &repo).list().await.unwrap_err();

    assert_eq!(error.code, ErrorCode::SpotifyRejected);
}

// ----------------------------------------------------------------- sync

#[tokio::test]
async fn sync_replaces_the_cache_with_the_library_and_marks_it_fresh() {
    let library =
        ScriptedLibrary::serving(vec![lp("a", "Alpha"), lp("b", "Bravo"), lp("c", "Charlie")]);
    let repo = cached(vec![lp("gone", "Gone"), lp("a", "Alpha")]).await;
    let service = service(StubAuth::logged_in(), &library, &repo);

    let synced = service.sync().await.unwrap();
    let listed = service.list().await.unwrap();

    let expected = (
        vec!["Alpha".to_owned(), "Bravo".into(), "Charlie".into()],
        false,
    );
    assert_eq!(ready(synced), expected);
    assert_eq!(ready(listed), expected);
}

#[tokio::test]
async fn sync_without_a_session_asks_for_login_and_makes_no_request() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    let repo = cached(vec![lp("old", "Old")]).await;

    let shelf = service(
        StubAuth::answering(Ok(SessionStatus::LoggedOut)),
        &library,
        &repo,
    )
    .sync()
    .await;

    assert_eq!(shelf.unwrap(), ShelfSnapshot::LoggedOut);
    assert_eq!(library.calls(), 0);
    assert_eq!(repo.list().await.unwrap().len(), 1);
}

/// What a refresh said went wrong, as the code and whether to try again.
fn problem(snapshot: &ShelfSnapshot) -> Option<(ErrorCode, bool)> {
    match snapshot {
        ShelfSnapshot::Ready { problem, .. } => problem.as_ref().map(|p| (p.code, p.retryable)),
        ShelfSnapshot::LoggedOut => panic!("expected a shelf"),
    }
}

#[tokio::test]
async fn a_failed_sync_returns_the_cached_shelf_as_stale_with_the_problem() {
    let cases = [
        (
            PortErrorKind::RateLimited { retry_after: None },
            ErrorCode::RateLimited,
            true,
        ),
        (PortErrorKind::Network, ErrorCode::Network, true),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            ErrorCode::QuotaExceeded,
            false,
        ),
    ];
    for (kind, code, retryable) in cases {
        let library = ScriptedLibrary::serving(vec![lp("new", "New")]);
        let repo = cached(vec![lp("a", "Alpha")]).await;
        let service = service(StubAuth::logged_in(), &library, &repo);
        let synced = service.sync().await.unwrap();
        assert_eq!(problem(&synced), None, "{kind:?}");
        library.failing_with(Some(kind.clone()));

        let failed = service.sync().await.unwrap();
        let listed = service.list().await.unwrap();

        assert_eq!(problem(&failed), Some((code, retryable)), "{kind:?}");
        // The shelf of the last good sync survives, flagged stale again.
        assert_eq!(ready(failed), (vec!["New".into()], true), "{kind:?}");
        assert_eq!(problem(&listed), None, "{kind:?}");
        assert_eq!(ready(listed), (vec!["New".into()], true), "{kind:?}");
    }
}

#[tokio::test]
async fn a_refresh_refused_on_a_later_page_returns_the_pages_it_stored() {
    // Two albums to a page, so the third is on the page that is refused.
    let library =
        ScriptedLibrary::serving(vec![lp("b", "Bravo"), lp("c", "Charlie"), lp("d", "Delta")]);
    library.failing_with(Some(PortErrorKind::QuotaExceeded { retry_after: None }));
    library.after_first_page.store(true, Ordering::SeqCst);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let shelf = service(StubAuth::logged_in(), &library, &repo)
        .sync()
        .await
        .unwrap();

    assert_eq!(problem(&shelf), Some((ErrorCode::QuotaExceeded, false)));
    // Nothing was removed: the whole list was never read.
    assert_eq!(
        ready(shelf),
        (vec!["Alpha".into(), "Bravo".into(), "Charlie".into()], true)
    );
}

#[tokio::test]
async fn a_lost_session_during_a_refresh_is_still_an_error() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    library.failing_with(Some(PortErrorKind::Unauthorized));
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let error = service(StubAuth::logged_in(), &library, &repo)
        .sync()
        .await
        .unwrap_err();

    assert_eq!((error.code, error.retryable), (ErrorCode::LoggedOut, false));
}

/// A shelf that can be read and not written.
struct ReadOnly(Arc<InMemoryShelf>);

impl ReadOnly {
    fn refuse() -> PortError {
        PortError::new(PortErrorKind::Storage, "detail")
    }
}

#[async_trait]
impl ShelfRepo for ReadOnly {
    async fn list(&self) -> PortResult<Vec<AlbumSummary>> {
        self.0.list().await
    }

    async fn get(&self, album_id: &str) -> PortResult<Option<Album>> {
        self.0.get(album_id).await
    }

    async fn upsert(&self, _albums: &[Album]) -> PortResult<()> {
        Err(Self::refuse())
    }

    async fn update_details(&self, _albums: &[AlbumDetails]) -> PortResult<()> {
        Err(Self::refuse())
    }

    async fn replace_tracks(&self, _album_id: &str, _tracks: &[Track]) -> PortResult<bool> {
        Err(Self::refuse())
    }

    async fn retain_only(&self, _keep: &[String]) -> PortResult<()> {
        Err(Self::refuse())
    }
}

#[tokio::test]
async fn a_storage_failure_during_a_refresh_is_still_an_error() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    let repo = Arc::new(ReadOnly(cached(vec![lp("a", "Alpha")]).await));
    let service = ShelfService::new(StubAuth::logged_in(), library.clone(), repo);

    let error = service.sync().await.unwrap_err();

    assert_eq!((error.code, error.retryable), (ErrorCode::Storage, false));
}

#[tokio::test]
async fn sync_while_offline_reports_the_network_and_makes_no_request() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    let repo = cached(vec![lp("old", "Old")]).await;
    let offline = StubAuth::answering(Err(AuthError::Network("down".into())));

    let error = service(offline, &library, &repo).sync().await.unwrap_err();

    assert_eq!((error.code, error.retryable), (ErrorCode::Network, true));
    assert_eq!(library.calls(), 0);
    assert_eq!(repo.list().await.unwrap().len(), 1);
}

/// The line `IpcError` writes for a command that failed with `code`.
fn command_failed(code: &str) -> String {
    format!("WARN elepe_lib::commands::error: a command failed code=\"{code}\"")
}

#[tokio::test]
async fn an_offline_start_that_shows_the_cached_shelf_records_no_failed_command() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("one", "First")]).await;
    let offline = StubAuth::answering(Err(AuthError::Network("down".into())));
    Log::listen();

    let shelf = service(offline, &library, &repo).list().await.unwrap();

    assert_eq!(ready(shelf), (vec!["First".to_owned()], true));
    assert_eq!(Log::shipped(), Vec::<String>::new());
}

#[tokio::test]
async fn a_sync_with_no_network_records_one_failed_command() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("one", "First")]).await;
    let offline = StubAuth::answering(Err(AuthError::Network("down".into())));
    Log::listen();

    service(offline, &library, &repo).sync().await.unwrap_err();

    assert_eq!(Log::shipped(), [command_failed("Network")]);
}

#[tokio::test]
async fn a_session_that_fails_for_another_reason_records_one_failed_command() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![]).await;
    let broken = StubAuth::answering(Err(AuthError::Decode("shape".into())));
    Log::listen();

    service(broken, &library, &repo).list().await.unwrap_err();

    assert_eq!(Log::shipped(), [command_failed("Unexpected")]);
}

#[tokio::test]
async fn a_refresh_that_stops_part_way_records_the_sync_and_the_failed_command() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("one", "First")]).await;
    library.failing_with(Some(PortErrorKind::Network));
    Log::listen();

    service(StubAuth::logged_in(), &library, &repo)
        .sync()
        .await
        .unwrap();

    assert_eq!(
        Log::shipped(),
        [
            "WARN elepe_lib::commands::shelf: shelf sync failed kind=\"Network\"".to_owned(),
            command_failed("Network"),
        ]
    );
}

#[tokio::test]
async fn syncing_twice_leaves_the_same_shelf() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha"), lp("b", "Bravo")]);
    let repo = cached(vec![]).await;
    let service = service(StubAuth::logged_in(), &library, &repo);

    let first = service.sync().await.unwrap();
    let second = service.sync().await.unwrap();

    assert_eq!(first, second);
}

// ---------------------------------------------------------- album sides

fn side_summary(view: &AlbumSidesView) -> Vec<(String, bool, Vec<String>)> {
    view.sides
        .iter()
        .map(|s| {
            (
                s.label.clone(),
                s.blank,
                s.tracks.iter().map(|t| t.title.clone()).collect(),
            )
        })
        .collect()
}

#[tokio::test]
async fn album_sides_come_from_the_core_packing() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let view = service(StubAuth::logged_in(), &library, &repo)
        .album_sides("a")
        .await
        .unwrap();

    assert_eq!(
        (view.album_id.as_str(), view.title.as_str()),
        ("a", "Alpha")
    );
    assert_eq!(view.artists, ["Artist"]);
    assert_eq!(
        side_summary(&view),
        [
            (
                "A".to_owned(),
                false,
                vec!["Track 1".to_owned(), "Track 2".into()]
            ),
            (
                "B".to_owned(),
                false,
                vec!["Track 3".to_owned(), "Track 4".into()]
            ),
        ]
    );
    assert_eq!(view.sides[0].duration_ms, 1_200_000);
    assert_eq!(view.sides[0].tracks[0].duration_ms, 600_000);
}

#[tokio::test]
async fn album_sides_carry_the_cover_of_the_album() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let view = service(StubAuth::logged_in(), &library, &repo)
        .album_sides("a")
        .await
        .unwrap();

    assert_eq!(view.image_url.as_deref(), Some("https://i.scdn.co/image/a"));
}

#[tokio::test]
async fn album_sides_of_an_album_without_a_cover_have_none() {
    let library = ScriptedLibrary::serving(vec![]);
    let bare = Album {
        image_url: None,
        ..lp("n", "No cover")
    };
    let repo = cached(vec![bare]).await;

    let view = service(StubAuth::logged_in(), &library, &repo)
        .album_sides("n")
        .await
        .unwrap();

    assert_eq!(view.image_url, None);
    assert_eq!(
        serde_json::to_value(&view).unwrap()["image_url"],
        Value::Null
    );
}

#[tokio::test]
async fn a_single_track_album_has_a_blank_second_side() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![album("s", "Single", vec![track(1, 5)])]).await;

    let view = service(StubAuth::logged_in(), &library, &repo)
        .album_sides("s")
        .await
        .unwrap();

    assert_eq!(
        side_summary(&view),
        [
            ("A".to_owned(), false, vec!["Track 1".to_owned()]),
            ("B".to_owned(), true, vec![]),
        ]
    );
}

#[tokio::test]
async fn sides_are_grouped_two_to_a_disc() {
    let library = ScriptedLibrary::serving(vec![]);
    let tracks = (1..=8).map(|n| track(n, 10)).collect();
    let repo = cached(vec![
        album("d", "Double", tracks),
        album("s", "Single", vec![track(1, 5)]),
        lp("a", "Alpha"),
    ])
    .await;
    let service = service(StubAuth::logged_in(), &library, &repo);

    let discs = |view: AlbumSidesView| -> Vec<(String, u32)> {
        view.sides.into_iter().map(|s| (s.label, s.disc)).collect()
    };

    assert_eq!(
        discs(service.album_sides("d").await.unwrap()),
        [
            ("A".into(), 1),
            ("B".into(), 1),
            ("C".into(), 2),
            ("D".into(), 2)
        ]
    );
    assert_eq!(
        discs(service.album_sides("s").await.unwrap()),
        [("A".into(), 1), ("B".into(), 1)],
        "the blank side is still on the first disc"
    );
    assert_eq!(
        discs(service.album_sides("a").await.unwrap()),
        [("A".into(), 1), ("B".into(), 1)]
    );
}

#[tokio::test]
async fn sides_of_an_album_that_is_not_on_the_shelf_are_not_found() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;

    let error = service(StubAuth::logged_in(), &library, &repo)
        .album_sides("missing")
        .await
        .unwrap_err();

    assert_eq!((error.code, error.retryable), (ErrorCode::NotFound, false));
}

// ------------------------------------------- the record on the platter

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

/// A turntable over the same shelf, with a player that is never asked.
fn turntable(repo: &Arc<InMemoryShelf>) -> TurntableService {
    turntable_and_driver(repo).1
}

/// The same, with the driver's handle to read the pressed track URIs.
fn turntable_and_driver(repo: &Arc<InMemoryShelf>) -> (DriverHandle, TurntableService) {
    let (handle, task) = driver(
        Arc::new(FakePlayback::new()),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    (handle.clone(), TurntableService::new(handle, repo.clone()))
}

/// The track URIs of the record on the platter.
async fn pressed_uris(driver: &DriverHandle) -> Vec<String> {
    let (album, _) = driver.pressing().await.unwrap().expect("a record is on");
    album.tracks.into_iter().map(|t| t.uri).collect()
}

fn check(library: &Arc<ScriptedLibrary>, repo: &Arc<InMemoryShelf>) -> AlbumCheck {
    AlbumCheck::new(library.clone(), repo.clone(), Arc::new(RuntimeClock::new()))
}

/// The album as a refresh would store it: each track on its release disc.
fn on_discs(mut album: Album, discs: &[u32]) -> Album {
    for (track, disc) in album.tracks.iter_mut().zip(discs) {
        track.disc_number = Some(*disc);
    }
    album
}

fn letters(view: &AlbumSidesView) -> String {
    view.sides.iter().map(|s| s.label.as_str()).collect()
}

#[tokio::test(start_paused = true)]
async fn a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served()
 {
    // The provider gives the discs: one track on disc 1, the other three on 2.
    let library = ScriptedLibrary::serving(vec![on_discs(lp("a", "Alpha"), &[1, 2, 2, 2])]);
    // Its tracks cannot be read yet, so the stored ones stand.
    library.unreadable.store(true, Ordering::SeqCst);
    // Four tracks stored without disc numbers: one disc, sides A and B.
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let deck = turntable(&repo);
    let check = check(&library, &repo);
    let pressed = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    assert_eq!(letters(&pressed), "AB");
    load_checked(&check, &deck, "a").await.unwrap();
    library.unreadable.store(false, Ordering::SeqCst);

    shelf.sync().await.unwrap();
    assert_eq!(
        repo.get("a").await.unwrap(),
        Some(lp("a", "Alpha")),
        "a refresh leaves the stored tracks"
    );
    tokio::time::sleep(Duration::from_mins(11)).await;
    let reads = library.reads();
    let on_the_platter = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    assert_eq!(
        library.reads(),
        reads,
        "the album on the platter is not read"
    );
    deck.eject().await.unwrap();
    let after_the_eject = sides_of(&shelf, &deck, &check, "a").await.unwrap();

    assert_eq!(
        on_the_platter, pressed,
        "letters, rings and track lists stay"
    );
    assert_eq!(
        side_summary(&after_the_eject),
        ["A", "B", "C", "D"].map(|label| (
            label.to_owned(),
            false,
            vec![format!("Track {}", "ABCD".find(label).unwrap() + 1)]
        ))
    );
}

#[tokio::test(start_paused = true)]
async fn an_album_a_refresh_removes_while_its_check_waits_is_not_added_back() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    *library.read_takes.lock().unwrap() = Duration::from_secs(1);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let check = check(&library, &repo);
    // The listener has removed it in the provider's app.
    let emptied = FakeLibrary::new(2);

    let ((), report) = tokio::join!(check.before_use("a"), async {
        tokio::time::sleep(Duration::from_millis(500)).await;
        sync_shelf(&emptied, repo.as_ref()).await.unwrap()
    });

    assert_eq!((report.removed, library.reads()), (1, 1));
    assert_eq!(repo.get("a").await.unwrap(), None);
    assert_eq!(repo.list().await.unwrap(), []);
}

#[tokio::test]
async fn an_album_that_is_not_on_the_platter_is_packed_from_the_shelf() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![
        on_discs(lp("a", "Alpha"), &[1, 2, 2, 2]),
        lp("b", "Bravo"),
    ])
    .await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let deck = turntable(&repo);
    let check = check(&library, &repo);

    let empty_platter = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    deck.load("b").await.unwrap();
    let another_record = sides_of(&shelf, &deck, &check, "a").await.unwrap();

    assert_eq!(letters(&empty_platter), "ABCD");
    assert_eq!(empty_platter, shelf.album_sides("a").await.unwrap());
    assert_eq!(another_record, empty_platter);
}

// ------------------------------------------------- the check at use

#[tokio::test(start_paused = true)]
async fn the_sleeve_and_then_the_record_make_one_read_and_hold_the_same_tracks() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    library.hide(3);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let deck = turntable(&repo);
    let check = check(&library, &repo);

    let sleeve = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    load_checked(&check, &deck, "a").await.unwrap();
    let record = sides_of(&shelf, &deck, &check, "a").await.unwrap();

    assert_eq!(library.reads(), 1);
    assert_eq!(record, sleeve);
    let titles: Vec<String> = side_summary(&sleeve)
        .into_iter()
        .flat_map(|(_, _, titles)| titles)
        .collect();
    assert_eq!(titles, ["Track 1", "Track 2", "Track 4"]);
}

#[tokio::test(start_paused = true)]
async fn the_sides_and_the_load_asked_together_share_one_read() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    library.hide(3);
    *library.read_takes.lock().unwrap() = Duration::from_secs(1);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let deck = turntable(&repo);
    let check = check(&library, &repo);

    let (sleeve, loaded) = tokio::join!(
        sides_of(&shelf, &deck, &check, "a"),
        load_checked(&check, &deck, "a"),
    );
    loaded.unwrap();
    let record = deck.pressed_sides("a").await.unwrap().unwrap();

    assert_eq!(library.reads(), 1);
    assert_eq!(sleeve.unwrap(), record);
}

#[tokio::test(start_paused = true)]
async fn the_album_on_the_platter_is_not_checked_and_keeps_its_sides_after_a_hide() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let (driver, deck) = turntable_and_driver(&repo);
    let check = check(&library, &repo);
    load_checked(&check, &deck, "a").await.unwrap();
    let pressed = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    let uris = pressed_uris(&driver).await;
    library.hide(3);
    shelf.sync().await.unwrap();
    tokio::time::sleep(Duration::from_mins(11)).await;

    let on_the_platter = sides_of(&shelf, &deck, &check, "a").await.unwrap();

    assert_eq!(library.reads(), 1, "only the check of the load");
    assert_eq!(on_the_platter, pressed);
    assert_eq!(pressed_uris(&driver).await, uris);

    // Back in its sleeve, the next use more than 10 minutes after the last
    // check presses the shorter list.
    deck.eject().await.unwrap();
    load_checked(&check, &deck, "a").await.unwrap();

    assert_eq!(library.reads(), 2);
    assert_eq!(
        pressed_uris(&driver).await,
        [1, 2, 4].map(|n| track(n, 10).uri)
    );
}

#[tokio::test]
async fn a_hidden_track_changes_where_the_sides_split() {
    let library = ScriptedLibrary::serving(vec![lp("a", "Alpha")]);
    library.hide(4);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let shelf = service(StubAuth::logged_in(), &library, &repo);
    let deck = turntable(&repo);
    let check = check(&library, &repo);
    let side = |label: &str, titles: &[&str]| {
        let titles = titles.iter().map(|t| (*t).to_owned()).collect();
        (label.to_owned(), false, titles)
    };
    // The whole album: two tracks to a side.
    let whole = shelf.album_sides("a").await.unwrap();
    assert_eq!(
        side_summary(&whole),
        [
            side("A", &["Track 1", "Track 2"]),
            side("B", &["Track 3", "Track 4"]),
        ]
    );

    let sleeve = sides_of(&shelf, &deck, &check, "a").await.unwrap();
    load_checked(&check, &deck, "a").await.unwrap();
    let record = deck.pressed_sides("a").await.unwrap().unwrap();

    // Track 2 has moved from side A to side B, and the hidden one is on none.
    assert_eq!(
        side_summary(&record),
        [side("A", &["Track 1"]), side("B", &["Track 2", "Track 3"])]
    );
    assert_eq!(sleeve, record);
}

// ------------------------------------------------------------- the wire

#[tokio::test]
async fn snapshots_serialize_to_the_tagged_shapes_the_ui_expects() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let ready_json = service(StubAuth::logged_in(), &library, &repo)
        .list()
        .await
        .unwrap();

    assert_eq!(
        serde_json::to_value(ShelfSnapshot::LoggedOut).unwrap(),
        json!({ "state": "logged_out" })
    );
    assert_eq!(
        serde_json::to_value(ready_json).unwrap(),
        json!({
            "state": "ready",
            "stale": true,
            "problem": null,
            "albums": [{
                "id": "a",
                "title": "Alpha",
                "artists": ["Artist"],
                "total_tracks": 4,
                "image_url": "https://i.scdn.co/image/a"
            }]
        })
    );

    library.failing_with(Some(PortErrorKind::QuotaExceeded { retry_after: None }));
    let failed = service(StubAuth::logged_in(), &library, &repo)
        .sync()
        .await
        .unwrap();
    assert_eq!(
        serde_json::to_value(failed).unwrap()["problem"],
        json!({
            "code": "QUOTA_EXCEEDED",
            "message": IpcError::from(&PortError::new(PortErrorKind::QuotaExceeded { retry_after: None }, "")).message,
            "retryable": false
        })
    );
}

/// Every key anywhere in a JSON value.
fn keys(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            for (key, inner) in map {
                out.push(key.clone());
                keys(inner, out);
            }
        }
        Value::Array(items) => items.iter().for_each(|item| keys(item, out)),
        _ => {}
    }
}

#[tokio::test]
async fn the_dtos_have_no_field_that_could_carry_a_secret_or_a_provider_uri() {
    let library = ScriptedLibrary::serving(vec![]);
    let repo = cached(vec![lp("a", "Alpha")]).await;
    let service = service(StubAuth::logged_in(), &library, &repo);
    let shelf = serde_json::to_value(service.list().await.unwrap()).unwrap();
    library.failing_with(Some(PortErrorKind::Network));
    let failed = serde_json::to_value(service.sync().await.unwrap()).unwrap();
    // The problem is a fixed sentence: the port's own text stays behind.
    assert!(!failed.to_string().contains("detail"), "{failed}");
    let sides = serde_json::to_value(service.album_sides("a").await.unwrap()).unwrap();

    let mut found = Vec::new();
    keys(&shelf, &mut found);
    keys(&failed, &mut found);
    keys(&sides, &mut found);
    found.sort();
    found.dedup();

    assert_eq!(
        found,
        [
            "album_id",
            "albums",
            "artists",
            "blank",
            "code",
            "disc",
            "duration_ms",
            "id",
            "image_url",
            "label",
            "message",
            "problem",
            "retryable",
            "sides",
            "stale",
            "state",
            "title",
            "total_tracks",
            "tracks",
        ]
    );
}
