# Apply progress: client-id-setup

## Phase 1: The wait (PR 1), split at the planned point

Phase 1 is delivered in slices. **1a (tasks 1.1 and 1.2), 1b (1.3 and 1.4) and 1c (1.5 to 1.8 and 1.11) are committed.** Only the USER tasks 1.9 and 1.10 are open. See "Slice 1c" at the end.

Why the splits: 1a alone is 606 authored lines (508 added, 98 deleted), counted from `01250e1` outside `openspec/`, `Cargo.lock` and generated files. 1b reached 544, and the command and the screen could not fit in the same 800, so they are slice 1c, on the branch `feat/client-id-cancel-key` from `d5a4015`.

| Task | State |
|---|---|
| 1.1, 1.2 | Done, commit `475e134` |
| 1.3, 1.4 | Done, commit `364e0b5` |
| 1.5, 1.6 | Done, commit `5a292b5` |
| 1.7, 1.8 | Done, commit `d45fdd4` (page in the browser: `11aca09`) |
| 1.9, 1.10 | USER, not ticked |
| 1.11 | Done, checks at `d45fdd4` |

Mode: strict TDD. Delivery: ask-on-risk, stacked to main, 800 lines per PR.

### Baseline before any change

`cargo test -p elepe-spotify --all-features --locked` passed: 62 unit tests (1 ignored), 43 in `tests/auth.rs`.

### TDD cycle evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 1.1 and 1.2, `loopback.rs` | New signature stubbed with the old behaviour (`state` unused, `PageTask` empty). 64 passed, 8 failed: page text, another `state`, missing `state`, error with no `state`, reload, repeated answer, stopped page, port closed after 60 s | 72 passed, 1 ignored | The wrong `state` warning moved into the wait; `fmt` and clippy clean |
| 1.1 and 1.2, `tests/auth.rs` | 44 passed, 4 failed: other `state` then right answer, reload does not exchange twice, log out closes the page, answer after 9 min 59 s | 48 passed | Sleeping polls replaced by a signal in the new tests |

Guards that already passed at RED: silent connection, head over 8 KB, another path gets 404, error with the right `state`, port released when the wait is dropped, short limit, a new login on the same port, ten minutes with no answer.

Threat matrix (1a part): requests on the loopback port, and how long the port is held (60 s, stop, log out, new login). Cancel and its port rules belong to 1b.

### Work unit evidence (1a)

| Evidence | Result |
|---|---|
| Focused test | `cargo test -p elepe-spotify --all-features --locked`: all pass; the unit and auth targets repeated five more times with no failure |
| Runtime harness | Real loopback sockets in the tests above. The live reload in a browser is USER 1.10 |
| Rollback boundary | Revert commit `475e134`; nothing stored changes |

### Checks (slice 1a, at `475e134`)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1421 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone) | 199 files, 4909 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui notices:check` (a `Cargo.toml` changed) | Pass |
| `tokens:check`, `art:check` | Not run: no token or art changed |
| Line count | 606 (508 added, 98 deleted) |

### Choices and deviations

- `AuthError::StateMismatch` is removed: another `state` is now ignored, so nothing could produce it.
- "A head over 8 KB" is tested as a request line that does not end within 8 KB. Headers after a normal request line are not limited, as before, so large cookies of other local pages cannot block a login.
- The page task reads the request line and throws it away before it answers, because closing a socket with unread data resets it. It answers every path with the page.
- `log_out_closes_the_page` also covers the port being free when `logout` returns.

### Known limit of 1a without 1b

The wait now lasts ten minutes and there is still no Cancel. A wrong Client ID traps the listener for longer than before until 1b is merged.

### Listener text of 1a, for approval in 1.9

Page in the browser: "Spotify has answered. You can close this page and go back to Elepé."

## Slice 1b: Cancel (stopped at the line limit)

Base of the count: `4fec6f6`, the last commit before this slice.

| Content | Authored lines | Branch total |
|---|---|---|
| Committed: 1.3 and 1.4, `364e0b5` | 544 (530 added, 14 deleted) | 544 |
| Uncommitted: 1.5, 1.6 and the UI following the new answer of `auth_login` | 302 (249 added, 53 deleted) | 846 |
| Estimate for 1.7 and 1.8 | about 250 [assumption] | about 1,100 |

**Settled: a third slice (1c).** The question was: accept a size exception for one PR, or make the uncommitted work and 1.7, 1.8 a third slice stacked on `364e0b5` (about 550 lines).

With `364e0b5` alone, `SpotifyAuth::cancel` exists and nothing calls it, so a wrong Client ID still holds the listener for ten minutes. With the uncommitted work the command exists and the screen still has no Cancel key.

### TDD cycle evidence (1b)

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 1.3, `tests/auth.rs`, with `cancel()` stubbed to do nothing | 50 passed, 6 failed: cancel while waiting, while finishing, against a save, late answer, late token, new login right after. Guards that already passed: cancel with nothing under way, second login refused | 56 passed | None |
| 1.4, `attempt.rs` unit tests | Build failure: `Attempt` and `Running` missing | 76 unit passed, 1 ignored (4 new) | `cargo fmt`; clippy clean |
| 1.5, command list (`config_tests.rs`) | 37 passed, 1 failed: `allow-auth-login-cancel` missing | Passes | None |
| 1.5, commands and `log_leaks.rs` | Build failure: `LoginAnswer`, `CancelledAt`, `cancel_login` and the trait method missing | `cargo test -p elepe` all pass | None |
| 1.6, UI auth tests with the new answer | 51 passed, 6 failed | 57 passed | One mock in `App.test.tsx` updated after the full run |

Threat matrix (1b part): the port is free when cancel answers, while waiting and while the page is served (1.3); one information line for a cancel and no planted value (1.5).

### Work unit evidence (1b, committed part)

| Evidence | Result |
|---|---|
| Focused test | `cargo test -p elepe-spotify --all-features --locked`: all pass; the unit and auth targets repeated five more times with no failure |
| Runtime harness | Real loopback sockets and a held token endpoint. The live cancel is USER 1.10, after the screen exists |
| Rollback boundary | Revert `364e0b5`; nothing stored changes |

### Checks

At `364e0b5`, before committing it: `cargo fmt --all --check` pass, clippy pass, `cargo test --workspace --all-features --locked` 1433 passed, 0 failed, 3 ignored.

