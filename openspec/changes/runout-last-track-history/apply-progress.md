# Apply progress: runout-last-track-history

Change: `runout-last-track-history`. Artifact store: openspec (mirrored to Engram `sdd/runout-last-track-history/apply-progress`). Mode: Strict TDD (`cargo test --workspace && pnpm -C ui test`). Delivery: ask-on-risk answered, stacked-to-main, merge commits, 400 authored lines per PR.

Last updated: 2026-12-19, batch 1 (Phase 0 and Phase 1, slice 1). Status: PARTIAL, stopped at task 1.12 by a surprise (see "Stop at 1.12").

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
| 1.11 | done | sim GREEN implemented, NOT committed (working tree, `src-tauri/src/runtime/tests/sim.rs`) |
| 1.12 | BLOCKED | one existing runtime test fails; see "Stop at 1.12" |
| 1.13 to 1.14 | open | wait for the decision on 1.12 |
| 1.15, 1.16 | open | ORCHESTRATOR and USER tasks, not touched |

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
| 1.9, 1.10, 1.11 | `src-tauri/src/runtime/tests/sim.rs` | Unit (test double, Tokio paused time) | same | compile error (above) | new test passes; 88 of 89 runtime tests pass | 4 shapes, reads at 118 s, 119 s, 119.5 s, 120 s, 125 s, and after a pause | `End` enum replaced the `autoplay` bool (clippy `struct_excessive_bools`), `Script` type alias (clippy `type_complexity`) |

Test summary: 2 tests written (core device, sim), 2 existing tests modified (scenario and property loops), 0 pure functions. Core tests 246 to 247; runtime tests 344 to 345 (88 plus the new one pass, 1 existing fails, see below).

## Work Unit Evidence

### Unit 1A (committed `46beb83`)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe-core turntable`: 168 passed, 0 failed, 79 filtered out; `cargo test --workspace`: all suites ok (344 elepe lib, 247 elepe-core) |
| Runtime harness | `cargo test --workspace` (the runtime suite runs against the unchanged sim in this unit): 344 passed |
| Gates | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; doc gate exit 0 |
| Rollback boundary | revert `46beb83`: `crates/elepe-core/src/turntable/tests.rs`, `tests/scenarios.rs`, `tests/properties.rs` (only the core test double and two shape loops) |
| Authored lines | 159+23, 2+2, 4+8 = 198 (additions plus deletions) |

### Unit 1B (NOT committed, blocked at 1.12)

| Evidence | Value |
|----------|-------|
| Focused test command and result | `cargo test -p elepe runtime::tests::sim`: 1 passed |
| Runtime harness | `cargo test -p elepe runtime`: 88 passed, 1 FAILED (`runtime::tests::polling::the_quota_pause_still_lets_the_end_of_the_side_be_checked`) |
| Gates | `cargo fmt --all --check` exit 0; `cargo clippy --workspace --all-targets -- -D warnings` exit 0; `cargo test --workspace` not run to the end (red runtime suite); doc gate not rerun (the unit touches only a test file) |
| Rollback boundary | `src-tauri/src/runtime/tests/sim.rs` only (the sim shapes and their test); nothing else depends on it |
| Authored lines (working tree) | 146 additions plus 10 deletions = 156 |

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

Ground rule applied: the expectation was not edited; apply stopped and the surprise is reported.

Verified option (tried once on a scratch edit and reverted, `polling.rs` is unchanged): adding `bench.player.set_autoplay();` as the first line of that test setup makes the whole polling suite pass (6 passed) with its expectations untouched. Meaning: the forced check sees other content playing, which is an off-side runout with one pause at 120.75 s, the same polls and the same one pause. Slice 3's 3.11 rewrite drops that line together with the margin, as 3.10 already does for `landing.rs`.

Decision needed from the orchestrator (recommended option first):

1. Recommended: keep the design's clean-stop default and add `set_autoplay()` to that one test's setup in commit 1B (a setup change, not an expectation change), recorded as a deviation. Tasks 3.11 then also removes that line. No other file changes.
2. Keep the sim's old default in slice 1 (a neutral opt-in `set_clean_stop()`), and flip the default in slice 3 with the expectations. This contradicts 1.9 and 1.11 and moves the "default is the clean stop" assertion.
3. Fold the 120.75 s read into slice 1 by changing the core machine. Rejected: slice 1 is behavior-neutral by definition.

## Size checkpoint (so far)

Authored lines outside `openspec/`: 1A 198 plus 1B 156 (uncommitted) = 354 against the 170 to 220 forecast. Under the 400 stop line, but the forecast was low: the sim shapes with a real Tokio-time test cost more than estimated (the sim test is about 85 lines). No `size:exception`.
