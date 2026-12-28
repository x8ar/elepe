//! Behavioural checks of the fakes, so other crates can trust them.

use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};
use std::time::Duration;

use futures::executor::block_on;

use super::*;
use crate::model::{Album, Track, UtcMillis};
use crate::ports::{
    AlbumDetails, AlbumListenStatus, Clock, DeviceVolume, HeardAlbum, LibraryPort, ListenLog,
    PlayLog, PlayRecord, PlaySource, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind,
    QuotaPause, QuotaPauseRepo, RecentPlaysPort, RequestKind, SessionPort, SessionStatus,
    ShelfRepo, SideListen,
};
use crate::update::{Package, Problem, Progress, Received, UpdateSource, Version};

fn play(uri: &str, at: i64) -> PlayRecord {
    PlayRecord {
        track_uri: uri.into(),
        title: uri.to_uppercase(),
        artists: vec!["Artist".into()],
        played_at: UtcMillis(at),
        context_uri: None,
        source: PlaySource::RecentlyPlayed,
    }
}

fn album(id: &str) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: id.to_uppercase(),
        artists: vec!["Artist".into()],
        image_url: Some(format!("https://img.example/{id}.jpg")),
        tracks: vec![Track {
            uri: format!("spotify:track:{id}"),
            title: "T".into(),
            duration_ms: 1,
            disc_number: None,
        }],
    }
}

#[test]
fn clock_only_moves_when_advanced() {
    let clock = FakeClock::new(UtcMillis(1_000));
    assert_eq!(clock.now_utc(), UtcMillis(1_000));
    clock.advance(Duration::from_secs(2));
    assert_eq!(clock.now_utc(), UtcMillis(3_000));
    assert_eq!(clock.monotonic(), Duration::from_secs(2));
}

#[test]
fn playback_replays_script_then_repeats_last_state() {
    let device = FakePlayback::new();
    assert_eq!(block_on(device.state()), Ok(None));
    let snapshot = PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("t".into()),
        progress_ms: 5,
        volume: DeviceVolume::Unsupported,
    };
    device.push_state(Ok(Some(snapshot.clone())));
    assert_eq!(block_on(device.state()), Ok(Some(snapshot.clone())));
    assert_eq!(block_on(device.state()), Ok(Some(snapshot)));
}

#[test]
fn playback_records_commands_and_can_fail() {
    let device = FakePlayback::new();
    block_on(device.play_side(&["a".into(), "b".into()], 1, 250)).unwrap();
    block_on(device.pause()).unwrap();
    block_on(device.release()).unwrap();
    assert_eq!(
        device.calls(),
        [
            PlaybackCall::Play {
                uris: vec!["a".into(), "b".into()],
                offset: 1,
                position_ms: 250
            },
            PlaybackCall::Pause,
            PlaybackCall::Release,
        ]
    );
    device.fail_commands_with(PortError::new(PortErrorKind::NoActiveDevice, "none"));
    assert!(block_on(device.pause()).is_err());
}

#[test]
fn playback_records_a_prime_in_call_order_with_the_exact_arguments() {
    let device = FakePlayback::new();
    block_on(device.play_side(&["spotify:track:a".into()], 0, 0)).unwrap();
    block_on(device.prime("spotify:album:x", "spotify:track:b", 4_000)).unwrap();
    block_on(device.pause()).unwrap();
    assert_eq!(
        device.calls(),
        [
            PlaybackCall::Play {
                uris: vec!["spotify:track:a".into()],
                offset: 0,
                position_ms: 0
            },
            PlaybackCall::Prime {
                context_uri: "spotify:album:x".into(),
                track_uri: "spotify:track:b".into(),
                position_ms: 4_000
            },
            PlaybackCall::Pause,
        ]
    );
}

#[test]
fn a_failing_device_fails_its_prime_too_and_still_records_it() {
    let device = FakePlayback::new();
    device.fail_commands_with(PortError::new(PortErrorKind::NoActiveDevice, "none"));

    let error = block_on(device.prime("spotify:album:x", "spotify:track:b", 0)).unwrap_err();

    assert_eq!(error.kind, PortErrorKind::NoActiveDevice);
    assert_eq!(
        device.calls(),
        [PlaybackCall::Prime {
            context_uri: "spotify:album:x".into(),
            track_uri: "spotify:track:b".into(),
            position_ms: 0
        }],
        "a refused prime is still recorded"
    );
}

