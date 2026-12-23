# Album Shelf Specification

## Purpose

Present the user's saved Spotify albums as a shelf.

## Requirements

### Requirement: Shelf listing

The system MUST list the user's saved albums (all pages) with title, artists, cover reference, track list and durations. An album is listed once it is stored: a refresh that stops part-way, or a new album whose tracks could not be read yet, leaves the albums it did not store for a later refresh, as "Sync changes" states.

#### Scenario: Multiple pages
- GIVEN more saved albums than one API page
- WHEN the shelf loads and its refresh reads every page
- THEN all albums are present, except a new one whose tracks could not be read, which waits for a later refresh

### Requirement: Local cache

The system MUST persist the shelf locally and show the cached shelf immediately on start, including offline, then refresh in the background. (G3 round 4, 2026-12-16, R4-5) The cache MUST keep, with each track, the release disc number the provider gave it, or "unknown" when it was never read. A stored album whose tracks have unknown disc numbers MUST be packed as one release disc (see "Release discs" in the side-packing spec) until a check at use fills the numbers; it plays as it always did in the meantime. Opening a cache written before disc numbers were kept MUST lose nothing, and MUST NOT default an unknown number to 1. Opening a database written by version 1.0.0 MUST lose nothing: every album, track, disc number and history entry MUST still be there.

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

#### Scenario: The check at use fills the disc numbers (G3 round 4, 2026-12-16, R4-5)
- GIVEN the cache above, a refresh that succeeds and a provider that answers
- WHEN the listener uses one of those albums
- THEN every stored track of that album has the disc number the provider gave it
- AND an album that now counts as 2 to 4 release discs is packed by them from then on, subject to "The record keeps the sides it was pressed with" in the turntable-playback spec for an album on the platter
- AND the refresh itself made no request for the tracks of any stored album

#### Scenario: Offline and unchecked stays one disc (G3 round 4, 2026-12-16, R4-5)
- GIVEN the cache above and no network, so no refresh and no check succeeds
- WHEN the listener puts an album on the turntable
- THEN it is pressed on its one-disc sides and can be put on as before

#### Scenario: A 1.0.0 database opens whole
- GIVEN a database written by version 1.0.0 with albums, tracks and history
- WHEN the app opens it
- THEN every album, track, disc number and history entry is still there

### Requirement: Sync changes

A refresh MUST add newly saved albums and remove albums no longer saved. Play history MUST NOT be affected by removal. A record on the platter whose album has left the shelf MUST still be put back in its sleeve like any other, and the shelf MUST NOT gain it again (G3 round 3, 2026-12-15, R3-6).

A refresh MUST read only the list of saved albums, plus the full track list of a new album that has more tracks than come with that list. A new album with no more tracks than that MUST be stored with the tracks that come with it, under the drop rule of "Tracks the listener cannot play". A refresh MUST NOT read or replace the tracks of an album already stored; it MUST update only its title, artists and cover.

Each page of the list MUST be stored as it arrives. Albums MUST be removed only after the whole list was read. A new long album whose tracks cannot be read MUST wait for the next refresh and MUST NOT stop the other albums from being stored or removed. A partial record MUST NOT be stored.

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

#### Scenario: Refreshing 39 stored albums makes one request
- GIVEN 39 saved albums, all already stored, some with more than 50 tracks
- WHEN the shelf refreshes
- THEN 1 request is made, for the list of saved albums, and none for album tracks

#### Scenario: Refreshing 300 stored albums makes six requests
- GIVEN 300 saved albums, all already stored
- WHEN the shelf refreshes
- THEN 6 requests are made, all for the list of saved albums

#### Scenario: A first shelf of 300 albums
- GIVEN no stored albums and 300 saved albums of up to 50 tracks each
- WHEN the shelf refreshes
- THEN 6 requests are made and all 300 albums are stored with their tracks

#### Scenario: A new long album is read in full
- GIVEN one new saved album of 60 tracks
- WHEN the shelf refreshes
- THEN its full track list is read in 2 requests, for the listener's market, beyond the requests for the list
- AND it is stored with every track the listener can play

