# Apply progress: side-start-reliability

Mode: Strict TDD (`openspec/config.yaml`, runner `cargo test --workspace && pnpm -C ui test`).
Branches: `feat/m1-device-33` (slice 1), `feat/m1-device-34` (slice 2, on top of 33), `feat/m1-device-35` (slice 3, on top of 34), `feat/m1-device-36` (slice 4, on top of 35). Delivery: ask-on-risk, chain strategy stacked-to-main. Not pushed.

## Batch 1: slice 1, port and adapter (PR 1)

Tasks 1.1 to 1.12 done. Slices 2 to 4 and the USER tasks (5.x) are untouched.

| Commit | Content |
|---|---|
| `db6e189` `feat(core): add PlaybackPort::prime with a do-nothing default` | Port method and default, `FakePlayback` `Prime`, `UnavailablePlayback::prime`, example `Logged::prime`, tests |
| `f22a5fe` `feat(spotify): prime a track through the album context and reset the player modes` | `prime_body`, `start_anywhere`, `SpotifyPlayback::prime`, module docs, unit and wiremock tests |

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 1.1 to 1.3 | `crates/elepe-core/src/testing/tests.rs`, `crates/elepe-core/src/ports/playback.rs` | Unit | 176/176 `elepe-core` | 5 compile errors (`prime`, `PlaybackCall::Prime` missing) | 179/179 | Recorded order with exact args; failing device still records; default returns `Ok(())` | None needed |
| 1.4 | `src-tauri/src/auth_backend.rs` | Unit | 330 `elepe` lib tests green before | Panic: default `Ok(())` made `unwrap_err` fail | 2/2 of the unavailable-player tests | Same error as `pause`, kind `Unexpected` | None needed |
| 1.5 | `src-tauri/examples/side.rs` | None (example, no harness) | N/A | N/A | `cargo build -p elepe --examples` finished, clippy clean | N/A | None needed |
| 1.7 | `crates/elepe-spotify/src/playback.rs` | Unit | 44/44 | Compile error (`prime_body` missing) | 45/45 | Two bodies (position 5000 and 0), no `uris` | None needed |
| 1.8 | `crates/elepe-spotify/tests/playback.rs` | Integration (wiremock) | 44/44 | 7 of 7 new tests FAILED against the do-nothing default | 51/51 | (a) exact body; (b) order play, shuffle, repeat with no GET; remembered modes untouched for `release`; (d) no-device fallback by `device_id` then modes; (e) 403 and 401 return the kind with no device list and no mode, no usable device returns `NoActiveDevice`; (f) both mode failures still `Ok` and both modes tried | None needed |
| 1.9 | same as 1.7 and 1.8 | Unit and integration | existing 44 playback tests unchanged and green after `play_side` moved onto `start_anywhere` | covered by 1.7 and 1.8 | 51/51 | covered | `start_anywhere` extracted; `play_side` mode logic unchanged |

### Test summary

