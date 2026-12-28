# Apply progress: update-engine

## Phase 1: the address in every failed-start box (PR 1)

Branch `feat/failed-start-address`. Mode: strict TDD. Done: 1.1 to 1.5.

### Commits

- `fe94a04` `feat: every failed start says where to download Elepé` (tasks 1.1 and 1.2, with `docs/development.md`)
- `2890e3c` `docs(changelog): a failed start names the download page` (task 1.3)

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 1.1, 1.2 | `src-tauri/src/start.rs` tests | Unit | Not run apart: the RED run shows the 51 other selected tests passing | 6 failed, 51 passed | 57 passed, 0 failed | 14 failures, two identifiers and no identifier | `cargo fmt` only |

RED, `cargo test -p elepe --lib start`:

```text
start::tests::each_box_links_the_address_and_the_folder_it_names ... FAILED
  App: left [("folder", ...\logs)], right [("releases", RELEASES), ("folder", ...\logs)]
start::tests::each_database_failure_says_why_and_where_the_files_are ... FAILED  (Locked: no download lines)
start::tests::each_failure_says_why_and_where_the_log_is ... FAILED  (App: no download lines)
start::tests::every_box_opens_the_releases_page ... FAILED  (App: left None, right Some(Page(..)))
start::tests::locked_and_held_share_a_text_and_each_gives_the_address_once ... FAILED  (Locked: 0 addresses, not 1)
start::tests::with_no_data_folder_the_box_names_no_log ... FAILED  (no download lines)
test result: FAILED. 51 passed; 6 failed; 0 ignored; 628 filtered out
```

First GREEN run: 56 passed, 1 failed. `with_no_identifier_yet_the_box_names_no_folder` (the box of an early panic) also held the old text and is not in the list of task 1.1. It is a failed start, so it takes the two lines; its expectation was changed. Final:

```text
test result: ok. 57 passed; 0 failed; 0 ignored; 628 filtered out
```

Guards (passing before and after): the `Newer` text in `DATABASE_REASONS`, byte for byte.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib start`: 57 passed, 0 failed |
| Runtime harness | `tests/start_box.rs`: 11 real boxes shown, 3 repeated texts skipped, passed (2026-12-28) |
| Rollback boundary | Revert the two commits: text of the failed-start box, its link word, and docs |

### Checks

| Check | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1550 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui test` (run alone) | 207 files; 5389 passed, 4 skipped |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

Before the first commit: the focused tests, clippy and fmt. The full test run was on the second commit, which differs from the first only in `CHANGELOG.md`.

### The boxes, seen (1.4)

2026-12-28: the test showed the 11 different boxes; pictures of all of them were read by the maintainer, who approved them. The address was not clicked in this round: `target("releases")` is tested for every failure, the page answers 200, and the click itself uses the same code the maintainer tried live in `database-safety`.

After the rebase on `34ece1e`: `cargo fmt --all --check` passes and the 24 tests of `start::` pass; the full checks run in CI.

### Line count

Base: `main`. Without `openspec/`: 101 changed lines (`src-tauri/src/start.rs` 62 added and 34 deleted, `docs/development.md` 2 and 2, `CHANGELOG.md` 1 and 0). Limit 800.

### Decisions

- The two lines are added in `StartBox::body`; the line's words are the constant `DOWNLOAD`, and the tests hold their own literal copy.
- `src-tauri/src/start/dialog.rs` and `src-tauri/tests/start_box.rs` need no change. The box test shows each different text once, 11 boxes for the 14 failures.
- `docs/development.md` said that only the reason is shown with no data folder; corrected in the feature commit.
- `CHANGELOG.md` has no "Unreleased" heading; the line is under "1.1.0 (not released yet)", in "Also fixed".

## Phase 2: the screen says it is there (PR 2)

Branch `feat/screen-signals`, on top of phase 1. Mode: strict TDD (`openspec/config.yaml`). Done: 2.1 to 2.5.

### Commits

- `47e6d8b` `feat: the screen can say it is ready or that it failed` (tasks 2.1 and 2.2)
- `174e52d` `feat(ui): tell the app when the screen is drawn or fails` (tasks 2.3 and 2.4)

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 2.1, 2.2 | `commands/screen.rs` tests, `config_tests.rs`, `tests/log_leaks.rs` | Unit and integration | Existing tests of the two changed files, run after the change | Compile errors and 1 failed | 2, 38 and 1 passed | Both signals; a payload full of planted values | `cargo fmt` only |
| 2.3, 2.4 | `screenSignals.test.tsx`, `main.test.tsx`, `client.test.ts` | UI unit | `client.test.ts` cases already there passed in the RED run | 3 test files failed | 40 passed | Drawn, StrictMode, broken tree, rejected call | None |

RED, Rust (`cargo test -p elepe --all-features --locked`):

```text
--lib: error[E0425]: cannot find value `screen_ready` in this scope
       error[E0425]: cannot find value `screen_failed` in this scope
--test log_leaks: could not find `__tauri_command_name_screen_failed` in `screen`; could not compile (4 errors)
--lib the_webview_may_call (the new module left out for this run):
  FAILED, left has no "allow-screen-failed" and "allow-screen-ready": 0 passed; 1 failed
```

RED, UI (`vitest run` on the three files):

```text
screenSignals.test.tsx: did not load (no ScreenReady, no screenSignals)
client.test.ts > screenApi: TypeError: Cannot read properties of undefined (reading 'ready')
main.test.tsx: both cases failed (no signal sent)
Test Files  3 failed (3); Tests  3 failed | 32 passed (35); Errors  1 error
```

GREEN: `commands::screen` 2 passed, `config_tests` 38 passed, `log_leaks` 1 passed, `log_lines` 5 passed, the three UI files 40 passed.

On the way to GREEN, the case of the tree that throws failed twice for a reason of the test: inside `act`, React 19 throws a render error and does not call `onUncaughtError`. That case now draws without `act`, as the window does.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --lib commands::screen`: 2 passed; `vitest run src/ipc/client.test.ts src/features/screen src/main.test.tsx`: 40 passed |
| Runtime harness | Not run: the development copy was not started. `log_leaks.rs` sends both commands through Tauri's mock runtime and reads the lines from the log files; `main.test.tsx` runs `main.tsx` with a mocked backend. Task 3.1 is the first run of the real copy |
| Rollback boundary | Revert the two commits: two commands, their permissions, and the UI signals |

### Checks

| Check | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1552 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui test` (run alone, with `ELEPE_BROWSER` set) | 209 files; 5409 passed, 4 skipped |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

### Line count

Base: `ce49011`, the head of phase 1. Without `openspec/`: 366 changed lines (357 added, 9 deleted), of which 116 Rust and 250 UI. Limit 800.

### Decisions

- The commands write `the screen is ready` (information) and `the screen reported that it failed` (warning).
- `ScreenReady` sends once, so the second effect run of StrictMode sends nothing.
- A root with its own `onUncaughtError` no longer reports the error by itself, so `tellScreenFailed` writes it to the console of the webview. Nothing of it is sent to the app.
- Added beyond the cases of 2.3: `ui/src/main.test.tsx` holds that `main.tsx` renders `ScreenReady` and passes the handler.

### For phase 3

- `screen_ready` and `screen_failed` are plain functions with no state; phase 3 adds the state they feed.
- `onUncaughtError` covers only what React catches. An error of a script before the render sends nothing and is left to the missing "ready".
- An error thrown by an effect of the first commit can send "ready" and "failed" in either order; the design already makes a failure win.

## Phase 3: the box for a blank or broken screen (PR 3, split 3a and 3b)

Branch `feat/blank-screen-box`, on top of phase 2. Mode: strict TDD. Done: 3.1 to 3.9.

### The wait, measured (3.1)

2026-12-28, development copy (debug build, page from the Vite dev server), from the start line to the ready line of the log:

| Run | Time |
|---|---|
| 1, the first of the day | 1.189 s |
| 2 | 0.836 s |
| 3 | 0.784 s |

Under 10 s, so the wait stays 20 s. No slower machine was available. The first run after an installation cannot be measured here (no installer runs outside CI): **check it in the step 8 rehearsal**.

### Commits and the split

The phase came to 1,018 changed lines, over the limit of 800, so it takes the planned split. The count was made after the last commit and not after each one; the second commit, which then held the state with the task, was divided before anything was pushed. The files did not change (empty diff against the earlier head).

| PR | Commits | Tasks | Changed lines |
|---|---|---|---|
| 3a, up to `f51a290` | `bec6313` `refactor: a box takes its heading, text and links as a value`, `f51a290` `feat: the rules for the box of a screen that does not appear` | 3.2 to 3.5 | 502 (418 added, 84 deleted) |
| 3b, on top of 3a | `7f0b550` `feat: a screen that stays blank or breaks ends in one box`, `b5cf7d9` `docs: a blank screen has a message with the download page` | 3.6, 3.7, 3.9 | 526 (485 added, 41 deleted) |

3a changes nothing the listener sees: nothing drives the state, which carries a reasoned `expect(dead_code)` that 3b removes. The screen box is already in `tests/start_box.rs` in 3a, so 3.8 can be done there.

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 3.4, 3.5 | `start.rs` tests | Unit | `start::` and `commands::screen`: 26 passed | Compile error: no `BoxContent` | 26 `start::` tests passed | Words and links of the screen box | `cargo fmt` |
| 3.2, 3.3 | `screen.rs` state tests | Unit | New file | 15 compile errors (no `Screen`, `Due`, `WAIT_TICKS`, `TICK`) | 13 passed | 13 cases, both orders of ready and failed | None |
| 3.6, 3.7 | `screen.rs`, `commands/screen.rs`, `tests/log_leaks.rs` | Unit, paused time, integration | The state and command tests above | Compile errors: no `ScreenWatch` (lib tests 8, `log_leaks` 1) | lib 713 passed, `log_leaks` 1 passed | 11 driver cases and the order in `run()` | `run()`'s exit handler moved to `on_run_event` for clippy |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --lib screen`; within the full lib run, 713 passed |
| Runtime harness | Not run: the development copy is never armed, and no release copy is started here. `tests/start_box.rs` compiles; its first box, the screen one, was shown on 2026-12-28 and approved by the maintainer from its picture (3.8) |
| Rollback boundary | 3b: revert its two commits, and the signals only write their lines again. 3a: revert its two commits |

