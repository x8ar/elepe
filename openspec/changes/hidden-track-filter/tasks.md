# Tasks: A hidden track stays off the record (hidden-track-filter)

Inputs: `proposal.md` (decisions D1 to D6, approved 2026-12-18), `design.md` (Decisions 1 to 10, test rows 1 to 9, one-way doors: none), `specs/album-shelf/spec.md` (delta: one ADDED requirement and one MODIFIED scenario line), `exploration.md` (live facts L1 to L7). Strict TDD is on (`openspec/config.yaml`): inside every group the RED tasks come first and are observed failing, tests ship in the same commit as the code they cover, and a group ends in one work-unit commit. "Row N" refers to the numbered rows of the design's Testing Strategy tables.

Maintainer approvals since the design (2026-12-18): D1 to D6 as recommended; the design as written, including the D6 refinement (a `restrictions` value with no `reason`, such as `null`, `{}` or a bare string, keeps the track; any stated reason, known or unknown, drops it). Delivery: two slices, chain strategy `stacked-to-main` with merge commits, 400 changed-line budget per PR. The 3 off-side drops of the side-start-reliability live gate are an observation to watch, not a goal of this change.

Nothing in this change touches the schema, IPC, ts-rs bindings, UI, packing or the turntable. The delta spec is already written (commit `10e513f`); no task edits it. The archive phase merges it into `openspec/specs/album-shelf/spec.md`.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | about 440 authored lines in total (tests, fixture and docs included), in two slices: about 180 and about 260 |
| 400-line budget risk | Medium (Low for slice 1, Medium for slice 2) |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 every album reads its own track list (about 180) -> PR 2 the drop rule, docs and pins (about 260) |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main (maintainer, 2026-12-18) |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: Medium

The split and the chain strategy were confirmed by the maintainer on 2026-12-18, so nothing is left to ask before apply.

Notes on the estimate:

- The figure is the design's. A single PR would be about 430 (about 485 with the spec delta), so one PR would cross the budget. Earlier changes in this repo landed at 1.5x to 2x their plan (`side-start-reliability`: 2.2x). Slice 2 at 1.5x would reach about 390, so it has a size checkpoint with a named split point. The budget constrains slicing, never the code: no tests, comments or docs are trimmed to fit.
- SDD artifacts under `openspec/changes/` (proposal, spec, design, this file) are excluded from the authored count, as in earlier changes. They are already committed on the slice 1 branch.
- Slice 1 ships behavior that is invisible to the listener: the shelf holds exactly the tracks it holds today (L2: the two lists agree when nothing is hidden), at one more request per album per refresh. Slice 2 is the only slice that changes what is stored.
- The one-request-per-album cost is the approved D5 (a): about 40 requests and about 16 s for the 39-album shelf, all at background priority.

Slice boundaries (each builds, passes all gates and is revertible alone):

| Slice | PR | Branch | Base | Content | Lines | Ships |
|---|---|---|---|---|---|---|
| 1 | PR 1 | `feat/hidden-track-filter-1` | `main` | Every album reads `albums/{id}/tracks?market=from_token` (no inline fallback); `me/albums` carries no `market`; test helpers; `no_request_is_made_for_the_discs_alone` updated; fixtures README | about 180 | Same stored tracks as today, one more request per album |
| 2 | PR 2 | `feat/hidden-track-filter-2` | PR 1 branch, then `main` | `is_playable` and `restrictions`, `listener_can_play`, `in_play_order`, `debug!` count, port docs, hidden-track fixture and wiremock tests, store pin, `docs/v2-ideas.md` | about 260 | Hidden tracks leave the shelf |