#### Scenario: A refresh keeps the stored tracks and updates the rest
- GIVEN a stored album from which a hidden track was left out, whose title, artists and cover have since changed
- WHEN the shelf refreshes and the list still shows the hidden track
- THEN the stored tracks and number of tracks are unchanged, so the hidden track does not come back
- AND the title, artists and cover are the new ones

#### Scenario: A refusal part-way keeps the pages already stored
- GIVEN a list of 6 pages and a cached album that is no longer saved
- WHEN page 4 is refused
- THEN the albums of the first 3 pages are stored
- AND no album is removed

#### Scenario: A new long album that cannot be read waits
- GIVEN two new albums, one of them long and its track read fails, and a cached album that is no longer saved
- WHEN the shelf refreshes
- THEN the long album is not on the shelf, not even with part of its tracks
- AND the other new album is stored and the un-saved album is removed
- AND the next refresh tries the long album again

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

On HTTP 429 the system MUST honour `Retry-After` and MUST keep the cached shelf visible. The wait of a 429 on a request that is not a press of the listener MUST NOT hold back play, pause or volume (see "Presses while Spotify asks to slow down" in the turntable-playback spec). A refusal that states that the request quota is used up is additionally governed by "Quota pause".

#### Scenario: Throttled
- GIVEN a 429 with `Retry-After`
- WHEN refresh runs
- THEN no request other than a press of the listener is made before that delay elapses

#### Scenario: A throttled shelf does not block play, pause or volume
- GIVEN the list of saved albums was refused with a 429 that does not state a used up quota, with a `Retry-After` of 60 seconds
- WHEN the listener plays, pauses or changes the volume before 60 seconds pass
- THEN the request is sent
### Requirement: The check of an album at use

When the listener uses an album, by opening its sleeve or by putting its record on the turntable, whichever comes first, the app MUST check the album: it MUST read that album's full track list from the provider, for the listener's market, on every page of that read. A refresh MUST NOT make this check.

One check MUST serve both the sleeve and the record for 10 minutes from the moment it starts, whether it succeeded or failed. The 10 minutes are not kept across a restart. Within that time no further read of that album's tracks is made. When the sleeve and the record ask for the same album at the same moment, one read MUST serve both. The sleeve and the record MUST show and play the same track list from one check.

The app MUST wait at most 2 seconds for a check. When the listener is offline, when the read is refused or fails on any page, when the pause of "Quota pause" for album tracks is running, or when the answer does not arrive within 2 seconds, the stored tracks MUST stand, the sleeve MUST show them and the record MUST be able to be put on with them. Ceasing to wait MUST NOT cost the listener the session with the provider.

The stored tracks of the album MUST be replaced only by a complete and successful answer. A partial answer MUST NOT be stored or shown. An answer that arrives after the 2 seconds MUST NOT change anything stored or shown at that moment, nor within the 10 minutes of its check; it MUST be kept while the app runs, and MUST be stored at the first use of that album after those 10 minutes, before the new check. So a listener whose provider is always slow still sees a hidden track leave. The replacement MUST follow the drop rule, the order and the URIs of "Tracks the listener cannot play", MUST bring the album's number of tracks up to date wherever the app shows it, and MUST fill the disc numbers that were unknown. A check MUST NOT add back to the shelf an album that has left it since the check started.

A record on the platter MUST NOT be checked. It keeps its sides, as "The record keeps the sides it was pressed with" in the turntable-playback spec states.

#### Scenario: Sleeve and then record make one read
- GIVEN a stored album of up to 50 tracks that has not been checked in the last 10 minutes
- WHEN the listener opens its sleeve and then puts that record on within 10 minutes
- THEN exactly one request for its tracks is made
- AND the sleeve and the record hold the same tracks

#### Scenario: A record put on from the crate is checked
- GIVEN a stored album that has not been checked, in which the listener has since hidden a track
- WHEN the listener puts it on the turntable without opening its sleeve
- THEN exactly one read of its tracks is made
- AND the hidden track is on no side and is not sent to the player

#### Scenario: Both asked at the same moment share one read
- GIVEN a stored album that has not been checked
- WHEN its sides and its load are asked for at the same moment
- THEN one request for its tracks is made
- AND both are answered from that same result

