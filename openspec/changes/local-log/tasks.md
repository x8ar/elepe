# Tasks: A local log, one running copy and a start failure you can see

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 3,010 to 3,600 authored, over 12 PRs (design "PR slices"); all are merged (#101 to #160) |
| 400-line budget risk | High (PR 2b to PR 5 are close to 400) |
| Chained PRs recommended | Yes |
| Suggested split | PR 0, 1a, 1b, 1c, 2a, 2b, 2c, 2d, 3 to 6, in order |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main (approved by the maintainer, 2026-12-21) |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

### Suggested Work Units

| Unit (lines) | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 0 (0-10) | Tauri 2.12.1, lock only | 0 | `cargo test --workspace` | Procedure A | `Cargo.lock`; only before PR 1 |
| 1a (308) | Rejected refresh keeps a newer login | 1a | `cargo test -p elepe-spotify --test auth` | N/A: Spotify cannot be made to reject on demand | Revert the PR; no stored format changes |
| 1b (246) | Login and logout wait for a refresh | 1b | `cargo test -p elepe-spotify --test auth` and `cargo test -p elepe` | C | Revert the PR; no stored format changes |
| 1c (199) | One running copy | 1c | `cargo test -p elepe --test second_launch` | B | Revert the PR |
| 2a (230-290) | A safe code for every error | 2a | `cargo test -p elepe-core -p elepe-spotify -p elepe-store` | N/A: nothing writes the codes yet | Revert, after 2b and later |
| 2b (330-400) | Every existing line made safe | 2b | `cargo test -p elepe --test log_lines` | N/A: no line is kept until PR 4 | Revert, after 2c and later |
| 2c (300-370) | New lines: login and HTTP client | 2c | `cargo test -p elepe-spotify --test auth --test http` | N/A: as 2b | Revert, after 2d and later |
| 2d (300-370) | New lines: shell and player | 2d | `cargo test -p elepe` | N/A: as 2b | Revert, after PR 3 and later |
| 3 (320-390) | Field rules, layer, leak test | 3 | `cargo test -p elepe --test log_leaks` | N/A: nothing is installed yet | Revert, after PR 4 |
| 4 (310-390) | Writer, log turned on | 4 | `cargo test -p elepe` | C again | Revert; files left behind are harmless |
| 5 (310-390) | Panic hook, start box | 5 | `cargo test -p elepe` | D and E | Revert; the log still works |
| 6 (160-230) | Settings key | 6 | `pnpm -C ui test` and `cargo test -p elepe` | F | Revert; the folder opens by hand |

## How every phase works

- Order: phases are sequential. Each PR branches from `main` after the one before it is merged; the three PRs of Phase 1 are stacked local branches and merge in order. Tasks inside a phase run in order, with one writer; none runs in parallel.
- TDD: write the tests, run them, see them fail (RED), then write the code until they pass (GREEN), then tidy. Record RED and GREEN output in `apply-progress.md`. One commit per work unit, tests included, Conventional Commits, no AI attribution.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/`, `Cargo.lock` and generated files. Over 400: split by work unit or stop and report. Never cut tests or comments to fit.
- GATES: `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo test --workspace`; `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS=-D warnings`. When `ui/` changes, also `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`. A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- Live procedures A to G are written in `design.md`, "Live procedures". Tasks marked USER belong to the maintainer; only the maintainer ticks them.

## Phase 0: Tauri 2.12.1 (PR 0)

- [x] 0.1 In `Cargo.lock`, run `cargo update` limited to Tauri 2.12.1 and what it needs (start with `cargo update -p tauri --precise 2.12.1`). No plugin or other crate moves without need. Done when the lock resolves and every moved crate, with old and new version and why, is listed in `openspec/changes/local-log/apply-progress.md`.
- [x] 0.2 Read every point marked "(recheck)" in `openspec/changes/local-log/design.md` (read-only) against the 2.12 source: plugin start order inside build; the public webview version function; size of a window that was never created returning an error. Record each result in `openspec/changes/local-log/apply-progress.md`. Done when each point is confirmed; if one is false, stop before PR 1 and report.
- [x] 0.3 Run GATES and the line count; commit `Cargo.lock` with the record from 0.1 and 0.2. Done when all pass.
- [x] 0.4 USER: procedure A (the window after the upgrade). If it fails, stop before PR 1.
- [x] 0.5 USER: approve push and PR 0, then merge.

## Phase 1: One running copy and the token fix (PR 1a, 1b, 1c)

Split in three on 2026-12-21 (decided by the maintainer) because the token work alone passed 400 lines. 1b is stacked on 1a and 1c on 1b. Task IDs of the first plan are kept; new ones start at 1.9.

Slice 1a, a rejected refresh (spec spotify-auth). PR 1a.

- [x] 1.1 RED: in `crates/elepe-spotify/tests/auth.rs`, add a token endpoint that holds each request until the test answers it, and tests: a newer stored token survives the rejection and is tried once; accepted keeps the login; rejected too clears it with no third try; a token stored during the second try is kept; an empty store tries nothing else; a network error on the newer token keeps it and reports it; network error, timeout, 429 and 5xx keep the stored token and a later refresh works. Done when the new cases fail.
- [x] 1.3 GREEN: in `crates/elepe-spotify/src/auth/mod.rs`, read the store again after `invalid_grant` (design section 8), with fixed messages with no fields for new lines. Done when 1.1 passes; commit.
- [x] 1.9 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 1.10 USER: approve push and PR 1a, then merge.

Slice 1b, login and logout wait for a refresh (spec spotify-auth). PR 1b.

- [x] 1.11 RED: in `crates/elepe-spotify/tests/auth.rs`, add tests: login beats an old refresh, rejected and accepted; a login waiting for the browser does not hold back a refresh; logout during a refresh that succeeds or fails leaves no token anywhere, with memory empty at once. Done when the new cases fail.
- [x] 1.2 RED: in `src-tauri/tests/logout.rs`, a slow backend logout: no logged-out event or snapshot before it ends. It is an integration test because only those can start a mock app on Windows. Done when it fails.
- [x] 1.12 GREEN: apply the rest of design section 8 in `crates/elepe-spotify/src/auth/mod.rs` (login takes the refresh gate to save, async logout). Make logout async in `src-tauri/src/auth_backend.rs`, `src-tauri/src/commands/auth.rs`, the three test fakes (in the auth command, shelf and poller tests), `crates/elepe-spotify/examples/login.rs` and `crates/elepe-spotify/tests/auth.rs`. Done when 1.11 and 1.2 pass; commit.
- [x] 1.13 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 1.14 USER: procedure C (step 2 waits for PR 4). Approved 2026-12-23, with 4.7.
- [x] 1.15 USER: approve push and PR 1b, then merge.

Slice 1c, single instance (spec app-launch). PR 1c.

- [x] 1.4 RED: in `src-tauri/tests/second_launch.rs`, test that the callback, given planted paths as arguments and folder, writes only "Elepé was opened again" and sends no turntable command, also with no window yet, and that the window is unminimised, shown and focused in that order. Add `tracing-subscriber` as a dev-dependency in `src-tauri/Cargo.toml` to capture the line. Done when it fails.
- [x] 1.5 GREEN: add `tauri-plugin-single-instance` 2.5.5, default features, in `src-tauri/Cargo.toml` (`Cargo.lock` follows); write the callback in `src-tauri/src/instance.rs` (arguments named `_args` and `_cwd`); register it first, before the opener, in `src-tauri/src/lib.rs`. Done when 1.4 passes, `semver` is off and no other crate moved without need; commit.
- [x] 1.6 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 1.7 USER: procedure B, all steps, the hung copy included. Also repeat step 1 of procedure C, because only now does a copy have the guard.
- [x] 1.8 USER: approve push and PR 1c, then merge.

## Phase 2: Safe codes and safe lines (PR 2a, 2b, 2c, 2d)

Cut in four, approved by the maintainer on 2026-12-22: the work is 1,160 to 1,430 lines, not 290 to 380. Each slice branches from `main` after the one before it is merged. Task IDs of the first plan are kept; new ones start at 2.9. Decided the same day: each repeat of a failed request is written at debug, and one warning with `code`, `status` and `retries` when the repeats run out. Task 2.4 changes the existing line to debug, and tasks 2.14 and 2.6 test and add the warning.

Slice 2a, a safe code for every error. PR 2a.

- [x] 2.1 RED: add code tables as unit tests in `crates/elepe-core/src/error.rs`, `crates/elepe-core/src/ports/error.rs`, `crates/elepe-spotify/src/auth/error.rs`, `crates/elepe-spotify/src/http/error.rs` and `crates/elepe-store/src/db.rs` (design section 4). Every variant is in its table. `Provider` maps to the six OAuth codes or `provider_other`; `RateLimited` and `QuotaExceeded` give the same code with and without a wait; `HttpError::Token` gives the inner code; `HttpError::status()` is set for `Server` and `Api` only; no code holds a digit, a space or the planted text, and none is over 32 characters. Done when they fail.
- [x] 2.2 GREEN: add `code()` with an exhaustive match in those five files, and `HttpError::status()`. In `crates/elepe-spotify/src/http/token.rs` and `http/error.rs`, `TokenError::Unavailable` and `HttpError::Token` hold a `&'static str`, filled from `AuthError::code()` in `crates/elepe-spotify/src/auth/mod.rs`; update the test in `http/error.rs`. Correct the comments that call an error's text safe to log (`StoreError`, `PortError`). Done when 2.1 passes; commit.
- [x] 2.9 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 2.10 USER: approve push and PR 2a, then merge. Merged as #146.

Slice 2b, every existing line made safe. PR 2b. It adds no line.

- [x] 2.3 RED: create `src-tauri/tests/log_lines.rs`, which reads the `.rs` files under `src-tauri/src` and every `crates/*/src` (read-only) and fails on a `{` in a tracing message, or `%` or `?` on a field other than `side`, `method`, `headers`. It handles calls over several lines, `tracing::warn!` and an imported `warn!`, and the short forms `%error` and `?wait`; a `?` inside the message is allowed (the crossfade line has one). Test the check itself on small samples, and fail if it finds fewer calls than a fixed minimum, so that a broken search cannot pass. Done when it fails on today's lines and the list of hits is recorded.
- [x] 2.11 RED: in `src-tauri/src/storage.rs`, a folder that cannot be created and a database that cannot be opened give a typed error whose code holds no path; in `src-tauri/src/preferences/tests.rs`, the problem of a broken file is a kind and holds neither the file's name nor its text (`an_unreadable_file_gives_the_defaults_and_a_warning` changes); in `src-tauri/src/commands/error.rs` and the driver's tests, tables for `ErrorCode::code()` and `DriverError::code()`. Done when they fail.
- [x] 2.4 GREEN: change every line in design "Existing lines that change": `crates/elepe-spotify/src/auth/mod.rs`, `http/client.rs`, `library.rs`, `playback.rs`; `src-tauri/src/lib.rs`, `preferences.rs`, `storage.rs` (typed error, `code` only: the known path leak), `turntable_host.rs`, `window.rs`, `album_check.rs`, `commands/auth.rs`, `commands/preferences.rs`, `commands/shelf.rs`, `commands/turntable.rs`, `runtime/driver.rs`, `runtime/history.rs`, `runtime/poller.rs`. Add `io_code`, `ErrorCode::code()` and `DriverError::code()`. Leave the lines in "These stay as they are". Done when 2.3, 2.11 and `crates/elepe-spotify/tests/redaction.rs` (read-only) pass; commit.
- [x] 2.12 Run GATES and the line count. Over 400: the typed errors of 2.11 go first as their own PR. Done when all pass and the count is recorded.
- [x] 2.13 USER: approve push and PR 2b, then merge. Merged as #147 and #148.

Slice 2c, new lines of the login and the HTTP client. PR 2c.

- [x] 2.5 RED: in `crates/elepe-spotify/tests/common/mod.rs`, add a log the tests can read: one global subscriber for the binary that writes to a per-thread buffer, as `Log` in `src-tauri/src/runtime/tests/faults.rs`. In `crates/elepe-spotify/tests/auth.rs`: "no stored login" is written once until a login is stored again; a rejected refresh writes a line when cleared, when a newer login is kept and when the store is empty; a refresh that fails for another reason writes its code; a store that refuses to save or clear writes an error with no token, in login, logout and refresh; login and logout write at info. Done when the new cases fail (the lines of 1a, and the info level from 2b, already pass and are guards).
- [x] 2.14 RED: in `crates/elepe-spotify/tests/http.rs`: a 401 writes one info line and a second one a warning; a 429 to a press, to a player read and to a background request that gives up each writes one line with `wait_ms` and says who waits; a request refused locally during the wait writes none; a background 429 that is repeated keeps its own line; no line holds the path. Done when the new cases fail.
- [x] 2.6 GREEN: add the lines of design "New lines" that belong to `crates/elepe-spotify/src/auth/mod.rs` and `crates/elepe-spotify/src/http/client.rs`. Done when 2.5, 2.14 and 2.3 pass; commit.
- [x] 2.15 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 2.16 USER: approve push and PR 2c, then merge. Merged as #149 and #150.

Slice 2d, new lines of the shell and the player. PR 2d.

- [x] 2.17 RED: move `Log` from `src-tauri/src/runtime/tests/faults.rs` to a test module the whole crate can use (one global subscriber per test binary). Then: in `src-tauri/src/commands/error.rs`, each error made writes one warning with its code; in `src-tauri/src/commands/shelf/tests.rs`, an offline start that shows the cached shelf writes no "a command failed", and an offline sync writes one; in `src-tauri/src/runtime/poller/tests.rs`, a session that cannot be read writes a warning with its code. Done when the new cases fail (the poller's line is from 2b and is a guard; so is the offline start, which must fail if the warning is added without the change to `session`: see it fail once and record it).
- [x] 2.18 GREEN: write the warning in `IpcError::new`; make `ShelfService::session` in `src-tauri/src/commands/shelf.rs` ask the backend itself, with the same answers; in `src-tauri/src/lib.rs`, record a Spotify setup that fails and, on `RunEvent::Exit`, the exit line after the put-back and the history, also with no turntable. Done when 2.17 passes; commit.
- [x] 2.19 RED: in `src-tauri/src/runtime/tests/faults.rs`: ten failed polls write "the player could not be read" once, and the next good one writes that it can be read again; a quota refusal writes only its own line; a landing or owed read that fails writes neither; a failed pause that arrives later writes that it is no longer owed; one that is given up writes that once, for a lift and at the runout; a pause that arrives at the first try writes nothing; a side played with no failure writes no line. Done when the new cases fail.
- [x] 2.20 GREEN: add the two values and the four lines to `DriverTask` in `src-tauri/src/runtime/driver.rs` (`take_poll`, and one comparison at the end of each turn of `run`). No poll, pause or announcement changes: every existing driver test passes untouched, except for the move of `Log`. Done when 2.19 and 2.3 pass, and each event of the spec list "Events that are recorded" that belongs to Phase 2 is ticked off against its line in `openspec/changes/local-log/apply-progress.md`; commit.
- [x] 2.7 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 2.8 USER: approve push and PR 2d, then merge. Merged as #151 and #152.

## Phase 3: Field rules, layer and leak test (PR 3)

- [x] 3.1 RED: unit tests in `src-tauri/src/log/layer.rs` and `src-tauri/src/log/fields.rs`, over an in-memory sink with a scoped subscriber: an allowed field is written with UTC time and level; an unknown name and an error under a listed name are `(withheld)`; value shapes per design section 3; a library line at error level is dropped; only `elepe` targets; the shipped level is info and drops debug. The unit tests already have one global subscriber (task 2.17), so never set another here. Done when they fail.
- [x] 3.2 GREEN: create `src-tauri/src/log/mod.rs`, `src-tauri/src/log/fields.rs`, `src-tauri/src/log/layer.rs`; add `tracing-subscriber` 0.3.23 (default features off, `registry` and `std`) to the dependencies in `src-tauri/Cargo.toml` (no `env-filter`, no `tracing-log`; it is only a dev-dependency today, which stays for the tests); declare the module in `src-tauri/src/lib.rs`. Install nothing yet. Done when 3.1 passes; commit.
- [x] 3.3 RED: create `src-tauri/tests/log_leaks.rs`, one test function with a global subscriber at debug: the planted values, every text-holding variant of the five error types, and the login, shelf, playback and database flows of design section 5 (`wiremock` 0.6.5 as dev-dependency in `src-tauri/Cargo.toml`). The playback flow includes a refused read and a pause that fails and is tried again, and waits for `DriverHandle::settled`, because reads run in a task of their own. It fails on a planted value (as written, with `/`, or URL-encoded), on `(withheld)`, and on a missing expected line. Then, temporarily, log the database reason again in `src-tauri/src/storage.rs` as a field, and then in the message. Done when both runs fail, both are recorded in `openspec/changes/local-log/apply-progress.md`, and the change is undone.
- [x] 3.4 GREEN: make `src-tauri/tests/log_leaks.rs` pass, exposing only what the test needs in `src-tauri/src/lib.rs` and fixing any leak it finds in the line that causes it. Done when it passes with no planted value and no `(withheld)`; commit.
- [x] 3.5 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 3.6 USER: approve push and PR 3, then merge. Merged as #153 and #154.

## Phase 4: Writer, the log turned on, docs (PR 4)

- [x] 4.1 RED: unit tests in `src-tauri/src/log/writer.rs` with `tempfile` folders only: missing folder is created; rotation keeps three files of at most 524,288 bytes, newest in the current one; a blocked rename (non-empty folder named like the oldest file, and on Windows a file held without sharing) loses the line, grows nothing, and later reports the count; only the first rename worked; read-only folder and a file where the folder should be; restart appends; long line cut at 1,024 bytes on a character boundary; a child process of the test binary writes a line and is killed, and the line is there. Done when they fail.
- [x] 4.2 GREEN: write `src-tauri/src/log/writer.rs` per design section 2. Done when 4.1 passes; commit.
- [x] 4.3 RED: in `src-tauri/src/log/mod.rs`, test the start line (version, `copy`, `windows`) passes the field rules unwithheld and is written to a temporary folder; point `src-tauri/tests/log_leaks.rs` at the real files. Done when they fail.
- [x] 4.4 GREEN: in `src-tauri/src/log/mod.rs`, add the log plugin (folder `logs` in the data folder of the running copy, `set_global_default`, start line); add `windows-version` 0.1.7 as a Windows dependency in `src-tauri/Cargo.toml`; register it in `src-tauri/src/lib.rs` after single instance and before the opener. A second copy must never reach it. Done when 4.3 passes and no new network-capable dependency appears in `Cargo.lock`; commit.
- [x] 4.5 Update `docs/development.md` (where the log is, what it holds), `docs/roadmap.md`, and `docs/v2-ideas.md` (UI script errors in the log). Done when committed.
- [x] 4.6 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 4.7 USER: procedure C, all steps (two logs, one start line per start, exit lines). Also launch the same copy twice: the second writes no start line and the first records the launch. Approved 2026-12-23.
- [x] 4.8 USER: approve push and PR 4, then merge. Merged as #155 and #156.

## Phase 5: Panic hook and the start failure box (PR 5)

If the count passes 400 lines, 5.1 and 5.2 become their own PR before the rest (design).

- [x] 5.1 RED: in `src-tauri/src/log/panic.rs`, tests for place (registry, workspace, standard library, no `src`; no absolute path or user name), message only when a static string and cut at 200 bytes with no new lines, a panic in a spawned task leaves a line (child process), no hang with the writer locked, nothing written and no second panic with no writer. Done when they fail.
- [x] 5.2 GREEN: write `src-tauri/src/log/panic.rs` per design section 6, add `line_from_panic` in `src-tauri/src/log/writer.rs`, install the hook as the first line of `run()` in `src-tauri/src/lib.rs`, keeping the previous hook. Done when 5.1 passes; commit.
- [x] 5.3 RED: in `src-tauri/src/start.rs`, with a fake `Notice`: text for each `StartFailure` holds "Elepé could not start", the reason and the folder built from the identifier, with no user name, error text, code place or "playlist"; `open_window` returns `WebRuntime` or `Window` for each failing step; two failures show one box; a panic after the window is shown, or off the main thread, shows none. In `src-tauri/src/config_tests.rs`, both configs set `create` to false. Done when they fail.
- [x] 5.4 GREEN: write `src-tauri/src/start.rs`; add `rfd` 0.18.0 (default features off, Windows target) in `src-tauri/Cargo.toml`; set `"create": false` in `src-tauri/tauri.conf.json` and `src-tauri/tauri.opaque.conf.json`; in `src-tauri/src/lib.rs` replace `.expect` with a match, call `start::fail` for the data folder, create the window in `setup` in the design section 7 order (`storage::open` stays before `spotify(..)`, which needs the saved quota pauses), never return an error from `setup`, clear the flag once shown; connect the hook in `src-tauri/src/log/panic.rs`. Done when 5.3 passes, a failing database still opens the window with no box, and `src-tauri/tests/idle_launch.rs` (read-only) passes; commit.
- [x] 5.5 Add `src-tauri/tests/start_box.rs`, an ignored test that shows every box one after another with the real dialog. Done when it compiles and is skipped by `cargo test`; commit.
- [x] 5.6 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 5.7 USER: procedure D (WebView2 fails). Also check the window still opens normally at its usual size. Approved 2026-12-23.
- [x] 5.8 USER: procedure E, read and approve each box text. Changed wording goes into `src-tauri/src/start.rs` before the PR. Approved 2026-12-23, with one text changed.
- [x] 5.9 USER: approve push and PR 5, then merge. Merged as #157 and #158.

## Phase 6: The Settings key (PR 6)

Work unit 6a, command.

- [x] 6.1 RED: in `src-tauri/src/commands/log.rs`, the command opens the folder of the running copy (created if missing) through an injectable opener, ignores extra arguments, and on failure returns a fixed sentence with code `UNEXPECTED` and writes a warning; in `src-tauri/src/config_tests.rs`, the pinned list gains exactly `allow-log-folder-open` and no opener permission. Done when they fail.
- [x] 6.2 GREEN: write `log_folder_open` in `src-tauri/src/commands/log.rs`; register it in `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`; allow it in `src-tauri/capabilities/default.json`. Done when 6.1 passes and the bindings are unchanged; commit.

Work unit 6b, key and failure line.

- [x] 6.3 RED: tests in `ui/src/ipc/client.test.ts`, `ui/src/features/window/SettingsView.test.tsx`, `ui/src/features/window/TopBarContainer.test.tsx`, `ui/src/features/window/settingsLayout.test.ts`: key present signed in or out; click, Enter and Space call once; panel stays open, no playback call; tab order ends Log out, Open log folder, Close; failure line is a kept `role="status"` paragraph that moves nothing, keeps focus, clears on the next press and on close; rows fit `settingsInner().h` (267) at 2x, 3x, 4x in both faces with and without the line; the panel keeps its one size with and without a record. Done when they fail.
- [x] 6.4 GREEN: add `logApi.openFolder` in `ui/src/ipc/client.ts`; state in `ui/src/features/window/TopBarContainer.tsx`; key and line in `ui/src/features/window/SettingsView.tsx`; rows in `ui/src/features/window/settingsLayout.ts`; styles under `ui/src/features/window/`. Done when 6.3 and all existing panel tests pass; commit.
- [x] 6.5 Run GATES with the `ui` commands and the line count; make captures of the panel with the failure line at 2x, 3x and 4x in both faces. Done when all pass and captures are ready.
- [x] 6.5b Move "Open log folder" and its kept failure row to the bottom of the panel, right above "Close" (maintainer, 2026-12-23): RED first, then `SettingsView` and `settings.css`, the design's paragraph on the place, GATES and new captures at 2x, 3x and 4x in both faces, signed in and out.
- [x] 6.6 USER: procedure F, approving label, place and failure line. Approved 2026-12-23; over a record it was seen in captures only.
- [x] 6.7 USER: approve push and PR 6, then merge. Merged as #159 and #160.

## Phase 7: Real log, verify, archive

- [x] 7.1 USER: procedure G (a day of use, then read the log for names, album, artist and `spotify:`, and say whether it tells what happened). Also watch that the app sends nothing for the log. A finding reopens the phase that owns it. Approved 2026-12-23; see "Procedure G, result" in `apply-progress.md`.
- [x] 7.2 Run GATES, `pnpm -C ui build` and `cargo build --workspace` on merged `main`; run sdd-verify, check every scenario and that no code sends the log anywhere. Done when `openspec/changes/local-log/verify-report.md` records results, including the scenarios with no test below.
- [ ] 7.3 Run sdd-archive for `openspec/changes/local-log/`, merging the deltas into `openspec/specs/`. Done when archived; push, PR and merge of the docs are USER (7.4).
- [ ] 7.4 USER: approve push, PR and merge of the verify and archive record. All PRs must be merged before the first installer is published.

## Spec coverage

| Spec: scenarios | Tasks |
|---|---|
| local-log: first line; restart appends; killed process | 4.1-4.4 |
| local-log: rotation by size; folder cannot be written; rotation fails | 4.1, 4.2 |
| local-log: allowed field; unknown field; library error; no override | 3.1, 3.2 |
| local-log: database; unreadable reply; album request; failed login; clean log; leak caught | 2.1 to 2.4, 2.11, 3.3, 3.4, 4.3 |
| local-log: login, logout, lost login; token not saved | 2.5, 2.6, 3.3 |
| local-log: failed command | 2.17, 2.18, 3.3 |
| local-log: start and exit | 2.18, 4.3, 4.4, 4.7 |
| local-log: panic in a task; message with data; panic in a dependency | 5.1, 5.2 |
| local-log: right folder; folder cannot be opened | 6.1-6.4, 6.6 |
| local-log: no traffic | 7.1, 7.2 |
| app-launch: second launch; behind; minimised; nothing plays | 1.4, 1.5, 1.7 |
| app-launch: side by side; after first closes; one log writer | 1.7, 1.14, 4.4, 4.7 |
| app-launch: running copy hangs | 1.7 (procedure B, step 5) |
| app-launch: web runtime; data folder; panic before and after window; database | 5.3, 5.4, 5.7 |
| app-launch: content of the box; folder usable | 5.3, 5.5, 5.7, 5.8 |
| spotify-auth: revoked; newer token (3); temporary failure; old refresh and new login (2); logout (4) | 1.1-1.3, 1.11, 1.12 |
| app-shell: log key by keyboard; folder cannot be opened; key fits | 6.3, 6.4, 6.6 |
| app-shell: unchanged panel scenarios (open and close, session block, log out, escape, window size (3), above the trip, one size, a record arrives, bare margins, over the sleeve back (3), trip lines beside it) | 6.4 (existing tests) |

### Scenarios or parts with no automated test

| Scenario | Why | Checked by |
|---|---|---|
| Running copy hangs | The 10 s limit is inside the plugin | Live only: procedure B, step 5 |
| Window behind, minimised; side by side; after first closes; one log writer | Needs two real Windows processes; CI has no Windows job | USER 1.7, 1.14, 4.7 |
| Data folder cannot be determined | Windows gives the folder; only the box text is tested, not the path from the failure | 5.3, 5.8, code review |
| No override | No test sets a variable; the level is a constant and `env-filter` is not built | 3.1, `src-tauri/Cargo.toml` review |
| Exit line | No automated test of the run event | USER 4.7 |
| The lines of `lib.rs`: Spotify could not be set up, and the exit | Nothing public leads to them: one is inside a private function, the other in the run event. Nothing is exposed only for a test | `log_lines.rs` reads their source; check C (4.7) |
| No traffic | Nothing to assert without watching the network | 7.1, 7.2 |
| Folder is usable | Explorer behaviour | USER 5.7 |
