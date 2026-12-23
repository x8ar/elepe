//! Contract tests for the saved-albums adapter, against a `wiremock` server
//! that serves recorded-shape JSON fixtures.

mod common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{FakeTokens, TestResult, client_for, quota_refusal, request_count};
use elepe_core::model::{Album, Track};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{
    LibraryPort, PortError, PortErrorKind, RequestKind, SavedAlbum, ShelfRepo,
};
use elepe_core::shelf::sync_shelf;
use elepe_core::testing::InMemoryShelf;
use elepe_spotify::http::{ApiRequest, HttpError, SpotifyHttp};
use elepe_spotify::library::SpotifyLibrary;
use serde_json::json;
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

const PAGE_1: &str = include_str!("fixtures/saved_albums_page_1.json");
const PAGE_2: &str = include_str!("fixtures/saved_albums_page_2.json");
const SPARSE: &str = include_str!("fixtures/saved_albums_sparse.json");
const TRACKS_1: &str = include_str!("fixtures/album_tracks_page_1.json");
const TRACKS_2: &str = include_str!("fixtures/album_tracks_page_2.json");
const TRACKS_HIDDEN: &str = include_str!("fixtures/album_tracks_hidden.json");

fn json_body(raw: &str) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_raw(raw, "application/json")
}

fn library(server: &MockServer) -> Result<SpotifyLibrary, Box<dyn std::error::Error>> {
    Ok(SpotifyLibrary::new(Arc::new(client_for(
        server,
        FakeTokens::rotating(),
    )?)))
}

/// Mounts one `me/albums` page. No track answer goes with it, so a track
/// request a test did not serve is a 404.
async fn serve_albums(server: &MockServer, offset: &str, raw: &str) {
    Mock::given(method("GET"))
        .and(path("/v1/me/albums"))
        .and(query_param("limit", "50"))
        .and(query_param("offset", offset))
        .respond_with(json_body(raw))
        .mount(server)
        .await;
}

/// Mounts one `albums/{id}/tracks` page for the listener's market. Every
/// helper matches `market=from_token`, so a track request without it is a 404
/// and fails the test.
async fn serve_tracks(server: &MockServer, album_id: &str, offset: &str, raw: &str) {
    Mock::given(method("GET"))
        .and(path(format!("/v1/albums/{album_id}/tracks")))
        .and(query_param("market", "from_token"))
        .and(query_param("limit", "50"))
        .and(query_param("offset", offset))
        .respond_with(json_body(raw))
        .mount(server)
        .await;
}

/// The tracks that came with the list; none when it did not give a whole one.
fn inline(album: &SavedAlbum) -> &[Track] {
    album.tracks.as_deref().unwrap_or_default()
}

fn titles(tracks: &[Track]) -> Vec<&str> {
    tracks.iter().map(|t| t.title.as_str()).collect()
}

#[tokio::test]
async fn pages_through_the_whole_library_with_an_offset_cursor() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;
    serve_albums(&server, "2", PAGE_2).await;
    serve_tracks(&server, "alb3", "0", TRACKS_1).await;
    serve_tracks(&server, "alb3", "2", TRACKS_2).await;
    let library = library(&server)?;

    let first = library.saved_albums(None).await?;
    let second = library.saved_albums(first.next_cursor.clone()).await?;

    assert_eq!(first.next_cursor.as_deref(), Some("2"));
    assert_eq!(second.next_cursor, None);
    let ids: Vec<&str> = first
        .items
        .iter()
        .chain(&second.items)
        .map(|a| a.details.id.as_str())
        .collect();
    assert_eq!(ids, ["alb1", "alb2", "alb3"]);
    // The long album's inline list is partial, so it carries no tracks.
    assert_eq!(second.items[0].tracks, None);
    assert_eq!(
        titles(&library.album_tracks("alb3").await?),
        ["Long One", "Long Two", "Long Three", "Long Four"]
    );
    Ok(())
}

