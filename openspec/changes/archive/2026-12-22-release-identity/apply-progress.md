# Apply progress: release-identity

Mode: Strict TDD (`cargo test --workspace`). Delivery: ask-on-risk, one PR per slice, stacked to `main`, 400-line budget, no size exception.

## Status

PR 1: tasks 0.2 and 1.1 to 1.4 are done. Task 0.1 (USER) has to happen before task 1.5, the first `pnpm tauri build`. Tasks 1.5 and later are not started.

| Task | State | Commit |
|------|-------|--------|
| 0.2 Green baseline | Done | none |
| 1.1 Version from Cargo only | Done | `abec975` build: take the version from Cargo only |
| 1.2 Installer and its details | Done | `e04c1a1` build: settle the installer and its details |
| 1.3 Docs: version and no log | Done | `f6bbad8` docs: say where the version is and that there is no log yet |
| 1.4 PR 1 size and gates | Done | none |

## Baseline (0.2)

Before any code change, on `23a08bf`:

| Gate | Result |
|------|--------|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | 845 passed, 0 failed, 1 ignored (24 result lines) |
| `cargo doc` with `-D warnings`, excluding `elepe` | pass |

## TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 1.1 | `src-tauri/src/config_tests.rs` | Unit | 845 baseline | `no_tauri_config_holds_a_version`: `tauri.conf.json holds a version`, left `Some("1.0.0")`, right `None`. 9 passed, 1 failed | 10 passed | Manifest guard over `package.json`, `ui/package.json` and every crate manifest, passing from the start | None needed |
| 1.1 | `src-tauri/tests/identity.rs` | Integration (mock runtime) | new file | compile error `E0425: cannot find function context in crate elepe_lib` | 1 passed | Single: one possible value | None needed |
| 1.2 | `src-tauri/src/config_tests.rs` | Unit | 10 of 10 | targets left `"all"`, right `["nsis"]`; publisher left `Null`, right `"x8ar"`. 11 passed, 2 failed | 13 passed | Two tests: installer type and scope, then publisher and details. Name guard passing from the start | None needed |
| 1.3 | none (docs only) | n/a | n/a | n/a | n/a | n/a | n/a |

## Gate results

Gate set G passed before each of the three code and docs commits, and again on the tip `f6bbad8`.

| After | `cargo test --workspace` | fmt, clippy, doc |
|-------|--------------------------|------------------|
| 1.1 | 848 passed, 0 failed, 1 ignored | pass |
| 1.2 | 851 passed, 0 failed, 1 ignored | pass |
| 1.3 | 851 passed, 0 failed, 1 ignored | pass |
| 1.4, tip | 851 passed, 0 failed, 1 ignored | pass |

No generated binding changed.

## PR 1 size (1.4)

`git diff --stat main...HEAD -- ui` is empty. `git diff --numstat main...HEAD -- . ':!openspec'`: 121 added, 7 deleted, 128 authored lines, under the 400 budget.

## Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused tests | `cargo test -p elepe --lib config_tests`: 13 passed. `cargo test -p elepe --test identity`: 1 passed |
| Runtime harness | The mock runtime test reads the real build-time context. The installer build is USER procedure B (task 1.5), pending |
| Rollback boundary | Revert the three commits: `tauri.conf.json`, `lib.rs` (`context`), the config tests, `tests/identity.rs` and `docs/development.md`. Same identifier and folder, no data touched |

## Notes

- `context()` needed no new `expect_used` allowance. The one on `run()` stays as it was.
- Task 1.6 is undecided until 1.5 shows whether the CLI takes the workspace version.
- No app was run, no installer was built and nothing was pushed.

## Task 0.1 (USER, procedure A), done

- 2026-12-21: with the maintainer's OK, the program in `target\release` was copied to a dated `program-1.0.0-<stamp>` folder in the aside folder. It was built on 2026-12-20 and its version details say 0.1.0, because it was built before the version was set to 1.0.0. Since then only two code comments changed on `main`, so it behaves as `v1.0.0`.
- The copy is byte for byte the same as the original (`cmp`, and SHA-256 starting `75ee6899602a602b`).
- `Get-FileHash` was not found when Windows PowerShell 5.1 was started from Git Bash. Run the live procedures in PowerShell 7 (`pwsh`) or in a normal PowerShell window.
- 2026-12-21: the copy was opened after the old process was closed, and the maintainer confirmed it shows their shelf. They listen with this copy until the data copy is done.

## Task 1.5 (USER, procedure B), result

