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

The system MUST persist the shelf locally and show the cached shelf immediately on start, including offline, then refresh in the background. (G3 round 4, 2026-12-16, R4-5) The cache MUST keep, with each track, the release disc number the provider gave it, or "unknown" when it was never read. A stored album whose tracks have unknown disc numbers MUST be packed as one release disc (see "Release discs" in the side-packing spec) until a refresh fills the numbers; it plays as it always did in the meantime. Opening a cache written before disc numbers were kept MUST lose nothing, and MUST NOT default an unknown number to 1.

#### Scenario: Offline start
- GIVEN a cached shelf and no network
- WHEN the app opens
- THEN the cached albums display and a stale indicator state is exposed

#### Scenario: An album stored before disc numbers were kept (G3 round 4, 2026-12-16, R4-5)
- GIVEN a cache written by the previous version, whose albums and tracks have no disc numbers, and any network state
- WHEN the app opens
- THEN every cached album, track and history entry is still there and the shelf displays
- AND each album is packed as one release disc, so its sides are those it had before, and it plays as before
- AND the unknown numbers are not shown as disc 1

#### Scenario: The first refresh fills the disc numbers (G3 round 4, 2026-12-16, R4-5)
- GIVEN the cache above and a refresh that succeeds
- WHEN it has stored the albums
- THEN every stored track of every saved album has the disc number the provider gave it
- AND an album that now counts as 2 to 4 release discs is packed by them from then on, subject to "The record keeps the sides it was pressed with" in the turntable-playback spec for an album on the platter
- AND no request is made for the disc numbers alone: the refresh's own answers carry them

#### Scenario: Offline and unrefreshed stays one disc (G3 round 4, 2026-12-16, R4-5)
- GIVEN the cache above and no network, so no refresh succeeds
- WHEN the listener puts an album on the turntable
- THEN it is pressed on its one-disc sides and plays as always, and nothing asks for the network to learn its discs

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

### Requirement: Crate flip (G3 round 2, R2-D1; on the C2 face, G3 round 3)

Flipping from one album of the crate to the next or the previous MUST read as one sleeve passing over the other, not as a nudge: variant A of the approved prototype `60-crate.gif`, which the maintainer chose on 2026-12-13 and which is a floor, so that the flip is equal to it or better and never worse in look, timing, cleanliness or resolution (its durations are floors: longer is allowed, shorter fails). In a "next" flip the front sleeve MUST drop behind the crate's front lip, the ledge of "Crate shelf" in the app-shell spec, whose top row is the cover's bottom edge: the sleeve is clipped from the bottom at that lip and never scaled, so its cover keeps the size of the crate's cover on every frame, and it reveals the next album's sleeve already in place. In a "previous" flip the previous album's sleeve MUST rise over the current one. A flip MUST last at least 6 frames on the 12 fps step clock (0.5 s) that every motion of the app shares, and both sleeves MUST be shown on every frame of it. The moving sleeve MUST carry a 1 px `ink` edge and a `mist` top highlight, and neither sleeve MUST move horizontally on any frame (no drift). The album title MUST switch on the last frame only. A key pressed during a flip MUST send the crate to the album of the latest press, with no queue of flips. The `<` and `>` keys MUST stay as they are, ordinal previous and next (vertical arrows would read as scrolling). Every position and size of the flip MUST be a whole number of art pixels at 2x, 3x and 4x, in either face, and each cover MUST stay at its real resolution, crisp and never scaled, smoothed or blurred. Under reduced motion the flip MUST show its final frame at once, with no intermediate frame. (Previously: only the new page slid 8 art px sideways over 333 ms while the old page vanished at once.)

#### Scenario: Next drops the front sleeve behind the lip (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN the crate is shown at rest on an album that is not the last, at any scale from 2x to 4x and in either face
- WHEN the listener presses the next key
- THEN the front sleeve drops behind the crate's front lip, and on every frame no pixel of it is drawn below the ledge's top row
- AND its cover is the same size on every frame, equal to the size of the crate's cover, and is never scaled
- AND the next album's sleeve is already in place behind it, showing its own cover, from the first frame
- AND on the last frame the crate rests on the next album

#### Scenario: Previous rises over the current sleeve (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN the crate is shown at rest on an album that is not the first
- WHEN the listener presses the previous key
- THEN the previous album's sleeve rises over the current one
- AND its cover is the same size on every frame, equal to the size of the crate's cover, and is never scaled
- AND on the last frame the crate rests on the previous album

#### Scenario: Both sleeves are shown for the whole flip (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip, next or previous, is running
- WHEN every frame is observed, from the first to the last
- THEN the outgoing and the incoming sleeve are both drawn on every frame, and no frame shows an empty crate

#### Scenario: The title switches on the last frame only (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip is running
- WHEN the album title is read on every frame
- THEN it is the outgoing album's on every frame but the last, and the incoming album's on the last frame
- AND the counter and the artists change with it, on the same frame (2026-12-17, R3-9)
- AND from the press on, the cover and "Put on the turntable" act on the incoming album

#### Scenario: The moving sleeve's edge and highlight (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip is running
- WHEN the moving sleeve is observed
- THEN it carries a 1 px `ink` edge and a `mist` top highlight on every frame it is drawn
- AND everything in the flip is in the four device tones apart from the covers' own colours, with no blur and no alpha

#### Scenario: Neither sleeve drifts sideways (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip, next or previous, is running
- WHEN the horizontal position of each sleeve and of its cover is compared from frame to frame
- THEN it does not change on any frame
- AND no part of the old sideways slide of 8 art px remains

#### Scenario: The timing is a floor (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN the approved prototype `60-crate.gif`
- WHEN a flip is timed on the 12 fps clock
- THEN it lasts at least 6 frames (0.5 s) and no step of it is held for fewer ticks than the same step of the prototype
- AND a step held longer than the prototype's is allowed

#### Scenario: A press during a flip jumps to the latest target (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip is running toward the next album
- WHEN the listener presses the next key again before it ends
- THEN the crate goes to the album of the latest press and rests on it
- AND no flip is queued behind it: nothing moves once the crate rests, and a press never plays two flips one after the other

#### Scenario: The flip keys are unchanged (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN the crate is shown
- WHEN its flip keys are read
- THEN they are the `<` and `>` keys, previous and next in the order of the shelf, with their present names and keyboard operation
- AND no vertical-arrow key or other flip control is added

#### Scenario: Whole art pixels and real resolution (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN a flip is running at 2x, 3x or 4x, in either face
- WHEN every position and size of its sleeves and covers is measured on every frame
- THEN each is a whole number of art pixels
- AND each cover is drawn at its real resolution, crisp, never scaled, smoothed or blurred

#### Scenario: Reduced motion shows the final frame at once (G3 round 2, R2-D1; on the C2 face, G3 round 3)
- GIVEN reduced motion is requested
- WHEN the listener presses the next or the previous key
- THEN the crate shows the new album at rest at once, with its title, and no intermediate frame of the flip is drawn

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