#[tokio::test]
async fn maps_an_album_with_durations_and_play_order() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;
    let library = library(&server)?;

    let page = library.saved_albums(None).await?;

    let single = &page.items[0];
    assert_eq!(single.details.uri, "spotify:album:alb1");
    assert_eq!(single.details.title, "Fixture Album One");
    assert_eq!(single.details.artists, ["Fixture Artist"]);
    assert_eq!(inline(single)[0].uri, "spotify:track:alb1t1d1");
    assert_eq!(
        inline(single)
            .iter()
            .map(|t| t.duration_ms)
            .collect::<Vec<_>>(),
        [200_000, 245_000, 180_500]
    );
    let double = &page.items[1];
    assert_eq!(double.details.artists, ["First Artist", "Second Artist"]);
    assert_eq!(
        titles(inline(double)),
        ["Disc One A", "Disc One B", "Disc Two A"]
    );
    Ok(())
}

#[tokio::test]
async fn prefers_the_cover_closest_to_300_pixels() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;
    let library = library(&server)?;

    let page = library.saved_albums(None).await?;

    assert_eq!(
        page.items[0].details.image_url.as_deref(),
        Some("https://i.scdn.co/image/alb1-300")
    );
    Ok(())
}

#[tokio::test]
async fn orders_tracks_by_disc_then_number_whatever_the_api_order() -> TestResult {
    let server = MockServer::start().await;
    let shuffled = json!({
        "items": [{ "album": {
            "id": "mix", "uri": "spotify:album:mix", "name": "Mixed", "artists": [{ "name": "A" }],
            "tracks": { "total": 4, "next": null, "items": [
                { "uri": "u:d2t1", "name": "d2t1", "disc_number": 2, "track_number": 1, "duration_ms": 1 },
                { "uri": "u:d1t2", "name": "d1t2", "disc_number": 1, "track_number": 2, "duration_ms": 1 },
                { "uri": "u:d2t2", "name": "d2t2", "disc_number": 2, "track_number": 2, "duration_ms": 1 },
                { "uri": "u:d1t1", "name": "d1t1", "disc_number": 1, "track_number": 1, "duration_ms": 1 }
            ] }
        } }],
        "next": null
    });
    serve_albums(&server, "0", &shuffled.to_string()).await;

    let page = library(&server)?.saved_albums(None).await?;

    assert_eq!(
        titles(inline(&page.items[0])),
        ["d1t1", "d1t2", "d2t1", "d2t2"]
    );
    Ok(())
}

#[tokio::test]
async fn tracks_keep_their_disc_number() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;

    let page = library(&server)?.saved_albums(None).await?;

    let discs = |album: usize| -> Vec<Option<u32>> {
        inline(&page.items[album])
            .iter()
            .map(|t| t.disc_number)
            .collect()
    };
    assert_eq!(discs(0), [Some(1), Some(1), Some(1)]);
    assert_eq!(discs(1), [Some(1), Some(1), Some(2)]);
    Ok(())
}

#[tokio::test]
async fn a_missing_number_is_unknown() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", SPARSE).await;

    let page = library(&server)?.saved_albums(None).await?;

    let tracks = inline(&page.items[0]);
    assert_eq!(titles(tracks), ["Has no numbers", "No duration"]);
    assert_eq!(tracks[0].disc_number, None);
    assert_eq!(tracks[1].disc_number, Some(1));
    Ok(())
}

#[tokio::test]
async fn the_page_alone_gives_the_tracks_and_their_discs() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;

    let page = library(&server)?.saved_albums(None).await?;

    assert_eq!(page.items.len(), 2);
    assert!(page.items.iter().all(|a| a.tracks.is_some()));
    let requests = server.received_requests().await.unwrap_or_default();
    let paths: Vec<&str> = requests.iter().map(|r| r.url.path()).collect();
    assert_eq!(paths, ["/v1/me/albums"]);
    // No market on the list: it could hide a saved album from the shelf.
    let page_request = &requests[0];
    assert!(
        page_request
            .url
            .query_pairs()
            .all(|(name, _)| name != "market")
    );
    assert_eq!(page_request.url.query_pairs().count(), 2);
    Ok(())
}

