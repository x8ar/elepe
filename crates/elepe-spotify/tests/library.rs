//! Contract tests for the saved-albums adapter, against a `wiremock` server
//! that serves recorded-shape JSON fixtures.

mod common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{FakeTokens, TestResult, client_for, request_count};
use elepe_core::model::Track;
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{LibraryPort, PortErrorKind};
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

/// Mounts one `me/albums` page alone, for tests that control the track
/// answers themselves.
async fn serve_albums_only(server: &MockServer, offset: &str, raw: &str) {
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

/// Mounts one `me/albums` page and, for each album on it whose inline track
/// list is whole (`next` is null), that list as the album's own track answer.
/// Live, the two lists agree for an album with nothing hidden, so a page
/// fixture can stand for both answers. A partial inline list is not mirrored:
/// the test serves that album's pages itself.
async fn serve_albums(server: &MockServer, offset: &str, raw: &str) {
    serve_albums_only(server, offset, raw).await;
    // A body that is not JSON is served as it is and fails in the adapter.
    let Ok(page) = serde_json::from_str::<serde_json::Value>(raw) else {
        return;
    };
    let albums = page["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item.get("album"));
    for album in albums {
        let (Some(id), Some(tracks)) = (album["id"].as_str(), album.get("tracks")) else {
            continue;
        };
        if tracks.is_object() && tracks["next"].is_null() {
            serve_tracks(server, id, "0", &tracks.to_string()).await;
        }
    }
}

fn titles(tracks: &[Track]) -> Vec<&str> {
    tracks.iter().map(|t| t.title.as_str()).collect()
}

#[tokio::test]
async fn pages_through_the_whole_library_with_an_offset_cursor() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;
    serve_albums(&server, "2", PAGE_2).await;
    // The long album's inline tracks are partial, so the helper does not mirror
    // them; its own two track pages are served here.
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
        .map(|a| a.id.as_str())
        .collect();
    assert_eq!(ids, ["alb1", "alb2", "alb3"]);
    assert_eq!(
        titles(&second.items[0].tracks),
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
    assert_eq!(single.uri, "spotify:album:alb1");
    assert_eq!(single.title, "Fixture Album One");
    assert_eq!(single.artists, ["Fixture Artist"]);
    assert_eq!(single.tracks[0].uri, "spotify:track:alb1t1d1");
    assert_eq!(
        single
            .tracks
            .iter()
            .map(|t| t.duration_ms)
            .collect::<Vec<_>>(),
        [200_000, 245_000, 180_500]
    );
    let double = &page.items[1];
    assert_eq!(double.artists, ["First Artist", "Second Artist"]);
    assert_eq!(
        titles(&double.tracks),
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
        page.items[0].image_url.as_deref(),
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
        titles(&page.items[0].tracks),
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
        page.items[album]
            .tracks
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

    let tracks = &page.items[0].tracks;
    assert_eq!(titles(tracks), ["Has no numbers", "No duration"]);
    assert_eq!(tracks[0].disc_number, None);
    assert_eq!(tracks[1].disc_number, Some(1));
    Ok(())
}

#[tokio::test]
async fn no_request_is_made_for_the_discs_alone() -> TestResult {
    let server = MockServer::start().await;
    serve_albums(&server, "0", PAGE_1).await;

    let page = library(&server)?.saved_albums(None).await?;

    // The refresh's own answers carry the discs: one page request and one
    // track read per album, nothing else, and none that only fetches discs.
    assert_eq!(page.items.len(), 2);
    let requests = server.received_requests().await.unwrap_or_default();
    let paths: Vec<&str> = requests.iter().map(|r| r.url.path()).collect();
    assert_eq!(
        paths,
        [
            "/v1/me/albums",
            "/v1/albums/alb1/tracks",
            "/v1/albums/alb2/tracks"
        ]
    );
    // The market belongs to the track read only: the page request keeps to
    // `limit` and `offset`.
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

#[tokio::test]
async fn every_album_reads_its_own_track_list() -> TestResult {
    let server = MockServer::start().await;
    let page = json!({
        "items": [{ "album": {
            "id": "own", "uri": "spotify:album:own", "name": "Own", "artists": [],
            "tracks": { "total": 3, "next": null, "items": [
                { "uri": "u:a", "name": "a", "disc_number": 1, "track_number": 1, "duration_ms": 1 },
                { "uri": "u:b", "name": "b", "disc_number": 1, "track_number": 2, "duration_ms": 1 },
                { "uri": "u:c", "name": "c", "disc_number": 1, "track_number": 3, "duration_ms": 1 }
            ] }
        } }],
        "next": null
    });
    let own = json!({
        "items": [
            { "uri": "u:a", "name": "a", "disc_number": 1, "track_number": 1, "duration_ms": 1 },
            { "uri": "u:c", "name": "c", "disc_number": 1, "track_number": 3, "duration_ms": 1 }
        ],
        "next": null
    });
    serve_albums_only(&server, "0", &page.to_string()).await;
    serve_tracks(&server, "own", "0", &own.to_string()).await;

    let page = library(&server)?.saved_albums(None).await?;

    // The inline list (3 tracks) is ignored: the album's own read decides.
    assert_eq!(titles(&page.items[0].tracks), ["a", "c"]);
    Ok(())
}

#[tokio::test]
async fn a_throttled_track_read_fails_the_page() -> TestResult {
    let server = MockServer::start().await;
    serve_albums_only(&server, "0", PAGE_1).await;
    Mock::given(method("GET"))
        .and(path("/v1/albums/alb1/tracks"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .mount(&server)
        .await;

    let error = library(&server)?.saved_albums(None).await.unwrap_err();

    // The sync stays all-or-nothing: no page comes back with a partial shelf.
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
    // The page's own list shows all 4 tracks as normal, with other URIs: the
    // live shape, where an inline list never shows a hide. It must not decide.
    let page = json!({
        "items": [{ "album": {
            "id": "hid", "uri": "spotify:album:hid", "name": "Hidden", "artists": [],
            "tracks": { "total": 4, "next": null, "items": [
                { "uri": "inline:1", "name": "Hidden One", "disc_number": 1, "track_number": 1, "duration_ms": 1 },
                { "uri": "inline:2", "name": "Hidden Two", "disc_number": 1, "track_number": 2, "duration_ms": 1 },
                { "uri": "inline:3", "name": "Hidden Three", "disc_number": 1, "track_number": 3, "duration_ms": 1 },
                { "uri": "inline:4", "name": "Hidden Four", "disc_number": 1, "track_number": 4, "duration_ms": 1 }
            ] }
        } }],
        "next": null
    });
    serve_albums_only(&server, "0", &page.to_string()).await;
    serve_tracks(&server, "hid", "0", TRACKS_HIDDEN).await;
    let reader = library(&server)?;

    let shelf = reader.saved_albums(None).await?;
    let alone = reader.album_tracks("hid").await?;

    // The 3 playable tracks, with the URIs and the order of the track answer.
    let tracks = &shelf.items[0].tracks;
    let uris: Vec<&str> = tracks.iter().map(|t| t.uri.as_str()).collect();
    assert_eq!(
        uris,
        [
            "spotify:track:hid1",
            "spotify:track:hid3",
            "spotify:track:hid4"
        ]
    );
    assert_eq!(&alone, tracks);

    // Pressed on sides, every remaining track is on exactly one side and the
    // hidden one is on none.
    let plan = pack(tracks, PackingPolicy::default());
    let placed: Vec<usize> = plan.sides.iter().flat_map(|s| s.tracks.clone()).collect();
    assert_eq!(placed, [0, 1, 2]);
    let pressed: Vec<&str> = placed.iter().map(|&i| tracks[i].uri.as_str()).collect();
    assert!(!pressed.contains(&"spotify:track:hid2"));

    // The same answer with the track playable again, as after an unhide: the
    // next refresh brings all 4 back.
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
async fn an_album_with_every_track_hidden_stays_with_no_tracks() -> TestResult {
    let server = MockServer::start().await;
    let page = json!({
        "items": [{ "album": { "id": "gone", "uri": "spotify:album:gone", "name": "Gone", "artists": [] } }],
        "next": null
    });
    let answer = json!({
        "items": [
            { "uri": "u:1", "name": "1", "disc_number": 1, "track_number": 1, "duration_ms": 1,
              "is_playable": false, "restrictions": { "reason": "market" } },
            { "uri": "u:2", "name": "2", "disc_number": 1, "track_number": 2, "duration_ms": 1,
              "is_playable": false, "restrictions": { "reason": "market" } }
        ],
        "next": null
    });
    serve_albums_only(&server, "0", &page.to_string()).await;
    serve_tracks(&server, "gone", "0", &answer.to_string()).await;

    let shelf = library(&server)?.saved_albums(None).await?;

    // The album stays on the shelf, as Spotify has it, with nothing to play.
    assert_eq!(shelf.items.len(), 1);
    assert_eq!(shelf.items[0].id, "gone");
    assert_eq!(shelf.items[0].tracks.len(), 0);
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
async fn fetches_the_tracks_when_the_page_has_none_inline() -> TestResult {
    let server = MockServer::start().await;
    let bare = json!({
        "items": [{ "album": { "id": "bare", "uri": "spotify:album:bare", "name": "Bare", "artists": [] } }],
        "next": null
    });
    serve_albums(&server, "0", &bare.to_string()).await;
    serve_tracks(&server, "bare", "0", TRACKS_2).await;

    let page = library(&server)?.saved_albums(None).await?;

    assert_eq!(titles(&page.items[0].tracks), ["Long Three", "Long Four"]);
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
    assert_eq!(album.artists, ["Solo"]);
    assert_eq!(album.image_url, None);
    // The track without a URI is unplayable and dropped; missing numbers keep
    // the API order; a missing duration is zero.
    assert_eq!(titles(&album.tracks), ["Has no numbers", "No duration"]);
    assert_eq!(album.tracks[1].duration_ms, 0);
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
    // The throttled attempt, the page, and one track read for each of its two
    // albums.
    assert_eq!(request_count(&server).await, 4);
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