#### Scenario: A long album is read on every page
- GIVEN a stored album with more tracks than one page of the provider's track list
- WHEN it is checked
- THEN every page is read, and every such request carries the listener's market
- AND the stored tracks are replaced only after the last page was read

#### Scenario: A failed check leaves the stored tracks
- GIVEN a stored album, and a provider that is unreachable, refuses the read, or fails on a later page of it
- WHEN the listener uses the album
- THEN the sleeve shows the stored tracks and the record can be put on with them
- AND the stored tracks and number of tracks are unchanged

#### Scenario: A failed check also serves for 10 minutes
- GIVEN a check of an album failed less than 10 minutes ago, and the provider would now answer
- WHEN the listener uses the album again
- THEN no request for its tracks is made and the stored tracks are used

#### Scenario: After 10 minutes the next use checks again
- GIVEN an album was last checked more than 10 minutes ago and is not on the platter
- WHEN the listener uses it
- THEN its tracks are read again

#### Scenario: A slow answer is not waited for
- GIVEN a provider that answers the track read after more than 2 seconds
- WHEN the listener uses the album
- THEN the stored tracks are served once 2 seconds have passed
- AND when the answer arrives, nothing stored or shown changes
- AND the listener is still signed in

#### Scenario: A slow answer is used at a later use
- GIVEN an answer without a hidden track that arrived after the 2 seconds of its check
- WHEN the listener uses that album more than 10 minutes after that check started, and the provider is slow again
- THEN the sleeve and the record hold the tracks of the kept answer, without the hidden track

#### Scenario: A check during the pause makes no request
- GIVEN the quota pause for album tracks is running
- WHEN the listener uses an album
- THEN no request for its tracks is made and the stored tracks are served without waiting

#### Scenario: An album removed meanwhile is not added back
- GIVEN a check of an album is waiting for its answer
- WHEN a refresh removes that album from the shelf and the answer then arrives
- THEN the album is not on the shelf

#### Scenario: The record on the platter is not checked
- GIVEN an album is on the platter and was last checked more than 10 minutes ago
- WHEN the listener opens its sleeve
- THEN no request for its tracks is made
- AND the sides are those the record was pressed with

### Requirement: Quota pause

When the provider refuses a background request because the request quota is used up, the app MUST pause requests of that kind. The kinds are: the list of saved albums, an album's tracks (at a refresh or at a check), the recently played tracks, and the account. Each kind MUST pause on its own, and a pause of one kind MUST NOT stop another.

The pause MUST last as long as the wait the provider gives with the refusal (`Retry-After`), up to 7 days, and one hour when it gives none. No request of a paused kind MUST go out before its pause ends, and a running pause MUST NOT be shortened. A pause MUST be kept across restarts. A kept pause whose beginning is in the future by the current clock MUST be ignored. A pause MUST NOT be carried over to another Client ID.

Play, pause and volume MUST NOT be stopped by any quota pause, and a quota refusal of a request the listener's own action or the reading of the player makes MUST NOT pause any background kind.

#### Scenario: The provider's wait is followed
- GIVEN the list of saved albums is refused for quota with a `Retry-After` of 6 hours
- WHEN refreshes are asked for before 6 hours have passed
- THEN no request for the list of saved albums is made
- AND after 6 hours the next refresh requests it

#### Scenario: No wait given means one hour
- GIVEN a quota refusal with no `Retry-After`
- WHEN a request of that kind is due before one hour has passed
- THEN it is not sent
- AND it is sent when due after one hour

#### Scenario: An unreasonable wait is limited
- GIVEN a quota refusal with a `Retry-After` of many years
- WHEN it is received
- THEN the app keeps working, and requests of that kind are sent again when due after 7 days

#### Scenario: A refused player read leaves the shelf alone
- GIVEN a read of the player is refused for quota
- WHEN the shelf refreshes
- THEN the list of saved albums is requested

#### Scenario: The pause survives a restart
- GIVEN a quota pause with time left
- WHEN the app is closed and opened again
- THEN no request of that kind is made until the time has passed

#### Scenario: One kind does not stop another
- GIVEN a quota pause for album tracks
- WHEN the shelf refreshes
- THEN the list of saved albums is requested and stored
- AND the account and the recently played tracks are requested as usual

