# Apply progress: side-start-reliability

Mode: Strict TDD (`openspec/config.yaml`, runner `cargo test --workspace && pnpm -C ui test`).
Branch: `feat/m1-device-33`. Delivery: ask-on-risk, chain strategy stacked-to-main. Not pushed.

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

### Remaining

Slices 2 to 4 (tasks 2.1 to 4.8), the USER tasks 5.1 and 5.2 and the closing tasks 6.1 and 6.2.