- Tests written: 3 in `elepe-core` (2 fake, 1 default), 1 in `src-tauri`, 1 adapter unit, 7 wiremock. Total 12.
- Existing tests edited: none.
- Layers: unit (5), integration with wiremock (7).
- Pure functions created: `prime_body`.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-core` 179 passed; `cargo test -p elepe-spotify` all suites green (`playback` 51 passed, lib 45 passed, 1 ignored as before); `cargo test -p elepe --lib unavailable_player` 2 passed |
| Runtime harness | wiremock request-order tests in `crates/elepe-spotify/tests/playback.rs` (exact bodies, PUT order, no `GET me/player`). No live run; nothing calls `prime` yet. |
| Rollback boundary | `ports/playback.rs`, `testing/playback.rs`, `testing/tests.rs`, `elepe-spotify/src/playback.rs` and `tests/playback.rs`, `auth_backend.rs`, `examples/side.rs`; removable with no behavior change |

### Slice 1 gate (task 1.10), observed results

| Command | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 24 suites, 728 passed, 0 failed |
| `pnpm -C ui lint` | clean (`eslint .`) |
| `pnpm -C ui typecheck` | clean (`tsc --noEmit`) |
| `pnpm -C ui test` | 4592 passed, 4 skipped |

`src-tauri` is a workspace member (`members = ["crates/*", "src-tauri"]`), so the workspace commands cover it. No generated file changed (`git status` clean except the untracked `design/art/elepe.lnk`, which was never staged).

### Size checkpoint (task 1.11)

Authored changed lines against the base `eba69af` (openspec docs excluded, there are none in these commits): 399 added, 12 deleted, 411 in total.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `db6e189` | 117 | 1 | 118 |
| `f22a5fe` | 282 | 11 | 293 |

About 72% of the lines are tests, 295 of 411 (`testing/tests.rs` 43, `ports/playback.rs` 10, `auth_backend.rs` 14, adapter unit test 23, wiremock tests 205); the other 116 are production code, module docs and the example. The plan said about 230; this is 1.8x, in line with the note in `tasks.md`. Nothing was trimmed. The two commits are each green alone, so PR 1 can split at the commit boundary (118 and 293), or take a `size:exception` for 11 lines over.

### Deviations from design

- The `FakePlayback` tests live in `crates/elepe-core/src/testing/tests.rs`, where the other fake tests already are, not in `testing/playback.rs` (design row 8 allows either).
- The `Logged::prime` line prints the 1-based track number from the side's URIs (`?` when the URI is not on the side) and the position, never a URI, like the example's other lines.
- Task 1.8 (e) for a 401: the HTTP client sends the play a second time after a token refresh, so the test asserts only that no other request (device list, mode) was sent, not an exact single request.

### Issues found

None.

## Batch 2: slice 2, the landing module (PR 2)

Tasks 2.1 to 2.8 done on `feat/m1-device-34`. Slices 3 and 4 and the USER tasks (5.x) are untouched.

| Commit | Content |
|---|---|
| `dbb63cb` `feat(core): judge where the needle landed` | `turntable/landing.rs` with the five constants, `Verdict`, `landed_on`; `mod landing;` and the re-export in `turntable/mod.rs`; 8 verdict tests |
| `d9ada1b` `feat(core): plan the landing check and one correction` | `Landing`, `Stage`, `Step`, `new`, `track`, `position_ms`, `step`, `holds_polls`, the `GIVE_UP <= SETTLE` const guard, module docs with the schedule; 18 step and hold tests |

### TDD cycle evidence (batch 2)

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 2.1, 2.2 | `crates/elepe-core/src/turntable/landing/tests.rs` | Unit (pure) | N/A (new files); `mod.rs` edited, 179/179 `elepe-core` before | 34 compile errors (`landed_on`, `Verdict` missing) with the empty module declared | 8/8 | Right on first and last track; Wrong names the track found (0 and 4); paused right and paused other; no snapshot; no URI; off-side stale read; duplicate URI at both positions and Wrong with a duplicate (nearest wins, found 3); requested index the side lacks | None needed |
| 2.3, 2.4 | same | Unit (pure) | 8/8 module, 179/179 crate before | 28 compile errors (`Landing`, `Step` missing) | 26/26 module | Every row of Decision 5: Checking (Right, Wrong, Inconclusive then Wrong, give up at 1749/1750 ms, the full 300..1800 read cadence); Priming (Right, Wrong and Inconclusive reads again, 1249/1250 ms boundary for both verdicts, bound counted from a late prime); Verifying (Right, Wrong accepts with the track, Inconclusive 1749/1750 ms counted from the re-send); no Prime or Resend after a re-send over 4 verdicts and 6 instants (24 probes); `holds_polls` in all three stages with the 1499/1500 ms boundary and after the re-send | Clippy `match_same_arms` (pedantic) forced the last two arms to merge (`(_, Right | Inconclusive)` after the guarded arm); tests re-run green |
| 2.5 | `landing.rs` docs | N/A | N/A | N/A | clippy and `missing_docs` clean | N/A | N/A |

### Test summary (batch 2)

- Tests written: 26 (8 verdict, 18 step, hold and constants). Existing tests edited: none.
- Layers: unit, pure functions on fake instants. No mocks.
- Pure functions created: `landed_on`, `Landing::step`, `Landing::holds_polls` (plus `fits`, `resend` helpers).

### Work unit evidence (batch 2)

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-core landing`: 26 passed, 0 failed (8 after `dbb63cb`) |
| Runtime harness | N/A: pure functions with fake instants, no runtime boundary; unreachable until slice 3 |
| Rollback boundary | `turntable/landing.rs`, `turntable/landing/tests.rs` and the `mod landing;` plus `pub use landing::{..}` lines in `turntable/mod.rs`; removable with no behavior change |