- 2026-12-21, on the PR 1 tip, after task 0.1: `pnpm tauri build` passed (exit 0). It did not stop on mismatched Tauri package versions, so `--ignore-version-mismatches` was not needed. The first run downloaded NSIS 3.11 and `nsis_tauri_utils` 0.5.3, both hash-checked by the CLI.
- Exactly one installer, `Elepé_1.0.0_x64-setup.exe` (5.79 MiB). The CLI takes the workspace version.
- `elepe.exe` version details: product name and file description `Elepé`, company `x8ar`, copyright `Copyright (c) 2026 x8ar`, file and product version `1.0.0`.
- Installer version details: product name and file description `Elepé`, copyright as above, file and product version `1.0.0`. Its company field is empty. The spec does not ask for it, and the publisher in Windows' list of apps is checked in task 3.3.
- The `é` is U+00E9 in the product name of both files and in the installer's file name.
- The CLI warns that `dev.elepe.app` ends with `.app`. PR 2 replaces that identifier.
- The installer was not run, and the new `target\release\elepe.exe` was not opened: both still use the old identifier.

## Task 1.6

N/A: task 1.5 shows that the CLI takes the workspace version.

## Tasks 1.7 and 1.8

- PR #96 opened with the maintainer's OK; CI green on all four jobs. Merged on the maintainer's word on 2026-12-21 (`main` at `cb1db21`).

# PR 2, the identity

Branch `feat/release-identity-2`. **Stopped after task 2.2: the running count is 402, over the 400 budget.** Tasks 2.3 and 2.4 are not done.

| Task | State | Commit |
|------|-------|--------|
| 2.1 Every caller names its login | Done | `00e90d2` feat(auth): make every caller name its login |
| 2.2 Final identifier and development copy | Done | `d4426fb` feat: give Elepé its final identifier and a separate development copy |
| 2.3 Docs: the two copies | Not started | none |
| 2.4 Size and gate check | Not done (waits for 2.3 and the split) | none |

## PR 2 TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 2.1 | `crates/elepe-spotify/src/auth/token_store.rs` | Unit (fake store) | 851 passed, 1 ignored | compile errors `E0433: cannot find type Login` and `E0599: no associated function or constant named for_login` | `cargo test -p elepe-spotify --lib`: 50 passed, 1 ignored | Both logins' names, clearing in both directions, store contract (guard) | `cargo fmt` only |
| 2.2 | `src-tauri/src/config_tests.rs` | Unit | 382 passed (`-p elepe`) | run alone: `the_identifier_is_the_released_one` failed, left `"dev.elepe.app"`, right `"x8ar.elepe"`. 13 passed, 1 failed | passed | Single: one possible value | None needed |
| 2.2 | `src-tauri/tests/identity.rs` | Integration (mock runtime) | same | `E0432: could not find identity in elepe_lib`; `E0061: this function takes 0 arguments` | 2 passed | Release and development folders | None needed |
| 2.2 | `src-tauri/src/preferences/tests.rs` | Unit (temp folder) | same | `E0599: no associated function or constant named in_dir` | passed | Single: the folder is the input | None needed |
| 2.2 | `src-tauri/src/identity.rs` | Unit | new file | `E0433: cannot find type Identity` and `Login` | 3 passed | Both arms of `of_build`, plus `current` | None needed |

## PR 2 gate results

Gate set G passed before each commit.

| After | `cargo test --workspace` | fmt, clippy, doc |
|-------|--------------------------|------------------|
| before 2.1 | 851 passed, 0 failed, 1 ignored | not run |
| 2.1 | 854 passed, 0 failed, 1 ignored | pass |
| 2.2 | 860 passed, 0 failed, 1 ignored | pass |

`cargo build -p elepe --example side` passed. The `rg` checks of 2.1 and 2.2 find nothing. No file under `ui/` and no generated binding changed.

## PR 2 size

`git diff --numstat`, outside `openspec/`:

| Range | Authored lines |
|-------|----------------|
| `main...00e90d2` (2.1) | 219 (191 added, 28 deleted) |
| `main...d4426fb` (2.1 and 2.2) | 402 (355 added, 47 deleted) |
| `00e90d2..d4426fb` (2.2 alone) | 185 |

The docs of 2.3 are still to come. With the escape hatch, `00e90d2` ships as its own PR, and 2.2 and 2.3 stack on it, well under 400.

## PR 2 work unit evidence

| Evidence | Value |
|----------|-------|
| Focused tests | `cargo test -p elepe-spotify`: pass, 1 ignored. `cargo test -p elepe`: pass |
| Runtime harness | Mock app with the real context resolves both folders. No app or example was run. Live checks are USER procedures C to E |
| Rollback boundary | 2.2: revert `d4426fb`. 2.1: revert `00e90d2`. No data is touched |

