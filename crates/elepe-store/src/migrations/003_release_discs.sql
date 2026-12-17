-- Migration 003: the disc of the release each track is on.
-- NULL means not known yet: albums stored before this migration get it on
-- their next refresh, and are packed as one disc until then.
ALTER TABLE album_tracks ADD COLUMN disc_number INTEGER;
