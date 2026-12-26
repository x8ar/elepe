# Tasks: Client ID and setup guide

## SAFETY, read before any task

- Tests use made-up Client IDs only, for example 0123456789abcdef0123456789abcdef. Never a real one, not even in a fixture or a prototype.
- No test reads, writes or removes a real Spotify login entry: use `MemoryTokenStore` or a fake store.
- No test opens a real data folder of either identity: use temporary folders.
- No test sends a real request to Spotify and no test opens a real browser: use wiremock and a fake opener.
- Loopback tests start from a free port and never from 8898.
- Variables are read through a lookup function in tests, never from the real environment.
- A release build opens the real shelf and uses the real login. Only the maintainer runs one.
- Never change the worktree `client-id-proto`. Reading the approved prototype in its `ui/proto/` is allowed.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 3,150 to 4,330 authored (design), tests included, outside `openspec/` and generated files. See the warning below |
| 400-line budget risk | High against 400. The maintainer's limit for this change is 800 per PR |
| Chained PRs recommended | Yes |
| Suggested split | PR 1, 2, 3a, 3b, 4, 5, 6a, 6b, 7 |
| Delivery strategy | ask-on-risk, settled: stacked to main, 800 per PR. Seven slices accepted, with 3 and 6 planned as two PRs each, so nine PRs |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

**Warning.** The last two changes came out above their first estimate (display choices: 495 to 650 planned, 1,100 to 1,200 written). Treat every estimate below as a floor. Each slice has a planned place to split; use it instead of cutting tests or comments.

### Forecast per PR

| PR | Phase | Lines | Risk of passing 800 | If it does, split here |
|---|---|---|---|---|
| 1 | 1 | 450 to 600 | Medium | 1a: browser side (other `state` ignored, page reload, ten minutes: 1.1, 1.2). 1b: Cancel and "Try again" (1.3 to 1.8) |
| 2 | 2 | 390 to 500 | Medium | 2a: the value, one sender, revisions, poller (2.1 to 2.6). 2b: screens, display rows, shelf texts (2.7 to 2.10) |
| 3a | 3 | 250 to 350 | Low | None needed |
| 3b | 4 | 400 to 550 | Low | 3b1: file and holder (4.1 to 4.4). 3b2: pauses (4.5, 4.6) |
| 4 | 5 | 400 to 550 | Medium | 4a: check, free port, codes (5.1 to 5.4). 4b: order of a change, stored login, `held` (5.5 to 5.10) |
| 5 | 6 | 500 to 700 | High | 5a: texts, `screenFor`, `setupStore` (6.2 to 6.4). 5b: box, views, `App`, bounds (6.5 to 6.9) |
| 6a | 7 | 400 to 550 | Low | Copy, Open and the guide pages first (7.2 to 7.7), then the drawings (7.8, 7.9) |
| 6b | 8 | 250 to 350 | Low | Help first (8.1, 8.2). The variable rule is always last |
| 7 | 9 | 250 to 400 | Low | Row first, docs second |

### Suggested Work Units

| Unit | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 | A wait can be cancelled and nothing old ends it | 1 | `cargo test -p elepe-spotify --all-features --locked` | USER 1.10, development copy | Revert the PR; nothing stored changes |
| 2 | Every screen agrees about the session | 2 | `cargo test -p elepe --all-features --locked` and `pnpm -C ui test` | USER 2.12 | Revert the PR; nothing stored changes |
| 3a | The file rules live in one helper | 3a | `cargo test -p elepe --lib preferences` | N/A: no behaviour changes, the unchanged preferences tests are the proof | Revert the PR; the file format is unchanged |
| 3b | `spotify.json`, a shared ID, pauses that follow it | 3b | `cargo test --workspace --all-features --locked` | USER 4.9 | Revert the PR; older code ignores `spotify.json` |
| 4 | A wrong ID is told before the browser opens | 4 | `cargo test -p elepe-spotify --all-features --locked` | USER 5.13 | Revert the PR; the saved file stays and is still read |
| 5 | An ID can be pasted | 5 | `pnpm -C ui test` | USER 6.11 | Revert the PR; the variable still works |
| 6a | The guide with its drawings, Copy and Open | 6a | `pnpm -C ui test` | USER 7.1 and 7.13 | Revert the PR; the box of PR 5 stays |
| 6b | Help pages; release copies stop reading the variables | 6b | `cargo test -p elepe --all-features --locked` and `pnpm -C ui test` | USER 8.9 | Revert the PR; release copies read the variable again |
| 7 | The row in Settings and the docs | 7 | `pnpm -C ui test` | USER 9.7 | Revert the PR |

## How every phase works

- One writer, tasks in order. Nothing runs in parallel between PRs. Maintainer approvals and screenshots may be collected while code is written.
- **TDD:** write the tests, run them, see them fail (RED), write the code until they pass (GREEN), tidy. Record both outputs in `apply-progress.md`. A case that already passes is a guard: record that. A build failure from a missing name is a RED: record it. Test names below may change; the cases may not.
- Tests ship in the same commit as their code. Each RED and GREEN pair is one Conventional Commit, with no AI attribution. Each commit passes `cargo test --workspace` and clippy by itself. Where a pair alone would not build, would warn about unused code, or would change a generated binding that the UI does not yet follow, it goes in one commit with the pairs that complete it.
- Never edit `ui/src/ipc/bindings/` by hand: `cargo test` writes it.
- `pnpm -C ui test` runs alone, never beside a cargo command. A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- **Full checks (the gate of each PR):**
  1. `cargo fmt --all --check`
  2. `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`
  3. `cargo test --workspace --all-features --locked`
  4. `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`
  5. `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`
  6. `pnpm -C ui tokens:check` and `pnpm -C ui art:check` after tokens or art; `pnpm -C ui notices:check` after a change to a `Cargo.toml` or a `package.json`
- **Line count:** added plus deleted from `git diff --numstat <base>...HEAD`, without `openspec/`, `Cargo.lock`, `ui/src/ipc/bindings/` and other generated files. The base is `main` after the previous merge. Count after each commit. Over 800: stop, report, and use the split above.
- Each PR ends in a **STOP**. Push, pull request and merge are the maintainer's. The next phase starts from `main` after the merge.
- Tasks marked USER are the maintainer's. An agent ticks one only when the maintainer has given their word, and notes it there.
- **The approved screens.** The maintainer approved version B, round 2, on 2026-12-25. The words are in `approved-texts.md` of this folder, the measures and the shortcuts to avoid in "The approved screens" of the design, the source in `ui/proto/` of the branch `proto/client-id-setup`. They are the floor of slices 5, 6a, 6b and 7. The words of slices 1, 2 and 4 that are in `approved-texts.md` have the same approval. A listener text that is not there still needs the maintainer and blocks the merge, not the coding.
- Names used in the coverage table are task numbers.

## Phase 1: The wait (PR 1)

Serves: spotify-auth "PKCE login"; spotify-setup "Waiting for the browser", "Cancel", "Answers in the browser". Design decisions 7 and 8.