### Slice 2 gate (task 2.6), observed results

Each commit was checked alone for fmt, clippy and the module tests (green); the full gate ran on the final tree.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean (no `#[allow(dead_code)]`; the re-export keeps the dormant module reachable) |
| `cargo test --workspace` | 24 suites, 754 passed, 0 failed, 1 ignored (728 from slice 1 plus 26) |
| `pnpm -C ui lint` | clean (`eslint .`) |
| `pnpm -C ui typecheck` | clean (`tsc --noEmit`) |
| `pnpm -C ui test` | 4592 passed, 4 skipped |

### Size checkpoint (task 2.7)

Authored changed lines against the base `891b5a4` (`openspec/` excluded): 597 added, 0 deleted, 597 in total. The plan said about 270; this is 2.2x, more than the 1.8x of slice 1.

| Commit | Added | Deleted |
|---|---|---|
| `dbb63cb` | 176 | 0 |
| `d9ada1b` | 423 | 2 (the re-export line of the first commit, rewritten) |

By file: `landing.rs` 215 (92 are doc and plain comments), `landing/tests.rs` 378, `mod.rs` 4. Tests are 63%. Nothing was trimmed. Honest split point: the commit boundary (176 and 421 net), each green alone, as `tasks.md` 2.7 names (verdict versus step table). The step half alone is still about 421, over 400 by itself, so splitting does not bring either PR under budget by commit; only a `size:exception` for PR 2 as a whole (197 over) or a second split inside the step table (Checking and Verifying rows versus Priming and the hold) would. The maintainer decides.

### Deviations from design (batch 2)

- `Landing` has two read accessors, `track()` and `position_ms()`, that the design's interface does not list. Without them the two fields are never read in slice 2 (rustc `dead_code`), and slice 3's machine needs them to build the `Prime` and `Resend` effects. Both are tested.
- `landed_on` returns `Inconclusive` when `requested` is not an index of the layout. The design table does not cover it; nothing can be Right there, and Wrong or a priming request for a track the side lacks would be wrong.
- The `GIVE_UP <= SETTLE` guard is a `const _: () = assert!(..)` in `landing.rs` as designed. A runtime `assert!` test of the same was dropped because clippy flags assertions on constants.
- `SETTLE` was already `pub` in `turntable/clock.rs`, so no visibility was widened.

### Issues found (batch 2)

None.

## Batch 3: slice 3, core wiring (PR 3)

Tasks 3.1 to 3.11 done on `feat/m1-device-35`. Slice 4 and the USER tasks (5.x) are untouched. The feature is dormant: the driver ignores `Prime`, `CheckLanding` and `Mislanded`, so no landing read happens.

| Commit | Content |
|---|---|
| `7e1c87a` `feat(core): arm a landing check on every side start` | `Observation::Landed` and `PrimeFailed`, `Effect::Prime`, `CheckLanding` and `Mislanded` with docs; `landing` field armed in `start()` through a shared `send_side`; cleared in `lift`, `needle_up`, `run_out`, `put_away` and the paused-in-Spotify branch; `landing_pending()`; `Rig::apply` arms; the two `commands.rs` assertions; the driver no-op arm; 2 arming and cancellation tests; docs |
| `bac972b` `feat(core): correct a wrong landing once` | `on_landed`, `prime`, `PrimeFailed` handling, second send re-anchoring the clock, `Mislanded`; `Record::album_uri()`; `Rig::land` and `land_after`; 17 more tests in `tests/landing.rs` and 1 in `record.rs`; docs |
| `1f8774d` `feat(core): hold polls while a correction is in flight` | the poll hold in `on_snapshot`; 3 hold tests; the proptest; docs |

