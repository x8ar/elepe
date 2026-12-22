//! The history use cases against in-memory ports: no database, network or
//! Tauri runtime.

use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::{
    AlbumDetails, AlbumListenStatus, HeardAlbum, ListenId, ListenLog, PlayLog, PlayRecord,
    PlaySource, PortError, PortErrorKind, PortResult, ShelfRepo, SideListen,
};
use elepe_core::testing::{InMemoryListenLog, InMemoryPlayLog, InMemoryShelf};
use serde_json::{Value, json};

use super::{HeardAlbumView, HistoryService, MAX_ALBUMS, MAX_RECENT, PlayedTrack};
use crate::commands::error::ErrorCode;

/// 2023-11-14T22:13:20Z, a round instant to read in the answers.
const T0: i64 = 1_700_000_000_000;

fn play(n: i64, title: &str) -> PlayRecord {
    PlayRecord {
        track_uri: format!("spotify:track:{n}"),
        title: title.into(),
        artists: vec!["Artist".into(), "Guest".into()],
        played_at: UtcMillis(T0 + n * 1_000),
        context_uri: Some("spotify:album:private".into()),
        source: PlaySource::RecentlyPlayed,
    }
}

fn album(id: &str, title: &str) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: title.into(),
        artists: vec!["Band".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "One".into(),
            duration_ms: 60_000,
            disc_number: None,
        }],
    }
}

/// Logs a listen of `album_id` that ran out at `T0 + seconds`.
async fn heard(listens: &InMemoryListenLog, album_id: &str, seconds: i64) {
    let start = UtcMillis(T0 + seconds * 1_000 - 1_000);
    let listen = listens.start_album(album_id, start).await.unwrap();
    listens
        .finish_album(
            listen,
            AlbumListenStatus::Complete,
            UtcMillis(T0 + seconds * 1_000),
        )
        .await
        .unwrap();
}

struct Ports {
    plays: Arc<InMemoryPlayLog>,
    listens: Arc<InMemoryListenLog>,
    shelf: Arc<InMemoryShelf>,
}

impl Ports {
    fn new() -> Self {
        Self {
            plays: Arc::default(),
            listens: Arc::default(),
            shelf: Arc::default(),
        }
    }

    fn service(&self) -> HistoryService {
        HistoryService::new(self.plays.clone(), self.listens.clone(), self.shelf.clone())
    }
}

fn titles(plays: &[PlayedTrack]) -> Vec<&str> {
    plays.iter().map(|p| p.title.as_str()).collect()
}

fn named(albums: &[HeardAlbumView]) -> Vec<(&str, Option<&str>)> {
    albums
        .iter()
        .map(|a| (a.album_id.as_str(), a.title.as_deref()))
        .collect()
}

// --------------------------------------------------------------- recent

#[tokio::test]
async fn recent_lists_the_plays_newest_first_with_the_time_as_text() {
    let ports = Ports::new();
    ports
        .plays
        .insert(&[play(1, "First"), play(3, "Third"), play(2, "Second")])
        .await
        .unwrap();

    let recent = ports.service().recent(10).await.unwrap();

    assert_eq!(titles(&recent), ["Third", "Second", "First"]);
    assert_eq!(
        recent[0],
        PlayedTrack {
            title: "Third".into(),
            artists: vec!["Artist".into(), "Guest".into()],
            played_at: "2023-11-14T22:13:23.000Z".into(),
        }
    );
}

#[tokio::test]
async fn recent_stops_at_the_limit_and_keeps_the_newest() {
    let ports = Ports::new();
    ports
        .plays
        .insert(&[play(1, "First"), play(2, "Second"), play(3, "Third")])
        .await
        .unwrap();

    let two = ports.service().recent(2).await.unwrap();
    let none = ports.service().recent(0).await.unwrap();

    assert_eq!(titles(&two), ["Third", "Second"]);
    assert_eq!(none, []);
}

