# Apply progress: hidden-track-filter

Mode: Strict TDD. Runner: `cargo test --workspace && pnpm -C ui test`. Slice 1 on branch `feat/hidden-track-filter-1` (base `main`); slice 2 on `feat/hidden-track-filter-2` (cut from `3fd29f2`).

## Batch 1: Phase 1 / slice 1 (PR 1), tasks 1.1 to 1.11 complete

Phase 3 and 4 are not started (3.1 is an orchestrator live probe, 3.2 is a USER task).

### Completed tasks

- [x] 1.1 Helpers `serve_albums` (mirrors whole inline lists as `market=from_token` track answers), `serve_albums_only`, `serve_tracks`. Baseline on today's code: `cargo test -p elepe-spotify --test library` 14 passed, 0 failed.
- [x] 1.2 RED Rows 1 and 2 (`album_tracks_follows_every_page` with `market`; new `every_album_reads_its_own_track_list`).
- [x] 1.3 RED Rows 3 and 4 (`no_request_is_made_for_the_discs_alone` rewritten; new `a_throttled_track_read_fails_the_page`).
- [x] 1.4 RED existing tests moved to the per-album path (`pages_through_the_whole_library_with_an_offset_cursor`, `fetches_the_tracks_when_the_page_has_none_inline`, `waits_out_a_short_retry_after_and_still_returns_the_page`).
- [x] 1.5 RED observed, see evidence below.
- [x] 1.6 GREEN in `crates/elepe-spotify/src/library.rs`: `MARKET`, `ApiAlbum.tracks` and `TrackPage.total` removed, `is_complete()` and its unit test removed, `page()` takes an `ApiRequest`, `album_tracks` sends `market=from_token` on every page, `complete()` always calls `album_tracks`, module docs updated.
- [x] 1.7 Unchanged call sites green through the mirrored track answers (list below).
- [x] 1.8 Fixtures README, Library section.
- [x] 1.9 Slice gate, results below.
- [x] 1.10 Size checkpoint: 154 additions + 53 deletions = 207 authored lines against `main`, `openspec/` excluded (planned about 180; under the 400 budget).
- [x] 1.11 Single work-unit commit `c39d967`.

### TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 1.1 | `crates/elepe-spotify/tests/library.rs` | Integration (wiremock) | 14/14 before, 14/14 after helpers | N/A (test support, no behavior) | 14 passed | N/A (helpers) | Clean |
| 1.2 | same | Integration | 14/14 | Written; 2 fail as expected | 16/16 after 1.6 | Rows 1 and 2 cover market on every page and inline ignored | Clean |
| 1.3 | same | Integration | 14/14 | Written; 2 fail as expected | 16/16 after 1.6 | Row 3 (count, paths, no market on page) and Row 4 (429 fails the page) | Clean |
| 1.4 | same | Integration | 14/14 | Edited; 3 fail as expected | 16/16 after 1.6 | Existing paging, bare album and retry tests exercise the per-album path | Clean |
| 1.6 | `crates/elepe-spotify/src/library.rs` | Integration + unit | 16 tests RED | 7 failures observed | 16/16 library, 44/44 unit | Covered by Rows 1 to 4 | Dead code (`is_complete`, `total`) removed |

### RED observed (task 1.5), `cargo test -p elepe-spotify --test library`

9 passed, 7 failed. Failures and cause:

- `album_tracks_follows_every_page`: both mocks matched 0 requests; today no `market` is sent (wiremock answered 404).
- `fetches_the_tracks_when_the_page_has_none_inline` and `pages_through_the_whole_library_with_an_offset_cursor`: `Error: PortError { kind: NotFound }` (no `market`, so the market-matching mock gives 404).
- `every_album_reads_its_own_track_list`: left `["a", "b", "c"]`, right `["a", "c"]` (the whole inline list is used today).
- `no_request_is_made_for_the_discs_alone`: left `["/v1/me/albums"]`, right 3 paths (no track request today).
- `a_throttled_track_read_fails_the_page`: `unwrap_err()` on an `Ok` page (no track request for `alb1` today).
- `waits_out_a_short_retry_after_and_still_returns_the_page`: left 2, right 4.