## PR 2 safety

- The `keyring` default builder is one global for the test binary. Every keyring test builds its store through one helper, which installs the fake and checks the entry is fake before any write. Nothing sets the builder back, and no test installs another one.
- No test opened the listener's or the development folder. `%LOCALAPPDATA%\x8ar.elepe` and `x8ar.elepe.dev` did not exist after the last `cargo test`.
- The ignored OS round trip was not run.

# PR 2, docs and slices

Tasks 2.3 and 2.4 are done. This section replaces the "Stopped after task 2.2" note above. Delivery decision (orchestrator, from the escape hatch in `tasks.md`): PR 2 ships as two PRs stacked to `main`.

| Task | State | Commit |
|------|-------|--------|
| 2.3 Docs: the two copies | Done | `2eaec77` docs: explain the two copies |
| 2.4 Size and gate check | Done | none |

TDD: docs only, so there is no test, RED or GREEN for 2.3 and 2.4.

## Slice boundaries

| PR | Commits | Base | Authored lines outside `openspec/` |
|----|---------|------|------------------------------------|
| 2a | up to and including `00e90d2` (task 2.1) | `main` (`cb1db21`) | 219 (191 added, 28 deleted) |
| 2b | everything after `00e90d2`: `d4426fb`, `904f46b`, `2eaec77` and the planning commit that records this | `main`, after PR 2a merges | 245 (216 added, 29 deleted) |

`main...HEAD` is 462 (406 added, 56 deleted), which is why it is split. Both PRs are under 400.

## Gate results on the tip `2eaec77`

| Gate | Result |
|------|--------|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | 860 passed, 0 failed, 1 ignored (25 result lines) |
| `cargo doc` with `-D warnings`, excluding `elepe` | pass |

`git diff --stat main...HEAD -- ui` is empty. After the last `cargo test`, neither `%LOCALAPPDATA%\x8ar.elepe` nor `x8ar.elepe.dev` existed. No app, installer or example was run, and nothing was pushed. Gates ran on the tip only; PR 2a's tip `00e90d2` was checked when task 2.1 was committed.

## Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused tests | N/A (docs only). `rg "dev\.elepe\.app" README.md CLAUDE.md docs` finds one line, in `docs/development.md`, which names the folder as the one of 1.0.0 |
| Runtime harness | N/A: no runtime boundary |
| Rollback boundary | Revert `2eaec77`: `docs/development.md`, `docs/roadmap.md`, `CLAUDE.md` |

## Notes

- `README.md` and the headers of the three examples needed no change.
- `docs/development.md` says that `tauri build --debug` makes a release copy. `design.md` marks this as inferred, and no live check covers it.
- That logging out in development leaves the released app logged in is live check 5.4, still pending.

## Task 2.5, PR 2a

- PR #97 (task 2.1, `00e90d2`) opened with the maintainer's OK; CI green on all four jobs. Merged on the maintainer's word on 2026-12-21.
- `docs: keep only the build commands that were checked` (`49bbdd3`) drops the `pnpm tauri build --debug` row and trap from `docs/development.md`: the design marks that claim as inferred and no check covers it.

## Task 2.5 and 2.6, PR 2b

- PR #98 opened with the maintainer's OK; CI green on all four jobs. Merged on the maintainer's word on 2026-12-21 (`main` at `df3be8c`); CI on `main` green on all four jobs.

## Tasks 3.1 to 3.3 (USER), installer test, 2026-12-21

- 3.1: `pnpm tauri build` from `main` at `df3be8c`, exit 0, no version mismatch stop and no identifier warning. One installer, `Elepé_1.0.0_x64-setup.exe` (5.80 MiB); `elepe.exe` reports 1.0.0.
- 3.2: before installing, no Elepé was running, the new data folder, the program folder and both registry keys did not exist, and the Client ID was set for the user. The 4 files of the old folder were hashed. The session token was not elevated (not in the Administrators role). The maintainer ran the installer with the suggested folder: no administrator prompt, and the app opened logged in.
- 3.3, by command: the program folder `Elepé` holds `elepe.exe` and `uninstall.exe`; the uninstall entry shows `Elepé`, 1.0.0, publisher `x8ar`, the install folder and the home page; the publisher key points to the install folder; one Start menu entry with AppID `x8ar.elepe`, named `Elepé`; the shortcut targets the installed program; `%LOCALAPPDATA%\x8ar.elepe` holds `elepe.db`, `-wal`, `-shm`, `preferences.json` and `EBWebView`; nothing named for Elepé was created in the roaming folder; `x8ar.elepe.dev` does not exist; the old folder's 4 hashes are unchanged; the installed program reports 1.0.0.
- 3.3, by eye (maintainer): two settings changed, the app closed and opened again from the Start menu, and both stayed. Settings, Apps lists `Elepé` with the accent, version 1.0.0 and publisher `x8ar`. On the first open the settings were the defaults and the history showed no album heard in full, while recent plays came in from Spotify. Nothing was carried over from the old folder.