### Checks, on the head of 3b

| Check | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1578 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui test` (run alone, with `ELEPE_BROWSER` set) | 209 files; 5409 passed, 4 skipped |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

Head of 3a (`f51a290`), on its own: fmt and clippy pass, `cargo test --workspace --all-features --locked` 1567 passed, 0 failed, 3 ignored. `cargo doc` and the UI checks were not run apart for it; it changes no UI file.

### How ready, failed, the wait and closing meet

- One lock holds the state, and every word and tick is taken under it. It is not held while the box is open.
- A failure is kept for the run, so it wins over "ready" in either order. It gives its box at once, or when the window is shown if it came before.
- What the box does is decided when it is closed: Elepé stays only if the screen is ready, has not failed and Elepé is not already closing.
- One box per run: after a late "ready" kept Elepé open, a later failure writes its line and shows nothing.
- `RunEvent::ExitRequested` and `Exit` tell the watch first, so neither the rest of the wait nor the box asks for anything during the put-back.

### Decisions

- `StartBox` became `BoxContent` (the design's `Notice` is already a trait), with `failed_start` and `screen_not_shown`; `HEADING` became `START_HEADING`.
- The wait is counted in one-second sleeps, so a sleeping computer costs one tick at most.
- The commands keep their two lines; the box's own line is `the screen was not ready in time`, written only when the wait runs out.
- The commands call plain functions, which the unit tests call: a `State` needs a mock app, which the library's unit tests do not start.
- `tests/start_box.rs` shows the screen box first, and its test is now `every_box_one_after_another`.

### Fix after review: the box and "always on top" (3b)

The review took up a risk first left for the rehearsal: the window is transparent, so with "always on top" saved and a blank screen the box would sit behind a window that cannot be seen. Fixed on top, with no commit rewritten (3a is in PR #214): `c48573d` `fix: the box of a blank screen is not hidden behind the window` and `3431aec` `style: wrap a long line in the box test's comment`.

Decision:
- `ScreenWatch` takes a `TopWindow` (`chosen`, `set_on_top`); the app's is `MainWindow`, wired in `lib.rs`. It has no way to write a preference.
- The window is lowered before the box's thread starts. `tao` uses `HWND_NOTOPMOST`, which puts a window that stops being topmost above every other ordinary window, so lowering after the box exists would cover it. A window that is not topmost is not moved.
- Lowering only sends `set_always_on_top`, which does not wait for the main thread, and reads nothing. The choice is read from `PreferencesService::get()` only when restoring, on the box's thread: that lock is held while a save changes the window.
- It is restored only when Elepé stays open. When the box closes Elepé, or Elepé is already closing, the window is left as it is.
- Known edge, not handled: if the screen arrives late and the listener saves a setting while the box is still open, that save applies "always on top" again. The window then has a screen and can be seen.

TDD: new cases in `screen.rs` for the order (lowered, box, choice read, raised), no raise when the box closes Elepé, none while closing, and nothing asked of the window with no box. A first RED was only the missing `TopWindow`. With the trait and no calls, 29 passed and 3 failed on the missing `on top: false`. GREEN: lib 715 passed, `log_leaks` 1 passed. `MainWindow` itself has no test: the mock runtime keeps no window level. The order in `run()` test holds its wiring.

Checks on the new head: fmt and clippy pass; `cargo test --workspace --all-features --locked` 1580 passed, 0 failed, 3 ignored; `cargo doc` passes. `pnpm -C ui test`, `lint` and `typecheck` were not run again: nothing under `ui/` changed. `tests/start_box.rs` was not run.

3b is now 701 changed lines (658 added, 43 deleted), from `f51a290`.

Not seen on a real window: whether the box is visible with "always on top" saved. A development copy shows no box, so it takes a release copy: **check it in the step 8 rehearsal**, with the first run after installing.

## Phase 4: the rules in the core (PR 4, split 4a and 4b)

Branch `feat/update-rules`, on top of phase 3 (`247334e`). Mode: strict TDD. Done: 4.1 to 4.7.

### Commits and the split

The phase came to 1,154 changed lines, over the limit of 800, so it takes the planned split. Each commit is one half.

| PR | Commit | Tasks | Changed lines |
|---|---|---|---|
| 4a | `d53b452` `feat: the rules for looking for a newer version` | 4.1 to 4.4 | 711 (711 added) |
| 4b, on top of 4a | `e709411` `feat: the rules for choosing, downloading and installing an update` | 4.5, 4.6 | 445 (444 added, 1 deleted) |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 4.1, 4.2 | `update/tests.rs`, `testing/tests.rs` | Unit | `elepe-core`: 372 passed | Compile errors: 12 with the version cases alone (no `Updates`, `parse_version`, `Phase`), 32 with the case of the fake | 8 passed | Lengths 32 and 33, five higher, equal and lower versions | `cargo fmt` |
| 4.3, 4.4 | `update/tests.rs` | Unit | The 4.2 cases above | Compile errors: no `look`, `problem`, `Looked`, `resting`, `put_off` (25) | 19 passed | Both kinds of look from every phase at rest | A reasoned `expect` on one test helper |
| 4.5, 4.6 | `update/tests.rs` | Unit and property | The 4.4 cases | Compile errors: no `update`, `not_now`, `skip`, `downloaded`, `failed`, `UpdateAnswer` (45) | 35 passed | Every choice from every phase, choices during a look | Table of the rules in the module documentation |

The GREEN counts are those of `cargo test -p elepe-core --all-features update`, which also selects two older tests with "updates" in their name.

The property test `nothing_downloads_or_installs_without_a_yes_for_that_version` was seen failing against two temporary faults: an install from an offer with no yes, and no check of the version of the file.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core --all-features update`: 35 passed, 0 failed |
| Runtime harness | N/A: nothing calls the machine or the port; no request is possible |
| Rollback boundary | 4b: revert `e709411`. 4a: revert `d53b452`, which also takes out the `semver` dependency |

### Checks

| Check | Result on the head of 4b |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1614 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui test` (run alone, with `ELEPE_BROWSER` set) | 209 files; 5409 passed, 4 skipped |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui notices:check` | pass; `THIRD-PARTY-NOTICES.txt` unchanged, `semver` 1.0.28 was already listed |

4a on its own: fmt, clippy, `cargo test --workspace --all-features --locked` (1598 passed, 0 failed, 3 ignored) and `notices:check` passed before its commit, and `cargo doc` passed with its two files of `update/` put back. It changes no UI file.

### Decisions

- The machine takes no time. Design decision 1 gives the clock to the service, and no task of this phase gives the machine a time.
- One look at a time: `look(asked)` is true only when the caller has to ask the source. A look asked for while an automatic one runs makes that one asked for.
- A look is refused during a download or an install. It waits because the caller asks again when it is still due.
- A yes while a look runs counts as from "offered" and drops the look; its late answer is ignored. A refused yes, "not now" and "skip" count and the look goes on.
- A look that finds an offer or nothing higher clears the last problem, also an automatic one that finds the same version again. The table is silent.
- As the table says, an automatic look that finds a skipped or put off version leaves everything as it was, also an older offer.
- `downloaded` takes the version of the file and refuses another one as `WrongVersion`.
- A yes is answered in this order: under way, no offer, side playing.
- "Higher", "skipped" and "put off" compare the version without its build metadata (`cmp_precedence`).
- `Progress` reports the bytes received so far and the announced size.
- `semver` is `"1"` with default features off.

### For later phases

- Phase 8: write `lastCheck` only when `look` answers true; give the saved skip to `Updates::new`; save it when `skip` answers true. `looked` answers `None` for a look that was dropped, which gets no log line.
- Phase 8: the fake source has no script for a source that never answers or reports in steps; add them with the tests that need them.
- Phase 9: the adapter reads version texts with `parse_version`.

## Phase 5: release overlay and proof of the signed version (PR 5)

Branch `feat/signed-release-proof`, on top of phase 4 (`b22dc1c`). Mode: strict TDD. Done: 5.1 to 5.8.

### What the CLI source says (2.12.1)

Read at the public tag `tauri-cli-v2.12.1`, not built or run. Paths are under `crates/tauri-cli/src/`.

| Question | Answer |
|---|---|
| Does `tauri build` write `version:`? | **Yes.** `bundle.rs:312`: `sign_file(&secret_key, path, Some(settings.version_string()))`. `version_string` is the package version (`crates/tauri-bundler/src/bundle/settings.rs:1229`), from the config or else from `Cargo.toml` (`interface/rust.rs:1072`) |
| Trusted comment | `helpers/updater_signature.rs:161` to `171`: `timestamp:<seconds>\tfile:<file name>`, then `\tversion:<version>` when one is given. Fields apart by tabs, version last |
| `.sig` file | `helpers/updater_signature.rs:142` to `187`: named after the bundle plus `.sig`; holds the base64 of the whole minisign signature box (untrusted comment, signature, `trusted comment: ...`, global signature) |
| `signer generate` | `signer/generate.rs:380` to `391`: `-p/--password`, `-w/--write-keys <path>`, `-f/--force`, `--ci` (also read from `CI`). With `--ci` and no password, an empty one. With `-w` only the two paths are printed (`408` to `411`); the public half goes to `<path>.pub` (`save_keypair`, `updater_signature.rs:91`) |
| What the build reads | `bundle.rs:283` to `300`: `TAURI_SIGNING_PRIVATE_KEY` (the key or a path to it) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. With `--ci` and no password, an empty one |
| Is a public key needed? | **Yes.** `interface/rust.rs:851` to `862`: with `createUpdaterArtifacts` on, no `plugins.updater` section is an error, and `pubkey` is required. A key id that does not match the private key is only a warning (`bundle.rs:313`) |
| `--config <file>` | `lib.rs:50` to `83`: the file is read when the arguments are parsed, so a relative path is from the folder the command runs in |

So design item 3 is as assumed in the source. The CI run still has to show it.

### Commits

- `a45a277` `build: only a release build asks for signed update files` (5.1, 5.2)
- `ba5688c` `build: a script that requires the version in an update signature` (5.3, 5.4)
- `b6d25e6` `ci: the installer is signed with a throwaway key and its version checked` (5.5, 5.6)

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 5.1, 5.2 | `config_tests.rs` | Settings | `config` tests: 38 passed | 1 failed (overlay not found), 39 passed; the absence test is a guard and passed | 40 passed | Every other config, listed from the folder | None |
| 5.3, 5.4 | `config_tests.rs`, `signature_check` | Script, Windows only | The 40 above | 5 failed of 5: the script is not there (exit -196608) | 45 passed | No version, three other versions, three unreadable files, none and two files | `cargo fmt` |
| 5.5, 5.6 | `config_tests.rs` | Workflow text | The 45 above | 2 failed, 46 passed; `no_workflow_reads_a_secret` is a guard and passed | 48 passed | Mask order, one step, deletion, no secrets | `cargo fmt` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --lib config`: 48 passed, 0 failed |
| Runtime harness | The `installer` CI job, not run yet (5.7). Locally: the script run on made-up files in PowerShell 7.7 and Windows PowerShell 5.1 (pass: exit 0; not decodable: exit 1). No installer was built and no key was generated on this machine |
| Rollback boundary | Revert the three commits: the overlay, the script and the workflow steps. No copy changes |