The 9 untouched tests stayed green, as expected (including `a_long_retry_after_is_reported_and_no_request_is_made_meanwhile`, `failures_keep_their_kind_and_never_echo_the_body`, `rejects_a_cursor_it_did_not_issue`).

### GREEN and gate results

- `cargo test -p elepe-spotify --test library`: 16 passed, 0 failed.
- `cargo test -p elepe-spotify`: unit 44 passed (1 ignored: OS keyring), plus auth 20, history 5, http 19, library 16, playback 51, and the remaining test binaries, all passing.
- `cargo fmt --all --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo build --workspace --examples`: builds (`shelf.rs` and `side.rs` unchanged and compile).
- `cargo test --workspace`: 810 passed, 0 failed, 1 ignored.
- `pnpm -C ui lint`: clean. `pnpm -C ui typecheck`: clean. `pnpm -C ui test`: 4592 passed, 4 skipped (nothing under `ui/` was touched; run for completeness).

### 1.7 evidence: delta scenario "An album with nothing hidden is unchanged"

Green through the mirrored track answers, no edit: `maps_an_album_with_durations_and_play_order`, `prefers_the_cover_closest_to_300_pixels`, `orders_tracks_by_disc_then_number_whatever_the_api_order` (the shuffled list is now served by `albums/mix/tracks`), `tracks_keep_their_disc_number`, `a_missing_number_is_unknown`, `tolerates_missing_fields_and_skips_what_cannot_be_used` (the album without an id is skipped before any track request).

