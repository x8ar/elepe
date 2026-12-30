//! The check of an album against fakes, with paused time: no request leaves the
//! machine and nothing waits.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::{Album, Track};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{
    AlbumDetails, AlbumSummary, LibraryPort, Page, PortError, PortErrorKind, PortResult,
    SavedAlbum, ShelfRepo,
};
use elepe_core::testing::InMemoryShelf;
use tokio::time::{Instant, sleep};

use super::AlbumCheck;
use crate::runtime::RuntimeClock;

/// Longer than the time a check is good for.
const LATER: Duration = Duration::from_secs(10 * 60 + 1);

fn secs(seconds: u64) -> Duration {
    Duration::from_secs(seconds)
}

fn track(n: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: 600_000,
        disc_number: None,
    }
}

fn tracks(numbers: &[u32]) -> Vec<Track> {
    numbers.iter().map(|&n| track(n)).collect()
}

fn album(id: &str, numbers: &[u32]) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: format!("Record {id}"),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: tracks(numbers),
    }
}

/// What one track read does: how long it takes and how it ends.
enum Outcome {
    Tracks(Vec<Track>),
    Fails(PortErrorKind),
    Panics,
}

struct Answer {
    after: Duration,
    outcome: Outcome,
}

fn gives(numbers: &[u32]) -> Answer {
    gives_tracks(tracks(numbers))
}

fn gives_tracks(tracks: Vec<Track>) -> Answer {
    Answer {
        after: Duration::ZERO,
        outcome: Outcome::Tracks(tracks),
    }
}

fn fails(kind: PortErrorKind) -> Answer {
    Answer {
        after: Duration::ZERO,
        outcome: Outcome::Fails(kind),
    }
}

impl Answer {
    fn after(self, after: Duration) -> Self {
        Self { after, ..self }
    }
}

/// A provider that answers each read from a script.
struct Provider {
    script: Mutex<HashMap<String, VecDeque<Answer>>>,
    repo: Arc<InMemoryShelf>,
    reads: AtomicUsize,
    answered: AtomicUsize,
    /// The stored tracks of the album as each read found them.
    stored_at_read: Mutex<Vec<Vec<Track>>>,
}

impl Provider {
    fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }

    fn answered(&self) -> usize {
        self.answered.load(Ordering::SeqCst)
    }

    fn then(&self, album_id: &str, answer: Answer) {
        self.script
            .lock()
            .unwrap()
            .entry(album_id.into())
            .or_default()
            .push_back(answer);
    }
}

#[async_trait]
impl LibraryPort for Provider {
    async fn saved_albums(&self, _cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
        unreachable!("a check never lists the saved albums")
    }

    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        let stored = self.repo.get(album_id).await?.map(|a| a.tracks);
        self.stored_at_read
            .lock()
            .unwrap()
            .push(stored.unwrap_or_default());
        let answer = self
            .script
            .lock()
            .unwrap()
            .get_mut(album_id)
            .and_then(VecDeque::pop_front)
            .expect("a read the test did not script");
        sleep(answer.after).await;
        self.answered.fetch_add(1, Ordering::SeqCst);
        match answer.outcome {
            Outcome::Tracks(tracks) => Ok(tracks),
            Outcome::Fails(kind) => Err(PortError::new(kind, "detail")),
            Outcome::Panics => panic!("the read panics"),
        }
    }
}

/// A shelf whose track replacement can be slow or fail.
struct Disk {
    shelf: Arc<InMemoryShelf>,
    write_takes: Duration,
    write_fails: bool,
}

#[async_trait]
impl ShelfRepo for Disk {
    async fn list(&self) -> PortResult<Vec<AlbumSummary>> {
        self.shelf.list().await
    }

    async fn get(&self, album_id: &str) -> PortResult<Option<Album>> {
        self.shelf.get(album_id).await
    }

    async fn upsert(&self, albums: &[Album]) -> PortResult<()> {
        self.shelf.upsert(albums).await
    }

    async fn update_details(&self, albums: &[AlbumDetails]) -> PortResult<()> {
        self.shelf.update_details(albums).await
    }

    async fn replace_tracks(&self, album_id: &str, tracks: &[Track]) -> PortResult<bool> {
        sleep(self.write_takes).await;
        if self.write_fails {
            return Err(PortError::new(PortErrorKind::Storage, "detail"));
        }
        self.shelf.replace_tracks(album_id, tracks).await
    }

