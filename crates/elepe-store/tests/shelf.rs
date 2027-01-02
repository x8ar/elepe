//! The shelf repository against in-memory SQLite, and the shelf sync use
//! case running over the real repository.

mod common;

use common::{connect, key};
use elepe_core::model::{Album, Track};
use elepe_core::ports::{AlbumDetails, LibraryPort, ShelfRepo};
use elepe_core::shelf::sync_shelf;
use elepe_core::testing::FakeLibrary;
use elepe_store::{Database, SqliteShelf};
use rusqlite::Connection;

type TestResult = Result<(), Box<dyn std::error::Error>>;

fn track(n: u32, duration_ms: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms,
        disc_number: None,
    }
}

fn on_disc(disc: Option<u32>, mut track: Track) -> Track {
    track.disc_number = disc;
    track
}

fn album(id: &str, title: &str, artists: &[&str], tracks: Vec<Track>) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: title.into(),
        artists: artists.iter().map(|a| (*a).to_owned()).collect(),
        image_url: Some(format!("https://i.scdn.co/image/{id}")),
        tracks,
    }
}

fn shelf() -> Result<SqliteShelf, Box<dyn std::error::Error>> {
    Ok(SqliteShelf::new(Database::open_in_memory()?))
}

async fn ids(shelf: &SqliteShelf) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    Ok(shelf.list().await?.into_iter().map(|a| a.id).collect())
}

#[tokio::test]
async fn an_album_round_trips_with_its_tracks_in_order() -> TestResult {
    let shelf = shelf()?;
    let original = album(
        "a1",
        "Title, with comma",
        &["Ana, the Band", "Zoe"],
        vec![track(3, 0), track(1, 241_000), track(2, 99)],
    );

    shelf.upsert(std::slice::from_ref(&original)).await?;

    assert_eq!(shelf.get("a1").await?, Some(original));
    Ok(())
}

#[tokio::test]
async fn an_album_with_no_tracks_round_trips() -> TestResult {
    // An album whose every track is hidden reaches the store with none.
    let shelf = shelf()?;
    let empty = album("gone", "Gone", &["Ana"], Vec::new());

    shelf.upsert(std::slice::from_ref(&empty)).await?;

    assert_eq!(shelf.get("gone").await?, Some(empty));
    let listed = shelf.list().await?;
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, "gone");
    assert_eq!(listed[0].total_tracks, 0);
    Ok(())
}

#[tokio::test]
async fn disc_numbers_round_trip() -> TestResult {
    let shelf = shelf()?;
    let original = album(
        "a1",
        "Two discs",
        &["X"],
        vec![
            on_disc(Some(1), track(1, 10)),
            on_disc(Some(2), track(2, 20)),
            on_disc(None, track(3, 30)),
        ],
    );

    shelf.upsert(std::slice::from_ref(&original)).await?;

    let stored = shelf.get("a1").await?.ok_or("album is stored")?;
    assert_eq!(
        stored
            .tracks
            .iter()
            .map(|t| t.disc_number)
            .collect::<Vec<_>>(),
        [Some(1), Some(2), None]
    );
    assert_eq!(stored, original);
    Ok(())
}

#[tokio::test]
async fn replacing_the_tracks_gives_a_stored_album_its_discs_and_a_refresh_does_not() -> TestResult
{
    let shelf = shelf()?;
    let stored = album(
        "a",
        "A",
        &["X"],
        vec![track(1, 10), track(2, 20), track(3, 30)],
    );
    shelf.upsert(std::slice::from_ref(&stored)).await?;
    let numbered = album(
        "a",
        "A",
        &["X"],
        vec![
            on_disc(Some(1), track(1, 10)),
            on_disc(Some(1), track(2, 20)),
            on_disc(Some(2), track(3, 30)),
        ],
    );
    let library = FakeLibrary::new(2).with_album(numbered.clone());

    sync_shelf(&library, &shelf).await?;
    assert_eq!(shelf.get("a").await?, Some(stored));

    // What the check of an album at use does.
    let tracks = library.album_tracks("a").await?;
    shelf.replace_tracks("a", &tracks).await?;

    assert_eq!(shelf.get("a").await?, Some(numbered));
    Ok(())
}

