# Apply progress: shelf-refresh-cost

## Phase 1: Check at use (tasks 1.1 to 1.9)

Mode: strict TDD. Task 1.10 belongs to the maintainer and is not ticked. Phases 2 to 6 are not started.

### Work units

| Commit subject | Tasks |
|---|---|
| feat(shelf): replace the tracks of one stored album | 1.1, 1.2 |
| feat(shelf): check the tracks of an album at use | 1.3, 1.4, 1.5 |
| feat(shelf): check an album before its sleeve or its record | 1.6, 1.7 |
| test(spotify): pin the track read the check at use relies on | 1.8 |

### TDD cycle evidence

The baseline `cargo test --workspace` passed before the first edit.

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 1.1, 1.2 | `crates/elepe-store/tests/shelf.rs` | With a stub returning `false`: 13 passed, 2 failed. The case of an album that is not stored passed on the stub, as expected for a "writes nothing" check | 15 passed | Track writing shared with `upsert` |
| 1.3, 1.4, 1.5 | `src-tauri/src/album_check/tests.rs` | With an empty `before_use`: 17 failed, 2 passed. The unhidden-track test passed only because its end state equalled its start; an assertion on the middle state was added, then 18 failed, 1 passed (the failing store, which must change nothing) | 19 passed | `Duration::from_mins` (clippy) |
| 1.6, 1.7 | `commands/shelf/tests.rs`, `commands/turntable/tests.rs` | With `sides_of` and `load_checked` ignoring the check: 141 passed, 5 failed. The offline load and the load while a record is on passed on the stubs, since they guard behaviour that stays | `cargo test -p elepe`: 384 library tests passed, and `idle_launch.rs` 3 passed, unchanged | `if let` instead of `match` (clippy) |
| 1.8 | `crates/elepe-spotify/tests/library.rs` | None expected: these describe behaviour that already exists | 21 passed | None |
| 1.9 | GATES | N/A | See below | N/A |

### `tokio::spawn` inside a Tauri async command

Confirmed twice. In Tauri 2.12.1 an async command is run by `tauri::async_runtime::spawn`, which is a tokio runtime (`ipc/mod.rs`). A temporary probe with the mock app invoked a command that calls `AlbumCheck::before_use`, and it answered without panic. The probe was removed afterwards.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `cargo test -p elepe album_check`: 19 passed |
| Runtime harness | N/A: a real check needs the listener's login. Live in 5.9 |
| Rollback boundary | Revert the four commits; no stored format changes |

### GATES (task 1.9)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 907 passed, 0 failed, 1 ignored (the test that uses the system credential store) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `git status` on `ui/src/ipc/bindings/` | no change |

### Line count

1,251 changed lines (1,228 added, 23 deleted), without `openspec/`, `Cargo.lock` and generated files. This is over the budget of 400 and over the forecast of 380 to 450. Nothing was cut to fit.

| Commit | Lines | Outside test files |
|---|---|---|
| Replace the tracks | 122 | 58 |
| The check | 782 | 203 |
| Both commands | 259 | 40 |
| Spotify tests | 88 | 0 |

The fallback split of `tasks.md` (1a = 1.1 and 1.2, 1b = the rest) leaves 1b at about 1,129 lines. A closer cut is three pull requests: 1a = replace the tracks plus the Spotify tests (210), 1b = the check (782, which would need a size exception, since its tests belong with it), 1c = both commands (259). The split is the maintainer's decision. No branch was cut or reordered.

### How the check behaves

- One entry per album. Its state changes only under the entry's lock. The task holds it while it stores; a caller whose 2 seconds passed takes it to mark the check as given up. The lock is free while the request runs.
- Callers wait on a channel that closes when the task ends, so a panic or a dropped task releases them.
- A late answer stays in the entry. The task of the next check stores it before its own read, holding the new entry's lock.

### Additions to the design

- The task also reads the clock and gives the check up itself. Without this, an answer that arrives late after every caller has gone would be stored at once.
- The sweep also keeps an entry whose task is still running, because it may still get a late answer.
- The platter counts as empty when the turntable reports no album.

### Open doubt

If an album is used again more than 10 minutes after a check whose request is still running, a new check replaces the entry and the old answer is never stored. The specification says a late answer is kept and stored at the first use after the 10 minutes. It needs a request that runs for more than 10 minutes, and the HTTP client limits each attempt to 15 seconds, so it was not handled.
