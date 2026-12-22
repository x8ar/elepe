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

## Phase 2, slice 2a: the cheap refresh (tasks 2.1 to 2.8)

Mode: strict TDD. A refresh that fails part-way still returns an error to the UI, as before. The pages it already stored stay.

### Work units

| Commit subject | Tasks |
|---|---|
| feat(shelf): update the details of stored albums without their tracks | 2.2 (the `update_details` cases), parts of 2.4 and 2.6 |
| feat(shelf): refresh the shelf from the list of saved albums | 2.1, 2.2 (the rewritten store test), 2.3 to 2.6 |
| test(shelf): keep the platter and a removed album right across a refresh | 2.7 |
| docs(sdd): record slice 2a of the cheaper refresh | 2.8 |

The first two commits are the inner seam: each builds and passes alone.

### TDD cycle evidence

The baseline before the first edit was 907 passed, 0 failed, 1 ignored. For RED, the new port types existed, and the sync and the adapter were stubs that kept the old behaviour.

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 2.2 | `crates/elepe-store/tests/shelf.rs`, `crates/elepe-core/src/testing/tests.rs` | With `update_details` stubbed: core 268 passed, 1 failed; store 16 passed, 1 failed. The case of an album that is not stored passed on the stub, as expected. The rewritten discs test failed later with the sync stub (16 passed, 1 failed) | 910 passed, 0 failed for the workspace | None |
| 2.1 | `crates/elepe-core/src/shelf.rs` | 271 passed, 5 failed: pages stored as they arrive, a failed page, a stored album not read, a hidden track not coming back, a long album that waits. The new album with inline tracks and the long album read once passed on the stub, which already read them | Passed with the new sync | `if let` chain instead of `match` (clippy) |
| 2.3 | `crates/elepe-spotify/tests/library.rs` | 11 passed, 15 failed, on track requests that the server does not serve | Passed with the new adapter | The helper that mirrored inline lists as track answers is gone |
| 2.4 to 2.6 | Covered by 2.1 to 2.3 | Above | 922 passed, 0 failed, 1 ignored at the commit, all targets built | None |
| 2.7 | `src-tauri/src/commands/shelf/tests.rs` | Written with the RED of 2.1: 384 passed, 1 failed (the refresh replaced the stored tracks). The removed-album test passed on the stub, because `replace_tracks` already refused a missing album since Phase 1 | 923 passed, 0 failed, 1 ignored | None |

### Assumption recorded by 2.8

The URIs of the inline track list are assumed to be the ones the player reports. They are read without a market, and the landing check compares URIs. Only task 5.9 checks this live, and only for the albums played there. A mismatch would affect only a new album whose first check failed.

### Gates at the end of 2a

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 923 passed, 0 failed, 1 ignored (the test that uses the system credential store) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `pnpm -C ui test` | 4595 passed, 4 skipped |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `cargo test -p elepe-core shelf` and `cargo test -p elepe-spotify --test library`, passing within the workspace run |
| Runtime harness | N/A: the mock server and the fakes prove the request counts (1 for 39 stored albums, 6 for 300, no track request). Live in 5.9 |
| Rollback boundary | Revert the commits of the slice; no stored format changes. It must not stay without Phase 1 |

### Line count of 2a

1,138 changed lines without `openspec/`, `Cargo.lock` and generated files, before the 12 lines of the fixtures note: 317 of code and 821 of tests and fakes. This is over the budget of 400. Nothing was cut to fit.

| Commit | Code | Tests and fakes |
|---|---|---|
| Update the details | 65 | 140 |
| The cheap refresh | 254 | 629 |
| Platter and removed album | 0 | 56 |

The second commit cannot be split further without separating code from its tests: the change of the port forces the core, the adapter and every implementation at once.

### Additions to the design

- A new album that waits is kept in the list of ids that stay, so the removal can never take it.
- The library fake has `with_long_album`, for an album whose tracks do not come with the list.
- The two examples read the tracks of the albums they use, as the app does at use.
- `elepe-spotify` enables the `fakes` feature of `elepe-core` for its tests, to run the real sync against the mock server.

## Phase 2, slice 2b: the problem of a part-way refresh (tasks 2.9 to 2.12)

Mode: strict TDD. Task 2.13 belongs to the maintainer and is not ticked. Phases 3 to 6 are not started.

### Work units

| Commit subject | Tasks |
|---|---|
| feat(shelf): answer a failed refresh with the shelf and the problem | 2.9, 2.10 |
| feat(shelf): show the problem of a refresh that stopped part-way | 2.11 |

The first commit also adds `problem: null` to the UI test snapshots, so that the type check passes at every commit.