#[tokio::test]
async fn listing_gives_summaries_ordered_by_artist_then_title() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[
            album("z", "Zeta", &["beta"], vec![track(1, 1)]),
            album("b", "Bravo", &["Alpha"], vec![track(1, 1), track(2, 1)]),
            album("a", "Alfa", &["Alpha"], vec![track(1, 1)]),
        ])
        .await?;

    let summaries = shelf.list().await?;

    assert_eq!(
        summaries.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
        ["a", "b", "z"]
    );
    let bravo = &summaries[1];
    assert_eq!(bravo.title, "Bravo");
    assert_eq!(bravo.total_tracks, 2);
    assert_eq!(bravo.artists, ["Alpha"]);
    assert_eq!(
        bravo.image_url.as_deref(),
        Some("https://i.scdn.co/image/b")
    );
    Ok(())
}

#[tokio::test]
async fn an_unknown_album_is_none() -> TestResult {
    assert_eq!(shelf()?.get("nope").await?, None);
    Ok(())
}

#[tokio::test]
async fn writing_the_same_album_twice_changes_nothing() -> TestResult {
    let shelf = shelf()?;
    let a = album("a", "A", &["X"], vec![track(1, 10), track(2, 20)]);
    shelf.upsert(std::slice::from_ref(&a)).await?;
    let first = shelf.list().await?;

    shelf.upsert(std::slice::from_ref(&a)).await?;

    assert_eq!(shelf.list().await?, first);
    assert_eq!(shelf.get("a").await?, Some(a));
    Ok(())
}

#[tokio::test]
async fn updating_an_album_replaces_its_details_and_track_list() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[album(
            "a",
            "Old",
            &["X"],
            vec![track(1, 10), track(2, 20), track(3, 30)],
        )])
        .await?;
    let mut changed = album("a", "New", &["Y"], vec![track(7, 70)]);
    changed.image_url = None;

    shelf.upsert(std::slice::from_ref(&changed)).await?;

    assert_eq!(shelf.get("a").await?, Some(changed));
    assert_eq!(shelf.list().await?[0].total_tracks, 1);
    Ok(())
}

#[tokio::test]
async fn replacing_the_tracks_changes_one_album_and_only_its_track_list() -> TestResult {
    let shelf = shelf()?;
    let original = album(
        "a",
        "A",
        &["X"],
        vec![track(1, 10), track(2, 20), track(3, 30)],
    );
    let other = album("b", "B", &["X"], vec![track(4, 40)]);
    shelf.upsert(&[original.clone(), other.clone()]).await?;
    let tracks = vec![
        on_disc(Some(1), track(3, 30)),
        on_disc(Some(2), track(1, 11)),
    ];

    let replaced = shelf.replace_tracks("a", &tracks).await?;

    assert!(replaced);
    assert_eq!(shelf.get("a").await?, Some(Album { tracks, ..original }));
    assert_eq!(shelf.get("b").await?, Some(other));
    let counts: Vec<u32> = shelf
        .list()
        .await?
        .into_iter()
        .map(|a| a.total_tracks)
        .collect();
    assert_eq!(counts, [2, 1]);
    Ok(())
}

#[tokio::test]
async fn replacing_with_no_tracks_keeps_the_album_on_the_shelf() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[album("a", "A", &["X"], vec![track(1, 10)])])
        .await?;

    assert!(shelf.replace_tracks("a", &[]).await?);

    assert_eq!(ids(&shelf).await?, ["a"]);
    assert_eq!(shelf.list().await?[0].total_tracks, 0);
    Ok(())
}