- [x] 1.1 RED: browser answers. In `crates/elepe-spotify/src/auth/loopback.rs` tests: `another_state_is_answered_with_the_page_and_the_wait_goes_on`, `a_missing_state_is_ignored`, `an_error_with_no_state_is_ignored`, `a_silent_connection_does_not_end_the_wait`, `a_head_over_8_kb_does_not_end_the_wait`, `another_path_gets_404` (guard), `a_reload_within_60_seconds_shows_the_same_page`, `a_repeated_answer_is_not_handed_out_twice`, `the_port_is_closed_after_60_seconds`, `the_port_is_released_after_a_cancel`; replace `the_port_is_released_once_the_callback_arrived`; the page says Spotify answered and that the listener can close it and go back, and nothing about success. In `crates/elepe-spotify/tests/auth.rs`: replace `a_state_mismatch_rejects_the_login_and_stores_nothing` with `another_state_is_ignored_and_the_right_answer_completes_the_login`; add `a_reload_does_not_exchange_the_code_twice`, `a_new_login_can_use_the_same_port_while_the_old_page_is_served`, `an_answer_after_9_minutes_59_completes`, `ten_minutes_with_no_answer_end_the_login_with_no_token` (paused clock), `log_out_closes_the_page`. In `src-tauri/tests/log_leaks.rs` follow the wrong `state` flow with a right one, or it would wait out its limit. See them fail with `cargo test -p elepe-spotify --all-features --locked`.
- [x] 1.2 GREEN: in `crates/elepe-spotify/src/auth/loopback.rs` the wait takes the `state`, warns once per wait, and after the answer moves the listener to a task that serves the static page for 60 seconds and reads nothing. In `crates/elepe-spotify/src/auth/mod.rs` the wait lasts 10 minutes, and a new login, a cancel and a log out stop the page task and wait for it. Add the `rt` feature of tokio in `crates/elepe-spotify/Cargo.toml`. The page text is the draft of the proposal (USER approval in 1.9). Commit.
- [x] 1.3 RED: Cancel. In `crates/elepe-spotify/tests/auth.rs`: `cancel_while_waiting_stores_nothing_and_frees_the_port`, `cancel_while_finishing_stores_no_token` (delayed token answer that then returns tokens), `cancel_against_a_save_in_both_orders`, `a_late_answer_of_a_cancelled_login_does_not_touch_the_next_one`, `a_new_login_starts_right_after_a_cancel`, `cancel_with_nothing_under_way_does_nothing`, `a_second_login_is_refused_and_starts_no_listener_or_browser` (guard). See them fail.
- [x] 1.4 GREEN: create `crates/elepe-spotify/src/auth/attempt.rs` (step, cancel mark, std lock, signal); `login` holds `login_gate` and runs inside `select!`; the save of a new login runs under the attempt lock after looking at the mark; add `cancel()` and `AuthError::Cancelled` in `crates/elepe-spotify/src/auth/error.rs`. Keep the lock order of design decision 7 written at the gates in `crates/elepe-spotify/src/auth/mod.rs`. Commit.
- [x] 1.5 RED: the command and the log. In `src-tauri/src/commands/auth/tests.rs`: `auth_login` answers connected with a snapshot, or cancelled with the step; a cancelled login is not an error; `auth_login_cancel` never fails. In `src-tauri/src/config_tests.rs`: the exact command list holds `allow-auth-login-cancel`. In `src-tauri/tests/log_leaks.rs`: add a cancel flow with a planted code, expect one information line for the cancel and no planted value. See them fail.
- [x] 1.6 GREEN: add `auth_login_cancel` and `LoginAnswer` in `src-tauri/src/commands/auth.rs` and `src-tauri/src/auth_backend.rs`; name the command in `src-tauri/build.rs`, `src-tauri/capabilities/default.json` and `src-tauri/src/lib.rs`; write the cancel line. Commit with the generated binding.
- [x] 1.7 RED: UI. In `ui/src/features/auth/authStore.test.ts`: cancel returns to the connect screen with no error; a cancelled answer of an older attempt changes nothing; "Try again" after a timeout, a browser that did not open and a network error connects again with one press; "Try again" after a failed status read asks again; `LOGIN_IN_PROGRESS` changes nothing. In `ui/src/features/auth/AuthView.test.tsx` and `ui/src/features/auth/AuthContainer.test.tsx`: the waiting screen has Cancel, and focus goes to the new heading. In `ui/src/ipc/client.test.ts`: the new call. In `ui/src/bounds.test.ts`: the waiting screen with Cancel and the new timeout text at 2x, 3x, 4x in both faces. See them fail with `pnpm -C ui test`.
- [x] 1.8 GREEN: in `ui/src/ipc/client.ts`, `ui/src/features/auth/authStore.ts`, `ui/src/features/auth/authState.ts`, `ui/src/features/auth/AuthView.tsx` and `ui/src/features/auth/AuthContainer.tsx`; the store remembers what failed. Change the waiting, ten minute and port texts in `src-tauri/src/commands/error.rs` where they are shown. Commit.
- [x] 1.9 USER: approve the new texts of PR 1: the waiting screen with "Cancel", the ten minutes message and the page in the browser. **Blocks the merge.** Approved with the screens of round 2 and seen in the live check, 2026-12-25.
- [x] 1.10 USER: live check on the development copy: connect, press Cancel, connect again; approve in the browser and reload the page within a minute. **Blocks the merge.** Passed on 2026-12-25: Cancel came back to the connect screen with no error, the second try connected, and 20 seconds of reloads showed the same page.
- [x] 1.11 Full checks and line count; record both.

**STOP 1.** `main` stays usable: connecting works as before, the variable is still the way in, and a wrong ID no longer traps anyone.

## Phase 2: One truth about the session (PR 2)

Serves: spotify-auth "Refresh"; app-shell "What the session screen shows", "A login that ends with a record on the platter"; "A general error of the shelf MUST also say what to do". Design decisions 9, 10 and 11.