### Checks

| Check | Result on `b6d25e6` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1624 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test` | not run: nothing under `ui/` changed |
| `pnpm -C ui notices:check` | pass, on the content of `ba5688c`; `THIRD-PARTY-NOTICES.txt` unchanged |
| Workflow parsed as YAML; the build step with `bash -n` | pass |
| `check-signature.ps1` with the PowerShell parser, 7.7 and 5.1 | 0 errors |

`a45a277` on its own: fmt, clippy and tests (1616 passed) pass. `ba5688c`: fmt, clippy and tests (1621 passed) pass.

### Line count

Base: `b22dc1c`, the head of phase 4. Without `openspec/` and `Cargo.lock`: 328 changed lines (325 added, 3 deleted). Limit 800, so the planned split 5a and 5b is not needed.

### Decisions

- The signed build **replaces** the ordinary one in the `installer` job, as design section 12 says, so the job builds once. The builds with no key are the `tauri-shell` and `windows` jobs.
- Key, password and build are one step: the password is only a shell variable and the environment of the build. The key files are in `RUNNER_TEMP` and are deleted by a step with `if: always()`.
- The public half goes in a config file made beside the key. Nothing is committed.
- `check-signature.ps1` takes `-Folder` and requires exactly one `.sig` there, so the workflow does not spell the accented file name. It reads the trusted comment and does not verify the signature (that is PR 9).
- The script tests run Windows PowerShell 5.1, which every Windows has; the workflow step runs PowerShell 7.
- `base64` 0.22.1 is a new development dependency of `elepe`, for the made-up files. It was already in `Cargo.lock` and ships already.
- Added beyond the task: a step that lists the sizes in the bundle folder, for 5.7.
- The cache step does not keep the signed files: `rust-cache` (`src/cleanup.ts`, `v2`) keeps only `build`, `.fingerprint` and `deps` of a profile.
- `docs/development.md` is left for 13.11.

### 5.7, measured on 2026-12-28 in the CI run of #218

- The build wrote one signature file. Its trusted comment ends in `version:1.0.0`, and the check said `carries version:1.0.0`. **Version present: the strict rule stays, no fallback is needed.**
- Installer: 6,386,127 bytes. Signature file: 436 bytes.
- Job: 2 min 44 s with a warm cache, of which the signed build takes 91 s. Far from 15 minutes, so the second build of phase 12 may run in every pull request that touches packaging.
- The whole log (512 lines) was searched: no key, no signature text and no password. The step shows its own script, with the names of the variables only.

### For 5.7, in the log of the `installer` job

1. `Build the installer, signed with a throwaway key`: ends with `1 updater signature at:`.
2. `The signature carries the version`: a `trusted comment:` line ending in `version:1.0.0`, then `carries version:1.0.0`.
3. `Size of the installer`: the two files and their sizes. The job's time is on the run page.
4. The whole log: no `dW50cnVzdGVk` (how a key or signature starts in base64), no password (a masked one shows as `***`).

## Phase 6: history that waits until it is written (PR 6)

Branch `feat/history-waits`, on top of phase 5 (`c2c76c7`). Mode: strict TDD. Done: 6.1 to 6.7.

### Commits and the split

499 changed lines, under the limit of 800. Each half of the planned split is one commit, should two PRs be wanted.

| Half | Commit | Tasks | Changed lines |
|---|---|---|---|
| 6a | `90e848a` `fix: keep a history write that fails and try it again` | 6.1 to 6.4 | 426 |
| 6b | `842142d` `fix: a flush says whether the history is written` | 6.5, 6.6 | 73 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 6.1 | `history` filter | Guard | 42 passed | N/A | N/A | N/A | N/A |
| 6.2, 6.3 | `history/tests.rs` | Unit | The 42 above | 6 failed, 40 passed: refused writes were dropped | 45 passed, 1 failed (the 6.4 case) | Refused start, side and finish; a second placement; retry by event and by flush | `cargo fmt` |
| 6.4 | `history/tests.rs` | Unit | The cases above | 1 failed: 4 warnings for one write | 46 passed | A later write that fails is warned about again | `cargo fmt` |
| 6.5, 6.6 | `history/tests.rs` | Unit | The 46 above | 3 failed, 46 passed: a flush answered "written" with a refused write and with no task | 48 passed | Put back and never opened; stuck log; task gone | `cargo fmt` |

The store test `a_write_that_fails_part_way_leaves_nothing_and_can_be_made_again` (`crates/elepe-store/tests/listen_log.rs`) is a guard and passed at once: triggers fail each of the three writes after its row is in place, no trace is left and the retry writes one row.

Three tests of the old behaviour are replaced: `a_start_that_failed_is_tried_again_and_keeps_its_times`, `a_failed_side_holds_the_completion_back_until_it_is_written`, and the old "hearing in full after a lost start" case, now covered by the first and by `a_completion_that_failed_is_retried_when_the_record_goes_back`. `flushing_after_the_task_has_gone_does_not_hang` now also requires the answer "not written".

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib history`: 48 passed, 0 failed |
| Runtime harness | N/A: needs a failing database; the tests are the proof |
| Rollback boundary | Revert `842142d`, then `90e848a` (which also takes out the CHANGELOG line). No stored format changes |

### Checks

| Check | Result on `842142d` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1631 passed, 0 failed, 3 ignored |
| `cargo test -p elepe --all-features --locked --test log_leaks` | 1 passed |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test` | not run: nothing under `ui/` changed |

On 6a: fmt, clippy and `cargo test --workspace --all-features --locked` (1629 passed, 0 failed, 3 ignored) passed before its commit. `cargo doc` leaves out `elepe` and both UI checks read `ui/`, which 6b does not touch.

### Line count

Base: `c2c76c7`, the head of phase 5. Without `openspec/`: 499 changed lines (391 added, 108 deleted).

### Decisions

- The queue is one entry per placement with its waiting writes. Opening the album listen is implied by an entry with no id yet, so it is always first.
- No statement is added to the store and no format changes: each write is one SQLite statement, so an error means nothing was written.
- No limit on the queue: dropping from it would lose history. It grows with the sides a person plays.
- Every event tries each waiting placement once. No timer and no loop, so a failing log is asked only as often as something happens.
- A write is warned about once while it is first in line.
- A flush after the recorder task has gone answers "not written".
- `src-tauri/src/lib.rs` needed no edit: its exit warning already reads `flush_within`, which now tells the truth.
- Exit keeps its bounds (3 s to put back, 3 s to flush). A refused write is not waited on. What is still waiting then is lost, as before, and the warning says so.
- CHANGELOG, under "Also fixed": "If Elepé cannot save what you heard to your history, it now keeps it and tries again while it stays open. Before, it was lost."

### For later phases

- Phase 11: `flush_within` is the step "write the history"; `false` is `HistoryNotWritten`, and the writes stay queued.

## Phase 7: `PutAway` and the hold (PR 7)

Branch `feat/put-away`, on top of phase 6 (`4d6a45a`). Mode: strict TDD. Done: 7.1 to 7.5.

### Commits and the split

448 changed lines, under the limit of 800. Each half of the planned split is one commit, should two PRs be wanted.

| Half | Commit | Tasks | Changed lines |
|---|---|---|---|
| 7a | `a3b698f` `feat: a command that puts the record away unless a side plays` | 7.1, 7.2 | 76 |
| 7b | `5534eb0` `feat: put the record away for an install and hold the turntable` | 7.3, 7.4 | 372 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 7.1, 7.2 | `turntable/tests/commands.rs`, `tests/properties.rs` | Unit, property | `turntable` tests: 282 passed | Build failed: no variant `PutAway` (3 errors) | 284 passed | Idle, cued, needle up, runout, idle with a pause owed, and any order of operations | None |
| 7.3, 7.4 | `runtime/tests/put_away.rs` | Driver, paused time | `runtime` tests: 187 passed | Build failed: no `Hold`, no `PutAwayError`, no `put_away` (12 errors) | 198 passed | Every way the hold ends, every command, a request given up, Spotify errors, driver gone | The command branch of `serve` became `apply`, shared with `put_away`; `cargo fmt` |

Two checks that the tests bite, each undone afterwards: without the `reply.is_closed()` check 1 test failed; without the refusal during the hold 3 tests failed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib put_away`: 11 passed, 0 failed |
| Runtime harness | N/A: nothing sends the request |
| Rollback boundary | Revert `5534eb0`, then `a3b698f`. No stored format, binding or screen changes |

### Checks

