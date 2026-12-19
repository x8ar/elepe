# Design: A hidden track stays off the record (hidden-track-filter)

## Technical Approach

Option (a) of the exploration, as approved in the proposal (D1 to D6, option (a) each): the Spotify adapter decides which tracks the listener can play, before anything reaches the core.

- **Adapter (`elepe-spotify/src/library.rs`)**. `saved_albums` keeps reading `GET me/albums` exactly as today, but it no longer uses the inline track lists. Every album gets its tracks from `album_tracks`, which pages `GET albums/{id}/tracks?market=from_token` and sends `market` on every page. Each track is parsed with two more optional fields (`is_playable`, `restrictions`), and a track the listener cannot play (D6) is left out. The remaining tracks keep their order rule and the URI Spotify returned. A `debug!` line records how many tracks of an album were left out.
- **Core (`elepe-core`)**. Doc comments of `LibraryPort` and `AlbumSummary::total_tracks` only. `sync_shelf`, packing, the turntable and the landing check are unchanged: `Album::tracks` keeps its one meaning (the tracks in play order) and now holds only playable tracks.
- **Store (`elepe-store`)**. No code change. `write_album` already replaces an album's tracks wholesale and writes `total_tracks` from `album.tracks.len()`. One pinning test for an album with no tracks (D3).
- **No change** to the schema, migrations, IPC, ts-rs bindings, UI or the turntable.

Live facts this design rests on (`exploration.md`, section 10): the inline tracks of `me/albums` never show a hidden track, with or without `market` (L2, L7); `albums/{id}/tracks?market=from_token` returns a hidden track as `is_playable=false` with `restrictions.reason="market"` and the same URI (L7); without `market`, `is_playable` is absent but `restrictions` is still present (L7); `market=from_token` works with the current 5 scopes (L5).