/// An entry of the saved albums with `total` tracks, of which the first 50 at
/// most come inline, as Spotify sends it.
fn saved_entry(id: &str, total: u32) -> serde_json::Value {
    let items: Vec<_> = (1..=total.min(50))
        .map(|n| {
            json!({
                "uri": format!("u:{id}:{n}"), "name": format!("t{n}"),
                "disc_number": 1, "track_number": n, "duration_ms": 1
            })
        })
        .collect();
    let next = (total > 50).then_some("more");
    json!({ "album": {
        "id": id, "uri": format!("spotify:album:{id}"), "name": id, "artists": [],
        "tracks": { "total": total, "next": next, "items": items }
    } })
}

/// Serves `count` saved albums in pages of 50. Every 13th has 60 tracks, more
/// than come inline.
async fn serve_library(server: &MockServer, count: u32) {
    for offset in (0..count).step_by(50) {
        let end = count.min(offset + 50);
        let items: Vec<_> = (offset..end)
            .map(|n| saved_entry(&format!("a{n}"), if n % 13 == 0 { 60 } else { 2 }))
            .collect();
        let next = (end < count).then_some("more");
        let page = json!({ "items": items, "next": next });
        serve_albums(server, &offset.to_string(), &page.to_string()).await;
    }
}

/// A shelf that already holds the `count` albums of `serve_library`.
async fn shelf_of(count: u32) -> Result<InMemoryShelf, PortError> {
    let albums: Vec<Album> = (0..count)
        .map(|n| Album {
            id: format!("a{n}"),
            uri: format!("spotify:album:a{n}"),
            title: format!("a{n}"),
            artists: Vec::new(),
            image_url: None,
            tracks: Vec::new(),
        })
        .collect();
    let shelf = InMemoryShelf::default();
    shelf.upsert(&albums).await?;
    Ok(shelf)
}

/// The paths asked of the server.
async fn paths(server: &MockServer) -> Vec<String> {
    let requests = server.received_requests().await.unwrap_or_default();
    requests.iter().map(|r| r.url.path().to_owned()).collect()
}

#[tokio::test]
async fn refreshing_39_stored_albums_makes_one_request() -> TestResult {
    let server = MockServer::start().await;
    serve_library(&server, 39).await;
    let shelf = shelf_of(39).await?;

    let report = sync_shelf(&library(&server)?, &shelf).await?;

    assert_eq!((report.total, report.added, report.waiting), (39, 0, 0));
    assert_eq!(paths(&server).await, ["/v1/me/albums"]);
    Ok(())
}

#[tokio::test]
async fn refreshing_300_stored_albums_makes_six_requests() -> TestResult {
    let server = MockServer::start().await;
    serve_library(&server, 300).await;
    let shelf = shelf_of(300).await?;

    let report = sync_shelf(&library(&server)?, &shelf).await?;

    assert_eq!((report.total, report.added, report.waiting), (300, 0, 0));
    assert_eq!(paths(&server).await, ["/v1/me/albums"; 6]);
    Ok(())
}

#[tokio::test]
async fn a_first_shelf_of_300_albums_takes_six_requests() -> TestResult {
    let server = MockServer::start().await;
    // None is longer than the inline list.
    for offset in (0..300).step_by(50) {
        let items: Vec<_> = (offset..offset + 50)
            .map(|n| saved_entry(&format!("a{n}"), 2))
            .collect();
        let next = (offset < 250).then_some("more");
        let page = json!({ "items": items, "next": next });
        serve_albums(&server, &offset.to_string(), &page.to_string()).await;
    }
    let shelf = InMemoryShelf::default();

    let report = sync_shelf(&library(&server)?, &shelf).await?;

    assert_eq!((report.total, report.added, report.waiting), (300, 300, 0));
    assert_eq!(paths(&server).await, ["/v1/me/albums"; 6]);
    let last = shelf.get("a299").await?.map(|a| a.tracks.len());
    assert_eq!(last, Some(2));
    Ok(())
}