On the worktree with the uncommitted work:

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1438 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone) | 199 files, 4910 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui notices:check` (a `Cargo.toml` changed) | Pass |
| `tokens:check`, `art:check` | Not run: no token or art changed |

### Choices

- `AuthError::Cancelled` carries the step (`LoginStep`), with `waiting` and `finishing` only; `checking` and `trying` arrive in phase 5.
- The last step (`Running::finish`) ends the attempt when it works, so a cancel that arrives during the save waits for it and then does nothing, and the page stays for a reload. Phase 5 needs a second method for the step that counts, which does not end the attempt.
- The adapter tests need `rt-multi-thread` (dev only) to block a save on its own thread; `macros` is now a normal dependency feature for `select!`.
- The cancel line is written by the command (`commands/auth.rs`), where the cancel becomes an answer.
- No listener text is new or changed in 1b. Those of 1c are listed below.

## Slice 1c: the command and the screen

Branch `feat/client-id-cancel-key`, base of the count `d5a4015`.

### TDD cycle evidence (1c)

The RED and GREEN of 1.5 and 1.6 are in the table of 1b above (written then, reviewed and run again before the commit).

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 1.1 follow up, page in the browser (new words) | `loopback` tests: 13 passed, 1 failed, the old words were served | `elepe-spotify` all pass | `cargo fmt` |
| 1.7 and 1.8, Rust texts | `commands::error`: 14 passed, 1 failed, the old timeout message | 15 passed | None |
| 1.7 and 1.8, UI | `src/features/auth`, `client.test.ts`, `bounds.test.ts`: 32 failed, 280 passed (missing `cancel`, `retry`, the Cancel key, the new words, the panel height). One of the 32 failed only because the fake gained a `cancel` counter | The same files with `ipc`, `App*`, top bar and CSS tests: 598 passed | None |

Guard that already passed at RED: the shelf and history bounds with the new long messages.

### Work unit evidence (1c)

| Evidence | Result |
|---|---|
| Focused test | `pnpm -C ui exec vitest run src/features/auth src/ipc src/bounds.test.ts src/App src/features/window/TopBarContainer.test.tsx` plus the CSS tests: 20 files, 598 passed. `cargo test -p elepe --lib commands::error`: 15 passed |
| Runtime harness | Headless Chrome on the Vite dev server with a fake backend (copy of `elepe-work/panels/tour`): waiting screen at 2x, 3x, 4x in both faces, nothing scrolls, focus on the heading, Cancel leads to the connect key. Picture of 2x in `elepe-aside/client-id-prototypes/waiting-1c.png`. The live cancel is USER 1.10 |
| Rollback boundary | Revert `d45fdd4`, `11aca09`, `5a292b5`; nothing stored changes |

### Checks (at `d45fdd4`, task 1.11)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1439 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 199 files, 4938 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui notices:check` | Pass |
| `tokens:check`, `art:check` | Not run: no token or art changed |
| Line count of 1c | 782 (689 added, 93 deleted), limit 800 |
| Line count of the whole phase from `01250e1` | 1922, over its three slices |

### Choices and deviations (1c)

- The store remembers what failed and has `retry()`; `authState.ts` did not need a change.
- After Cancel the screen changes when the cancel command answers, so the port is free by then. It asks for the status only after `LOGIN_IN_PROGRESS`.
- A "connected" answer is shown even when it arrives after a cancel: the backend had already kept the login.
- If the cancel command itself is refused, the waiting screen stays and Cancel can be pressed again.
- The waiting block takes the height of the panel from the view (`--panel-h`), as the open sleeve does.

### Listener texts of 1c, for approval in 1.9

| Where | Text |
|---|---|
| Waiting screen | Heading "Waiting for you", text "Approve Elepé in your browser, then come back.", key "Cancel" |
| Ten minutes | "Ten minutes passed. Try again when you are ready." |
| No port | "Elepé could not get ready. Restart your computer and try again." |
| Page in the browser | "You can close this page and go back to Elepé." (replaces the one of 1a above) |

The two messages still show under the existing heading "Spotify problem" with "Try again". `approved-texts.md` (not written by this slice) still has the old sentence of the page in the browser.

### Known limits (1c)

- A Cancel that reached the backend before the login had begun would do nothing there. The next press would answer `LOGIN_IN_PROGRESS`, which leaves the waiting screen with a working Cancel.
- After `LOGIN_IN_PROGRESS` the screen does not change by itself when that other login ends. The one sender of phase 2 closes this.

## Phase 2a: one truth about the session (tasks 2.1 to 2.6)

Branch `feat/client-id-session`, base of the count `41d0519`. Strict TDD. 2b (2.7 to 2.10) is not started.

### Over the limit: three PRs, split at commits

2a is 1,732 authored lines (1,523 added, 209 deleted). It was split after writing into five commits, each green, so it can go as three stacked PRs of at most 800:

| PR | Commits | Lines | `main` after it |
|---|---|---|---|
| 2a-i | `5ccc410` (value), `081532b` (poller) | 492 | As before. The poller is quiet with no ID and polls as soon as a login connects |
| 2a-ii | `147d294` (one listener), `a65c0f4` (snapshot shape, revisions) | 762 | As before. The commands still send the event |
| 2a-iii | `5dc032c` (one sender) | 512 | Every screen agrees |

Per commit: 355, 137, 236, 540, 512. So 2.3's "2.1 to 2.5 are one commit" was not followed: the test of 2.1 is committed with the sender that makes it pass, and no commit holds a failing test.

### TDD cycle evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 2.1 | `tests/session_events.rs`, against the API of `41d0519`: failed, "no window was told". **This reproduces the fault that until now had only been read** | Passes once the sender is started (`5dc032c`) | None |
| 2.2, 2.3 | `tests/auth.rs`, with `changes()` that nothing wrote: 54 passed, 11 failed (9 new cases, 2 extended guards of the old refresh) | 65 passed. Unit 76, 1 ignored | `fmt`, clippy clean |
| 2.4, 2.5 | Build failure, the missing names: `changes`, `AuthState`, `tell`, `revision` (18 errors) | elepe lib 648, `session_events` 1 | Three lint fixes |
| 2.6 | 19 failed, 173 passed in the auth, ipc, shelf and App files | 501 passed in those and the window files; whole suite below | Store compares what is seen only |

Guards that already passed at RED: `a_login_that_is_only_unreachable_changes_nothing`, the newer token tests' old assertions, "does not load again when the session is first found to be connected", the pass-through case of `events.test.ts`.

Two faults of the first GREEN of 2.6 were caught by existing tests: a snapshot without `login` read as under way, and the first snapshot heard did not count as newer.

### Requests to Spotify

A throwaway test (not committed) counted the requests to a fake Spotify on an export of `41d0519` and on the finished tree. Both gave, in all four runs, `token=2 me=1 recently=1` (one of the two token requests is the harness's own client): start; start with the account name refused; connect, watched 62 s; the same with the name refused. So start, connect and poll send what they sent. The poll after a connect now goes at once instead of within a minute. The shelf loads once per new session (`App.test.tsx`, `ShelfContainer.test.tsx`).

### Work unit evidence

| Evidence | Result |
|---|---|
| Focused test | `cargo test --workspace --all-features --locked` and `pnpm -C ui test`, below |
| Runtime harness | Real loopback sockets, a fake Spotify (wiremock), a mock Tauri app for the event. The live check is USER 2.12, which needs 2b for the words |
| Rollback boundary | Revert `5dc032c`, `a65c0f4`, `147d294`, `081532b`, `5ccc410`, newest first. Nothing stored changes |

### Checks

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1457 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone) | 199 files, 4959 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |

Between the commits: `5ccc410`, checked from a clean export, passed clippy and 1448 tests; `081532b` passed clippy and 1450 tests; `147d294` passed the UI suite (4950, 4 skipped), lint and typecheck; `a65c0f4` passed clippy, 1451 tests, the UI suite (4959), lint and typecheck.

### Choices and deviations

- The value lives in the new `auth/session.rs` (`SessionState`, `SessionReport`); `auth/mod.rs` writes it.
- The sender is `AuthService::tell`, over any send function, and `tell_windows` wires it to the windows. The mock app is in integration tests only, because lib tests cannot start one on Windows, so the sender's cases are in `commands/auth/tests.rs` without it.
- `auth_status` answers `client_id_unknown` as a state, not as a failed command. Until 2b it shows the connect screen with its key; before, it showed "Spotify problem" with no key. No "a command failed" line is written for it.
- The account name: the sender and the command that made the change share one read, also a failed one. The name is kept through an unknown client ID, and forgotten when a login is pressed.
- The step of the login in a snapshot has the type `CancelledAt`, reused to keep the change small. The name reads oddly there.
- In the UI an event changes the screen only when what is seen changes, so the closing events of a failed login do not replace its failure.

### What 2b needs to know

- `stateFromSnapshot` drops `ended` and maps `client_id_unknown` to `logged_out`. 2b adds them to `AuthViewState`; the store then follows them with no other change, and `isConnected` already answers false for a new kind.
- `ended` lives in memory: after a restart it is true only if this run found the rejection.
- While the ID is unknown, each ask still sends one refresh, as before (the poller every 5 minutes).
- A rejection found in the background now changes the screen while Settings is open, so the focus rule of 2.7 is reachable.

## Phase 2b: the screens of the session (tasks 2.7 to 2.10, 2.13)

Branch `feat/client-id-session-screens`, base of the count `0a828c3`. Strict TDD. 2.11 and 2.12 are USER tasks and are not ticked.

### TDD cycle evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 2.7, screens and Settings | Auth files, `SettingsView`, `App.settings`, `App.volume`: 15 failed, 137 passed (new states and words, focus in Settings, focus behind an inert device). `auth.css` and `bounds`: 15 failed, 201 passed (spacing of the approved screens). `authStore`: 2 failed, 35 passed | auth, window, `App*`, `bounds`: 29 files, 669 passed | `loginFailed` is forgotten when an event replaces the screen |
| 2.8, 2.9, display | 42 failed: `lostSession`, `LOST_SESSION_ROWS`, the session line, the new fault words, the record going back | Whole UI suite: 1 failed (the `logged_out` explanation is no longer longer than its rows), test updated, then all pass | None |
| 2.10, shelf errors | `commands::error`: 15 passed, 1 failed (old texts) | 16 passed; `commands` 200 passed; `bounds` and shelf UI 538 passed | `cargo fmt` |

Guards that already passed at RED: the two `App.volume` cases; "changes nothing while the session is not lost"; the display with no record on and while loading.

### Commits

| Commit | Content | Lines |
|---|---|---|
| `6f20927` | Connect screens, Settings focus | 242 |
| `fd73aca` | Display rows with a record on | 257 |
| `bb9f10a` | Shelf errors | 139 |
| `c2b2d6d` | `CancelledAt` is now `LoginMoment` | 20 |

658 authored lines (567 added, 91 deleted), under 800: one PR. If the maintainer prefers smaller ones, each commit can be a PR in this order. 2.7 to 2.9 are two commits, not one.

### Work unit evidence

| Evidence | Result |
|---|---|
| Focused test | `cargo test --workspace --all-features --locked` and `pnpm -C ui test`, below |
| Runtime harness | Headless Chrome on the Vite dev server with a fake backend: the three connect screens and the three display pairs at 2x, 3x, 4x in both faces. No overflow, no moving row. After the record goes back the key of the screen has focus. Picture: `elepe-aside/client-id-prototypes/session-2b.png` |
| Rollback boundary | Revert the four commits, newest first. Nothing stored changes |

### Checks (at `c2b2d6d`, task 2.13)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1458 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 199 files, 5025 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |

### Choices and deviations

- The unknown Client ID screen's "Try again" asks where the session stands (one refresh per press) and opens no browser.
- The 5 art px between blocks of the approved screens now apply to every auth gate, the waiting one included.
- `AuthView` takes no focus while the device behind Settings is inert.
- With a record on and no Client ID at all the display keeps its old order: the spec names three cases.
- The turntable's `SESSION_ENDED` notice is "Your login ended." only, to fit its one row.

### Shelf errors, for approval in 2.11

| Error | Before | Now |
|---|---|---|
| Invalid setting | A Spotify setting is invalid. Check ELEPE_SPOTIFY_CLIENT_ID and ELEPE_SPOTIFY_REDIRECT_PORT. | A Spotify setting is wrong. Fix it, then restart Elepé. |
| Spotify refused | Spotify rejected the request. | Spotify said no. Try again later. |
| No login | There is no valid Spotify session. Log in again. | Your login ended. Connect to Spotify again. |
| No connection | Spotify could not be reached. | Spotify did not answer. Check your internet. |
| Credential store | The system credential store failed. | Elepé could not use your login. Restart your computer. |
| Anything else from the login | Something went wrong while talking to Spotify. | Something went wrong. Restart Elepé. |
| Slow down | Spotify asked Elepé to slow down. Try again in a little while. | unchanged |
| Quota | Elepé has used up its Spotify request quota. Try again later. | Elepé asked Spotify too often. Try again later. |
| Album not found | That album is not on the shelf. | That album is not on your shelf. Choose another one. |
| Storage | The local shelf could not be read or written. | Your shelf could not be opened. Restart Elepé. |
| Anything else | Something went wrong. | Something went wrong. Restart Elepé. |
| Turntable stopped | The turntable has stopped. Restart Elepé. | unchanged |

The same errors also answer login, history and turntable commands. The volume messages are not shown on screen and did not change.

## Phase 3: the file helper (PR 3a, tasks 3.1 to 3.4)

Branch `feat/client-id-json-file`, base of the count `eb5abf1`. Strict TDD, run on Windows. No behaviour changes.

| Task | State |
|---|---|
| 3.1 | Before any change: `cargo test -p elepe --lib preferences` 66 passed; `cargo test -p elepe --test preferences` 11 passed (both with `--all-features --locked`) |
| 3.2 to 3.4 | Done, commit `bc18504` |

### TDD cycle evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 3.2, 3.3 | `json_file/tests.rs` with an empty module: build failure, `JsonFile` missing | `-- preferences json_file`: 77 passed (66 before, 11 new); integration 11 passed; `preferences/tests.rs` and `src-tauri/tests` unchanged | `cargo fmt`; clippy clean |

### Work unit evidence

| Evidence | Result |
|---|---|
| Focused test | `cargo test -p elepe --lib preferences`, with the unchanged tests |
| Runtime harness | N/A: no behaviour changes |
| Rollback boundary | Revert `bc18504`; the file format is unchanged |

