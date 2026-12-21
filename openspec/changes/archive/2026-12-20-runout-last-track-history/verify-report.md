# Verify report: runout-last-track-history

Date: 2026-12-20. Branch `docs/runout-last-track-history-close` at `c826f4d` (main `a08f0e3` with slices 1 to 4 merged as PRs #87 to #92, plus two docs commits). Artifact store: openspec, mirrored to Engram `sdd/runout-last-track-history/verify-report`. Mode: Strict TDD (`cargo test --workspace && pnpm -C ui test`). Tasks 6.1 and 6.2.

Nothing in the repository was changed by this run: no code, tests, specs or tasks.md. No Spotify request, no `side` example, no release build, no commit. `design/art/elepe.lnk` untouched, the running `elepe.exe` untouched, no `proptest-regressions/` was generated (none present afterwards).

## Verdict

0 CRITICAL, 2 WARNING, 4 SUGGESTION. Every command is green and every one of the 19 delta scenarios has at least one named test that exists and passes. The two warnings are about what the live phase did and did not show; neither is a failing check.

## Checks run (all observed in this run)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` (to the end) | exit 0; 845 passed, 0 failed, 1 ignored (the existing ignored `elepe-spotify` test). Suites: `elepe` lib 348, `elepe-core` 268, example `side` 12, `elepe-spotify` lib 47 (1 ignored), spotify integration 20+19+18+51+4+2, store 7+7+9+12+5, shell 3+3+10, doc-tests 0 |
| `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` | exit 0 |
| `pnpm -C ui test` (run alone, no cargo running) | exit 0; 192 files, 4592 passed, 4 skipped. The art-sheets timeout did not occur, so no rerun was needed |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui build` | exit 0 (built in 262 ms) |
| `cargo build --workspace` (after the ui build) | exit 0 |

The totals match what apply-progress.md records for the slice 4 tip (845 passed, `elepe` lib 348, `elepe-core` 268, example `side` 12). `ui/` has no diff since `43b485f` (`git diff --stat 43b485f..HEAD -- ui` is empty); the UI gates were run because the task asked for them, not because the change touches `ui/`.

Coverage tooling: not run (none in the project's gate set). Layer distribution of the change's tests: unit and property tests in `elepe-core` (clock, machine, scenarios against a scripted device), unit tests with a simulated player under paused Tokio time in `src-tauri/src/runtime/tests`, and pure-function tests in the `side` example. No integration or e2e tests were added; none were required by the spec.

## Observed task state

tasks.md: Phases 0 to 5 are all ticked `[x]`. Phase 6 is open: 6.1 and 6.2 are the tasks of this report (left unticked, as asked), 6.3 to 6.5 (archive, the one-word spec fix at archive, moving the change) are not started. Task 5.5 is ticked, but not by the maintainer in the usual way; see warning W1.

## Scenario map: every delta scenario to its passing test

All names below were looked up in this run's `cargo test --workspace` output and report `ok`.

| # | Requirement | Scenario | Tests (all ok) |
|---|---|---|---|
| 1 | Clock | Drift | `clock::tests::correct_re_anchors_and_reports_the_drift`, `clock::tests::playing_on_the_side_reports_position_and_drift`, `tests::observation::a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip` |
| 2 | Clock | Frozen progress in the tail does not hold the clock back | `clock::tests::a_frozen_reading_in_the_tail_does_not_pull_the_clock_back`, property `clock::properties::a_tail_reading_never_pulls_the_clock_back`, `tests::observation::a_stuck_end_is_held_until_the_grace_and_then_paused` |
| 3 | Clock | A seek back outside the tail is followed | `clock::tests::a_reading_behind_the_clock_outside_the_tail_is_followed`, `tests::scenarios::a_seek_back_on_the_last_track_is_followed_to_the_later_end` |
| 4 | Runout | Side ends | `tests::observation::a_clean_stop_at_the_end_is_played_through_without_a_pause`, `tests::scenarios::a_side_that_ends_reaches_runout_whatever_shape_the_end_takes`, `runtime::tests::side::a_side_runs_out_by_itself_with_no_pause_and_waits`, `tests::scenarios::nothing_plays_after_runout_until_the_listener_flips_and_drops` |
| 5 | Runout | The last track plays to its end | `clock::tests::the_last_track_playing_to_its_end_is_never_a_runout`, property `clock::properties::the_last_track_playing_on_the_side_before_its_end_is_never_a_runout`, `tests::scenarios::the_last_track_is_never_paused_before_the_side_ends` |
| 6 | Runout | Frozen progress in the tail is not yet a runout | `clock::tests::a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (the 621,499 assertion is `Playing`), `tests::observation::a_stuck_end_is_held_until_the_grace_and_then_paused` |
| 7 | Runout | A clean stop back on the first track is the runout and is played through | `clock::tests::a_clean_stop_on_the_first_track_in_the_tail_is_the_end`, `tests::observation::a_clean_stop_at_the_end_is_played_through_without_a_pause`, property `clock::properties::a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` |
| 8 | Runout | A player stuck at the end is paused after the grace | `clock::tests::a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (621,500 is `Runout { Stuck }`), `tests::observation::a_stuck_end_is_paused_and_logged`, `tests::scenarios::a_stuck_end_is_paused_when_the_grace_runs_out`, `runtime::tests::side::a_stuck_end_is_paused_when_the_grace_runs_out` (one pause at end + 1.5 s, not playing, completed) |
| 9 | Runout | Spotify continues | `clock::tests::another_item_means_the_side_ran_out`, `runtime::tests::faults::a_spotify_that_jumps_to_other_content_is_paused`, `runtime::tests::side::spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` |
| 10 | Runout | A listener's pause on the last track lifts the needle | `clock::tests::a_stop_before_the_tail_is_a_pause_on_any_track`, `tests::observation::a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip`, `tests::scenarios::a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` |
| 11 | Runout | A pause near the start is not a runout | `tests::observation::pausing_in_the_player_lifts_the_needle_where_it_stopped` (near-start case), property `clock::properties::before_the_tail_a_stop_on_the_side_is_a_pause` |
| 12 | Runout | A pause inside the tail counts as the runout | `clock::tests::a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end`, property `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` |
| 13 | Runout | No active player at the end is the runout, not a fault | `clock::tests::no_player_is_the_end_in_the_tail_and_a_missing_device_before_it`, `tests::observation::no_player_at_the_end_is_the_runout_not_a_fault`, `runtime::tests::side::no_player_at_the_end_is_the_runout_not_a_fault` |
| 14 | Runout | No item at the end is the runout | `clock::tests::another_item_means_the_side_ran_out` (third case), `tests::observation::an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause`, property `clock::properties::an_item_that_is_not_on_the_side_is_always_a_runout` |
| 15 | Runout | No active player before the tail still lifts the needle | `clock::tests::no_player_is_the_end_in_the_tail_and_a_missing_device_before_it` (617,999 case), `tests::observation::a_missing_device_lifts_the_needle_and_says_so` |
| 16 | Runout | No item while playing before the tail is an item not on the side | `clock::tests::no_item_while_playing_is_off_side_at_any_time` (see S2) |
| 17 | Runout | Something that starts after a clean stop is paused again | `tests::scenarios::if_the_player_starts_up_again_during_runout_it_is_paused_again` (against the clean-stop default) |
| 18 | Runout | A seek forward is not played through | `tests::scenarios::a_jump_made_in_the_player_counts_as_a_skip_only_when_forward`, property `tests::properties::a_skip_anywhere_keeps_the_album_from_being_logged`, `tests::scenarios::a_seek_into_the_tail_ends_like_the_natural_end` (completed and skipped). No separate `a_seek_forward_then_runout_by_the_clock_is_not_played_through` was added; apply-progress records why (existing tests already pin it) |
| 19 | Runout | A seek into the tail behaves like the natural end | `tests::scenarios::a_seek_into_the_tail_ends_like_the_natural_end` |

Also outside the delta: main spec scenario "The side still stops by itself after a correction" is covered by `runtime::tests::landing::after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` (ok). Its wording fix is task 6.4, still open for archive.

Result: 19 of 19 scenarios have at least one passing named test. No scenario without a passing test.

## Code against the design and the ten decisions

Read in full: `clock.rs` (`read`, constants, `RunoutCause`, `Reading`), `machine.rs` (`on_snapshot`, `run_out`, `tick_after`), the driver arm.

- Constants: `RUNOUT_TAIL_MS` 2,000, `RUNOUT_GRACE_MS` 1,500, `FINAL_CHECK_DELAY = Duration::from_millis(RUNOUT_GRACE_MS)`. `RUNOUT_MARGIN_MS`, `RunoutCause::LastTrackEnding` and `LastTrackStopped` no longer exist anywhere under `crates` or `src-tauri`. `RunoutCause` is `Ended`, `Stuck`, `OffSide` as designed.
- `read(layout, estimated_ms, Option<&PlaybackSnapshot>)` follows the verdict table row by row: 204 in the tail is `Ended`, before it `NoPlayer`; off-side or no item while playing is `OffSide` at any time; stopped in the tail is `Ended` (also the first track at 0); stopped before the tail is `Paused` on any track; last track playing in the tail is `Stuck` once `at >= length + grace`, otherwise the tail hold (`Playing { side_ms: estimated }` when the measured position is behind the clock); everything else follows the player. The verdict position is `max(estimated, measured)`.
- `on_snapshot` has the designed order: settle and landing guards, layout, estimate, `read`, `NoPlayer` lifts the needle with `Fault::NoDevice`, skip check on the reading's position, `clock.correct`, then dispatch. A clean stop's progress 0 never reaches the clock.
- `run_out` pauses only when the deciding snapshot says the player plays, emits `StuckAtEnd` after `Pause` when the cause is `Stuck`, and keeps the `completed` formula on the verdict position. A runout that later sees the player playing sends `Pause` again (unchanged rule).
- `tick_after` targets `expected_end(length + RUNOUT_GRACE_MS)`.
- Driver: one `info!` line for `Effect::StuckAtEnd`, side letter only, no track data.
- Spec Clock and Runout requirement text matches this behavior; the adapters, IPC and UI are untouched (no diff in `ui/`).
- Decision 1A (accept and document crossfade): `docs/development.md` Crossfade bullet and `docs/v2-ideas.md` section exist; after commit `ea805b5` they say crossfade can leave a side stuck, matching the live result (see W2). Decision 3A, 4A, 5A, 6 and 7A are the verdict rows above. Decision 9A became four slices with the cut and 2a/2b/2c; each PR's authored count is recorded (394 for slice 3, 297 for slice 4, 65, 400 and 159 for slice 2, 358 for slice 1), all at or under 400, so no size exception was used. Decision 10 is Phase 5.
- Whole change, authored lines outside `openspec/` from `43b485f` to HEAD: 1,317 added, 248 deleted (1,565), tests included, above the 950 to 1,230 forecast mainly through slice 1 and the example (212 lines against 60 to 90).

## Strict TDD compliance

| Check | Result | Details |
|---|---|---|
| TDD Cycle Evidence reported | pass | tables for slice 1, slice 2 (unit 2A), slice 3 and slice 4 in apply-progress.md, plus RED text per row |
| Tests exist for the tasks | pass | every row's test file exists and every named test appears in this run |
| RED recorded | pass | observed failure text recorded for each slice; accepted compile-error REDs are the ones the ledgers allow; guard rows are marked GREEN on arrival |
| GREEN confirmed now | pass | 845 passed, 0 failed in this run |
| Triangulation | pass | boundaries 617,999/618,000, 621,499/621,500, hold versus forward correction, four end shapes, one and two sides |
| Safety net | note | slice 3 records that no separate run was made before its first edit (the base was the merged slice 2 tip, recorded green); see S3 |
| Dropped tests | pass | comparing function names of every changed `.rs` file at `43b485f` and at HEAD, exactly 7 names are gone: `stopping_on_the_last_track_is_a_runout`, `stopping_on_the_last_track_after_a_jump_is_a_runout_that_was_skipped_into` (slice 2 ledger) and `the_last_track_near_its_end_is_always_a_runout`, `the_last_track_ends_the_side_within_the_margin`, `the_forced_check_comes_after_the_side_should_have_ended`, `a_side_that_ends_is_paused_and_waits`, `a_side_runs_out_pauses_once_and_waits` (slice 3 ledger). 49 names are new. Nothing else was dropped. (`the_runout_tail_is_the_last_two_seconds_of_the_side` was a 2b name replaced in 2c by `the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half`, as apply-progress records; it was never in `43b485f`.) |

Counts at the base `43b485f`: `elepe` lib 344, `elepe-core` 246, example `side` 9. Now 348, 268, 12.

Assertion quality: a pattern search over the changed test files found no tautologies or assertion-free tests. The runtime tests assert exact pause instants, state, listens and what was served. Property tests draw across layouts and shapes. No ghost loops found in the new tests (the shape loops iterate a fixed non-empty array).

## Commit hygiene

22 commits between `43b485f` and HEAD (16 authored by Arnia, 6 GitHub merge commits for PRs #87 to #92). A search of every commit message for co-author trailers, "Claude", "Anthropic", "generated with", "noreply@", session links and similar found nothing. All subjects are Conventional Commits or the GitHub merge subject. No AI attribution.

## Phase 5 results, as apply-progress.md records them

Live runs were made with the maintainer's OK for each run, on a 22-track album other than Deltron 3030, side D (6 consecutive tracks), built from `main` at `a08f0e3`.

- 5.2, crossfade off, started on the last track: passed through the driver. Clean stop on side track 1 at 0.0 s, runout +0.1 s from the expected end, no pause sent, `completed=true`, the last track listed in recently played.
- 5.3, crossfade on at 1 s, started on the last track: clean stop, no pause, `completed=true`, listed.
- 5.3 repeat, crossfade on, started on the last track minus 1 (the repeat the task allows): clean stop again, no pause, `completed=true`, listed. The stuck end the task expected did NOT appear in any live run. The task is ticked with the note "Differs from the expectation".
- Consequence recorded: the pause after the grace (the stuck end) is covered by core and runtime tests only. It has not been seen acting against real Spotify. The code stays as a safety net; docs and two doc comments were reworded to say crossfade can leave a side stuck, not that it always does. The cause hypothesis (consecutive album tracks may not crossfade) is from one run on one album and is not confirmed.
- 5.5: run by the orchestrator, not the maintainer. The maintainer was away and delegated the check, accepting as passed what could not be run. It was run in the release app with crossfade on (1 s) on another album: pause from Spotify 41 s into the last track lifted the needle at 15:29 of 16:42 with no fault; resume went on from 15:29; left to end by itself it reached runout at 16:42 and was still at runout 15 s later; the side listen is `completed = 1` (`skipped = 1` because it started at the last track); after a restart the last track is in the database and first in the History panel. The crossfade-off part was not run in the app; the evidence for crossfade off is run 5.2 through the driver only.
- Seen outside this change: the History panel reads its list at launch and when the deck goes back to idle, not when an import lands; noted in `docs/v2-ideas.md`.

## Findings

### CRITICAL

None.

### WARNING

- W1. Task 5.5 is ticked `[x]` in tasks.md although the task says it is ticked only by the maintainer, and task 6.2 says a pending 5.5 blocks archive. The tick rests on the maintainer's delegation, the check ran only with crossfade on, and the crossfade-off part was not run in the app. The archive gate (6.3, "once 5.5 is ticked by the maintainer") is therefore a maintainer decision: the tick exists but the evidence is narrower than the task text.
- W2. The stuck end (spec scenario 8, the pause after the grace, and the `StuckAtEnd` log line) has never been seen against real Spotify. Three live runs with crossfade off and on all stopped cleanly. The proposal's success criterion "a stuck end paused and never left playing (5.3, 5.5)" is met by tests only. The proposal and design keep the original wording that crossfade leaves a side stuck, as a record of what was known then; the docs now say it can.

### SUGGESTION

- S1. `run_out` emits `StuckAtEnd` only when a `LogSide` was produced (`self.listen` returned a listen), while the design says "when the cause is `Stuck`". In practice a stuck end always has a listen, so no test or scenario is affected.
- S2. Scenario 16 (no item while playing before the tail is paused at that poll) is pinned at the read level (`no_item_while_playing_is_off_side_at_any_time`, an `OffSide` runout) and by the property "a runout pauses exactly when the snapshot says the player plays", but no machine-level observation test names the `Pause` effect for that exact case. Not a gap in the spec map, only a thinner pin.
- S3. Slice 3 recorded no separate safety-net run before its first edit; the green baseline is the recorded merged slice 2 tip, and the RED pass at 3.12 showed every other test passing. The strict TDD module asks for a safety net per row; this one is documented by reference rather than observed.
- S4. Task 6.4 (the one-word "paused" to "stopped" fix in `openspec/specs/turntable-playback/spec.md`) is still open and belongs to the archive commit; the covering test passes. Also, 4C came to 212 authored lines against a 60 to 90 estimate (recorded in apply-progress.md with the reason).

## Limitations

- No coverage tool was run.
- The `side` example was not run and no Spotify request was made by this verify; Phase 5 results are quoted from apply-progress.md, not re-observed.
- Whether crossfade off passes in the app (not through the driver) is untested.

## Recommended next step

Archive (`sdd-archive`) once the maintainer accepts W1 and W2 as recorded: no CRITICAL finding, all gates green, every scenario covered by a passing test. Task 6.4 goes in the archive commit.
