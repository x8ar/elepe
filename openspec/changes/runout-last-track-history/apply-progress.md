# Apply progress: runout-last-track-history

Change: `runout-last-track-history`. Artifact store: openspec (mirrored to Engram `sdd/runout-last-track-history/apply-progress`). Mode: Strict TDD (`cargo test --workspace && pnpm -C ui test`). Delivery: ask-on-risk answered, stacked-to-main, merge commits, 400 authored lines per PR.

Last updated: 2026-12-19, batch 4 (slice 2 delivered as three stacked PRs). Status: slice 1 complete up to 1.15 and 1.16 (PR 1 merged to `main`, merge `4a69dd0`). Slice 2 (Phase 2) is committed locally as 2a, 2b and 2c, tasks 2.1 to 2.20 done, 2.21 and 2.22 are ORCHESTRATOR and USER tasks. Nothing is pushed.

## Task status

| Task | State | Note |
|------|-------|------|
| 0.1 | done | decision recorded below |
| 0.2 | done | baseline recorded below |
| 1.1 | done | branch `feat/runout-last-track-history-1`, five `docs(sdd)` planning commits, tree clean apart from the untracked `design/art/elepe.lnk` (not touched) |
| 1.2 to 1.4 | done | RED written (core test, scenario loop, property loop) |
| 1.5 | done | RED observed (text below) |
| 1.6, 1.7 | done | GREEN, 168 turntable tests pass, no expectation changed beyond the shape loops |
| 1.8 | done | commit 1A `46beb83` |
| 1.9 | done | sim RED test written |
| 1.10 | done | RED observed (text below) |
| 1.11 | done | sim GREEN, committed in 1B |
| 1.12 | done | after the decision below: `cargo test -p elepe runtime` all pass, no expectation edited; `faults.rs` and `landing.rs` still use `set_autoplay()` unchanged |
| 1.13 | done | commit 1B `a9b1dc9` |
| 1.14 | done | gates and size below |
| 1.15, 1.16 | open | ORCHESTRATOR and USER tasks, not touched |
| 2.1 | done | branch `feat/runout-last-track-history-2` was created from the slice 1 tip `e2a9682` by the orchestrator |
| 2.2 | done | prep step: `read(layout, estimated, Option<&PlaybackSnapshot>)`, `Reading::NoPlayer`, `Reading::side_ms() -> Option<u64>`, `RunoutCause::{Ended, Stuck}`; 168/168 turntable tests stayed green. Compile surface was 60 lines (38+22), above the "about 40" threshold of the task; kept, because the ledger rows only fail on behavior thanks to it |
| 2.3 to 2.7 | done | RED written (clock tests, clock properties, observation, scenario, property) |
| 2.8 | done | RED observed (text below) |
| 2.9, 2.10 | done | GREEN; `run_out` has no `cause` parameter yet (see "Slice 2 deviations") |
| 2.11 | done | `turntable/mod.rs` docs, doc gate exit 0 |
| 2.12 | done | `cargo test -p elepe-core turntable` 183 passed, `cargo test -p elepe runtime` 89 passed with no runtime expectation edited, no `LastTrackStopped` left |
| 2.13 | done | commits 2a `8b3cddc` and 2b `b4d7cd5` (unit 2A split in two after the size stop) |
| 2.14 to 2.19 | done | 2B folded into 2c `082baaa` with the tail hold and the stuck rows |
| 2.20 | done | gates on each of the three tips, below; `ui/` untouched |
| 2.21, 2.22 | open | ORCHESTRATOR and USER tasks, not touched |

## Task 0.1: how the planning artifacts travel

Maintainer's answer (2026-12-19, relayed by the orchestrator): the planning `docs(sdd)` commits ride PR 1, and the PR body states the code diff separately from the planning documents. Only code, tests and `docs/` count toward the 400-line budget; `openspec/` does not.

## Task 0.2: baseline (before any change, branch tip `43b485f`)

- `cargo test --workspace`: exit 0, no failures. Key suites: `elepe` lib 344 passed (the runtime tests are in it), `elepe-core` 246 passed, `elepe-spotify` lib 47 passed (1 ignored), example `side` 9 passed. The other integration suites (spotify, store, shell) all report ok.
- Doc gate `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features`: exit 0.

## RED evidence (Strict TDD)