### Checks (at `bc18504`)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1469 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 199 files, 5025 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |
| Line count | 475 (380 added, 95 deleted) |

### Choices

- The "kept aside" warning of the preferences stays in `preferences.rs` (the helper calls back), so its text and target are unchanged.

## Phase 4: `spotify.json`, a shared Client ID, the pauses (PR 3b, tasks 4.1 to 4.8)

Base of the count `1599c9c`. Strict TDD, run on Windows. 4.9 is USER and is not ticked.

### Three PRs, not one

The phase is 1,554 authored lines (1,377 added, 177 deleted). The planned split at 3b1 and 3b2 was not enough, because 3b1 alone is 1,144 lines, so 4.1 to 4.4 are two commits and not one. Each commit passes clippy and `cargo test --workspace` by itself.

| PR | Branch up to | Commits | Lines | `main` after it |
|---|---|---|---|---|
| 3b1-i | `e32ee1b` on `feat/client-id-file` | `e32ee1b` (holder) | 554 | As before, the variable only. With no ID the store is not read. A bad port counts as unset |
| 3b1-ii | `feat/client-id-file` (`1bca7a7`) | `f075e20` (file), `1bca7a7` (docs) | 598 | Every copy reads the file first, then the variable |
| 3b2 | `feat/client-id-pauses` | `4dd1c77` (pauses) and this record | 418 | The pauses follow the ID |

| Task | State |
|---|---|
| 4.1, 4.2 | Done, commit `e32ee1b` |
| 4.3, 4.4 | Done, commit `f075e20` |
| 4.5, 4.6 | Done, commit `4dd1c77` |
| 4.7 | Done, commit `1bca7a7` |
| 4.8 | Done, checks at `4dd1c77` |
| 4.9 | USER, not ticked |

### TDD cycle evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 4.1, 4.2 | Build failure: `ClientId`, `ClientIds`, `ClientIdRefused` missing, `from_lookup` still answering one value | `elepe-spotify` all pass (81 unit, 1 ignored; 50 in `tests/auth.rs`); workspace at `e32ee1b` 1476 passed | `cargo fmt`; clippy clean |
| 4.3, 4.4 | Build failure: `ClientIdStore`, `FILE_NAME`, `Loaded`, `read_settings` missing | Workspace 1492 passed | The "kept aside" call of `json_file.rs` now gives why the file was not understood |
| 4.5, 4.6 | New signature with the old behaviour and an empty `clear_pauses`: 6 failed (1 in `limiter.rs`, 5 in `tests/http.rs`) | Workspace 1498 passed; `tests/http.rs` run three more times, 55 passed each | One `match` written as `if let`, one unused import |

Threat matrix (file and log rows): every row of design decision 4 (`client_id/tests.rs`, `json_file/tests.rs`); no planted value in the log (`log_leaks.rs`).

### Work unit evidence

| Evidence | Result |
|---|---|
| Focused test | `cargo test --workspace --all-features --locked`, below |
| Runtime harness | Temporary folders, `MemoryTokenStore` and wiremock. The start of the development copy is USER 4.9 |
| Rollback boundary | Revert `4dd1c77`, `1bca7a7`, `f075e20`, `e32ee1b`, newest first. Older code ignores `spotify.json`, and nothing in the app writes it yet |

### Checks (at `4dd1c77`)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1498 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 199 files, 5025 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |
| Windows only | The held file tests of `client_id`, `json_file` and `preferences` ran and passed |

### Choices and deviations

- A log out with no Client ID still clears the stored login: it is the listener's own request, and no screen offers it without an ID. The spec says the login is not cleared with no ID. To decide.
- With no ID, `status` answers "logged out" without reading the store.
- `ClientId::unchecked` holds a text of any shape, for the examples and the made-up IDs of tests. The app judges the shape of the file and of the variable.
- A variable that does not have the 32 character shape now counts as no ID.
- A port variable that is not a port is now ignored with no line in the log; its warning comes with 8.5.
- A refusal of the old ID that arrives after a change is not repeated and, for a plain 429, writes no line.
- A broken file at start writes "the Client ID file was not read" with its kind; the save that keeps it aside writes its own warning, with the kind too.

## Phase 5: the check, the order of a change, the free port (PR 4, tasks 5.1 to 5.10 and 5.12)

Branch `feat/client-id-check`, counted from `18f799a`. The USER tasks 5.11 and 5.13 are open.

### Five PRs, split at commits

| PR | Commits | Authored lines | What it delivers |
|---|---|---|---|
| 4a | `6576266` | 152 (133 added, 19 deleted) | A free port when 8898 cannot be used |
| 4b | `37bca0c` | 653 (635, 18) | The check before the browser |
| 4c | `0380bd0` | 699 (651, 48) | The order of a change, in the adapter |
| 4d | `ea7b818` | 632 (505, 127) | The stored login, the task of its own, the hold |
| 4e | `e8b9e43`, `7c516b8` | 383 (329, 54) | The command, the codes, the log test, `ui/src/ipc` |

4a and 4b together are 801 lines, so they are two PRs. The whole phase is 2393 lines (2190 added, 203 deleted).

### TDD cycle evidence

| Task | RED | GREEN |
|---|---|---|
| 5.3, 5.4 | Unit: 2 failed, 83 passed (`only_both_failing_is_bind` passed: guard). `tests/auth.rs`: 2 failed, 66 passed | Unit 85 (1 ignored), auth 68, workspace 1502 |
| 5.1, 5.2 | Stub answering `Other`: 4 failed, 1 passed (guard). Wiring: build failure, `ClientIdUnknown` and `LoginStep::Checking` missing | Unit 90 (1 ignored), auth 73, workspace 1513 |
| 5.5 | Stub `login_with`: 12 failed, 75 passed. Guards: `one_press_sends_one_check...`, `cancel_while_checking_saves_nothing` | Unit 91 (1 ignored), auth 87, workspace 1528 |
| 5.6, 5.7 | 15 failed, 81 passed (the new tests and the expectations that gain the try) | Auth 96, workspace 1537 |
| 5.8, 5.9 | Build failure: `EnteredClientId`, the three codes, the new signature | Workspace 1540 |
| 5.9, file not rewritten | `a_save_of_the_id_the_file_holds_leaves_it_as_it_is`: 1 failed, 25 passed | Workspace 1540 |
| 5.10 | vitest: 4 failed, 405 passed. The `authStore` and bounds cases for the new codes passed at once: guards | 16 files, 563 passed |
| 5.10, cancel during checking | vitest: 5 failed, 57 passed (with the code of 5.1) | Full UI run below |
| Second login during the check | Passed at once: guard | Auth 97, workspace 1541 |

The unit test of `Running::keep` in `attempt.rs` was written with its code, so it has no RED of its own.

Each commit passed `cargo test --workspace` and clippy before it was made.

### Work unit evidence