### Work Unit Evidence

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-spotify --test library`: 16 passed, 0 failed |
| Runtime harness | wiremock tests in `crates/elepe-spotify/tests/library.rs`; every helper matches `market=from_token`; request count, paths and absence of `market` on `me/albums` asserted from `received_requests()`. No live run (none in this slice) |
| Rollback boundary | `crates/elepe-spotify/src/library.rs`, `crates/elepe-spotify/tests/library.rs`, `crates/elepe-spotify/tests/fixtures/README.md`; revert restores the inline lists, no migration |

### Deviations and notes

- None from the design. Test-side note: `fetches_the_tracks_when_the_page_has_none_inline` lost its `.expect(1)` when its mock moved to `serve_tracks` (the task says it goes through the helper); the test still fails on a missing or misdirected track request through the market-matching 404.
- The `me/albums` request is byte-for-byte unchanged (`limit`, `offset`); Row 3 pins that it carries exactly 2 query parameters and no `market`.
- Stored tracks are identical to today's for an album with nothing hidden; slice 1 adds one request per album per refresh.
- Next: Phase 2 (slice 2, branch `feat/hidden-track-filter-2` cut from this branch's tip).

## Batch 2: Phase 2 / slice 2 (PR 2), tasks 2.1 to 2.15 complete

Branch `feat/hidden-track-filter-2`, base commit `3fd29f2` (tip of slice 1; PR 1 not yet merged when this batch ran). Phase 3 and 4 are not started.

### Completed tasks

- [x] 2.1 Branch cut from `3fd29f2`. Safety net on that base: `cargo test -p elepe-spotify` unit 44 passed (1 ignored), `--test library` 16 passed, `cargo test -p elepe-store --test shelf` 11 passed.
- [x] 2.2 RED Row 5 `the_drop_rule_follows_what_spotify_states`: 13 cases, each `ApiTrack` built with `serde_json::from_value` (all 8 rows of the Decision 4 table, with `null`, `{}` and a bare string both with `is_playable` absent and `true`).
- [x] 2.3 RED Row 6 `left_out_tracks_are_counted_and_the_rest_keep_their_order` (hidden in the middle, a `null` entry and a URI-less entry; count 1). Triangulation added: `a_left_out_track_does_not_decide_whether_the_rest_are_ordered` (the hidden track states no numbers; the kept ones are still sorted).
- [x] 2.4 RED Row 7 `a_track_the_listener_cannot_play_is_left_out` plus new fixture `crates/elepe-spotify/tests/fixtures/album_tracks_hidden.json` (4 tracks, the second hidden with `restrictions.reason="market"`). The inline list uses other URIs (`inline:N`), so the album's own read provably decides; `album_tracks` alone gives the same; `pack` places indexes `[0, 1, 2]` on sides and the hidden URI on none; the same answer with track 2 flipped to playable (and its `restrictions` removed) gives all 4 tracks (second `MockServer` inside the same test).
- [x] 2.5 RED Row 8 `an_album_with_every_track_hidden_stays_with_no_tracks` (the album is in the page, `id` asserted, 0 tracks).
- [x] 2.6 Row 9 `an_album_with_no_tracks_round_trips` in `crates/elepe-store/tests/shelf.rs`: a pin of existing behavior, green on first run and not a RED, as the task says. `upsert` then `get` and `list`: empty list, `total_tracks` 0.
- [x] 2.7 RED observed, see below.
- [x] 2.8 GREEN in `crates/elepe-spotify/src/library.rs`: `ApiTrack.is_playable` and `restrictions` (raw JSON), `listener_can_play` as Decision 4, `playable()` renamed `in_play_order()` returning `(Vec<Track>, usize)`, `debug!` in `album_tracks`, module docs.
- [x] 2.9 Checked by reading: the only new log line is `debug!(album = %album_id, left_out, "left out tracks the listener cannot play")`, emitted only when `left_out > 0`; it carries the album id and the count and nothing else (no title, artist or URI). No `info!` or `warn!` was added.
- [x] 2.10 Port docs in `crates/elepe-core/src/ports/library.rs` (doc comments only; `AlbumSummary::total_tracks` too).
- [x] 2.11 Fixtures README: `album_tracks_hidden.json` follows the live hidden-track shape of 2026-12-18 with synthetic content.
- [x] 2.12 `docs/v2-ideas.md`: new section "Hidden tracks, beyond leaving them out" with the three deferred ideas (greyed hidden tracks, "the needle did not land" fault, a fresh track read on load). The 3 off-side drops are not added as a goal.
- [x] 2.13 Slice gate, results below.
- [x] 2.14 Size checkpoint: 344 additions + 26 deletions = 370 authored lines against `3fd29f2` (the slice 1 tip, so slice 2 only), `openspec/` excluded; includes the 44-line fixture and all tests and docs. Planned about 250 to 260; 1.4x. Under the 400 budget, so no split was needed.
- [x] 2.15 Two commits: `bad765c` `feat(spotify): leave out the tracks the listener cannot play` (tasks 2.2 to 2.9, 2.6, 2.11) and `ac0ead5` `docs: record the hidden-track follow-ups and the port contract` (2.10, 2.12).

### TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 2.2 | `crates/elepe-spotify/src/library.rs` | Unit | 44/44 before | Written; compile error (`listener_can_play` missing) | 47/47 after 2.8 | 13 cases cover all 8 table rows incl. the 3 contentless shapes with both `is_playable` states | Clean |
| 2.3 | same | Unit | 44/44 | Written; compile error (`in_play_order` missing) | 47/47 | Second test: a hidden track without numbers does not stop the sort | `in_play_order` rewritten from a side-effecting `filter` to a plain loop, still green |
| 2.4 | `crates/elepe-spotify/tests/library.rs` | Integration (wiremock) | 16/16 | Written; failed: left 4 URIs, right 3 | 18/18 | Hidden, flipped-to-playable and inline-differs cases in one test | Clean |
| 2.5 | same | Integration | 16/16 | Written; failed: `assertion failed: tracks.is_empty()` | 18/18 | Pairs with Row 7 (non-empty result) | Assertion changed to `len() == 0` for clippy `assert_is_empty` |
| 2.6 | `crates/elepe-store/tests/shelf.rs` | Integration | 11/11 | N/A: pin of existing behavior, expected green | 12/12 | Single (`get` and `list`) | Clean |
| 2.8 | `library.rs` (src) | Unit + integration | RED recorded above | 3 unit compile errors; 2 wiremock failures | 47 unit, 18 library | Covered by Rows 5 to 8 | Clean |

### RED observed (task 2.7)

- `cargo test -p elepe-spotify --lib`: 3 compile errors: `cannot find function listener_can_play` (Row 5), `cannot find function in_play_order` (Row 6, twice).
- `cargo test -p elepe-spotify --test library` (with the lib not yet changed): 17 passed, 2 failed. `a_track_the_listener_cannot_play_is_left_out`: left `[hid1, hid2, hid3, hid4]`, right `[hid1, hid3, hid4]`. `an_album_with_every_track_hidden_stays_with_no_tracks`: `assertion failed: shelf.items[0].tracks.is_empty()`.
- `cargo test -p elepe-store --test shelf`: Row 9 `an_album_with_no_tracks_round_trips` green on first run (12 passed), as planned.
- A separate flipped-answer test written first passed at RED (nothing filters yet), so it was merged into Row 7 where its pair (the hidden answer) is red, instead of standing as a trivially green test.

### GREEN and gate results

- `cargo test -p elepe-spotify --lib --test library`: 47 passed, 1 ignored (OS keyring); 18 passed.
- `cargo test -p elepe-store --test shelf`: 12 passed.
- `cargo fmt --all --check`: clean (after `cargo fmt --all`, which rewrapped three lines in the new code).
- `cargo clippy --workspace --all-targets -- -D warnings`: clean (one `assert_is_empty` fixed).
- `cargo build --workspace --examples`: builds.
- `cargo test --workspace`: 816 passed, 0 failed, 1 ignored (slice 1 was 810; +6 new tests: 3 unit, 2 wiremock, 1 store).
- Existing tests green with no edits: `commands::shelf::tests::a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served`, `shelf::tests::a_failed_page_leaves_the_cached_shelf_untouched`, `updating_an_album_replaces_its_details_and_track_list`, and `turntable::tests::commands::loading_needs_tracks_and_a_matching_plan` (the refused load of an album with no tracks, `DomainError::EmptyAlbum`; green inside the 816).
- `pnpm -C ui lint`: clean. `pnpm -C ui typecheck`: clean. `pnpm -C ui test`: 4592 passed, 4 skipped. One earlier run, started while cargo was also running, timed out once in `scripts/art/sheets/index.test.ts > renderSheets > renders every registered sheet by name, in the palette` (5000 ms limit; nothing under `ui/` is touched); that file passes alone (4 tests) and the full suite passed clean on rerun.

### Work Unit Evidence

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-spotify`: unit 47 passed (1 ignored), `--test library` 18 passed; `cargo test -p elepe-store --test shelf`: 12 passed |
| Runtime harness | wiremock tests in `crates/elepe-spotify/tests/library.rs` (hidden track, all-hidden album, `pack` on the stored tracks); no live Spotify request, no `side` example run. The live probe (3.1) and the USER check (3.2) are not part of this batch |
| Rollback boundary | `crates/elepe-spotify/src/library.rs` rule and tests, `album_tracks_hidden.json`, port docs, `docs/v2-ideas.md`, the store pin; reverting `bad765c` and `ac0ead5` restores slice 1 behavior (hidden tracks kept, per-album read stays) |