#[test]
fn playback_records_volume_and_can_fail_it_apart_from_the_other_commands() {
    let device = FakePlayback::new();
    block_on(device.set_volume(35)).unwrap();
    assert_eq!(device.calls(), [PlaybackCall::SetVolume(35)]);

    device.fail_volume_with(PortError::new(PortErrorKind::Unsupported, "fixed"));
    let error = block_on(device.set_volume(10)).unwrap_err();
    assert_eq!(error.kind, PortErrorKind::Unsupported);
    assert_eq!(
        device.calls().last(),
        Some(&PlaybackCall::SetVolume(10)),
        "a refused call is still recorded"
    );
    assert!(block_on(device.pause()).is_ok(), "only the volume fails");

    let steady = FakePlayback::new();
    steady.fail_commands_with(PortError::new(PortErrorKind::NoActiveDevice, "none"));
    assert!(
        block_on(steady.set_volume(1)).is_ok(),
        "failing play and pause leaves the volume alone"
    );
}

#[test]
fn playback_reports_the_idle_device_only_when_no_player_is_active() {
    let device = FakePlayback::new();
    assert_eq!(block_on(device.volume()), Ok(None), "no device at all");

    device.set_idle_device(DeviceVolume::Percent(25));
    assert_eq!(block_on(device.state()), Ok(None), "state() never sees it");
    assert_eq!(
        block_on(device.volume()),
        Ok(Some(DeviceVolume::Percent(25)))
    );

    device.push_state(Ok(Some(PlaybackSnapshot {
        is_playing: true,
        track_uri: None,
        progress_ms: 0,
        volume: DeviceVolume::Percent(60),
    })));
    assert_eq!(
        block_on(device.volume()),
        Ok(Some(DeviceVolume::Percent(60))),
        "an active player wins"
    );
}

#[test]
fn play_log_is_idempotent_and_returns_newest_first() {
    let log = InMemoryPlayLog::default();
    assert_eq!(block_on(log.insert(&[play("a", 1), play("b", 2)])), Ok(2));
    assert_eq!(block_on(log.insert(&[play("a", 1), play("a", 3)])), Ok(1));
    let recent = block_on(log.recent(2)).unwrap();
    assert_eq!(
        recent.iter().map(|p| p.played_at.0).collect::<Vec<_>>(),
        [3, 2]
    );
    block_on(log.set_cursor(UtcMillis(3))).unwrap();
    assert_eq!(block_on(log.cursor()), Ok(Some(UtcMillis(3))));
}

#[test]
fn recent_plays_filters_by_cursor() {
    let source = FakeRecentPlays::new(vec![play("a", 1), play("b", 5)]);
    assert_eq!(
        block_on(source.recently_played(Some(UtcMillis(1))))
            .unwrap()
            .len(),
        1
    );
    assert_eq!(block_on(source.recently_played(None)).unwrap().len(), 2);
}

#[test]
fn library_pages_with_cursor() {
    let library = FakeLibrary::new(2)
        .with_album(album("a"))
        .with_album(album("b"))
        .with_album(album("c"));
    let first = block_on(library.saved_albums(None)).unwrap();
    assert_eq!(first.items.len(), 2);
    let second = block_on(library.saved_albums(first.next_cursor)).unwrap();
    assert_eq!((second.items.len(), second.next_cursor), (1, None));
    assert_eq!(
        block_on(library.album_tracks("b")).unwrap(),
        album("b").tracks
    );
    assert_eq!(
        block_on(library.album_tracks("zzz")).unwrap_err().kind,
        PortErrorKind::NotFound
    );
    assert_eq!(first.items[0].tracks, Some(album("a").tracks));
}

#[test]
fn a_long_album_of_the_library_fake_comes_without_tracks() {
    let library = FakeLibrary::new(2).with_long_album(album("a"));

    let page = block_on(library.saved_albums(None)).unwrap();

    assert_eq!(page.items[0].details.id, "a");
    assert_eq!(page.items[0].tracks, None);
    assert_eq!(block_on(library.album_tracks("a")), Ok(album("a").tracks));
}