#[tokio::test]
async fn only_a_whole_inline_list_is_given() -> TestResult {
    let track = |n: u32| json!({ "uri": format!("u:{n}"), "name": format!("t{n}") });
    let hidden = json!({ "uri": "u:h", "name": "h", "is_playable": false });
    // The inline `tracks` of an entry, and the titles it gives.
    let cases = [
        (None, None),
        (Some(serde_json::Value::Null), None),
        (Some(json!({ "total": 0, "next": null })), None),
        (
            Some(json!({ "total": 3, "next": "more", "items": [track(1)] })),
            None,
        ),
        // Shorter than it says, with no page to follow: not to be trusted.
        (
            Some(json!({ "total": 3, "next": null, "items": [track(1), track(2)] })),
            None,
        ),
        (
            Some(json!({ "next": null, "items": [track(1)] })),
            Some(vec!["t1"]),
        ),
        // The length is that of the list as sent, before anything is left out.
        (
            Some(json!({ "total": 3, "next": null, "items": [track(1), null, hidden] })),
            Some(vec!["t1"]),
        ),
    ];
    for (tracks, expected) in cases {
        let mut album = json!({ "id": "a", "uri": "spotify:album:a", "name": "A" });
        if let Some(tracks) = &tracks {
            album["tracks"] = tracks.clone();
        }
        let server = MockServer::start().await;
        let page = json!({ "items": [{ "album": album }], "next": null });
        serve_albums(&server, "0", &page.to_string()).await;

        let page = library(&server)?.saved_albums(None).await?;

        let given = page.items[0].tracks.as_deref().map(titles);
        assert_eq!(given, expected, "{tracks:?}");
        assert_eq!(request_count(&server).await, 1, "{tracks:?}");
    }
    Ok(())
}

#[tokio::test]
async fn inline_tracks_follow_the_drop_rule() -> TestResult {
    let server = MockServer::start().await;
    let page = json!({
        "items": [{ "album": {
            "id": "a", "uri": "spotify:album:a", "name": "A",
            "tracks": { "total": 3, "next": null, "items": [
                { "uri": "u:1", "name": "1", "disc_number": 1, "track_number": 1 },
                { "uri": "u:2", "name": "2", "disc_number": 1, "track_number": 2,
                  "restrictions": { "reason": "market" } },
                { "uri": "u:3", "name": "3", "disc_number": 1, "track_number": 3,
                  "is_playable": false }
            ] }
        } }],
        "next": null
    });
    serve_albums(&server, "0", &page.to_string()).await;

    let page = library(&server)?.saved_albums(None).await?;

    assert_eq!(titles(inline(&page.items[0])), ["1"]);
    Ok(())
}

#[tokio::test]
async fn the_albums_own_read_decides_what_is_on_it() -> TestResult {
    let server = MockServer::start().await;
    let own = json!({
        "items": [
            { "uri": "u:a", "name": "a", "disc_number": 1, "track_number": 1, "duration_ms": 1 },
            { "uri": "u:c", "name": "c", "disc_number": 1, "track_number": 3, "duration_ms": 1 }
        ],
        "next": null
    });
    serve_tracks(&server, "own", "0", &own.to_string()).await;

    let tracks = library(&server)?.album_tracks("own").await?;

    assert_eq!(titles(&tracks), ["a", "c"]);
    Ok(())
}

#[tokio::test]
async fn a_throttled_track_read_is_reported_with_its_wait() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/albums/alb1/tracks"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .mount(&server)
        .await;

    let error = library(&server)?.album_tracks("alb1").await.unwrap_err();

    assert_eq!(
        error.kind,
        PortErrorKind::RateLimited {
            retry_after: Some(Duration::from_secs(3600))
        }
    );
    Ok(())
}