### TDD cycle evidence

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 2.9, 2.10 | `src-tauri/src/commands/shelf/tests.rs` | With the field added and always empty: 29 passed, 4 failed (failed refresh, refusal on a later page, serialization, DTO keys). The lost session and storage failure tests passed on the stub, since they guard behaviour that stays | 926 passed, 0 failed, 1 ignored for the workspace. Only `ShelfSnapshot.ts` was regenerated | None |
| 2.11 | `ui/src/features/shelf/shelfState.test.ts`, `shelfStore.test.ts` | 4595 passed, 2 failed, 4 skipped | 4597 passed, 4 skipped; the two R3-6 tests of `App.panels.test.tsx` included | One helper builds the problem for both paths |

`ui/src/features/shelf/shelfStore.ts` did not need a change: the store already takes its state from `stateFromSnapshot`.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `cargo test -p elepe --lib commands::shelf` and `pnpm -C ui test`, passing |
| Runtime harness | N/A: a part-way refusal cannot be produced on demand without the listener's login. Live in 5.9 |
| Rollback boundary | Revert the two commits; slice 2a then returns an error on a partial failure, as before |

### Gates (task 2.12)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 926 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `pnpm -C ui test` (with the browser tests) | 4597 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck`, `build` | passed |

### Line count (task 2.12)

Without `openspec/`, `Cargo.lock` and generated files.

| Part | Code | Tests and fakes | Total |
|---|---|---|---|
| Slice 2a (with the 12 lines of the fixtures note) | 329 | 821 | 1,150 |
| Commit: answer with the shelf and the problem | 31 | 172 | 203 |
| Commit: show the problem | 11 | 28 | 39 |
| Slice 2b | 42 | 200 | 242 |
| Phase 2 | 371 | 1,019 | 1,390 |

2b fits the budget of 400. 2a is over it.

## Phase 3: Quota pause in memory (tasks 3.1 to 3.5)

Mode: strict TDD. Task 3.6 belongs to the maintainer and is not ticked.

### Work units

| Commit subject | Tasks |
|---|---|
| feat(spotify): pause each kind of request for as long as Spotify says | 3.1 to 3.4 |

The kind type, the limiter, the client and the adapters change together, so there is one commit.

### TDD cycle evidence

The baseline before the first edit was 926 passed, 0 failed, 1 ignored. For RED, `RequestKind`, `ApiRequest::kind`, `Failure::Quota(Option<Duration>)` and the new limiter signatures existed as stubs that kept the old behaviour: one pause for every background request, one hour, no cap.

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 3.1 | `http/api_error.rs`, `http/limiter.rs` | Library unit tests: 50 passed, 5 failed, 1 ignored (the quota keeps its wait, two cases; one deadline per kind, never shortened, no kind on its own). Two cases passed on the stub, since they guard behaviour that stays: interactive calls are never refused, and a queued call is refused | 55 passed, 0 failed, 1 ignored | None |
| 3.2 | `tests/http.rs` | 21 passed, 6 failed. The plain 429 with an absurd wait panicked in the clock arithmetic of tokio. Three cases passed on the stub: one hour with no wait, a queued request, and a retry after the pause began | 27 passed | Common helpers for the refusal and the clock jump |
| 3.3 | `tests/library.rs`, `tests/history.rs`, `tests/profile.rs` | library 26 passed, 2 failed; history 5 passed, 2 failed; profile 4 passed, 1 failed | 28, 7 and 5 passed | An unused import removed |
| 3.4 | Covered by 3.1 to 3.3 | Above | `elepe-spotify` passes | `cargo fmt` |
| 3.5 | GATES | N/A | See below | A subtraction in a test made saturating (clippy) |

The client tests move the paused clock forward in one jump and resume it at once. A clock that stays paused while a request is under way runs ahead to the request timeout.

### Additions to the design

- A `Retry-After` with more digits than `u64` holds is read as no header, as before. Every value that parses is capped at 7 days.
- A refused interactive request logs that the quota is used up and pauses nothing.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `cargo test -p elepe-spotify --test http`: 27 passed |
| Runtime harness | N/A: a real quota refusal cannot be produced on demand |
| Rollback boundary | Revert the commit; nothing is stored |

### Gates (task 3.5)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 944 passed, 0 failed, 1 ignored (the test that uses the system credential store) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `git status` on `ui/` | no change |

### Line count (task 3.5)

764 changed lines without `openspec/`, `Cargo.lock` and generated files: 146 of code and 618 of tests. This is over the budget of 400 and over the forecast of 250 to 320. Nothing was cut to fit.

## Phase 4: Saved pause and startup order (tasks 4.1 to 4.7)

