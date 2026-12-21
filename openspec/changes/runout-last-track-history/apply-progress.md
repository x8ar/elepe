# Apply progress: runout-last-track-history

Change: `runout-last-track-history`. Artifact store: openspec (mirrored to Engram `sdd/runout-last-track-history/apply-progress`). Mode: Strict TDD (`cargo test --workspace && pnpm -C ui test`). Delivery: ask-on-risk answered, stacked-to-main, merge commits, 400 authored lines per PR.

Last updated: 2026-12-20, batch 5 (slices 3 and 4 committed locally). Status: slice 1 merged (PR 1, `4a69dd0`); slice 2 merged as PRs #88 to #90 (main `479976a`); tasks 1.15 and 2.21 (ORCHESTRATOR, PRs opened) are done. Slice 3 is committed on `feat/runout-last-track-history-3` as 3A (`477b2d0`, 394 authored lines) plus a `docs(sdd)` commit. Slice 4 is committed on `feat/runout-last-track-history-4` (from the slice 3 tip) as 4B, 4C and 3D (297 authored lines). Nothing is pushed. Open: 3.24 and 4.10 (ORCHESTRATOR, open the PRs), 3.25 and 4.11 (USER), Phases 5 and 6.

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
| 1.15 | done | ORCHESTRATOR: PR 1 opened and merged to `main` (`4a69dd0`); ticked on the orchestrator's word |
| 1.16 | open | USER task, not touched |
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
| 2.21 | done | ORCHESTRATOR: PRs 2a, 2b, 2c opened as #88, #89, #90 and merged to `main` (`479976a`); ticked on the orchestrator's word |
| 2.22 | open | USER task, not touched |
| 3.1 | done | branch `feat/runout-last-track-history-3` created by the orchestrator from `main` at `479976a` |
| 3.2 to 3.8, 3.10, 3.11 | done | RED written (clock tests and properties, observation, scenarios, properties, commands, landing, runtime side, landing, polling); the `set_autoplay()` pin and its comment are gone from `the_quota_pause_still_lets_the_end_of_the_side_be_checked` and the test is flipped |
| 3.9 | done | the three held runtime tests written as one separate hunk at the end of `runtime/tests/side.rs` (69 added lines), RED observed |
| 3.12 | done | one workspace-wide RED pass, text below: 20 core and 7 runtime failures, all in the ledger; every guard row GREEN |
| 3.13 to 3.14 | done | margin removed, `FINAL_CHECK_DELAY` = grace, `tick_after` targets end + grace |
| 3.15, 3.16 | done | docs in `turntable/mod.rs` and `runtime/mod.rs`, doc gate exit 0 |
| 3.17 | done | `cargo test --workspace` green, `rg RUNOUT_MARGIN_MS`, `rg LastTrackEnding`, `rg LastTrackStopped` over `crates` and `src-tauri` find nothing |
| 3.18, 3.19 | done | `docs/development.md` and `docs/v2-ideas.md` (see "Slice 3 deviations" for the one sentence left to 4C) |
| 3.20 | done | measured: 3A plus 3D is 410 authored lines, rule (c), STOP; numbers below |
| 3.21 | done | commit 3A `477b2d0` `feat(turntable): let the last track end by itself`, 394 authored lines, the 3.9 hunks and both docs files held back |
| 3.22 | done | 3D moved to the slice 4 branch and committed last there (`0cd878c`), after 4C |
| 3.23 | done | gates on the 3A tree, below |
| 3.24, 3.25 | open | ORCHESTRATOR and USER tasks, not touched |
| 4.1 | done | branch `feat/runout-last-track-history-4` created from the slice 3 tip `0ef87ea`; the held work was saved as patches in the scratch directory, then restored |
| 4.2 | done | RED of the three held tests is recorded above (3.12); against 3A `cargo test -p elepe runtime` 92 passed |
| 4.3 | done | commit 4B `5eff059` |
| 4.4, 4.5 | done | RED for the lookup helper, text below |
| 4.6, 4.7 | done | GREEN in `src-tauri/examples/side.rs`, clippy and build |
| 4.8 | done | commit 4C `f3922c8` |
| 4.9 | done | gates and size on the slice 4 tip, below |
| 4.10, 4.11 | open | ORCHESTRATOR and USER tasks, not touched |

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