#[tokio::test]
async fn a_track_the_listener_cannot_play_is_left_out() -> TestResult {
    let server = MockServer::start().await;
    serve_tracks(&server, "hid", "0", TRACKS_HIDDEN).await;

    let tracks = library(&server)?.album_tracks("hid").await?;

    // The 3 playable tracks, with the URIs and the order of the track answer.
    let uris: Vec<&str> = tracks.iter().map(|t| t.uri.as_str()).collect();
    assert_eq!(
        uris,
        [
            "spotify:track:hid1",
            "spotify:track:hid3",
            "spotify:track:hid4"
        ]
    );

    // Pressed on sides, every remaining track is on exactly one side and the
    // hidden one is on none.
    let plan = pack(&tracks, PackingPolicy::default());
    let placed: Vec<usize> = plan.sides.iter().flat_map(|s| s.tracks.clone()).collect();
    assert_eq!(placed, [0, 1, 2]);
    let pressed: Vec<&str> = placed.iter().map(|&i| tracks[i].uri.as_str()).collect();
    assert!(!pressed.contains(&"spotify:track:hid2"));

    // The same answer with the track playable again, as after an unhide: the
    // next read brings all 4 back.
    let server = MockServer::start().await;
    let mut unhidden: serde_json::Value = serde_json::from_str(TRACKS_HIDDEN)?;
    unhidden["items"][1]["is_playable"] = json!(true);
    if let Some(track) = unhidden["items"][1].as_object_mut() {
        track.remove("restrictions");
    }
    serve_tracks(&server, "hid", "0", &unhidden.to_string()).await;
    let tracks = library(&server)?.album_tracks("hid").await?;
    assert_eq!(
        titles(&tracks),
        ["Hidden One", "Hidden Two", "Hidden Three", "Hidden Four"]
    );
    Ok(())
}

#[tokio::test]
async fn an_album_with_every_track_hidden_reads_as_no_tracks() -> TestResult {
    let server = MockServer::start().await;
    let answer = json!({
        "items": [
            { "uri": "u:1", "name": "1", "disc_number": 1, "track_number": 1, "duration_ms": 1,
              "is_playable": false, "restrictions": { "reason": "market" } },
            { "uri": "u:2", "name": "2", "disc_number": 1, "track_number": 2, "duration_ms": 1,
              "is_playable": false, "restrictions": { "reason": "market" } }
        ],
        "next": null
    });
    serve_tracks(&server, "gone", "0", &answer.to_string()).await;

    let tracks = library(&server)?.album_tracks("gone").await?;

    assert_eq!(tracks.len(), 0);
    Ok(())
}

#[tokio::test]
async fn album_tracks_follows_every_page() -> TestResult {
    let server = MockServer::start().await;
    for (offset, raw) in [("0", TRACKS_1), ("2", TRACKS_2)] {
        Mock::given(method("GET"))
            .and(path("/v1/albums/alb3/tracks"))
            .and(query_param("market", "from_token"))
            .and(query_param("limit", "50"))
            .and(query_param("offset", offset))
            .respond_with(json_body(raw))
            .expect(1)
            .mount(&server)
            .await;
    }

    let tracks = library(&server)?.album_tracks("alb3").await?;

    assert_eq!(
        titles(&tracks),
        ["Long One", "Long Two", "Long Three", "Long Four"]
    );
    Ok(())
}

#[tokio::test]
async fn the_playable_flag_and_the_restriction_decide_what_stays() -> TestResult {
    let server = MockServer::start().await;
    let track = |n: u32, extra: serde_json::Value| {
        let mut track = json!({
            "uri": format!("u:{n}"), "name": format!("t{n}"),
            "disc_number": 1, "track_number": n, "duration_ms": 1
        });
        if let (Some(track), Some(extra)) = (track.as_object_mut(), extra.as_object()) {
            track.extend(extra.clone());
        }
        track
    };
    let restriction = json!({ "reason": "product" });
    let answer = json!({
        "items": [
            // Restricted although marked playable: dropped.
            track(1, json!({ "is_playable": true, "restrictions": restriction })),
            // A restriction with no playable flag: dropped.
            track(2, json!({ "restrictions": restriction })),
            // Not playable with no restriction: dropped.
            track(3, json!({ "is_playable": false })),
            // Neither field, and both fields null: kept.
            track(4, json!({})),
            track(5, json!({ "is_playable": null, "restrictions": null })),
        ],
        "next": null
    });
    serve_tracks(&server, "rules", "0", &answer.to_string()).await;

    let tracks = library(&server)?.album_tracks("rules").await?;

    assert_eq!(titles(&tracks), ["t4", "t5"]);
    Ok(())
}