#[test]
fn shelf_upserts_and_drops_removed_albums() {
    let shelf = InMemoryShelf::default();
    block_on(shelf.upsert(&[album("a"), album("b")])).unwrap();
    block_on(shelf.upsert(&[album("a")])).unwrap();
    let listed = block_on(shelf.list()).unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(
        listed[0].image_url.as_deref(),
        Some("https://img.example/a.jpg")
    );
    block_on(shelf.retain_only(&["b".to_owned()])).unwrap();
    assert_eq!(block_on(shelf.get("a")), Ok(None));
    assert!(block_on(shelf.get("b")).unwrap().is_some());
}

#[test]
fn shelf_updates_the_details_and_keeps_the_tracks() {
    let shelf = InMemoryShelf::default();
    block_on(shelf.upsert(&[album("a")])).unwrap();
    let details = |id: &str| AlbumDetails {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: "New".into(),
        artists: vec!["Someone".into()],
        image_url: None,
    };

    block_on(shelf.update_details(&[details("a"), details("gone")])).unwrap();

    let stored = block_on(shelf.get("a")).unwrap().unwrap();
    assert_eq!(
        (stored.title, stored.artists, stored.image_url),
        ("New".to_owned(), vec!["Someone".to_owned()], None)
    );
    assert_eq!(stored.tracks, album("a").tracks);
    assert_eq!(block_on(shelf.get("gone")), Ok(None));
}

#[test]
fn listen_log_tracks_sides_and_status() {
    let log = InMemoryListenLog::default();
    let id = block_on(log.start_album("a", UtcMillis(1))).unwrap();
    let side = SideListen {
        side_label: 'A',
        started_at: UtcMillis(1),
        ended_at: UtcMillis(2),
        completed: true,
        skipped: false,
    };
    block_on(log.record_side(id, side)).unwrap();
    block_on(log.finish_album(id, AlbumListenStatus::Complete, UtcMillis(3))).unwrap();
    let stored = log.listens();
    assert_eq!(
        (stored[0].sides.len(), stored[0].status),
        (1, AlbumListenStatus::Complete)
    );
}

#[test]
fn listen_log_lists_only_completed_albums_newest_first() {
    let log = InMemoryListenLog::default();
    let finish = |album: &str, status, at| {
        let id = block_on(log.start_album(album, UtcMillis(1))).unwrap();
        block_on(log.finish_album(id, status, UtcMillis(at))).unwrap();
    };
    finish("old", AlbumListenStatus::Complete, 10);
    finish("dropped", AlbumListenStatus::Abandoned, 30);
    finish("new", AlbumListenStatus::Complete, 20);
    block_on(log.start_album("open", UtcMillis(40))).unwrap();

    let heard = block_on(log.heard_in_full(10)).unwrap();
    let limited = block_on(log.heard_in_full(1)).unwrap();

    assert_eq!(
        heard,
        [
            HeardAlbum {
                album_id: "new".into(),
                completed_at: UtcMillis(20)
            },
            HeardAlbum {
                album_id: "old".into(),
                completed_at: UtcMillis(10)
            },
        ]
    );
    assert_eq!(limited, heard[..1]);
}

#[test]
fn session_login_and_logout_flip_status() {
    let session = FakeSession::logged_out();
    block_on(session.login()).unwrap();
    assert_eq!(block_on(session.status()), Ok(SessionStatus::LoggedIn));
    block_on(session.logout()).unwrap();
    assert_eq!(block_on(session.status()), Ok(SessionStatus::LoggedOut));
}

#[test]
fn port_errors_know_whether_to_retry() {
    assert!(PortError::new(PortErrorKind::Network, "x").is_retryable());
    assert!(
        !PortError::new(PortErrorKind::QuotaExceeded { retry_after: None }, "x").is_retryable()
    );
}

#[test]
fn quota_pauses_are_kept_one_per_kind_and_handed_to_their_owner() {
    let pauses = InMemoryQuotaPauses::default();
    let pause = |until| QuotaPause {
        kind: RequestKind::Account,
        from: UtcMillis(0),
        until: UtcMillis(until),
    };

    block_on(pauses.save("one", &pause(1))).unwrap();
    block_on(pauses.save("one", &pause(2))).unwrap();

    assert_eq!(block_on(pauses.load("one")).unwrap(), [pause(2)]);
    assert_eq!(block_on(pauses.load("two")).unwrap(), []);
    assert_eq!(pauses.loads(), 2);
    assert!(block_on(InMemoryQuotaPauses::failing().load("one")).is_err());
}

