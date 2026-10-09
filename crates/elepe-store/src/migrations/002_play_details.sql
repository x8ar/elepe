-- Migration 002: what the history view needs to name a play.
--
-- Additive only. Plays stored before this migration (none exist in a released
-- build) read back with an empty title and no artists.

ALTER TABLE plays ADD COLUMN track_title TEXT NOT NULL DEFAULT '';
-- JSON array of artist names, as in `albums`.
ALTER TABLE plays ADD COLUMN artists TEXT NOT NULL DEFAULT '[]';