/// A page of `count` tracks of a 60-track album, starting after `before`.
fn long_page(before: u32, count: u32, next: Option<&str>) -> String {
    let items: Vec<_> = (before + 1..=before + count)
        .map(|n| {
            json!({
                "uri": format!("u:{n}"), "name": format!("t{n}"),
                "disc_number": 1, "track_number": n, "duration_ms": 1
            })
        })
        .collect();
    json!({ "items": items, "next": next }).to_string()
}

#[tokio::test]
async fn a_60_track_album_is_read_in_2_requests_for_the_listeners_market() -> TestResult {
    let server = MockServer::start().await;
    serve_tracks(&server, "sixty", "0", &long_page(0, 50, Some("more"))).await;
    serve_tracks(&server, "sixty", "50", &long_page(50, 10, None)).await;

    let tracks = library(&server)?.album_tracks("sixty").await?;

    assert_eq!(tracks.len(), 60);
    assert_eq!(tracks[59].uri, "u:60");
    let requests = server.received_requests().await.unwrap_or_default();
    assert_eq!(requests.len(), 2);
    assert!(requests.iter().all(|r| {
        r.url
            .query_pairs()
            .any(|(name, value)| name == "market" && value == "from_token")
    }));
    Ok(())
}

#[tokio::test]
async fn a_failure_on_page_2_gives_an_error_and_no_tracks() -> TestResult {
    let server = MockServer::start().await;
    serve_tracks(&server, "sixty", "0", &long_page(0, 50, Some("more"))).await;
    Mock::given(method("GET"))
        .and(path("/v1/albums/sixty/tracks"))
        .and(query_param("offset", "50"))
        .respond_with(ResponseTemplate::new(404))
        .expect(1)
        .mount(&server)
        .await;

    let answer = library(&server)?.album_tracks("sixty").await;

    // No list of 50 comes back: a partial answer cannot be stored by mistake.
    assert_eq!(answer.map_err(|e| e.kind), Err(PortErrorKind::NotFound));
    Ok(())
}

#[tokio::test]
async fn a_page_with_no_inline_list_gives_no_tracks() -> TestResult {
    let server = MockServer::start().await;
    let bare = json!({
        "items": [{ "album": { "id": "bare", "uri": "spotify:album:bare", "name": "Bare", "artists": [] } }],
        "next": null
    });
    serve_albums(&server, "0", &bare.to_string()).await;
    serve_tracks(&server, "bare", "0", TRACKS_2).await;
    let library = library(&server)?;

    let page = library.saved_albums(None).await?;
    assert_eq!(page.items[0].tracks, None);
    assert_eq!(request_count(&server).await, 1);

    assert_eq!(
        titles(&library.album_tracks("bare").await?),
        ["Long Three", "Long Four"]
    );
    Ok(())
}

#[tokio::test]
async fn tolerates_missing_fields_and_skips_what_cannot_be_used() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", SPARSE).await;

    let page = library(&server)?.saved_albums(None).await?;

    // The `null` album and the album without an id are skipped.
    assert_eq!(page.items.len(), 1);
    let album = &page.items[0];
    assert_eq!(album.details.artists, ["Solo"]);
    assert_eq!(album.details.image_url, None);
    // The track without a URI is unplayable and dropped; missing numbers keep
    // the API order; a missing duration is zero.
    assert_eq!(titles(inline(album)), ["Has no numbers", "No duration"]);
    assert_eq!(inline(album)[1].duration_ms, 0);
    Ok(())
}

#[tokio::test]
async fn waits_out_a_short_retry_after_and_still_returns_the_page() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/albums"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "1"))
        .up_to_n_times(1)
        .expect(1)
        .mount(&server)
        .await;
    serve_albums(&server, "0", PAGE_1).await;
    let started = Instant::now();

    let page = library(&server)?.saved_albums(None).await?;

    assert_eq!(page.items.len(), 2);
    assert!(started.elapsed() >= Duration::from_secs(1));
    // The throttled attempt and the page.
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_long_retry_after_is_reported_and_no_request_is_made_meanwhile() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/albums"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .mount(&server)
        .await;
    let library = library(&server)?;

    let error = library.saved_albums(None).await.unwrap_err();
    let sent = request_count(&server).await;
    let again = library.saved_albums(None).await.unwrap_err();

    assert_eq!(
        error.kind,
        PortErrorKind::RateLimited {
            retry_after: Some(Duration::from_secs(3600))
        }
    );
    assert!(matches!(again.kind, PortErrorKind::RateLimited { .. }));
    assert_eq!(request_count(&server).await, sent);
    Ok(())
}