    async fn retain_only(&self, keep: &[String]) -> PortResult<()> {
        self.shelf.retain_only(keep).await
    }
}

struct Rig {
    check: Arc<AlbumCheck>,
    provider: Arc<Provider>,
    repo: Arc<InMemoryShelf>,
}

impl Rig {
    async fn stored(&self, album_id: &str) -> Vec<Track> {
        self.repo.get(album_id).await.unwrap().unwrap().tracks
    }

    async fn count(&self, album_id: &str) -> u32 {
        let listed = self.repo.list().await.unwrap();
        listed
            .iter()
            .find(|a| a.id == album_id)
            .unwrap()
            .total_tracks
    }

    /// Uses the album and returns how long that took.
    async fn used(&self, album_id: &str) -> Duration {
        let start = Instant::now();
        self.check.before_use(album_id).await;
        start.elapsed()
    }
}

/// `lp` with tracks 1 to 5 and `ep` with tracks 8 and 9, over a disk that
/// behaves as `disk` says.
async fn rig_on(write_takes: Duration, write_fails: bool) -> Rig {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[album("lp", &[1, 2, 3, 4, 5]), album("ep", &[8, 9])])
        .await
        .unwrap();
    let provider = Arc::new(Provider {
        script: Mutex::default(),
        repo: repo.clone(),
        reads: AtomicUsize::new(0),
        answered: AtomicUsize::new(0),
        stored_at_read: Mutex::default(),
    });
    let disk = Arc::new(Disk {
        shelf: repo.clone(),
        write_takes,
        write_fails,
    });
    let check = Arc::new(AlbumCheck::new(
        provider.clone(),
        disk,
        Arc::new(RuntimeClock::new()),
    ));
    Rig {
        check,
        provider,
        repo,
    }
}

async fn rig() -> Rig {
    rig_on(Duration::ZERO, false).await
}

/// The wait was `expected`, give or take the timer's resolution.
fn assert_waited(waited: Duration, expected: Duration) {
    assert!(
        waited >= expected && waited < expected + Duration::from_millis(10),
        "waited {waited:?}, expected {expected:?}"
    );
}

// --- one read for every use within 10 minutes ---

#[tokio::test(start_paused = true)]
async fn two_callers_at_the_same_moment_make_one_read() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2]).after(secs(1)));

    let (sleeve, record) = tokio::join!(rig.used("lp"), rig.used("lp"));

    assert_eq!(rig.provider.reads(), 1);
    assert_waited(sleeve, secs(1));
    assert_waited(record, secs(1));
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2]));
}

#[tokio::test(start_paused = true)]
async fn for_10_minutes_an_album_is_not_read_again_and_then_it_is() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2]));
    rig.provider.then("lp", gives(&[3]));
    rig.used("lp").await;

    sleep(secs(10 * 60 - 1)).await;
    rig.used("lp").await;
    assert_eq!(rig.provider.reads(), 1);

    sleep(secs(2)).await;
    rig.used("lp").await;

    assert_eq!(rig.provider.reads(), 2);
    assert_eq!(rig.stored("lp").await, tracks(&[3]));
}

#[tokio::test(start_paused = true)]
async fn a_failed_check_also_serves_for_10_minutes() {
    let rig = rig().await;
    rig.provider.then("lp", fails(PortErrorKind::Network));
    rig.provider.then("lp", gives(&[1]));
    rig.used("lp").await;

    sleep(secs(10 * 60 - 1)).await;
    rig.used("lp").await;
    assert_eq!(rig.provider.reads(), 1);

    sleep(secs(2)).await;
    rig.used("lp").await;

    assert_eq!(rig.provider.reads(), 2);
    assert_eq!(rig.stored("lp").await, tracks(&[1]));
}

#[tokio::test(start_paused = true)]
async fn an_unreachable_or_refused_read_leaves_the_tracks_without_waiting() {
    for kind in [
        PortErrorKind::Network,
        PortErrorKind::QuotaExceeded { retry_after: None },
    ] {
        let rig = rig().await;
        rig.provider.then("lp", fails(kind.clone()));

        let waited = rig.used("lp").await;

        assert_eq!(waited, Duration::ZERO, "{kind:?}");
        assert_eq!(rig.provider.reads(), 1, "{kind:?}");
        assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]), "{kind:?}");
        assert_eq!(rig.count("lp").await, 5, "{kind:?}");
    }
}