Chain mechanics (`stacked-to-main`, merge commits): PR 1 targets `main`. The slice 2 branch is cut from the tip of the slice 1 branch. PR 2 targets `main` and is opened after PR 1 merges, with the slice 2 branch brought up to date with `main` first (merge, no force-push over a reviewed branch); its diff must show only slice 2. Pushing, opening PRs and merging are the maintainer's decisions.

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | Every saved album gets its tracks from its own `market=from_token` read, on every page; the inline lists are ignored | PR 1 | `cargo test -p elepe-spotify --test library` | wiremock tests in `crates/elepe-spotify/tests/library.rs` (every helper matches `market=from_token`, so a track request without it is a 404; the request count and the absence of `market` on `me/albums` are asserted from `received_requests()`); no live run in this slice | `crates/elepe-spotify/src/library.rs`, its tests, the fixtures README; removable with no migration, back to the inline lists |
| 2 | A track the listener cannot play is left out of the stored album, with order and URIs of the rest untouched | PR 2 | `cargo test -p elepe-spotify` and `cargo test -p elepe-store --test shelf` | wiremock tests for hidden tracks and an all-hidden album, unit tests of the rule table and of `in_play_order`; the live read-only probe (task 3.1) and the USER check (task 3.2) run on this slice's build | `library.rs` rule and tests, the hidden fixture, port docs, `docs/v2-ideas.md`; reverting this PR alone restores slice 1 behavior (hidden tracks are kept again, the per-album read stays) |

## Phase 1: Slice 1, every album reads its own track list (PR 1, about 180 lines)

Branch `feat/hidden-track-filter-1`, base `main`. Satisfies the delta spec requirement "Tracks the listener cannot play" for "Every album is read on its own, on every page" and "A failed read of one album leaves the cached shelf untouched" (adapter half), and the MODIFIED line of "The first refresh fills the disc numbers". Design Decisions 1, 2, 8 and 9. The drop rule is not in this slice: stored tracks are identical to today's.

### 1A: Test helpers and RED tests

