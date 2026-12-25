# Apply progress: client-id-setup

## Phase 1: The wait (PR 1), split at the planned point

Phase 1 is delivered in two slices. **1a (tasks 1.1 and 1.2) is done.** 1b (tasks 1.3 to 1.8) is not started.

Why the split: 1a alone is 606 authored lines (508 added, 98 deleted), counted from `01250e1` outside `openspec/`, `Cargo.lock` and generated files. The rest of the phase (cancel, the command, the screen) cannot fit in the 194 lines left under 800.

| Task | State |
|---|---|
| 1.1, 1.2 | Done, commit `475e134` |
| 1.3 to 1.8 | Pending (slice 1b) |
| 1.9, 1.10 | USER, not ticked |
| 1.11 | Not ticked: the checks below cover slice 1a only, not the whole phase |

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
