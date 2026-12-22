//! The schema: what the migrations create and how it behaves when applied
//! again to an existing file.

use elepe_store::Database;
use rusqlite::Connection;

type TestResult = Result<(), Box<dyn std::error::Error>>;

const M1_TABLES: [&str; 6] = [
    "album_listens",
    "album_tracks",
    "albums",
    "plays",
    "side_listens",
    "sync_cursors",
];

fn tables(conn: &Connection) -> Result<Vec<String>, rusqlite::Error> {
    conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )?
    .query_map([], |row| row.get(0))?
    .collect()
}

fn user_version(conn: &Connection) -> Result<i64, rusqlite::Error> {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
}

#[test]
fn migrations_create_the_m1_tables_and_nothing_else() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path)?;

    let conn = Connection::open(&path)?;

    assert_eq!(tables(&conn)?, M1_TABLES);
    assert_eq!(user_version(&conn)?, 3);
    Ok(())
}

#[test]
fn reopening_an_existing_file_keeps_its_data() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path)?;
    Connection::open(&path)?.execute(
        "INSERT INTO sync_cursors (name, value, updated_at) VALUES ('recently_played_after', '42', 'now')",
        [],
    )?;

    Database::open(&path)?;

    let conn = Connection::open(&path)?;
    let value: String = conn.query_row(
        "SELECT value FROM sync_cursors WHERE name = 'recently_played_after'",
        [],
        |row| row.get(0),
    )?;
    assert_eq!(value, "42");
    assert_eq!(user_version(&conn)?, 3);
    Ok(())
}

/// A file as the previous build left it: scripts 001 and 002 only, at
/// version 2, with one row in every table a refresh or a listen touches.
fn version_2_file(path: &std::path::Path) -> TestResult {
    let conn = Connection::open(path)?;
    conn.execute_batch(include_str!("../src/migrations/001_initial.sql"))?;
    conn.execute_batch(include_str!("../src/migrations/002_play_details.sql"))?;
    conn.execute_batch(
        "INSERT INTO albums (spotify_id, uri, title, artists, total_tracks)
             VALUES ('a', 'spotify:album:a', 'Old', '[\"X\"]', 2);
         INSERT INTO album_tracks (album_id, position, track_uri, title, duration_ms)
             VALUES ('a', 0, 'spotify:track:1', 'One', 1000),
                    ('a', 1, 'spotify:track:2', 'Two', 2000);
         INSERT INTO plays (track_uri, played_at, source)
             VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'elepe');
         INSERT INTO album_listens (album_id, started_at, status)
             VALUES ('a', '2026-01-01T00:00:00.000Z', 'complete');
         INSERT INTO side_listens (album_listen_id, side_label, started_at)
             VALUES (1, 'A', '2026-01-01T00:00:00.000Z');
         PRAGMA user_version = 2;",
    )?;
    Ok(())
}

#[test]
fn a_version_2_file_keeps_its_tracks_and_their_disc_is_unknown() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    version_2_file(&path)?;

    Database::open(&path)?;

    let conn = Connection::open(&path)?;
    let tracks: Vec<(String, Option<i64>)> = conn
        .prepare("SELECT track_uri, disc_number FROM album_tracks ORDER BY position")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    assert_eq!(
        tracks,
        [
            ("spotify:track:1".to_owned(), None),
            ("spotify:track:2".to_owned(), None)
        ]
    );
    assert_eq!(user_version(&conn)?, 3);
    Ok(())
}

#[test]
fn opening_a_version_2_file_loses_no_album_track_or_history_row() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    version_2_file(&path)?;

    Database::open(&path)?;

    let conn = Connection::open(&path)?;
    let count = |table: &str| -> Result<i64, rusqlite::Error> {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
    };
    assert_eq!(
        (
            count("albums")?,
            count("album_tracks")?,
            count("plays")?,
            count("album_listens")?,
            count("side_listens")?
        ),
        (1, 2, 1, 1, 1)
    );
    Ok(())
}

#[test]
fn a_play_is_unique_per_track_and_time_and_has_a_known_source() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path)?;
    let conn = Connection::open(&path)?;
    let insert = |track: &str, at: &str, source: &str| {
        conn.execute(
            "INSERT INTO plays (track_uri, played_at, source) VALUES (?1, ?2, ?3)",
            (track, at, source),
        )
    };

    insert(
        "spotify:track:1",
        "2026-01-01T00:00:00.000Z",
        "recently_played",
    )?;

    assert!(insert("spotify:track:1", "2026-01-01T00:00:00.000Z", "elepe").is_err());
    assert_eq!(
        insert("spotify:track:1", "2026-01-01T00:00:01.000Z", "elepe")?,
        1
    );
    assert!(insert("spotify:track:2", "2026-01-01T00:00:00.000Z", "other").is_err());
    Ok(())
}

