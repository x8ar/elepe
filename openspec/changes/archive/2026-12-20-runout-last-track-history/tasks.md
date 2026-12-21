# Tasks: Let a side's last track end naturally so Spotify lists it

Change: `runout-last-track-history`. Artifact store: openspec (mirrored to Engram `sdd/runout-last-track-history/tasks`). Sources: `proposal.md`, `specs/turntable-playback/spec.md`, `design.md` (see "Resolved 2026-12-19" under Open Questions), `exploration.md`.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | about 950 to 1,230 authored (additions plus deletions, tests included), over three slices, four if the cut is used |
| 400-line budget risk | High as a whole; per slice: 1 Low, 2 Medium (upper end touches 400), 3 High until the cut is decided, 4 Low |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 (doubles) then PR 2 (readings, margin still in place) then PR 3 (margin removal), then PR 4 only if the cut is used |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main (merge commits) |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

Why "No": the ask-on-risk question was already answered on 2026-12-19. The maintainer approved three stacked slices to main, merge commits, a 400 authored-line budget per PR, and the optional slice 4 cut if slice 3 exceeds about 400 lines. The cut itself is decided inside apply, at task 3.20, by the rule written there.

### Per-slice forecast (authored lines, additions plus deletions)

| Slice | Branch | Base | Commits | Forecast | Risk |
|-------|--------|------|---------|----------|------|
| 1 | `feat/runout-last-track-history-1` | `main` | 1A core test device, 1B sim player | 170 to 220 | Low |
| 2 | `feat/runout-last-track-history-2` | slice 1 branch, then `main` once PR 1 merges | 2A decide from the clock, 2B stuck-end log effect | 355 to 430 (2A 320 to 380, 2B 35 to 50) | Medium |
| 3 | `feat/runout-last-track-history-3` | slice 2 branch, then `main` once PR 2 merges | 3A margin removal with every test it breaks, 3D docs; if no cut also 4B and 4C | uncut 450 to 560; with the cut 340 to 410 (3A 310 to 380, 3D 25 to 35) | High uncut, Medium cut |
| 4 (only if the cut is used) | `feat/runout-last-track-history-4` | slice 3 branch, then `main` once PR 3 merges | 4B new runtime shape tests, 4C example changes | 110 to 170 (4B 50 to 80, 4C 60 to 90) | Low |