#[test]
fn the_fake_update_source_counts_its_calls() {
    let source = FakeUpdateSource::default();
    let next = Version::new(1, 2, 0);
    assert_eq!(block_on(source.look()), Ok(None));
    source.push_look(Err(Problem::Unreachable));
    source.push_look(Ok(Some(next.clone())));
    assert_eq!(block_on(source.look()), Err(Problem::Unreachable));
    assert_eq!(block_on(source.look()), Ok(Some(next.clone())));
    assert_eq!(block_on(source.look()), Ok(Some(next.clone())));

    let reported = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&reported);
    let progress = Progress::new(move |received| seen.lock().unwrap().push(received));
    let package = block_on(source.download(&next, progress)).unwrap();
    assert_eq!(package.version(), &next);
    let size = u64::try_from(package.into_bytes().len()).unwrap();
    assert_eq!(
        reported.lock().unwrap().as_slice(),
        [Received {
            bytes: size,
            total: Some(size)
        }]
    );

    let package = Package::new(next.clone(), vec![7]);
    assert_eq!(block_on(source.install(package)), Problem::NotLaunched);

    source.fail_downloads_with(Problem::BadSignature);
    let refused = block_on(source.download(&next, Progress::new(|_| {})));
    assert_eq!(refused.unwrap_err(), Problem::BadSignature);

    assert_eq!(
        source.calls(),
        [
            UpdateCall::Look,
            UpdateCall::Look,
            UpdateCall::Look,
            UpdateCall::Look,
            UpdateCall::Download(next.clone()),
            UpdateCall::Install(next.clone()),
            UpdateCall::Download(next),
        ]
    );
}

#[test]
fn a_held_look_waits_for_its_own_answer() {
    let source = FakeUpdateSource::default();
    let next = Version::new(1, 2, 0);
    source.hold();
    let mut context = Context::from_waker(Waker::noop());
    let mut first = source.look();
    let mut second = source.look();
    assert!(first.as_mut().poll(&mut context).is_pending());
    assert!(second.as_mut().poll(&mut context).is_pending());
    assert_eq!(source.waiting(), 2);

    assert!(source.answer_look(1, Ok(Some(next.clone()))));
    assert!(first.as_mut().poll(&mut context).is_pending());
    assert_eq!(
        second.as_mut().poll(&mut context),
        Poll::Ready(Ok(Some(next)))
    );

    // A look whose future was dropped takes no answer.
    drop(first);
    drop(second);
    assert_eq!(source.waiting(), 0);
    assert!(!source.answer_look(0, Ok(None)));
    assert!(!source.answer_look(7, Ok(None)));
    assert_eq!(source.calls(), [UpdateCall::Look, UpdateCall::Look]);
}

#[test]
fn a_held_download_reports_and_ends_when_the_test_says() {
    let source = FakeUpdateSource::default();
    let next = Version::new(1, 2, 0);
    let half = Received {
        bytes: 1,
        total: None,
    };
    source.hold();
    assert!(!source.report(half));
    let reported = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&reported);
    let progress = Progress::new(move |received| seen.lock().unwrap().push(received));
    let mut context = Context::from_waker(Waker::noop());
    let mut download = source.download(&next, progress);
    assert!(download.as_mut().poll(&mut context).is_pending());
    assert_eq!(source.waiting(), 1);

    assert!(source.report(half));
    assert!(source.finish_download(Ok(Version::new(1, 3, 0))));

    let Poll::Ready(Ok(package)) = download.as_mut().poll(&mut context) else {
        panic!("the download has its answer");
    };
    assert_eq!(package.version(), &Version::new(1, 3, 0));
    assert_eq!(reported.lock().unwrap().as_slice(), [half]);
    drop(download);
    assert_eq!(source.waiting(), 0);
    assert!(!source.report(half));
    assert!(!source.finish_download(Err(Problem::Unreachable)));
}

#[test]
fn a_package_does_not_print_its_bytes() {
    let package = Package::new(Version::new(1, 2, 0), vec![231; 3]);

    let printed = format!("{package:?}");

    assert!(printed.contains("len: 3"), "{printed}");
    assert!(!printed.contains("231"), "{printed}");
}
