//! The local copy of the shelf.

use std::collections::HashSet;

use async_trait::async_trait;
use elepe_core::model::{Album, Track};
use elepe_core::ports::{AlbumDetails, AlbumSummary, PortResult, ShelfRepo};
use rusqlite::{Connection, OptionalExtension, Transaction, params};

use crate::db::{Database, StoreError};

/// Albums are listed like a record shelf: by artist, then title.
const LIST: &str = "SELECT spotify_id, uri, title, artists, total_tracks, image_url
                    FROM albums
                    ORDER BY artists COLLATE NOCASE, title COLLATE NOCASE, spotify_id";

const UPSERT_ALBUM: &str =
    "INSERT INTO albums (spotify_id, uri, title, artists, image_url, total_tracks)
                            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                            ON CONFLICT (spotify_id) DO UPDATE SET
                                uri = excluded.uri,
                                title = excluded.title,
                                artists = excluded.artists,
                                image_url = excluded.image_url,
                                total_tracks = excluded.total_tracks,
                                fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

// The tracks, their count and `saved_at` are not named, so they stand.
const SET_DETAILS: &str = "UPDATE albums
                           SET title = ?2,
                               artists = ?3,
                               image_url = ?4,
                               fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                           WHERE spotify_id = ?1";

const SET_TRACK_COUNT: &str = "UPDATE albums
                               SET total_tracks = ?2,
                                   fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                               WHERE spotify_id = ?1";

/// [`ShelfRepo`] over SQLite.
#[derive(Debug, Clone)]
pub struct SqliteShelf {
    db: Database,
}

impl SqliteShelf {
    /// Wraps a migrated database.
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

fn artists_from_json(raw: &str) -> Result<Vec<String>, StoreError> {
    serde_json::from_str(raw).map_err(|_| StoreError::Corrupt("album artists".to_owned()))
}

fn artists_to_json(artists: &[String]) -> Result<String, StoreError> {
    serde_json::to_string(artists).map_err(|_| StoreError::Corrupt("album artists".to_owned()))
}

fn to_i64(value: usize) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}

fn list(conn: &Connection) -> Result<Vec<AlbumSummary>, StoreError> {
    let mut statement = conn.prepare(LIST)?;
    let rows = statement.query_map([], |row| {
        Ok((
            AlbumSummary {
                id: row.get(0)?,
                uri: row.get(1)?,
                title: row.get(2)?,
                artists: Vec::new(),
                total_tracks: row.get(4)?,
                image_url: row.get(5)?,
            },
            row.get::<_, String>(3)?,
        ))
    })?;
    let mut summaries = Vec::new();
    for row in rows {
        let (mut summary, artists) = row?;
        summary.artists = artists_from_json(&artists)?;
        summaries.push(summary);
    }
    Ok(summaries)
}

fn get(conn: &Connection, album_id: &str) -> Result<Option<Album>, StoreError> {
    let head = conn
        .query_row(
            "SELECT uri, title, artists, image_url FROM albums WHERE spotify_id = ?1",
            [album_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((uri, title, artists, image_url)) = head else {
        return Ok(None);
    };
    let tracks = conn
        .prepare(
            "SELECT track_uri, title, duration_ms, disc_number FROM album_tracks
             WHERE album_id = ?1 ORDER BY position",
        )?
        .query_map([album_id], |row| {
            Ok(Track {
                uri: row.get(0)?,
                title: row.get(1)?,
                duration_ms: row.get(2)?,
                disc_number: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Some(Album {
        id: album_id.to_owned(),
        uri,
        title,
        artists: artists_from_json(&artists)?,
        image_url,
        tracks,
    }))
}

fn write_album(tx: &Transaction<'_>, album: &Album) -> Result<(), StoreError> {
    tx.execute(
        UPSERT_ALBUM,
        params![
            album.id,
            album.uri,
            album.title,
            artists_to_json(&album.artists)?,
            album.image_url,
            to_i64(album.tracks.len()),
        ],
    )?;
    write_tracks(tx, &album.id, &album.tracks)
}

fn write_tracks(tx: &Transaction<'_>, album_id: &str, tracks: &[Track]) -> Result<(), StoreError> {
    // The track list is replaced wholesale: a re-release can shorten it.
    tx.execute("DELETE FROM album_tracks WHERE album_id = ?1", [album_id])?;
    let mut insert = tx.prepare(
        "INSERT INTO album_tracks (album_id, position, track_uri, title, duration_ms, disc_number)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    for (position, track) in tracks.iter().enumerate() {
        insert.execute(params![
            album_id,
            to_i64(position),
            track.uri,
            track.title,
            track.duration_ms,
            track.disc_number
        ])?;
    }
    Ok(())
}

#[async_trait]
impl ShelfRepo for SqliteShelf {
    async fn list(&self) -> PortResult<Vec<AlbumSummary>> {
        Ok(self.db.run(|conn| list(conn)).await?)
    }

    async fn get(&self, album_id: &str) -> PortResult<Option<Album>> {
        let album_id = album_id.to_owned();
        Ok(self.db.run(move |conn| get(conn, &album_id)).await?)
    }

    async fn upsert(&self, albums: &[Album]) -> PortResult<()> {
        let albums = albums.to_vec();
        Ok(self
            .db
            .run(move |conn| {
                let tx = conn.transaction()?;
                for album in &albums {
                    write_album(&tx, album)?;
                }
                Ok(tx.commit()?)
            })
            .await?)
    }

    async fn update_details(&self, albums: &[AlbumDetails]) -> PortResult<()> {
        let albums = albums.to_vec();
        Ok(self
            .db
            .run(move |conn| {
                let tx = conn.transaction()?;
                for album in &albums {
                    tx.execute(
                        SET_DETAILS,
                        params![
                            album.id,
                            album.title,
                            artists_to_json(&album.artists)?,
                            album.image_url,
                        ],
                    )?;
                }
                Ok(tx.commit()?)
            })
            .await?)
    }

    async fn replace_tracks(&self, album_id: &str, tracks: &[Track]) -> PortResult<bool> {
        let album_id = album_id.to_owned();
        let tracks = tracks.to_vec();
        Ok(self
            .db
            .run(move |conn| {
                let tx = conn.transaction()?;
                // No row changed means the album left the shelf: write nothing.
                let found = tx.execute(SET_TRACK_COUNT, params![album_id, to_i64(tracks.len())])?;
                if found == 0 {
                    return Ok(false);
                }
                write_tracks(&tx, &album_id, &tracks)?;
                tx.commit()?;
                Ok(true)
            })
            .await?)
    }

    async fn retain_only(&self, keep: &[String]) -> PortResult<()> {
        let keep: HashSet<String> = keep.iter().cloned().collect();
        Ok(self
            .db
            .run(move |conn| {
                let tx = conn.transaction()?;
                let stored = tx
                    .prepare("SELECT spotify_id FROM albums")?
                    .query_map([], |row| row.get::<_, String>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                for id in stored.iter().filter(|id| !keep.contains(*id)) {
                    tx.execute("DELETE FROM albums WHERE spotify_id = ?1", [id])?;
                }
                Ok(tx.commit()?)
            })
            .await?)
    }
}