| Check | Result on `5534eb0` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1644 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test` | not run: nothing under `ui/` changed |

On 7a: fmt, clippy and `cargo test --workspace --all-features --locked` (1633 passed, 0 failed, 3 ignored) passed before its commit. `cargo doc` of `elepe-core` and both UI checks were run on 7b only; 7b changes nothing they read in `crates/` or `ui/`.

### Line count

Base: `4d6a45a`, the head of phase 6. Without `openspec/` and `Cargo.lock`: 448 changed lines (423 added, 25 deleted). Limit 800.

### Public surface

- `elepe_core::turntable::Command::PutAway`, named `put-away`.
- `runtime::Hold`, `runtime::PutAwayError` (`SidePlaying`, `Stopped`), `DriverHandle::put_away(&Arc<Hold>)`.
- No IPC command and no binding: the screen cannot reach it.

### Decisions

- The driver keeps one `Weak<Hold>`. A second put-back takes the hold over; the update rules allow one install at a time.
- A request is given up when its reply is closed, so the future was dropped, even if the `Arc` lives on. A request given up after the driver started on it still puts the record back, and holds for as long as the `Arc` lives.
- A command refused by the hold answers with the existing `InvalidTransition`, state `idle`.
- The driver tests use `SimPlayer`, the fake player of the other driver tests, and not the `FakePlayback` of task 7.3. They are in a new file.
- No log line and no CHANGELOG line: nothing sends the request yet.

### For phase 11

- Keep the `Arc<Hold>` only in the install step and drop it on every stop. A clone kept elsewhere keeps records refused.
- `Ok` says the record is back, not that Spotify did as asked: `settled()` and the view's `unpaused` follow.
- An eject, and so `put_away`, forgets a runout pause that was waiting to be sent again: the view then says nothing of it. The step "a pause is still waiting" (`PauseWillRetry`) must also read the view **before** `put_away`, or a player that carries on past a side would go unnoticed.

## Phase 8: `update.json`, the clock, looks and downloads (PR 8, four parts)

Branch `feat/update-service`, on top of phase 7 (`6854d44`). Mode: strict TDD. Done: 8.1 to 8.10, and the machine change asked for after phase 4.

### Commits and the split

2,073 changed lines, over the limit of 800. The planned split (8a and 8b) was not enough: each half is cut once more at a commit border, so there are four parts, each under 800.

| PR | Commits | Tasks | Changed lines |
|---|---|---|---|
| 8a-1 | `ee5b98c` `fix: an automatic look keeps the problem of an update that did not go through`, `0863f12` `feat: remember the last look for an update and the skipped version`, `2067ba7` `test: the fake update source can hold a look until it is answered` | 8.1, 8.2, part of 8.3 | 543 |
| 8a-2 | `8bd338e` `feat: look for updates after the start, once a day and on request`, `664c6e0` `feat: a look ends within 15 seconds and writes one line with a code` | 8.3 to 8.6 | 691 |
| 8b-1 | `eb8bd24` `feat: download a chosen update within limits of time and size` | 8.7, 8.8 | 677 |
| 8b-2 | `3d83a0e` `feat: closing gives up a look or a download without waiting` | 8.9 | 230 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| Machine change | `update/tests.rs` (core) | Unit | `update` tests: 35 passed | 1 failed (`None` for `Some(SidePlaying)`), 37 passed; two of the three new tests are guards and passed | 38 passed | Refused yes, failed download, failed install; asked look, new choice, other version | `tell` keeps the problem and its sort together |
| 8.1, 8.2 | `update/file/tests.rs` | Unit, temporary folders | None, new module | Build failed: no `FILE_NAME`, `Remembered`, `UpdateFile` | 10 passed with the filter `update`, 7 of them new | Each kind of wrong value, not JSON and not an object, a folder as the file, a held file | `cargo fmt` |
| 8.3, 8.4 | `testing/tests.rs`, `update/service/tests.rs` | Unit, paused time | The above | Fake: build failed (6 errors, no `hold`). Service: build failed (no `UpdateService`, `Snapshot`) | Fake 21 passed. Service: 23 passed and 1 failed on the arithmetic of the test itself, then 24 passed with the filter `update` | Sleep of the computer, clock set back, skip and "not now" over a restart, no source | `Duration::from_hours` as clippy asks |
| 8.5, 8.6 | `update/service/tests.rs` | Unit, paused time | 14 service tests | 2 failed (`Looking` for `Idle`; no log line) and 1 never ended, so its run was stopped | 17 passed | Asked and automatic, every code of a look | `cargo fmt` |
| 8.7, 8.8 | `testing/tests.rs`, `update/service/tests.rs` | Unit, paused time | 17 service tests | Fake: build failed (5 errors). Service: build failed (no `start`, `changes`, `received`) | Fake 22 passed. Service: 31 passed, after `sleep(ZERO)` in the test helpers became 1 ms | Each limit on both sides, late and ready answers, throttle | `cargo fmt` |
| 8.9 | `update/service/tests.rs`, `tests/log_leaks.rs` | Unit, integration | 31 service tests, `log_leaks` | Build failed: no `close` (4 errors). The leak flows are a guard and passed | 34 passed; `log_leaks` 1 passed | During a look, during a download, with nothing under way | `cargo fmt` |

Checks that the tests bite, each undone afterwards: without dropping the look at a yes, the late answer test at first still passed (it waited long enough for the 15 s limit to drop the look), so it was made stricter and then failed; with a line that logs the offered version, `log_leaks` failed on the planted marker.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib --all-features --locked update::service`: 34 passed, 0 failed |
| Runtime harness | N/A: `run()` does not build the service and no real source exists, so no request can be made |
| Rollback boundary | Revert `3d83a0e`, then `eb8bd24`, then `664c6e0` and `8bd338e`, then `2067ba7`, `0863f12` and `ee5b98c`. No stored format of an earlier version changes |

### Checks

| Check | Result on `3d83a0e` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1690 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test` | not run: nothing under `ui/` changed |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

Part heads: `2067ba7` on its own passes fmt, clippy, tests (1655 passed) and `cargo doc`. `664c6e0` passed fmt, clippy and tests (1672 passed) before its commit. `eb8bd24` passed fmt and clippy; the whole tests ran (1687 passed) before one test was made stricter, after which the 31 service tests and clippy passed. `cargo doc` and the UI checks were not run apart for the last two.

### Public surface

- `update::file`: `UpdateFile` (`in_dir`, `load`, `save_last_check`, `save_skipped`), `Remembered`, `FILE_NAME`.
- `update::service::UpdateService`, a clone being the same service: `new(installed, source, dir, clock)`, `snapshot`, `changes`, `run`, `check`, `start(version, side_playing)`, `not_now`, `skip`, `close`.
- `update::service::Snapshot`: `phase` (`None` is off), `installed`, `offered`, `received`, `total`, `problem`.
- `FakeUpdateSource`: `hold`, `answer_look`, `report`, `finish_download`, `waiting`.

### A late answer of a dropped look or download

The service holds a `watch` sender for the look and one for the download under way. Dropping it gives the work up: its task stops polling and drops the future of the source. An answer that is ready at the same moment is refused under the lock, because its receiver sees that the sender is gone. The drop also wakes whoever waits for that look. Progress goes through a channel made for one download. The check under the lock guards a race of threads that no test can set up.

### Decisions

- The yes takes `side_playing` from the caller: the service knows no driver in this phase.
- `start` answers `None` for "off" and also while Elepé closes. The core `UpdateAnswer` has no `Off`; phase 10 makes the one of the screen.
- A downloaded file of the right version leaves the machine `Installing` and the file is dropped. Phase 11 fills that step.
- A download that closing gave up writes `code="Closed"`: the log delta asks for the end of each download. A dropped look writes no line, as decided in phase 4.
- With no source `update.json` is not read either.
- `update.json` that is JSON but not an object is kept aside, as the other small files do.
- A problem of an update is one set by a refused yes or by a failed download or install. An automatic look still ends the problem of an asked look.
- The machine change and the `Closed` code are now in the design's tables.
- A yes refused for a playing side writes no line yet: 11.1 and 11.5 cover the refusals.

### For phases 9 to 11

- Phase 9: the source reports every chunk through `Progress`, with the bytes so far; the size and silence limits see nothing else. A source must be given up by dropping its future, so it may not move the transfer into a task of its own.
- Phase 10: `start` calls `tokio::spawn`, so `update_start` must be an `async` command; a command on the main thread would panic. `check` too is async. Call `run()` through `tauri::async_runtime::spawn` after the window is shown. Emit `update://state` from a task that reads `changes()`.
- Phase 11: the install step belongs where `downloaded` drops the package. `closed` is in the state and is read under its lock. `close()` must come first in the exit handler.
- Phase 11: `downloaded` lets the download sender go, so `close()` during an install writes no line and gives nothing up. The step has to read `closed` itself.

## Phase 9: the adapter of `tauri-plugin-updater` (PR 9, two parts)

Branch `feat/update-plugin`, on top of phase 8 (`c321e10`). Mode: strict TDD. Done: 9.1 to 9.10.

### 9.1, measured

- `tauri-plugin-updater = "=2.14.1"`, default features off, `rustls-tls` on. It builds against tauri 2.12.1.
- The plugin needs `tauri-plugin` 2.7.1 or newer to build. A plain `cargo fetch` answered that by moving tauri to 2.13.1 and dozens of other packages, so it was undone. The lock was made with `cargo update -p tauri-plugin --precise 2.7.1` first: tauri, tauri-utils, tauri-build, wry, tao, reqwest and rustls keep their versions. Anyone who updates the lock for this crate must do it the same way.
- New in the lock: `tauri-plugin-updater`, `minisign-verify` 0.3.2, `filetime`, `tar`, `xattr`, `osakit`, `objc2-osa-kit` (the last five are of other systems).
- Licences: **none new**. The generator passes with `--fail`. New in the notices: `tauri-plugin-updater`, `minisign-verify` (MIT), `ring` 0.17.14 (Apache-2.0 AND ISC), `getrandom` 0.2.17, `futures-macro`, `futures-sink`, `tempfile`, `tokio-util`.
- Development only, not shipped: `minisign` 0.11.0 (MIT) with its own dependencies.

### 9.2, measured

A scratch test against a server on 127.0.0.1, removed afterwards.