#### Scenario: Play, pause and volume still go out
- GIVEN a quota pause of every kind is running
- WHEN the listener plays, pauses or changes the volume
- THEN the request is sent

#### Scenario: A pause that begins in the future is ignored
- GIVEN a kept pause, and the clock has since been set to a time before that pause began
- WHEN the app opens
- THEN requests of that kind are made

#### Scenario: Another Client ID starts without a pause
- GIVEN a quota pause is kept under one Client ID
- WHEN the app is used with another Client ID
- THEN requests of that kind are made

#### Scenario: A plain rate limit is not a quota pause
- GIVEN a 429 that does not state that the quota is used up
- WHEN the app is restarted
- THEN no pause is in force from that refusal

### Requirement: What the listener reads during a quota pause

While the pause for the list of saved albums runs, a stored shelf MUST stay visible and usable, with a quiet status that does not move and is not presented as an alert. An empty shelf MUST instead show a message that stays still. No message about a quota pause, on the shelf or on the turntable, MUST state how long the wait is. Each text MUST fit its place without moving. The exact texts are approved live by the maintainer, and each MUST tell what follows:

- On a stored shelf: the shelf shown is the saved one, and refreshing it is paused.
- On an empty shelf: Spotify is not answering more requests for now, and opening Elepé later will fill the shelf.
- On the turntable: the Spotify request quota is used up for now, the side keeps playing and the runout is still watched, and the position may be less exact.

#### Scenario: A stored shelf shows a quiet status
- GIVEN a stored shelf and a pause for the list of saved albums
- WHEN the app opens
- THEN the stored albums are shown and can be opened and put on
- AND the status says the saved shelf is shown and its refresh is paused
- AND it does not move and is not announced as an alert

#### Scenario: An empty shelf says when to come back
- GIVEN no stored albums and a pause for the list of saved albums
- WHEN the shelf is shown
- THEN the message says Spotify is not answering more requests for now and that opening Elepé later fills the shelf

#### Scenario: The turntable message names no duration
- GIVEN the turntable reports that the request quota is used up
- WHEN its message and its short instruction are read
- THEN neither states a number of minutes or hours

#### Scenario: Another kind of pause leaves the shelf alone
- GIVEN only the pause for the recently played tracks is running
- WHEN the shelf refreshes successfully
- THEN no paused status is shown on the shelf

### Requirement: Empty and unauthenticated states

An empty shelf and a logged-out state MUST be distinct states.

#### Scenario: Logged out
- GIVEN no session
- WHEN the shelf is requested
- THEN login is requested, not an empty shelf

### Requirement: Tracks the listener cannot play (hidden-track-filter, 2026-12-18)

A track that the provider reports as not playable for the listener MUST NOT be in the track list that the shelf keeps for its album once that album has been checked at use. This covers a track the listener hid in the provider's own app and a track restricted in the listener's market. Such a track is therefore on no side, is never sent to the player, and is not counted in the album's number of tracks.

The provider's answer for the track decides it, by this rule:

- A track MUST be dropped when the provider states it is not playable, or when the provider gives it a restriction of any reason.
- A track MUST be dropped when it has a restriction even if the provider also states it is playable.
- A track MUST be kept when the provider states neither, that is, when both fields are missing. A field that is missing or null is never read as "not playable".

The remaining tracks MUST keep the order the provider gave them, and each MUST keep the URI the provider gave for the listener's market, with no relinking or rewriting by the app. An album with no unplayable track MUST keep exactly the tracks, order and URIs it has without this requirement.

The track list that comes inline with the list of saved albums does not show a hidden track. The album's own track read, made by "The check of an album at use", decides what is hidden. A hide the listener made is therefore seen at the next check that succeeds, and an unhide brings the track back at the next check that succeeds. A new album that has not yet been checked MAY therefore still hold a hidden track.

A hide made after the last successful check MUST NOT be assumed: until the next one the cached tracks stand, and the track is still on its side and still sent to the player. A record already on the platter keeps the sides it was pressed with whatever the provider reports, as "The record keeps the sides it was pressed with" in the turntable-playback spec states, and this requirement does not restate it.