| Evidence | Result |
|---|---|
| Focused test | `cargo test --workspace --all-features --locked`, below |
| Runtime harness | Temporary folders, `MemoryTokenStore`, fake stores and wiremock. The development copy is USER 5.13 |
| Rollback boundary | Revert the commits newest first. `spotify.json` is written only when an ID is entered, and the UI sends none |

Threat matrix: the made-up code and no refresh token in the check (`check.rs`); no entered text in a log or an error (`log_leaks.rs`); the argument type has no `Debug` (`commands/auth/tests.rs`); the port falls back on any bind failure (`loopback.rs`).

### Checks (at `7c516b8`)

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1541 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 199 files, 5045 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |

### Choices and deviations

- 5.2: `check.rs` is committed with its wiring into the login, before 5.5, not with 5.5 to 5.7.
- A session with no stored login keeps `ClientIdUnknown` (`nothing_stored`), or the poller would turn "Set up again" back into "Connect". Design decision 9 does not say this.
- A 429 is now "no answer" also when its body carries an OAuth error, so it never clears a login. This changes every refresh, not only the try.
- A press while connected stops after its check (design step 4). The flows of `log_leaks.rs` now log out before the press that expects a browser.
- The save that must fail in `log_leaks.rs` now writes another ID first, since an unchanged ID is not written.
- `AuthView.tsx` is unchanged (5.10 names it): the new codes use the screens that exist.
- The port line says 8898 also when a development port could not be used (the design's fixed words).

### What the listener sees until Phase 6

- Checking and the try of a stored login show "Waiting for you" with "Approve Elepé in your browser, then come back.", though no browser is open yet.
- An ID that Spotify does not know shows "Set up again", "Spotify no longer knows your Client ID. Your shelf is safe.", key "Try again". This is also what 5.13 shows with 32 zeros.
- No connection still says "Spotify did not answer. Check your internet.", and no port "Elepé could not get ready. Restart your computer and try again.". The approved pages ("No answer from Spotify", "Elepé is not ready") come with 6.2 and 6.7.
- New Rust messages with the approved words, none of them on screen yet, since the UI sends no ID: "Paste your Client ID here first.", "That is not a Client ID. Copy it again from Spotify.", "Elepé could not save it. Try again.". The unknown code message ("Spotify does not know this code. Copy \"Client ID\", not \"Client secret\".") is replaced on screen by "Set up again".

## Phase 6: the box and the connection pages (PR 5, tasks 6.2 to 6.10)

Branch `feat/client-id-box`, on top of 17be64c. 6.11 is USER and stays open. Nothing was pushed.

### Commits and PR boundaries

Lines are added plus deleted. Each PR tip passed the full `pnpm -C ui test`, lint and typecheck; no commit touches Rust.

| PR | Commits | Lines | UI tests at its tip |
|---|---|---|---|
| 5a | a5c4a30 the approved words | 202 | 200 files, 5142 passed, 4 skipped |
| 5b | 41a07e1 screen order and set up store | 707 | 202 files, 5189 passed, 4 skipped |
| 5c | e125808 the approved pages and failures | 658 | 202 files, 5184 passed, 4 skipped |
| 5d | 1f04136 failure kept in the set up, 38783c9 the box | 498 | 203 files, 5194 passed, 4 skipped |
| 5e | 56b894b paste a Client ID and connect | 508 | 203 files, 5235 passed, 4 skipped |

### TDD evidence

| Unit | RED | GREEN |
|---|---|---|
| Texts (6.2) | `setupTexts.test.ts` fails to import | 119 tests of `setupTexts` and `errors` |
| Screen order and store (6.3, 6.4) | 12 failed, 2 files fail to import | 534 tests of auth, App and bounds |
| Pages and failures (6.5 to 6.7) | 64 failed, 460 passed | 638 passed |
| Box (6.5, 6.8) | `ClientIdBox.test.tsx` fails to import | 20 tests of the box and the CSS |
| Box wired (6.5 to 6.7) | 26 failed, 668 passed | 694 passed |

The `firstOperable` test of 6.8 is a guard: the selector already had `textarea`. Commit e125808 was split out of a larger commit after its GREEN, to stay under 800 lines.

### Comparison with the approved prototype (6.9)

The real `App` over a fake backend, 23 states at 2x, 3x and 4x in both faces, made-up ID. Contact sheet: kept outside the repository (`box-6.png`).

- Fit check: 0 findings (nothing outside the panel, no scroll, the ID on two rows, every key pressable).
- Pixel comparison with the round 2 pictures: identical in all 6 variants for 19 of 20 pages with a picture. "5 of 5" and the drawing are masked on the box pages.
- The one difference: the waiting page has no "Spotify shows an error" key yet (phase 8).
- No listener text differs from `approved-texts.md`.

### Full checks (6.10), on 56b894b

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1541 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 203 files, 5235 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `tokens:check`, `art:check`, `notices:check` | Not run: no token, art, `Cargo.toml` or `package.json` changed |

### Choices and deviations

- 6.6: the app tests are all in `App.test.tsx`. `App.escape.test.tsx`, `App.panels.test.tsx`, `App.settings.test.tsx` and `SettingsView.test.tsx` were not changed. A hidden or inert panel is covered at view level (Escape does nothing there); a record on the platter cannot be reached with the box open, since loading needs a connection.
- An ID that was not typed and never worked opens the box with the unknown code failure, and `neverWorked` keeps the session from saying "no longer knows".
- "Set up again" opens the box until the start page exists (7.6).
- A failed status read or logout now shows the approved failure pages, so a failed logout can read "Your login was not kept". No approved text exists for that case.
- The first read of the session keeps its old loading screen, with no Cancel.
- If the login events cannot be heard, the listener sees the checking page with Cancel while the browser waits.
- The missing ID screen keeps its old text; in the accessible face at 2x the variable name breaks before its last letter. The guide replaces the screen in 7.6.

## Phase 7: the guide, Copy and Open (PR 6a, tasks 7.2 to 7.10 and 7.12)

Branch `feat/client-id-guide`, on top of 3629b11. Strict TDD. Nothing was pushed.

**7.1 is still open and now blocks the merge.** The maintainer was away, so the order changed and not the gate: 7.4 was built with `navigator.clipboard.writeText` behind `ui/src/features/auth/clipboard.ts`, the one place the fallback of design decision 14 would replace. No view changes if it is needed. 7.1 is checked together with 7.13. 7.4 is ticked for its code only; that a write works in the real window is unproven.

| Task | State |
|---|---|
| 7.2 to 7.10, 7.12 | Done |
| 7.1 | USER, not ticked, blocks the merge |
| 7.11 | Not ticked, see below |
| 7.13 | USER, not ticked, blocks the merge |

### Commits and PR boundaries

Lines are added plus deleted, without `openspec/`.

| PR | Commits | Lines | Full UI tests at its tip |
|---|---|---|---|
| 6a-1 | d6d4969 the open command, d8359bb the clipboard, f258ba3 the words | 397 | 204 files, 5264 passed, 4 skipped |
| 6a-2 | 9a9029a the start page, the five steps and their order | 698 | 205 files, 5288 passed, 4 skipped |
| 6a-3 | 4b02d30 Copy, Open and the browser failure | 436 | 205 files, 5302 passed, 4 skipped |
| 6a-4 | 1bb4df3 the drawings and the contrast row (7.8, 7.9) | 421 | 206 files, 5324 passed, 4 skipped |

6a-3 and 6a-4 together are 857 lines, so they are two PRs. After 6a-1 nothing changes on screen. After 6a-2 the steps show with no Copy and no Open key, and the variable still works.

### TDD evidence

| Unit | RED | GREEN |
|---|---|---|
| Open (7.2, 7.3) | Build failure, `SpotifyPages` missing; then the exact permission list, 1 failed; `client.test.ts` 2 failed, 30 passed | 32 passed; workspace 1543 |
| Clipboard (7.4) | `clipboard.test.ts` fails to import | 3 passed |
| Words | `setupTexts.test.ts` fails to load | 121 passed |
| Guide pages (7.5 to 7.7) | 68 failed | 631 passed in auth, App and bounds |
| Copy and Open (7.5, 7.6) | 22 failed, 579 passed | 645 passed |
| Drawings (7.9) | 2 files fail to import, 6 failed, 383 passed | 667 passed in auth, bounds and styles |

### Comparison with the approved prototype (7.10)

The real `App` over a fake backend, 31 states at 2x, 3x and 4x in both faces, made-up ID. Contact sheets: kept outside the repository (`guide-7-1.png` to `guide-7-5.png`).

- Pixel comparison with the round 2 pictures, nothing masked: identical in all 6 variants for 30 of 31 pages, the box with its drawing and "5 of 5" included.
- The one difference: the waiting page has no "Spotify shows an error" key yet (phase 8).
- Fit check: 0 findings (nothing outside the panel, no scroll, the ID on two rows, every key pressable).
- The box opened from Settings has no key that reaches it until phase 9; the comparison opened it through the set up store.
- No listener text differs from `approved-texts.md`.

### Spotify's labels (7.11)

The labels of `setupTexts.ts` agree with the written record of the maintainer's screenshots (exploration, section 10): "Create app", "App name", "App description", "Redirect URI", "Add", "Save", "Client ID", "Client secret". The pictures themselves were not available here, so 7.11 is not ticked.

### Full checks (7.12), on 1bb4df3

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1543 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 206 files, 5324 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui tokens:check`, `pnpm -C ui art:check` | Pass |
| `notices:check` | Not run: no `Cargo.toml` or `package.json` changed |

### Choices and deviations

- `GuideView.tsx` holds the parts only the guide has (the numbered heading, the slip, "Copied"). `AuthView.tsx` still draws every page from `screenFor.ts`.
- When the key with focus leaves a page that stays (a browser that did not open, or one that then opens), the heading takes focus.
- `legibility.test.ts` banned any text in `sage`. It now allows the one approved place, "Client secret" on `ink` (design decision 17).
- Any refusal of the open command shows the browser failure of step 1.
- A second "Try again" that fails leaves the page as it is, so nothing new is announced.
- The box for an ID that never worked is step 5, "5 of 5"; its Back leaves for the screen that connects.
- The start page reached from "Set up again" has no Back, as approved.
- The Rust message for a missing Client ID still names the variable. The session screen never shows it; 8.6 rewrites it.

## Phase 8: help, then the variable rule (PR 6b, tasks 8.2 to 8.8)

Branch `feat/client-id-help`, on top of 1e1925e. Strict TDD. Nothing was pushed. 8.9 and 8.10 are USER, not ticked, and block the merge. 7.1, 7.11 and 7.13 are still open.

### Commits and PR boundaries

Lines are added plus deleted, without `openspec/`.

| PR | Commits | Lines | What it delivers |
|---|---|---|---|
| 6b-1 | 04d9427 help, 4017060 the guide in the README | 587 | "Spotify shows an error" and its two pages. The variable still works |
| 6b-2 (last) | 53f3e3f the rule and its messages | 316 | A release copy reads neither variable |

6b-1 has no Rust change. Full UI tests at its tip: 207 files, 5348 passed, 4 skipped (at 04d9427; 4017060 changes only the README).

### TDD evidence

| Task | RED | GREEN |
|---|---|---|
| 8.2, 8.3 help | 31 failed in `src/features/auth` and `bounds.test.ts`, and `setupTexts.test.ts` did not load (`HELP_PAGES` missing) | 804 passed and 1 failed (the `AuthView` test of the waiting page, which expected only Cancel); after its update, full run 5348 passed |
| 8.5, 8.6 the rule | First a build failure (`read_settings` took no identity). With the new signature and the old rule: `elepe` 4 unit failures and `log_leaks` 1, `elepe-spotify` 1 unit and 1 in `tests/auth.rs` | Workspace 1549 passed, 0 failed, 3 ignored |

Guards that passed at once: the update with no file in `tests/auth.rs`, the saved pause in `tests/http.rs`, the start failure texts, and the scan of the UI sources for banned words.

### Work unit evidence

| Unit | Focused test | Runtime harness | Rollback |
|---|---|---|---|
| 6b-1 | `vitest run src/features/auth src/bounds.test.ts src/App`: all pass | The real `App` over a fake backend in headless Chrome (below). The live path is USER 8.10 | Revert 4017060 and 04d9427 |
| 6b-2 | `cargo test --workspace --all-features --locked`: 1549 passed | Temporary folders, a lookup that panics in a release copy, fake stores and wiremock. The real update is USER 8.9 | Revert 53f3e3f; nothing stored changes |

### Comparison with the approved prototype (8.7)

38 states at 2x, 3x and 4x in both faces, made-up ID. Contact sheets: kept outside the repository (`help-8.png`, `help-8-2.png`).

- Pixel comparison, nothing masked: 35 states have a round 2 picture. With the app's words, 33 are identical in all 6 variants, the whole waiting page included.
- `help-1` and `help-1-copied` differ only in their text: the pictures hold the earlier words with "[Edit]", the app holds the ones of 8.1. With the old words put back in the harness, all 35 are identical.
- Three states have no picture: a browser that does not open from the first help page, then copied and not copied.
- Fit check: 0 findings. The keys pressed are all reachable and nothing scrolls.
- Shots taken while cargo was running showed differences that a repeat alone did not.

### Full checks (8.8), on 53f3e3f

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1549 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 207 files, 5349 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui tokens:check`, `pnpm -C ui art:check` | Pass |
| `notices:check` | Not run: no `Cargo.toml` or `package.json` changed |

### Choices and deviations

- 8.3: `HelpView.tsx` is not created. `screenFor.ts` builds the help pages and `AuthView.tsx` draws them, as with the guide; there is no part of their own to hold. The tests are in `HelpView.test.tsx`.
- 8.5: the banned words in the UI are checked by one scan of every source in `setupTexts.test.ts`, in place of new cases in `AuthContainer.test.tsx` and `bounds.test.ts`.
- The first help page is opened under the waiting page, before the cancel, so no other page shows in between. A refused cancel puts back what was there.
- On the first help page a browser that does not open keeps the heading and "1 of 2".
- A second "Try again" that fails to open the browser is a new alert, so it is announced again (the doubt of phase 7).
- `foot.right` of a page is now a list, for "Try again" beside "Next".
- A development copy writes "the port variable is not a port and is not used". A release copy never reads it.

### Texts that are new or changed

| Where | Before | After |
|---|---|---|
| Rust message for a missing ID (no screen shows it) | "Spotify client ID is not configured: set ELEPE_SPOTIFY_CLIENT_ID." | "Elepé needs your Client ID first." |
| Error of the adapter (examples only) | "Spotify client ID is not configured: set ELEPE_SPOTIFY_CLIENT_ID" | "no Spotify client ID is set"; the `login` example adds ": set ELEPE_SPOTIFY_CLIENT_ID" |
| `README.md` | Steps with the variable | The short guide, with no variable |

The help texts are the approved ones.

## Phase 9: the row in Settings and the docs (PR 7, tasks 9.2 to 9.6)

Branch `feat/client-id-settings`, on top of b6f20d6. Strict TDD. Nothing was pushed. 9.1 is not ticked: it is covered by the approval of 2026-12-25, since nothing differs from it. 9.7 is USER and blocks the merge.

### Commits and PR boundary

| PR | Commits | Lines | What it delivers |
|---|---|---|---|
| 7 | 3056f64 the row, 1441bc1 the docs | 433 (402 added, 31 deleted), without `openspec/` | The row, its two lines, the box from Settings, and the docs |

It is one PR: 3056f64 is 412 lines and usable by itself, 1441bc1 is 21.

### TDD evidence

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 9.2, 9.3 | `vitest run src/features/window src/features/auth/setupStore.test.ts src/bounds.test.ts src/App.settings.test.tsx`: 52 failed, 447 passed (no row, no `clientIdRow`, no `SETTINGS_ROW` or `SETTINGS_LINE`, old row count). One error came from a wrong side list in the new test's fake, fixed before GREEN | `vitest run src/features/window src/features/auth src/bounds.test.ts src/App`: 37 files, 1041 passed. Full run 5385 passed, 4 skipped | `typecheck` then found the props missing in `closeKeys.test.tsx` |

### Work unit evidence

| Focused test | Runtime harness | Rollback |
|---|---|---|
| The command above: all pass | The real `App` over a fake backend in headless Chrome (below). The live path is USER 9.7 | Revert 1441bc1 and 3056f64; nothing stored changes |

### Comparison with the approved prototype (9.5)

7 states at 2x, 3x and 4x in both faces, made-up data, no cargo running. Contact sheets: kept outside the repository (`settings-9.png`, `settings-9-2.png`).

- Pixel comparison, nothing masked: identical in all 6 variants for the 5 states with a round 2 picture (not connected, connected, connected with its line, record on with its line, the box opened from Settings).
- Two states have no picture: a record on before the row is pressed, and a connection under way reached from the row.
- Fit check: 0 findings.
- No listener text differs from `approved-texts.md`.

### Full checks (9.6), on 1441bc1

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1549 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | 207 files, 5385 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Pass |
| `pnpm -C ui tokens:check`, `pnpm -C ui art:check` | Pass |
| `notices:check` | Not run: no `Cargo.toml` or `package.json` changed |

### Choices and deviations

- The order of the row's cases: connected says to log out first, also with a record on; then a record on; then a connection under way; then the box.
- A line that stops applying (the login ends under it) goes. Closing the panel forgets it.
- When the row closes Settings, `App` puts focus on the heading of the session page, also when that page was already showing.
- The row opens the box from any page of the guide; its Back leads to what the session says, as the design table says, and not to that page.
- Pressing the row again while its line shows does not announce it a second time.

### Coverage table checked by name (9.6)

Every scenario of the six deltas has a row (turntable-playback's eight pause scenarios share one). No row pointed at a moved proof. Names are the tests; `ts:` is a UI test title.

**spotify-setup**
- Guide: `ts:a first start shows the start page in place of the shelf`; `ts:step %i is %j` and `ts:goes back one page at each step`; `ts:writes Elepe, with no accent`; `ts:opens step 5 for a listener who has a Client ID`; `ts:keeps step 4 while the listener goes to another window`.
- One action and words: `ts:has a key, and at most one that acts`, `ts:only the browser failure of step 1 and the first help page have more`; `ts:%s holds at most two sentences`; `ts:%s holds no banned word`, `ts:are all that any screen of the app can show`, `no_message_holds_a_word_of_programming`.
- Drawing: `ts:%s lights the place to act`; `ts:%s is hidden from a screen reader`; `ts:is on every step`, `ts:has its drawing on every step and on the box, with each failure`.
- Copy and Open: `ts:puts the registered address on the clipboard as one line`; `ts:says in place of the text that it was not copied`; `ts:has the registered address on a slip` (another port: the address is a constant of the UI, no test sets a second port); `opens_exactly_spotify_s_page_for_developers`, `ts:asks the backend to open it`; `ts:says so in place of the text when the browser does not open`; `ts:shows Spotify's address with Copy and one Try again`.
- Box: `a_text_without_the_shape_sends_and_saves_nothing`, `parse_tells_an_empty_text_apart`, `parse_refuses_every_other_shape` (40 too), `parse_takes_32_hexadecimal_characters_and_trims_what_is_around_them`, `ts:takes a paste of 40 characters whole`, `ts:a whole Client ID takes the two rows of the box`; secret: `a_refused_check_changes_nothing` and `nothing_planted_reaches_the_log`.
- Check: `an_unknown_client_id_opens_no_browser_and_keeps_the_login`, `an_accepted_text_is_trimmed_checked_saved_and_used`, `no_answer_to_the_check_stops_before_the_browser`, `an_answer_nobody_expects_saves_and_goes_on`, `fifteen_seconds_of_silence_are_no_answer`, `one_press_sends_one_check_and_with_no_text_saves_nothing`.
- Stored login: `a_stored_login_that_works_connects_with_no_browser`, `a_rejected_stored_login_is_cleared_and_the_browser_opens`, `a_try_that_cannot_reach_spotify_keeps_the_login_and_opens_nothing`.
- Waiting: `login_exchanges_the_code_with_pkce_and_no_client_secret`; `an_answer_after_9_minutes_59_completes`; `ten_minutes_with_no_answer_end_the_login_with_no_token`; `a_second_login_is_refused_and_starts_no_listener_or_browser`; app closed while waiting, in parts only: `a_saved_id_is_read_by_a_new_store`, `the_step_that_counts_leaves_a_session_that_can_connect`.
- Cancel: `cancel_while_checking_saves_nothing`, `cancel_while_trying_still_stores_the_replacement`, `cancel_while_waiting_stores_nothing_and_frees_the_port`, `cancel_while_finishing_stores_no_token`, `a_late_answer_of_a_cancelled_login_does_not_touch_the_next_one`, `a_new_login_starts_right_after_a_cancel`.
- Browser answers and port: `another_state_is_ignored_and_the_right_answer_completes_the_login`, `a_reload_does_not_exchange_the_code_twice`, `a_new_login_can_use_the_same_port_while_the_old_page_is_served`, `a_taken_port_uses_another`, `two_instances_waiting_at_once_each_complete_their_own_login`, `only_both_failing_is_bind`.
- Help and failures: `ts:has the key for an error under its text`, `ts:goes to the second page with Next`; `ts:has a heading, a text that says what to do, and a key`, `every_error_a_shelf_command_can_answer_says_what_to_do_next`; `ts:after %s, Try again connects with one press`; `denying_consent_leaves_the_app_logged_out_and_login_can_be_retried`; `a_login_that_cannot_be_saved_writes_an_error_with_no_token`; `an_unknown_client_id_on_refresh_keeps_the_stored_token`.
- Fit and keyboard: `ts:every page of the session screen fits the panel`, `ts:moves focus to the heading of each new page`, `ts:puts the registered address on the clipboard as one line, and says so once`, `ts:goes the whole way by keyboard`.
- File: `a_saved_id_is_read_by_a_new_store`, `a_save_answers_the_id_held_before_and_keeps_an_unknown_key`, `a_missing_file_gives_no_id_and_no_problem`, `a_file_that_is_not_understood_gives_no_id_and_is_kept_aside_at_the_save`, `a_file_let_go_within_the_wait_is_read_and_saved`, `a_file_that_cannot_be_read_is_left_as_it_is`, `a_write_that_fails_leaves_the_old_file`.
- Variables and change: `a_release_copy_never_looks_a_variable_up`, `the_variable_is_used_only_when_the_file_gives_no_id_and_is_never_written`, `the_file_wins_over_the_variable`, `a_bad_or_zero_port_counts_as_unset`, `a_different_saved_id_forgets_the_login_before_the_browser_opens`, `the_same_id_and_the_first_save_keep_the_stored_login`, `after_a_change_of_id_a_request_of_each_priority_and_kind_is_sent` (the same ID too), `logging_out_keeps_the_client_id`.
- Upgrade: `an_update_with_no_file_keeps_the_login_until_the_id_is_entered`, `a_release_start_with_no_client_id_file_changes_nothing_in_the_folder`, `ts:shows the shelf once the ID is accepted, with nothing played and the ID nowhere`.

**spotify-auth**: the names above, and `a_missing_client_id_stops_before_anything_starts`, `a_client_id_set_while_running_is_used_by_the_next_login_and_refresh`, `a_cancelled_login_answers_the_step_and_is_not_an_error`, `a_revoked_refresh_token_is_cleared_and_login_is_required`, `a_newer_stored_token_survives_the_rejection_and_is_tried_once`, `a_newer_token_that_is_rejected_too_is_cleared_with_no_third_try`, `a_network_error_on_the_newer_token_keeps_it_and_is_reported`, `a_temporary_failure_keeps_the_login_and_a_later_refresh_works`, `a_login_wins_over_an_old_refresh_that_is_then_rejected`, `a_login_wins_over_an_old_refresh_that_then_succeeds`, `a_rejection_found_by_the_poller_reaches_every_window` (`src-tauri/tests/session_events.rs`), `a_rejection_found_twice_publishes_one_change_that_has_ended`.

**app-shell**: `ts:takes the account and Log out away`, `ts:%s: has its approved words and one key`, `ts:an ended login, %s`, `ts:an ended login during a side sends no command`, `ts:an unknown Client ID: the record goes back to Set up again`, `ts:logged out by hand in Settings`; the row: `ts:%s: closes Settings, opens the empty box`, `ts:connected: says to log out first`, `ts:a record on and not connected`, `ts:a connection under way`, `ts:each line of the Client ID row takes one line`, `ts:the settings panel's rows`.

**local-log**: `nothing_planted_reaches_the_log` (database, login, preferences and Client ID flows), `each_copy_writes_its_start_line_into_the_logs_folder_of_its_data_folder`, `login_and_logout_are_written_at_info`, `every_error_made_writes_one_warning_with_its_code`, `a_rotated_token_that_cannot_be_saved_writes_an_error_with_no_token`, and the preferences tests.

**turntable-playback**: `ts:%s also outranks a pause that did not arrive`; for the other scenarios `a_wait_given_is_waited_out`, `no_wait_given_means_five_seconds_then_every_thirty`, `other_music_at_the_retry_is_left_alone`, `a_drop_that_reaches_the_player_cancels_it_and_a_failed_drop_does_not`, `an_eject_and_a_new_record_keep_it`, `it_is_given_up_when_the_side_would_have_ended`, `a_wait_longer_than_the_side_is_never_tried_again`, `a_failed_runout_pause_is_not_sent_after_the_watch`.

**app-identity**: `the_client_id_file_of_each_identity_is_in_its_local_folder`, `each_identity_keeps_its_files_in_its_own_local_folder`, `a_development_copy_has_an_entry_of_its_own`, `a_production_build_is_the_release_copy_with_the_listeners_login`. Nothing in the roaming folder stays with USER 8.9.

No requirement is without a proof except those only a person can give, listed under "Scenarios and MUSTs without full automated proof". Three are weaker than their row suggests: another port (by construction), the app closed while waiting (in parts), and Narrator (10.1).

## Corrections after the verify report

Branch `fix/failed-logout`, from `main`. Strict TDD. Nothing was pushed.

### TDD cycle evidence

| Item | RED | GREEN | Refactor |
|---|---|---|---|
| W4, the failed log out (commit 008512d) | `vitest run src/features/auth src/bounds.test.ts`: 13 failed, 671 passed (no `logout` mark, no `LOGOUT_FAILED`, the key read the status). The added bounds screen and the two state and status guards already passed | The same command: 684 passed. `typecheck` and `lint` pass | `run` takes how a failure is shown, so `cancel` is unchanged |
| The drawing of step 4 (commit 40b4358, not recorded at the time) | 8 failed, 13 passed | 449 passed in `src/features/auth/`; full UI 5389 passed, 4 skipped | None recorded |

The figures of 40b4358 are recorded after the fact and were not run again.

### Work unit evidence

| Focused test | Runtime harness | Rollback |
|---|---|---|
| `vitest run src/features/auth src/bounds.test.ts`: 684 passed | `AuthContainer` over a mocked IPC: a log out fails, one press logs out again, the connect page shows. No app was started | Revert 008512d; nothing stored changes |

### Notes

- The text "Elepé could not log you out. Try again." waits for the maintainer and blocks the merge (`approved-texts.md`).
- A second failed log out leaves the same page, so a screen reader is not told again.
- The specs of the change were corrected for W1, W2, W3, the failed log out, S1 and S5; `docs/v2-ideas.md` for S4.