| Row | File | Observed RED (2026-12-19) |
|-----|------|---------------------------|
| `the_scripted_device_ends_a_side_in_each_observed_shape` (new) | `turntable/tests.rs` | `cargo test -p elepe-core turntable` did not compile, 18 errors: `E0425 cannot find value ENDS`, `E0609 no field end on type Device`, `E0599 no method named read found for struct Device`, `E0609 no field paused_at on type Device`, `E0433 cannot find type End` |
| `a_side_that_ends_is_paused_and_waits` (loop over `ENDS`) | `turntable/tests/scenarios.rs` | same compile failure (`ENDS`, `end` missing); after GREEN it keeps today's expectations and passes |
| `a_listen_without_skips_logs_every_side_and_the_album_exactly_once` (shape strategy) | `turntable/tests/properties.rs` | same compile failure; after GREEN it keeps one pause per side and passes |
| `the_sim_ends_a_side_in_each_observed_shape` (new) | `runtime/tests/sim.rs` | `cargo test -p elepe runtime::tests::sim` did not compile: `E0599 no associated function or constant named set_stuck_end` and `set_gone_at_end` found for struct `SimPlayer` (a first run also showed a missing `RuntimeClock` import, a mistake of the test itself, fixed before the observed RED above) |

No guard rows in this slice. The behavioral half of the sim row ("the clean-stop default also fails against today's stopped on the last track at its full length") could not be observed separately: the compile error comes first, the accepted RED of the ledger.

## TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 1.2, 1.5, 1.6 | `crates/elepe-core/src/turntable/tests.rs` | Unit (test double) | 246/246 core, 344/344 runtime baseline | compile error (above) | 168/168 turntable tests, 247/247 core | 4 shapes, 3 times before the end, 2 pauses, before and after the pause | `reported` made an associated function, duration arithmetic via milliseconds (clippy), fmt |
| 1.3, 1.4 | `turntable/tests/scenarios.rs`, `turntable/tests/properties.rs` | Unit, property | same | compile error (above) | pass, expectations unchanged | loops over the four shapes | none needed |
| 1.9, 1.10, 1.11, 1.12 | `src-tauri/src/runtime/tests/sim.rs` | Unit (test double, Tokio paused time) | same | compile error (above) | new test passes; all 345 runtime-lib tests pass after the deviation | 4 shapes, reads at 118 s, 119 s, 119.5 s, 120 s, 125 s, and after a pause | `End` enum replaced the `autoplay` bool (clippy `struct_excessive_bools`), `Script` type alias (clippy `type_complexity`) |

Test summary: 2 tests written (core device, sim), 2 existing tests modified (scenario and property loops), 0 pure functions. Core tests 246 to 247; runtime-lib tests 344 to 345, all passing.

## Work Unit Evidence

### Unit 1A (committed `46beb83`)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe-core turntable`: 168 passed, 0 failed, 79 filtered out; `cargo test --workspace`: all suites ok (344 elepe lib, 247 elepe-core) |
| Runtime harness | `cargo test --workspace` (the runtime suite runs against the unchanged sim in this unit): 344 passed |
| Gates | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; doc gate exit 0 |
| Rollback boundary | revert `46beb83`: `crates/elepe-core/src/turntable/tests.rs`, `tests/scenarios.rs`, `tests/properties.rs` (only the core test double and two shape loops) |
| Authored lines | 159+23, 2+2, 4+8 = 198 (additions plus deletions) |

### Unit 1B (committed `a9b1dc9`)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe runtime::tests::sim`: 1 passed |
| Runtime harness | `cargo test -p elepe runtime`: all pass, 0 failed (345 tests in the `elepe` lib, run through `cargo test --workspace`) |
| Gates | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; `cargo test --workspace` exit 0, every suite ok; doc gate exit 0 |
| Rollback boundary | `src-tauri/src/runtime/tests/sim.rs` and the one setup line in `src-tauri/src/runtime/tests/polling.rs`; nothing else depends on them |
| Authored lines | sim.rs 146+10, polling.rs 4+0 = 160 |

## Deviation (decided by the orchestrator, 2026-12-19)

Option 1 of the 1.12 stop: commit 1B adds `bench.player.set_autoplay();` (with a three-line comment saying it pins the pre-change end shape until slice 3, task 3.11, drops it) to the setup of `runtime::tests::polling::the_quota_pause_still_lets_the_end_of_the_side_be_checked`. A setup change; no expectation was edited. Task 3.11 in `tasks.md` carries a note to remove the line and flip the test. Slice 2 stays green on this test for the same reason (other content playing is an off-side runout with one pause).

## Stop at 1.12: a surprise the design did not predict

`cargo test -p elepe runtime` with the sim's new default (clean stop):