Leaving a track out MAY make the record differ from the physical album: it MAY hold fewer tracks, and its sides MAY differ from those the whole album would have had. This is accepted, because the listener chose to hide the track. Packing runs on the track list the shelf keeps, and the side-packing spec applies to that list unchanged.

An album whose every track is unplayable MUST stay on the shelf with no tracks. Loading it MUST be refused with the nothing-to-play outcome that an album without tracks already has (the message "That record has nothing to play."), and the player MUST NOT be asked to play anything.

The app MAY record, for diagnosis only, how many tracks were left out of each album. It MUST NOT tell the listener.

#### Scenario: A hidden track is left out of its album
- GIVEN a saved album of 5 tracks, and the provider reports the 3rd as not playable for the listener
- WHEN the album is checked at use
- THEN the stored album has 4 tracks, in the provider's order without the 3rd
- AND the 3rd track's URI is in no side of the album
- AND the album's number of tracks is 4

#### Scenario: A track the provider restricts is left out even if it is marked playable
- GIVEN a saved album in which one track has a restriction and is also stated as playable
- WHEN the album is checked at use
- THEN that track is not in the stored album

#### Scenario: A restriction alone drops the track
- GIVEN a saved album in which one track has a restriction and no playable flag at all
- WHEN the album is checked at use
- THEN that track is not in the stored album

#### Scenario: A track stated as not playable and with no restriction is left out
- GIVEN a saved album in which one track is stated as not playable and has no restriction
- WHEN the album is checked at use
- THEN that track is not in the stored album

#### Scenario: A track with no playability fields is kept
- GIVEN a saved album in which a track has neither a playable flag nor a restriction
- WHEN the album is checked at use
- THEN that track is in the stored album, in its place in the order

#### Scenario: An album with nothing hidden is unchanged
- GIVEN a saved album whose tracks the provider states as playable, with no restriction
- WHEN the album is checked at use
- THEN the stored album has every track, in the provider's order, each with the URI the provider gave
- AND its sides are those the same tracks had before this requirement

#### Scenario: The order and the URIs of the remaining tracks are the provider's
- GIVEN a saved album whose provider URIs for the listener's market are not the ones in the cached copy, and one hidden track
- WHEN the album is checked at use
- THEN the remaining tracks are stored with the URIs the provider gave for that market
- AND their order is the provider's, with the hidden one missing and no other track moved

#### Scenario: An unhidden track comes back at the next use
- GIVEN a saved album stored with its 3rd track left out because the listener hid it, and the listener has since unhidden it
- WHEN the album is next checked at use
- THEN the stored album holds the track again, in its provider position
- AND the album's number of tracks counts it

#### Scenario: A hide made after the last check is seen at the next one
- GIVEN an album was checked with all its tracks, and the listener then hides one of them in the provider's app
- WHEN the listener loads the album within 10 minutes of that check
- THEN the hidden track is still on its side and in the URIs sent to the player
- AND at the first use after those 10 minutes, with a provider that answers, it is on neither the sleeve nor the record
- AND a later refresh does not bring it back

#### Scenario: A hide does not change the record on the platter
- GIVEN an album is on the platter, pressed with all its tracks
- WHEN the listener hides one of them and a refresh runs
- THEN the platter keeps the sides and the track URIs it was pressed with, as "The record keeps the sides it was pressed with" in the turntable-playback spec requires
- AND after the record is put back in its sleeve and used again more than 10 minutes after its last check, it is pressed from the shorter track list

#### Scenario: The record may differ from the physical album
- GIVEN an album whose whole track list packs on sides A and B, and a hidden track that, once left out, lets the rest pack on a different split
- WHEN the album is checked and loaded
- THEN its sides are those of the remaining tracks, packed as the side-packing spec requires
- AND every remaining track is on exactly one side and the hidden track is on none

#### Scenario: An album whose every track is hidden stays on the shelf and cannot be played
- GIVEN a saved album of which the provider reports every track as not playable for the listener
- WHEN the listener loads it and the check answers
- THEN the album is still on the shelf, with no tracks and a number of tracks of 0
- AND the load is refused with the nothing-to-play outcome and the message "That record has nothing to play."
- AND no play request is sent to the player