#[test]
fn a_play_written_without_a_title_gets_the_empty_defaults() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path)?;
    let conn = Connection::open(&path)?;
    conn.execute(
        "INSERT INTO plays (track_uri, played_at, source) VALUES ('t', '2026-01-01T00:00:00.000Z', 'elepe')",
        [],
    )?;

    let (title, artists): (String, String) =
        conn.query_row("SELECT track_title, artists FROM plays", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;

    assert_eq!((title.as_str(), artists.as_str()), ("", "[]"));
    Ok(())
}

#[test]
fn deleting_an_album_cascades_to_its_tracks_but_not_to_its_listens() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path)?;
    let conn = Connection::open(&path)?;
    // Foreign keys are a per-connection setting; this connection opts in.
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.execute_batch(
        "INSERT INTO albums (spotify_id, uri, title, artists, total_tracks)
             VALUES ('a', 'u', 't', '[]', 1);
         INSERT INTO album_tracks (album_id, position, track_uri, title, duration_ms)
             VALUES ('a', 0, 'tu', 'tt', 1000);
         INSERT INTO album_listens (album_id, started_at, status)
             VALUES ('a', 'now', 'in_progress');",
    )?;

    conn.execute("DELETE FROM albums WHERE spotify_id = 'a'", [])?;

    let count = |table: &str| -> Result<i64, rusqlite::Error> {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
    };
    assert_eq!(count("album_tracks")?, 0);
    assert_eq!(count("album_listens")?, 1);
    Ok(())
}

/// A file as 1.0.0 left it: scripts 001 to 003, at version 3, with an album
/// that has its disc numbers, the history and the recently-played cursor.
fn release_1_0_0_file(path: &std::path::Path) -> TestResult {
    let conn = Connection::open(path)?;
    conn.execute_batch(include_str!("../src/migrations/001_initial.sql"))?;
    conn.execute_batch(include_str!("../src/migrations/002_play_details.sql"))?;
    conn.execute_batch(include_str!("../src/migrations/003_release_discs.sql"))?;
    conn.execute_batch(
        "INSERT INTO albums (spotify_id, uri, title, artists, total_tracks)
             VALUES ('a', 'spotify:album:a', 'Old', '[\"X\"]', 2);
         INSERT INTO album_tracks
             (album_id, position, track_uri, title, duration_ms, disc_number)
             VALUES ('a', 0, 'spotify:track:1', 'One', 1000, 1),
                    ('a', 1, 'spotify:track:2', 'Two', 2000, 2);
         INSERT INTO plays (track_uri, played_at, source)
             VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'elepe');
         INSERT INTO album_listens (album_id, started_at, status)
             VALUES ('a', '2026-01-01T00:00:00.000Z', 'complete');
         INSERT INTO side_listens (album_listen_id, side_label, started_at)
             VALUES (1, 'A', '2026-01-01T00:00:00.000Z');
         INSERT INTO sync_cursors (name, value, updated_at)
             VALUES ('recently_played_after', '2026-01-01T00:00:00.000Z', 'now');
         PRAGMA user_version = 3;",
    )?;
    Ok(())
}

#[test]
fn a_1_0_0_file_opens_with_everything_it_had() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    release_1_0_0_file(&path)?;

    Database::open(&path)?;

    let conn = Connection::open(&path)?;
    let discs: Vec<(String, i64)> = conn
        .prepare("SELECT track_uri, disc_number FROM album_tracks ORDER BY position")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    assert_eq!(
        discs,
        [
            ("spotify:track:1".to_owned(), 1),
            ("spotify:track:2".to_owned(), 2)
        ]
    );
    let count = |table: &str| -> Result<i64, rusqlite::Error> {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
    };
    assert_eq!(
        (
            count("albums")?,
            count("plays")?,
            count("album_listens")?,
            count("side_listens")?,
            count("sync_cursors")?
        ),
        (1, 1, 1, 1, 1)
    );
    assert_eq!(user_version(&conn)?, 3);
    Ok(())
}