```
runtime::tests::polling::the_quota_pause_still_lets_the_end_of_the_side_be_checked FAILED
  src-tauri/src/runtime/tests/polling.rs:125
  left:  [300ms, 10s, 120.75s]
  right: [300ms, 10s, 120.75s, 150.75s, 180.75s]
```

Every other runtime test passes with no expectation edited, and `faults.rs` and `landing.rs` still use `set_autoplay()` unchanged (read-only check done).

Why: the design says the margin pauses before the end in every shape, so a clean stop is never reached. That fails in this one test because the quota failure suspends adaptive polling for an hour, so the only read near the end is the forced check at end + 750 ms (120.75 s). The margin never gets a poll to fire on. The forced check now sees the clean stop (first track, not playing, progress 0), which today's code reads as a pause at the side's start: the needle goes up, no runout, no further polls. The old default (stopped on the last track at its full length) was read as `LastTrackStopped`, a runout. This is the very bug the change fixes (a clean stop read as a pause), so it cannot be neutral while the old rules are in place.

Slice 2 does not heal it either: there the clean stop is `Runout { Ended }` with no pause, but the test expects exactly one pause, so it stays red until slice 3 rewrites it at 3.11 (`pauses()` empty, polls at 121.5 s, 151.5 s, 181.5 s).

Ground rule applied: the expectation was not edited; apply stopped and the surprise was reported. Resolved by the Deviation above.

Verified option (tried once on a scratch edit and reverted, `polling.rs` is unchanged): adding `bench.player.set_autoplay();` as the first line of that test setup makes the whole polling suite pass (6 passed) with its expectations untouched. Meaning: the forced check sees other content playing, which is an off-side runout with one pause at 120.75 s, the same polls and the same one pause. Slice 3's 3.11 rewrite drops that line together with the margin, as 3.10 already does for `landing.rs`.

Decision taken: option 1 (see "Deviation"). Options 2 (opt-in clean stop, flip the default in slice 3) and 3 (change the core in slice 1) were not used.

## Size checkpoint (task 1.14, final for slice 1)

`git diff --numstat main...HEAD` excluding `openspec/`: tests.rs 159+23, properties.rs 2+2, scenarios.rs 4+8, polling.rs 4+0, sim.rs 146+10 = 358 authored lines (additions plus deletions) against the 170 to 220 forecast and the 400 stop line. The forecast was low: the Tokio-time sim test and the sim shapes cost more than estimated. No `size:exception`. `git diff --stat main...HEAD -- ui` is empty (`ui/` untouched, UI gates N/A).

Test counts at the slice tip: `elepe` lib 345 (344 plus the new sim test), `elepe-core` 247 (246 plus the new device test), `elepe-spotify` lib 47 (1 ignored), example `side` 9; all other suites ok.

# Slice 2 (batch 3, 2026-12-19)

Branch `feat/runout-last-track-history-2`, from the slice 1 tip `e2a9682` (PR 1 merged to `main` as `4a69dd0`). Strict TDD, runner `cargo test --workspace && pnpm -C ui test` (`ui/` untouched).

## Slice 2 RED evidence (observed 2026-12-19)

Safety net before any edit: `cargo test -p elepe-core turntable` 168 passed.