#[tokio::test]
async fn replacing_the_tracks_of_an_album_that_is_not_stored_writes_nothing() -> TestResult {
    let shelf = shelf()?;
    let stored = album("a", "A", &["X"], vec![track(1, 10)]);
    shelf.upsert(std::slice::from_ref(&stored)).await?;

    let replaced = shelf.replace_tracks("gone", &[track(2, 20)]).await?;

    assert!(!replaced);
    assert_eq!(ids(&shelf).await?, ["a"]);
    assert_eq!(shelf.get("a").await?, Some(stored));
    assert_eq!(shelf.get("gone").await?, None);
    Ok(())
}

fn details(id: &str, title: &str, artists: &[&str], image_url: Option<&str>) -> AlbumDetails {
    AlbumDetails {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: title.into(),
        artists: artists.iter().map(|a| (*a).to_owned()).collect(),
        image_url: image_url.map(str::to_owned),
    }
}

/// When an album was saved and when it was last read.
fn times(conn: &Connection, id: &str) -> Result<(String, String), rusqlite::Error> {
    conn.query_row(
        "SELECT saved_at, fetched_at FROM albums WHERE spotify_id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
}

#[tokio::test]
async fn updating_the_details_leaves_the_tracks_the_count_and_the_save_time() -> TestResult {
    const LONG_AGO: &str = "2020-01-01T00:00:00.000Z";
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let shelf = SqliteShelf::new(Database::open(&path, &key())?);
    let original = album(
        "a",
        "Old",
        &["X"],
        vec![
            on_disc(Some(1), track(1, 10)),
            on_disc(Some(2), track(2, 20)),
        ],
    );
    let other = album("b", "B", &["X"], vec![track(3, 30)]);
    shelf.upsert(&[original.clone(), other.clone()]).await?;
    let conn = connect(&path)?;
    conn.execute(
        "UPDATE albums SET saved_at = ?1, fetched_at = ?1",
        [LONG_AGO],
    )?;

    shelf
        .update_details(&[details("a", "New", &["Y", "Z"], None)])
        .await?;

    let expected = Album {
        title: "New".into(),
        artists: vec!["Y".into(), "Z".into()],
        image_url: None,
        ..original
    };
    assert_eq!(shelf.get("a").await?, Some(expected));
    assert_eq!(shelf.get("b").await?, Some(other));
    let listed = shelf.list().await?;
    assert_eq!(
        listed.iter().find(|a| a.id == "a").map(|a| a.total_tracks),
        Some(2)
    );
    let (saved_at, read_at) = times(&conn, "a")?;
    assert_eq!(saved_at, LONG_AGO);
    assert_ne!(read_at, LONG_AGO);
    assert_eq!(times(&conn, "b")?, (LONG_AGO.into(), LONG_AGO.into()));
    Ok(())
}

#[tokio::test]
async fn updating_the_details_of_an_album_that_is_not_stored_adds_nothing() -> TestResult {
    let shelf = shelf()?;
    let stored = album("a", "A", &["X"], vec![track(1, 10)]);
    shelf.upsert(std::slice::from_ref(&stored)).await?;

    shelf
        .update_details(&[details("gone", "Gone", &["Y"], None)])
        .await?;

    assert_eq!(ids(&shelf).await?, ["a"]);
    assert_eq!(shelf.get("a").await?, Some(stored));
    Ok(())
}

#[tokio::test]
async fn retaining_removes_the_others_with_their_tracks() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[
            album("keep", "K", &["X"], vec![track(1, 1)]),
            album("drop", "D", &["X"], vec![track(2, 1)]),
        ])
        .await?;

    shelf.retain_only(&["keep".to_owned()]).await?;

    assert_eq!(ids(&shelf).await?, ["keep"]);
    assert_eq!(shelf.get("drop").await?, None);
    Ok(())
}

#[tokio::test]
async fn retaining_nothing_empties_the_shelf_and_unknown_ids_are_ignored() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[album("a", "A", &["X"], vec![track(1, 1)])])
        .await?;
    shelf
        .retain_only(&["ghost".to_owned(), "a".to_owned()])
        .await?;
    assert_eq!(ids(&shelf).await?, ["a"]);

    shelf.retain_only(&[]).await?;

    assert_eq!(ids(&shelf).await?, Vec::<String>::new());
    Ok(())
}