Mode: strict TDD. Task 4.8 belongs to the maintainer and is not ticked. Phases 5 and 6 are not started.

### Work units

| Commit subject | Tasks |
|---|---|
| feat(store): keep quota pauses across restarts | 4.1, 4.2 |
| feat(spotify): save quota pauses and load them before asking again | 4.3, 4.4 |
| feat(app): give the Spotify client the saved quota pauses at startup | 4.5, 4.6 |

Each commit is a seam that builds on its own.

### TDD cycle evidence

The baseline was the end of Phase 3: 944 passed, 0 failed, 1 ignored. For RED, the port, the builder and the wiring existed as stubs that stored and read nothing.

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 4.1 | `crates/elepe-store/tests/quota_pauses.rs`, `tests/migrations.rs` | quota_pauses: 0 passed, 5 failed. migrations: 8 passed at once, the 1.0.0 file included, since there is no migration | Covered by 4.2 | None |
| 4.2 | Same, and `crates/elepe-core/src/testing/tests.rs` | Above | elepe-core 277 passed, quota_pauses 5 passed, 0 failed | A doc list item reworded (clippy) |
| 4.3 | `crates/elepe-spotify/tests/http.rs`, `tests/history.rs` | http: 29 passed, 7 failed; history: 7 passed, 1 failed. The cases where a saved pause is ignored and where nothing is saved passed on the stub, since they describe what a client without pauses does | Covered by 4.4 | Two subtractions made saturating (clippy) |
| 4.4 | Same, `tests/redaction.rs` unchanged | Above | http 36, history 8, redaction 2 passed; 961 passed in the workspace | The saved pauses moved into their own module |
| 4.5 | `src-tauri/src/storage.rs`, `runtime/poller/tests.rs` | 389 passed, 1 failed (the unopened database). The poller case passed at once, since the poller does not change. The restart case passed on the stub, which already opened the real repository | Covered by 4.6 | None |
| 4.6 | `src-tauri/src/auth_backend.rs` | With `ports` ignoring the pauses: 390 passed, 1 failed (no load) | 391 library tests passed; `idle_launch.rs` 3 passed, unchanged | A subtraction in a test made saturating (clippy) |
| 4.7 | GATES | N/A | See below | N/A |

### How the saved pause works

- The client loads the pauses once, before its first background request and before it asks for a token. Requests that start at the same moment wait for that one load. A request of the listener neither loads nor waits.
- A pause counts when it has not ended and did not begin after now; more than 7 days left counts as 7.
- After a background quota refusal of a named kind, the pause starts in the limiter and is then saved before the error returns. Saves take turns, and each writes what is left of the pause in the limiter, so a later shorter refusal cannot shorten the saved one.

### Additions to the design

- The load and save code is in `http/saved_pauses.rs`, not in `client.rs` or `limiter.rs`. The limiter gained `paused_for`.
- `elepe-core` has an `InMemoryQuotaPauses` fake, as every port has one.
- `src-tauri/examples/side.rs` needs no change: the builder is optional and the example opens no database, so it does not read saved pauses. The same holds for the `elepe-spotify` examples.
- A wiring test in `auth_backend.rs` shows that the ports read the saved pauses.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `cargo test -p elepe-store --test quota_pauses`: 5 passed; `cargo test -p elepe-spotify --test http`: 36 passed |
| Runtime harness | N/A: a real quota refusal cannot be produced on demand. Live open in 5.9 |
| Rollback boundary | Revert the three commits; older builds ignore the saved rows |

### Gates (task 4.7)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 964 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `git status` on `ui/` | no change |

### Line count (task 4.7)

Without `openspec/`, `Cargo.lock` and generated files.

| Part | Code | Tests and fakes | Total |
|---|---|---|---|
| Commit: store | 132 | 301 | 433 |
| Commit: client | 151 | 320 | 471 |
| Commit: app | 65 | 102 | 167 |
| Phase 4 | 348 | 723 | 1,071 |
| Phase 3 | 146 | 618 | 764 |

Phase 4 is over the budget of 400 and over the forecast of 220 to 280. Its three commits allow three pull requests of 433, 471 and 167 lines. Nothing was cut to fit.

## Phase 5: Texts, changelog and docs (tasks 5.1 to 5.5 and 5.10)

Mode: strict TDD for the UI texts. Tasks 5.7, 5.8, 5.9 and 5.11 belong to the maintainer and are not ticked. Task 5.6 is done apart, outside the repository, and is not ticked here.

### Work units

| Commit subject | Tasks |
|---|---|
| fix(ui): name no wait time when the Spotify quota is used up | 5.1 and 5.3, the turntable |
| feat(ui): say quietly that the saved shelf was not refreshed | 5.1, 5.2 and 5.3, the shelf |
| docs(changelog): tell listeners what 1.1 changes and why | 5.4 |
| docs: drop the delivered track read from the version 2 ideas | 5.5 |