- [x] 2.1 RED: the reported fault first. In `src-tauri/src/commands/auth/tests.rs` or `src-tauri/src/runtime/poller.rs` tests: `a_rejection_found_by_the_poller_reaches_every_window` (today no event is sent). See it fail and record that this reproduces the fault that was only read.
- [x] 2.2 RED: the watch value. In `crates/elepe-spotify/tests/auth.rs`, one case per row of the table of design decision 9 that exists in this PR: stored or refreshed tokens give `LoggedIn`; `invalid_grant` with a clear gives `LoggedOut` ended; nothing stored gives not ended and does not overwrite an ended one; `invalid_client` on a refresh gives `ClientIdUnknown` and keeps the token (`an_unknown_client_id_on_refresh_keeps_the_stored_token`); 429, 5xx, no connection and an unreadable store change nothing; `found_twice_publishes_one_change`; the revision grows only on a change; `a_newer_login_is_not_marked_ended_by_an_old_rejection` (guard the existing newer token and old refresh tests). See them fail.
- [x] 2.3 GREEN: add the `tokio::sync::watch` value in `crates/elepe-spotify/src/auth/mod.rs`, written under the lock that protects the fact. The test of 2.1 stays failing until 2.5, so 2.1 to 2.5 are one commit.
- [x] 2.4 RED: one sender and the poller. In `src-tauri/src/commands/auth/tests.rs` on a mock runtime: snapshots carry `revision`, `login`, `ended` and `client_id_unknown`; login and logout send through the one task only, once; on `LoggedIn` the event goes at once and again with the account name at the same revision; nothing is sent for `Unchecked`; `auth_status` asks first. In `src-tauri/src/runtime/poller.rs` tests: with no client ID the poll counts as logged out, writes no line and does not read the store; a session that becomes connected ends a long sleep. In `src-tauri/tests/log_leaks.rs`: the account name of the second event is not logged. See them fail.
- [x] 2.5 GREEN: the sender task in `src-tauri/src/commands/auth.rs`, started in `src-tauri/src/lib.rs`, the commands stop sending; `src-tauri/src/auth_backend.rs` exposes the value; `src-tauri/src/runtime/poller.rs` as tested. Commit.
- [x] 2.6 RED then GREEN: in `ui/src/features/auth/authStore.test.ts` and `ui/src/ipc/events.test.ts`: the store is the only listener; an older revision is dropped; an equal one keeps a known name; a late `auth_status` error is not shown after a newer snapshot; with no event channel the command answers still update. In `ui/src/features/shelf/ShelfContainer.test.tsx` and `ui/src/App.test.tsx`: the shelf loads on the change to connected only, not twice for the name event. Then change `ui/src/features/auth/authStore.ts`, `ui/src/ipc/events.ts`, `ui/src/features/shelf/ShelfContainer.tsx` and `ui/src/App.tsx`. Commit.
- [x] 2.7 RED: the screens. In `ui/src/features/auth/authState.test.ts` and `ui/src/features/auth/AuthView.test.tsx`: the ended screen, the plain connect screen and the unknown Client ID screen have the words of `connect-again`, `connect` and `set-up-again` in `approved-texts.md`; the first two have the key "Connect to Spotify"; the third has a "Try again" key for now ("Set up again" arrives in 6.5); none asks for the Client ID. In `ui/src/App.settings.test.tsx` and `ui/src/features/window/SettingsView.test.tsx`: Settings, the fader and the shelf follow a rejection; if "Log out" disappears while open, focus goes to the panel heading. In `ui/src/App.volume.test.tsx`: the fader follows.
- [x] 2.8 RED: the display. In `ui/src/features/turntable/displayLine.test.ts` and `ui/src/features/turntable/turntableState.test.ts`: with a record on, side playing, needle up, cued and runout, each of ended, logged out by hand and unknown ID gives the two rows of design decision 11, above all other sources; never while `Unchecked`; with no record on the order of today stays, so a pause that did not arrive is told first; announced once per change of session; no play command is sent; putting the record back works without a login and focus lands on a visible control (`ui/src/App.history.test.tsx` or `ui/src/App.test.tsx`). In `ui/src/bounds.test.ts`: the three pairs and both connect screens at 2x, 3x, 4x in both faces.
- [x] 2.9 GREEN: `ui/src/features/auth/authState.ts`, `ui/src/features/auth/AuthView.tsx`, `ui/src/features/turntable/displayLine.ts`, `ui/src/features/turntable/turntableState.ts`, `ui/src/features/turntable/TurntableContainer.tsx`, `ui/src/features/window/SettingsView.tsx`, `ui/src/features/window/TopBarContainer.tsx`. Commit 2.7 to 2.9.
- [x] 2.10 RED then GREEN: in `src-tauri/src/commands/error.rs` tests, every error a shelf command can answer says what to do next. Change the messages there; check them in `ui/src/features/shelf/ShelfView.test.tsx` and `ui/src/bounds.test.ts`. Commit.
- [x] 2.11 USER: approve the shelf errors of 2.10. The two connect screens, the unknown ID screen and the three pairs of display rows are covered by the approval of 2026-12-25 (`approved-texts.md`). **Blocks the merge.** Approved by the maintainer on 2026-12-25.
- [x] 2.12 USER: live check on the development copy: remove Elepé's access on Spotify's account page, then drop the needle or wait for the background check; every screen agrees and a key connects again. **Blocks the merge.** Passed on 2026-12-25: the rejection came 59 minutes after the start, the display and the connect screen said so, and the key connected again.
- [x] 2.13 Full checks and line count; record both.

**STOP 2.** `main` stays usable: it works as before, and every screen agrees about the session.

## Phase 3: The file helper (PR 3a)

Serves: spotify-setup "Where the Client ID is kept" (ground work). Design decision 4.

- [x] 3.1 Guard: run `cargo test -p elepe --lib preferences` and `cargo test -p elepe --test preferences` before any change and record the counts.
- [x] 3.2 RED: create `src-tauri/src/json_file.rs` with its own tests only: the two kinds of read failure, the 250 ms wait (Windows), a write through a temporary file, a kept aside name given by the caller, no temporary file left. See them fail.
- [x] 3.3 GREEN: move the read, the wait and the write from `src-tauri/src/preferences.rs` into `src-tauri/src/json_file.rs`; register it in `src-tauri/src/lib.rs`. No existing preferences test changes: `src-tauri/src/preferences/tests.rs` (read-only), `src-tauri/tests/preferences.rs` (read-only), `src-tauri/tests/log_leaks.rs` (read-only). Run on Windows and record it. Commit `refactor: share the file rules of the preferences`.
- [x] 3.4 Full checks and line count; record both.

**STOP 3a.** `main` stays usable: no behaviour changes.

## Phase 4: `spotify.json`, a shared Client ID, the pauses (PR 3b)

Serves: spotify-setup "Where the Client ID is kept", "The environment variables" (development rule), "Changing the Client ID" (pauses); spotify-auth "Configurable client ID"; app-identity; local-log (file lines). Design decisions 1, 3, 4, 15.