### TDD cycle evidence (batch 3)

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 3.1 | `turntable/tests/commands.rs` | Unit (Rig) | 126/126 `elepe-core turntable` | compile errors with the rest of 3.2 and 3.3 (below) | 150/150 `turntable` once the start emitted `CheckLanding` | Drop and resume, the two assertions | None needed |
| 3.2, 3.3 | `turntable/tests.rs`, `turntable/tests/landing.rs` | Unit (Rig and FakeClock) | same 126 | 25 compile errors (`CheckLanding`, `Prime`, `Mislanded`, `Landed`, `PrimeFailed`, `landing_pending`, `album_uri` missing); with the types added, the first runtime run had 18 landing tests failing; most were my test album (the packer splits six tracks into two sides, so track 4 did not exist), fixed with 12 tracks, and one was my wrong album-completion count for a two-sided album, fixed by playing side B too | all 22 tests of `landing.rs` pass in the final tree (`elepe-core` 229/229) | (a) right on tracks 0, 4 and 5; reads that cannot tell (stale, paused, no player); stale then wrong; give up at 1800 ms; wrong primes; send again at the first right read and at the last read before 1.5 s; right and wrong after the second send; prime rejected for three kinds; failed second send; resume at 90 s; a new start replaces the landing; lift and eject in both stages; pause, no device, failed start and runout end the landing; reads outside Playing in four states; a corrected drop on track 0 (not skipped) and on track 4 (skipped) played through to the album | None needed |
| 3.4 | `turntable/tests/properties.rs` | Property | 150/150 | The property held on the first run once I counted the drop's own `PlaySide`; it cannot fail the wiring today, so I broke the step table on purpose (Verifying wrong returns `Prime`): it failed with a minimal input, then the change was reverted | 229/229 `elepe-core` | Five read kinds, tracks 0 to 4, delay up to 100 ms per read, 1 to 40 reads, then silence | None needed |
| 3.5 | `turntable/record.rs` (inline test) | Unit | 126/126 | compile error (`album_uri` missing) | 1 test | Two album URIs | None needed |
| 3.6 | the tests above | Unit | as above | the poll hold tests failed at runtime before `1f8774d`: the held poll returned `ScheduleTick` instead of nothing, and the held-poll run was a skip | 150/150 `turntable` | Held at 2.1 s, free at 3.4 s; Checking and Verifying not held; the skip flag after a held poll | `send_side` extracted so the start and the second send share one request (`PlaySide`, `ScheduleTick`, `CheckLanding`) |
| 3.7 | existing driver tests and `src-tauri/tests/drop_needle_args.rs` | Contract | existing driver tests green before (workspace gate) | N/A (compile-only arm; no behavior to test) | all unchanged and green | N/A | None needed |
| 3.8 | `turntable/mod.rs` docs | N/A | N/A | N/A | clippy and `missing_docs` clean | N/A | N/A |

### Test summary (batch 3)

- Tests written: 22 in `tests/landing.rs`, 1 proptest, 1 in `record.rs`. Total 24. Existing tests edited: the two exact-effect assertions in `commands.rs` (task 3.1). No other existing test changed.
- Layers: unit on `Rig` with `FakeClock` (23), property (1).
- Pure functions created: `Turntable::on_landed`, `prime`, `send_side` (state machine, no I/O).

