# Tasks: The needle lands where it was dropped (side-start-reliability)

Inputs: `proposal.md` (decisions D1 to D4, all approved), `design.md` (Decisions 1 to 11, test plan rows 1 to 30), `specs/turntable-playback/spec.md` (delta). Strict TDD is on (`openspec/config.yaml`): inside every task group the RED tasks come first, a task group ends in one work-unit commit, and tests ship in the same commit as the code they cover. Test numbers like "T9" refer to the rows of the design's Testing Strategy table.

Maintainer decision since the design (2026-12-18): after an accepted failed correction the existing drift rule stays in charge (design, Open Questions, resolved). There is no task to exempt skip accounting in that case.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | about 1,210 authored lines in total (tests included), in four slices: about 230, 270, 380 and 330 |
| 400-line budget risk | High |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 port and adapter (about 230) -> PR 2 landing module (about 270) -> PR 3 core wiring (about 380) -> PR 4 driver (about 330) |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main (maintainer, 2026-12-18) |

Decision needed before apply: Yes
Chained PRs recommended: Yes
Chain strategy: stacked-to-main (chosen 2026-12-18)
400-line budget risk: High

Notes on the estimate:

- Total estimate for this change is a design figure. Earlier changes in this repo landed at 1.5x to 2x their plan (see `surco-v1-foundation/tasks.md`). Slice 3 (about 380) and slice 4 (about 330) are the ones that can cross 400. Each slice therefore has a size checkpoint task with a named split point. The budget constrains slicing, never the code: no comments, tests or docs are trimmed to fit (`work-unit-commits`, `chained-pr`).
- Slices 1 to 3 ship dormant: nothing calls `prime`, and the driver ignores the new effects until slice 4. Slice 4 is the only one with live behavior and is the only rollback needed to switch the feature off.
- The two USER tasks (5.1 and 5.2) are maintainer-owned and gate the 1.1 release, not the merge of slices 1 to 3.

Slice boundaries (each builds, passes all gates and is revertible alone):

| Slice | PR | Content | Lines | Ships |
|---|---|---|---|---|
| 1 | PR 1 | Port `prime` with default; `SpotifyPlayback::prime`, `prime_body`, `start_anywhere`, docs; `FakePlayback` `Prime`; `UnavailablePlayback`; example `Logged`; adapter unit and wiremock tests | about 230 | Dormant: nothing calls `prime` |
| 2 | PR 2 | `turntable/landing.rs`: constants, `Verdict`, `landed_on`, `Landing`, `step`, `holds_polls`; verdict and step table tests | about 270 | Dormant: not wired |
| 3 | PR 3 | Core wiring: types, `machine.rs`, `record.rs`, `Rig`, machine and property tests, the two `commands.rs` updates; driver compile-only no-op arms | about 380 | Dormant: the core emits `CheckLanding` but the driver ignores it, so no `Landed` arrives and `holds_polls` never triggers |
| 4 | PR 4 | Driver `check_at`, `check_landing`, effect execution, `settle`; `SimPlayer` stubborn and stale modes; driver tests; existing driver test updates; docs | about 330 | Live behavior |

Chain bases once the strategy is chosen (do not mix strategies after the choice):

- `stacked-to-main`: each PR targets `main` and merges in order 1, 2, 3, 4. Each later PR is rebased on main after the previous merge.
- `feature-branch-chain`: PR 1 targets the tracker branch, PR 2 targets PR 1's branch, PR 3 targets PR 2's branch, PR 4 targets PR 3's branch. If a child diff shows the previous slice, retarget or rebase before review. Only the tracker merges to `main`.

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | The port can prime and the Spotify adapter sends the priming request, then resets shuffle and repeat | PR 1 | `cargo test -p elepe-spotify` and `cargo test -p elepe-core` | wiremock request-order tests in `crates/elepe-spotify/tests/playback.rs` (exact bodies, PUT order, no `GET me/player`); no live run, nothing calls `prime` yet | `ports/playback.rs`, `testing/playback.rs`, `elepe-spotify/src/playback.rs` and its tests, `auth_backend.rs`, `examples/side.rs`; removable with no behavior change |
| 2 | The landing verdict and the staged step table exist as pure, tested code | PR 2 | `cargo test -p elepe-core landing` | N/A: pure functions with fake instants, no runtime boundary; unreachable until slice 3 | `turntable/landing.rs`, `turntable/landing/tests.rs`, the `mod` line in `turntable/mod.rs` |
| 3 | The turntable arms a landing on every start and turns each step into effects | PR 3 | `cargo test -p elepe-core turntable` and `cargo test -p elepe --test drop_needle_args` | `Rig` with `FakeClock` scenarios in `turntable/tests/landing.rs` plus the proptest in `turntable/tests/properties.rs`; the driver ignores the new effects, so no live behavior | `types.rs`, `machine.rs`, `record.rs`, `turntable/tests/*`, the driver no-op arms; revert restores the pre-landing core |
| 4 | The driver reads the player after each start, primes, re-sends once and logs | PR 4 | `cargo test -p elepe runtime` | `SimPlayer` on paused Tokio time (stubborn tracks, stale reads, lift during priming); live check is USER task 5.1 | `runtime/driver.rs` arms and `check_at`, `runtime/tests/*`, `docs/development.md` lines; reverting this PR alone switches the whole feature off |