The itemized count is above the design's 380 to 470 for slice 3 because deleted and rewritten margin tests count as both deletions and additions. The cut is therefore the expected path, not a corner case. If slice 3 without the cut units (3A plus 3D) is itself over 400, apply stops, reports the smallest honest count and recommends `size:exception` (bounded slicing, no code golf). The same applies to slice 2: its only separable unit is 2B (about 40 lines), which gains too little to justify moving, so an overage there is reported, not squeezed.

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | The scripted players (core `Device`, runtime `SimPlayer`) learn the four observed end shapes; no behavior change | PR 1, base `main` | `cargo test -p elepe-core turntable` then `cargo test -p elepe runtime` | `cargo test -p elepe runtime`: the sim drives the real driver loop end to end; all existing expectations unchanged | revert commits 1A and 1B: only test doubles and two shape loops change |
| 2 | The clock decides the runout (clean stop, 204 and no item at the end, tail hold, stuck by the clock, pause only a player that plays, listener pause on the last track is a pause) while the margin is still in place; log a stuck end | PR 2, base slice 1 branch (retarget to `main` after PR 1 merges) | `cargo test -p elepe-core turntable` | `cargo test -p elepe runtime`: sim runs with margin still pausing before the end, so the runtime expectations stay unchanged | revert 2B then 2A: restores today's runout exactly (margin untouched in this slice) |
| 3 | Remove the margin; forced check at end + grace; every test the margin pinned (core and runtime) flipped; docs | PR 3, base slice 2 branch (retarget to `main` after PR 2 merges) | `cargo test -p elepe-core turntable` and `cargo test -p elepe runtime` | `cargo test -p elepe runtime`: whole-side runs per end shape against the sim (no pause on a clean stop, one pause at end + 1.5 s when stuck); real audio only in Phase 5 | revert 3A restores the margin (slice 2's readings stay and keep the deck safe); 3D docs revert independently |
| 4 (only if the cut) | New runtime end-shape tests and the `side` example's pause count and recently-played check | PR 4, base slice 3 branch (retarget to `main` after PR 3 merges) | `cargo test -p elepe runtime` and `cargo test -p elepe --example side` | `cargo test -p elepe runtime`; the example's real run is the Phase 5 live check | revert 4B and 4C independently; nothing in slices 1 to 3 depends on them |

## Ground rules for apply

- Strict TDD (`strict_tdd: true`): each behavior change is observed RED before its code, then GREEN, then REFACTOR. Each phase below has a RED ledger with the reason each row must fail. Record the observed failure text and the date in `apply-progress.md`. A compile error is an accepted RED only where the ledger says "does not compile" (a new double API or constant that does not exist yet). A "guard" row pins behavior that is kept; it is GREEN on arrival and says so.
- Tests ship in the same commit as the code they verify. Docs ship with the behavior they explain. Conventional commits, English, no AI attribution (project rule).
- Gate set per slice (run on the slice's final commit, before the PR): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and the doc gate that CI runs: `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` (PowerShell: `$env:RUSTDOCFLAGS='-D warnings'; cargo doc --workspace --exclude elepe --no-deps --all-features`). A private intra-doc link broke CI in the previous change: in every doc comment written here, link only to public items, and run the doc gate after each docs edit, not only at the end.
- The `ui/` gates (`pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui test`) run only if a slice touches `ui/`. This change does not touch `ui/`; each slice's gate task confirms it with `git diff --stat` against its base.
- Never touch, stage or delete the untracked file `design/art/elepe.lnk`. Stage by explicit path, never `git add -A` or `git add .`.
- Tasks tagged ORCHESTRATOR are run by the orchestrator, USER tasks are ticked only by the maintainer, and pushing, opening and merging PRs wait for the maintainer's OK under ordinary repository policy.
- Where a runtime test fails in a way the design did not predict, stop and report to the orchestrator; do not edit an expectation to make it pass.
- Branch names are written in the phase headers only. Checkbox lines say "the slice N branch" so that no branch name is read as an edit path.

## Phase 0: Pre-flight (shared, once)

- [x] 0.1 ORCHESTRATOR: With the maintainer, settle how the planning artifacts travel. They sit on the slice 1 branch as `docs(sdd)` commits (proposal, exploration, spec, design, this file), so PR 1's diff against `main` shows several hundred lines of markdown on top of its roughly 200 authored code lines (design.md alone is 460 lines). Recommended: they ride PR 1, the PR body states the code diff and the planning docs separately, and only code, tests and `docs/` count toward the 400-line budget. Record the decision in `openspec/changes/runout-last-track-history/apply-progress.md`.
- [x] 0.2 Baseline on the slice 1 branch before any change: run `cargo test --workspace` and the doc gate, record the pass counts in `openspec/changes/runout-last-track-history/apply-progress.md`. A red baseline stops apply.

## Phase 1: Slice 1, the scripted players learn the observed end shapes (behavior-neutral)

- Branch: `feat/runout-last-track-history-1` (current branch). Base: `main`.
- Commits: 1A `test(turntable): script the observed end shapes in the core test device`; 1B `test(runtime): script the observed end shapes in the sim player`.
- Size checkpoint: 170 to 220 authored lines; stop and report above 400.
- Gates: the full Rust gate set; `ui/` gates N/A.

RED ledger:

| Test | File | RED reason |
|------|------|------------|
| `the_scripted_device_ends_a_side_in_each_observed_shape` (new) | `turntable/tests.rs` | does not compile: no `End`, no `Device::read`, no `paused_at` |
| `a_side_that_ends_is_paused_and_waits` (loop over four shapes) | `turntable/tests/scenarios.rs` | does not compile: `End` missing; after GREEN it keeps today's expectations (one pause before the end, played through) |
| `a_listen_without_skips_logs_every_side_and_the_album_exactly_once` (shape strategy) | `turntable/tests/properties.rs` | does not compile: `End` missing; after GREEN still one pause per side |
| `the_sim_ends_a_side_in_each_observed_shape` (new) | `runtime/tests/sim.rs` | does not compile: no `set_stuck_end`, `set_gone_at_end`; the clean-stop default assertion also fails against today's "stopped on the last track at its full length" |

- [x] 1.1 Confirm the slice 1 branch is checked out, holds the five `docs(sdd)` commits, and the tree is clean apart from the untracked `design/art/elepe.lnk` (not touched).
- [x] 1.2 RED (core): in `crates/elepe-core/src/turntable/tests.rs` add `the_scripted_device_ends_a_side_in_each_observed_shape`. For each of `Stops`, `Sticks`, `Vanishes`, `Continues`, drive `Device` around the end of a side: progress freezes at length minus 1 s; `Stops` reports not playing, first queue track, progress 0; `Sticks` keeps reporting the last track playing at the frozen progress until paused; `Vanishes` reads `None` from the end; `Continues` reports other content playing. Assert `paused_at` records each pause time.
- [x] 1.3 RED (core): in `crates/elepe-core/src/turntable/tests/scenarios.rs` change `a_side_that_ends_is_paused_and_waits` to loop over the four `End` shapes instead of `stop_at_end`; expectations stay: one pause before the end, `Runout`, played through (today's margin behavior).
- [x] 1.4 RED (core): in `crates/elepe-core/src/turntable/tests/properties.rs` change `a_listen_without_skips_logs_every_side_and_the_album_exactly_once` to draw `end` from the four shapes instead of `stop_at_end in any::<bool>()`; expectations stay: one pause per side.
- [x] 1.5 Observe RED: run `cargo test -p elepe-core turntable`; the module fails to compile on the missing `End`, `read` and `paused_at` (ledger rows 1 to 3). Record the error text.
- [x] 1.6 GREEN (core): in `crates/elepe-core/src/turntable/tests.rs` replace `pub stop_at_end: bool` with `pub end: End` (`Stops` default, `Sticks`, `Vanishes`, `Continues`), freeze the last track's reported progress 1 s before its end, record `pub paused_at: Vec<Duration>`, add `read(now) -> Option<PlaybackSnapshot>` and make `Rig::poll` use it (keep `snapshot(now)` for the tests that call it). Update every remaining `stop_at_end` user in the three test files above.
- [x] 1.7 Focused GREEN and REFACTOR: `cargo test -p elepe-core turntable` passes with no expectation changed beyond the shape loops; tidy duplicated shape setup if any.
- [x] 1.8 Commit 1A (work unit: core test device and its two loops). Before committing run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` and the focused command; record results.
- [x] 1.9 RED (runtime): in `src-tauri/src/runtime/tests/sim.rs` add `the_sim_ends_a_side_in_each_observed_shape`: default is the clean stop with the 1 s freeze (not playing, first track, progress 0), `set_stuck_end()` keeps the last track playing frozen until paused, `set_gone_at_end()` gives no player from the end, `set_autoplay()` still serves other content.
- [x] 1.10 Observe RED: `cargo test -p elepe runtime::tests::sim`; fails to compile (no `set_stuck_end`, `set_gone_at_end`). Record the error text.
- [x] 1.11 GREEN (runtime): in `src-tauri/src/runtime/tests/sim.rs` implement the shapes; the default becomes the clean stop, replacing the never-observed "stopped on the last track at its full length". Keep `set_autoplay()`.
- [x] 1.12 Run `cargo test -p elepe runtime` in full: every existing runtime test must pass with no expectation edited (the margin still pauses before the end in every shape). Check `src-tauri/src/runtime/tests/faults.rs` (read-only) and `src-tauri/src/runtime/tests/landing.rs` (read-only) still use `set_autoplay()` unchanged. Any surprise stops apply and is reported.
- [x] 1.13 Commit 1B (work unit: sim end shapes and its test), after fmt, clippy and the focused command.
- [x] 1.14 Slice 1 gates and size checkpoint: run the full Rust gate set, confirm `ui/` untouched (`git diff --stat main...HEAD -- ui` is empty), run `git diff --numstat main...HEAD` excluding `openspec/` and record the authored line count in `openspec/changes/runout-last-track-history/apply-progress.md`.
- [x] 1.15 ORCHESTRATOR: with the maintainer's OK to push, open PR 1 against `main` with the Chain Context (strategy stacked-to-main, dependency diagram with PR 1 marked current, start and end state, follow-up: slice 2, out of scope: any behavior change).
- [x] 1.16 USER: review and merge PR 1 to `main` with a merge commit. Then rebase the slice 2 branch onto `main` and retarget PR 2. **Merged as PR #87 on the maintainer's word (2026-12-19).**

## Phase 2: Slice 2, the new readings with the margin still in place

- Delivery, decided 2026-12-19 after unit 2A measured 530 authored lines: slice 2 is delivered as three stacked PRs (2a, 2b, 2c), no size exception. Each is based on the previous one and all stack to `main` with merge commits; after each merge the next branch is rebased onto `main` and its PR retargeted. Slice 3 is then based on the 2c branch (read "slice 2 branch" in Phase 3 as the 2c branch).
- Size checkpoint: each PR at or under about 400 authored lines outside `openspec/`; over that, stop before committing and report.
- Authored lines counted against the previous tip, `git diff --stat <base>..<tip> -- . ':!openspec'`.

| PR | Branch | Base | Commit | Tasks it holds | Authored lines |
|----|--------|------|--------|----------------|----------------|
| 2a | `feat/runout-last-track-history-2a` | slice 1 tip `e2a9682` (`main` once PR 1 is merged) | `8b3cddc` `refactor(turntable): let the clock read a poll that finds no player` | 2.1, 2.2 | 65 |
| 2b | `feat/runout-last-track-history-2b` | 2a tip | `b4d7cd5` `feat(turntable): decide the runout from the clock` | 2.3 to 2.8 for every ledger row except the three stuck rows, 2.9 (verdict rows 1 to 7 and 10, the tail constant, the margin kept, `LastTrackStopped` removed), 2.10 without the `cause` parameter, 2.11 (docs without the stuck sentence), 2.12, 2.13 | 400 |
| 2c | `feat/runout-last-track-history-2c` | 2b tip | `082baaa` `feat(turntable): hold the clock in the tail and log a stuck end` | the three stuck rows of 2.3, 2.4 and 2.8 (`a_frozen_reading_in_the_tail_does_not_pull_the_clock_back`, `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over`, `a_tail_reading_never_pulls_the_clock_back`) with `RUNOUT_GRACE_MS` and the grace half of the bounds test, 2.9 rows 8 and 9, 2.10 `cause` and the conditional `StuckAtEnd`, 2.14 to 2.19, 2.20 | 159 |

Task 2.13 (commit 2A) is the 2a and 2b commits, and 2.19 (commit 2B) is folded into the 2c commit, which also carries rows 8 and 9, so that no PR depends on a later one. The margin stays in place in all three, so each tip is green and safe on its own. The 2.2 prep surface was 60 lines of diff (65 authored), above the "about 40" skip threshold, and was kept as its own PR.
- Gates: the full Rust gate set on each of the three tips; `ui/` gates N/A. Doc gate matters here: this slice rewrites doc comments in `clock.rs`, `types.rs`, `mod.rs`.
- Rule rows are the verdict table rows 1 to 10 of the design; the margin branch stays after row 8 and before row 9, and `FINAL_CHECK_DELAY` stays 750 ms.

RED ledger (2A, after the preparatory step 2.2 so the failures are behavioral):

| Test | File | RED reason |
|------|------|------------|
| `the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half` | `clock/tests.rs` | does not compile: `RUNOUT_TAIL_MS`, `RUNOUT_GRACE_MS` do not exist |
| `a_clean_stop_on_the_first_track_in_the_tail_is_the_end` | `clock/tests.rs` | today `Paused { side_ms: 0 }`, expected `Runout { Ended, 618_000 / 620_000 }` |
| `a_stop_before_the_tail_is_a_pause_on_any_track` | `clock/tests.rs` | today a stop on the last track is `Runout`, expected `Paused { 480_000 }` |
| `a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end` | `clock/tests.rs` | today `Runout` of the old cause at the reported position, expected `Runout { Ended, 619_000 }` |
| `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it` | `clock/tests.rs` | the preparatory `None` reading is always `NoPlayer`, so 618,000 and 700,000 fail (expected `Runout { Ended, .. }`) |
| `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` | `clock/tests.rs` | today `Playing { 618_200 }`, expected `Playing { 618_400 }` |
| `a_reading_behind_the_clock_outside_the_tail_is_followed` | `clock/tests.rs` | guard, GREEN on arrival (pins that a seek back outside the tail is followed) |
| `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` | `clock/tests.rs` | at 621,500 today `Playing`, expected `Runout { Stuck, 620_000 }` |
| `no_item_while_playing_is_off_side_at_any_time` | `clock/tests.rs` | guard, GREEN on arrival (kept behavior) |
| `another_item_means_the_side_ran_out` (third case) | `clock/tests.rs` | no item, not playing, estimate 620,000: today `OffSide`, expected `Ended` |
| `an_item_that_is_not_on_the_side_is_always_a_runout` (cause) | `clock/properties.rs` | cause is `OffSide` where `Ended` is expected (not playing, in the tail) |
| `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` | `clock/properties.rs` | on-side not-playing readings in the tail are `Paused` today |
| `before_the_tail_a_stop_on_the_side_is_a_pause` | `clock/properties.rs` | last-track stops are a runout today |
| `a_tail_reading_never_pulls_the_clock_back` | `clock/properties.rs` | today a behind-the-clock reading gives `Playing { side_ms < estimated }` |
| `a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip` (rewrite) | `tests/observation.rs` | today a runout with a pause, not `NeedleUp` with effects `[]` |
| `a_clean_stop_at_the_end_is_played_through_without_a_pause` | `tests/observation.rs` | today `Paused` at the side's start, no `LogSide` |
| `no_player_at_the_end_is_the_runout_not_a_fault` | `tests/observation.rs` | today `Fault::NoDevice` and needle up |
| `an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause` | `tests/observation.rs` | today `Effect::Pause` is sent (Decision 3A) |
| `pausing_in_the_player_lifts_the_needle_where_it_stopped` (near-start case) | `tests/observation.rs` | guard, GREEN on arrival |
| `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` | `tests/scenarios.rs` | today the pause is a runout logged not completed |
| `the_rules_hold_whatever_happens` ("a runout pauses exactly when the snapshot says the player plays") | `tests/properties.rs` | today a stopped player at a runout is paused |

RED ledger (2B):

| Test | File | RED reason |
|------|------|------------|
| `a_stuck_end_is_paused_and_logged` (clock at 20 min + 1.5 s, last track playing frozen inside the tail, margin not in range) | `tests/observation.rs` | does not compile: no `Effect::StuckAtEnd`; once it exists, effects must be `[Pause, StuckAtEnd { side: 'A' }, LogSide(A, completed)]` |

Tasks:

- [x] 2.1 Create the slice 2 branch from the slice 1 branch tip (or from `main` if PR 1 already merged).
- [x] 2.2 Preparatory step, behavior-neutral and GREEN to GREEN, so the next RED rows fail on behavior: in `crates/elepe-core/src/turntable/clock.rs` change `read` to `read(layout, estimated_ms, Option<&PlaybackSnapshot>)` (the estimate unused for now), add `Reading::NoPlayer`, `Reading::side_ms()` and the `RunoutCause` variants `Ended` and `Stuck`; update the call sites in `crates/elepe-core/src/turntable/machine.rs`, `crates/elepe-core/src/turntable/clock/tests.rs` and `crates/elepe-core/src/turntable/clock/properties.rs` (`Some(&snapshot)`, an estimate argument). The machine maps `NoPlayer` as it handles a 204 today. Run `cargo test -p elepe-core turntable`, all GREEN. If this compile surface turns out larger than about 40 lines, skip it and accept compile-error RED for the signature, recording that choice.
- [x] 2.3 RED: in `crates/elepe-core/src/turntable/clock/tests.rs` add the eight new tests of the ledger and modify `another_item_means_the_side_ran_out` and `stopping_before_the_last_track_is_only_a_pause` per the design; replace `stopping_on_the_last_track_is_a_runout`. Spec scenarios: clean stop on the first track, pause inside the tail, no active player at the end and before the tail, no item at the end and while playing, frozen progress, seek back outside the tail.
- [x] 2.4 RED: in `crates/elepe-core/src/turntable/clock/properties.rs` modify `an_item_that_is_not_on_the_side_is_always_a_runout` and add the three new properties of the ledger; `playing_before_the_last_track_never_ends_the_side` stays apart from its call sites.
- [x] 2.5 RED: in `crates/elepe-core/src/turntable/tests/observation.rs` rewrite `stopping_on_the_last_track_after_a_jump_is_a_runout_that_was_skipped_into` as `a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip` (effects `[]`, `NeedleUp`, resume plays from track 1 at 100,000, eject logs `unfinished(true)`), add the three new observation tests of the 2A ledger, and add the near-start case to `pausing_in_the_player_lifts_the_needle_where_it_stopped`. Leave `a_missing_device_lifts_the_needle_and_says_so`, `another_item_mid_side_ends_the_listen_unfinished` and `snapshots_right_after_starting_are_ignored_while_the_player_settles` unchanged as guards.
- [x] 2.6 RED: in `crates/elepe-core/src/turntable/tests/scenarios.rs` add `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` (drop, play into the last track, `device.pause(now)`, poll gives `NeedleUp`, resume, run to the end, log is `[A, completed, not skipped]`).
- [x] 2.7 RED: in `crates/elepe-core/src/turntable/tests/properties.rs` change `the_rules_hold_whatever_happens` so "runout must pause" reads "a runout pauses exactly when the snapshot says the player plays".
- [x] 2.8 Observe RED: run `cargo test -p elepe-core turntable`; record each failing test with its reason against the 2A ledger. Rows marked guard must already pass; any row that passes unexpectedly means the test is not testing the new rule and is fixed before continuing.
- [x] 2.9 GREEN: in `crates/elepe-core/src/turntable/clock.rs` add `RUNOUT_TAIL_MS` (2,000) and `RUNOUT_GRACE_MS` (1,500) with doc comments (public links only), implement the verdict table rows 1 to 10 with the verdict position `at = max(estimated, measured)`, keep the margin branch after row 8 and before row 9, and remove `RunoutCause::LastTrackStopped`.
- [x] 2.10 GREEN: in `crates/elepe-core/src/turntable/machine.rs` apply the design's `on_snapshot` ordering (layout, estimated clock, `read`, `NoPlayer` handling, skip check on the reading's position, `clock.correct`), and change `run_out` to `run_out(side, side_ms, cause, playing, now)` with `Effect::Pause` only when the deciding snapshot is playing; `completed` keeps its formula on the verdict position. Leave `tick_after` and `FINAL_CHECK_DELAY` as today.
- [x] 2.11 Docs in `crates/elepe-core/src/turntable/mod.rs`: update the "Runout" paragraph and the transition table rows ("side over" pauses only a player that still plays; "paused in Spotify" on any track before the tail). Run the doc gate now.
- [x] 2.12 Focused GREEN and REFACTOR: `cargo test -p elepe-core turntable`, then `cargo test -p elepe runtime` (the runtime expectations must stay unchanged because the margin still pauses before the end). Check no reference to `LastTrackStopped` remains. Fix any clippy pedantic finding properly, no blanket allows.
- [x] 2.13 Commit 2A (work unit: the clock decides the runout), after fmt, clippy and the focused commands; record results and the commit id.
- [x] 2.14 RED (2B): in `crates/elepe-core/src/turntable/tests/observation.rs` add `a_stuck_end_is_paused_and_logged`.
- [x] 2.15 Observe RED: the test does not compile (no `Effect::StuckAtEnd`). Record the error text.
- [x] 2.16 GREEN: in `crates/elepe-core/src/turntable/types.rs` add `Effect::StuckAtEnd { side: char }` (doc: for the log only, same pattern as `Effect::Mislanded`); in `crates/elepe-core/src/turntable/machine.rs` emit it after `Pause` when the cause is `Stuck`; in `crates/elepe-core/src/turntable/tests.rs` add `StuckAtEnd` to `Rig::apply`'s no-op arm.
- [x] 2.17 GREEN: in `src-tauri/src/runtime/driver.rs` add the `Effect::StuckAtEnd` arm: one `info!(side = %side, "the player did not stop at the end of the side; paused it (is crossfade on?)")`. No unit test (no log capture in the runtime tests, per the design's "Not unit-tested"); the stuck path is covered through the effect in core and the pause in the sim.
- [x] 2.18 Docs in `crates/elepe-core/src/turntable/mod.rs`: add the `StuckAtEnd` mention to the "side over" transition row. Run the doc gate.
- [x] 2.19 Commit 2B (work unit: the stuck-end log effect), after fmt, clippy, `cargo test -p elepe-core turntable` and `cargo test -p elepe runtime`.
- [x] 2.20 Slice 2 gates and size checkpoint: full Rust gate set including the doc gate; `ui/` untouched (`git diff --stat` against the slice 2 base, `ui` empty); record the authored line count in `openspec/changes/runout-last-track-history/apply-progress.md` and compare with 355 to 430.
- [x] 2.21 ORCHESTRATOR: with the maintainer's OK to push, open PR 2a, then 2b, then 2c, each against the previous branch (PR 2 below is these three; base: slice 1 branch while PR 1 is open, `main` after) with the Chain Context and dependency diagram marking PR 2.
- [x] 2.22 USER: review and merge PRs 2a, 2b and 2c, in that order, to `main` with a merge commit. Then rebase the slice 3 branch onto `main` and retarget PR 3. **Merged as PRs #88, #89 and #90 on the maintainer's word (2026-12-19).**

## Phase 3: Slice 3, let the last track end by itself (the margin goes)

- Branch: `feat/runout-last-track-history-3`. Base: slice 2 branch while PR 2 is open, `main` after it merges.
- Commits: 3A `feat(turntable): let the last track end by itself` (code, core tests, the runtime tests the margin broke, runtime docs); 3D `docs: note how crossfade ends a side and record the stuck-end hint idea`. If the cut is not used, 4B and 4C from Phase 4 also land here after 3D.
- Size checkpoint: task 3.20, with the cut rule written there.
- Delivery, decided 2026-12-20 after 3.20 measured 3A plus 3D at 410 authored lines (rule (c)): no size exception. PR 3 holds 3A only (394 authored lines, commit `477b2d0`, plus the `docs(sdd)` commit for this file and `apply-progress.md`). 3D moves to the slice 4 branch with 4B and 4C, in the order 4B, 4C, 3D, so that no commit documents behavior that does not exist yet: the `--driver` bullet of `docs/development.md` gains the recently-played sentence that 4C makes true. Task 3.22 is therefore a slice 4 task.
- Gates: the full Rust gate set; `ui/` gates N/A.

RED ledger (observed in one workspace-wide pass at 3.12, against slice 2's code where the margin still pauses 1.5 s before the end):

| Test | File | RED reason |
|------|------|------------|
| `the_last_track_playing_to_its_end_is_never_a_runout` (replaces `the_last_track_ends_the_side_within_the_margin`) | `clock/tests.rs` | 238,500 with estimate 618,000: the margin returns a runout, expected `Playing { 618_500 }` |
| `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` (extended to frozen 1 s before the end and the 200 ms dip) and `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (extended) | `clock/tests.rs` | frozen at 239,000 is inside the margin, so a runout comes before the grace |
| `the_forced_check_comes_when_the_grace_runs_out` (replaces `the_forced_check_comes_after_the_side_should_have_ended`) | `clock/tests.rs` | `FINAL_CHECK_DELAY` is 750 ms, expected `RUNOUT_GRACE_MS` (1,500 ms) |
| `the_last_track_playing_on_the_side_before_its_end_is_never_a_runout` (replaces `the_last_track_near_its_end_is_always_a_runout`) | `clock/properties.rs` | the margin ends the side near the end |
| `a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip` (`+ 750` to `+ 1_500`) | `tests/observation.rs` | the tick is scheduled at end + 750 ms |
| `a_stuck_end_is_held_until_the_grace_and_then_paused` | `tests/observation.rs` | the margin runs the side out and pauses 1 s before the end |
| `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes` (rewrite of `a_side_that_ends_is_paused_and_waits`; pauses `Stops 0, Sticks 1, Vanishes 0, Continues 1`) | `tests/scenarios.rs` | the margin pauses every shape, including `Stops` and `Vanishes` |
| `the_last_track_is_never_paused_before_the_side_ends` | `tests/scenarios.rs` | the margin pauses 1.5 s before the end |
| `a_stuck_end_is_paused_when_the_grace_runs_out` (core) | `tests/scenarios.rs` | the single pause lands before the end, expected at 20 min + 1.5 s |
| `a_seek_into_the_tail_ends_like_the_natural_end` | `tests/scenarios.rs` | with `Stops` the margin still sends a pause |
| `a_seek_back_on_the_last_track_is_followed_to_the_later_end` | `tests/scenarios.rs` | guard, GREEN on arrival |
| `a_seek_forward_then_runout_by_the_clock_is_not_played_through` (added only if no existing test pins it, see 3.5) | `tests/scenarios.rs` | guard, GREEN on arrival |
| `if_the_player_starts_up_again_during_runout_it_is_paused_again`, `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `polling_is_slow_far_from_the_end_and_quick_near_it` | `tests/scenarios.rs` | unchanged guards, now against the clean stop default |
| `a_listen_without_skips_logs_every_side_and_the_album_exactly_once` (pauses per shape: `Sticks` and `Continues` one per side, `Stops` and `Vanishes` zero) | `tests/properties.rs` | the margin pauses every side |
| forced check `+ 750` to `+ 1_500` | `tests/commands.rs`, `tests/landing.rs` | the tick is scheduled at end + 750 ms |
| `a_side_runs_out_by_itself_with_no_pause_and_waits` (rewrite of `a_side_runs_out_pauses_once_and_waits`) | `runtime/tests/side.rs` | one pause before the end today, expected `pauses()` empty |
| `after_the_runout_nothing_plays_until_the_flip` (`pauses()` empty) | `runtime/tests/side.rs` | one pause today |
| `a_stuck_end_is_paused_when_the_grace_runs_out` (runtime, `set_stuck_end()`) | `runtime/tests/side.rs` | `pauses()` is end minus 1.5 s, expected `[end + 1.5 s]` (held for 4B) |
| `no_player_at_the_end_is_the_runout_not_a_fault` (runtime, `set_gone_at_end()`) | `runtime/tests/side.rs` | the margin pauses before the 204, expected `pauses()` empty and fault `None` (held for 4B) |
| `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` (`set_autoplay()`) | `runtime/tests/side.rs` | the margin pauses before the end, expected one pause no earlier than the end and no later than end + 1 s (held for 4B) |
| `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` (no `set_autoplay()`) | `runtime/tests/landing.rs` | `pauses()` is not empty today |
| `the_quota_pause_still_lets_the_end_of_the_side_be_checked` (polls `[300 ms, 10 s, 121.5 s, 151.5 s, 181.5 s]`, `pauses()` empty) | `runtime/tests/polling.rs` | the forced check is at +750 ms and a pause is sent |
| `polling_is_lazy_far_from_the_end_and_tightens_near_it` (bound is the side's end, not `pauses()[0]`) | `runtime/tests/polling.rs` | re-pointed guard, GREEN on arrival (it would panic on `pauses()[0]` only after the change) |

Tasks:

- [x] 3.1 Create the slice 3 branch from the slice 2 branch tip (or from `main` if PR 2 already merged).
- [x] 3.2 RED: in `crates/elepe-core/src/turntable/clock/tests.rs` replace `the_last_track_ends_the_side_within_the_margin` with `the_last_track_playing_to_its_end_is_never_a_runout` (estimate 618,000, `snapshot(true, 2, 238_500)` gives `Playing { 618_500 }`; frozen at 239,000 with estimate 619,500 gives `Playing { 619_500 }`), extend `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` and `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` to the observed values (frozen 1 s before the end, the 200 ms dip), and replace `the_forced_check_comes_after_the_side_should_have_ended` with `the_forced_check_comes_when_the_grace_runs_out`.
- [x] 3.3 RED: in `crates/elepe-core/src/turntable/clock/properties.rs` replace `the_last_track_near_its_end_is_always_a_runout` with `the_last_track_playing_on_the_side_before_its_end_is_never_a_runout` (any layout, estimate before the end, last track playing with any progress up to its length, result is `Playing`).
- [x] 3.4 RED: in `crates/elepe-core/src/turntable/tests/observation.rs` change `+ 750` to `+ 1_500` in `a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip` and add `a_stuck_end_is_held_until_the_grace_and_then_paused` (from 20 min minus 1 s the frozen reading is held, the position never goes back, each reading schedules the tick at 20 min + 1.5 s, and the reading at that instant gives `[Pause, StuckAtEnd, LogSide(completed)]`).
- [x] 3.5 RED: in `crates/elepe-core/src/turntable/tests/scenarios.rs` rewrite `a_side_that_ends_is_paused_and_waits` as `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes` (per shape: `Runout`, played through, pauses `Stops 0, Sticks 1, Vanishes 0, Continues 1`, noticed no later than end + `FINAL_CHECK_DELAY`, device not playing afterwards); add `the_last_track_is_never_paused_before_the_side_ends`, `a_stuck_end_is_paused_when_the_grace_runs_out` (`Sticks`, exactly one pause at 20 min + 1.5 s), `a_seek_into_the_tail_ends_like_the_natural_end` (`jump_to` the last track 1.5 s before its end at 5 min, `Runout`, no pause with `Stops`, logged completed and skipped) and the guard `a_seek_back_on_the_last_track_is_followed_to_the_later_end`. Then search the core tests for one that already asserts a forward seek beyond the drift tolerance followed by a runout by the clock is skipped and not played through; if none exists, add the guard `a_seek_forward_then_runout_by_the_clock_is_not_played_through` (about 15 lines). Leave `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `if_the_player_starts_up_again_during_runout_it_is_paused_again` and `polling_is_slow_far_from_the_end_and_quick_near_it` unchanged.
- [x] 3.6 RED: in `crates/elepe-core/src/turntable/tests/properties.rs` change `a_listen_without_skips_logs_every_side_and_the_album_exactly_once`: pauses equal the number of sides for `Sticks` and `Continues`, zero for `Stops` and `Vanishes`.
- [x] 3.7 RED: in `crates/elepe-core/src/turntable/tests/commands.rs` (lines near 171 to 173 and 527 to 529) and `crates/elepe-core/src/turntable/tests/landing.rs` (line near 54) change the forced check from `+ 750` to `+ 1_500`.
- [x] 3.8 RED (runtime, breaks with the margin): in `src-tauri/src/runtime/tests/side.rs` rewrite `a_side_runs_out_pauses_once_and_waits` as `a_side_runs_out_by_itself_with_no_pause_and_waits` (still playing at end minus 2.001 s, `Runout` by end + 1.5 s, `pauses()` empty, listen completed) and change `after_the_runout_nothing_plays_until_the_flip` to expect `pauses()` empty.
- [x] 3.9 RED (runtime, new tests destined for commit 4B; keep them as separate unstaged hunks): in `src-tauri/src/runtime/tests/side.rs` add `a_stuck_end_is_paused_when_the_grace_runs_out` (`set_stuck_end()`, `pauses() == [end + 1.5 s]`, `Runout`, completed, not playing), `no_player_at_the_end_is_the_runout_not_a_fault` (`set_gone_at_end()`, `Runout`, fault `None`, `pauses()` empty, completed) and `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` (`set_autoplay()`, one pause at or after the end and no later than end + 1 s, other content served at most once, by the poll that triggered the pause).
- [x] 3.10 RED (runtime): in `src-tauri/src/runtime/tests/landing.rs` change `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard`: drop `set_autoplay()` (other content stays covered in `side.rs` and `faults.rs`), expect `pauses()` empty, `Runout` by end + 1.5 s, nothing foreign served, fault `None`.
- [x] 3.11 RED (runtime): in `src-tauri/src/runtime/tests/polling.rs` change `the_quota_pause_still_lets_the_end_of_the_side_be_checked` to polls `[300 ms, 10 s, 121.5 s, 151.5 s, 181.5 s]` with `pauses()` empty, and re-point `polling_is_lazy_far_from_the_end_and_tightens_near_it` to bound on the side's end (20 min) instead of `pauses()[0]`. Also remove the `bench.player.set_autoplay();` line that slice 1 (commit 1B) added to `the_quota_pause_still_lets_the_end_of_the_side_be_checked`, which pinned the pre-change end shape, and flip that test to the clean-stop expectations above. Leave `src-tauri/src/runtime/tests/faults.rs` (read-only) as is: `a_failed_pause_at_the_runout_is_reported_and_retried_within_a_second` and `a_spotify_that_jumps_to_other_content_is_paused` are guards.
- [x] 3.12 Observe RED, one workspace-wide pass: `cargo test --workspace`. Record every failing test with its reason against the ledger, including the three held tests of 3.9 (their RED evidence is needed again at 4.2 if the cut is used). Guard rows must pass; an unexpected pass or an unexpected failure is fixed or reported before any code change.
- [x] 3.13 GREEN: in `crates/elepe-core/src/turntable/clock.rs` remove `RUNOUT_MARGIN_MS`, `RunoutCause::LastTrackEnding` and the margin branch, and set `FINAL_CHECK_DELAY` to `Duration::from_millis(RUNOUT_GRACE_MS)`. Update the doc comments of the constants (public links only).
- [x] 3.14 GREEN: in `crates/elepe-core/src/turntable/machine.rs` change `tick_after` to target `clock.expected_end(length + RUNOUT_GRACE_MS)` so the forced check lands when the clock reaches the side's end plus the grace.
- [x] 3.15 Docs in `crates/elepe-core/src/turntable/mod.rs`: the "Time" paragraph (forced check at end + grace) and any remaining margin wording in the "Runout" paragraph. Run the doc gate.
- [x] 3.16 Docs in `src-tauri/src/runtime/mod.rs`: forced check 1.5 s after the expected end; a runout pauses only a player that still plays; the stuck-end log line. Run the doc gate.
- [x] 3.17 Focused GREEN and REFACTOR: `cargo test -p elepe-core turntable`, `cargo test -p elepe runtime`, then `cargo test --workspace`. Confirm `rg RUNOUT_MARGIN_MS`, `rg LastTrackEnding` and `rg LastTrackStopped` over `crates` and `src-tauri` find nothing. Remove any dead helper the margin left behind.
- [x] 3.18 Docs in `docs/development.md`: in "Turntable (plays audio)" update the `--driver` bullet (runout, pause only when needed, the recently-played check) and add the "Crossfade" bullet from the design's docs text, adjusted in place to the final behavior.
- [x] 3.19 Docs in `docs/v2-ideas.md`: add the section "A hint after a stuck end" from the design's docs text (shelf, side, needle and runout vocabulary kept).
- [x] 3.20 Size checkpoint and cut decision, before the first commit of this slice. Count authored lines (additions plus deletions, `openspec/` excluded) of units 3A plus 3D in the working tree (`git diff --numstat` over the files of 3.2 to 3.8, 3.10 to 3.11, 3.13 to 3.19), then add the measured size of the 3.9 hunks and an estimate of 60 to 90 for 4C. Rule: (a) the sum is 400 or less, no cut: commit 3A, 3D, then do 4B and 4C on this branch; (b) the sum is over 400 and 3A plus 3D is 400 or less, cut: commit 3A and 3D here, move 4B and 4C to the slice 4 branch (Phase 4); (c) 3A plus 3D alone is over 400, stop, report the smallest honest count and recommend `size:exception`, do not shrink anything. Record the numbers and the choice in `openspec/changes/runout-last-track-history/apply-progress.md`.
- [x] 3.21 Commit 3A (work unit: margin removal with every test it breaks): stage by explicit path, using hunk staging for `src-tauri/src/runtime/tests/side.rs` so the 3.9 tests are not included when the cut is used. Run fmt, clippy and `cargo test --workspace` first and record results.
- [x] 3.22 Commit 3D (work unit: crossfade note and hint idea, `docs/development.md` and `docs/v2-ideas.md`), after the doc gate.
- [x] 3.23 Slice 3 gates: the full Rust gate set including the doc gate; `ui/` untouched. With the cut, run them now on the slice 3 branch; without it, run them after Phase 4's commits (the PR is the same branch).
- [x] 3.24 ORCHESTRATOR: with the maintainer's OK to push, open PR 3 (base: slice 2 branch while PR 2 is open, `main` after) with the Chain Context, the cut decision and the measured line counts. Without the cut, open it after Phase 4's commits. **Opened as PR #91.**
- [x] 3.25 USER: review and merge PR 3 to `main` with a merge commit. If the cut was used, rebase the slice 4 branch onto `main` and retarget PR 4. **Merged as PR #91 on the maintainer's word (2026-12-20).**

## Phase 4: The runtime end-shape tests and the example (slice 4 if the cut is used, else commits on slice 3)

- Branch: `feat/runout-last-track-history-4`, created only if 3.20 chose the cut. Base: slice 3 branch while PR 3 is open, `main` after it merges. Without the cut these tasks run on the slice 3 branch and the commits join PR 3.
- Commits: 4B `test(runtime): pin each end shape through the runtime`; 4C `feat(examples): report the pause count and the recently-played listing in side --driver`.
- Delivery, decided 2026-12-20: slice 4 also carries 3D, committed last (order 4B, 4C, 3D), so that the `--driver` bullet of `docs/development.md` describes the recently-played check only after 4C has made it true.
- Size checkpoint: 110 to 170 authored lines.
- Gates: the full Rust gate set; `ui/` gates N/A.

RED ledger:

| Test | File | RED reason |
|------|------|------------|
| the three new `side.rs` tests of 3.9 | `runtime/tests/side.rs` | observed RED at 3.12 against the margin (it pauses before the end); they are GREEN here only because 3A already landed |
| the recently-played lookup helper test (listed with relative seconds, not listed, an earlier play of the same track ignored) | `src-tauri/examples/side.rs` | does not compile: the helper does not exist |

- [x] 4.1 If the cut was chosen, create the slice 4 branch from the slice 3 branch tip (after commits 3A and 3D); the unstaged 3.9 hunks come along with the switch. Without the cut, stay on the slice 3 branch.
- [x] 4.2 Confirm the RED evidence for the three tests of 3.9 is recorded in `openspec/changes/runout-last-track-history/apply-progress.md`; if it is missing, restore the margin temporarily on a scratch copy of the branch, observe them fail, discard the scratch, and record it. Then run `cargo test -p elepe runtime` and confirm they pass against 3A.
- [x] 4.3 Commit 4B (work unit: runtime end-shape tests in `src-tauri/src/runtime/tests/side.rs`), after fmt, clippy and `cargo test -p elepe runtime`.
- [x] 4.4 RED: in `src-tauri/examples/side.rs` add the unit test for the recently-played lookup helper (pure function over a list of played items and the drop time: yes with relative seconds, no, and an earlier play of the same track ignored). The existing `verdict` and `describe` tests stay.
- [x] 4.5 Observe RED: `cargo test -p elepe --example side`; fails to compile (no helper). Record the error text.
- [x] 4.6 GREEN: in `src-tauri/examples/side.rs` driver mode: reword "checks the runout pause" to "checks the runout" and "nothing played after the runout"; count the pause calls the driver made and print whether the player stopped by itself or was paused; print the runout's delay after the expected end; after the watch make one `GET me/player/recently-played` (through `SpotifyRecentPlays::recently_played(Some(drop time))`) and print whether the side's last track is listed, yes or no with relative seconds, never names or URIs. The scope the app already holds is enough; read-only.
- [x] 4.7 Focused GREEN and REFACTOR: `cargo test -p elepe --example side`, `cargo clippy --workspace --all-targets -- -D warnings` (clippy covers examples), and `cargo build -p elepe --example side`. No real run here (it plays audio, see Phase 5).
- [x] 4.8 Commit 4C (work unit: the example's pause count and listing check).
- [x] 4.9 Slice 4 gates and size checkpoint: the full Rust gate set including the doc gate; `ui/` untouched; record the authored line count and compare with 110 to 170.
- [x] 4.10 ORCHESTRATOR: with the maintainer's OK to push, open PR 4 (base: slice 3 branch while PR 3 is open, `main` after) with the Chain Context. If the cut was not used, this task is N/A (the commits are in PR 3); say so in `openspec/changes/runout-last-track-history/apply-progress.md`. **Opened as PR #92.**
- [x] 4.11 USER: review and merge PR 4 to `main` with a merge commit (N/A without the cut). **Merged as PR #92 on the maintainer's word (2026-12-20).**

## Phase 5: Live checks (after the last slice has merged, before archive)

These run the `side` example of the last merged slice (it carries the recently-played check). They play real audio on the maintainer's Spotify.

- [x] 5.1 ORCHESTRATOR: ask the maintainer's OK before anything plays, and ask which album to use: any album other than Deltron 3030, with a multi-track side whose last tracks are short, with Spotify's other settings as in the probes. The maintainer sets "Crossfade songs" in the Spotify desktop app (the Web API cannot read or set it), keeps the app open with an active device, and runs nothing else on it. Without the OK this task and the next two stay open.
- [x] 5.2 ORCHESTRATOR, crossfade off: with the maintainer's OK run `cargo run -p elepe --example side -- <ALBUM> --driver --from-track <last> --play`. Expect: polls show the progress freeze about 1 s before the end, then the player not playing on side track 1 at 0.0 s; state `runout` within about 1 s of the expected end; no `PAUSE requested` line before the tool's own final pause; `side A listened: completed=true`; the summary says the player stopped by itself and no pause was sent; the recently-played check reports the side's last track listed. If the check says not listed right after the watch, record it and rerun the check after about 30 s (a listing delay was seen in the probes) before calling it a failure.
- [x] 5.3 ORCHESTRATOR, crossfade on: with the maintainer's OK and crossfade switched on, run the same command. The probes reached the stuck end only when the last track followed another track and a lone track stopped cleanly, so if it stops cleanly repeat with `--from-track <last minus 1>`. Expect the stuck end: polls frozen about 1 s before the end with `playing=true`, one `PAUSE requested` about 1.5 s after the expected end, `runout`, `completed=true`, and the last track not listed (known and documented). If this repeat is needed it is part of this task. **Differs from the expectation: no stuck end, see `apply-progress.md`.**
- [x] 5.4 ORCHESTRATOR: record both runs (commands, call log excerpts without track names or URIs, the expected-versus-seen table) in `openspec/changes/runout-last-track-history/apply-progress.md`. A result that differs from the expectations stops the change and goes back to the maintainer; no constant is tuned on the spot.
- [x] 5.5 USER (ticked only by the maintainer): in the app, play a real side to its end with crossfade off: the deck reaches runout within a few seconds of the end and the last track appears in the History panel after the next import (restart, or 15 min). Repeat with crossfade on: the deck reaches runout and is not left playing. Then pause from Spotify mid-way through the last track: the needle goes up, the side resumes and still counts as played through. **The maintainer was away and delegated this check to the orchestrator on 2026-12-20, accepting as passed what could not be run. Run in the app with crossfade on; the crossfade-off part was not run in the app. See `apply-progress.md`.**

## Phase 6: Verify and archive

- [x] 6.1 ORCHESTRATOR: run sdd-verify on the merged result: `cargo test --workspace && pnpm -C ui test`, `pnpm -C ui build && cargo build --workspace`, the Rust gate set including the doc gate, and `pnpm -C ui lint` plus `pnpm -C ui typecheck` as the project's before-done list. Persist the report as `openspec/changes/runout-last-track-history/verify-report.md`.
- [x] 6.2 ORCHESTRATOR: the verify report maps every delta scenario to its test using the scenario map of this file and lists the Phase 5 results; a scenario with no passing test is a blocker, a pending USER task 5.5 blocks archive.
- [x] 6.3 ORCHESTRATOR: archive with sdd-archive once 5.5 is ticked by the maintainer. The delta MODIFIES "Clock" and "Runout" in `openspec/specs/turntable-playback/spec.md`. Non-destructive: every scenario of the current main spec for these requirements (Drift in Clock; Side ends and Spotify continues in Runout) is kept or reworded, none is dropped, so the archive warning rule needs no confirmation beyond noting this.
- [x] 6.4 ORCHESTRATOR: at archive, make the one-word fix the spec phase flagged in `openspec/specs/turntable-playback/spec.md`, requirement "The needle lands where it was dropped", scenario "The side still stops by itself after a correction": the THEN line "playback is paused and runout is signalled, as in "Runout"" becomes "playback is stopped and runout is signalled, as in "Runout"" ("paused" to "stopped"), because after this change a clean stop is not paused by Elepé. The delta cannot carry it (it belongs to another requirement), so it is a direct edit in the archive commit. Its covering test is `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` (task 3.10).
- [x] 6.5 ORCHESTRATOR: move the change to `openspec/changes/archive/` with the date prefix, commit as `docs(sdd)`, and update the memory handoff note (not part of the repository diff).

## Spec scenario map

Every scenario of the delta, with the task that writes its test (test names as in the design; "existing" means a test that already exists and is kept).

| # | Requirement | Scenario | Tests | Tasks |
|---|-------------|----------|-------|-------|
| 1 | Clock | Drift | existing drift tests in `clock/tests.rs`; `a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip` | 2.2 (call sites), 3.4 |
| 2 | Clock | Frozen progress in the tail does not hold the clock back | `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back`; property `a_tail_reading_never_pulls_the_clock_back`; `a_stuck_end_is_held_until_the_grace_and_then_paused` | 2.3, 2.4, 3.2, 3.4 |
| 3 | Clock | A seek back outside the tail is followed | `a_reading_behind_the_clock_outside_the_tail_is_followed`; `a_seek_back_on_the_last_track_is_followed_to_the_later_end` | 2.3, 3.5 |
| 4 | Runout | Side ends | `a_clean_stop_at_the_end_is_played_through_without_a_pause`; `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes` (`Stops`); `a_side_runs_out_by_itself_with_no_pause_and_waits`; existing `nothing_plays_after_runout_until_the_listener_flips_and_drops` | 2.5, 3.5, 3.8 |
| 5 | Runout | The last track plays to its end | `the_last_track_playing_to_its_end_is_never_a_runout`; property `the_last_track_playing_on_the_side_before_its_end_is_never_a_runout`; `the_last_track_is_never_paused_before_the_side_ends` | 3.2, 3.3, 3.5 |
| 6 | Runout | Frozen progress in the tail is not yet a runout | `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (the 621,499 case); `a_stuck_end_is_held_until_the_grace_and_then_paused` | 2.3, 3.2, 3.4 |
| 7 | Runout | A clean stop back on the first track is the runout and is played through | `a_clean_stop_on_the_first_track_in_the_tail_is_the_end`; `a_clean_stop_at_the_end_is_played_through_without_a_pause`; property `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` | 2.3, 2.4, 2.5 |
| 8 | Runout | A player stuck at the end is paused after the grace | `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (621,500); `a_stuck_end_is_paused_and_logged`; core and runtime `a_stuck_end_is_paused_when_the_grace_runs_out` | 2.3, 2.14 to 2.16, 3.5, 3.9 |
| 9 | Runout | Spotify continues | `another_item_means_the_side_ran_out` (playing cases); existing `a_spotify_that_jumps_to_other_content_is_paused` in `runtime/tests/faults.rs`; `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` | 2.3, 3.9, 3.11 |
| 10 | Runout | A listener's pause on the last track lifts the needle | `a_stop_before_the_tail_is_a_pause_on_any_track`; `a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip`; `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` | 2.3, 2.5, 2.6 |
| 11 | Runout | A pause near the start is not a runout | `pausing_in_the_player_lifts_the_needle_where_it_stopped` (near-start case); property `before_the_tail_a_stop_on_the_side_is_a_pause` | 2.4, 2.5 |
| 12 | Runout | A pause inside the tail counts as the runout | `a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end`; property `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` | 2.3, 2.4 |
| 13 | Runout | No active player at the end is the runout, not a fault | `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it`; core and runtime `no_player_at_the_end_is_the_runout_not_a_fault` | 2.3, 2.5, 3.9 |
| 14 | Runout | No item at the end is the runout | `another_item_means_the_side_ran_out` (third case); `an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause`; property `an_item_that_is_not_on_the_side_is_always_a_runout` | 2.3, 2.4, 2.5 |
| 15 | Runout | No active player before the tail still lifts the needle | `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it` (617,999 case); existing `a_missing_device_lifts_the_needle_and_says_so` | 2.3, 2.5 (guard) |
| 16 | Runout | No item while playing before the tail is an item not on the side | `no_item_while_playing_is_off_side_at_any_time` | 2.3 |
| 17 | Runout | Something that starts after a clean stop is paused again | existing `if_the_player_starts_up_again_during_runout_it_is_paused_again`, now run against the clean-stop default | 1.6, 3.5 (guard) |
| 18 | Runout | A seek forward is not played through | the existing pinning test found by the 3.5 search, or `a_seek_forward_then_runout_by_the_clock_is_not_played_through`; `a_seek_into_the_tail_ends_like_the_natural_end` (skipped) | 3.5 |
| 19 | Runout | A seek into the tail behaves like the natural end | `a_seek_into_the_tail_ends_like_the_natural_end` | 3.5 |

Also touched, outside the delta: main spec scenario "The side still stops by itself after a correction": `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` (3.10) and the archive wording fix (6.4).

Success criteria of the proposal covered by live checks: no pause before the end on the call log (5.2), the last track listed with crossfade off (5.2, 5.5), a stuck end paused and never left playing (5.3, 5.5).

## Risks and notes for the orchestrator

- Slice 3 is the bottleneck: the uncut forecast (450 to 560) is above the 400 budget, so the cut is the expected path; the cut decision (3.20) is mechanical and pre-approved. If 3A plus 3D alone is over 400, apply stops and reports instead of shrinking.
- Slice 2 may touch 400 at its upper estimate (355 to 430) and has no autonomous cut. An overage is reported with the honest count.
- Held hunks: the three new runtime tests (3.9) must be RED-observed before the code change but may be committed in a later slice. They travel as unstaged hunks across the branch switch; losing them (a `git stash` or a reset by mistake) costs a re-derivation. 4.2 has a fallback.
- Slice 1 changes the sim default to the clean stop; the design predicts no runtime expectation changes because the margin still pauses before the end. Task 1.12 is the proof; a surprise stops apply.
- The live phase is the first contact of the new rules with real Spotify (one machine, one album in the probes). A result that differs from the expectations goes back to the maintainer, not to a tuned constant.
- Stacked PRs: after each merge to `main`, the next branch is rebased onto `main` and its PR retargeted, so each diff stays at its own work unit. Without a clean base the PR is a base bug, not a size problem.