### Work unit evidence (batch 3)

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-core turntable`: 150 passed, 0 failed (126 before) |
| Runtime harness | `Rig` with `FakeClock` scenarios in `turntable/tests/landing.rs` and the proptest in `turntable/tests/properties.rs`. The driver ignores the new effects, so no live behavior; `drop_needle_args` and every driver test pass unchanged |
| Rollback boundary | `types.rs`, `machine.rs`, `record.rs`, `turntable/mod.rs` docs, `turntable/tests/*`, the driver no-op arm; revert restores the pre-landing core |

### Slice 3 gate (task 3.9), observed results

Each commit was checked alone for fmt, clippy and the `elepe-core` tests (green). The full gate ran on the final tree.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 43 suites, 778 passed, 0 failed, 1 ignored (754 from slice 2 plus 24) |
| `pnpm -C ui lint` | clean (`eslint .`) |
| `pnpm -C ui typecheck` | clean (`tsc --noEmit`) |
| `pnpm -C ui test` | 4592 passed, 4 skipped |

No generated file changed: `git status` shows only the untracked `design/art/elepe.lnk`, which was never staged. The ts-rs bindings did not change, so the UI sees no contract change.

### Size checkpoint (task 3.10)

Authored changed lines against the base `5dc5aef` (`openspec/` excluded): 860 added, 7 deleted, 867 in total. The plan said about 380; this is 2.3x (slice 1 was 1.8x, slice 2 was 2.2x). About 77% is tests (657 lines in test files plus the inline `record.rs` test, against about 200 of production code, docs and the driver arm). Nothing was trimmed.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `7e1c87a` | 190 | 7 | 197 |
| `bac972b` | 488 | 6 | 494 |
| `1f8774d` | 189 | 1 | 190 |

Proposed PR boundaries (stacked-to-main), each commit green alone:

- Option A, by commit: PR 3a `7e1c87a` (197), PR 3b `bac972b` (494, 94 over, `size:exception` or accept), PR 3c `1f8774d` (190). `bac972b` is one behavior (the correction: prime, send again, accept, with their tests) and cannot shrink without a contrived step.
- Option B, by the split `tasks.md` 3.10 names: PR 3a `7e1c87a` plus `bac972b` (691), PR 3b `1f8774d` (190). The first half is over budget by 291, so Option A is closer to the budget.
- Option C, `7e1c87a` plus `1f8774d` is not possible: the poll hold tests need the prime from `bac972b`.

### Deviations from design (batch 3)

- `Rig::land_after(by, snapshot)` instead of the `landing_at` helper that task 3.2 names: it advances the clock and feeds the read.
- A paused-in-Spotify poll also clears the landing (`on_snapshot`, `Reading::Paused`). Decision 8 says every exit from `Playing` clears it; task 3.6 listed `lift`, `needle_up`, `run_out` and `eject` only, and the paused branch leaves `Playing` without `needle_up`. `put_away` clears it for the eject.
- `on_landed` takes `Option<&PlaybackSnapshot>` (clippy `needless_pass_by_value`).
- The six-track side of the scenarios is side A of a 12-track album (the packer always makes an even number of sides, so a six-track album is two sides of three).
- The poll hold sits after the settle check in `on_snapshot`, so it only matters when a late wrong read (after about 500 ms) puts the priming request past the end of the drop's settle window; the test uses 1.9 s.
- `Observation::PrimeFailed` clears the landing in `Playing` whatever its stage (it carries no stage); the driver only sends it after a `Prime`.

### Issues found (batch 3)

- `types.rs` and two test files (`observation.rs`, `properties.rs`) were CRLF in the working copy although the index is LF (`eol=lf`); I normalized the ones I edited to LF before committing. `observation.rs` is still CRLF in the working tree and untouched.
- The pre-existing `proptest` regression directory was not created for this repo; my deliberate mutation run created `crates/elepe-core/proptest-regressions/`, which I deleted.

## Batch 4: slice 4, the driver (PR 4)

Tasks 4.1 to 4.8 done on `feat/m1-device-36`. The feature is now ON: the driver reads the player after every start and corrects a wrong landing once. The USER tasks 5.1 and 5.2 are untouched and never ticked. Tasks 6.1 (verify after the PRs merge and the live gate) and 6.2 (follow-ups, not tasked) are not agent work yet.

| Commit | Content |
|---|---|
| `6c3808b` `feat(runtime): read the player after each side start` | `check_at`, `wait`, `check_landing`, the `CheckLanding` arm, `settle` clearing `check_at`; `SimPlayer::set_stale_reads`; the four existing driver test updates; 6 new driver tests; runtime module docs |
| `fd9fba6` `feat(runtime): prime and send the side again once on a wrong landing` | `Prime` (with `info!`, `warn!` on error, `PrimeFailed`) and `Mislanded` (`warn!`) arms; `SimPlayer` `Call::Prime`, `prime`, `set_stubborn`, `set_stubborn_forever`, `fail_next_prime`, `primes`, `served`; 7 new driver tests; module docs and `docs/development.md` |

`6c3808b` alone is green but only reads: a wrong landing ignores `Prime`, reads on and re-sends at the 1.5 s bound (observed in the RED output of the second commit). Only `fd9fba6` primes.

### TDD cycle evidence (batch 4)

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 4.2, 4.3 (a), (h), (i), 4.4 (read half) | `runtime/tests/landing.rs`, `faults.rs`, `polling.rs`, `side.rs` | Driver on `SimPlayer` with paused Tokio time | 74/74 `elepe` runtime tests | 12 FAILED: the 4 updated existing tests (`faults`, `polling` x4, `side`) and the 6 new ones, all for the missing 300 ms read (for example `left: [10s, 20s]` against `[300ms, 10s, 20s]`) | 80/80 runtime tests after `check_at`, `check_landing`, the `CheckLanding` arm and `settle` | Right drop; right resume; a right landing announces nothing and the poll stays at 10 s; stale reads clearing at 1550 ms (6 reads); stale reads past the bound (7 reads, last at 1800 ms, then the poll at 10 s); failed reads of three kinds (quota, rate limit, network) leave `fault`, `polling_suspended` and `volume` alone | `quiet` flag: the read-again case executes without `settle` and `announce` (see deviations) |
| 4.1, 4.3 (b) to (g), 4.4 (prime half) | `runtime/tests/landing.rs`, `runtime/tests/sim.rs` | Driver on `SimPlayer` | 80/80 runtime tests | 7 FAILED: the commit-1 build ignores `Prime`, so the calls were `Play, State x6, Play, State` (re-send at 1.6 s) instead of `Play, State, Prime, State, Play, State` | 87/87 runtime tests after the `Prime` and `Mislanded` arms | Exact call order with instants (prime at 300 ms, re-send at 600 ms); gap prime to re-send between 300 ms and 1.5 s; a track that stays stubborn (one prime, two plays, then nothing, no fault, still playing); a failed prime for three kinds (network, no device, premium) sends nothing and shows no fault; lift at 450 ms during priming (Pause, no second Play, no reads, then a resume sends the side's URIs at 450 ms); a resume at 10.5 s primes and re-sends at the resume position; a corrected side runs out by itself with the runout pause inside the existing window and no `FOREIGN` item read before it | Mutation: dropping the `PrimeFailed` feed made `a_prime_that_fails_sends_nothing_again_and_shows_no_fault` FAIL; reverted, 87/87. `single_match_else` clippy lint fixed in `sim.rs` |
| 4.5 | `runtime/mod.rs`, `docs/development.md` | N/A | N/A | N/A | clippy, `missing_docs` and `cargo doc` clean | N/A | N/A |

### Test summary (batch 4)

- Tests written: 13 in `runtime/tests/landing.rs` (6 in `6c3808b`, 7 in `fd9fba6`). Existing tests edited: `faults.rs` (1 assertion), `polling.rs` (the cadence test and three tests that script a poll failure), `side.rs` (1 count), each keeping its meaning.
- Layers: driver tests on `SimPlayer` with paused Tokio time (13). No mocks beyond the simulator.
- Pure functions created: none (the driver is the shell; the logic stayed in the core).

### Work unit evidence (batch 4)

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe --lib runtime`: 87 passed, 0 failed (74 before) |
| Runtime harness | `SimPlayer` on paused Tokio time through the real driver and the real turntable: right drop, stale reads, failed reads, stubborn track, forever-stubborn track, failed prime, lift during priming, resume on a stubborn track, runout after a correction. No live run: the live gate is the maintainer's task 5.1. `drop_needle_args` and every other existing test unchanged and green |
| Rollback boundary | `runtime/driver.rs` (revert the `CheckLanding`, `Prime` and `Mislanded` arms to the no-op arm of slice 3 and the feature is off), `runtime/tests/*`, the `runtime/mod.rs` and `docs/development.md` lines |

### Slice 4 gate (task 4.6), observed results

Each commit was checked alone for fmt, clippy and the runtime tests (green). The full gate ran on the final tree.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 791 passed, 0 failed, 1 ignored (778 from slice 3 plus 13) |
| `pnpm -C ui lint` | clean (`eslint .`) |
| `pnpm -C ui typecheck` | clean (`tsc --noEmit`) |
| `pnpm -C ui test` | 192 files, 4592 passed, 4 skipped |
| `cargo build -p elepe --examples` | finished |

No generated file changed and the ts-rs bindings are unchanged (`git status` shows only the untracked `design/art/elepe.lnk`, never staged). No `proptest-regressions/` directory exists.

### Size checkpoint (task 4.7)

Authored changed lines against the base `717cf56` (`openspec/` excluded): 654 added, 25 deleted, 679 in total. The plan said about 330; this is 2.1x (slices 1 to 3 were 1.8x, 2.2x, 2.3x). About 77% is tests and test support (`landing.rs` 406, `sim.rs` 118, the existing test updates 37); the production code, docs and module docs are about 118.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `6c3808b` | 274 | 21 | 295 |
| `fd9fba6` | 386 | 10 | 396 |

Proposed PR boundaries (stacked-to-main): PR 4a `6c3808b` (295) and PR 4b `fd9fba6` (396), both under 400 and each green alone. This is the split `tasks.md` 4.7 names, one commit per PR. Note the intermediate state: PR 4a alone reads and re-sends at the 1.5 s bound, never primes; it should merge only together with, or just before, PR 4b. The feature is live at 4b.

Stack total across slices 1 to 4: 411 + 597 + 867 + 679 = 2,554 authored lines against the 1,210 plan (2.1x).

### Deviations from design (batch 4)

- A landing read that returns only `CheckLanding` (the core asking to read again) executes the effect but does not call `settle()` or `announce()`. Design Decision 10 and the timer table say "if effects", but their rationale names a prime or a re-send. Settling after every re-read would push the next poll to read time plus 10 s (the poll delay depends on state, not on the last poll) and announce an unchanged view up to seven times; skipping both keeps a stale-then-right start on the same poll schedule as today (`poll at 10 s`, tested). Everything else (a prime, a re-send, `Mislanded`) settles and announces as designed.
- The tests that script a poll failure wait `elapse(ms(400))`, not 300 ms (task 4.2): a test timer at exactly the landing read's instant races with the driver's timer in paused time.
- Task 4.2 names the rate-limit and quota tests; `the_quota_pause_still_lets_the_end_of_the_side_be_checked` needed the same change (its failure was scripted before the drop), so three tests changed, not two.
- `SimPlayer` also gained `primes()` and `served()` (the tracks `state()` answered with); T29 needs the second to prove no `FOREIGN` item was read before the runout pause.
- `Wake::Poll` became `Wake::Timer` because the wake can now be the landing read; `run` picks the landing read when `check_at` is due and the poll otherwise.
- The `warn!` for an accepted failed correction (D1) and for a failed prime, the `info!` for the prime and the `debug!` for a failed landing read are emitted but not asserted: the repo has no log-capture test harness. They carry the error kind or 1-based numbers and no URIs, titles or account data.

### Issues found (batch 4)

None blocking. Observed (not a defect of this change): after an accepted failed correction the polls that follow re-anchor the clock to the track the player is really on, with no fault, which is the maintainer's decision that the existing drift rule stays in charge (design, Open Questions).

### Remaining (after batch 4)

The USER tasks 5.1 and 5.2 (live gate and history check, maintainer-owned), task 6.1 (`sdd-verify` after the PRs merge and the maintainer ticks 5.1 and 5.2) and task 6.2 (follow-ups, out of scope).

## Batch 5: tuning from the first live gate run (4C, same PR 4 branch)

Tasks 4.9 to 4.12 done on `feat/m1-device-36`. USER tasks 5.1 and 5.2 untouched and never ticked. Two defects approved by the maintainer after the first live run of 5.1 (2026-12-18).

| Commit | Content |
|---|---|
| `a2730ae` `feat(core): count the landing bounds from when each request returned` | `Observation::RequestReturned`; `Landing::request_returned`; `Turntable::on_request_returned` (moves `since` and `started_at`); the driver feeds it after a successful `play_side` and `prime`; `SimPlayer::set_request_latency`; tests; docs |
| `934493a` `feat(core): send the side again from where the primed track has got to` | `Landing::note_progress` and `resend_position_ms`; the re-send position and `started_from_ms` in `on_landed`; tests and updated expectations; docs |
| docs commit | delta spec, design, `tasks.md` and this file |

Design choices (smallest design-consistent):

1. Give-up anchor. The core could not know when the request returned (the driver reported nothing on success), and it must not read time. A new observation `RequestReturned`, fed by the driver at the instant `play_side` or `prime` returned, lets the core re-anchor `since` there. Every bound (`GIVE_UP` for the side request and for the re-send, `RESEND_BY` and the poll hold for the prime) then counts from the return. `Step::Prime` and `Step::Resend` still set `since = now` (the read) so a caller that never reports a return keeps the old behavior. `started_at` (the settle window) moves to the return too, so the documented `GIVE_UP <= SETTLE` invariant still holds; this was not asked for but follows from the anchor change. With zero-latency requests (every existing test) nothing changes.
2. Re-send position. `Landing` remembers the latest right read (`progress_ms`, instant); `resend_position_ms(now)` is that progress plus the time since the read, or the start position when no read was right. The elapsed term is generic but always zero in the core: a re-send is decided on the right read itself, at that read's `now`. Residual: about half a round trip between the read's observed instant and the request, always on the early side (never a forward jump). `started_from_ms` is set to the track start plus the resend position, otherwise the next poll would see the primed track ahead of the clock (a 4 s continued position, past the 3 s drift tolerance, would register a skip; a mutation that left it out failed `a_continued_resend_is_not_taken_for_a_skip_by_the_next_poll`).

### TDD cycle evidence (batch 5)

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 4.9 | `turntable/landing/tests.rs`, `turntable/tests/landing.rs`, `runtime/tests/landing.rs` | Unit (pure), Rig, driver on `SimPlayer` | 159 `elepe-core turntable`, 87 runtime tests green before | 19 compile errors in `elepe-core` (`request_returned`, `note_progress`, `resend_position_ms`, `RequestReturned`); driver: `left: [1.8s, 11.5s]`, `right: [1.8s, 2.05s, ... 3.3s, 11.5s]` | `elepe-core` landing 66/66, runtime 88/88 | Checking at 1749/1750 ms after the return; Priming (Wrong and Inconclusive, 1249/1250 ms, hold 1499/1500 ms); Verifying 1749/1750 ms; a request that returned at once; a poll 1 s and 2.1 s after a 3 s request; a return outside Playing is ignored | None needed |
| 4.10 | same | Unit, Rig, driver | same | same compile errors; driver: 4 tests failed on `position_ms: 0` against 300 and `10_500` against `10_800` | `elepe-core` 159 turntable tests, runtime 88/88 | Progress 902 and 1175; a resume; no right read at the bound (drop and resume position); a position that would wrap; the clock and the device after the re-send; the skip guard | None needed |

Mutation: removing the `started_from_ms` update failed 6 tests, among them the skip guard. Reverted.

### Test summary (batch 5)

- Tests written: 4 (step bounds) + 4 (`resend_position_ms`) in `landing/tests.rs`; 5 (bounds) + 4 (position) in `tests/landing.rs`; 1 in `runtime/tests/landing.rs`. Total 18: 10 in `a2730ae` (791 to 801) and 8 in `934493a` (801 to 809).
- Existing tests edited: 3 expectations in `tests/landing.rs` (re-send position 400, clock, resume 90,500) and 4 in `runtime/tests/landing.rs` (re-send at 300 ms, the stubborn-forever call list, resume 10,800, the runout end at 120.3 s), each keeping its meaning.
- Test support: `SimPlayer::set_request_latency` (the sim now applies a `play_side` or `prime` when the request arrives and answers after the latency).
- Layers: unit (8), `Rig` with `FakeClock` (9), driver on paused time (1).

### Work unit evidence (batch 5)

| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-core turntable`: 159 passed; `cargo test -p elepe --lib runtime`: 88 passed |
| Runtime harness | `SimPlayer` with a 1.5 s request latency and 5 s of stale reads through the real driver and turntable; stubborn-track scenarios with the continued re-send. No live run: re-checking on the maintainer's live gate is theirs (5.1) |
| Rollback boundary | `a2730ae` (the return observation, bounds and driver feed) and `934493a` (the re-send position) revert independently; each is green alone |

### Final gate (batch 5), observed results

| Command | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 24 suites, 809 passed, 0 failed, 1 ignored (791 plus 18) |
| `pnpm -C ui lint` | clean (`eslint .`) |
| `pnpm -C ui typecheck` | clean (`tsc --noEmit`) |
| `pnpm -C ui test` | 192 files, 4592 passed, 4 skipped |
| `cargo build -p elepe --examples` | finished |

No generated file changed; the ts-rs bindings are unchanged (`Observation` is not exported to the UI). No `proptest-regressions/` directory exists. Each commit was also checked alone for fmt, clippy and tests (801 passed after `a2730ae`).

### Size checkpoint (batch 5)

Authored changed lines against the base `7f36f0b` (`openspec/` excluded): 506 added, 79 deleted, 585 in total. About 80% is tests and test support. `a2730ae` 330 added, 64 deleted (394); `934493a` 178 added, 17 deleted (195). Each commit is under 400. Together with batch 4 the PR 4 branch carries 679 plus 585 authored lines.

### Deviations from design (batch 5)

- `started_at` (the settle window) also moves to the return of a request. Not named by the maintainer; it keeps the `GIVE_UP <= SETTLE` guard true when requests are slow.
- The core's "time since the right read" term is always zero (see choice 2); the spec's wording is kept and tested at the `Landing` level.
- The `RESEND_BY` bound and the poll hold count from the prime's return too (task text: "should likewise count from when the prime returned if it does not already"; it did not).

### Issues found (batch 5)

None blocking. The residual half round trip noted above. A clippy `unchecked_time_subtraction` lint caught a `Duration` subtraction in a driver test; rewritten.