## Slice 1: Port and adapter (PR 1, about 230 lines)

Satisfies the delta spec "Play a side" (album context only for one priming request, never the side's queue) and design Decisions 3 and 9. Dormant: nothing calls `prime`.

### 1A: Port method, fakes and the shell's implementers (commit 1)

- [x] 1.1 RED (T8): in `crates/elepe-core/src/testing/playback.rs`, add tests that `FakePlayback` records `PlaybackCall::Prime { context_uri, track_uri, position_ms }` in call order and that `fail_commands_with` makes `prime` return that error, like the other commands. Also a test that an implementer that does not override `prime` gets `Ok(())` (the default). (`db6e189`) The fake and default tests sit in `crates/elepe-core/src/testing/tests.rs` (where the fakes are already tested) and in the `ports/playback.rs` test module.
- [x] 1.2 GREEN: add `PlaybackPort::prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()>` with the do-nothing default and the docs from the design's Interfaces section in `crates/elepe-core/src/ports/playback.rs`. (`db6e189`)
- [x] 1.3 GREEN: add `PlaybackCall::Prime { .. }` and the `prime` override in `crates/elepe-core/src/testing/playback.rs`; make 1.1 pass. (`db6e189`)
- [x] 1.4 RED then GREEN: `UnavailablePlayback::prime` returns its error like its other commands, in `src-tauri/src/auth_backend.rs`. Write a test next to the existing tests of its other commands first; if none exist for that type, one small test that `prime` returns the same error as `pause`. (`db6e189`)
- [x] 1.5 GREEN: `Logged::prime` in `src-tauri/examples/side.rs` prints the call and forwards it (so the live gate sees the correction, used by USER task 5.1). Examples have no test harness: verify with `cargo build -p elepe --examples` and `cargo clippy --workspace --all-targets -- -D warnings`, and record that result. (`db6e189`) `cargo build -p elepe --examples` finished; clippy clean.
- [x] 1.6 Commit: `feat(core): add PlaybackPort::prime with a do-nothing default` (tests included). (`db6e189`)

### 1B: Spotify adapter `prime` (commit 2)

- [x] 1.7 RED (T1): unit test in `crates/elepe-spotify/src/playback.rs`, next to the `play_body` test, that `prime_body` has `context_uri`, `offset.uri` and `position_ms` and has no `uris`. The existing `the_play_body_names_uris_and_a_position_never_a_context` must stay green unchanged. (`f22a5fe`)
- [x] 1.8 RED (T2 to T7): wiremock tests in `crates/elepe-spotify/tests/playback.rs`, using the existing request-order helpers: (`f22a5fe`)
  - (a) `prime` sends exactly the `prime_body` to `PUT me/player/play`.
  - (b) then `PUT shuffle=false`, then `PUT repeat=off`, in that order, after the play.
  - (c) no `GET me/player` is made (the remembered modes are untouched).
  - (d) on `NoActiveDevice` it lists devices, re-sends once by `device_id`, then resets the modes.
  - (e) any other error is returned and no mode is reset.
  - (f) a failed mode reset does not fail `prime`.
- [x] 1.9 GREEN: in `crates/elepe-spotify/src/playback.rs`, extract the private `start_anywhere(&body)` (today's `start(None)` plus the `NoActiveDevice` branch) and make `play_side` use it with its mode logic unchanged; add `prime_body` and `prime` (play request, then best-effort `reset_modes`, D4). Narrow the module docs: add a "Priming" section and limit the "never a context" line to the side's request. The `play_body` comment stays. (`f22a5fe`)
- [x] 1.10 Slice 1 gate: run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`. Record the exact results. (`f22a5fe`) fmt, clippy, `cargo test --workspace` (728 passed, 0 failed), `pnpm -C ui lint`, `typecheck`, `test` (4592 passed, 4 skipped) all green.
- [x] 1.11 Size checkpoint: count authored additions plus deletions against the base of PR 1. Natural split point if over 400: 1A and 1B are already separate commits (each green alone). Report the real count to the orchestrator. (`f22a5fe`) Real count 411 authored lines (399 added, 12 deleted; 118 in `db6e189`, 293 in `f22a5fe`), 11 over the 400 budget; about 72% is tests (295 lines). Not trimmed. See `apply-progress.md`.
- [x] 1.12 Commit: `feat(spotify): prime a track through the album context and reset the player modes` (tests and module docs included). (`f22a5fe`)

## Slice 2: The landing module (PR 2, about 270 lines)

Satisfies the delta spec requirement "The needle lands where it was dropped" for the verdict and for the schedule (timing, one correction, give-up). Pure, no I/O, dormant until slice 3. Design Decisions 4 and 5.

- [x] 2.1 RED (T9): table test in `crates/elepe-core/src/turntable/landing/tests.rs` for `landed_on(layout, requested, snapshot)`: right track playing is `Right`; another track of the side playing is `Wrong { found }`; a track of the side but paused is `Inconclusive`; no snapshot is `Inconclusive`; snapshot with no track URI is `Inconclusive`; a track not on the side is `Inconclusive` (stale item); a URI that appears twice on the side and is the requested one is `Right`. (`dbb63cb`) 8 verdict tests; RED was a compile error (`landed_on`, `Verdict` missing), GREEN 8/8. One case beyond the table: a requested index the side lacks is `Inconclusive`.
- [x] 2.2 GREEN: create `crates/elepe-core/src/turntable/landing.rs` with the constants (`FIRST_READ` 300 ms, `REREAD` 250 ms, `GIVE_UP` 2 s, `PRIME_FIRST_READ` 300 ms, `RESEND_BY` 1.5 s, flagged tunable), `Verdict` and `landed_on`. Declare `mod landing;` in `crates/elepe-core/src/turntable/mod.rs` and, to keep `clippy -D warnings` green while the module is dormant, re-export the public items there instead of adding `#[allow(dead_code)]`; confirm clippy stays clean. `SETTLE` must be reachable from `landing.rs`: widen its visibility only as far as needed. (`dbb63cb`) Constants, `Verdict`, `landed_on`; `mod landing;` and the re-export in `turntable/mod.rs`, clippy clean with no `#[allow(dead_code)]`. `SETTLE` was already `pub` in `clock.rs`, so no visibility change was needed.
- [x] 2.3 RED (T10): table test of `Landing::step` for every row of design Decision 5, with fake instants: Checking (Right, Wrong, Inconclusive reads again, Inconclusive gives up), Priming (Right, Wrong or Inconclusive reads again, otherwise re-sends), Verifying (Right, Wrong accepts, Inconclusive reads again or settles). Boundaries: an inconclusive read at 1749 ms after the request reads again, at 1750 ms gives up (`now + REREAD < since + GIVE_UP`); the same rule at the Priming `RESEND_BY` bound re-sends; `since` is re-anchored on `Prime` and `Resend`. Also `holds_polls` is true only in Priming and only before `since + RESEND_BY`. Add a test that no transition goes from Verifying back to Priming (at most one prime and one re-send per start). (`d9ada1b`) 18 step and hold tests; RED was 28 compile errors (`Landing`, `Step` missing), GREEN 26/26 in the module.
- [x] 2.4 GREEN: add `Landing { track, position_ms, since, stage }`, `Stage { Checking, Priming, Verifying }`, `Step { Settled, ReadAgain(Duration), Prime, Resend, Accept { found } }`, `Landing::new`, `Landing::step` and `Landing::holds_polls` to `crates/elepe-core/src/turntable/landing.rs`, and the `const _: () = assert!(GIVE_UP.as_millis() <= SETTLE.as_millis());` guard. (`d9ada1b`) `Landing`, `Stage`, `Step`, `new`, `step`, `holds_polls` and the `GIVE_UP <= SETTLE` const guard. Also `Landing::track()` and `position_ms()` accessors (needed by slice 3 and by the dead-code lint).
- [x] 2.5 Docs: module docs for `landing.rs` stating the schedule, that the module never reads time (the driver passes `now`), and that all constants are tunable and confirmed by the live gate (USER task 5.1). (`d9ada1b`) Module docs with the schedule diagram, the no-clock rule and the tunable note.
- [x] 2.6 Slice 2 gate: run the full gate list from task 1.10 and record the exact results. (`d9ada1b`) fmt, clippy, `cargo test --workspace` (24 suites, 754 passed, 0 failed, 1 ignored), `pnpm -C ui lint`, `typecheck`, `test` (4592 passed, 4 skipped) all green.
- [x] 2.7 Size checkpoint against the PR 2 base. Split point if over 400: 2.1 and 2.2 (verdict, about 90) versus 2.3 to 2.5 (step table). Report the real count. (`d9ada1b`) Real count 597 authored lines, all added (176 in `dbb63cb`; `d9ada1b` adds 423 and rewrites 2, net 421); 197 over the 400 budget, about 2.2x the 270 plan. Not trimmed. Split at the commit boundary (2.1 and 2.2 versus 2.3 to 2.5), each green alone. See `apply-progress.md`.
- [x] 2.8 Commit: `feat(core): judge where the needle landed and plan one correction` (tests and docs included). Two commits are allowed if the split point is used: `feat(core): judge where the needle landed` and `feat(core): plan the landing check and one correction`. (`dbb63cb`, `d9ada1b`) Used the two-commit form: `feat(core): judge where the needle landed` and `feat(core): plan the landing check and one correction`.

## Slice 3: Core wiring (PR 3, about 380 lines)

Satisfies the delta spec for: a check after every start (drop, resume, re-send), one correction, quiet right landings, cancellation by lift or eject, accepted failed corrections without a fault, and "a corrected landing is not a skip". Design Decisions 1, 2, 6, 7, 8. Dormant: the driver ignores the new effects until slice 4.

### 3A: Tests first

- [x] 3.1 RED (T11): update the two exact-effect assertions in `crates/elepe-core/src/turntable/tests/commands.rs` (about lines 166 and 518) to expect `CheckLanding { after: 300 ms }` after `ScheduleTick` on a drop. These fail until 3.6. (`7e1c87a`) Both `commands.rs` assertions (drop and resume) now expect `CheckLanding { after: 300 ms }` after `ScheduleTick`; RED was the compile error of the missing variant, GREEN with the start in `7e1c87a`.
- [x] 3.2 Test support in `crates/elepe-core/src/turntable/tests.rs`: `Rig::apply` handles the new effects, a `Rig::land(snapshot)` helper feeds `Observation::Landed`, and `landing_at` helpers. These are used by the red tests below and do not change existing tests' meaning. (`7e1c87a`, `bac972b`) `Rig::apply` handles `Prime` (the scripted device plays that track alone, like the sim of slice 4), `CheckLanding` and `Mislanded` (`7e1c87a`); `Rig::land` and `Rig::land_after(by, snapshot)` (`bac972b`, where the first caller is). Named `land_after` instead of `landing_at`: it advances the clock and feeds the read.
- [x] 3.3 RED (T12 to T21): create `crates/elepe-core/src/turntable/tests/landing.rs` with `Rig` and `FakeClock` scenarios: (`7e1c87a`, `bac972b`, `1f8774d`) `tests/landing.rs`: scenarios (a) to (g), (i), (j), (k) in `bac972b` (the cancellation and arming cases in `7e1c87a`), (h) in `1f8774d` as two tests (the held poll, and that a held poll is no skip) plus the other stages. 22 tests in `tests/landing.rs`. RED was 25 compile errors (variants, `landing_pending`, `album_uri` missing), then runtime failures once the types existed.
  - (a) a right `Landed` emits nothing.
  - (b) a wrong `Landed` emits `[Prime { album uri, track uri, 0 }, CheckLanding { 300 ms }]`.
  - (c) in Priming, a right read emits `[PlaySide { same uris, same offset }, ScheduleTick, CheckLanding]` and re-anchors the clock so the position after the re-send counts from it.
  - (d) in Verifying, a wrong read emits `[Mislanded]` and any further `Landed` emits nothing.
  - (e) `PrimeFailed` clears the landing, sets no fault and emits nothing.
  - (f) a resume primes and re-sends at the resume position.
  - (g) lift and eject clear the landing, a later `Landed` emits nothing and `landing_pending()` is false.
  - (h) a poll during Priming is ignored, and after `RESEND_BY` it is not.
  - (i) a corrected drop on track 0 that runs out reports `skipped: false` and `completed: true`.
  - (j) `Landed` outside `Playing` emits nothing.
  - (k) a failed correction re-send (`PlayFailed`) keeps its existing meaning (needle up with a fault) and clears the landing (Decision 6).
- [x] 3.4 RED (T22): in `crates/elepe-core/src/turntable/tests/properties.rs`, a proptest over any sequence of `Landed` snapshots (right, wrong, stale, paused, absent) and instants after a drop: at most one `Prime` and at most two `PlaySide` per start; `skipped` is never set by `Landed`; the landing always settles within `GIVE_UP + RESEND_BY + GIVE_UP` of the drop. (`1f8774d`) Proptest `a_landing_corrects_at_most_once_never_skips_and_always_settles` in `tests/properties.rs`: at most one `Prime`, at most two `PlaySide` (the drop's and the correction's), no `Pause` or `LogSide`, settles within `GIVE_UP + RESEND_BY + GIVE_UP` plus 100 ms of delay per stage, silent once settled, `skipped` equals the drop's own. The property holds on the slice 2 table and the wiring, so it was GREEN on first run (after fixing my own count of the drop's `PlaySide`); a mutation (Verifying wrong returns `Prime`) failed it, then was reverted.

### 3B: Code

- [x] 3.5 GREEN: in `crates/elepe-core/src/turntable/types.rs` add `Observation::Landed(Option<PlaybackSnapshot>)`, `Observation::PrimeFailed(PortErrorKind)`, `Effect::Prime { context_uri, track_uri, position_ms }`, `Effect::CheckLanding { after: Duration }` and `Effect::Mislanded { side, requested, found }`, with the docs from the design. In `crates/elepe-core/src/turntable/record.rs` add `album_uri()` and a small test for it. (`7e1c87a`, `bac972b`) The two observations and three effects with docs (`7e1c87a`); `Record::album_uri()` with its test, used by the priming effect (`bac972b`).
- [x] 3.6 GREEN: in `crates/elepe-core/src/turntable/machine.rs` add the `landing: Option<Landing>` field armed in `start()` (always replacing an earlier landing, and emitting `CheckLanding { after: FIRST_READ }` after `ScheduleTick`); `on_landed` and `on_prime_failed` handled only in `State::Playing` with a landing armed; `resend` (same URIs, same offset, same position, clock re-anchored to `started_at = now`); the poll hold in `on_snapshot` (`landing.holds_polls(now)`); the landing cleared in `lift`, `needle_up` (fault), `run_out` and `eject`; and `pub fn landing_pending(&self) -> bool` with its docs. Make 3.1, 3.3 and 3.4 pass. (`7e1c87a`, `bac972b`, `1f8774d`) Field, arming in `start()` through a shared `send_side`, clearing in `lift`, `needle_up`, `run_out`, `put_away` (eject) and the paused-in-Spotify branch, `landing_pending` (`7e1c87a`); `on_landed`, `prime`, `PrimeFailed`, the second send re-anchoring the clock (`bac972b`); the poll hold (`1f8774d`).
- [x] 3.7 GREEN: compile-only arms in `src-tauri/src/runtime/driver.rs` so the three new effects and two new observations compile, doing nothing, with a comment that slice 4 wires them. Evidence that nothing changed: every existing driver test and `src-tauri/tests/drop_needle_args.rs` pass unchanged. (`7e1c87a`) One arm in `driver.rs` `execute` for the three effects, with the comment. The driver never matches observations, so none needed. Every existing driver test and `drop_needle_args` pass unchanged.
- [x] 3.8 Docs: update the `turntable/mod.rs` module docs (the landing in the effect and observation lists). (`7e1c87a`, `bac972b`, `1f8774d`) `turntable/mod.rs` table rows, a landing bullet and the poll hold sentence.
- [x] 3.9 Slice 3 gate: full gate list from task 1.10, and confirm `src-tauri/tests/drop_needle_args.rs` and all existing driver tests are green with no edits. Record the exact results. (`1f8774d`) fmt clean, clippy clean, `cargo test --workspace` 778 passed, 0 failed, 1 ignored (754 plus 24), `pnpm -C ui lint` and `typecheck` clean, `pnpm -C ui test` 4592 passed, 4 skipped. No generated file changed. `drop_needle_args` and all driver tests unchanged and green.
- [x] 3.10 Size checkpoint against the PR 3 base (this is the likeliest slice to cross 400, about 380 planned, tests are most of it). Honest split point if over 400: 3A and 3B cannot ship apart (red tests), so split by behavior at the commit boundary after step 3.6 for the Priming poll hold and `skipped` accounting: PR 3a has types, `record.rs`, `start()`, `on_landed`, `Resend` and cancellation; PR 3b has the poll hold, properties and docs. If no cohesive split fits, stop, keep the best cohesive split, and report the smallest honest count with a `size:exception` recommendation. Do not shrink tests or comments to fit. (`1f8774d`) Real count 867 authored lines (860 added, 7 deleted), 2.3x the 380 plan, about 77% tests. Per commit: `7e1c87a` 197, `bac972b` 494, `1f8774d` 190. The split named here (3A and 3B cannot ship apart) is finer: arming and cancellation, then the correction, then the poll hold. The correction commit cannot shrink below 494 without a contrived step. Nothing trimmed. See `apply-progress.md`.
- [x] 3.11 Commit(s), by work unit with tests included: `feat(core): arm a landing check on every side start` (3.1 to 3.8). If split: `feat(core): hold polls while a correction is in flight` for the poll hold and its tests. (`7e1c87a`, `bac972b`, `1f8774d`) Three commits: `feat(core): arm a landing check on every side start`, `feat(core): correct a wrong landing once`, `feat(core): hold polls while a correction is in flight`.

## Slice 4: Driver (PR 4, about 330 lines)

Satisfies the live behavior of every scenario of the delta spec at driver level, and the testable half of the success criteria. Design Decisions 2, 6, 8, 10 and the "Driver timer schedule" table. This is the only slice that changes runtime behavior.

### 4A: Simulator and updates to existing tests (RED first)

- [x] 4.1 `SimPlayer` additions in `src-tauri/src/runtime/tests/sim.rs`: `Call::Prime { context_uri, track_uri, position_ms }`; `prime()` (plays that track alone from `position_ms`, the closest the sim gets to a context, and heals a stubborn track); `set_stubborn(track_uri, instead: usize)` (a `play_side` whose offset points at that URI starts index `instead`, until a prime of that URI heals it); `set_stubborn_forever` for T25; `set_stale_reads(duration)` (`state()` reports the previous item for that long after each start). Test support only: it is exercised by 4.3. (`6c3808b`, `fd9fba6`) `Call::Prime`, `prime()`, `set_stubborn`, `set_stubborn_forever`, `fail_next_prime`, `primes()`, `served()` (the tracks `state()` answered with, for T29) in `fd9fba6`; `set_stale_reads` in `6c3808b`, where its tests are.
- [x] 4.2 RED: update the existing driver tests whose cadence now includes the landing read, each keeping its original meaning, so they fail until 4.4: (`6c3808b`) `faults.rs`, the `polling.rs` cadence test and `side.rs` as listed; RED was 12 failures with the new tests (below). The rate-limit and quota tests (three, one more than listed: `the_quota_pause_still_lets_the_end_of_the_side_be_checked` also scripted its failure before the drop) script their failure after `elapse(ms(400))`, not 300 ms: a test timer at exactly the landing read's instant races with the driver's.
  - `src-tauri/src/runtime/tests/faults.rs` (about line 42): expected read gaps become `[ms(300), secs(10), secs(20)]`.
  - `src-tauri/src/runtime/tests/polling.rs` cadence test: drop the reads before `SETTLE` from its gap check and gain `ms(300)`.
  - `src-tauri/src/runtime/tests/polling.rs` rate-limit and quota tests: script their failure after `elapse(ms(300))` so it still hits the first poll rather than the landing read.
  - `src-tauri/src/runtime/tests/side.rs` (about line 229): the read count goes from 3 to 4.
- [x] 4.3 RED (T23 to T30): create `src-tauri/src/runtime/tests/landing.rs` on `SimPlayer` with paused Tokio time: (`6c3808b`, `fd9fba6`) `tests/landing.rs`: (a) and (h) and (i) in `6c3808b` (plus a right resume, and that a right landing announces nothing and leaves the poll at 10 s); (b) to (g) in `fd9fba6`. 13 tests. RED was 12 failures before `6c3808b` and 7 before `fd9fba6`.
  - (a) a right drop plays once, reads once at 300 ms and sends nothing else in the first 2 s.
  - (b) a stubborn track: call order `Play, State, Prime, State.., Play, State`; prime at 300 ms; the re-send is no sooner than 300 ms and no later than 1.5 s after the prime; the view shows the requested track.
  - (c) a track that stays stubborn: one `Prime`, two `Play`, then nothing more, the side plays on and no fault is shown.
  - (d) a prime failure: no re-send, no fault.
  - (e) a lift during priming: `Pause`, no second `Play`, no further reads.
  - (f) a resume on a stubborn track: prime and re-send carry the resume position.
  - (g) after a correction the side runs out by itself, the runout pause comes and no `FOREIGN` item is read before it.
  - (h) stale reads for 1.5 s: no prime, and reads stop at the bound.
  - (i) a failed landing read is inconclusive and does not set `suspended_until`, a fault, `volume` or `seen` (Decision 10).

### 4B: Driver code

- [x] 4.4 GREEN: in `src-tauri/src/runtime/driver.rs`: (`6c3808b`, `fd9fba6`) `check_at`, `wait`, `check_landing`, `CheckLanding` arm, `settle` in `6c3808b`; `Prime` and `Mislanded` arms in `fd9fba6`. Deviation: a landing read that only asks for another read (`CheckLanding` and nothing else) runs the effect but does not `settle` or `announce` (design Decision 10 names a prime or a re-send); see `apply-progress.md`.
  - add `check_at`; `wait()` sleeps until `min(poll_at, tick_at, check_at)`.
  - add `check_landing()`: clear `check_at`; return if `!landing_pending()`; `state()`; feed `Observation::Landed(snapshot or None)` at `observed_at(sent, received)`; if the core returns effects, `execute`, `settle` and `announce`; otherwise do none of those and leave `volume`, `seen` and `suspended_until` untouched.
  - `execute` arms: `CheckLanding { after }` sets `check_at = Instant::now() + after`; `Prime` calls `playback.prime(..)` with an `info!` log and, on error, a `warn!` with the error kind and feeds `PrimeFailed(kind)`; `Mislanded` logs `warn!` with the side letter and 1-based track numbers; landing read errors log `debug!` with the kind. No URIs, titles or account data in any log.
  - `settle()` clears `check_at` when `!landing_pending()`.
  Make 4.2 and 4.3 pass; `src-tauri/tests/drop_needle_args.rs` stays green unchanged.
- [x] 4.5 Docs: `src-tauri/src/runtime/mod.rs` module docs mention the landing check; `docs/development.md`, "Turntable (plays audio)" section (about lines 77 to 88): add a bullet that after each start the driver checks the track and may prime and re-send once, that `--driver` output shows `Play`, `State`, `Prime` and re-send lines for a corrected drop, and a pointer to the live gate (USER task 5.1). No other doc changes: IPC, bindings and UI are untouched. (`6c3808b`, `fd9fba6`) `runtime/mod.rs` bullets for the landing check and the correction; `docs/development.md` bullet in "Turntable (plays audio)".
- [x] 4.6 Slice 4 gate: full gate list from task 1.10, then `pnpm -C ui tokens:check` and `pnpm -C ui art:check` are not needed (no tokens or art change). Record the exact results. (`fd9fba6`) fmt clean, clippy clean, `cargo test --workspace` 791 passed, 0 failed, 1 ignored, `pnpm -C ui lint` and `typecheck` clean, `pnpm -C ui test` 4592 passed, 4 skipped, `cargo build -p elepe --examples` finished.
- [x] 4.7 Size checkpoint against the PR 4 base. Split point if over 400: 4A plus the `faults.rs`, `polling.rs` and `side.rs` updates with the minimum driver (`check_at`, `check_landing`, `CheckLanding`) versus the `Prime` and `Mislanded` execution with their tests. Report the real count. (`fd9fba6`) Real count 679 authored lines (654 added, 25 deleted) against `717cf56`, `openspec/` excluded; 2.1x the 330 plan. Per commit: `6c3808b` 295, `fd9fba6` 396. Nothing trimmed. See `apply-progress.md`.
- [x] 4.8 Commit(s): `feat(runtime): check where the needle landed and correct a wrong start once` (4.1 to 4.5). If split: `feat(runtime): read the player after each side start` then `feat(runtime): prime and re-send once on a wrong landing`. (`6c3808b`, `fd9fba6`) Used the split form: `feat(runtime): read the player after each side start` and `feat(runtime): prime and send the side again once on a wrong landing`.

### 4C: Tuning from the first live gate run (added 2026-12-18)

The first run of 5.1 (30 real drops through the driver, albums 25 to 39 of the maintainer's library) corrected 5 of 5 wrong on-side starts, kept shuffle and repeat off, reached a clean runout and resumed right. It also found two defects, approved by the maintainer for fixing here:

- The give-up bound is counted from when the side request is sent. The request itself took 1.2 to 1.7 s live, so only about 0.5 s of reads were left (two reads). A stale read lasting longer would end the check uncorrected.
- The re-send after a prime starts the requested track again from the drop's position, after the primed track had already played about 1 s. The listener hears the right track restart.

- [x] 4.9 RED: tests (landing step table and driver) that `GIVE_UP` is counted from when the request that started the side returned, not from when it was sent: with a slow request, reads continue until about 2 s after the return. (`a2730ae`) Four step-table tests (`landing/tests.rs`: checking, priming, verifying, and a request that returned at once), five `Rig` tests (`tests/landing.rs`) and one driver test on `SimPlayer::set_request_latency` (1.5 s request, reads until 3.3 s, then the poll at 11.5 s). RED: 19 compile errors in `elepe-core` for both 4.9 and 4.10 (`request_returned`, `Observation::RequestReturned` missing) and the driver test failed at runtime (`[1.8s, 11.5s]` against `[1.8s ... 3.3s, 11.5s]`).
- [x] 4.10 RED: tests that the re-send after a prime continues the requested track where the latest right read places it (its progress plus the time since that read), not from the drop's position; and that with no right read (the `RESEND_BY` bound) it still uses the drop's position. (`934493a`) Four `Landing` tests (latest read plus elapsed, a resume, no right read keeps the position, no wrap), four `Rig` tests (progress 902 and 1175, the clock follows, no skip after a 4 s continued position, the resume bound with no right read) and three updated expectations in `tests/landing.rs` plus four in the driver tests (re-send at 300 ms, resume at 10,800 ms). RED: compile errors (`note_progress`, `resend_position_ms`) and 4 driver tests failing at runtime on the position.
- [x] 4.11 GREEN: implement 4.9 and 4.10; update the delta spec and design text where they state the give-up anchor and the re-send position, with a one-line rationale citing this live run. (`a2730ae`, `934493a`, docs commit) The driver reports each side or priming request that returned (`Observation::RequestReturned`, fed after `play_side` and `prime`); the landing counts its bounds, and the turntable the settle window, from that instant. The re-send starts at the latest right read's progress and the clock starts there too. Spec and design updated with the 2026-12-18 rationale.
- [x] 4.12 Commit(s): conventional, tests included, each green alone. (`a2730ae`, `934493a`) `feat(core): count the landing bounds from when each request returned` (394 authored lines) and `feat(core): send the side again from where the primed track has got to` (195). Each checked alone for fmt, clippy and tests.

## Slice 5: Maintainer-owned live checks (USER tasks)

Never ticked by agents. The maintainer runs them and ticks them. Both play real audio or touch the listener's Spotify account, so agents must ask before running anything for them (`CLAUDE.md`). They depend on slice 4 being on the build the maintainer runs. Without them the 1.1 release is blocked (design, "USER live gate"; proposal D2).

- [x] 5.1 USER: live gate on fresh failing tracks. Approved by the maintainer on 2026-12-19 from two runs through the real driver (96 drops). Run 1 (albums 25 to 39, before 4C): 5 of 5 wrong on-side starts corrected, a corrected last track of side A reached a clean runout with nothing after it at +3, +8 and +15 s, a resume landed right. Run 2 (track 2 of every side, after 4C): 5 of 5 corrected, the re-send moved the requested track by -73, -92, -157 and -811 ms (it restarted from 0 before 4C). Shuffle and repeat were off after every prime. The right track was heard about 3.3 to 4.2 s after the drop, mostly Spotify's own request latency; the constants stay as they are. Drops that never played the requested track (Spotify kept an off-side item) are problem 2, `hidden-track-filter`. Run on the release build and the `side` example (`cargo run -p elepe --example side -- <ALBUM> --driver --from-track N --play`; plays real audio on the maintainer's Spotify, so ask first). A track heals after one prime, so every failing track gives one observation: start with a fresh scan (last track of side A and first track of side B across many albums, through the driver) and keep every `Logged` timeline. Confirm:
  - (a) Scan and timing (D3): on each wrong start the requested track is heard within about 1 s of the drop, and the timeline reads Play, read, Prime, reads, Play, read. Confirm or tune the constants in `crates/elepe-core/src/turntable/landing.rs` (`FIRST_READ`, `REREAD`, `GIVE_UP`, `PRIME_FIRST_READ`, `RESEND_BY`); a tuning change is a new agent task.
  - (b) Order and runout: after a corrected drop, shuffle and repeat are off and the side stops by itself at runout, with no track of the next side or any other content heard.
  - (c) Right landings: a few normal drops and resumes sound exactly as before.
- [x] 5.2 USER: D2 history check. Approved by the maintainer on 2026-12-19. Spotify's recently played (read through the API at 00:51, 01:28 and 02:05 UTC) lists none of the about 100 short starts and none of the 10 primes from the two live gate runs. Positive control: a 49 s track played to its natural end was listed within about 30 s, so the list is timely and the absence is real. Elepé's own import reads the same list, so it cannot pick them up either. A few minutes after a primed drop from 5.1, confirm that the sub-second primed start does not appear in Spotify's recently played and does not appear in Elepé's own recently-played import or history. Required before the 1.1 release. If it does appear, stop and raise it with the orchestrator: it is a one-way door (anything Spotify records cannot be undone) and needs a new decision before release.

## Slice 6: Closing

- [x] 6.1 (`verify-report.md`, 2026-12-19: 0 critical, 3 warnings, 5 suggestions, all gates green; W3 is resolved: PRs #79 to #82 carried `size:exception`) After PRs 1 to 4 merge and 5.1 and 5.2 are ticked by the maintainer: run `sdd-verify` for this change against the delta spec. Nothing in this change edits `surco-v1-foundation/design.md:72` (design Decision 11); the archive phase merges the delta spec into `openspec/specs/turntable-playback/spec.md` (or into the open change's spec if `surco-v1-foundation` is not archived yet, see proposal Dependencies).
- [x] 6.2 (recorded 2026-12-19; one more observation from the 5.2 check: a side's last track, paused by the runout about 3 s before its end, never appeared in Spotify's recently played, so it may never reach Spotify's or Elepé's history; pre-existing, not caused by this change, needs a product decision) Open follow-ups, out of scope and not tasked here: cross-album pressings (M2) need each track's own album URI (`Track` has none today); `hidden-track-filter` for problem 2; whether a `429` on a landing read is an immediate error or a wait (non-blocking, bounded by 2 s). Ideas for later versions go to `docs/v2-ideas.md`.

## Dependency order

```
1A -> 1B                      (PR 1; 1A first because 1B reuses the port default and the fake)
2.1 -> 2.2 -> 2.3 -> 2.4 -> 2.5 (PR 2; needs nothing from PR 1)
3.1..3.4 -> 3.5 -> 3.6 -> 3.7 (PR 3; needs PR 2 for Landing, Verdict and the constants)
4.1 -> 4.2, 4.3 -> 4.4 -> 4.5 (PR 4; needs PR 3 for the effects and observations, PR 1 for `prime`)
5.1 -> 5.2                    (USER; needs PR 4 built)
```

PR 1 and PR 2 do not depend on each other, so they can be built in either order; the chain keeps them in the order above so the stack bases stay simple. Slice 3 needs PR 2 and slice 4 needs PRs 1 and 3. A single agent writes them in order; no parallel writers.
