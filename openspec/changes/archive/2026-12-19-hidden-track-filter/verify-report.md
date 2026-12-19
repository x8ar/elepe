# Verify report: hidden-track-filter (task 4.1)

Date: 2026-12-19. Mode: Strict TDD. Store: openspec (mirrored to Engram `sdd/hidden-track-filter/verify-report`).
Verified tree: branch `docs/hidden-track-filter-close`, which is main `17f21f6` (PRs #84 and #85 merged) plus the docs commits `b28d8a2` (3.1 probe evidence) and `7197ca5` (3.2 maintainer approval). Code is read-only here; no live Spotify request was made by this phase; no task was ticked.

## Verdict

CRITICAL 0, WARNING 1, SUGGESTION 5. Every spec scenario of the delta has passing automated evidence or maintainer-run live evidence. The one warning is a timing flake in an unrelated UI art test. This report makes no claim about the 3 off-side drops of side-start-reliability (task 4.1, 4.2).

## Gates (observed in this run)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | exit 0, clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0, clean |
| `cargo test --workspace` | exit 0. 816 passed, 0 failed, 1 ignored (OS keyring), summed over every test binary; same total as apply-progress batch 2 |
| `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` | exit 0 (the private-link failure fixed by `94c709f` is gone) |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui test` | FAILED twice in the full run: 4591 passed, 4 skipped, 1 failed. Second run named `scripts/art/sheets/index.test.ts > renderSheets > is reproducible from one run to the next` (5000 ms timeout); the first run's failing test was not captured. That file alone: 4 passed (exit 0). See W1 |
| Build, `pnpm -C ui build && cargo build --workspace` (config.yaml `rules.verify.build_command`) | both exit 0 |
| `pnpm tauri build` | not run, as instructed (a release build of main was already produced and used for 3.2) |
| Coverage | not run: `cargo llvm-cov` is not installed and `coverage_threshold` is 0 in config.yaml. Skipped, not a failure |

The diff of main `1d62334` (before the change) to this tree touches no file under `ui/`, `src-tauri/` or `crates/elepe-core/src` other than doc comments in `ports/library.rs`. The working tree shows only the untracked `design/art/elepe.lnk`, untouched.

## Task state (observed, not edited)

Tasks 1.1 to 1.11, 2.1 to 2.15, 3.1 and 3.2 are ticked in `tasks.md`. 4.1 (this run) and 4.2 (a follow-ups note, not tasked work) are unticked, as expected. No unfinished implementation.

## Spec scenario check (delta `album-shelf`)

| Scenario | Evidence | Result |
|---|---|---|
| A hidden track is left out of its album | `a_track_the_listener_cannot_play_is_left_out` (`crates/elepe-spotify/tests/library.rs:313`): 3 URIs in the answer's order, `pack` places `[0,1,2]`, hidden URI on no side; `in_play_order` (`library.rs:147`); `total_tracks` follows `tracks.len()` (`updating_an_album_replaces_its_details_and_track_list` green); live 3.1 (a) and 3.2 (a) | Covered |
| Restricted but marked playable is left out | `the_drop_rule_follows_what_spotify_states` (`library.rs:287`), row `(Some(true), reason explicit, false)` | Covered |
| A restriction alone drops the track | same test, rows with `is_playable` absent and a reason (known and unknown) | Covered |
| Stated not playable, no restriction, is left out | same test, row `(Some(false), None, false)` | Covered |
| No playability fields: kept | same test, rows `(None, None)`, `(Some(true), None)` and the contentless `null`, `{}`, bare string rows | Covered |
| Nothing hidden is unchanged | slice 1 tests green through the mirrored track answers (`maps_an_album_with_durations_and_play_order`, `orders_tracks_by_disc_then_number_whatever_the_api_order`, `tracks_keep_their_disc_number` and others); live 3.1 (b) 33 of 36 albums identical to the cache, 3.2 (c) | Covered |
| Order and URIs are the provider's | `library.rs:324` (kept order and URIs), `tests/library.rs:313` (inline URIs `inline:N` differ from the answer's; the answer's win); `listener_can_play` rewrites nothing | Covered |
| Every album is read on its own, on every page | `every_album_reads_its_own_track_list`, `album_tracks_follows_every_page` (both pages match `market=from_token`, `.expect(1)`), `no_request_is_made_for_the_discs_alone` (3 requests, no `market` on `me/albums`); `complete()` always calls `album_tracks` (`library.rs:200`) | Covered |
| An unhidden track comes back at the next refresh | second server inside `tests/library.rs:313` (flipped answer gives all 4); live 3.2 (b) GRAN VIA on BUENAS NOCHES came back, cache 14 to 15 | Covered |
| A hide after the last refresh stays until the next refresh | By design no code path reads the provider on load (`complete`/`album_tracks` are reached only from `saved_albums`, `library.rs:219`); `album_sides_come_from_the_core_packing` green; no dedicated test | Covered by construction (S1) |
| A refresh that hides a track does not change the record on the platter | existing `a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served` green, unedited | Covered |
| The record may differ from the physical album | `pack` on the stored tracks, every remaining track on one side, hidden on none (`tests/library.rs:349`); packing unchanged | Covered |
| An album whose every track is hidden stays on the shelf | `an_album_with_every_track_hidden_stays_with_no_tracks` (`tests/library.rs:374`), `an_album_with_no_tracks_round_trips` (store), `loading_needs_tracks_and_a_matching_plan` (refused load); live 3.2 (d) PBR ELBAIFO: 0 tracks on the shelf, "That record has nothing to play.", nothing played | Covered, live-confirmed |
| A failed read of one album leaves the cached shelf untouched | `a_throttled_track_read_fails_the_page` (RateLimited, no page), core `a_failed_page_leaves_the_cached_shelf_untouched` green | Covered |
| Diagnostic count (MAY) | `debug!(album = %album_id, left_out, ...)` only when `left_out > 0` (`library.rs:256-258`): album id and count, no title, artist or URI, no `info!` or `warn!` added; read-only check, no log-capture harness | Covered by reading (S2) |
| Local cache, "The first refresh fills the disc numbers" (MODIFIED line) | `no_request_is_made_for_the_discs_alone`, `tracks_keep_their_disc_number` | Covered |

Live evidence (3.1 probe: 40 requests, no 429, 18.4 s, 4 known hidden tracks absent plus 7 more confirmed hidden by the maintainer, 33 albums identical, no 0-track album, no URI change; 3.2 approved including (d)) is taken from `apply-progress.md` and `tasks.md`, not re-run here.

Architecture: no Spotify field (`is_playable`, `restrictions`) outside `crates/elepe-spotify`; `elepe-core` has doc-comment changes only; hexagonal boundary kept. No schema, IPC, binding or UI change, as designed.

## Strict TDD compliance

| Check | Result | Details |
|---|---|---|
| TDD evidence reported | Yes | "TDD Cycle Evidence" tables in `apply-progress.md` for batch 1 and batch 2 |
| Test files exist | Yes | `crates/elepe-spotify/src/library.rs` (unit), `crates/elepe-spotify/tests/library.rs`, `crates/elepe-store/tests/shelf.rs`, fixture `album_tracks_hidden.json` all present |
| GREEN confirmed by execution | Yes | All named tests pass in this run: 47 unit (1 ignored) and 18 wiremock in elepe-spotify, 12 in the store shelf test |
| RED | Reported, not re-verifiable | RED can only be observed before the code exists; apply-progress records the failures (compile errors for Rows 5 and 6, 2 wiremock failures for Rows 7 and 8, 7 failures for slice 1). Not fabricated or re-claimed here |
| Rows without RED | Honest | 1.1 (test helpers) and 2.6 / Row 9 (a pin of existing behavior) are marked N/A and not invented as failures |
| Triangulation | Adequate | 13 rule cases; hidden / flipped-to-playable / inline-differs in one test; non-empty companion for the all-hidden test |
| Safety net | Reported for every modified file (14/14, 16/16, 44/44, 11/11) | |

Assertion quality: no tautologies, no orphan empty checks (the all-hidden `len() == 0` has the non-empty companion `a_track_the_listener_cannot_play_is_left_out`), no ghost loops (the loop in `the_drop_rule_follows_what_spotify_states` runs over a fixed 13-case array), no smoke-only or CSS-class assertions, no mock-heavy tests (wiremock mocks carry `.expect(1)` or are asserted from `received_requests()`). The only negative `assert!` (`!pressed.contains(hid2)`) is paired with the exact positive assertion `placed == [0, 1, 2]` and the exact URI list. Assertion quality: 0 CRITICAL, 0 WARNING.

Test layer: new unit 3 (rule table, count and order, ordering after a left-out track), new integration (wiremock) 5 (own read, throttled read, hidden track, all hidden, plus the rewritten request-count test), new store integration 1. No E2E layer in this repo yet (`e2e: null`).

## Findings

### CRITICAL
None.

### WARNING
- W1. `pnpm -C ui test` does not pass as one run on this machine: 1 test failed with a 5000 ms timeout in `ui/scripts/art/sheets/index.test.ts` (the named failure of the second run is `renderSheets > is reproducible from one run to the next`, line 57). The file passes alone (4 of 4). The change touches nothing under `ui/` or the art scripts, so this is a pre-existing timing flake under load (apply-progress batch 2 recorded the same file timing out once). It is not caused by hidden-track-filter, but a red UI suite will recur until the test timeout is raised or the render is made cheaper. Evidence: `ui/scripts/art/sheets/index.test.ts:57`. Out of scope for this change; track it separately.

### SUGGESTION
- S1. "A hide made after the last refresh is still on the record" has no dedicated test; it holds because nothing reads the provider on load (`library.rs:196-200` is reached only from `saved_albums`). Design D4 accepted this. If a later change adds a fresh track read on load (listed in `docs/v2-ideas.md`), this scenario must get a test then.
- S2. The diagnostic `debug!` count (`library.rs:256-258`) is verified by reading only; the crate has no log-capture harness (design Testing Strategy). The requirement is MAY, so this is acceptable.
- S3. `is_playable` is a typed `Option<bool>` (`library.rs:113`), so a non-boolean value would fail the whole page, unlike `restrictions`, which is raw JSON and cannot. Accepted in design Decision 3; revisit only if Spotify changes the field.
- S4. `design.md:321-324` still shows four unchecked Open Questions that the maintainer's approvals in `tasks.md` have settled (the D6 refinement, the spec wording, two slices). Archive may note them as resolved; no content is wrong.
- S5. Archive reminder: the delta carries a MODIFIED requirement ("Local cache", one reworded scenario line). `rules.archive` says warn before merging a destructive delta; the merge changes one line in `openspec/specs/album-shelf/spec.md` and adds one requirement.

## Limitations

- Live behavior (3.1, 3.2) is attested by `apply-progress.md` and `tasks.md`; this phase made no Spotify request and did not play audio.
- RED evidence is read from apply-progress and cannot be re-observed now.
- Coverage was not measured (no tool installed).
- The first failing `pnpm -C ui test` run's test name was not captured; the second run's was.

## Next

`sdd-archive`. The one warning (W1) is unrelated to this change and does not gate archive.
