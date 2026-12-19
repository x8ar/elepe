# Apply progress: side-start-reliability

Mode: Strict TDD (`openspec/config.yaml`, runner `cargo test --workspace && pnpm -C ui test`).
Branches: `feat/m1-device-33` (slice 1), `feat/m1-device-34` (slice 2, on top of 33). Delivery: ask-on-risk, chain strategy stacked-to-main. Not pushed.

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
| `5c74125` `feat(core): judge where the needle landed` | `turntable/landing.rs` with the five constants, `Verdict`, `landed_on`; `mod landing;` and the re-export in `turntable/mod.rs`; 8 verdict tests |
| `c3ecb81` `feat(core): plan the landing check and one correction` | `Landing`, `Stage`, `Step`, `new`, `track`, `position_ms`, `step`, `holds_polls`, the `GIVE_UP <= SETTLE` const guard, module docs with the schedule; 18 step and hold tests |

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
| Focused test command and result | `cargo test -p elepe-core landing`: 26 passed, 0 failed (8 after `5c74125`) |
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
| `5c74125` | 176 | 0 |
| `c3ecb81` | 423 | 2 (the re-export line of the first commit, rewritten) |

By file: `landing.rs` 215 (92 are doc and plain comments), `landing/tests.rs` 378, `mod.rs` 4. Tests are 63%. Nothing was trimmed. Honest split point: the commit boundary (176 and 421 net), each green alone, as `tasks.md` 2.7 names (verdict versus step table). The step half alone is still about 421, over 400 by itself, so splitting does not bring either PR under budget by commit; only a `size:exception` for PR 2 as a whole (197 over) or a second split inside the step table (Checking and Verifying rows versus Priming and the hold) would. The maintainer decides.

### Deviations from design (batch 2)

- `Landing` has two read accessors, `track()` and `position_ms()`, that the design's interface does not list. Without them the two fields are never read in slice 2 (rustc `dead_code`), and slice 3's machine needs them to build the `Prime` and `Resend` effects. Both are tested.
- `landed_on` returns `Inconclusive` when `requested` is not an index of the layout. The design table does not cover it; nothing can be Right there, and Wrong or a priming request for a track the side lacks would be wrong.
- The `GIVE_UP <= SETTLE` guard is a `const _: () = assert!(..)` in `landing.rs` as designed. A runtime `assert!` test of the same was dropped because clippy flags assertions on constants.
- `SETTLE` was already `pub` in `turntable/clock.rs`, so no visibility was widened.

### Issues found (batch 2)

None.

### Remaining

Slices 3 and 4 (tasks 3.1 to 4.8), the USER tasks 5.1 and 5.2 and the closing tasks 6.1 and 6.2.