### TDD cycle evidence

For RED, `Problem.paused` existed and was always false, the status constant held the first proposal of D5 and the empty-shelf constant was empty. The run of the shelf tests, the turntable state tests and `bounds.test.ts` gave 18 failed, 546 passed.

| Task | Test file | RED observed | GREEN observed | Tidy |
|---|---|---|---|---|
| 5.1 | `shelfState.test.ts`, `ShelfView.test.tsx`, `turntableState.test.ts`, `shelfStore.test.ts` | Failed: the quota code did not set `paused`, the stored and the empty shelf showed no paused text, and the turntable still named the hour. The two failures in `shelfStore.test.ts` came only from the new field; its expectations gained `paused: false` | 564 passed in the same run | None |
| 5.2 | `bounds.test.ts` | "Saved shelf. Refresh paused." was 178.5 wide (pixel) and 179 (accessible) against 172, at 2x and 4x. The paragraph took 0 lines. The turntable rows are covered by the existing fault test, which passed with the old and the new text | Passed with the approved candidate texts in both fonts at 2x, 3x and 4x | None |
| 5.3 | Covered by 5.1 and 5.2 | Above | Above | None |
| 5.4, 5.5 | Documentation | N/A | N/A | N/A |

The expected turntable explanation in `turntableState.test.ts` changed with the spec: the sentence that named the hour is gone.

### What the listener sees during a quota pause

The quota problem is not retryable, so the shelf offers no "Try again" of its own, as before. The key appears only when the turntable has a failure of its own to ask about again. This was not changed.

### Additions to the design

- The empty-shelf paragraph has `role="status"`, so it is still announced, politely.
- The changelog also tells a 1.0.0 listener that the files now live in a new folder and are not moved, and how to copy them. This comes from the release identity work already merged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `pnpm -C ui test` |
| Runtime harness | Browser run with invented records (task 5.6), not part of this batch |
| Rollback boundary | Revert the four commits; no stored format changes |

### Gates (task 5.10)

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 964 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | passed |
| `pnpm -C ui lint`, `typecheck`, `build` | passed |
| `pnpm -C ui test` (with the browser tests), run beside the Rust gates | 4619 passed, 1 failed, 4 skipped: an art sheets test passed its 5 second limit |
| That test file alone | 4 passed |
| `pnpm -C ui test` again, alone | 4620 passed, 4 skipped |

### Line count (task 5.10)

180 changed lines (155 added, 25 deleted) against the branch of the last Phase 4 slice, without `openspec/`, `Cargo.lock` and generated files: 37 of them are the changelog and the version 2 ideas. This is within the budget of 400.

## Live check (task 5.9)

One open of the release copy on 2026-12-21, by the maintainer, with a song hidden in Spotify beforehand:

- The shelf opened with no quota message, so Spotify answered the list of saved albums.
- The hidden song was on neither the sleeve nor the sleeve back of the record on the platter.
- Another album was put on straight from the crate, and the maintainer found no problem with the wait.

Not seen live: a quota pause, because Spotify was answering. It is covered by tests only, and the shape of a real quota refusal is still not captured.

## Tests for the scenarios found partly proven

Tests only, no production code. The behaviour already existed, so each test passed at once. There is no RED from before the code. Instead, the behaviour under each test was broken for a moment, the test was seen to fail, and the code was restored.

| Scenario | Test | Break tried | Failure seen |
|---|---|---|---|
| Another kind of pause leaves the shelf alone | `a_saved_pause_of_the_recent_plays_stops_the_poll_at_startup` (extended with a refresh) | A pause of one kind refused every background kind | The list of saved albums was not requested |
| A hide does not change the record on the platter | `the_album_on_the_platter_is_not_checked_and_keeps_its_sides_after_a_hide` (extended with a refresh, an eject and a second load) | A check served for 60 minutes instead of 10; separately, the record on the platter was checked like any other | 1 track read where 2 were expected; 2 track reads where 1 was expected |
| After the eject the new sides are served (history rows) | `new_discs_for_a_stored_album_leave_its_history_rows_as_they_are` (new) | Replacing the tracks also renamed side B to C in the history | The side rows differed |
| The record may differ from the physical album | `a_hidden_track_changes_where_the_sides_split` (new) | The checked track list was not stored | The record kept the split of the whole album |

The refresh half of the first scenario runs at the adapter: the refresh of the shelf succeeds there, and the existing shell tests cover that a successful refresh carries no problem. The history test runs at the store, where the check writes the new discs, next to the tables that hold the history.
