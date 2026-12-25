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

