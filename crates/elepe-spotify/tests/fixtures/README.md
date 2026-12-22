# Spotify API fixtures

- `no_active_device.json` and `premium_required.json` follow the error
  envelope documented in the Spotify Web API reference
  (`{"error": {"status", "message", "reason"}}`).
- `quota_exceeded.provisional.json` is **provisional**. The real
  `QUOTA_EXCEEDED` signal has not been captured from a live account yet, so
  its shape (status code, `reason` value) is modelled on the documented error
  envelope. Replace it with a recorded response once one is available. The
  client detects the quota signal from the error body, never from the status
  code alone.

## Library fixtures

`saved_albums_page_*.json`, `album_tracks_page_*.json` and
`saved_albums_sparse.json` follow the shape of live `GET /me/albums` and
`GET /albums/{id}/tracks` answers (checked against a real account in October
2026: nested `tracks` objects of up to 50 items; no `popularity`,
`available_markets` or `label`). All content is synthetic ("Fixture Album
One", ...): no real library data is committed. The sparse file is hand-made
to cover fields Spotify has dropped or omits: a `null` album, an album
without an id, no `images`, a track without a URI, without numbers, or
without a duration.

The refresh takes an album's tracks from the inline `tracks` of
`GET /me/albums`, when that list is whole (`next` is null and it is as long as
its `total`). That list does not show a hidden track: a track the listener hid
looks like any other there. Only `GET /albums/{id}/tracks` with
`market=from_token` shows it, and the app reads it when the album is used, or at
a refresh for a new album longer than the inline list (served in the tests from
the `album_tracks_page_*.json` files).

`album_tracks_hidden.json` is one page of `GET /albums/{id}/tracks` with
`market=from_token` in the live hidden-track shape of 2026-12-18: the track the
listener hid has `is_playable: false` and `restrictions.reason: "market"`, and
the others have `is_playable: true`. Content is synthetic and trimmed to the
fields the adapter reads.

## Playback fixtures

`player_state_*.json`, `devices*.json` and `pause_restriction_violated.json`
follow the documented shape of `GET /me/player`, `GET /me/player/devices` and
the error Spotify returns when asked to pause a player that is already
paused. Content is synthetic. `pause_restriction_violated.json` is modelled
on community reports of that answer (403, `reason: UNKNOWN`, message
"Restriction violated") and is **provisional** until recorded live.

`volume_control_disallow.json`, `player_state_fixed_volume.json` and
`player_state_no_volume_percent.json` cover the volume. The 403 answer with
`reason: VOLUME_CONTROL_DISALLOW` for a device with a fixed volume is an
**assumption**, not a recording: confirm the status and the reason against a
real device at G3. `supports_volume` and `volume_percent` follow the
documented `device` object of `GET /me/player`.

`volume_control_disallow.json`, `player_state_fixed_volume.json` and
`player_state_no_volume_percent.json` cover the volume. The 403 answer with
`reason: VOLUME_CONTROL_DISALLOW` for a device with a fixed volume is an
**assumption**, not a recording: confirm the status and the reason against a
real device at G3. `supports_volume` and `volume_percent` follow the
documented `device` object of `GET /me/player`.

`devices_with_volume.json` is a device list whose entries carry
`supports_volume` and `volume_percent` (the documented device object): a
restricted tablet, a phone and a computer, so the pick (computer first,
restricted skipped) decides which level is read while no device is active.

## History fixtures

`recently_played.json` and `recently_played_sparse.json` follow the
documented shape of `GET /me/player/recently-played` (items of `track`,
`played_at` and `context`). Content is synthetic. The sparse file is
hand-made to cover entries Spotify may send without a track, a URI or a
usable time, a missing `context` and no `artists`.

## Profile fixtures

`me.json` and `me_no_display_name.json` follow the documented shape of
`GET /me` (`display_name`, `id`, `uri`, `href`, `external_urls`, `followers`,
`images`, `type`). Content is synthetic. The second one has a `null`
`display_name`, which Spotify sends for accounts that never set one. The
fixtures carry no `email`, `country` or `product`: those fields need the
`user-read-email` and `user-read-private` scopes, which Elepe does not
request, and the adapter reads only `display_name` and `id`. That `GET /me`
answers with only those scopes (expected, since both are public profile
fields) is an **assumption**, not a recording: confirm it against a real
account at G3.