### Deviations and notes

- None from the design. The `restrictions` handling is the approved D6 refinement (a stated `reason` of any value drops; no reason keeps).
- Test-side: the "unhide" scenario is a second server inside Row 7's test rather than a separate test (see the RED note above). The task list said one test, so this matches it.
- Next: Phase 3 (3.1 orchestrator probe, then 3.2 USER). Not started.

## 3.1 L4 full-shelf probe (orchestrator, 2026-12-19)

Run with the maintainer's OK on main `17f21f6` (PRs #84 and #85 merged), through a throwaway uncommitted example (deleted afterwards) that called `SpotifyLibrary::saved_albums` with `elepe_spotify` debug logs. No `play`, `pause` or `transfer`; no token printed. Compared read-only with the cached shelf in `elepe.db`.

- (d) 40 requests (1 `me/albums` page, 39 album track reads), all 200, no 429, no retry; 18.4 s.
- (a) The four known hidden tracks are absent: *Me Muevo Con Dios* #10 and #22 (logged `left_out=2`), *LYKE MIIKE* #20 (`left_out=1`), *Happier Than Ever* #10 (`left_out=1`).
- (b) 33 albums are identical to the cache (count, URIs, order). 3 more albums lost tracks, which was a surprise and went back to the maintainer: *5202* #11 (1), *BUENAS NOCHES* #2, #4, #10, #14 (4), *BALLIN DE VERDAD* #6 and #13 (2). The maintainer confirmed all 7 are hidden in their Spotify. In every changed album the kept tracks keep the cached order and URIs.
- (c) No album would have 0 tracks. No URI differs from the cache.

The all-hidden album case stays covered by the wiremock test only; 3.2 (d) is the optional live check for it.