| Question | Result |
|---|---|
| Does the plugin load with no config section? | **No**: `Error deserializing 'plugins.updater' ... invalid type: null, expected struct Config`. It is registered only in phase 13, with its section, and the tests give it a test section |
| Does dropping the download close the connection? | **Yes**: the server read the end of the connection at the moment of the drop. No limit is set on the client |
| Can `on_before_exit` be replaced? | **Yes**: `UpdaterExt::updater_builder` sets `cleanup_before_exit` (`lib.rs:122`) and `UpdaterBuilder::on_before_exit` (`updater.rs:405`) replaces it |
| Requests | `GET` with `accept`, `user-agent: tauri-plugin-updater/2.14.1` and `host`, and nothing else |

### Read in the source at 2.14.1

| Fact | Where |
|---|---|
| A file address without HTTPS is only a warning | `updater.rs:827` |
| The download collects a plain buffer with no limit, then verifies | `updater.rs:881` to `891` |
| Signature first, then the signed version from the trusted comment; strict only with `requireSignedVersion` | `updater.rs:1893` to `1950` |
| `install`: verify (`923`), `extract` (`1015`), hook (`1019`), `ShellExecuteW` (`1037`), `exit(0)` (`1050`) | `updater.rs` |
| Bytes that are no program and no MSI give `InvalidUpdaterFormat` in `extract`, before any file, hook or launch | `updater.rs:1162` to `1170` |
| `current_exe_args[1..]` panics on an empty list; the builder of `UpdaterExt` fills it | `updater.rs:1055`, `lib.rs:96` |
| reqwest 0.13.5 refuses a redirect to plain HTTP with `https_only` | `redirect.rs`, `TowerRedirectPolicy::redirect` |

### Commits and the split

1,070 changed lines, so the planned two parts.

| Part | Commits | Tasks | Changed lines |
|---|---|---|---|
| 9a | `4c33146` `feat: look for a newer version through the updater plugin` | 9.1 to 9.5 | 472 |
| 9b | `f382a30` `feat: download an update and check it against the key and its version`, `4d6b89b` `feat: start the installer with a hook that only writes to the log`, `e563226` `feat: an installer that does not start writes one line with a code` | 9.6 to 9.9 | 642 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 9.4, 9.5 | `update/plugin/tests.rs` | Adapter, local server | None, new module | Build failed: no `PluginSource`, no `problem`. Then the "another version" case alone: 1 failed (`Unknown` for `WrongVersion`), 9 passed | 10 passed | Nine broken answers, equal and lower, four file addresses | `cargo fmt`, two clippy lints in the tests |
| 9.6, 9.7 | the same | Adapter | The 10 above | 7 failed, 10 passed: download is missing | 17 passed, after the chunk test was fixed: it read a channel to its end and never finished | Seven refused files, a dropped connection, every chunk, a drop | `cargo fmt` |
| 9.8 | the same | Adapter, the install part on Windows | The 17 above | Build failed: no `install_problem`, `installer_starting`, `hand_over`, `launching` | 21 passed | Before and after the hook, other bytes, another version | `cargo fmt` |
| 9.9 | the same | Adapter and service | The 21 above | 1 failed (a failed install wrote no line), 23 passed; the look and download cases are guards | 24 passed | A look, a download, an install | `cargo fmt` |

Checks that the tests bite, each undone afterwards: with `requireSignedVersion` off, the unsigned version case failed (the file was taken); with a line that logs the plugin's error text, the look and the download log tests failed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib --all-features --locked update::plugin`: 24 passed, 0 failed |
| Runtime harness | Local stand-in servers inside the tests. No copy registers the plugin |
| Rollback boundary | Revert `e563226`, `4d6b89b`, `f382a30`, then `4c33146`. No stored format changes |

### Checks

| Check | Result on `e563226` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1714 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui notices:check` | pass |
| `pnpm -C ui test`, alone | 209 files, 5409 passed, 4 skipped |
| `cargo build -p elepe --locked`, with no key and no updater settings | pass |

On 9a (`4c33146`): fmt, clippy, the tests (1700 passed, 0 failed, 3 ignored), the notices check and the keyless build passed. `ui/` and the notices are the same there as on `e563226`.

### Public surface

- `update::plugin::PluginSource<R>`: `new(AppHandle<R>)` and the port `UpdateSource`.
- `update::service::code` is now `pub(super)`.
- No IPC command, no binding, no registration in `run()`.

### Not proven by a test

- The real launch, the end of the process and the hook running inside `install`: the step 8 rehearsal. `NotLaunched` is proven only as a mapping; reaching it needs a launch attempt, which no test makes.
- A full disk (`NotSaved` from the write itself): step 8 by hand.
- A redirect to plain HTTP: the tests have no HTTPS server. They prove that the release source sends nothing over plain HTTP; the redirect rule was read in reqwest's source.
- That the builder's hook is replaced: read in the source; our function takes no app handle.
- Linux: the install tests are Windows only, and the code was not built for Linux here. The Ubuntu CI jobs will.
- That the plugin's own `log` lines stay out: by the existing rule that no bridge from `log` exists.

### Decisions

- The adapter refuses a file address that is not HTTPS at the look (`BadAnswer`), so no offer exists.
- Two private flags, both on in `new`, so that a test can serve the answer over plain HTTP and still hold the file to the release rule. The plain constructor exists only in test builds and also ignores proxies.
- Codes: a missing or non-success answer or file is `BadAnswer`; a lost connection is `Unreachable`; any signature that cannot be read or does not match is `BadSignature`; a missing or other signed version is `WrongVersion`.
- A look that finds nothing higher drops the kept `Update`; a failed look keeps it.
- The known rare case stays: a look that found a put-off version can replace the kept `Update`, and a yes to the older offer is then `WrongVersion`.
- The adapter does not force the strict signed version: only the setting does. Phase 13's config test is what holds it.
- The adapter writes the one line for an installer that did not start, with the code.
- `install` runs the plugin on a blocking thread, inside the adapter. A panic there ends as `NotSaved` or `NotLaunched`.
- Default features off also drops the plugin's `system-proxy`. reqwest has it nowhere in this build (Spotify's calls neither), so only proxy environment variables are read, not the Windows proxy settings.

### For phases 10 to 13

- Phase 11: do not add a second `spawn_blocking` for the reason above, and do not write a second line when `install` of the source returns; the service writes lines for its own refusals only.
- Phase 11: `install` needs the `Update` of the last look. The machine takes no look while installing, and after a failure a new yes downloads again.
- Phase 13: register the plugin before anything builds a `PluginSource`: without it `updater_builder()` panics. The plugin and its section must arrive together, because one without the section fails the start.
- Phase 13: **before the first installer**, decide whether the updater should use the Windows proxy settings (`system-proxy`). Copies already out cannot be changed.
- Phase 13: at the first look the plugin makes `ring` the process's TLS provider, so reqwest clients built later (a new Spotify client) use it in place of `aws-lc-rs`. Both are supported by rustls; decide if one provider should be set at start.
- The adapter tests use a plain HTTP address, which the plugin accepts only in debug builds: `cargo test --release` would fail them.

## Phase 10: commands, event and bindings (PR 10, two parts)

Branch `feat/update-commands`, on top of phase 9 (`26398f2`). Mode: strict TDD. Done: 10.1 to 10.5.

### Commits and the split

941 changed lines without `openspec/`, `Cargo.lock` and the bindings, so the planned two parts.

| Part | Commit | Tasks | Changed lines |
|---|---|---|---|
| 10a | `5ebb881` `feat: let the screen ask about updates, with no source in any copy` | 10.1, 10.2 | 710 |
| 10b | `ccbab6b` `feat: tell the screen of every change of the updates` | 10.3, 10.4 | 241 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 10.1, 10.2 | `config_tests.rs` | Unit | The lib tests of phase 9 | 1 failed (the five permissions missing from the list), 47 passed; the `updater:` refusal is a guard and passed | 819 lib tests and 1 bridge test passed | Exact list | None |
| 10.1, 10.2 | `commands/update/tests.rs`, `tests/update_commands.rs` | Unit with a real driver, integration through the IPC bridge | None, new module | Build of the lib tests failed: missing names (`start`, `state`, `not_now`, `skip`, `UpdateSnapshot`, `phase_of`, `problem_of`). The run stopped there, before the bridge test was built. The first run also showed a mistake in the test (`FakeClock` has no `default`), fixed before the code | The same | No source, bad and other versions, two presses, a playing side, a stopped driver, closing, every wire word | `manage_updates` split out of `run()`, which clippy found too long |
| 10.3, 10.4 | `ui/src/ipc/client.test.ts`, `events.test.ts`, `commands/update/tests.rs`, `tests/update_commands.rs` | Unit, integration | `src/ipc` tests | UI: 4 failed, 62 passed (`updateApi` and `onUpdateState` missing). Rust: build failed (no `forward`) | UI `src/ipc` 66 passed; 821 lib tests and 2 bridge tests passed | Throttled progress, no source tells nothing, unlisten, an event through a mock app | `cargo fmt` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --lib --test update_commands`: 821 and 2 passed, 0 failed. `pnpm -C ui exec vitest run src/ipc`: 66 passed |
| Runtime harness | The five commands and the event through Tauri's mock runtime. The development copy was not started: its state is `off` by the wiring and the no-source test |
| Rollback boundary | Revert `ccbab6b`, then `5ebb881`. No stored format changes |

### Checks

| Check | Result on `ccbab6b` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1730 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test`, alone | 209 files, 5413 passed, 4 skipped |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

On 10a (`5ebb881`): fmt, clippy, the tests (1727 passed, 0 failed, 3 ignored), `cargo doc`, lint, typecheck and the UI tests (5409 passed, 4 skipped) passed on the tree that was committed.

### Public surface

- Commands `update_state`, `update_check`, `update_start { version }`, `update_not_now { version }`, `update_skip { version }`; event `update://state` (`commands::update::STATE_EVENT`); `commands::update::tell_windows`.
- Bindings `UpdateSnapshot`, `UpdatePhase`, `UpdateProblem`, `UpdateAnswer`.
- UI: `updateApi` in `ipc/client.ts`, `onUpdateState` in `ipc/events.ts`. No component uses them.

### Decisions

