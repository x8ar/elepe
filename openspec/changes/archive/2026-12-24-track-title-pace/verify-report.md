# Verify report: track-title-pace

Date: 2026-12-24. Source: branch `docs/track-title-pace-close` at `b1b5989`, whose code equals merged `main` (`4d453b5`, PRs #162 and #163). Artifact store: openspec. Strict TDD project.

## Verdict

**PASS WITH WARNINGS.** No CRITICAL finding, 2 WARNING, 4 SUGGESTION. The title moves on at the boundary, no read is added or moved, and no path was found that spins or leaves an old title until the end of the side. Every gate passed on the first run.

## Completeness

| Item | State |
|------|-------|
| Phase 1 (1.1 to 1.8), phase 2 (2.1 to 2.8) | All ticked, including the USER tasks. PRs #162 and #163 merged |
| 3.1 gates and verify | This report. Not ticked here |
| 3.2 archive, 3.3 USER | Open |

## Gates

| Gate | Exit | Result |
|------|------|--------|
| `cargo fmt --all --check` | 0 | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | pass |
| `cargo test --workspace` | 0 | 1294 passed, 0 failed, 2 ignored (32 result lines) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | 0 | pass |
| `cargo build --workspace` | 0 | pass |
| `pnpm -C ui lint`, `typecheck` | 0 | pass |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | 0 | pass |
| `pnpm -C ui build` | 0 | pass |
| `pnpm -C ui test`, local Chrome | 0 | 198 files, 4873 passed, 4 skipped |

The tree was clean after the builds and tests, so no generated file changed. The app was not started and no example was run. No coverage tool is configured.

## Scenarios: turntable-playback

"Covered" means a test that was read and passed in this run. Core is `crates/elepe-core/src/turntable/tests/track.rs`, driver is `src-tauri/src/runtime/tests/track.rs`.

| Scenario | Test | State |
|----------|------|-------|
| A boundary with no read | driver `the_title_moves_on_at_each_start_with_no_request`; core `the_track_shown_moves_on_exactly_at_the_start_of_the_next` | Covered |
| The reads of a whole side are unchanged | driver `the_tracks_of_a_side_move_none_of_its_reads` (one track against six, stopping and stuck player, 0 and 3 s answers) | Covered |
| A reading 1 s behind | core `a_correction_of_up_to_three_seconds_...`; driver `a_read_a_second_behind_past_a_start_keeps_the_title` | Covered |
| A step back of exactly 3 s | core `a_correction_of_up_to_three_seconds_...` | Covered |
| A step back of more than 3 s | core `a_correction_of_more_than_three_seconds_is_followed_at_once`; `falling_back_takes_more_than_the_tolerance` | Covered |
| A reading 10 s behind | same core test; driver `a_read_ten_seconds_behind_...` | Covered |
| A skip forward made in Spotify | core `a_read_in_a_later_track_is_followed_at_once` | Covered |
| A lift ends the hold | core `a_lift_ends_the_hold_and_a_resume_asks_for_the_true_place` | Covered |
| The needle is up over a boundary | core `a_lifted_needle_stays_on_its_track_over_a_start`; driver `a_start_passed_with_the_needle_up_sends_nothing` | Covered |
| A sleep over two boundaries | core `a_sleep_over_two_starts_...`; driver `a_state_sent_after_a_sleep_over_two_starts_names_the_third_track` | Covered |
| A track with no length | core `a_track_with_no_length_is_never_shown`, property `with_no_reads_the_track_shown_is_the_one_at_the_clock` | Covered |
| A boundary during a landing check | core `a_landing_that_gives_up_past_a_start_...`; driver `a_start_passed_during_stale_landing_reads_...` | Covered |
| A landing check that sends the side again | core `a_landing_that_sends_the_side_again_...` | Covered (see S1) |
| Reads suspended by the quota | driver `the_title_moves_on_while_the_quota_has_reads_suspended` | Covered |
| The last track | core `the_last_track_stays_past_the_end_of_the_side`; runout by the older tests | Covered |
| A pause made in Spotify, not read yet | core `a_pause_made_in_spotify_shows_the_track_where_the_needle_really_is` | Covered |

## Scenarios: app-shell

| Scenario | Test or live check | State |
|----------|--------------------|-------|
| The title moves on at a boundary | driver test above, UI `says a new track once, in the same elements, ...`; live check | Covered |
| A screen reader hears a change of track once | UI test: the live region changes once. No screen reader | Partial |
| A small correction announces nothing | core hold, driver hold, UI third state changes no live region. Apart, not end to end | Partial |
| A seek back is announced once | core and driver follow the seek. The UI test only goes forward | Partial |
| Tracks passed during a sleep are not announced | core and driver send 1 then 3. The UI part is the generic test | Partial |

## Success criteria

| Criterion | Proof | State |
|-----------|-------|-------|
| New track sent at the boundary, with no request | driver `the_title_moves_on_at_each_start_with_no_request` | Covered |
| Reads of a whole side unchanged | driver `the_tracks_of_a_side_move_none_of_its_reads`, green before and after the timer | Covered |
| Up to 3 s back never shows the old title, more does | the hold tests, core and driver | Covered |
| Each change announced once | UI test. Text only, and see W1 | Partial |
| Older tests pass without edits | The diff only adds tests, plus the `album_ms` helper in `runtime/tests.rs` | Covered |
| Maintainer's live check | `apply-progress.md`, 2026-12-24, release copy of `b7ef41b` (only `openspec/` differs from `main`). Not repeated | Covered (see S3) |
| All checks pass | Gates above | Covered |

## Code review

- **Spin: none found.** A side that plays always has a running clock. When `next_track_at()` is due, the clock is at or past that start, `track_at` returns a later index, and the next instant is later or `None`. A timer a hair early finds nothing due and waits for the rest.
- **Reads: none added or moved.** The new branch in `on_timer` only calls `announce`. `poll_at`, `tick_at` and `check_at` are untouched, and sleep detection measures against the shorter planned wait.
- **Old title to the end of the side: no path found.** `next_track_at()` is `None` while playing only on the last track or during a landing. The landing ends by giving up, a sleep, a failed priming, or leaving `Playing`. A settle with no effects does not announce, but the next turn finds the start already past and does.
- **Hold:** it is not ended by a timer and needs none, since starts are searched after the shown track. Lift, eject, pause, failure and runout leave `Playing`, where the position comes from the clock again.
- A `View` request served between a boundary and its timer can name the old track for one loop turn. The state follows at once.

## Specs

Both deltas are ADDED. "The track shown follows the side's clock" and "The playing track is named and announced" are not used in either main spec. The references to "Clock", "Runout" and "The needle lands where it was dropped" exist. No clash found: "Clock" still corrects on every reading outside the tail, and the hold changes only what is shown. No notice, marquee or observable state rule is contradicted.

## TDD compliance

`apply-progress.md` records RED, GREEN and REFACTOR, and names the guards that passed from the start. The test files exist and pass. The table has no safety net or triangulation columns. The tests read assert real values. No tautology was found. RED runs cannot be repeated now.

## Findings

### CRITICAL

None.

### WARNING

- **W1. Two tracks in a row with the same title are announced once, not twice.** `ui/src/features/turntable/PlayingView.tsx:34` renders only the title, so the live region does not change. The app-shell delta says "Each change of track MUST be announced once". The design notes this as unchanged behaviour, but the spec to be archived has no exception. Either add it to the requirement or change the code later.
- **W2. Four announcement scenarios are proven only in parts.** Rust and UI are tested apart, and no screen reader was used, live or otherwise.

### SUGGESTION

- **S1.** `crates/elepe-core/src/turntable/tests/track.rs:251` checks that the second track shows at 200 s of the new start, but not that the first is still shown just before.
- **S2.** `ui/src/features/turntable/TurntableContainer.test.tsx:476` covers a change forward only. A step back would cover the seek scenario in the UI.
- **S3.** The live record does not say that the title stayed for 30 s without going back, and says crossfade was "probably on" although the design asked for it off.
- **S4.** Outside `Playing`, `machine.rs` still takes the track from `locate`, which can name a track with no length at the very end of a side. Older behaviour, outside the new requirement.

## Not checked

- A screen reader.
- The live check was not repeated. This run started no app and read nothing under the user's application data folders.

## Next

No finding blocks the archive. Decide W1 (a sentence in the delta is enough) before or at archive, then run 3.2.

## After this report

- W1 is settled: the app-shell delta now says that two tracks in a row with the same title may be announced as one.