// --- the 2 seconds ---

#[tokio::test(start_paused = true)]
async fn callers_give_up_2_seconds_after_the_start_of_the_check() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1]).after(secs(30)));
    let later = async {
        sleep(Duration::from_millis(1_500)).await;
        rig.used("lp").await
    };

    let (first, second) = tokio::join!(rig.used("lp"), later);

    assert_waited(first, secs(2));
    assert_waited(second, Duration::from_millis(500));
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
    // A use after the deadline does not wait at all.
    assert_eq!(rig.used("lp").await, Duration::ZERO);
}

#[tokio::test(start_paused = true)]
async fn a_late_read_completes_and_changes_nothing_within_the_10_minutes() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1]).after(secs(5)));
    rig.used("lp").await;
    assert_eq!(rig.provider.answered(), 0);

    sleep(secs(4)).await;

    assert_eq!(rig.provider.answered(), 1, "the read was not cancelled");
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
    sleep(secs(10 * 60 - 10)).await;
    rig.used("lp").await;
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
    assert_eq!(rig.provider.reads(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_late_answer_is_not_stored_when_every_caller_has_gone() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1]).after(secs(5)));
    let check = rig.check.clone();
    let caller = tokio::spawn(async move { check.before_use("lp").await });
    sleep(secs(1)).await;
    caller.abort();

    sleep(secs(10)).await;

    assert_eq!(rig.provider.answered(), 1);
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
}

#[tokio::test(start_paused = true)]
async fn a_caller_whose_time_is_up_while_the_answer_is_stored_reads_the_new_tracks() {
    let rig = rig_on(secs(1), false).await;
    rig.provider
        .then("lp", gives(&[1]).after(Duration::from_millis(1_500)));

    let waited = rig.used("lp").await;

    assert_waited(waited, Duration::from_millis(2_500));
    assert_eq!(rig.stored("lp").await, tracks(&[1]));
}

#[tokio::test(start_paused = true)]
async fn a_late_answer_is_stored_at_the_first_use_after_10_minutes_before_the_new_check() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2]).after(secs(5)));
    rig.provider.then("lp", gives(&[3]).after(secs(30)));
    rig.used("lp").await;
    sleep(LATER).await;
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));

    let (sleeve, record) = tokio::join!(rig.used("lp"), rig.used("lp"));

    assert_waited(sleeve, secs(2));
    assert_waited(record, secs(2));
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2]));
    assert_eq!(rig.count("lp").await, 2);
    assert_eq!(rig.provider.reads(), 2);
    assert_eq!(
        rig.provider.stored_at_read.lock().unwrap()[1],
        tracks(&[1, 2]),
        "the late answer was stored before the new read"
    );
}

#[tokio::test(start_paused = true)]
async fn a_late_answer_is_not_stored_after_everything_was_deleted() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2]).after(secs(5)));
    rig.provider.then("lp", fails(PortErrorKind::Network));
    rig.used("lp").await;
    sleep(secs(10)).await;

    rig.check.forget();
    sleep(LATER).await;
    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
}

#[tokio::test(start_paused = true)]
async fn an_entry_holding_a_late_answer_is_kept_until_its_use_and_old_ones_are_not() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1]).after(secs(5)));
    rig.provider.then("lp", fails(PortErrorKind::Network));
    rig.provider.then("ep", gives(&[8]));
    rig.provider.then("ep", gives(&[9]));
    rig.used("lp").await;
    rig.used("ep").await;
    sleep(LATER).await;

    // A new entry for `ep` sweeps the map.
    rig.used("ep").await;
    assert!(rig.check.entries.lock().unwrap().contains_key("lp"));

    rig.used("lp").await;
    assert_eq!(rig.stored("lp").await, tracks(&[1]));
    sleep(LATER).await;
    rig.provider.then("ep", gives(&[9]));
    rig.used("ep").await;

    assert!(!rig.check.entries.lock().unwrap().contains_key("lp"));
}