- `update_start` asks the turntable for its state and passes `side_playing` only for the phase `Playing`. When the driver is gone, the command fails with `TurntableStopped` and nothing starts. There is no time limit of its own: the driver answers in the order of its requests, so a late answer is still the true one, and until it comes nothing starts.
- With no source the turntable is not asked and every request answers `off`.
- `update_start` answers `off` while Elepé closes too, as the service gives no answer then.
- A text that is no version answers `noOffer`; for "not now" and "skip" it changes nothing and answers the snapshot.
- The phases and problems are named `UpdatePhase` and `UpdateProblem`, in files of their own: `Phase` is already the turntable's binding. The design showed them inline; the words are the same.
- The progress test of the event is beside the forwarding, in `commands/update/tests.rs`, not in the service tests.
- `run()` of the service is not started and `close()` is not called: with no source the first does nothing, and they belong to phases 13 and 11.

### For phases 11 to 13 and step 7

- Phase 11: `side_playing` at the yes is only `Playing`. A pause still waiting to be sent (`PauseWillRetry`) does not refuse the yes, so the install step must check it, as the phase 7 note says.
- Phase 11: an install that is refused or fails reaches the screen only in the snapshot (`problem`), not as the answer of `update_start`.
- Phase 11: `close()` must come first in the exit handler; the service is managed now.
- Phase 13: `manage_updates` in `lib.rs` gives `None` for every copy; that is where `source_for(identity)` goes, and `run()` is started after the window is shown.
- Step 7: subscribe with `onUpdateState` and then read `updateApi.state()`. The event and an answer of a command can arrive in either order, and nothing in the snapshot says which is newer (there is no revision).
- Step 7: changes that follow each other at once may be told as the last one only.
- Step 7: `update_start` can also reject with an `IpcError` (`TurntableStopped`).

## Phase 11: the install step (PR 11, three parts)

Branch `feat/update-install`, on top of phase 10 (`9e5bd25`). Mode: strict TDD. Done: 11.1 to 11.6.

### Commits and the split

1,422 changed lines without `openspec/`. 11a with its tests was 843 as one commit, so it was cut once more: the wiring first, then the step. Three parts, each under 800.

| PR | Commits | Tasks | Changed lines |
|---|---|---|---|
| 11a-1 | `5bc4b7f` `refactor: give the update service the turntable along with its source` | part of 11.2 | 133 |
| 11a-2 | `d9b0f52` `feat: put the record back and write the history before an update installs` | 11.1, 11.2 | 726 |
| 11b | `6f7c6bd` `feat: a failed install brings the offer back and closing runs no installer`, `719bb26` `feat: a refused or stopped install writes one line with a code` | 11.3 to 11.5 | 607 |

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| Wiring | existing | Unit, integration | 82 passed with the filter `update` after the change | N/A: no behaviour | 1730 passed on `5bc4b7f` | N/A | `cargo fmt` |
| 11.1, 11.2 | `update/service/tests/install.rs` | Service with the real driver and recorder, paused time | 34 service tests | 12 failed, installing did nothing (11 new, 1 changed) | 94 passed with the filter `update`, after two new tests were corrected: the try of an owed pause clears it when the player reads as absent, and a read runs beside the put-back, not after it | Each stop, both sides of the 10 s, slow and stuck history, error of Spotify | `cargo fmt` |
| 11.3, 11.4 | the same, `tests/update_commands.rs` | Service; exit handler through a mock app | The above | 5 failed, 47 passed; in `update_commands` 1 failed, 2 passed. "Closed before the file has arrived" is a guard | 100 passed with the filter `update`, after one test moved the clock a day | Both installer problems, panic in download and install, close at four moments | `cargo fmt` |
| 11.5 | the same, `tests/log_leaks.rs` | Log capture | The above | 3 failed, 54 passed; `log_leaks` 1 failed (two lines missing). The order of an installed update and the silence on closing are guards | 105 passed; `log_leaks` 1 passed | Each code, one line each, no line for the source's own failure | `cargo fmt` |

Checks that the tests bite, each undone afterwards: without the look before the put-back 2 tests failed; without the look after it 1; without `settled()` 1.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib --all-features --locked update`: 105 passed, 0 failed |
| Runtime harness | N/A: no copy has a source, so no offer exists. The real launch is proven only in step 8 |
| Rollback boundary | Revert `719bb26`, `6f7c6bd`, `d9b0f52`, then `5bc4b7f`. No stored format, binding or screen changes |

### Checks

| Check | Result on `719bb26` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1754 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `pnpm -C ui lint` | pass |
| `pnpm -C ui typecheck` | pass |
| `pnpm -C ui test` | not run: nothing under `ui/` changed |
| `pnpm -C ui notices:check` | not run: no `Cargo.toml` or `package.json` changed |

Part heads: `5bc4b7f` passed clippy and the tests (1730 passed; `cargo fmt` changed one line of `service.rs` after that run, then fmt and clippy passed). `d9b0f52` passed fmt, clippy and tests (1742 passed). `6f7c6bd` passed fmt and tests (1749 passed) and clippy. `cargo doc` and the UI checks were run on the last commit only.

### Public surface

- `update::install`: `Listening` (`driver`, `history`) and `Source` (`updates`, `listening`).
- `UpdateService::new` takes `Option<Source>`, so a source cannot be given without the turntable.
- `on_run_event` is public, for the test of its order.
- No IPC command and no binding changed.

### Decisions

- A pause that already waits for a retry stops the update **before** the put-back: the record stays where it is and the pause is still tried.
- The look after the put-back is reached only when a command comes between the first look and the put-back (a lift whose pause fails); that is what its test does.
- A pause that is given up (an error that ends the tries) does not stop the update, as an error of Spotify does not.
- A driver that is gone ends as `Unknown`. A panic in the download or the install ends as `Unknown` too.
- The closed flag is read once, after everything is put away. A step that finds it says nothing and leaves the machine `Installing`, as closing during a download leaves it `Downloading`: the process is ending.
- The service starts no blocking thread: `PluginSource::install` has its own.
- `close()` runs on `ExitRequested` and on `Exit`, as the screen watch does.
- The service tests use a wrapper of `FakePlayback` that can be slow or answer errors.
- No CHANGELOG line: nothing is visible and nothing can start.

### Not proven, and known limits

- The real launch, the end of the process and the hook inside `install`: the step 8 rehearsal.
- Closing Elepé after the flag was read and before the plugin has started the installer (it writes the file first) does not stop the installer, and the plugin then ends the process, perhaps in the middle of the goodbye. The history is written by then.
- A runout pause that fails in the instant between the first look and the put-back would be forgotten by the put-back and not seen.

### For phases 12, 13 and step 8

- Phase 13: `manage_updates` needs a `Source`: the driver of `TurntableService` (it has no accessor yet) and the managed `Arc<RecorderSink>`, both registered by `manage_listening` before it.
- Step 8: rehearse closing Elepé right after the yes, with a slow disk if it can be had.

## Phase 12: one version over another in CI (PR 12)

Branch `feat/update-over`, on top of phase 11 (`c6e5bad`). Mode: strict TDD. Done: 12.1 to 12.4, 12.6, 12.7. **Open: 12.5**, measured on the CI run after the push.

`check-installer.ps1` was not run, and nothing was built or installed on this machine. The script is proven by the CI run only.

### Commits

One PR, no split: 502 changed lines without `openspec/` after `d5337e1`, plus 1 added and 1 deleted in the docs commit.

| Commit | Tasks |
|---|---|
| `bc883e8` `ci: install over a copy as an update does, and name what hangs` | 12.7 |
| `0f64c20` `ci: a higher version is installed over an older one, keeping the listener's files` | 12.1 to 12.3 |
| `d5337e1` `ci: the update checks of the installer prove that they can fail` | 12.4 |
| `docs: the installer job also installs a higher version over an older one` | docs |

### TDD cycle evidence