- [x] 4.1 RED: the type and the holder, in `crates/elepe-spotify/src/auth/client_id.rs`: `parse` trims spaces and line breaks and accepts exactly 32 hexadecimal characters; 31, 33, 40, a letter that is not hexadecimal and a space inside are refused, and empty is told apart; `Debug` shows no value. In `crates/elepe-spotify/tests/auth.rs`: a holder set while running is used by the next login and refresh; with no ID the store is not read, used or cleared (a fake store that counts calls). In `crates/elepe-spotify/src/auth/mod.rs` tests: `config_rejects_a_port_that_is_not_a_number` becomes "a bad or zero port counts as unset". See them fail.
- [x] 4.2 GREEN: create `ClientId`, `ClientIds` and the trait `ClientIdFile`; take `client_id` out of `AuthConfig`, make `from_lookup` infallible, have `from_env` give settings and ID side by side, look up the ID before the store. Update `crates/elepe-spotify/examples/login.rs`, `crates/elepe-spotify/examples/player.rs`, `crates/elepe-spotify/examples/shelf.rs`, `src-tauri/examples/side.rs` (compile only; never run `--play`). This changes callers in `src-tauri/src/lib.rs` and `src-tauri/src/auth_backend.rs`, so 4.1 to 4.4 are one commit.
- [x] 4.3 RED: the file and the rule, in `src-tauri/src/client_id.rs` with temporary folders: every row of the table of design decision 4 (missing with no log line; not JSON, cut short, not an object, kept as spotify.unreadable.json at the save; `clientId` missing or misshapen; cannot be read, at the start and at the save, file unchanged); an unknown key stays; a save answers the ID held before; a held file for under and over 250 ms (Windows); a folder or file that cannot be written leaves the old file; saved, then read by a new store. Rules: file first; then the variable only when the file gives none and it has the shape; the variable is never written; lenient port. In `src-tauri/src/config_tests.rs` or the identity tests: the file of each identity is in its local folder. In `src-tauri/tests/log_leaks.rs`: the read and the save with a planted ID, unknown key name and value: warnings with `kind` for not read, kept aside and not saved; none for a missing file; no ID, path, user name or key name. See them fail.
- [x] 4.4 GREEN: create `src-tauri/src/client_id.rs` (`ClientIdStore` implements `ClientIdFile`), read it in `src-tauri/src/lib.rs` after `storage::open` and before `spotify()`, pass the holder in `src-tauri/src/auth_backend.rs` and `src-tauri/src/commands/auth.rs` (missing ID comes from the holder). A start never fails because of this file. Commit.
- [x] 4.5 RED: the pauses. In `crates/elepe-spotify/src/http/saved_pauses.rs` and `crates/elepe-spotify/src/http/limiter.rs` tests and `crates/elepe-spotify/tests/http.rs`: `clear_pauses` forgets both waits and every pause and keeps the bucket; after a change of ID a request of each priority and kind is sent; the same ID keeps the pause; a late refusal of the old ID pauses nothing; a load that started before the change writes nothing; each owner loads once; with no ID nothing loads. See them fail.
- [x] 4.6 GREEN: `SavedPauses` takes the holder; `crates/elepe-spotify/src/http/client.rs` compares the owner at the start of every `send`; pass the holder from `src-tauri/src/auth_backend.rs`. Commit.
- [x] 4.7 Docs, no test: in `docs/development.md` note that both copies now read spotify.json first. Commit `docs: the Client ID file`.
- [x] 4.8 Full checks and line count; record both, and the Windows-only results.
- [x] 4.9 USER: start the development copy as before, with the variable: the shelf shows, and no spotify.json appears in its folder. **Blocks the merge.** Passed on 2026-12-25: the shelf showed as always and no file appeared.

**STOP 3b.** `main` stays usable: every copy reads the file first and then the variable; nothing writes the file yet.

## Phase 5: The check, the order of a change, the free port (PR 4)

Serves: spotify-setup "The check with Spotify", "A stored login is tried first", "Cancel", "A busy port", "The client secret", "Changing the Client ID". Design decisions 2, 5, 6, 8.

- [x] 5.1 RED: the check, in `crates/elepe-spotify/src/auth/check.rs` tests with wiremock: `invalid_client` gives unknown; `invalid_grant` known; 500, 429, a redirect, another code and a broken body give other; a dropped connection, a body cut short and 15 s of silence give no_answer; tokens that come back are dropped; the form holds the made-up code, a fresh verifier, the registered address, the ID and no refresh token. See them fail.
- [x] 5.2 GREEN: create `crates/elepe-spotify/src/auth/check.rs` with its own classification; `request_tokens` keeps its meaning. Nothing uses it before 5.7, so commit it with 5.5 to 5.7.
- [x] 5.3 RED: the port. In `crates/elepe-spotify/src/auth/loopback.rs` and `crates/elepe-spotify/tests/auth.rs`: replace `a_taken_port_is_reported_instead_of_hanging` with `a_taken_port_uses_another`; any bind failure falls back to port 0; the exchange sends the same address as the authorize page; only both failing is `Bind`; `two_instances_waiting_at_once_each_complete_their_own_login` with separate stores. See them fail.
- [x] 5.4 GREEN: the fallback in `crates/elepe-spotify/src/auth/loopback.rs`, with the information line. Commit.
- [x] 5.5 RED: the order of a change, in `crates/elepe-spotify/tests/auth.rs` with a fake `ClientIdFile` that records the order: a bad shape and an empty text send nothing; spaces are trimmed before the check; 40 characters are refused and their first 32 not sent; unknown saves nothing, opens nothing and keeps the login and the saved ID; no_answer the same; known and other save, then go on; one press sends one check, also for the saved ID; a press with no text saves nothing; a different saved ID clears store and memory before the browser; the same ID keeps the login; the first save keeps it; a failed save stops with no browser and the login unchanged; a failed clear leaves the new ID and the old login, answers the store error, and at the next press Spotify's rejection clears it; connected meanwhile answers connected and saves nothing; a refresh in flight stores nothing after the change; log out keeps the ID; step 4 from `NoClientId` or `ClientIdUnknown` gives `LoggedOut`. See them fail.
- [x] 5.6 RED: the stored login and cancel, in the same file: it works, so no browser; `invalid_grant` clears under the rules of "Refresh", `ended` false, then the browser; no connection, 429 and 5xx keep it and open nothing; `invalid_client` keeps it; a store failure is the Windows error; `cancel_while_checking_saves_nothing`; `cancel_while_trying_still_stores_the_replacement`, the session then answers logged out without reading the store until the next press or start, and the late task announces nothing; a second login is refused during check and try. See them fail.
- [x] 5.7 GREEN: in `crates/elepe-spotify/src/auth/mod.rs` the order of design decision 2 under `refresh_gate` and the attempt lock with no await inside, the spawned try, `held`, and the steps `checking` and `trying`; new variants in `crates/elepe-spotify/src/auth/error.rs`. Commit.
- [x] 5.8 RED: commands, codes and log. In `src-tauri/src/commands/auth/tests.rs` and `src-tauri/src/commands/error.rs` tests: `auth_login` takes an optional `clientId`; `CLIENT_ID_EMPTY`, `CLIENT_ID_SHAPE`, `CLIENT_ID_UNKNOWN`, `CLIENT_ID_NOT_SAVED`, each retryable and with no sent text in it; `cancelled.at` names the step; the argument type has no `Debug`. In `src-tauri/tests/log_leaks.rs`: a planted 32 character ID, a refused text once for shape and once by Spotify, a code; the four check answers, a cancel and a change; expect the check line with its word, the cancel line and the forgotten login line, and no planted value; the file is unchanged after a refused text. See them fail.
- [x] 5.9 GREEN: in `src-tauri/src/commands/auth.rs`, `src-tauri/src/commands/error.rs` and `src-tauri/src/auth_backend.rs`. Commit with the generated bindings.
- [x] 5.10 RED then GREEN: in `ui/src/ipc/errors.test.ts`, `ui/src/features/auth/authStore.test.ts` and `ui/src/bounds.test.ts`: each new code is in `KNOWN_CODES`, has a key on screen, and fits; Cancel during checking returns to the screen it was pressed from. Change `ui/src/ipc/errors.ts`, `ui/src/ipc/client.ts`, `ui/src/features/auth/authState.ts`, `ui/src/features/auth/AuthView.tsx`. The UI sends no `clientId` yet. Commit.
- [x] 5.11 USER: approve the new texts of PR 4: checking, unknown code, no connection, not saved, no port. All are covered by the approval of 2026-12-25 (`approved-texts.md`); only a text that differs from it needs a new word. **Blocks the merge.** Covered by the approval of the screens; no text differs. 2026-12-25.
- [x] 5.12 Full checks and line count; record both.
- [x] 5.13 USER: live checks on the development copy. With no spotify.json and the variable set to 32 zeros, Connect says Spotify does not know it and no browser opens; with the real value it goes on. Hold port 8898 with another program, connect and approve: the login completes. **Blocks the merge.** Passed on 2026-12-25, with the 32 zeros pasted in the box and not in the variable: Spotify did not know it and no browser opened. With 8898 held by another program, the login completed through another port.