# Slice 3 (batch 5, 2026-12-20)

Branch `feat/runout-last-track-history-3`, from `main` at `479976a` (slices 1 and 2 merged). Strict TDD, runner `cargo test --workspace && pnpm -C ui test` (`ui/` untouched). Safety net: the branch tip is the merged slice 2 tip, recorded green above (834 tests passed, `elepe` lib 345, `elepe-core` 263); no separate run was made before the first edit, only `cargo test --workspace -- --list` to capture the test list that is the base of the comparison below. The RED pass of 3.12 then shows every other test passing.

## Slice 3 RED evidence (task 3.12, one workspace-wide pass, 2026-12-20)

`cargo test --workspace --no-fail-fast` against slice 2's code (margin in place) with every 3.2 to 3.11 test change applied: `elepe` lib 341 passed, 7 failed; `elepe-core` 248 passed, 20 failed; every other suite ok. A first run did not compile (type inference: `assert_eq!(pauses(), [])` is ambiguous because tauri pulls in the `time` crate's `Duration`; the assertions use `Vec::<Duration>::new()` instead). All 27 failures are rows of the ledger; no unexpected failure, no unexpected pass.

| Row | File | Observed RED |
|-----|------|--------------|
| `the_last_track_playing_to_its_end_is_never_a_runout` | `clock/tests.rs` | estimate 618000, progress 238500: left `Runout { LastTrackEnding, 618500 }`, right `Playing { 618500 }` |
| `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` | `clock/tests.rs` | estimate 619500, progress 239000: left `Runout { LastTrackEnding, 619500 }`, right `Playing { 619500 }` |
| `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over` | `clock/tests.rs` | progress 239000 at 621,499: left `Runout { LastTrackEnding, 620000 }`, right `Playing { 621499 }` |
| `the_forced_check_comes_when_the_grace_runs_out` | `clock/tests.rs` | left 750ms, right 1.5s |
| `the_last_track_playing_on_the_side_before_its_end_is_never_a_runout` | `clock/properties.rs` | minimal failing input: one 1 ms track, estimate 0, progress 0: `Runout { LastTrackEnding, 0 }` |
| `a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip` | `tests/observation.rs` | progress 12000: left `ScheduleTick { at: 1198.75s }`, right `1199.5s` (the tick is at end + 750 ms) |
| `a_stuck_end_is_held_until_the_grace_and_then_paused` (new) | `tests/observation.rs` | at 1,199,000 ms: left `[Pause, LogSide(completed)]`, right `[ScheduleTick { at: 1201.5s }]` |
| `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes` | `tests/scenarios.rs` | `Stops`: pauses left 1, right 0 |
| `the_last_track_is_never_paused_before_the_side_ends` (new) | `tests/scenarios.rs` | `Stops: paused at [1198.75s], the side ends at 1200s` |
| `a_stuck_end_is_paused_when_the_grace_runs_out` (new, core) | `tests/scenarios.rs` | noticed left 1198.75s, right 1201.5s |
| `a_seek_into_the_tail_ends_like_the_natural_end` (new) | `tests/scenarios.rs` | "the player stopped by itself": pauses left 1, right 0 |
| `a_listen_without_skips_logs_every_side_and_the_album_exactly_once` | `tests/properties.rs` | minimal failing input: one 30 s track, `Vanishes`: (plays, pauses) left `(1, 1)`, right `(1, 0)` |
| `dropping_the_needle_plays_exactly_that_side_in_order`, `dropping_the_needle_again_resumes_where_it_was_lifted` | `tests/commands.rs` | `ScheduleTick` at 1200.75s, expected 1201.5s; at 1500.75s, expected 1501.5s |
| six tests that share `sent_again`: `a_resume_is_primed_at_the_position_it_resumes_from_and_continued_from_the_read`, `a_resend_at_the_bound_with_no_right_read_keeps_the_resume_position`, `a_slow_priming_request_leaves_its_own_1500_ms_before_the_side_is_sent_again`, `the_side_is_sent_again_at_the_last_read_before_the_bound_even_if_the_track_never_shows`, `the_side_is_sent_again_from_its_own_uris_once_the_primed_track_shows`, `the_side_is_sent_again_where_the_primed_track_has_played_to` | `tests/landing.rs` | the tick is 750 ms after the end, expected 1,500 ms (one changed helper line, six tests, as the ledger's "line near 54" implies) |
| `a_side_runs_out_by_itself_with_no_pause_and_waits` | `runtime/tests/side.rs` | the "still playing at end minus 2.001 s" check passes; `pauses()` left `[118.75s]`, right `[]` |
| `after_the_runout_nothing_plays_until_the_flip` | `runtime/tests/side.rs` | `pauses()` left `[118.75s]`, right `[]` |
| `a_stuck_end_is_paused_when_the_grace_runs_out` (held, runtime) | `runtime/tests/side.rs` | left `[118.75s]`, right `[121.5s]` |
| `no_player_at_the_end_is_the_runout_not_a_fault` (held, runtime) | `runtime/tests/side.rs` | `pauses()` left `[118.75s]`, right `[]` |
| `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` (held) | `runtime/tests/side.rs` | `paused at 118.75s, the side ends at 120s` |
| `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` | `runtime/tests/landing.rs` | "nothing was paused": left `[119.068s]`, right `[]` |
| `the_quota_pause_still_lets_the_end_of_the_side_be_checked` (no `set_autoplay()`) | `runtime/tests/polling.rs` | polls left `[300ms, 10s, 120.75s, 150.75s, 180.75s]`, right `[300ms, 10s, 121.5s, 151.5s, 181.5s]`. The ledger also says "a pause is sent": that part was not observed, the poll list fails first (slice 2 already reads a clean stop in the tail as the end with no pause) |

Guard rows, GREEN on arrival as the ledger says: `a_seek_back_on_the_last_track_is_followed_to_the_later_end`, `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `if_the_player_starts_up_again_during_runout_it_is_paused_again`, `polling_is_slow_far_from_the_end_and_quick_near_it`, `polling_is_lazy_far_from_the_end_and_tightens_near_it` (bound re-pointed to the side's end, 20 min), and in `runtime/tests/faults.rs` `a_failed_pause_at_the_runout_is_reported_and_retried_within_a_second` and `a_spotify_that_jumps_to_other_content_is_paused` (not edited).

After GREEN (`clock.rs`: margin, `RunoutCause::LastTrackEnding` and the margin branch removed, `FINAL_CHECK_DELAY` = `RUNOUT_GRACE_MS`; `machine.rs`: `tick_after` targets `expected_end(length + RUNOUT_GRACE_MS)`): `cargo test -p elepe-core turntable` 189 passed, 0 failed; `cargo test -p elepe runtime` 92 passed, 0 failed.

## Slice 3 TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 3.2, 3.13 | `clock/tests.rs` | Unit (pure function) | 263/263 core | 4 failures (table above) | all pass | progress 238,499 and 238,500, frozen 1 s before the end, the 200 ms dip, grace boundary 621,499 and 621,500, three frozen values | `track_length` dropped from the on-side tuple (the margin was its only user) |
| 3.3, 3.13 | `clock/properties.rs` | Property | same | 1 failure | passes | any layout, any estimate before the end, any progress up to the track's length | none needed |
| 3.4, 3.14 | `tests/observation.rs` | Unit (machine) | same | 2 failures | pass | four held readings, then the reading at the grace | closure instead of `clone` (clippy `cloned_ref_to_slice_refs`) |
| 3.5, 3.6, 3.14 | `tests/scenarios.rs`, `tests/properties.rs` | Scenario, property | same | 5 failures | pass | four end shapes, 1 and 2 sides, seek forward into the tail, seek back | none needed |
| 3.7, 3.14 | `tests/commands.rs`, `tests/landing.rs` | Unit | same | 8 failures | pass | drop, resume, six resend cases | none needed |
| 3.8, 3.10, 3.11, 3.13 | `runtime/tests/side.rs`, `landing.rs`, `polling.rs` | Unit with the sim (Tokio paused time) | 345/345 runtime lib | 4 failures plus the 3 held ones of 3.9 | all pass | each shape through the whole driver | none needed |
| 3.15, 3.16, 3.18, 3.19 | docs only | N/A | N/A | N/A | doc gate exit 0 | N/A | N/A |

Test summary: 10 tests added (`elepe-core` 263 to 268, `elepe` lib 345 to 348), 3 of them the held runtime tests; 5 replaced as the ledger names them. The list comparison (`cargo test --workspace -- --list` at the base tip against the working tree): tests removed are exactly `a_side_runs_out_pauses_once_and_waits`, `the_last_track_near_its_end_is_always_a_runout`, `the_forced_check_comes_after_the_side_should_have_ended`, `the_last_track_ends_the_side_within_the_margin`, `a_side_that_ends_is_paused_and_waits`; none else is gone. 13 names are new (the replacements, the five new core tests and the three held ones).

## Slice 3 Work Unit Evidence (nothing committed, so no commit ids)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe-core turntable`: 189 passed, 0 failed; `cargo test -p elepe runtime`: 92 passed, 0 failed |
| Runtime harness | `cargo test --workspace`: exit 0 to the end; `elepe` lib 348 passed (the whole-side runs per end shape against the sim), `elepe-core` 268, `elepe-spotify` 47 (1 ignored) plus its integration suites, example `side` 9 |
| Gates on the working tree | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` exit 0; `git diff --stat -- ui` empty |
| Rollback boundary | 3A: `clock.rs`, `machine.rs`, `turntable/mod.rs`, `runtime/mod.rs` and the core and runtime tests above (reverting restores the margin; slice 2's readings keep the deck safe); 3D: `docs/development.md` and `docs/v2-ideas.md`, independent; the held hunk of `runtime/tests/side.rs` (69 lines) is separable |

## Size checkpoint and cut decision (task 3.20)

Measured on the working tree, `git diff --numstat -- . ':!openspec'` (authored additions plus deletions):

| Part | Added | Deleted | Authored |
|------|-------|---------|----------|
| whole working tree | 353 | 126 | 479 |
| the 3.9 hunks (end of `runtime/tests/side.rs`, 4B) | 69 | 0 | 69 |
| 3A plus 3D (everything else) | 284 | 126 | 410 |
| of which 3D (`docs/development.md` 2+1, `docs/v2-ideas.md` 13+0) | 15 | 1 | 16 |
| of which 3A | 269 | 125 | 394 |

Rule applied: (c). 3A plus 3D is 410, over 400, so the cut (b) is not available and apply stopped before the first commit, with no shrinking, no deleted comments and no minifying. 4C was not measured (not written). The sum with 4B and a 60 to 90 estimate for 4C would be about 540 to 570.

Most coherent split, for the orchestrator's decision: PR 3 holds 3A (394 authored lines: margin removal, forced check, every test the margin pinned in core and runtime, the module docs in `turntable/mod.rs` and `runtime/mod.rs`). PR 4 holds 3D (16 lines), 4B (69) and 4C (about 60 to 90): about 145 to 175 lines. 3D belongs there because 4C rewrites the same `--driver` bullet of `docs/development.md` and the crossfade note says what the live check will show. The other option is `size:exception` on a single 410-line PR 3 (2.5 percent over); this was not taken.

## Slice 3 deviations from tasks and design

- 3.5: no `a_seek_forward_then_runout_by_the_clock_is_not_played_through` was added. The core tests that already pin a forward seek past the tolerance followed by a runout and "not played through" (`skipped`, so the album is not heard in full) are `a_jump_made_in_the_player_counts_as_a_skip_only_when_forward` (`tests/scenarios.rs`: skipped true, completed true, runout), `a_skip_anywhere_keeps_the_album_from_being_logged` (`tests/properties.rs`) and the new `a_seek_into_the_tail_ends_like_the_natural_end` (logged completed and skipped).
- 3.5 `a_seek_into_the_tail_ends_like_the_natural_end`: after the `jump_to` the test advances 500 ms and polls once. Without that poll the first poll after the seek comes up to 10 s later, after the clean stop, and reads as a pause at the start of the side: the design's accepted edge case "a seek forward to the last seconds that ends before the next poll". With the poll the clock follows the player into the tail and the margin pauses it today (the RED of the ledger).
- 3.5 `a_seek_back_on_the_last_track_is_followed_to_the_later_end`: the bound is "no earlier than the tail of the later end (end minus 2 s) and no later than end + `FINAL_CHECK_DELAY`", not "no earlier than the later end". The margin pauses up to 1.5 s early, so the stricter bound is not GREEN on arrival, and the ledger lists this row as a guard. The row that pins the later end exactly is `the_last_track_is_never_paused_before_the_side_ends`.
- 3.9 and 3.11: `assert_eq!(pauses(), [])` does not compile in the runtime tests (inference over tauri's `time` crate), so they use `Vec::<Duration>::new()`; `side.rs` gained `use std::time::Duration;`, which 3A needs too. The three held tests use `super::sim::FOREIGN` by path, so the top of `side.rs` has no import that belongs to 4B alone.
- 3.18: the `--driver` bullet describes what the example does today (it prints every `PAUSE requested` line). The sentence about the recently-played check is left for task 4.6 and 4C, which add that check; the design's Crossfade bullet is added as written, with no change of meaning.
- 3.16: the stuck-end log line is described in the "Runout pause" bullet of `runtime/mod.rs`, with the info level and the absence of track data.
- The ledger's "a pause is sent" for the quota test was not observed (see its row); the poll list fails first.
- `proptest-regressions/` was generated by the two property REDs and deleted; none is staged.
- A scripted edit first wrote `Elepé` in a legacy encoding in `docs/development.md` and `docs/v2-ideas.md`; both were repaired, and every changed file was checked to decode as UTF-8 and to keep LF endings.

## Slice 3 delivery (decided 2026-12-20)

The coordinator took the split recommended at task 3.20, with no size exception: PR 3 holds 3A only; PR 4 holds 3D, 4B and 4C, ordered 4B, 4C, 3D so that no commit documents behavior that does not exist yet. 3D's `docs/development.md` bullet then gains the recently-played sentence that 4C makes true.

Before the commit, the work to move was saved outside the repo (scratch directory: `held/docs.patch` for the two docs files, `held/side.patch` and `held/side.full.rs` for the 69-line block of the three runtime tests) and removed from the working tree, so the tree that was gated and committed is exactly 3A.

| Item | Value |
|------|-------|
| Commit | `477b2d0` `feat(turntable): let the last track end by itself` |
| Authored lines vs base `479976a` (`git diff --numstat -- . ':!openspec'`) | 269 added + 125 deleted = 394 (15 files), under 400 |
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` | exit 0 to the end, 839 passed, 0 failed; `elepe` lib 345, `elepe-core` 268 |
| Doc gate | exit 0 |
| `ui/` | untouched |

Rollback boundary of PR 3: revert `477b2d0` and the margin returns (slice 2's readings keep the deck safe).

# Slice 4 (batch 5, 2026-12-20)

Branch `feat/runout-last-track-history-4`, from the slice 3 tip `0ef87ea` (3A `477b2d0` plus the `docs(sdd)` commit). Order of commits, set by the coordinator so that no commit documents behavior that does not exist yet: 4B, then 4C, then 3D. Strict TDD, runner `cargo test --workspace && pnpm -C ui test` (`ui/` untouched).

## Slice 4 evidence

| Commit | Hash | Content | Authored lines |
|--------|------|---------|----------------|
| 4B | `5eff059` `test(runtime): pin each end shape through the runtime` | the three held tests of 3.9 in `runtime/tests/side.rs`, restored unchanged from the saved copy | 69 |
| 4C | `f3922c8` `feat(examples): report the pause count and the recently-played listing in side --driver` | `src-tauri/examples/side.rs` | 180 + 32 = 212 |
| 3D | `0cd878c` `docs: note how crossfade ends a side and record the stuck-end hint idea` | `docs/development.md` (with the recently-played sentence), `docs/v2-ideas.md` | 15 + 1 = 16 |
| total | | `git diff --numstat 0ef87ea..HEAD -- . ':!openspec'` | 264 + 33 = 297, under 400 |

4C came to 212 lines against the 60 to 90 estimate: about 60 lines are the three tests of the helper, and the rest is the pause counter, the runout delay, the listing report and the extraction of the watch loop into its own function (clippy `too_many_lines` refused the function at 110 lines, so the loop became `watch_after_runout`, a pure move).

4B RED (task 4.2): the three tests were observed RED at 3.12 against the margin (above) and pass against 3A: `cargo test -p elepe runtime` 92 passed, 0 failed.

4C RED (task 4.5, 2026-12-20): `cargo test -p elepe --example side` did not compile with the three helper tests and no helper: `E0425 cannot find function listed_after_drop`, `E0425 cannot find function, tuple struct or tuple variant UtcMillis`, `E0425 cannot find type PlayRecord` and `E0422 cannot find struct PlayRecord` (the imports and the helper are the GREEN). GREEN: 12 passed (the 9 existing plus 3), 0 failed.

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 4.4 to 4.6 | `src-tauri/examples/side.rs` | Unit (pure function) | 9/9 example tests | compile error (above) | 12/12 | listed with relative seconds, not listed (other tracks, empty list), earlier play and a play at the drop ignored, an earlier and a later play together | watch loop extracted to `watch_after_runout` (clippy `too_many_lines`), tests still 12/12 |

What `side --driver` does now (reads only; the example was built and unit-tested, never run with `--play` or `--driver`): a pause counter on the logged player (`AtomicUsize`, driver calls only; the tool's own final pause goes to the inner player and is not counted), the runout's delay from the expected end (`{:+.1}s`, good to about the 1 s sampler), the summary line, and one `GET me/player/recently-played` through `SpotifyRecentPlays::recently_played(Some(drop time))` after the watch. The scope the app already holds is enough.

Gates on the slice 4 tip (`0cd878c`, after 4B, 4C and 3D; the docs(sdd) commit after it changes only `openspec/`):

| Gate | Result |
|------|--------|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` | exit 0 to the end, 845 passed, 0 failed (`elepe` lib 348, `elepe-core` 268, example `side` 12, `elepe-spotify` lib 47 with 1 ignored) |
| Doc gate | exit 0 |
| `ui/` | untouched (`git diff --stat 0ef87ea..HEAD -- ui` empty) |
| Test list, slice 3 tip against slice 4 tip | nothing removed; 6 names added: the three held runtime tests and the three helper tests |

Slice 3 tip (`0ef87ea`): 839 passed, 0 failed (`elepe` lib 345, `elepe-core` 268, example `side` 9). Rollback boundary of PR 4: 4B (one block at the end of `runtime/tests/side.rs`), 4C (`side.rs` example) and 3D (two docs files) revert independently; nothing in slices 1 to 3 depends on them.

## Phase 5 live check (for task 5.2), as it stands after slice 4

Dry run (plays nothing, makes no playback call, only reads the library): `cargo run -p elepe --example side -- <ALBUM> --driver --from-track <LAST>`. It prints the album and side layout and `dry run: would play the side through the driver (side A); pass --play to do it`.

Live, needs the maintainer's OK and plays real audio: `cargo run -p elepe --example side -- <ALBUM> --driver --from-track <LAST> --play` (`<ALBUM>` is the 1-based position in the saved albums, `<LAST>` the 1-based number of the side's last track; add `--side B` for another side). It prints, in order: `[ t s] -> play side track N from 0.0s`, one `<- poll:` line per read (`playing=... item=side track N progress=...s`), `state:` lines, `-> PAUSE requested:` only when the driver pauses, `side A listened: completed=true skipped=...` and the `state: runout` line (printed as the runout is signalled), `RUNOUT reached +x.xs from the expected end; watching the player`, ten `watch:` lines, `RESULT: nothing played after the runout`, then either `RESULT: the player stopped by itself; the driver sent no pause.` or `RESULT: the driver paused the player N time(s): it did not stop by itself.`, then `recently played: the side's last track IS listed (x.xs after the drop)` or `... is NOT listed (Spotify can list a play late: check again in about 30 s before calling it a failure)`, then the tool's own `final pause` and `player settings put back` lines. Note that the listing request is made once per run; a check "again after about 30 s" means another run, or reading the History panel.

## Phase 5 results (2026-12-20, maintainer's OK for each run)

Album: a 22-track record other than Deltron 3030, side D (6 consecutive album tracks). Command: `side 3 --side D --driver --from-track <N> --play`, built from `main` at `a08f0e3`.

| Run | Crossfade | Start | Expected | Seen |
|---|---|---|---|---|
| 5.2 | off | last track | clean stop, no pause, listed | Clean stop on side track 1 at 0.0 s, runout +0.1 s from the expected end, no pause sent, `completed=true`, listed |
| 5.3 | on, 1 s | last track | clean stop likely (a lone track) | Clean stop, no pause sent, `completed=true`, listed |
| 5.3 repeat | on, 1 s | last track minus 1 | stuck end, one pause, not listed | **Clean stop**, no pause sent, `completed=true`, listed |

Excerpt of the repeat:

```
[ 418.2s] <- poll: playing=true item=side track 6 progress=217.4s
[ 419.3s] <- poll: playing=true item=side track 6 progress=217.4s
[ 420.5s] <- poll: playing=false item=side track 1 progress=0.0s
[ 420.5s] side D listened: completed=true skipped=true
[ 420.5s] state: runout (fault: None)
```

In runs 5.3 the tool printed a runout 2.1 s and 2.5 s after its expected end; that figure is good to about the 1 s sampler and to the start delay.

**The difference.** The stuck end did not appear with crossfade on. The probes that got stuck (2 of 2) played tracks that do not follow each other on their album; this run played consecutive tracks, which is what a side always holds. Spotify may skip the crossfade between consecutive album tracks. That is a hypothesis from one run on one album, not a confirmed cause. Consequences, put to the maintainer:

- The code stays. The pause after the grace is a safety net, covered by the core and runtime tests. It has not been seen acting in a live run.
- `docs/development.md`, `docs/v2-ideas.md` and two doc comments no longer say that crossfade always leaves a side stuck. The proposal and the design keep their original wording as a record of what was known then.

### Task 5.5, run by the orchestrator in the app

The maintainer was away from the computer and asked the orchestrator to do the check, or to count as passed what could not be done. The release app was driven through its own keys; the pause was a system media key, so it reached Spotify and not Elepé. Another album, side D from its last track, crossfade on at 1 s.

| Step | Result |
|---|---|
| Pause from Spotify 41 s into the last track | The needle went up at 15:29 of 16:42, with no fault |
| Resume | The side went on from 15:29 |
| Left to end by itself | Runout at 16:42 of 16:42; still at runout 15 s later |
| Side listen in the database | `completed = 1` (`skipped = 1`, because the listen started at the last track) |
| Import after a restart | The last track is in the database and first in the History panel |

Not run in the app: crossfade off (the setting lives in the Spotify desktop app, and only the maintainer changes it). The crossfade-off evidence is run 5.2, through the same driver.

Seen on the way, outside this change: the History panel reads its list at launch and when the turntable goes back to idle, not when an import lands. A play imported after that shows up at the next of those two moments. Noted in `docs/v2-ideas.md`.
