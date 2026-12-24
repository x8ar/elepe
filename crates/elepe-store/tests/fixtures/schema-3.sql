-- A schema 3 database, as released in 1.0.0. Frozen: never edit it.
--
-- The CREATE texts are what `sqlite_schema` held in a new database made by the
-- code at tag v1.0.0. Every row is invented.

CREATE TABLE albums (
    spotify_id   TEXT PRIMARY KEY,
    uri          TEXT NOT NULL,
    title        TEXT NOT NULL,
    -- JSON array of artist names, so names containing commas survive.
    artists      TEXT NOT NULL,
    image_url    TEXT,
    total_tracks INTEGER NOT NULL,
    -- When the album first reached the local shelf; kept across updates.
    saved_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    fetched_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE album_tracks (
    album_id    TEXT NOT NULL REFERENCES albums (spotify_id) ON DELETE CASCADE,
    -- Zero-based play order (disc, then track number).
    position    INTEGER NOT NULL,
    track_uri   TEXT NOT NULL,
    title       TEXT NOT NULL,
    duration_ms INTEGER NOT NULL, disc_number INTEGER,
    PRIMARY KEY (album_id, position)
) STRICT;

CREATE TABLE plays (
    id          INTEGER PRIMARY KEY,
    track_uri   TEXT NOT NULL,
    played_at   TEXT NOT NULL,
    context_uri TEXT,
    source      TEXT NOT NULL CHECK (source IN ('recently_played', 'elepe')), track_title TEXT NOT NULL DEFAULT '', artists TEXT NOT NULL DEFAULT '[]',
    UNIQUE (track_uri, played_at)
) STRICT;

CREATE TABLE sync_cursors (
    name       TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE album_listens (
    id           INTEGER PRIMARY KEY,
    album_id     TEXT NOT NULL,
    started_at   TEXT NOT NULL,
    completed_at TEXT,
    status       TEXT NOT NULL CHECK (status IN ('in_progress', 'complete', 'abandoned'))
) STRICT;

CREATE TABLE side_listens (
    id              INTEGER PRIMARY KEY,
    album_listen_id INTEGER NOT NULL REFERENCES album_listens (id) ON DELETE CASCADE,
    side_label      TEXT NOT NULL,
    started_at      TEXT NOT NULL,
    ended_at        TEXT,
    completed       INTEGER NOT NULL DEFAULT 0,
    skipped         INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO albums
    (spotify_id, uri, title, artists, image_url, total_tracks, saved_at, fetched_at)
    VALUES ('a', 'spotify:album:a', 'Invented Record', '["Nobody Invented"]',
            NULL, 2, '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');

INSERT INTO album_tracks
    (album_id, position, track_uri, title, duration_ms, disc_number)
    VALUES ('a', 0, 'spotify:track:1', 'Invented Song One', 1000, 1),
           ('a', 1, 'spotify:track:2', 'Invented Song Two', 2000, 2);

INSERT INTO plays
    (id, track_uri, played_at, context_uri, source, track_title, artists)
    VALUES (1, 'spotify:track:1', '2026-01-01T00:00:00.000Z', 'spotify:album:a',
            'elepe', 'Invented Song One', '["Nobody Invented"]');

INSERT INTO sync_cursors (name, value, updated_at)
    VALUES ('recently_played_after', '2026-01-01T00:00:00.000Z',
            '2026-01-01T00:00:01.000Z');

INSERT INTO album_listens (id, album_id, started_at, completed_at, status)
    VALUES (1, 'a', '2026-01-01T00:00:00.000Z', '2026-01-01T00:40:00.000Z',
            'complete');

INSERT INTO side_listens
    (id, album_listen_id, side_label, started_at, ended_at, completed, skipped)
    VALUES (1, 1, 'A', '2026-01-01T00:00:00.000Z', '2026-01-01T00:20:00.000Z',
            1, 0);

PRAGMA user_version = 3;