#[tokio::test]
async fn recent_never_returns_more_than_the_cap() {
    let ports = Ports::new();
    let plays: Vec<_> = (0..=i64::try_from(MAX_RECENT).unwrap())
        .map(|n| play(n, "Song"))
        .collect();
    ports.plays.insert(&plays).await.unwrap();

    let recent = ports.service().recent(u32::MAX).await.unwrap();

    assert_eq!(recent.len(), MAX_RECENT);
    // The oldest play is the one that falls off.
    assert_eq!(recent[0].played_at, "2023-11-14T22:16:40.000Z");
}

#[tokio::test]
async fn recent_of_an_empty_history_is_empty() {
    let recent = Ports::new().service().recent(10).await.unwrap();

    assert_eq!(recent, []);
}

// --------------------------------------------------------------- albums

#[tokio::test]
async fn albums_use_the_shelf_title_and_artists_newest_first() {
    let ports = Ports::new();
    ports
        .shelf
        .upsert(&[album("a", "Alpha"), album("b", "Bravo")])
        .await
        .unwrap();
    heard(&ports.listens, "a", 10).await;
    heard(&ports.listens, "b", 20).await;

    let albums = ports.service().albums().await.unwrap();

    assert_eq!(named(&albums), [("b", Some("Bravo")), ("a", Some("Alpha"))]);
    assert_eq!(
        albums[0],
        HeardAlbumView {
            album_id: "b".into(),
            title: Some("Bravo".into()),
            artists: vec!["Band".into()],
            completed_at: "2023-11-14T22:13:40.000Z".into(),
        }
    );
}

#[tokio::test]
async fn an_album_that_left_the_shelf_is_still_listed_without_a_name() {
    let ports = Ports::new();
    ports.shelf.upsert(&[album("a", "Alpha")]).await.unwrap();
    heard(&ports.listens, "a", 10).await;
    heard(&ports.listens, "gone", 20).await;

    let albums = ports.service().albums().await.unwrap();

    assert_eq!(named(&albums), [("gone", None), ("a", Some("Alpha"))]);
    assert_eq!(albums[0].artists, Vec::<String>::new());
    assert_eq!(albums[0].completed_at, "2023-11-14T22:13:40.000Z");
}

#[tokio::test]
async fn an_album_heard_twice_appears_twice() {
    let ports = Ports::new();
    ports.shelf.upsert(&[album("a", "Alpha")]).await.unwrap();
    heard(&ports.listens, "a", 10).await;
    heard(&ports.listens, "a", 30).await;

    let albums = ports.service().albums().await.unwrap();

    let when: Vec<_> = albums.iter().map(|a| a.completed_at.as_str()).collect();
    assert_eq!(
        when,
        ["2023-11-14T22:13:50.000Z", "2023-11-14T22:13:30.000Z"]
    );
}

#[tokio::test]
async fn an_album_that_was_not_heard_in_full_is_not_listed() {
    let ports = Ports::new();
    ports.shelf.upsert(&[album("a", "Alpha")]).await.unwrap();
    let listen = ports.listens.start_album("a", UtcMillis(T0)).await.unwrap();
    ports
        .listens
        .finish_album(listen, AlbumListenStatus::Abandoned, UtcMillis(T0 + 5))
        .await
        .unwrap();

    let albums = ports.service().albums().await.unwrap();

    assert_eq!(albums, []);
}

#[tokio::test]
async fn albums_never_returns_more_than_the_cap() {
    let ports = Ports::new();
    for n in 0..=i64::try_from(MAX_ALBUMS).unwrap() {
        heard(&ports.listens, "a", n).await;
    }

    let albums = ports.service().albums().await.unwrap();

    assert_eq!(albums.len(), MAX_ALBUMS);
}

// ------------------------------------------------------------- failures

/// A store whose every call fails the same way.
struct Broken(PortErrorKind);

impl Broken {
    fn error(&self) -> PortError {
        PortError::new(self.0.clone(), "detail that must not cross IPC")
    }
}

#[async_trait]
impl PlayLog for Broken {
    async fn insert(&self, _plays: &[PlayRecord]) -> PortResult<usize> {
        Err(self.error())
    }

    async fn recent(&self, _limit: usize) -> PortResult<Vec<PlayRecord>> {
        Err(self.error())
    }

    async fn cursor(&self) -> PortResult<Option<UtcMillis>> {
        Err(self.error())
    }