- [x] 1.1 Test support in `crates/elepe-spotify/tests/library.rs`, no behavior change and every existing test still green on today's code: (a) `serve_albums(server, offset, raw)` keeps its name and also mounts, for each album of `raw` whose inline `tracks` object is whole (`next` is null), that object as the album's `albums/{id}/tracks` answer, matched on `market=from_token`, `limit=50`, `offset=0`, with a doc comment saying why (live, the two lists agree for an album with nothing hidden, L2); (b) `serve_albums_only(server, offset, raw)` mounts the page alone, for tests that control the track answers; (c) `serve_tracks(server, album_id, offset, raw)` mounts one track page with the same matchers. Run `cargo test -p elepe-spotify --test library` and record that it is still green.
- [x] 1.2 RED (Rows 1 and 2) in `crates/elepe-spotify/tests/library.rs`: (a) edit `album_tracks_follows_every_page` so both page mocks also match `query_param("market", "from_token")`, each `.expect(1)`; (b) add `every_album_reads_its_own_track_list`: a `serve_albums_only` page whose album carries a whole inline list of 3 tracks, and a `serve_tracks` answer of 2 of them; the album has exactly the 2. Expected RED: (a) no `market` is sent today, so wiremock answers 404 and the read fails with `NotFound`; (b) today the whole inline list is used.
- [x] 1.3 RED (Rows 3 and 4) in `crates/elepe-spotify/tests/library.rs`: (a) rewrite `no_request_is_made_for_the_discs_alone` (name kept so the spec reference stays valid): `PAGE_1` gives exactly 3 requests (1 page, 2 albums), and the `me/albums` request carries no `market` query parameter (read from `server.received_requests()`); (b) add `a_throttled_track_read_fails_the_page`: `PAGE_1`, `albums/alb1/tracks` answers 429 with `Retry-After: 3600`; `saved_albums` returns `RateLimited` and no page (D5, the sync stays all-or-nothing). Expected RED: today 1 request is made and no track request is made for `alb1`.
- [x] 1.4 RED (existing tests moved onto the per-album path) in `crates/elepe-spotify/tests/library.rs`: `pages_through_the_whole_library_with_an_offset_cursor` (the two `alb3` mocks become `serve_tracks` calls, so they gain `market`; `PAGE_2`'s partial inline list is skipped by the helper), `fetches_the_tracks_when_the_page_has_none_inline` (its mock goes through `serve_tracks`, so it gains `market`), and `waits_out_a_short_retry_after_and_still_returns_the_page` (request count 2 becomes 4). Leave `a_long_retry_after_is_reported_and_no_request_is_made_meanwhile`, `failures_keep_their_kind_and_never_echo_the_body` and `rejects_a_cursor_it_did_not_issue` untouched (they fail on `me/albums`).
- [x] 1.5 Observe RED: run `cargo test -p elepe-spotify --test library` and record which tests fail and why (Rows 1 to 4 and the three edited tests expected; every test not edited expected green). Do not continue until the failures are the expected ones.

### 1B: GREEN

- [x] 1.6 GREEN in `crates/elepe-spotify/src/library.rs`: add `const MARKET: &str = "from_token"`; `ApiAlbum` drops its `tracks` field (serde skips the inline list without parsing it); `TrackPage` drops `total`; `is_complete()` is removed; `page()` takes an `ApiRequest` so `saved_albums` calls `self.page(ApiRequest::get("me/albums"), offset)` (byte-for-byte today's request: `limit` and `offset` only) and `album_tracks` calls `self.page(ApiRequest::get(&path).query("market", MARKET), offset)` on every page; `complete()` always calls `album_tracks` (no fallback to the inline list, Decision 1); delete the unit test `a_track_list_is_complete_only_when_nothing_is_left_to_fetch` with `is_complete`. Update the module docs: the per-album read, why the inline lists are ignored (they never show a hide, L7), why `market` is sent on the track read only, and that a failed track read fails the page. Run `cargo test -p elepe-spotify --test library` and `cargo test -p elepe-spotify`: Rows 1 to 4 and the three edited tests go green.
- [x] 1.7 Confirm the unchanged call sites are green through the mirrored track answers, and record it: `maps_an_album_with_durations_and_play_order`, `prefers_the_cover_closest_to_300_pixels`, `orders_tracks_by_disc_then_number_whatever_the_api_order` (the shuffled list is now served by `albums/mix/tracks`, so the order rule is exercised on the per-album path), `tracks_keep_their_disc_number`, `a_missing_number_is_unknown`, `tolerates_missing_fields_and_skips_what_cannot_be_used` (the album without an id is skipped before any track request). This is the evidence for the delta scenario "An album with nothing hidden is unchanged" in this slice.
- [x] 1.8 Docs in `crates/elepe-spotify/tests/fixtures/README.md`, Library section: every album is read through `albums/{id}/tracks` with `market=from_token`, and the inline lists of the page fixtures double as track answers in the test helper.
- [x] 1.9 Slice 1 gate: run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui test`. Also confirm `crates/elepe-spotify/examples/shelf.rs` and `src-tauri/examples/side.rs` still build (`cargo build --workspace --examples`). Record the exact results.
- [x] 1.10 Size checkpoint: count authored additions plus deletions against `main`, `openspec/` excluded, and report the real count. Planned about 180. If over 400, the natural split point is the helpers plus Rows 1 and 2 (the `market` and own-read behavior) versus Rows 3 and 4 and the test edits; each must stay green alone. Do not trim tests or docs to fit.
- [x] 1.11 Commit (tests, docs and code together): `feat(spotify): read every saved album's own track list for the listener's market`. The maintainer pushes, opens PR 1 against `main` and merges it with a merge commit.

## Phase 2: Slice 2, a track the listener cannot play is left out (PR 2, about 260 lines)

Branch `feat/hidden-track-filter-2`, cut from the tip of the slice 1 branch (task 2.1). Satisfies the rest of the delta requirement: the drop rule and its scenarios, order and URIs of the remaining tracks, the all-hidden album, the unhide, the diagnostic count. Design Decisions 3 to 7 and 10.

### 2A: The rule (RED, then GREEN)

- [x] 2.1 Cut the branch: `feat/hidden-track-filter-2` from the tip of `feat/hidden-track-filter-1`. Record the base commit. If PR 1 has already merged, bring the branch up to date with `main` by merge before starting, so its diff is slice 2 only.
- [x] 2.2 RED (Row 5, unit) in `crates/elepe-spotify/src/library.rs`: `the_drop_rule_follows_what_spotify_states` pins every row of the Decision 4 table. Each `ApiTrack` is built with `serde_json::from_value` from a JSON snippet, so the parse shape is tested too. Rows: `is_playable` false and no `restrictions`: dropped; false and `{"reason": "market"}`: dropped (hidden track with `market`, L7); absent and `{"reason": "market"}`: dropped (hidden track without `market`, L7); absent and `{"reason": "something_new"}`: dropped (an unknown reason drops); `true` and `{"reason": "explicit"}`: dropped (D6 (a)); `true` and no `restrictions`: kept; both absent: kept; absent or `true` with `restrictions` as `null`, as `{}` and as a bare string: kept (a contentless restriction states nothing, and every shape parses without failing the page). Expected RED: `is_playable`, `restrictions` and `listener_can_play` do not exist (compile error).
- [x] 2.3 RED (Row 6, unit) in `crates/elepe-spotify/src/library.rs`: `left_out_tracks_are_counted_and_the_rest_keep_their_order`: a hidden track in the middle and a URI-less entry; `in_play_order` returns a count of 1 (the URI-less entry is skipped without being counted), and the kept tracks keep their order and URIs. Expected RED: `in_play_order` does not exist (compile error).
- [x] 2.4 RED (Row 7, wiremock): create `crates/elepe-spotify/tests/fixtures/album_tracks_hidden.json` (one page of `albums/{id}/tracks?market=from_token` in the L7 shape, synthetic content, trimmed to the fields the adapter reads: 4 tracks, the second with `is_playable=false` and `restrictions.reason="market"`, the others `is_playable=true`). In `crates/elepe-spotify/tests/library.rs` add `a_track_the_listener_cannot_play_is_left_out` with `serve_albums_only` and `serve_tracks`: the page's inline list shows all 4 tracks as normal and deliberately with URIs that differ from the track answer's, so the test proves the album's own read decides (delta scenarios "Every album is read on its own" and "The order and the URIs of the remaining tracks are the provider's"). Assert: the album has the 3 playable tracks, with the URIs of the track answer, in the answer's order, and `album_tracks` alone gives the same; running `elepe_core::packing::pack` on the stored tracks puts every remaining track on exactly one side and the hidden URI on none (the "packing check" of the proposal's success criteria and the delta scenario "The record may differ from the physical album"); and the same answer with its second track flipped to playable (a `serde_json::Value` edit of the fixture in the test) yields all 4 tracks again (delta scenario "An unhidden track comes back at the next refresh"). Expected RED: no filter exists, so the album has 4 tracks.
- [x] 2.5 RED (Row 8, wiremock) in `crates/elepe-spotify/tests/library.rs`: `an_album_with_every_track_hidden_stays_with_no_tracks`: every track of the track answer is `is_playable=false` (inline `json!`); the album is in the page with 0 tracks (D3, not dropped from the shelf). Expected RED: today it keeps its tracks.
- [x] 2.6 Pin (Row 9, store) in `crates/elepe-store/tests/shelf.rs`: `an_album_with_no_tracks_round_trips`: `upsert` then `get` and `list` give the album with an empty track list and `total_tracks` 0 (delta scenario "An album whose every track is hidden stays on the shelf"). This is a pin of existing behavior that nothing else asserts: it is expected green on first run and is not a RED. Say so in the apply notes instead of inventing a failure.
- [x] 2.7 Observe RED: run `cargo test -p elepe-spotify` and record the failures (Rows 5 and 6 fail to compile; Rows 7 and 8 fail on the missing filter once the code compiles against stubs, or are recorded together with the compile errors). Run `cargo test -p elepe-store --test shelf` and record Row 9 green.
- [x] 2.8 GREEN in `crates/elepe-spotify/src/library.rs`: `ApiTrack` gains `is_playable: Option<bool>` and `restrictions: Option<serde_json::Value>` with the doc comments of Decision 3; add `fn listener_can_play(track: &ApiTrack) -> bool` exactly as Decision 4 (a track is kept unless `is_playable == Some(false)` or `restrictions.reason` is present and not null); rename `playable()` to `in_play_order()` returning `(Vec<Track>, usize)` with the step order of Decision 5 (drop `null` entries, drop entries without a URI uncounted, drop and count `!listener_can_play`, then the existing ordering rule on the kept tracks); in `album_tracks`, after paging, `debug!(album = %album_id, left_out, "left out tracks the listener cannot play")` only when `left_out > 0`, logging the count and the album id only (no title, artist or URI). URIs stay as Spotify returned them for the market (Decision 6). Update the module docs with the drop rule and the forgiving parse. Rows 5 to 8 go green.
- [x] 2.9 Check by reading (the crate has no log-capture harness): the `debug!` line carries only the album id and the count, and no new `info!` or `warn!` line was added. Record it.

### 2B: Docs and fixtures

- [x] 2.10 Docs in `crates/elepe-core/src/ports/library.rs`, doc comments only (Decision 10): `LibraryPort::saved_albums` and `album_tracks` state that the tracks are the ones the listener can play, in play order, that a track the provider reports the listener cannot play is left out, and that one whose playability is not stated is kept; `AlbumSummary::total_tracks` states that it counts those tracks. No type, signature or behavior change.
- [x] 2.11 Docs in `crates/elepe-spotify/tests/fixtures/README.md`: the new fixture follows the live hidden-track shape of 2026-12-18 (L7) with synthetic content.
- [x] 2.12 Docs in `docs/v2-ideas.md`: add the three deferred ideas of the proposal, each with one line of why: greyed hidden tracks on the sleeve back and groove list (option b of the exploration; needs migration 004, a DTO field, regenerated bindings and an approved design); a "the needle did not land" fault when the landing check gives up with no right read (touches the turntable machine, IPC bindings and UI text); a fresh track read when a record is loaded (catches a hide made after the last refresh; adds a network step and an offline fallback). Do not add the 3 off-side drops as a goal: they stay an observation to watch (task 4.2).

### 2C: Gate and commits

- [x] 2.13 Slice 2 gate: run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui test`. In the same run confirm these existing tests are green with no edits, because delta scenarios lean on them: `a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served` in `src-tauri/src/commands/shelf/tests.rs` (read-only), `a_failed_page_leaves_the_cached_shelf_untouched` in `crates/elepe-core/src/shelf.rs` (read-only), `updating_an_album_replaces_its_details_and_track_list` in `crates/elepe-store/tests/shelf.rs`, and the refused load of an album with no tracks in `crates/elepe-core/src/turntable/tests/commands.rs` (read-only). Record the exact results.
- [x] 2.14 Size checkpoint: count authored additions plus deletions against the PR 1 branch (and against `main` once PR 1 has merged), `openspec/` excluded. Planned about 260. If over 400, the honest split point is the commit boundary below (rule and tests versus docs and pins). Report the real count. Do not trim tests or docs to fit.
- [x] 2.15 Commits, each green alone and with its tests: (1) `feat(spotify): leave out the tracks the listener cannot play` (tasks 2.2 to 2.9, 2.11 and the Row 9 pin 2.6); (2) `docs: record the hidden-track follow-ups and the port contract` (tasks 2.10 and 2.12). The maintainer pushes and opens PR 2 against `main` after PR 1 merges.

## Phase 3: Live checks (after PR 2 is on the build the maintainer runs)

Both tasks play no audio and write nothing to the listener's Spotify account: only GETs. The agent never ticks 3.2 and never runs 3.1 without the maintainer's consent.

- [x] 3.1 ORCHESTRATOR (read-only live probe, asks the maintainer first): this is the `L4` full-shelf scan that the exploration left unrun, and the design's open question about an album with every track hidden. Before running, state the request count (about 40 GETs: one `me/albums` page and one track read per album, about 16 s at the limiter's pace) and get the maintainer's OK. Then, on the slice 2 build, run one refresh through the existing `shelf` example `crates/elepe-spotify/examples/shelf.rs` (read-only) with debug logging, or a throwaway uncommitted example on the existing client as exploration section 6 did (never committed; delete it afterwards); do not call `play`, `pause` or `transfer`, and do not print tokens. Compare the result with the cached shelf (read-only) and report: (a) the four tracks the maintainer has hidden (*Me Muevo Con Dios* #10 and #22, *LYKE MIIKE* #20, *Happier Than Ever* #10) are absent and their albums log counts 2, 1 and 1; (b) every other album has the same track count, URIs and order as the cache, or the list of albums that differ and how; (c) any album that would have 0 tracks, and any URI that differs from the cached one; (d) the request count, the elapsed time and any 429. A surprise in (b) or (c) stops the hand-off to 3.2 and goes back to the maintainer with the evidence; it is not fixed silently.
  - Done 2026-12-19 on main `17f21f6` (both slices merged), maintainer OK given. Result in `apply-progress.md`, section "3.1 L4 full-shelf probe". The 3 extra albums were confirmed hidden by the maintainer, so 3.2 may start.
- [x] 3.2 USER: live check in the real app, run and ticked by the maintainer only. With a few tracks hidden in Spotify, refresh the shelf in the app and confirm: (a) the hidden tracks are gone from the sleeve and from the sides, and a side that held one plays from the track before it straight to the one after it; (b) unhide one in Spotify and it comes back after the next refresh; (c) a normal album is unchanged. Optional (d), covers the delta scenario of an all-hidden album, which was never seen live: hide every track of a short album, refresh, and confirm it stays on the shelf with 0 tracks and that putting it on the turntable shows "That record has nothing to play." without anything playing. Also worth a glance: a record already on the platter keeps its sides across a refresh.
  - Approved by the maintainer on 2026-12-19, on a release build of main `17f21f6`: (a) the hidden tracks are gone from the sleeve and the sides; (b) GRAN VÍA on *BUENAS NOCHES* came back after it was unhidden and the shelf refreshed (the cache went from 14 to 15 tracks, the track in its place); (c) normal albums unchanged; (d) *PBR ELBAIFO* with both tracks hidden stays on the shelf with 0 tracks, the back of the sleeve is empty, and putting it on the turntable shows "That record has nothing to play." with nothing playing. The refresh was triggered by restarting the app, since a refresh on open is the only trigger the maintainer has today.

## Phase 4: Verify and close

- [x] 4.1 Verify: after PRs 1 and 2 have merged and 3.2 is ticked by the maintainer, run `sdd-verify` for this change against the delta spec, using the scenario map below, with `cargo test --workspace && pnpm -C ui test` and the build command of `openspec/config.yaml`. The report must make no claim about the 3 off-side drops. Archive then merges the delta into `openspec/specs/album-shelf/spec.md`, including the reworded "Local cache" scenario line (a MODIFIED requirement: warn before merging, per `rules.archive`).
  - Done 2026-12-19: `verify-report.md`, 0 CRITICAL, 1 WARNING (the unrelated art-sheets UI test timeout under load), 5 SUGGESTION. The maintainer was told before archive that the "Local cache" requirement is MODIFIED.
- [x] 4.2 Follow-ups note, not tasked work: greyed hidden tracks, the "needle did not land" fault and a fresh track read on load are in `docs/v2-ideas.md` (task 2.12). The 3 off-side drops of the side-start-reliability live gate are an observation to watch: they are reopened only if they recur in normal use, and this change does not claim to fix them (L1 showed their albums have no hidden, restricted or relinked track). D5 (b), keeping an album's cached tracks when its read is throttled, follows only if large shelves show the all-or-nothing refresh failing. The long-Retry-After effect on interactive calls (Decision 8) is recorded as a risk, unchanged.
  - Done 2026-12-19: the three follow-ups are in `docs/v2-ideas.md`, plus a fourth from the live check: refresh the shelf without restarting the app.

## Spec scenario map

Every scenario of the delta spec maps to at least one task. "Existing" means a test that is already in the repo and is run, not edited, by the named gate.

| Scenario (album-shelf delta) | Tasks |
|---|---|
| A hidden track is left out of its album | 2.2, 2.3, 2.4 (count, URIs, order, hidden URI on no side via `pack`); stored `total_tracks` follows `tracks.len()` (existing `updating_an_album_replaces_its_details_and_track_list`, run in 2.13); 3.2 (a) |
| A track the provider restricts is left out even if it is marked playable | 2.2 (`true` with a reason), 2.8 |
| A restriction alone drops the track | 2.2 (absent with a reason, known and unknown), 2.8 |
| A track stated as not playable and with no restriction is left out | 2.2, 2.8 |
| A track with no playability fields is kept | 2.2 (both absent, and the contentless `null`, `{}` and bare-string rows), 2.3 |
| An album with nothing hidden is unchanged | 1.7 (existing album tests green through the mirrored answers), 2.4 (untouched tracks keep order and URIs), 3.1 (b), 3.2 (c) |
| The order and the URIs of the remaining tracks are the provider's | 2.3, 2.4 (inline URIs differ from the answer's), 2.8 (Decision 6) |
| Every album is read on its own, on every page | 1.2 (Rows 1 and 2), 1.3 (Row 3, request count and no `market` on `me/albums`), 1.4, 1.6 |
| An unhidden track comes back at the next refresh | 2.4 (flipped answer yields all 4 tracks), store replace test (2.13), 3.2 (b) |
| A hide made after the last refresh is still on the record until the next refresh | No new code path by design (D4: nothing reads the provider on load); evidence is that existing sides are built from the cache with an empty library (`album_sides_*` in `src-tauri/src/commands/shelf/tests.rs`, run in 2.13) and 3.2 |
| A refresh that hides a track does not change the record on the platter | Existing `a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served` (run in 2.13); 3.2 |
| The record may differ from the physical album | 2.4 (`pack` on the remaining tracks), existing packing properties (2.13) |
| An album whose every track is hidden stays on the shelf and cannot be played | 2.5 (adapter, 0 tracks), 2.6 (store pin), existing refused load of an empty album (2.13), 3.1 (c), 3.2 (d) |
| A failed read of one album leaves the cached shelf untouched | 1.3 (Row 4, adapter returns `RateLimited` and no page), existing `a_failed_page_leaves_the_cached_shelf_untouched` (2.13) |
| The app MAY record how many tracks were left out (diagnostic, never shown) | 2.8, 2.9 (read-only check of the log line) |
| Local cache, "The first refresh fills the disc numbers" (MODIFIED line) | 1.3 (Row 3: the album-by-album track reads are the only requests, none for the discs alone), 1.7 (`tracks_keep_their_disc_number` on the per-album path) |

## Dependency order

```
1.1 -> 1.2, 1.3, 1.4 -> 1.5 -> 1.6 -> 1.7, 1.8 -> 1.9 -> 1.10 -> 1.11   (PR 1; helpers before the RED tests)
2.1 -> 2.2, 2.3, 2.4, 2.5, 2.6 -> 2.7 -> 2.8 -> 2.9                     (PR 2, rule; needs PR 1 for the per-album read)
2.10, 2.11, 2.12 (any order after 2.8) -> 2.13 -> 2.14 -> 2.15
3.1 -> 3.2                                                               (needs the slice 2 build; 3.2 is USER)
4.1 -> 4.2                                                               (needs PR 1, PR 2 merged and 3.2 ticked)
```

A single writer works the tasks in order; there are no parallel writers. Rows 2.2 to 2.6 share two files (`library.rs` and `tests/library.rs`), so they are written one after the other. Tasks 2.10 to 2.12 touch separate files and could run in parallel, but they are small and stay sequential. Phase 3 and 4 depend on PR 2 being built and merged, not on the slices' tests.
