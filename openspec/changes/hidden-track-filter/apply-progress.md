# Apply progress: hidden-track-filter

Mode: Strict TDD. Runner: `cargo test --workspace && pnpm -C ui test`. Branch `feat/hidden-track-filter-1`, base `main`.

## Batch 1: Phase 1 / slice 1 (PR 1), tasks 1.1 to 1.11 complete

Phase 2, 3 and 4 are not started.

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