Spec: the spec phase adds to `album-shelf` the requirement **"Tracks the listener cannot play"** (a track the provider reports as not playable for the listener, hidden or restricted, is not on the shelf's track list, so it is never pressed on a side or sent; a track whose playability is not stated is kept; order and URIs of the rest are unchanged), and checks the "Local cache" scenario "The first refresh fills the disc numbers" (see Decision 9). `side-packing` and `turntable-playback` get no delta.

## Architecture Decisions

### Decision 1: Every album reads its own track list; the inline tracks are ignored, with no fallback

**Choice**: `complete()` always calls `self.album_tracks(&id)`. `ApiAlbum` loses its `tracks` field, so serde skips the inline list without parsing it. `is_complete()` and `TrackPage::total` go away (nothing reads them any more).
**Alternatives considered**:
1. Use the inline tracks as a fallback when the per-album read fails.
2. Use the inline tracks and fetch only albums that look affected.
3. Use the inline tracks for the list and the per-album answer only for its playability flags (merge by URI).
**Rationale**: The inline list cannot show a hide: all 4 maintainer-hidden tracks look normal inline, with or without `market`, and none of the 570 inline tracks carries `restrictions` (L7). So (2) is impossible, and (3) buys nothing: the per-album answer already carries every field the shelf stores (URI, title, duration, disc and track number), and merging two lists adds a mismatch case to handle. (1) would silently put hidden tracks back on the record exactly when Spotify is throttling, and would make one sync write a mix of filtered and unfiltered albums, which breaks the all-or-nothing reading of D5. A failed track read fails the page, as a failed read of a long album does today. Ignoring the inline list also makes the page parse more forgiving: a malformed inline `tracks` object can no longer fail a page.
**Cost**: one request per album per refresh (D5). The album id check in `album_tracks` (ASCII alphanumeric) now applies to every album, not only to long ones; Spotify ids are base62, so a real id always passes.

### Decision 2: `market=from_token` on `albums/{id}/tracks` only

**Choice**: `album_tracks` adds `market=from_token` to every page request. The `me/albums` request is byte-for-byte what it is today (`limit`, `offset`).
**Alternatives considered**: Send `market` on both endpoints (the exploration's first recommendation).
**Rationale**: With the inline tracks ignored, `market` on `me/albums` has no reader. It is not free either: the Spotify reference says that with a market "only content that is available in that market will be returned", so it could in principle hide a saved album from the shelf, which D3 rejects ("removing it would make the shelf disagree with Spotify"). L2 saw no difference on this shelf, but nothing is gained by taking the risk. A test pins that `me/albums` carries no `market`, so a later change has to decide it on purpose.

### Decision 3: Parse shape: `is_playable: Option<bool>` and `restrictions: Option<serde_json::Value>`

**Choice**:

```rust
#[derive(Deserialize)]
struct ApiTrack {
    uri: Option<String>,
    #[serde(default)]
    name: String,
    duration_ms: Option<u32>,
    disc_number: Option<u32>,
    track_number: Option<u32>,
    /// Only sent when the request names a market.
    is_playable: Option<bool>,
    /// Kept as raw JSON so that no shape of it can fail the page; only a
    /// stated `reason` counts (see `listener_can_play`).
    restrictions: Option<serde_json::Value>,
}
```

**Alternatives considered**:
1. `restrictions: Option<ApiRestrictions { reason: Option<String> }>`.
2. `restrictions: Option<serde::de::IgnoredAny>` (presence only).
3. A `reason` enum (`Market`, `Product`, `Explicit`).
**Rationale**: Spotify says "additional reasons may be added in the future", and it has changed field shapes without notice in 2026 (`linked_from`, `country`). (3) would fail or mis-sort on a new reason. (1) fails the whole page if `restrictions` ever arrives as something other than an object. (2) is forgiving to parse, but it cannot tell `{"reason": "market"}` from `{}`, see Decision 4. `serde_json::Value` is already a dependency of the crate (`client.rs`) and accepts any shape. `is_playable` stays a typed `Option<bool>`, like the other typed fields (`Option<u32>`): a documented boolean changing type is far less likely, and the existing parse already accepts that risk for numbers. A missing field is `None` for both, so a track without them is kept.

### Decision 4: The drop rule (D6) lives in one pure function

**Choice**:

```rust
/// Whether Spotify lets the listener play this track (D6). A track is left
/// out when Spotify says it is not playable, or when it states a restriction,
/// whatever the reason, known or not. A track that states neither is kept.
fn listener_can_play(track: &ApiTrack) -> bool {
    let restricted = track
        .restrictions
        .as_ref()
        .and_then(|r| r.get("reason"))
        .is_some_and(|reason| !reason.is_null());
    track.is_playable != Some(false) && !restricted
}
```

| `is_playable` | `restrictions` | Kept? | Seen live |
|---|---|---|---|
| `false` | absent | no | no (rule) |
| `false` | `{"reason": "market"}` | no | yes, hidden track with `market` (L7) |
| absent | `{"reason": "market"}` | no | yes, hidden track without `market` (L7) |
| absent | `{"reason": "something_new"}` | no | no (unknown reasons drop) |
| `true` | `{"reason": "explicit"}` | no | no (D6 (a), pinned) |
| `true` | absent | yes | yes, every other track (L7) |
| absent | absent | yes | yes, every track without `market` and no hide |
| absent or `true` | `null`, `{}`, a non-object | yes | no (a contentless restriction states nothing) |

**Alternatives considered**: D6 (b), `is_playable` decides when present; treating any non-null `restrictions` value as a restriction.
**Rationale**: D6 (a) was approved; the only row where (a) and (b) differ (`true` with a reason) was never observed, and (a) is the cautious side: sending a restricted track is today's silent failure. The refinement here is what "restrictions is present" means. Spotify documents the object by its `reason`, and every restriction seen live carries one. Treating `{}` or a bare string as a restriction would mean a shape change could empty every album at once, which contradicts the proposal's risk mitigation ("missing fields keep the track; the worst case is today's behavior, not a lost track"). A stated reason of any value, known or unknown, still drops the track, so unknown reasons are handled safely. A unit test pins every row of the table.

### Decision 5: `playable()` becomes `in_play_order()` and reports what it left out

**Choice**:

```rust
/// The tracks the listener can play, in play order, and how many were left
/// out because Spotify says the listener cannot play them. An entry without a
/// URI cannot be used and is skipped without being counted. When every kept
/// track states its disc and number the list is ordered by them; otherwise
/// the API order is trusted.
fn in_play_order(items: Vec<Option<ApiTrack>>) -> (Vec<Track>, usize)
```

Order of the steps: drop `null` entries, drop entries without a URI (as today, not counted), drop and count `!listener_can_play`, then apply the existing ordering rule to the kept tracks.
**Alternatives considered**: Keep the name `playable()`; filter in a separate pass in `album_tracks`; a small result struct instead of a tuple.
**Rationale**: The old name already claimed "playable" while only dropping URI-less entries; now that playability has a precise meaning, the name says what the function returns. Filtering before the ordering check is consistent with how URI-less entries are handled today: a left-out track does not decide whether the rest are sorted. A private function with one caller does not need a named struct; the doc comment names both parts.

### Decision 6: URIs are stored as Spotify returns them for the market

**Choice**: `Track::uri` is the `uri` of the `market=from_token` answer, unchanged.
**Rationale**: It is the URI the player reports for that market, so the side's `uris` and the landing check's on-side test agree. L7 saw the same URI with and without `market`; `linked_from` was removed in February 2026, so the original URI of a relinked track is not obtainable anyway.

### Decision 7: One `debug!` line per album with left-out tracks

**Choice**: In `album_tracks`, after paging:

```rust
let (tracks, left_out) = in_play_order(items);
if left_out > 0 {
    debug!(album = %album_id, left_out, "left out tracks the listener cannot play");
}
Ok(tracks)
```

**Alternatives considered**: `info!`; logging each dropped track; logging the reason.
**Rationale**: The proposal asks for a debug log of the count only. No track title, artist or URI is logged. The album id is already in the debug log of every request (`client.rs` logs `path = albums/{id}/tracks` at `debug!`), so it adds no new data. `album_tracks` is the one place every track list passes through, so the count is logged once per album, for both port methods.

### Decision 8: Request volume and order stay those of today's limiter, and the sync stays all-or-nothing (D5)

**Choice**: No change to `http/limiter.rs` or `http/client.rs`. Requests remain sequential: one `me/albums` page, then each album of that page in page order, each album's pages in offset order, all at `Priority::Background` (the `ApiRequest` default).
**Behavior, from the code**:
- The bucket holds 10 tokens with 2 reserved for interactive calls and refills 2 per second, so a refresh of 39 albums (40 requests) sends 8 at once and the rest at 2 per second: about 16 s. Interactive calls (play, volume, state) keep their 2-token reserve, so the turntable stays responsive.
- A 429 with `Retry-After` up to `max_wait` (30 s) blocks the limiter for that long and the same request is retried, up to `max_retries` (3).
- A 429 with `Retry-After` over 30 s, or a fourth 429, returns `RateLimited` from that track read. `saved_albums` returns the error (no partial page), and `sync_shelf` fetches every page before touching the store, so the cached shelf stays exactly as it was and the next refresh tries again. This is D5 (a).
- The limiter block is global, so a long `Retry-After` also refuses interactive calls until it passes. That is today's behavior and matches Spotify's per-app throttle; a longer refresh only makes it more likely. Recorded as a risk.
**Alternatives considered**: Concurrent per-album reads; keeping an album's cached tracks when its read is throttled (D5 (b)).
**Rationale**: Concurrency would not be faster: the limiter paces every request anyway, and it would make request order non-deterministic in tests. D5 (b) changes the core sync and was deferred by the maintainer.

### Decision 9: The "Local cache" line still holds, with a narrower reading

**Choice**: The scenario line "no request is made for the disc numbers alone: the refresh's own answers carry them" stays true: the disc numbers come from the track read each album now gets for its playability, and no request exists only to fetch them. Suggested wording for the spec phase, if it rewords: "no request is made for the disc numbers alone: the refresh's own answers (the saved-albums pages and each album's track list) carry them". The test `no_request_is_made_for_the_discs_alone` is rewritten to count exactly one `me/albums` request plus one track request per album, and to check that `me/albums` carries no `market`.
**Rationale**: The spec phase owns the wording; the test pins the request count either way.

### Decision 10: elepe-core stays pure; only doc comments change

**Choice**: `LibraryPort::saved_albums` and `album_tracks` document that the tracks are the ones the listener can play, in play order; a track the provider reports the listener cannot play is left out, and one whose playability is not stated is kept. `AlbumSummary::total_tracks` documents that it counts those tracks.
**Rationale**: Hiding is a provider fact, so the provider adapter decides it. The core keeps no Spotify field, no market and no new type; hexagonal boundaries are unchanged (`openspec/config.yaml`, rules.design).

## Data Flow

```
sync_shelf (core)
   │  saved_albums(cursor)
   ▼
SpotifyLibrary::saved_albums
   │  GET me/albums?limit=50&offset=N            (no market; inline tracks ignored)
   │
   │  for each album of the page, in order (sequential, Background priority):
   │     complete(album)
   │       └─ album_tracks(id)
   │            │  GET albums/{id}/tracks?market=from_token&limit=50&offset=0
   │            │  GET albums/{id}/tracks?market=from_token&limit=50&offset=50 ... (while `next`)
   │            ▼
   │          in_play_order(items)
   │            ├─ skip null and URI-less entries
   │            ├─ leave out !listener_can_play (count)  ── debug! left_out (count only)
   │            └─ order by (disc, number) when every kept track has both
   ▼
Page<Album>  (tracks: only what the listener can play)
   │
   ▼
sync_shelf: all pages fetched first ──▶ repo.upsert (write_album replaces tracks,
                                         total_tracks = tracks.len())
                                    ──▶ repo.retain_only
   any error before this point: the cached shelf is untouched (D5)
```

Downstream, unchanged: `pack(&album.tracks)` presses the shorter list; `SideLayout` builds `uris` from it; an album with no tracks packs to no sides and `Load` refuses it with `DomainError::EmptyAlbum` (`NOTHING_TO_PLAY`, "That record has nothing to play.", D3). A record on the platter keeps the sides it was pressed with across a refresh (D4).

## File Changes

| File | Action | Description |
|---|---|---|
| `crates/elepe-spotify/src/library.rs` | Modify | Module docs (per-album read, why inline is ignored, the drop rule, forgiving parse). `ApiAlbum` drops `tracks`; `TrackPage` drops `total`; `ApiTrack` gains `is_playable` and `restrictions`. `listener_can_play()` (new). `playable()` renamed `in_play_order()`, returns the left-out count. `is_complete()` removed. `page()` takes an `ApiRequest` so `album_tracks` can add `market`. `complete()` always calls `album_tracks`. `album_tracks` sends `market=from_token` and logs the count. Unit tests: the `is_complete` test is removed; rule table and order/count tests are added |
| `crates/elepe-spotify/tests/library.rs` | Modify | Helpers `serve_albums` (now also serves each whole inline list as that album's track answer), `serve_albums_only`, `serve_tracks`. Existing tests updated (see Testing). New tests for market, inline ignored, throttled track read, hidden tracks, all hidden |
| `crates/elepe-spotify/tests/fixtures/album_tracks_hidden.json` | Create | One page of `albums/{id}/tracks?market=from_token` in the L7 shape, synthetic content, trimmed to the fields the adapter reads: 4 tracks, the second `is_playable=false` with `restrictions.reason="market"`, the others `is_playable=true` |
| `crates/elepe-spotify/tests/fixtures/README.md` | Modify | Library section: every album is read through `albums/{id}/tracks` with `market=from_token`; the inline lists of the page fixtures double as track answers; the new fixture follows the live hidden-track shape of 2026-12-18 with synthetic content |
| `crates/elepe-core/src/ports/library.rs` | Modify | Doc comments only (Decision 10) |
| `crates/elepe-store/tests/shelf.rs` | Modify | One pinning test: an album with no tracks round-trips and lists with `total_tracks` 0 (D3) |
| `docs/v2-ideas.md` | Modify | Greyed hidden tracks (option b), the "needle did not land" fault, a fresh track read when a record is loaded |
| `openspec/changes/hidden-track-filter/specs/album-shelf/spec.md` | Create (spec phase) | Delta spec; not written by this phase |
| `crates/elepe-core/src/shelf.rs`, packing, turntable, `crates/elepe-store/src/shelf_repo.rs`, `src-tauri`, `ui` | Unchanged | |
| `crates/elepe-spotify/examples/shelf.rs`, `src-tauri/examples/side.rs` | Unchanged | Each `saved_albums` call now makes one more request per album |

## Interfaces / Contracts

No public interface changes. Private adapter signatures:

```rust
// crates/elepe-spotify/src/library.rs
const MARKET: &str = "from_token";

fn listener_can_play(track: &ApiTrack) -> bool;
fn in_play_order(items: Vec<Option<ApiTrack>>) -> (Vec<Track>, usize);

impl SpotifyLibrary {
    /// One page of `request`, `PAGE_SIZE` items from `offset`.
    async fn page<T: DeserializeOwned>(&self, request: ApiRequest, offset: usize) -> PortResult<T>;
    async fn complete(&self, album: ApiAlbum) -> PortResult<Option<Album>>; // always album_tracks
}

// saved_albums:  self.page(ApiRequest::get("me/albums"), offset)
// album_tracks:  self.page(ApiRequest::get(&path).query("market", MARKET), offset)
```

```rust
// crates/elepe-core/src/ports/library.rs (doc comments only)
/// Lists saved albums with the tracks the listener can play, in play order,
/// one page at a time. Providers that return tracks separately are completed
/// by the adapter, so a page never carries a partial album. A track the
/// provider reports the listener cannot play (hidden by the listener, or
/// restricted in their market) is left out; one whose playability is not
/// stated is kept.
async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<Album>>;

/// Lists the album's tracks the listener can play, in play order.
async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>>;
```

## Testing Strategy

Strict TDD (`cargo test --workspace && pnpm -C ui test`). Rows are written red first, in this order, inside their slice. `pnpm -C ui test` is unaffected and must stay green.

### Slice 1: every album reads its own track list for the listener's market

| # | Test | Red because | Approach |
|---|---|---|---|
| 1 | `album_tracks_follows_every_page` gains `query_param("market", "from_token")` on both page mocks (each `.expect(1)`) | no `market` is sent; wiremock answers 404, so `NotFound` | edit, wiremock |
| 2 | `every_album_reads_its_own_track_list` (new): a page whose album has a whole inline list of 3 tracks, and a track answer of 2 of them; the album has the 2 | today the whole inline list is used | `serve_albums_only` plus `serve_tracks` |
| 3 | `no_request_is_made_for_the_discs_alone` (rewritten, name kept so the spec reference stays valid): `PAGE_1` gives exactly 3 requests (1 page, 2 albums), and the `me/albums` request has no `market` (from `server.received_requests()`) | today 1 request | edit |
| 4 | `a_throttled_track_read_fails_the_page` (new): `PAGE_1`, `albums/alb1/tracks` answers 429 with `Retry-After: 3600`; `saved_albums` returns `RateLimited`, no page (D5) | today no track request is made for `alb1` | wiremock |

Then the implementation, then the existing tests that now need a track answer:

- **Helper, least churn**: `serve_albums(server, offset, raw)` keeps its name and also mounts, for each album of `raw` whose inline `tracks` object is whole (`next` is null), that object as the album's `albums/{id}/tracks` answer, matched on `market=from_token`, `limit=50`, `offset=0`. A doc comment says why: live, the two lists agree for an album with nothing hidden (L2). `serve_albums_only` mounts the page alone, for tests that control the track answers. `serve_tracks(server, album_id, offset, raw)` mounts one track page with the same matchers.
- Because every helper matches `market=from_token`, a track request without it is a 404 and fails the test, so every album test enforces `market`.
- Unchanged call sites (now green through the mirrored answers): `maps_an_album_with_durations_and_play_order`, `prefers_the_cover_closest_to_300_pixels`, `orders_tracks_by_disc_then_number_whatever_the_api_order` (the shuffled list is now served by `albums/mix/tracks`, so the order rule is tested on the per-album path), `tracks_keep_their_disc_number`, `a_missing_number_is_unknown`, `tolerates_missing_fields_and_skips_what_cannot_be_used` (the album without an id is skipped before any track request).
- `pages_through_the_whole_library_with_an_offset_cursor`: the two `alb3` mocks become `serve_tracks` calls (they gain `market`); `PAGE_2`'s partial inline list is skipped by the helper.
- `fetches_the_tracks_when_the_page_has_none_inline`: its mock gains `market` (via `serve_tracks`).
- `waits_out_a_short_retry_after_and_still_returns_the_page`: request count 2 becomes 4.
- `a_long_retry_after_is_reported_and_no_request_is_made_meanwhile`, `failures_keep_their_kind_and_never_echo_the_body`, `rejects_a_cursor_it_did_not_issue`: unchanged (they fail on `me/albums`).
- Unit: `a_track_list_is_complete_only_when_nothing_is_left_to_fetch` is deleted with `is_complete`.

### Slice 2: a track the listener cannot play is left out

| # | Test | Red because | Approach |
|---|---|---|---|
| 5 | `the_drop_rule_follows_what_spotify_states` (unit): every row of the Decision 4 table, each `ApiTrack` built with `serde_json::from_value` from a JSON snippet, so the parse shape is tested too (unknown `reason`, `restrictions` as `null`, `{}` and a bare string all parse) | `is_playable`, `restrictions` and `listener_can_play` do not exist (compile red) | `#[test]` in `library.rs` |
| 6 | `left_out_tracks_are_counted_and_the_rest_keep_their_order` (unit): a hidden track in the middle and a URI-less entry; the count is 1, the kept order and URIs are unchanged | `in_play_order` does not exist | `#[test]` |
| 7 | `a_track_the_listener_cannot_play_is_left_out` (wiremock): an album whose inline list shows all 4 tracks as normal (the L7 shape) and whose track answer is `album_tracks_hidden.json`; the album has the 3 playable tracks, with their URIs, in order, and `album_tracks` alone gives the same | no filter | `serve_albums_only` plus `serve_tracks` |
| 8 | `an_album_with_every_track_hidden_stays_with_no_tracks` (wiremock): every track `is_playable=false`; the album is in the page with 0 tracks (D3) | no filter | inline `json!` track answer |
| 9 | `an_album_with_no_tracks_round_trips` (store): `upsert` then `get` and `list` give the album with an empty list and `total_tracks` 0 | expected green on first run: a pin of existing behavior that nothing else asserts, not a TDD red | `crates/elepe-store/tests/shelf.rs` |

Not added, because already covered: a shorter list packs to shorter sides (packing properties over any track list); a re-sync with fewer tracks replaces the stored list (`updating_an_album_replaces_its_details_and_track_list`); a failed page leaves the cached shelf untouched (`a_failed_page_leaves_the_cached_shelf_untouched` in `shelf.rs`); loading an album with no tracks is refused (`turntable/tests/commands.rs:142`). The `debug!` line is not asserted (the crate has no log-capture harness); it is checked by reading.

### USER live check (maintainer-owned; agents never tick it)

After a refresh on the release build: each track the maintainer has hidden (*Me Muevo Con Dios* #10 and #22, *LYKE MIIKE* #20, *Happier Than Ever* #10) is missing from its record, and a side that held one plays from the track before it straight to the one after it. GET-only plus one normal drop; the maintainer runs it.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification, or process-integration boundary. The only external effect is more `GET` requests of an existing type over the existing rate-limited, host-pinned client. No write reaches the listener's Spotify account.

## Migration / Rollout

No migration required. No schema, IPC or binding change. The first refresh after the update rewrites `album_tracks` and `total_tracks` of every album; until then the cached shelf shows the old lists, as after any change of the adapter.

### Size forecast (400-line review budget)

Authored changed lines (additions plus deletions), tests, fixtures and docs included. SDD artifacts under `openspec/changes/` are listed separately, as in earlier changes; the proposal counted the spec delta, so both totals are given.

| Slice | File | Lines |
|---|---|---|
| 1 | `library.rs` source: module docs, drop `ApiAlbum::tracks` and `TrackPage::total`, `page()` takes a request, `complete()` always reads, `market`, remove `is_complete` | about 40 |
| 1 | `library.rs` unit: remove the `is_complete` test | about 12 |
| 1 | `tests/library.rs`: three helpers, rows 1 to 4, `pages_through`, `fetches_the_tracks`, `waits_out` edits | about 120 |
| 1 | fixtures README | about 6 |
| | **Slice 1 total** | **about 180** |
| 2 | `library.rs` source: `ApiTrack` fields, `listener_can_play`, `in_play_order`, log, docs | about 45 |
| 2 | `library.rs` unit: rows 5 and 6 | about 65 |
| 2 | `tests/library.rs`: rows 7 and 8 | about 50 |
| 2 | `album_tracks_hidden.json` (trimmed) | about 45 |
| 2 | fixtures README | about 6 |
| 2 | `ports/library.rs` docs | about 8 |
| 2 | `elepe-store/tests/shelf.rs`: row 9 | about 15 |
| 2 | `docs/v2-ideas.md` | about 15 |
| | **Slice 2 total** | **about 250** (about 305 with the spec delta) |
| | **Single PR** | **about 430** (about 485 with the spec delta) |

The proposal estimated about 350; the difference is the helpers, the throttled-read test (D5 pinned at the adapter) and the full rule table. One PR would exceed the budget, so the recommendation is **two slices, stacked-to-main** (the chain strategy used for `side-start-reliability`):

- **Slice 1, `feat/hidden-track-filter-1`**: every album reads its own track list with `market=from_token`; inline lists ignored. Start: main. Finish: all gates green, the shelf holds exactly the tracks it holds today (L2: the lists agree), at one more request per album. Revertible alone.
- **Slice 2, `feat/hidden-track-filter-2`**, stacked on slice 1: the drop rule, the log, the docs and the spec delta. Finish: the success criteria of the proposal. Revertible alone (back to slice 1 behavior).

Delivery strategy is `ask-on-risk`; the tasks phase records the forecast guard lines and the maintainer confirms the split.

### Rollback

- Revert the PR (or both slices, in reverse order). No migration, IPC or binding to undo. The next refresh after the revert stores every track again, hidden ones included.
- Revert slice 2 alone: hidden tracks are kept again; the per-album read and its cost stay.
- The spec delta is reverted with slice 2.

### One-way doors

None. No stored shape changes (the next refresh rewrites the track lists wholesale), only `GET`s are added, listening history is keyed by album and side letter and is never rewritten, and the behavior commitment lives in the spec, where a later change (for example greyed hidden tracks) amends it.

## Open Questions

- [ ] Decision 4 refines D6's "restrictions is present" to "restrictions states a reason (any value)", so a contentless `restrictions` (`null`, `{}`, a bare value) keeps the track. Recommended, because a shape change must not empty every album. Non-blocking; the maintainer confirms at tasks.
- [ ] The spec phase decides whether the "Local cache" line needs the wording of Decision 9.
- [ ] Two slices or one PR with `size:exception`: decided at tasks (`ask-on-risk`). Recommended: two slices.
- [ ] Not seen live: an album whose every track is hidden (the full-shelf scan L4 was not run). How its sleeve and "0 tracks" count look in the crate is not checked by any test; the maintainer may cover it in the live check by hiding every track of a short album. Non-blocking.
