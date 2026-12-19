# Delta for Album Shelf

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Local cache

The system MUST persist the shelf locally and show the cached shelf immediately on start, including offline, then refresh in the background. (G3 round 4, 2026-12-16, R4-5) The cache MUST keep, with each track, the release disc number the provider gave it, or "unknown" when it was never read. A stored album whose tracks have unknown disc numbers MUST be packed as one release disc (see "Release discs" in the side-packing spec) until a refresh fills the numbers; it plays as it always did in the meantime. Opening a cache written before disc numbers were kept MUST lose nothing, and MUST NOT default an unknown number to 1.
(Previously: the last line of "The first refresh fills the disc numbers" said no request is made for the disc numbers alone because the refresh's own answers carry them. Every album now has a track read of its own at each refresh (see "Tracks the listener cannot play"), so that line names those reads as the carrier. The requirement text and the other scenarios are unchanged.)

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
