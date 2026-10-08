-- Migration 001: the M1 schema.
--
-- Timestamps are UTC RFC 3339 with milliseconds. Side plans are computed from
-- the tracks, never stored. History tables carry no foreign key to `albums`
-- on purpose: removing an album from the shelf must not touch what the user
-- listened to.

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
    duration_ms INTEGER NOT NULL,
    PRIMARY KEY (album_id, position)
) STRICT;

CREATE TABLE plays (
    id          INTEGER PRIMARY KEY,
    track_uri   TEXT NOT NULL,
    played_at   TEXT NOT NULL,
    context_uri TEXT,
    source      TEXT NOT NULL CHECK (source IN ('recently_played', 'surco')),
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