| Row | File | Observed RED |
|-----|------|--------------|
| `the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half` and the properties file | `clock/tests.rs`, `clock/properties.rs` | did not compile, 5 errors: `E0425 cannot find value RUNOUT_TAIL_MS` (4) and `RUNOUT_GRACE_MS` (1). The two constants were then added alone (the GREEN of that row) so the other rows fail on behavior |
| `a_clean_stop_on_the_first_track_in_the_tail_is_the_end` | `clock/tests.rs` | left `Paused { side_ms: 0 }`, right `Runout { Ended, 618000 }` |
| `a_stop_before_the_tail_is_a_pause_on_any_track` | `clock/tests.rs` | left `Runout { LastTrackStopped, 480000 }`, right `Paused { 480000 }` |
| `a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end` | `clock/tests.rs` | left `Runout { LastTrackEnding, 619000 }`, right `Runout { Ended, 619000 }` |
| `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it` | `clock/tests.rs` | left `NoPlayer`, right `Runout { Ended, 618000 }` |
| `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` | `clock/tests.rs` | left `Playing { 618200 }`, right `Playing { 618400 }` |
| `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` | `clock/tests.rs` | at 621,499: left `Playing { 618200 }`, right `Playing { 621499 }` (the 621,500 case is behind it) |
| `another_item_means_the_side_ran_out` (third case) | `clock/tests.rs` | left `OffSide`, right `Ended` |
| `an_item_that_is_not_on_the_side_is_always_a_runout` | `clock/properties.rs` | left `OffSide`, right `Ended` |
| `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` | `clock/properties.rs` | proptest minimal failing input (cause was not `Ended`) |
| `before_the_tail_a_stop_on_the_side_is_a_pause` | `clock/properties.rs` | left `Runout { LastTrackStopped, 0 }`, right `Paused { 0 }` |
| `a_tail_reading_never_pulls_the_clock_back` | `clock/properties.rs` | proptest minimal failing input (`Playing { side_ms < estimate }`) |
| `a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip` | `tests/observation.rs` | left `[Pause, LogSide(unfinished, skipped)]`, right `[]` |
| `a_clean_stop_at_the_end_is_played_through_without_a_pause` | `tests/observation.rs` | left `[]`, right `[LogSide(completed)]` (today `Paused` at the side's start) |
| `no_player_at_the_end_is_the_runout_not_a_fault` | `tests/observation.rs` | left `[]`, right `[LogSide(completed)]` (today `Fault::NoDevice`) |
| `an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause` | `tests/observation.rs` | left `[Pause, LogSide]`, right `[LogSide]` |
| `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` | `tests/scenarios.rs` | left `[Pause, LogSide(not completed)]`, right `[]` |
| `the_rules_hold_whatever_happens` | `tests/properties.rs` | left `true`, right `false` at the new `Pause` equals `playing` assertion |

17 failures plus the compile row. Guard rows were GREEN on arrival, as the ledger says: `a_reading_behind_the_clock_outside_the_tail_is_followed`, `no_item_while_playing_is_off_side_at_any_time`, the near-start case of `pausing_in_the_player_lifts_the_needle_where_it_stopped`. GREEN after `read` and `run_out`: `cargo test -p elepe-core turntable` 183 passed, 0 failed.

## Slice 2 TDD Cycle Evidence (unit 2A)

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 2.2 | `clock/tests.rs`, `clock/properties.rs` (call sites) | Unit | 168/168 | n/a (behavior-neutral prep) | 168/168 | n/a | none needed |
| 2.3, 2.9 | `clock/tests.rs` | Unit (pure function) | 168/168 | 7 behavioral failures plus compile row | all pass | tail and grace boundaries 617,999/618,000, 621,499/621,500, hold vs forward correction | `read` split into off-side, stopped, tail-hold arms |
| 2.4, 2.9 | `clock/properties.rs` | Property | same | 4 failures | all pass | any layout, any shape of snapshot | none needed |
| 2.5, 2.10 | `tests/observation.rs` | Unit (machine) | same | 4 failures, near-start case a guard | all pass | clean stop, no player, off-side stopped, pause on last track | none needed |
| 2.6 | `tests/scenarios.rs` | Scenario | same | 1 failure | passes | pause, resume and run to the end against the scripted device | none needed |
| 2.7 | `tests/properties.rs` | Property | same | 1 failure | passes | random op sequences | none needed |

Test summary: 15 tests added net (turntable 168 to 183, `elepe-core` 247 to 262), 4 existing tests modified (`another_item_means_the_side_ran_out`, `an_item_that_is_not_on_the_side_is_always_a_runout`, `pausing_in_the_player_lifts_the_needle_where_it_stopped`, `the_rules_hold_whatever_happens`), 2 replaced (`stopping_on_the_last_track_is_a_runout`, `stopping_on_the_last_track_after_a_jump_is_a_runout_that_was_skipped_into`). `elepe` lib stays at 345.

## Work Unit Evidence, unit 2A as first measured (before the split; superseded by the table above)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe-core turntable`: 183 passed, 0 failed |
| Runtime harness | `cargo test -p elepe runtime`: 89 passed, 0 failed, no runtime expectation edited (the margin still pauses before the end in every shape) |
| Gates | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; `cargo test --workspace` exit 0 (833 passed, 0 failed, every suite ok); doc gate exit 0; `git diff --stat -- ui` empty |
| Rollback boundary | `crates/elepe-core/src/turntable/{clock.rs, machine.rs, mod.rs}`, `clock/{tests.rs, properties.rs}`, `tests/{observation.rs, scenarios.rs, properties.rs}`: restores today's runout exactly (the margin is untouched) |
| Authored lines (before the split, outside `openspec/`) | 447 additions + 83 deletions = 530 |

## Size stop and the split (decided by the orchestrator, 2026-12-19)

Unit 2A measured 530 authored lines (447 added, 83 deleted) against the 400 budget, so apply stopped before committing. Decision: three stacked PRs, no size exception, each at or under about 400 authored lines, every tip green on its own. The margin stays in place in all three. Branch `feat/runout-last-track-history-2` was renamed `...-2a`; 2b and 2c were cut from the previous tip. Slice 1 history is untouched.

| PR | Branch | Commit | Authored lines vs its base | Test counts at the tip |
|----|--------|--------|----------------------------|------------------------|
| 2a | `feat/runout-last-track-history-2a` | `8b3cddc` | 41+24 = 65 (base `e2a9682`) | `cargo test --workspace` 818 passed, 0 failed; turntable 168 |
| 2b | `feat/runout-last-track-history-2b` | `b4d7cd5` | 335+65 = 400 (base `8b3cddc`) | 830 passed, 0 failed; turntable 180; runtime 89; `elepe` lib 345 |
| 2c | `feat/runout-last-track-history-2c` | `082baaa` | 142+17 = 159 (base `b4d7cd5`) | 834 passed, 0 failed; turntable 184; runtime 89; `elepe` lib 345 |

Gates on each tip, all observed: `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; `cargo test --workspace` exit 0 to the end; `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` exit 0; `git diff --stat -- ui` empty. Turntable tests: 168 at 2a, 180 at 2b, 184 at 2c; `elepe-core` 247, 259, 263; workspace 818, 830, 834 (16 tests added net over slice 1).

Which RED rows land in which PR (the RED observations above still count; the three stuck rows and the 2B row were observed again on the 2b tip before their GREEN):

- 2a: none (behavior-neutral prep; the call sites of the existing tests change, 168 tests green before and after).
- 2b: the compile row for `RUNOUT_TAIL_MS` (as `the_runout_tail_is_the_last_two_seconds_of_the_side`), the clean stop, stop before the tail, stop ahead of the clock, no player, `another_item_means_the_side_ran_out`, the item-not-on-the-side property, the not-playing-in-the-tail property, the before-the-tail property, the four observation rows, the scenario row and `the_rules_hold_whatever_happens`; guards `a_reading_behind_the_clock_outside_the_tail_is_followed`, `no_item_while_playing_is_off_side_at_any_time` and the near-start case.
- 2c: `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back`, `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over`, `a_tail_reading_never_pulls_the_clock_back`, the grace half of `the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half`, and 2B `a_stuck_end_is_paused_and_logged`.

2c RED observed 2026-12-19 on the 2b tip (before the GREEN): compile error `E0425 cannot find value RUNOUT_GRACE_MS` and `E0599 no variant named StuckAtEnd found for enum Effect`; after only the constant and the variant were declared, 4 failures: `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` (left `Playing { 618200 }`, right `Playing { 618400 }`), `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` (left `Playing { 618200 }`, right `Playing { 621499 }`), property `a_tail_reading_never_pulls_the_clock_back` (minimal failing input), and `a_stuck_end_is_paused_and_logged` (left `[ScheduleTick]`, right `[Pause, StuckAtEnd, LogSide]`). The driver arm `Effect::StuckAtEnd` is one `info!` line with the side's letter only, no title, URI or user data, and is not unit-tested (no log capture in the runtime tests).

A first cut of 2b dropped the unchanged test `stopping_before_the_last_track_is_only_a_pause` by mistake (found when the test lists of the 2b and 2c tips were compared); it was restored and 2b amended before anything was shared. The list of tests present in 2a and missing in 2b is now exactly the two intended replacements (`stopping_on_the_last_track_is_a_runout`, `stopping_on_the_last_track_after_a_jump_is_a_runout_that_was_skipped_into`).

## Slice 2 deviations from tasks and design

- Task 2.10 says `run_out(side, side_ms, cause, playing, now)`. The `cause` parameter lands in 2c, together with `StuckAtEnd` (nothing reads it before, and clippy `-D warnings` refuses an unused one). `StuckAtEnd` takes the side's letter from the `LogSide` effect the run-out already builds.
- `RUNOUT_GRACE_MS` and the grace half of the bounds test moved to 2c, with the stuck rows that use it; 2b has `the_runout_tail_is_the_last_two_seconds_of_the_side`.
- `Turntable::on_snapshot` takes `Option<&PlaybackSnapshot>` now (clippy `needless_pass_by_value`); `observe` passes `snapshot.as_ref()`.
- The margin runout carries the verdict position `at` (capped) instead of the measured one; identical for every existing expectation.
- The two constants `RUNOUT_TAIL_MS` and `RUNOUT_GRACE_MS` were added right after the compile RED, before the behavioral RED pass.
- `tests/observation.rs` was CRLF in the working tree (index LF); it was rewritten LF, no content change.
