//! Side layouts: URIs, track starts and locating a position.

use super::*;
use crate::model::Side;
use crate::packing::{PackingPolicy, pack};

fn track(n: usize, duration_ms: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms,
        disc_number: None,
    }
}

fn tracks(durations: &[u32]) -> Vec<Track> {
    durations
        .iter()
        .enumerate()
        .map(|(i, &d)| track(i, d))
        .collect()
}

fn album(durations: &[u32]) -> Album {
    Album {
        id: "album".into(),
        uri: "spotify:album:album".into(),
        title: "Album".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: tracks(durations),
    }
}

#[test]
fn a_side_knows_where_each_track_starts() {
    let side = SideLayout::new('A', &tracks(&[200_000, 180_000, 240_000]));

    assert_eq!(side.label(), 'A');
    assert_eq!(side.track_count(), 3);
    assert_eq!(side.duration_ms(), 620_000);
    assert_eq!(side.track_start_ms(0), Some(0));
    assert_eq!(side.track_start_ms(1), Some(200_000));
    assert_eq!(side.track_start_ms(2), Some(380_000));
    assert_eq!(side.track_start_ms(3), None);
    assert_eq!(side.track_duration_ms(1), Some(180_000));
    assert_eq!(side.track_duration_ms(2), Some(240_000));
    assert_eq!(side.track_duration_ms(3), None);
    assert_eq!(
        side.uris(),
        ["spotify:track:0", "spotify:track:1", "spotify:track:2"]
    );
    assert!(!side.is_blank());
}

#[test]
fn a_side_without_tracks_is_blank_and_locates_nothing() {
    let side = SideLayout::new('B', &[]);

    assert!(side.is_blank());
    assert_eq!(side.duration_ms(), 0);
    assert_eq!(side.locate(0), None);
    assert_eq!(side.index_of("spotify:track:0", 0), None);
}

#[test]
fn locate_finds_the_track_and_the_offset_into_it() {
    let side = SideLayout::new('A', &tracks(&[200_000, 180_000, 240_000]));

    assert_eq!(side.locate(0), Some((0, 0)));
    assert_eq!(side.locate(199_999), Some((0, 199_999)));
    assert_eq!(
        side.locate(200_000),
        Some((1, 0)),
        "a boundary belongs to the next track"
    );
    assert_eq!(side.locate(250_000), Some((1, 50_000)));
    assert_eq!(side.locate(619_999), Some((2, 239_999)));
    assert_eq!(
        side.locate(900_000),
        Some((2, 520_000)),
        "past the end stays on the last track"
    );
}

#[test]
fn locate_steps_over_zero_length_tracks() {
    let side = SideLayout::new('A', &tracks(&[0, 100_000]));

    assert_eq!(side.locate(0), Some((1, 0)));
    assert_eq!(side.track_duration_ms(0), Some(0));
}

#[test]
fn the_next_start_is_the_first_later_one_inside_the_side() {
    // An empty track shares its start with the one after it, and an empty one
    // at the end starts where the side ends.
    let cases: [(&[u32], &[Option<u64>]); 4] = [
        (
            &[200_000, 240_000, 180_000],
            &[Some(200_000), Some(440_000), None],
        ),
        (&[0, 100_000, 50_000], &[Some(100_000), Some(100_000), None]),
        (&[200_000, 0, 180_000], &[Some(200_000), None, None]),
        (&[200_000, 180_000, 0], &[Some(200_000), None, None]),
    ];
    for (durations, expected) in cases {
        let side = SideLayout::new('A', &tracks(durations));
        let found: Vec<Option<u64>> = (0..side.track_count())
            .map(|track| side.next_start_ms(track))
            .collect();

        assert_eq!(found, expected, "{durations:?}");
    }
}

#[test]
fn a_blank_side_has_no_next_start() {
    assert_eq!(SideLayout::new('B', &[]).next_start_ms(0), None);
}

#[test]
fn index_of_prefers_the_occurrence_nearest_to_the_hint() {
    let mut list = tracks(&[10_000, 10_000, 10_000]);
    list[2].uri = list[0].uri.clone();
    let side = SideLayout::new('A', &list);

    assert_eq!(side.index_of("spotify:track:1", 0), Some(1));
    assert_eq!(side.index_of("spotify:track:0", 0), Some(0));
    assert_eq!(side.index_of("spotify:track:0", 2), Some(2));
    assert_eq!(side.index_of("spotify:track:9", 0), None);
}

#[test]
fn layouts_follow_the_plan_and_keep_a_blank_final_side() {
    let album = album(&[1_200_000]);
    let plan = pack(&album.tracks, PackingPolicy::default());

    let sides = layouts(&album, &plan).expect("plan matches album");

    assert_eq!(sides.len(), 2);
    assert_eq!((sides[0].label(), sides[0].track_count()), ('A', 1));
    assert_eq!((sides[1].label(), sides[1].is_blank()), ('B', true));
}

#[test]
fn layouts_split_the_uris_by_side() {
    let album = album(&[600_000, 600_000, 600_000, 600_000]);
    let plan = pack(&album.tracks, PackingPolicy::default());

    let sides = layouts(&album, &plan).expect("plan matches album");

    assert_eq!(sides[0].uris(), ["spotify:track:0", "spotify:track:1"]);
    assert_eq!(sides[1].uris(), ["spotify:track:2", "spotify:track:3"]);
    assert_eq!(sides[1].track_start_ms(1), Some(600_000));
}

#[test]
fn a_plan_that_exceeds_the_album_is_rejected() {
    let album = album(&[1_000, 1_000]);
    let plan = SidePlan {
        sides: vec![Side {
            label: 'A',
            tracks: 0..3,
            duration_ms: 3_000,
            blank: false,
        }],
    };

    assert_eq!(layouts(&album, &plan), Err(DomainError::PlanMismatch));
}