**STOP 4.** `main` stays usable: the variable is still the way in, and a wrong ID is told before the browser opens.

## Phase 6: The box and the connection pages (PR 5)

Serves: spotify-setup "The box for the Client ID", "Waiting for the browser", "Every failure says what to do", "One action on each page", "No dead end", "Keyboard and screen reader", "Plain words"; app-shell. Design decisions 12, 13, 16.

- [x] 6.1 USER: approve the prototypes of the box (every state), the connection pages and the failures, at 2x, 3x and 4x in both faces, with a made-up ID. Approved by the maintainer on 2026-12-25, round 2.
- [x] 6.2 RED: create `ui/src/features/auth/setupTexts.test.ts`: every error code the connection can answer has a text that says what happened and what to do, and a key; no banned word ("PKCE", "token", "port", "loopback", "environment variable", a variable name, "playlist"), each as a whole word, in the new texts; at most two sentences on a page, without the heading; a no-break space inside each Spotify label of two words; the words of `approved-texts.md` for the box, the connection pages and the failures. See them fail. GREEN: create `ui/src/features/auth/setupTexts.ts`. Commit.
- [x] 6.3 RED: create `ui/src/features/auth/screenFor.test.ts` and `ui/src/features/auth/setupStore.test.ts`: the order of design decision 12; every combination of session, login and setup has an enabled key; every waiting state has Cancel; at most one key that acts; connected empties the store; Back returns without changing anything; the text is removed on a shape or unknown refusal and on Back, and stays offline, on a failed save and on Cancel; a second press sends nothing; "Try again" connects with one press. See them fail.
- [x] 6.4 GREEN: create `ui/src/features/auth/screenFor.ts` and `ui/src/features/auth/setupStore.ts`. Commit.
- [x] 6.5 RED: create `ui/src/features/auth/ClientIdBox.test.tsx`: starts empty even with a saved ID; two rows; 172 wide at 2x and 4x and, at 3x, 18 of the widest digit + 6 wide; no `maxlength`; spelling, capitals and autocomplete off; accessible name; paste, then Enter or the key connects; a 40 character paste is sent whole; scroll position put back to the top; nothing is called while typing. In `ui/src/features/auth/AuthView.test.tsx` and `ui/src/features/auth/AuthContainer.test.tsx`: the missing ID screen keeps its text and gains a key for a listener who has a Client ID; checking, trying, waiting and finishing each with Cancel, the second and the last with the look of checking; each failure with its key; a failure of the box takes the place of the page's text; "Set up again" opens the box, until the start page exists in 7.6; focus on each new heading; a failure announced once; Escape acts as Back and does not cancel a connection; the whole path by keyboard.
- [x] 6.6 RED: in `ui/src/App.test.tsx`, `ui/src/App.escape.test.tsx` and `ui/src/App.panels.test.tsx`: `setupStore` is made once; Settings and a hidden panel keep the page; the shelf appears after approval with nothing played. In `ui/src/App.settings.test.tsx` and `ui/src/features/window/SettingsView.test.tsx`: no screen outside the box shows the Client ID. In `ui/src/bounds.test.ts`: every state of the box, a full 32 character ID on two rows, every connection page and failure, longest texts, 2x, 3x, 4x, both faces. See 6.5 and 6.6 fail.
- [x] 6.7 GREEN: create `ui/src/features/auth/ClientIdBox.tsx`; change `ui/src/features/auth/AuthView.tsx`, `ui/src/features/auth/AuthContainer.tsx`, `ui/src/features/auth/authState.ts`, `ui/src/features/auth/auth.css`, `ui/src/features/auth/auth.css.test.ts`, `ui/src/App.tsx`. The page's gaps, the failure band and the box follow the measures of the design. "5 of 5" and the drawing arrive in 7.6 and 7.9; keep the drawing's place free. Commit 6.5 to 6.7.
- [x] 6.8 Check `ui/src/features/window/screenFocus.ts` (read-only) handles the text area, with a test in `ui/src/features/auth/ClientIdBox.test.tsx`.
- [x] 6.9 Compare each page with the approved prototype at 2x, 3x and 4x in both faces, except the drawing and "5 of 5", and record the comparison.
- [x] 6.10 Full checks and line count; record both.
- [x] 6.11 USER: on the development copy with no variable: paste the Client ID with Ctrl and V, connect, cancel once, then approve. The shelf shows. **Blocks the merge.** Passed on 2026-12-25: a stored login connected with no browser; after a log out, one cancel came back with no error and the next approval showed the shelf.

**STOP 5.** `main` stays usable: an ID can be pasted; the variable still works; the missing ID screen still names it.

## Phase 7: The guide, Copy and Open (PR 6a)

Serves: spotify-setup "The guide", "One action on each page", "The drawing on each step", "Copy keys", "Keys that open Spotify's page" (step 1). Design decisions 12, 14, 16, 17.