## Tasks 3.4 to 3.6 (USER), 2026-12-21

- 3.4: run again over the install, the installer said Elepé was already installed and offered to reinstall, add components or uninstall. The maintainer uninstalled from Settings, Apps with "Delete the application data" unticked. Afterwards the program folder, the shortcut, the Start menu entry and the uninstall key were gone; `%LOCALAPPDATA%\x8ar.elepe` and the publisher key stayed.
- 3.5: the maintainer installed into `Elepé-check`; the uninstall entry and the publisher key pointed there. Run again, the installer suggested `Elepé-check` by itself (screenshot seen by the orchestrator), so a later installer reads the accented key back. The maintainer reinstalled, then uninstalled with the box unticked: no program folder, uninstall key or Start menu entry was left. The publisher key held only the test folder and the installer language (1033); it was removed after the uninstall key was confirmed gone.
- 3.6: `pnpm tauri build --no-bundle` from `main` at `df3be8c`, exit 0. The orchestrator opened the program once: it touched `elepe.db-shm` in `%LOCALAPPDATA%\x8ar.elepe`, and `x8ar.elepe.dev` was not created. Closed with a normal window close.
- The accent passed every check, so Phase 4 does not apply.

## Observation during task 5.1, 2026-12-21: the listener was logged out

- When the 1.0.0 program was opened again for the D1 numbers, it showed that Spotify's request quota was used up, then fell back to "Connect to Spotify".
- The credential entry `spotify-refresh-token.elepe` no longer exists (entry names listed with `cmdkey /list`, no secrets read). Elepé deletes it only on Log out (not pressed) or when the token endpoint answers `invalid_grant` (`ensure_token` in `crates/elepe-spotify/src/auth/mod.rs`).
- Cause not proven, because there is no log yet. Most likely: Spotify rotates refresh tokens, and a token that had already been replaced was sent again, so Spotify answered `invalid_grant`. Today four programs used the same login one after another: the 1.0.0 copy, the installed app, the `--no-bundle` program and the 1.0.0 copy again. The quota was spent by full shelf loads into empty databases (installed app, `--no-bundle` program).
- No data was lost: the shelf and history are in the database files, which the login does not touch.
- Follow-ups: the log change should write when and why the stored token is cleared (no secret); the single-instance change should stop two copies from refreshing the same login at once.
- D1 numbers (from the 1.0.0 program, before the copy): shelf total 39 albums; history 6 pages at size x2; window size x2.

## Tasks 5.1 to 5.3 (USER, DATA), 2026-12-21, each step on the maintainer's word

- 5.1: D1 numbers above. With every copy closed, the old folder held `elepe.db`, `-wal`, `-shm` and `preferences.json`, none of them open. It was copied whole to a dated `data-backup-<stamp>` folder in the aside folder; the 4 hashes are equal.
- 5.2, D3: the new folder held only the installer test's files, created and written between 15:23 and 15:39 that day. It was moved whole to `installer-test-<stamp>` in the aside folder; nothing was deleted, and the target was then absent.
- 5.2, D4: `elepe.db`, `elepe.db-wal`, `elepe.db-shm` and `preferences.json` were copied as one set into a new `%LOCALAPPDATA%\x8ar.elepe`; each copy has the hash of its source and the target holds no other file.
- 5.3: the orchestrator opened the `--no-bundle` program from `main` at `df3be8c`. The listener logged in again (the entry `spotify-refresh-token.elepe` exists again). The maintainer confirmed: 39 albums, 6 history pages at x2, window size x2, all as noted from the 1.0.0 program. The quota message was still shown. After the run, the old folder still equals the backup, and `x8ar.elepe.dev` does not exist. The old folder, the backup, the installer test folder and the 1.0.0 program are kept.
- Seen at login: the browser showed a refused connection at the `/callback` page while the login itself succeeded. The loopback listener answers one `GET /callback` and then closes the port (`crates/elepe-spotify/src/auth/loopback.rs`, unchanged by this change), so a second load of the callback page by the browser finds it closed. Follow-up for the Client ID and setup guide change, which reworks the login flow.
