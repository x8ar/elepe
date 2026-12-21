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