| Task | Test (`config_tests.rs`) | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 12.7 | 3 new | Script text | `config` tests: 48 | 3 failed, 48 passed: the old loop, the old limit, no function that describes | 51 passed | Limit, order of describe and stop, both waits, no command lines, compiled at the start | `cargo fmt` |
| 12.1 to 12.3 | 3 new, 2 changed | Script and workflow text | 51 passed | 4 failed, 50 passed: no second build, no planting; the check of the signature still read the bundle folder. "Never starts the program" is a guard and passed | 54 passed | Order of the steps, every planted name from the constants of the program | `cargo fmt` |
| 12.4 | 1 new | Script text | 54 passed | 1 failed, 54 passed: no self-check | 55 passed by the full run | Removal, rewrite, old number, and only the expected message counts | `cargo fmt` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --lib config`: all passed |
| Runtime harness | The `installer` CI job, not run yet. Locally: the script parsed with no error, and its window reader (the `Add-Type` text and `Write-Stuck`, taken from the file by the PowerShell parser) read a message box that a throwaway PowerShell process showed: title, two buttons and the text were printed |
| Rollback boundary | Revert the four commits: the script, the workflow, the tests and one docs line. No copy changes |

### Checks

| Check | Result on `d5337e1` |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1761 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `check-installer.ps1` with the PowerShell parser, 7 | 0 errors |
| Workflow parsed as YAML; its bash steps with `bash -n` | pass |
| `pnpm -C ui` checks and `notices:check` | not run: nothing under `ui/`, no `Cargo.toml` or `package.json` changed |

`bc883e8` passed fmt, clippy and the tests (1757 passed), `0f64c20` too (1760 passed).

### The steps of the `installer` job now

Checkout, Rust, cache, pnpm, Node, `pnpm install`, the signed build, the second build (the first is moved aside), delete the throwaway key (also after a failure), the signature check, the sizes, the refusal check, the installer check.

### The hang (12.7)

- Limit: 90 s for each program, from 5 minutes. The whole step takes 8 to 16 s, so one program has many times what it needs on a slow runner or under a virus scan.
- Read in the generated `installer.nsi`: with `/P` and no `/UPDATE` over the same version, `PageReinstall` calls `PageLeaveReinstall`, which reads a radio button that was never made, so it runs the old uninstaller, and opens "Unable to uninstall!" when `elepe.exe` is still there or the uninstaller fails. **Why the file was still there is not proven.**
- Decision: the plain `/P` over the same version is replaced by `/P /UPDATE` (design section 12). The spec scenario "Silent or passive install over an existing copy" is still checked with `/S` and `/P /UPDATE`.

### A passive update and a file it cannot write (read, nothing changed)

Read in `installer.nsi` and `utils.nsh` as CLI 2.12.1 generated them for the released settings.

- **Elepé or another program holds `elepe.exe`:** `CheckIfAppIsRunning` (`installer.nsi:637`, `utils.nsh:35` to `69`) registers the program file only, with the Restart Manager. Passive mode asks nothing and forces the holders to close (`utils.nsh:42` to `47`). If that fails, `Abort $R3` (`utils.nsh:63`) comes before any `File`: the old program is whole, and the window stays with "Failed to kill", since `SetAutoClose` is only reached at the end of the section (`installer.nsi:713`). That the Restart Manager also lists a program that only reads the file is an assumption.
- **A `File` cannot open its target** (`installer.nsi:640`, `644`, `645`): the script sets neither `AllowSkipFiles` nor `SetOverwrite`. By the documented defaults of NSIS (not read here) it shows its own box with Abort, Retry and Ignore (the text is `^FileError` in `English.nlf`), which `/P` does not hide, as passive is not silent.
  - Abort on `elepe.exe`, the first file: nothing has changed. Abort on a later text: the new program with an old text, and Windows lists the old version.
  - Ignore on `elepe.exe`: the installer goes on and writes the new version in the list of Windows (`installer.nsi:678`) while the program is the old one, and `/R` reopens it (`installer.nsi:718` to `728`). That it then offers the same version again follows from its version being built in: an inference.
  - After Abort, Elepé is not reopened: `/R` acts only on success.
- **Half a program:** a failed open leaves the file as it was. A write that stops midway (a full disk, a lost power, a killed installer) could leave a cut `elepe.exe`: an assumption about NSIS, not shown by the script.
- **Repair:** running an installer by hand again copies every file. For the same version the default choice is add or reinstall; for a newer one it is to uninstall first, which keeps the data unless the box is ticked. It fails again while the cause lasts. Not tried.
- `WriteUninstaller` (`installer.nsi:654`) was not looked into.

### What only the CI run can prove

- The second build takes the version 999.0.0: `installer: ...999.0.0_x64-setup.exe`, and the version of the program file is exactly that text. If `ProductVersion` is written another way, the step "install /P of 1.0.0" fails and says what it found.
- The second build and the move work in the bash of the runner.
- The update step passes: `== update to 999.0.0`, then `== The checks of the update can fail` with three `refused:` lines (removal, rewrite, old number), then `== All checks passed`.
- A hang, if one comes: `did not end:`, the processes, the window titles and texts. The reading of windows was tried on this machine only.
- 12.5: the time of the whole job, and no `dW50cnVzdGVk` and no password in the log.

### Decisions

- The second installer is not signed and takes no release overlay: nothing in the check reads a signature of it. The key is still deleted only after both builds.
- The signature check and the size list read the folder the first installer was moved to.
- The second version is the fixed 999.0.0, written by the workflow in `RUNNER_TEMP`; the script requires it to be higher than the version of `Cargo.toml`.
- A database copy under `backups/` is planted too, as app-update names the backups.
- The login is checked for being there under its name, as everywhere in the script: `cmdkey` cannot show the secret, and the only call of the installer on it is a deletion.
- The generated script that is read is the one of the second build; it differs in the version only.
- The version over version part comes after the two install and uninstall runs and leaves the higher version installed: the runner is thrown away.
- One line of `docs/development.md` follows; the rest of the docs is 13.11.

### 12.5, measured on the CI run of PR #232 (added by the orchestrator)

- The `installer` job took 362 s (6 min 2 s), under the limit of 15 min, so it stays on pull requests too. The signed build took 153 s, the second build 100 s, and the install, update and uninstall step 18 s.
- The first installer, 1.0.0, is 6,485,950 bytes and its signature carries `version:1.0.0`. The second, 999.0.0, is 6,481,840 bytes.
- The log has `== update to 999.0.0`, the three `refused:` lines (removal, rewrite, old number) and `== All checks passed`.
- The 583 lines of the log hold no key, no signature text and no password. The word "password" is only in the printed script of the build step.
- Nothing hung in this run. One run does not prove that the hang is gone: it came about once in 16 runs.

## Phase 13: the key, the settings and the engine turned on (PR 13)

### The maintainer's steps, 2026-12-28 (recorded by the orchestrator)

- 13.0: `src-tauri/tests/fixtures/release-key-check.txt`, one line, 67 bytes, LF by `.gitattributes`.
- 13.1 to 13.3, done by the maintainer in their own terminal: the key made with a password, one copy in a private cloud folder and one on a phone, and the test text signed with each copy after fetching it back. No assistant saw the private key or the password.
- 13.4: the public key and the test signature are in `src-tauri/tests/fixtures/`. The orchestrator checked both signatures, one from each copy, against the public key: same key, and both the file and the trusted comment verify. The committed one is from the cloud copy.
- The test signature carries no version on purpose: a copy that asks for signed versions can never take it as an update.

### Phase 13 code and docs

Branch `feat/update-on`, on top of phase 12 (`82a29d5` in `main`). Mode: strict TDD. Done: 13.5 to 13.8 and 13.10 to 13.12. **Open: 13.9**, read on the CI run after the push.

Nothing was built as an installer, no release copy was started and no request left this computer.

### Commits

One PR, no split: 491 changed lines (474 added, 17 deleted) from `main` without `openspec/` and `Cargo.lock`.

| Commit | Tasks | Lines |
|---|---|---|
| `fc0f753` `feat: the settings fix the address, key and signed version of updates` | 13.5, 13.6 | 169 |
| `6b4e1d7` `feat: a release copy looks for updates` | 13.7, 13.8 | 251 |
| `59ede48` `docs: how updates work, the signing key and what is still to prove` | 13.11 | 42 |
| `3184617` `test: the request for an update file holds nothing of the copy or the listener` | 13.12 | 29 |

The three public files are committed byte for byte (compared with the index).

### TDD cycle evidence

| Task | Test | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 13.5, 13.6 | `config_tests.rs`, 4 new in the place of 1 guard | Settings | 55 others passed | 3 failed, 55 passed: no section (`Null`, `nothing to alter`, `None`). The check of the other configs is a guard and passed | 58 passed | 17 altered copies of the section, each refused; a changed text refused by the signature; the comment holds no version | `cargo fmt` |
| 13.7, 13.8 | `tests/update_wiring.rs` (new), `update/mod.rs` (order) | Integration, source order | lib 855 passed after the change | With `source_for` answering none for every copy: 2 failed, 2 passed (release phase `None` for `Idle`; no source) and the order test failed (no timer). Development and unusable settings are guards | 4 passed; lib 855 passed | Release, development, unusable settings, the turntable and history of the app | Both timers moved to `start_timers` |
| 13.12 | `update/plugin/tests.rs`, 1 new | Adapter | `update::plugin` | None: a guard for a request no test looked at | 25 passed | N/A | `cargo fmt` |

**Changed guard from phase 5:** `no_tauri_config_holds_an_updater_section_or_a_key` is now `only_the_base_settings_hold_the_updater_section_and_the_key`, with the section and the key held by the new tests. `the_app_arms_the_wait_once_the_window_is_shown_and_ends_it_first` (`screen.rs`) now looks for the call of `start_timers` after the window is shown.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --all-features --locked --test update_wiring`: 4 passed; `--lib config_tests`: 58 passed |
| Runtime harness | The real wiring under Tauri's mock runtime with the committed settings, the address replaced by one of this computer. The `installer` CI job and the step 8 rehearsal are not run yet. No copy was started |
| Rollback boundary | Revert the four commits: the engine is off again. A leftover `update.json` does no harm |

### Checks

| Check | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | pass |
| `cargo test --workspace --all-features --locked` | 1770 passed, 0 failed, 3 ignored (on `3184617`). `fc0f753`: 1764; `6b4e1d7` and `59ede48`: 1769 |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | pass |
| `cargo build -p elepe --locked` | pass |
| `pnpm -C ui lint`, `typecheck`, `notices:check` | pass |
| `pnpm -C ui test` with Chrome, alone | 5412 passed, 1 failed, 4 skipped. The failure is a 5 s timeout of `scripts/art/sheets/index.test.ts` under load; that file alone: 4 passed. Nothing under `ui/` changed |

### What a release copy does now

1. In `setup`, after the turntable is wired, `source_for` registers the updater plugin and builds `PluginSource`. The service reads `update.json`.
2. When the window has been shown, the timer starts. 10 s later it writes `lastCheck` and asks the release address, with a limit of 15 s.
3. While nothing is published the answer is "not found": `a look for an update failed code=BadAnswer`, no problem is set, the screen shows nothing, and the next look is 24 h later.

### Notes for this phase, answered

- **TLS (note 8).** The Spotify clients are built only at start (`SpotifyAuth::new`, `SpotifyHttp::new` from `ports`), before the first look, and a built client keeps its provider. Nothing builds one later, so `ring` as the default changes nothing today and nothing breaks. No fix.
- **CI (note 9), by reading.** `--config "$keys/public.conf.json"` is merged last, and objects are merged key by key, so the throwaway `pubkey` takes the place of the real one and the rest of the section stays. `check-signature.ps1` reads the `.sig` only. The second build asks for no signed files, so it needs no key. The CLI source is not on this machine, so that a `pubkey` without `createUpdaterArtifacts` asks for nothing is proven by the second build of the CI run (13.9).
- **Proxy (note 7).** Unchanged, written in `docs/development.md` as to be decided before the first installer.

### Threat rows marked N/A (13.10)

Read in the diff of the whole change, from `22e4e1b` to the head, without `openspec/`.

| Row | Result |
|---|---|
| Documentation-like paths | Nothing classifies a file by its path or name. A config test runs the committed `check-signature.ps1` on made-up text files; `check-installer.ps1` runs the installers the CI job built. The updater's own launch of a downloaded file is in the design's second matrix |
| Git repository selection | No Git command is added, in the program, the scripts or the workflow |
| Commit state | Nothing reads or makes commits |
| Push state | Nothing pushes |
| PR commands | Nothing opens or changes a pull request |