- [ ] 7.1 USER, first task of this PR: live check of the clipboard. An agent prepares a throwaway change that calls `navigator.clipboard.writeText` on a key press; the maintainer runs it in the development copy and in a release build (in the second Windows test account) and pastes the result. The change is not committed. If the write fails, use the fallback of design decision 14 (one command per fixed text, about 80 to 120 lines more, with names added to `src-tauri/build.rs` and the permissions): update this file first. **Blocks 7.4.** The development copy passed on 2026-12-25 with the real Copy key. The release build is still to be seen, in the second Windows account, with the hand checks before 1.1.0.
- [x] 7.2 RED: Open. In `src-tauri/src/commands/auth/tests.rs` or a test in the new `src-tauri/src/commands/spotify_pages.rs`: `spotify_dashboard_open` takes no argument and opens exactly https://developer.spotify.com/dashboard through the `SystemBrowser` port; a refusal answers `BROWSER_UNAVAILABLE`. In `src-tauri/src/config_tests.rs`: the command list is exact and no `opener:` permission exists. See them fail.
- [x] 7.3 GREEN: create `src-tauri/src/commands/spotify_pages.rs`; register it in `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src-tauri/src/commands/mod.rs` and add the call in `ui/src/ipc/client.ts` with its test in `ui/src/ipc/client.test.ts`. Commit.
- [x] 7.4 RED then GREEN: create `ui/src/features/auth/clipboard.test.ts`, then `ui/src/features/auth/clipboard.ts`: writes exactly the text given; a refused or missing clipboard is an ordinary "not copied" result. Commit.
- [x] 7.5 RED: create `ui/src/features/auth/GuideView.test.tsx` and extend `ui/src/features/auth/screenFor.test.ts` and `ui/src/features/auth/setupTexts.test.ts`: the start page and steps 1 to 5 with the words of `approved-texts.md` and the keys of the spec table; forward and Back; "I have a Client ID" opens step 5 and Back returns to the start; step 2 writes "Elepe" and no other text does; no name with "Spotify"; no page asks to choose an API or for the secret; at most two sentences and one key that acts on a page, except the browser failure; Copy puts exactly the shown text on the clipboard as one line (the registered address; Spotify's page when the browser fails) and says so; a refusal puts "Not copied" in the place of the page's text, the shown text is selectable and every key still works; no key copies the Client ID; "Open the page" stays on step 1; a browser that does not open puts its failure in the place of the text and shows Spotify's page with Copy and "Try again", which opens again; leaving the page clears it; "3 of 5" beside the heading and "Step 3 of 5" heard once; no number on the box opened from Settings; "Copied" announced once. See them fail.
- [x] 7.6 GREEN: create `ui/src/features/auth/GuideView.tsx`; extend `ui/src/features/auth/setupTexts.ts` (Spotify's labels as named constants, and a comment that says why "Elepe" has no accent), `ui/src/features/auth/setupStore.ts`, `ui/src/features/auth/screenFor.ts`, `ui/src/features/auth/AuthContainer.tsx`, `ui/src/features/auth/auth.css`. The guide takes the place of the missing ID screen, "Set up again" opens the start page, and the variable is no longer named in any UI text. Commit.
- [x] 7.7 RED then GREEN: in `ui/src/App.test.tsx` a first start shows the start page in place of the shelf, with nothing played and no browser; going to another window and back keeps step 4. In `ui/src/bounds.test.ts` every guide page with "Copied", "Not copied" and the step 1 failure. Commit.
- [x] 7.8 Docs, no test: in the contrast table of `design/brief/brand.md` add `sage` on `ink`, 5.5, for dimmed words on a dark ground. Commit it with 7.9.
- [x] 7.9 RED then GREEN: create `ui/src/features/auth/SpotifySketch.test.tsx`, then `ui/src/features/auth/SpotifySketch.tsx`: each step lights and names its part, with the labels of `setupTexts.ts`; "Client secret" is dimmed; the drawing is hidden from a screen reader and has no key; it is on every step, on the box opened from Settings, on each failure of the box and on step 3 with "Not copied"; not on the browser failure of step 1. In `ui/src/bounds.test.ts`: 172 x 66 and 5 above the bottom keys on every page that has it, and its words fit; the tightest are step 3 with "Not copied" and the box with an unknown code. Take the place of each box from `Sketch.tsx` of the prototype. Commit.
- [x] 7.10 Compare each page, the box with its drawing included, with the approved prototype at 2x, 3x and 4x in both faces and record it.
- [x] 7.11 Check every Spotify label in `ui/src/features/auth/setupTexts.ts` (read-only) against a screenshot and record it. Checked on 2026-12-25 against the screenshots of the maintainer: "Create app", "App name", "App description", "Redirect URI", "Add", "Save", "Client ID", "Client secret" and "Edit" are the words of Spotify. The box to tick and "Save" were drawn in one row; the drawing now has them as Spotify does.
- [x] 7.12 Full checks and line count; record both.
- [x] 7.13 USER: on the development copy: walk the five steps, use Copy in step 3 and paste into a text editor, open Spotify's page. **Blocks the merge.** Passed on 2026-12-25. The maintainer found the drawing of step 4 wrong, and approved the new one.

**STOP 6a.** `main` stays usable: the first run has its guide; the variable still works; the waiting page has Cancel and no help key yet.

## Phase 8: Help, then the variable rule (PR 6b)

Waits for one screenshot. Serves: spotify-setup "Help when Spotify shows an error", "Keys that open Spotify's page" (help), "Plain words", "The environment variables", "An existing listener". The rule change is the last code commit.

- [x] 8.1 USER: screenshots of the page that edits an app, and approval of the first help text. Done on 2026-12-25: the key is "Edit", and the text is "Open your app there and press "Edit". Add this address and save." The rest of the two help texts is covered by the approval of the same day (`approved-texts.md`).
- [x] 8.2 RED: create `ui/src/features/auth/HelpView.test.tsx`: the waiting page gains "Spotify shows an error", which cancels and then shows help 1; both pages have the words of `approved-texts.md`, "1 of 2" and "2 of 2" beside the heading, heard once; help 1 has the registered address (8898 even when another port is in use), Copy, "Open the page", "Try again", Back and Next; Next opens help 2, whose Back returns to help 1; Back on help 1 leads to the connect screen and starts nothing; "Try again" on both connects; "Not copied" takes the place of the text; a browser that does not open shows Spotify's page with Copy and one "Try again", which opens again, and the registered address is back once the page opens or the listener returns. Extend `ui/src/features/auth/screenFor.test.ts`: only help 1 and the browser failure of step 1 have more than one key that acts. Bounds in `ui/src/bounds.test.ts`. See them fail.
- [x] 8.3 GREEN: create `ui/src/features/auth/HelpView.tsx`; extend `ui/src/features/auth/setupTexts.ts`, `ui/src/features/auth/screenFor.ts`, `ui/src/features/auth/setupStore.ts`. It uses the open command of 7.3. Commit.
- [x] 8.4 Docs, no test: the short guide in `README.md`. Commit `docs: connect without a variable`.
- [x] 8.5 RED: the rule, last. In `src-tauri/src/client_id.rs` tests: a release identity never calls the lookup for either variable, set, unset or wrong; with no file it has no ID and a login tries 8898; a development identity keeps the rule of 4.3, including a text in the port variable. In `src-tauri/tests/log_leaks.rs`: the warning for a port variable that is not a port, development only. A copy with a stored login and no ID reads nothing from the store and changes no database or preferences. The first save keeps that login, tries it and opens no browser, and a saved pause still holds (`crates/elepe-spotify/tests/auth.rs` or `crates/elepe-spotify/tests/http.rs`). In `src-tauri/src/commands/auth/tests.rs`, `src-tauri/src/commands/error.rs` tests, `crates/elepe-spotify/tests/auth.rs`, `ui/src/features/auth/setupTexts.test.ts`, `ui/src/features/auth/AuthView.test.tsx`, `ui/src/features/auth/AuthContainer.test.tsx` and `ui/src/bounds.test.ts`: the banned word test now covers every text a release copy can show, Rust messages included. See them fail.
- [x] 8.6 GREEN: the rule in `src-tauri/src/client_id.rs` from `Identity`, wired in `src-tauri/src/lib.rs`; rewrite the messages in `src-tauri/src/commands/error.rs` and `crates/elepe-spotify/src/auth/error.rs` that name a variable, "port" or "token". The adapter never reads the environment by itself in the app. Commit `feat: release copies no longer read the Spotify variables`, with `docs/development.md` in the same commit.
- [x] 8.7 Compare the help pages with the prototype and record it.
- [x] 8.8 Full checks and line count; record both.
- [x] 8.9 USER: upgrade of your own release copy. **First back up** its data folder (database and preferences). Keep the variable set: do not remove it until 1.1.0 has been used for a while. Build and start the new release copy: the start page shows. Press "I have a Client ID", paste the same one, Connect: the shelf and history are back, preferences unchanged, no browser. **Blocks the merge.** Passed on 2026-12-25, after a backup equal to the source. The start page showed with the variable set, the same Client ID brought back the shelf, no listen was lost, and the next start went straight to the shelf. The browser did open once, because the access had been removed at Spotify for 2.12. The refresh after that login took 55 seconds and the ones after it about 4, with the saved shelf on show meanwhile. That wait is not part of this change.
- [x] 8.10 USER: on the development copy, press "Spotify shows an error" from a real wait and open Spotify's page from the first help page. **Blocks the merge.** Passed on 2026-12-25.

**STOP 6b.** `main` stays usable: the first run is complete. A release copy takes its Client ID only from the app.

## Phase 9: The row in Settings and the docs (PR 7)

Serves: app-shell "Spotify Client ID row in Settings".

- [x] 9.1 USER: approve the prototype of Settings with the row, without its line and with each of its two lines, and the words. All are in the round approved on 2026-12-25 and in `approved-texts.md`; only a difference from them needs a new word. **Blocks the start of 9.2.** Covered by the approval of the screens: the 30 comparisons are equal. 2026-12-25.
- [x] 9.2 RED: in `ui/src/features/window/SettingsView.test.tsx`, `ui/src/features/window/settingsLayout.test.ts`, `ui/src/App.settings.test.tsx` and `ui/src/bounds.test.ts`: the row is in every state of the panel and works by keyboard; not connected with no record and no connection closes Settings and opens the empty box with the words of `box-from-settings` and focus on its heading; leaving it changes nothing; connected keeps the panel and says to log out first; record on and not connected says to put the record back first; a connection under way closes Settings and shows it, still waiting; no playback change; no ID shown; the line has a kept place and a polite status; the panel fits with and without the line at 2x, 3x, 4x in both faces. See them fail.
- [x] 9.3 GREEN: `ui/src/features/window/SettingsView.tsx`, `ui/src/features/window/TopBarContainer.tsx`, `ui/src/features/window/settingsLayout.ts`, `ui/src/features/window/settings.css`, `ui/src/features/auth/setupStore.ts`, `ui/src/features/auth/setupTexts.ts`. Commit.
- [x] 9.4 Update `README.md`, `docs/development.md` and `CHANGELOG.md`: the guide, the variables (development copy only), spotify.json and spotify.unreadable.json, what an upgrade from 1.0.0 does, and that a login ends every six months. No "playlist". Commit `docs: the setup guide`.
- [x] 9.5 Run `pnpm -C ui test`, then compare the row with the prototype and record it.
- [x] 9.6 Full checks and line count; record both. Check every row of the coverage table against its test.
- [x] 9.7 USER: approve the changelog lines and try the row connected and logged out. **Blocks the merge.** Approved by the maintainer on 2026-12-25; the row was tried connected on both copies. No evidence was found in the record (this file and `apply-progress.md`) that the row was pressed while logged out: no live check there mentions it.

**STOP 7.** `main` is finished for this step.

## Phase 10: Before 1.1.0 (the maintainer)

- [ ] 10.1 USER: Narrator on the development copy: a step number, a failure and "Copied" are each read once, and the path to the box works by keyboard.
- [ ] 10.2 USER: R8. One person who does not program goes from a first start to the shelf with only what Elepé shows. Or decide to skip it and record that.
- [ ] 10.3 USER, optional: say only yes or no whether the client secret also has 32 letters and numbers. Never send the secret.
- [ ] 10.4 USER, optional: one login with a second account that is not on the app's list, to see what Spotify answers. Its own message is not part of this change.

## Spec coverage

Every row was checked against tests by name on 2026-12-25 (task 9.6); the names are in `apply-progress.md`.

"Existing" means a test already in the repository that must stay green. "USER" means only a person can prove the last part.

### spotify-setup

| Scenario | Proof |
|---|---|
| A first start | 7.7, 8.5 |
| Through the steps | 7.5; USER 7.13 |
| The name to type | 7.5 |
| A listener who has a Client ID | 6.5, 7.5 |
| Going to the browser and back | 7.7; USER 7.13 |
| One key that acts | 6.3, 7.5, 8.2 |
| Short texts | 6.2, 7.5, 8.2 |
| The place to act | 7.9, 7.10 |
| Hidden from a screen reader | 7.9 |
| The drawing stays with a failure | 7.9 |
| The words are audited | 6.2, 7.5, 8.5 |
| The address is copied | 7.4, 7.5; USER 7.1, 7.13 |
| The clipboard refuses | 7.4, 7.5, 8.2 |
| Another copy runs on another port | 8.2 |
| Step 1 opens Spotify's page | 7.2, 7.5; USER 7.13 |
| The browser does not open in step 1 | 7.5 |
| The browser does not open from the help page | 8.2 |
| An empty box | 4.1, 5.5, 5.8, 6.5 |
| Not the accepted shape | 4.1, 5.5, 6.3 |
| Spaces around the text | 4.1, 5.5 |
| A long paste is not cut | 5.5, 6.5 |
| A whole Client ID on two rows | 6.6 (computed bounds); 6.9 |
| The secret is pasted by mistake | 5.5, 5.8, 6.3 |
| An unknown Client ID | 5.1, 5.5; USER 5.13 |
| A known Client ID | 5.5; USER 5.13 |
| Offline | 5.5, 6.3 |
| An answer nobody expects | 5.1, 5.5 |
| No answer in time | 5.1 |
| One check for one press | 5.5, 6.5 |
| The stored login works | 5.6, 8.5; USER 8.9 |
| The stored login belongs to another app | 5.6 |
| The network drops after the check | 5.6 |
| Approval | 1.1, 6.6; USER 6.11 |
| Just under ten minutes | 1.1 |
| Ten minutes pass | 1.1, 1.7 |
| A second press | 1.3, 5.6, 6.3 |
| The app is closed while waiting | 4.3, 5.5 |
| Cancel while checking | 5.6, 6.3 |
| Cancel while the stored login is tried | 5.6 |
| Cancel while waiting | 1.3, 1.7 |
| Cancel while the login is finishing | 1.3 |
| A late answer meets a new connection | 1.3, 1.7 |
| Connect right after Cancel | 1.3 |
| A tab left from an earlier try | 1.1 |
| Reload of the browser page | 1.1; USER 1.10 |
| A new connection right after | 1.1 |
| Port 8898 is held by another program | 5.3 (on a free test port); USER 5.13 |
| Two copies connect at once | 5.3 (two instances in one process); separate entries existing |
| No port can be opened | 5.3, 5.10, 6.2 |
| A wrong address | 8.2; USER 8.10 |
| Between the help pages | 8.2 |
| Every error has a next step | 6.2, 6.3 |
| Try again tries | 1.7, 6.3 |
| Access refused | Existing (`denying_consent_leaves_the_app_logged_out_and_login_can_be_retried`), 6.5 |
| The login cannot be kept | Existing (`a_login_that_cannot_be_saved_writes_an_error_with_no_token`), 6.2, 6.5 |
| The saved Client ID is no longer known | 2.2, 2.7, 5.6, 7.6 |
| Every state has a key | 6.3, 6.5, 8.2 |
| Bounds of every page and failure | 6.6, 7.7, 7.9, 8.2 |
| Focus and step number | 7.5; USER 10.1 |
| Announcements | 6.5, 7.5; USER 10.1 |
| The whole path by keyboard | 6.5; USER 10.1 |
| Saved and read back | 4.3 |
| An unknown key is kept | 4.3 |
| No file | 4.3 |
| A broken file | 4.3, 7.7 |
| A file held for a moment | 3.2, 4.3 (Windows) |
| A file that cannot be read | 4.3, 5.5 |
| A file that is not writable | 4.3, 5.5 |
| A release copy ignores both variables | 8.5; USER 8.9 |
| A development copy with only the variable | 4.3; USER 4.9 |
| The file wins over the variable | 4.3 |
| A bad port variable | 4.1, 4.3 |
| A different Client ID | 5.5 |
| The same Client ID again | 5.5 |
| A refused Client ID changes nothing | 5.5 |
| Pauses follow the Client ID | 4.5 |
| A pause stays with the same Client ID | 4.5 |
| Log out keeps the Client ID | 5.5 |
| The first start after the update | 8.5; USER 8.9 |
| Back on the shelf with one paste | 8.5; USER 8.9 |
| The Client ID is not on show | 6.6, 9.2 |

### spotify-auth

| Scenario | Proof |
|---|---|
| Successful login | Existing |
| State mismatch | 1.1 |
| User denies | Existing |
| Cancelled login | 1.3, 1.5 |
| No answer | 1.1 |
| Missing client ID | 4.1, 8.5 |
| A client ID entered while running | 4.1, 5.5 |
| Revoked | Existing |
| A newer token is stored | Existing, 2.2 |
| The newer token is rejected too | Existing |
| The newer token meets a network error | Existing |
| A temporary failure keeps the login | Existing |
| An old refresh and a new login, rejected | Existing, 2.2 |
| An old refresh and a new login, accepted | Existing |
| An unknown client ID keeps the login | 2.2 |
| The background check finds the rejection | 2.1, 2.7; USER 2.12 |
| Found twice | 2.2, 2.4 |

### app-shell

| Scenario | Proof |
|---|---|
| The login ends on the shelf | 2.7; USER 2.12 |
| The login had ended at start | 2.2, 2.7 |
| Never connected | 2.2, 2.7, 4.3 |
| Connect again | 2.7 |
| During a side | 2.8 |
| Needle up | 2.8 |
| Put the record back | 2.8 |
| An unknown Client ID with a record on | 2.8, 7.6 |
| Logged out by hand with a record on | 2.8 |
| Change while not connected | 9.2 |
| Connected | 9.2 |
| A record is on and not connected | 9.2 |
| A connection is under way | 9.2 |
| The panel fits | 9.2 |

### local-log

| Scenario | Proof |
|---|---|
| A database that cannot be opened | Existing |
| A reply that cannot be read | Existing |
| A request that names an album | Existing |
| A failed login | Existing, 1.5 |
| A refused text | 5.8 |
| Clean log | 1.5, 2.4, 4.3, 5.8 |
| A leak is caught | Existing |
| Start and exit | Existing |
| Login, logout and lost login | Existing |
| A failed command | Existing |
| A token that cannot be saved | Existing |
| A database failure names its case | Existing |
| A schema change is recorded | Existing |
| Preferences that are not read | Existing, 3.3 |
| A saved choice that is not understood | Existing |
| A broken file kept aside | Existing, 3.3 |
| Preferences that are not saved | Existing, 3.3 |
| Nothing from the file reaches the log | Existing, 3.3 |
| Normal differences between versions | Existing |
| A check and a cancel | 5.8 |
| A Client ID file that fails | 4.3 |

### turntable-playback

| Scenario | Proof |
|---|---|
| The connection is lost while a pause is owed | 2.8 |
| Every other scenario of "A pause that does not arrive" | Existing |

### app-identity

| Scenario | Proof |
|---|---|
| Database and preferences share the folder | Existing, 4.3 (Client ID file) |
| Nothing in the roaming folder | USER 8.9 (look at %APPDATA% after it) |
| Two identities differ | Existing |
| Development run opens its own folder | Existing, 4.3; USER 4.9 |
| A release build made locally is a release copy | Existing |
| Development copy starts empty | Existing, 4.3 |

## Threat matrix

| Boundary | RED tests | Production |
|---|---|---|
| Opening the browser | 7.2: no argument, exact https address, no `opener:` permission | 7.3 |
| Requests on the loopback port | 1.1: wrong, missing and repeated `state`, silent connection, oversized head, another path | 1.2 |
| How long the port is held | 1.1, 1.3: free after 60 s, cancel, timeout, new login, log out | 1.2, 1.4 |
| The client secret pasted by mistake | 5.5, 5.8: planted text, file unchanged, never logged or repeated; 6.3: removed from the box | 5.7, 5.9, 6.4 |
| The user's file | 3.2, 4.3: every row of design decision 4 | 3.3, 4.4 |
| Values in the log | 1.5, 4.3, 5.8 | 1.6, 4.4, 5.9 |
| Documentation-like paths, git, commit, push, PR commands | N/A in the design | None |

## Scenarios and MUSTs without full automated proof

- The real clipboard write in the window (7.1, 7.13) and the real opening of Spotify's page (7.13, 8.10). Tests use fakes.
- Spotify's real answers to the check, and a real login on another port (5.13). Tests use wiremock.
- The reload in a real browser (1.10).
- Narrator reads each announcement once (10.1). Tests check roles and regions only.
- Fitting and looking like the prototype: bounds tests compute from font tables; the eye check is 6.9, 7.10, 8.7, 9.5.
- Nothing in the roaming folder, and the upgrade of a real release copy (8.9).
- Two copies at once is proven with two instances in one process, not two programs.
- Windows-only file waits are proven on Windows only (the CI `windows` job runs them).
- R8 (10.2).

## Points where the specs and the design differ

The tasks follow the choice written here. The maintainer may change it.

1. **Pause message with a record on.** turntable-playback "A pause that does not arrive" says its two rows show with a record on or without one, and that a missing login is said. Design decision 11 puts the session rows above everything while a record is on. **Settled:** the turntable-playback delta now says so. Tasks follow the design and the app-shell scenario "During a side"; the pause rows show once the record is back.
2. **Help page keys.** The first help page and the browser failure of step 1 have more than one key that acts. **Settled:** the approved screens have them, and spotify-setup "One action on each page" names those two pages and their keys as the only exceptions (7.5, 8.2).
3. **Kept aside warning.** local-log asks for the kind of failure on every Client ID file warning; the design's log table gives none for "kept aside" and no line of its own for "not understood" at start. Tasks follow the spec (4.3).
4. **The page after log out.** spotify-setup keeps the browser page for 60 seconds unless a new connection starts or is cancelled; the design also stops it on log out. Tasks follow the design (1.1). **Settled:** the spec now names log out.
5. **A failed clear.** Design decision 2 says the next press heals it "the same", but the file then already holds the new ID, so the rule does not clear. Healing comes from Spotify rejecting the old login (5.5). **Settled:** the design now says so.
6. **Shelf errors.** spotify-setup asks that a general shelf error says what to do; the design's file list has no task for it. Placed in 2.10.
7. **A browser that does not open from the first help page.** **Settled:** the spec and the design ask for the same words and keys as in step 1. The approved pictures show step 1 only, so the maintainer sees this state in the comparison of 8.7.
8. **Forgetting the login.** The proposal puts it in slice 3; the design puts the order of a change in slice 4. Tasks follow the design (Phase 5).
