# Proposal: Elepé v1 Foundation (M1: turntable)

## Intent

Spotify encourages skipping. Elepé plays whole albums one side at a time, like a record player. M1 delivers that core loop and the hexagonal scaffold that M2/M3 build on.

## Scope

### In Scope
- Tauri v2 workspace: `elepe-core` (pure domain), adapter crates, TypeScript UI
- PKCE auth over `http://127.0.0.1:<port>`; refresh token in Credential Manager; configurable client ID
- Shelf of saved albums (`GET /me/albums`)
- Side packing (domain rule, confirmed by the user):
  - Nominal side limit: 22 min.
  - Albums that do not fit in two sides become a double LP (sides A–D, and so on).
  - A single track longer than a side occupies a side on its own.
  - Track order is never altered; sides are cut at the most balanced split point.
- Side playback via `PUT /me/player/play` with exact `uris`; local clock + polling
- Volume control: a fader on the deck that sets the active Spotify Connect device's volume (`PUT /me/player/volume`)
- Runout: pause at side end and wait for a flip. Skip only via a deliberate "lift the needle" gesture. No autoplay on open.
- Log of albums heard in full; recently-played polling with a persisted cursor
- SQLite persistence with embedded migrations; minimal retro frameless window
- Vocabulary: shelf, side, needle, runout. Never "playlist".

### Out of Scope
- Pressings, imports, Last.fm, LRCLIB, shuffle, crackle (M2/M3)
- Web Playback SDK (v2)
- Distribution (v2; maintainer decision 2026-12-11): installer bundles (MSI/NSIS), code signing, a release CI workflow, and moving the Spotify developer app out of development mode so listeners beyond the allow-listed users can sign in
- A simple equalizer, styled as the knobs on a turntable or amplifier (post-v1; idea from the design brief's Winamp reference). Note: an equalizer cannot be done over Spotify Connect, because the Web API exposes no equalizer; only volume is controllable, and it is in scope above.

## Capabilities

### New Capabilities
- `spotify-auth`: PKCE login, token refresh, secure storage
- `album-shelf`: listing and caching saved albums
- `side-packing`: splitting an album into sides
- `turntable-playback`: play side, clock, runout, needle lift, no autoplay
- `listening-history`: recently-played polling and full-album log
- `app-shell`: frameless retro window, vocabulary

### Modified Capabilities
None

## Approach

- Hexagonal. `PlaybackPort` (`playSide`, `pause`, `state`, events) keeps the later move to the Web Playback SDK out of the domain.
- Connect remote control of the official desktop client. Pause at runout because Spotify may keep playing after the `uris` end.
- Tests: `cargo test` + `proptest` (domain), wiremock contract fixtures, Vitest with IPC mocks, a few `tauri-driver` smoke tests. Turn on `strict_tdd` once the scaffold exists.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `crates/elepe-core` | New | Domain, ports |
| `crates/elepe-spotify` | New | Auth, Web API adapter |
| `crates/elepe-store` | New | SQLite adapter |
| `src-tauri/` | New | Shell, IPC commands |
| `ui/` | New | TypeScript UI |
| `openspec/config.yaml` | Modified | Test commands, `strict_tdd` |

## Delivery (800-line budget)

M1 will exceed the budget. Proposed chained slices:
1. Scaffold + `elepe-core` side packing + ports
2. Auth + Spotify HTTP client (rate limiting)
3. SQLite store + shelf
4. Turntable: playback, clock, runout, needle lift
5. History logging + retro window

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Playback continues after `uris` end | Med | Pause at runout |
| Transparent + always-on-top fails on Windows | Med | Test in slice 1; fall back to an opaque frameless window |
| Dev Mode quota unpublished | Med | Token bucket, `Retry-After`, adaptive polling |
| Recently-played capped at 50 | High | Frequent polling; M2 import fills gaps |
| Spotify API changes (twice in 2026) | Med | Contract fixtures isolate adapters |

## Rollback Plan

Greenfield work. Each slice is its own PR; revert it. Migrations are additive only. Deleting the local DB and the keyring entry resets the app.

## Dependencies

- Spotify Premium, a Dev Mode client ID, and the Spotify desktop client running

## Success Criteria

- [ ] Login survives a restart without exposing tokens to the webview
- [ ] A side plays exactly its tracks and pauses at runout
- [ ] Opening the app plays nothing
- [ ] Sides never exceed the length limit (property tests)
- [ ] Albums heard in full and recent plays persist

## Roadmap

- **M2**: history import, Graveyard pressings (immutable, ISRC dedup)
- **M3**: Last.fm mood vinyls, LRCLIB lyrics, shuffle, crackle
- **v2**: MusicBrainz, Web Playback SDK, distribution (installers, signing, release CI, Spotify app quota)
