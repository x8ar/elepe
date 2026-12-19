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
- AND no request is made for the disc numbers alone: the album-by-album track reads that the refresh makes anyway for "Tracks the listener cannot play" carry them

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
- AND the counter changes with it, on the same frame (2026-12-17, R3-9)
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

### Requirement: Tracks the listener cannot play (hidden-track-filter, 2026-12-18)

A track that the provider reports as not playable for the listener MUST NOT be in the track list that the shelf keeps for its album. This covers a track the listener hid in the provider's own app and a track restricted in the listener's market. Such a track is therefore on no side, is never sent to the player, and is not counted in the album's number of tracks.

The provider's answer for the track decides it, by this rule:

- A track MUST be dropped when the provider states it is not playable, or when the provider gives it a restriction of any reason.
- A track MUST be dropped when it has a restriction even if the provider also states it is playable.
- A track MUST be kept when the provider states neither, that is, when both fields are missing. A field that is missing or null is never read as "not playable".

The remaining tracks MUST keep the order the provider gave them, and each MUST keep the URI the provider gave for the listener's market, with no relinking or rewriting by the app. An album with no unplayable track MUST keep exactly the tracks, order and URIs it has without this requirement.

Every saved album's tracks MUST be read from the provider album by album, for the listener's market, on every page of that read, at every refresh. The track list that comes inline with the list of saved albums MUST NOT be what the shelf keeps, because it does not show a hidden track. A hide the listener made is therefore seen at the next refresh, and an unhide brings the track back at the next refresh.

A hide made after the last refresh MUST NOT be assumed: until the next refresh the cached tracks stand, and the track is still on its side and still sent to the player. A record already on the platter keeps the sides it was pressed with whatever a refresh brings, as "The record keeps the sides it was pressed with" in the turntable-playback spec states, and this requirement does not restate it.

Leaving a track out MAY make the record differ from the physical album: it MAY hold fewer tracks, and its sides MAY differ from those the whole album would have had. This is accepted, because the listener chose to hide the track. Packing runs on the track list the shelf keeps, and the side-packing spec applies to that list unchanged.

An album whose every track is unplayable MUST stay on the shelf with no tracks. Loading it MUST be refused with the nothing-to-play outcome that an album without tracks already has (the message "That record has nothing to play."), and the player MUST NOT be asked to play anything.

The refresh stays all-or-nothing. If the read of any one album's tracks fails, the refresh MUST fail as a whole and the cached shelf MUST be left exactly as it was, with every album's tracks and track count untouched. The refresh MUST NOT store some albums as read and keep others as cached.

The app MAY record, for diagnosis only, how many tracks were left out of each album. It MUST NOT tell the listener.

#### Scenario: A hidden track is left out of its album
- GIVEN a saved album of 5 tracks, and the provider reports the 3rd as not playable for the listener
- WHEN the shelf refreshes
- THEN the stored album has 4 tracks, in the provider's order without the 3rd
- AND the 3rd track's URI is in no side of the album
- AND the album's number of tracks is 4

#### Scenario: A track the provider restricts is left out even if it is marked playable
- GIVEN a saved album in which one track has a restriction and is also stated as playable
- WHEN the shelf refreshes
- THEN that track is not in the stored album

#### Scenario: A restriction alone drops the track
- GIVEN a saved album in which one track has a restriction and no playable flag at all
- WHEN the shelf refreshes
- THEN that track is not in the stored album

#### Scenario: A track stated as not playable and with no restriction is left out
- GIVEN a saved album in which one track is stated as not playable and has no restriction
- WHEN the shelf refreshes
- THEN that track is not in the stored album

#### Scenario: A track with no playability fields is kept
- GIVEN a saved album in which a track has neither a playable flag nor a restriction
- WHEN the shelf refreshes
- THEN that track is in the stored album, in its place in the order

#### Scenario: An album with nothing hidden is unchanged
- GIVEN a saved album whose tracks the provider states as playable, with no restriction
- WHEN the shelf refreshes
- THEN the stored album has every track, in the provider's order, each with the URI the provider gave
- AND its sides are those the same tracks had before this requirement

#### Scenario: The order and the URIs of the remaining tracks are the provider's
- GIVEN a saved album whose provider URIs for the listener's market are not the ones in the cached copy, and one hidden track
- WHEN the shelf refreshes
- THEN the remaining tracks are stored with the URIs the provider gave for that market
- AND their order is the provider's, with the hidden one missing and no other track moved

#### Scenario: Every album is read on its own, on every page
- GIVEN a shelf of several saved albums, one of them with more tracks than one page of the provider's track list
- WHEN the shelf refreshes
- THEN the tracks of every album are read with a read of that album's own, and every page of the long album is read
- AND every such request, on every page, carries the listener's market
- AND a track that appears hidden or missing only in the list of saved albums does not decide what is stored: the album's own read does

#### Scenario: An unhidden track comes back at the next refresh
- GIVEN a saved album stored with its 3rd track left out because the listener hid it, and the listener has since unhidden it
- WHEN the shelf refreshes
- THEN the stored album holds the track again, in its provider position
- AND the album's number of tracks counts it

#### Scenario: A hide made after the last refresh is still on the record until the next refresh
- GIVEN a refresh has stored an album with all its tracks, and the listener then hides one of them in the provider's app
- WHEN the listener loads the album before any further refresh
- THEN the hidden track is still on its side and in the URIs sent to the player
- AND after the next refresh succeeds, the stored album no longer holds it

#### Scenario: A refresh that hides a track does not change the record on the platter
- GIVEN an album is on the platter, pressed with all its tracks
- WHEN a refresh stores the album without a track the listener hid
- THEN the platter keeps the sides and the track URIs it was pressed with, as "The record keeps the sides it was pressed with" in the turntable-playback spec requires
- AND after the record is put back in its sleeve and loaded again, it is pressed from the shorter track list

#### Scenario: The record may differ from the physical album
- GIVEN an album whose whole track list packs on sides A and B, and a hidden track that, once left out, lets the rest pack on a different split
- WHEN the shelf refreshes and the album is loaded
- THEN its sides are those of the remaining tracks, packed as the side-packing spec requires
- AND every remaining track is on exactly one side and the hidden track is on none

#### Scenario: An album whose every track is hidden stays on the shelf and cannot be played
- GIVEN a saved album of which the provider reports every track as not playable for the listener
- WHEN the shelf refreshes
- THEN the album is still on the shelf, with no tracks and a number of tracks of 0
- AND when the listener loads it, the load is refused with the nothing-to-play outcome and the message "That record has nothing to play."
- AND no play request is sent to the player

#### Scenario: A failed read of one album leaves the cached shelf untouched
- GIVEN a cached shelf, and a refresh in which the read of one album's tracks fails
- WHEN the refresh ends
- THEN it has failed as a whole
- AND every album, track and track count of the cached shelf is exactly as before, including albums whose own read had succeeded
- AND the cached shelf is still shown, as "Rate-limit resilience" requires