### Coverage tables against the tests (13.12)

| Requirement | Tests that exist |
|---|---|
| A development copy never looks | `a_copy_with_no_source_has_no_timer_writes_nothing_and_answers_off`, `with_no_source_every_request_answers_off`, `a_development_copy_has_neither_and_every_request_answers_off` |
| When Elepé looks | `one_look_is_made_10_seconds_after_the_window_is_shown_and_none_before`, `the_updates_are_wired_after_the_turntable_and_start_after_the_window`, `the_next_look_is_due_when_24_hours_of_wall_clock_time_have_passed`, `a_computer_that_slept_looks_within_a_minute_of_waking`, `a_last_look_in_the_future_is_due_and_is_written_over`, `an_asked_look_answers_with_the_offer_up_to_date_or_the_code` |
| Looks and downloads end | `a_look_that_is_never_answered_ends_after_15_seconds`, `a_download_ends_10_minutes_after_it_started`, `a_download_ends_after_30_seconds_with_no_new_bytes`, `a_file_over_200_mib_announced_or_received_ends_the_download` |
| What a look sends | `a_look_sends_nothing_of_the_copy_or_the_listener`, `a_download_sends_nothing_of_the_copy_or_the_listener` |
| Only a higher version | `versions_are_compared_as_numbers`, `an_equal_or_lower_version_is_nothing_higher`, `an_answer_that_is_not_whole_is_a_bad_answer`, `a_file_address_that_is_not_https_is_refused`, `a_release_source_asks_over_https_only` |
| Not now and skip | `not_now_drops_the_offer_until_it_is_asked_for_or_the_next_run`, `not_now_is_never_written_and_the_offer_returns_with_the_next_run`, `a_skipped_version_stays_skipped_after_a_restart`, `a_version_higher_than_the_skipped_one_is_offered`, `a_skipped_version_is_only_offered_when_asked_for` |
| What is remembered | The seven tests of `update/file/tests.rs`, `a_skip_that_cannot_be_saved_holds_for_the_run`, `the_time_of_a_look_is_written_when_it_starts` |
| Nothing without a yes | `nothing_downloads_or_installs_without_a_yes_for_that_version`, `nothing_is_downloaded_without_a_yes`, `after_a_failure_nothing_starts_by_itself_also_after_a_restart` |
| Only a correctly signed file | `a_file_that_is_not_signed_for_the_offer_gives_no_package`, `the_right_file_gives_a_package`, `a_dropped_connection_fails_and_a_new_attempt_works` |
| What every copy trusts | `the_settings_trust_the_release_address_and_key_and_nothing_else`, `any_other_updater_section_is_refused`, `only_the_base_settings_hold_the_updater_section_and_the_key`, `the_key_in_the_settings_is_the_one_the_maintainer_signs_with` |
| One update at a time | `a_second_yes_is_under_way_and_changes_nothing`, `two_presses_give_one_download`, `a_look_that_is_due_during_a_download_waits_for_its_end` |
| Never while a side plays | `a_side_that_plays_is_not_put_away_and_the_player_is_not_asked_anything`, `a_yes_while_a_side_plays_keeps_the_offer_and_downloads_nothing`, `a_needle_dropped_during_the_download_goes_on_and_nothing_installs_later`, `a_drop_or_a_load_queued_behind_the_put_back_is_refused` |
| Put back and history first | `the_record_is_put_back_and_the_history_written_before_the_installer_starts`, `with_nothing_on_the_platter_what_waits_is_still_written`, `history_that_cannot_be_written_stops_the_update_and_waits_on`, `a_player_that_does_not_answer_stops_the_update_after_10_seconds`, `an_error_from_spotify_does_not_stop_the_update` |
| Passive install, files kept | `the_installer_check_keeps_the_listeners_files_over_a_higher_version`; passive mode in the settings tests |
| Failed update leaves Elepé usable | `an_installer_that_does_not_start_brings_the_offer_back_and_is_not_tried_by_itself`, `a_failure_after_the_hook_is_of_the_launch_and_one_before_it_of_the_save`, `an_install_that_fails_before_the_launch_was_not_saved` |
| Closing during an update | `closing_during_a_download_runs_nothing_and_leaves_no_file`, `closing_during_the_put_back_runs_no_installer_and_says_goodbye_as_usual`, `closing_during_the_flush_runs_no_installer`, `the_exit_closes_the_updates_before_anything_else` |
| What the screen can ask | `the_five_requests_answer_through_the_bridge`, `an_offer_made_before_anyone_listens_is_in_the_state`, `no_plugin_command_is_exposed_to_the_webview` |
| release-build, all four | `only_the_release_overlay_asks_for_signed_update_files`, `the_installer_is_signed_with_a_key_made_for_the_run_and_deleted`, `no_workflow_reads_a_secret`, the `signature_check` tests, `the_installer_job_checks_the_signed_version`, `the_workflows_upload_and_publish_nothing`, `the_installer_job_builds_a_second_installer_of_a_higher_version`, `the_installer_check_proves_that_its_update_checks_can_fail` |
| app-launch, screen | `screenSignals.test.tsx`, the tests of `screen.rs`, `commands/screen.rs` and `start.rs` |
| local-log | `nothing_planted_reaches_the_log`, the three `..._writes_a_code_and_nothing_of_the_answer` tests, `an_installed_update_writes_the_look_the_download_and_the_installer_in_that_order`, `before_the_installer_one_line_is_written` |

**Rows, or parts of rows, with no automated proof:**

| Row | What is missing | Where it is proven |
|---|---|---|
| From one version to the next | No question, reopening, nothing plays | Step 8 and the gate. The files are proven by the CI run only |
| No internet (When Elepé looks) | No test times the window; only the order of the start is held | Step 8 by hand |
| A version in the signature; a build with no key; the CI output | No unit test of a real build | CI runs (5.7, 12.5, and 13.9 open) |
| A redirect to plain HTTP | No HTTPS server in the tests | Read in reqwest's source (phase 9) |
| The installer does not launch; a full disk | The launch is never attempted, only the mapping | Step 8 by hand |
| The key matches the release build | Only the committed signature is checked | The gate |
| Nothing visible in this change; the three keys | No test; no component uses the calls | Step 7 |
| app-launch, No internet | No test shows that the box uses no network | The maintainer's look at the box (3.8) |

### Decisions

- `source_for` is in `update/mod.rs` and registers the plugin inside `setup`, so the registration and the source cannot be apart. A plugin that cannot be set up, or a turntable not yet wired, leaves the copy without updates, with `the updates could not be set up` in the log, and Elepé starts.
- `TurntableService::driver` is the accessor phase 11 asked for, for the crate only.
- `run()` was one line over clippy's limit, so the screen's wait and the first look start in `start_timers`, after `window_shown`.
- The signature check uses `minisign-verify` 0.3.2, the crate the plugin checks with, as a development dependency. It was already in `Cargo.lock`.
- **No CHANGELOG line.** A listener sees nothing of the engine yet. Step 7 writes the line, and it should say that Elepé asks GitHub for new versions.

### For steps 7 and 8

- From this merge on, every release build from `main` asks GitHub at start, also the maintainer's own.
- Step 7: the CHANGELOG line, what the listener is told about the look, the subscription order of phase 10.
- Step 8: decide the Windows proxy settings **before the first installer**; the rehearsal list of `docs/development.md`; step 9 carries the privacy note.

### 13.9, read on the CI run of PR #233 (added by the orchestrator)

- All seven checks passed. The `tauri-shell` and `windows` jobs and the second build of the `installer` job have the real public key in the settings and no private key: an ordinary build needs none.
- The signed build used the throwaway key, whose public half replaced the real one for that build. Its signature carries `version:1.0.0`, and `== All checks passed` ends the update check. The job took 325 s and nothing hung.
- The log holds no key and no signature text.
- PR #233 merged on 2026-12-28 as `d6a2888`.

## Phase 14: after the verification

Fixes for W1 and S1 of `verify-report.md`, on `fix/screen-box-second-launch`.

### TDD cycle evidence

| Tasks | Test files | Layer | RED | GREEN | Refactor |
|---|---|---|---|---|---|
| 14.1, 14.2 | `screen.rs`, `start.rs`, `tests/second_launch.rs` | Unit, integration (mock runtime) | With inert stubs: lib 857 passed, 4 failed (window raised over the box, box not looked for, own dialog not recognised); `second_launch` 2 passed, 1 failed (`Timeout`, box not raised) | lib 861 passed; `second_launch` 3 passed | One `wait_for` helper in the screen tests; a clippy name |
| 14.3, 14.4 | `config_tests.rs` | Unit (source text) | With a guard that finds nothing: the altered-text test failed on `.pubkey(other)` | 2 passed | `cargo fmt` |

`with_no_box_open_a_second_launch_brings_the_window_forward` passed already in RED: it holds what was there before.

### Checks

- `cargo fmt --all --check`: exit 0.
- `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`: finished with no warning.
- `cargo test --workspace --all-features --locked`: no failure; lib 863 passed; the ignored tests were not run.
- `cargo doc` of the workspace without `elepe`, warnings denied: finished.
- No manifest and nothing under `ui/` changed. Linux was not compiled here: the Ubuntu job of the CI is the check.

### Work unit evidence

| Unit | Focused test | Runtime harness | Rollback |
|---|---|---|---|
| W1 | `cargo test -p elepe --test second_launch`: 3 passed | Tauri mock runtime; a real box only by hand (14.6) | The `fix:` commit |
| S1 | `cargo test -p elepe --lib loosen`: 2 passed | N/A: it reads source text | The `test:` commit |

### Notes

- No new dependency: `winsafe`, already there, lists the windows. No new feature of it either.
- The box is found by process id, dialog class and visibility, so `start/dialog.rs` needs no thread id from the thread that draws.
- A box closed before it could be seen is not replaced by the window: that launch then raises nothing.
- The guard reads text, so it names words. A way to loosen trust that uses none of them, or one in another file, is not seen.
- 14.6 is open.