#[tokio::test]
async fn failures_keep_their_kind_and_never_echo_the_body() -> TestResult {
    let cases = [
        (401, PortErrorKind::Unauthorized),
        (404, PortErrorKind::NotFound),
    ];
    for (status, kind) in cases {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(status))
            .mount(&server)
            .await;
        let client = Arc::new(client_for(&server, FakeTokens::revoked())?);

        let error = SpotifyLibrary::new(client)
            .saved_albums(None)
            .await
            .unwrap_err();

        assert_eq!(error.kind, kind, "status {status}");
    }

    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(json_body("{\"secret\": \"Bearer abc.def\", \"items\": 7}"))
        .mount(&server)
        .await;
    let error = library(&server)?.saved_albums(None).await.unwrap_err();
    assert_eq!(error.kind, PortErrorKind::Unexpected);
    assert!(!error.message.contains("abc.def"), "{}", error.message);
    Ok(())
}

#[tokio::test]
async fn rejects_a_cursor_it_did_not_issue() -> TestResult {
    let server = MockServer::start().await;

    let error = library(&server)?
        .saved_albums(Some("not-a-number".into()))
        .await
        .unwrap_err();

    assert_eq!(error.kind, PortErrorKind::Unexpected);
    assert_eq!(request_count(&server).await, 0);
    Ok(())
}

/// The library and the client under it, to ask what that client still sends.
fn library_and_client(
    server: &MockServer,
) -> Result<(SpotifyLibrary, Arc<SpotifyHttp>), Box<dyn std::error::Error>> {
    let client = Arc::new(client_for(server, FakeTokens::rotating())?);
    Ok((SpotifyLibrary::new(client.clone()), client))
}

/// Whether a background request of `kind` is refused without going out.
async fn paused(client: &SpotifyHttp, kind: RequestKind) -> bool {
    matches!(
        client.send(ApiRequest::get("probe").kind(kind)).await,
        Err(HttpError::QuotaExceeded { .. })
    )
}

#[tokio::test]
async fn a_refused_list_of_saved_albums_pauses_that_list_alone() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me/albums"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    serve_tracks(&server, "alb3", "0", TRACKS_2).await;
    let (library, client) = library_and_client(&server)?;

    let refused = library.saved_albums(None).await.unwrap_err();
    let again = library.saved_albums(None).await.unwrap_err();

    assert_eq!(
        refused.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(
        again.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(request_count(&server).await, 1);
    assert_eq!(
        titles(&library.album_tracks("alb3").await?),
        ["Long Three", "Long Four"]
    );
    assert!(paused(&client, RequestKind::SavedAlbums).await);
    Ok(())
}

#[tokio::test]
async fn a_refused_track_read_pauses_tracks_at_a_check_and_at_a_refresh() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/albums/refused/tracks"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    // A new album whose tracks do not come with the list.
    let long = json!({
        "items": [{ "album": { "id": "long", "uri": "spotify:album:long", "name": "Long", "artists": [] } }],
        "next": null
    });
    serve_albums(&server, "0", &long.to_string()).await;
    let (library, client) = library_and_client(&server)?;
    let _ = library.album_tracks("refused").await;

    // At a check.
    let checked = library.album_tracks("other").await.unwrap_err();
    assert_eq!(
        checked.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(request_count(&server).await, 1);

    // At a refresh: the list is read, the album waits, its tracks are not asked.
    let report = sync_shelf(&library, &InMemoryShelf::default()).await?;
    assert_eq!(report.waiting, 1);
    assert_eq!(
        paths(&server).await,
        ["/v1/albums/refused/tracks", "/v1/me/albums"]
    );
    assert!(paused(&client, RequestKind::AlbumTracks).await);
    Ok(())
}
