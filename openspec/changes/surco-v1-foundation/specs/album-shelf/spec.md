# Album Shelf Specification

## Purpose

Present the user's saved Spotify albums as a shelf.

## Requirements

### Requirement: Shelf listing

The system MUST list the user's saved albums (all pages) with title, artists, cover reference, track list and durations.

#### Scenario: Multiple pages
- GIVEN more saved albums than one API page
- WHEN the shelf loads
- THEN all albums are present

### Requirement: Local cache

The system MUST persist the shelf locally and show the cached shelf immediately on start, including offline, then refresh in the background.

#### Scenario: Offline start
- GIVEN a cached shelf and no network
- WHEN the app opens
- THEN the cached albums display and a stale indicator state is exposed

### Requirement: Sync changes

A refresh MUST add newly saved albums and remove albums no longer saved. Play history MUST NOT be affected by removal. A record on the platter whose album has left the shelf MUST still be put back in its sleeve like any other, and the shelf MUST NOT gain it again (G3 round 3, 2026-12-15, R3-6).

#### Scenario: Album removed upstream
- GIVEN a cached album the user un-saved
- WHEN the shelf refreshes
- THEN it leaves the shelf and its history remains

#### Scenario: The album on the platter has left the shelf (G3 round 3, 2026-12-15, R3-6)
- GIVEN a record is on the platter and a refresh has removed its album from the shelf
- WHEN the record is put back in its sleeve
- THEN the eject runs as for any record and ends on the shelf showing what it showed before, without the removed album
- AND its cover still travels to the crate's place, where the crate's own cover replaces it in one visible swap, and its history remains

#### Scenario: The album on the platter after a restart (G3 round 3, 2026-12-15, R3-6)
- GIVEN the app has restarted with a record on the platter, and the cached shelf holds its album
- WHEN the record is put back in its sleeve
- THEN the shelf ends on that album, whichever album the crate showed at launch

### Requirement: Rate-limit resilience

On HTTP 429 the system MUST honour `Retry-After` and MUST keep the cached shelf visible.

#### Scenario: Throttled
- GIVEN a 429 with `Retry-After`
- WHEN refresh runs
- THEN no request is made before that delay elapses

### Requirement: Empty and unauthenticated states

An empty shelf and a logged-out state MUST be distinct states.

#### Scenario: Logged out
- GIVEN no session
- WHEN the shelf is requested
- THEN login is requested, not an empty shelf