#[tokio::test]
async fn removing_an_album_leaves_play_history_alone() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let shelf = SqliteShelf::new(Database::open(&path, &key())?);
    shelf
        .upsert(&[album("a", "A", &["X"], vec![track(1, 1)])])
        .await?;
    connect(&path)?.execute_batch(
        "INSERT INTO plays (track_uri, played_at, source)
             VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'recently_played');
         INSERT INTO album_listens (album_id, started_at, status)
             VALUES ('a', '2026-01-01T00:00:00.000Z', 'complete');",
    )?;

    shelf.retain_only(&[]).await?;

    let conn = connect(&path)?;
    let count = |table: &str| -> Result<i64, rusqlite::Error> {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
    };
    // Tracks go with their album (foreign keys are on); history stays.
    assert_eq!(
        (
            count("albums")?,
            count("album_tracks")?,
            count("plays")?,
            count("album_listens")?
        ),
        (0, 0, 1, 1)
    );
    Ok(())
}

/// Every history row, each as one line of all its columns.
fn history(conn: &Connection) -> Result<Vec<String>, rusqlite::Error> {
    let mut statement = conn.prepare(
        "SELECT concat_ws('|', 'play', track_uri, played_at, context_uri, source) FROM plays
         UNION ALL
         SELECT concat_ws('|', 'album', id, album_id, started_at, completed_at, status)
             FROM album_listens
         UNION ALL
         SELECT concat_ws('|', 'side', album_listen_id, side_label, started_at, ended_at,
                          completed, skipped)
             FROM side_listens",
    )?;
    statement.query_map([], |row| row.get(0))?.collect()
}

#[tokio::test]
async fn new_discs_for_a_stored_album_leave_its_history_rows_as_they_are() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let shelf = SqliteShelf::new(Database::open(&path, &key())?);
    let tracks = vec![track(1, 10), track(2, 20)];
    shelf
        .upsert(&[album("a", "A", &["X"], tracks.clone())])
        .await?;
    let conn = connect(&path)?;
    // Heard on sides A and B, the letters of the one-disc pressing.
    conn.execute_batch(
        "INSERT INTO plays (track_uri, played_at, source)
             VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'recently_played');
         INSERT INTO album_listens (id, album_id, started_at, completed_at, status)
             VALUES (1, 'a', '2026-01-01T00:00:00.000Z', '2026-01-01T00:40:00.000Z', 'complete');
         INSERT INTO side_listens (album_listen_id, side_label, started_at, completed)
             VALUES (1, 'A', '2026-01-01T00:00:00.000Z', 1),
                    (1, 'B', '2026-01-01T00:20:00.000Z', 1);",
    )?;
    let before = history(&conn)?;
    assert_eq!(before.len(), 4);
    // The check gives each track a disc, which would press the album anew.
    let numbered: Vec<Track> = (1..)
        .zip(tracks)
        .map(|(disc, track)| on_disc(Some(disc), track))
        .collect();

    assert!(shelf.replace_tracks("a", &numbered).await?);

    assert_eq!(history(&conn)?, before);
    Ok(())
}

#[tokio::test]
async fn the_sync_use_case_runs_over_the_real_store() -> TestResult {
    let shelf = shelf()?;
    shelf
        .upsert(&[album("gone", "Gone", &["X"], vec![track(9, 9)])])
        .await?;
    let library = FakeLibrary::new(2)
        .with_album(album("a", "A", &["X"], vec![track(1, 1)]))
        .with_album(album("b", "B", &["X"], vec![track(2, 2)]))
        .with_album(album("c", "C", &["X"], vec![track(3, 3)]));

    let first = sync_shelf(&library, &shelf).await?;
    let second = sync_shelf(&library, &shelf).await?;

    assert_eq!(ids(&shelf).await?, ["a", "b", "c"]);
    assert_eq!((first.added, first.removed), (3, 1));
    assert_eq!((second.added, second.removed, second.total), (0, 0, 3));
    Ok(())
}