#[tokio::test(start_paused = true)]
async fn a_read_that_panics_keeps_no_caller_waiting_and_the_service_still_works() {
    let rig = rig().await;
    rig.provider.then(
        "lp",
        Answer {
            after: secs(1),
            outcome: Outcome::Panics,
        },
    );
    rig.provider.then("lp", gives(&[1]));

    assert_waited(rig.used("lp").await, secs(1));
    assert_eq!(rig.used("lp").await, Duration::ZERO);
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
    sleep(LATER).await;
    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, tracks(&[1]));
}

#[tokio::test(start_paused = true)]
async fn a_store_that_fails_leaves_the_tracks_and_reports_nothing() {
    let rig = rig_on(Duration::ZERO, true).await;
    rig.provider.then("lp", gives(&[1]));

    let waited = rig.used("lp").await;

    assert_eq!(waited, Duration::ZERO);
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
}

// --- what a successful check stores ---

/// The URIs that the sides of the stored album hold.
async fn pressed_uris(rig: &Rig, album_id: &str) -> Vec<String> {
    let stored = rig.stored(album_id).await;
    pack(&stored, PackingPolicy::default())
        .sides
        .iter()
        .flat_map(|side| side.tracks.clone())
        .map(|i| stored[i].uri.clone())
        .collect()
}

#[tokio::test(start_paused = true)]
async fn a_hidden_track_leaves_the_album() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2, 4, 5]));

    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 4, 5]));
    assert_eq!(rig.count("lp").await, 4);
    assert!(
        !pressed_uris(&rig, "lp")
            .await
            .contains(&"spotify:track:3".to_owned())
    );
}

#[tokio::test(start_paused = true)]
async fn an_unhidden_track_comes_back_in_its_place() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2, 4, 5]));
    rig.provider.then("lp", gives(&[1, 2, 3, 4, 5]));
    rig.used("lp").await;
    assert_eq!(rig.count("lp").await, 4);
    sleep(LATER).await;

    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));
    assert_eq!(rig.count("lp").await, 5);
}

#[tokio::test(start_paused = true)]
async fn the_order_and_the_uris_are_the_providers_and_the_discs_are_filled() {
    let rig = rig().await;
    // Another market's URIs, a different order and a disc on every track.
    let answer: Vec<Track> = [(5, 1), (1, 1), (4, 2)]
        .into_iter()
        .map(|(n, disc)| Track {
            uri: format!("spotify:track:market{n}"),
            disc_number: Some(disc),
            ..track(n)
        })
        .collect();
    rig.provider.then("lp", gives_tracks(answer.clone()));

    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, answer);
}

#[tokio::test(start_paused = true)]
async fn an_album_with_nothing_hidden_is_unchanged() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2, 3, 4, 5]));
    let before = rig.repo.get("lp").await.unwrap();

    rig.used("lp").await;

    assert_eq!(rig.provider.reads(), 1);
    assert_eq!(rig.repo.get("lp").await.unwrap(), before);
}

#[tokio::test(start_paused = true)]
async fn an_album_with_every_track_hidden_keeps_its_place_with_no_tracks() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[]));

    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, []);
    assert_eq!(rig.count("lp").await, 0);
}

#[tokio::test(start_paused = true)]
async fn a_hide_made_after_a_check_is_kept_out_at_the_first_use_after_10_minutes() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1, 2, 3, 4, 5]));
    rig.provider.then("lp", gives(&[1, 2, 4, 5]));
    rig.used("lp").await;

    // Hidden now: within the 10 minutes it is still on the album.
    sleep(secs(5 * 60)).await;
    rig.used("lp").await;
    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 3, 4, 5]));

    sleep(secs(5 * 60 + 1)).await;
    rig.used("lp").await;

    assert_eq!(rig.stored("lp").await, tracks(&[1, 2, 4, 5]));
}

#[tokio::test(start_paused = true)]
async fn an_album_removed_while_the_read_waits_is_not_added_back() {
    let rig = rig().await;
    rig.provider.then("lp", gives(&[1]).after(secs(1)));
    let removal = async {
        sleep(Duration::from_millis(500)).await;
        rig.repo.retain_only(&["ep".to_owned()]).await.unwrap();
    };

    tokio::join!(rig.used("lp"), removal);

    assert_eq!(rig.provider.answered(), 1);
    assert_eq!(rig.repo.get("lp").await.unwrap(), None);
    assert_eq!(rig.repo.list().await.unwrap().len(), 1);
}