    async fn set_cursor(&self, _cursor: UtcMillis) -> PortResult<()> {
        Err(self.error())
    }
}

#[async_trait]
impl ListenLog for Broken {
    async fn start_album(&self, _album_id: &str, _at: UtcMillis) -> PortResult<ListenId> {
        Err(self.error())
    }

    async fn record_side(&self, _listen: ListenId, _side: SideListen) -> PortResult<()> {
        Err(self.error())
    }

    async fn finish_album(
        &self,
        _listen: ListenId,
        _status: AlbumListenStatus,
        _at: UtcMillis,
    ) -> PortResult<()> {
        Err(self.error())
    }

    async fn heard_in_full(&self, _limit: usize) -> PortResult<Vec<HeardAlbum>> {
        Err(self.error())
    }
}

#[async_trait]
impl ShelfRepo for Broken {
    async fn list(&self) -> PortResult<Vec<elepe_core::ports::AlbumSummary>> {
        Err(self.error())
    }

    async fn get(&self, _album_id: &str) -> PortResult<Option<Album>> {
        Err(self.error())
    }

    async fn upsert(&self, _albums: &[Album]) -> PortResult<()> {
        Err(self.error())
    }

    async fn update_details(&self, _albums: &[AlbumDetails]) -> PortResult<()> {
        Err(self.error())
    }

    async fn replace_tracks(&self, _album_id: &str, _tracks: &[Track]) -> PortResult<bool> {
        Err(self.error())
    }

    async fn retain_only(&self, _keep: &[String]) -> PortResult<()> {
        Err(self.error())
    }
}

#[tokio::test]
async fn a_broken_store_is_reported_as_the_typed_storage_error() {
    let ports = Ports::new();
    let broken = Arc::new(Broken(PortErrorKind::Storage));
    let plays = HistoryService::new(broken.clone(), ports.listens.clone(), ports.shelf.clone());
    let listens = HistoryService::new(ports.plays.clone(), broken.clone(), ports.shelf.clone());
    let shelf = HistoryService::new(ports.plays.clone(), ports.listens.clone(), broken);

    let errors = [
        plays.recent(10).await.unwrap_err(),
        listens.albums().await.unwrap_err(),
        shelf.albums().await.unwrap_err(),
    ];

    for error in errors {
        assert_eq!((error.code, error.retryable), (ErrorCode::Storage, false));
        assert!(
            !error.message.contains("detail"),
            "port text crossed IPC: {error:?}"
        );
    }
}

// ----------------------------------------------------------------- DTOs

#[tokio::test]
async fn the_dtos_serialize_to_the_shapes_the_ui_expects() {
    let ports = Ports::new();
    ports.plays.insert(&[play(1, "First")]).await.unwrap();
    heard(&ports.listens, "gone", 10).await;

    let service = ports.service();
    let recent = serde_json::to_value(service.recent(10).await.unwrap()).unwrap();
    let albums = serde_json::to_value(service.albums().await.unwrap()).unwrap();

    assert_eq!(
        recent,
        json!([{
            "title": "First",
            "artists": ["Artist", "Guest"],
            "played_at": "2023-11-14T22:13:21.000Z"
        }])
    );
    assert_eq!(
        albums,
        json!([{
            "album_id": "gone",
            "title": null,
            "artists": [],
            "completed_at": "2023-11-14T22:13:30.000Z"
        }])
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
    let ports = Ports::new();
    ports.plays.insert(&[play(1, "First")]).await.unwrap();
    ports.shelf.upsert(&[album("a", "Alpha")]).await.unwrap();
    heard(&ports.listens, "a", 10).await;
    let service = ports.service();
    let recent = serde_json::to_value(service.recent(10).await.unwrap()).unwrap();
    let albums = serde_json::to_value(service.albums().await.unwrap()).unwrap();

    let mut found = Vec::new();
    keys(&recent, &mut found);
    keys(&albums, &mut found);
    found.sort();
    found.dedup();

    assert_eq!(
        found,
        ["album_id", "artists", "completed_at", "played_at", "title"]
    );
    let text = format!("{recent}{albums}");
    assert!(!text.contains("spotify:"), "a provider URI leaked: {text}");
}
