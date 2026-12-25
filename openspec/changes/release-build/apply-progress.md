# Apply progress: release-build

Mode: Strict TDD. Delivery: three PRs, stacked to `main`.

## State

- PR 1 (phases 1 and 2) is merged: #175, `main` at `c375b63`.
- PR 2 (phases 3 to 5) is on the branch `feat/uninstall-box`, stacked on `feat/release-build`. Tasks 3.1 to 5.2 are done, on 2026-12-25. Nothing was pushed.
- **STOP C.** The maintainer pushes `feat/uninstall-box` and opens PR 2 (task 8.2). The red proof waits on the local branch `proof/installer-red`.
- Next: tasks 5.3 to 5.5, which need the results of the installer runs.

## Commits

| Commit | Tasks |
|---|---|
| `2aa2dd7 ci: pin the exact Rust version` | 1.1, 1.2 |
| `010621f ci: check Windows` | 1.3, 1.4 |

## Rust version

**1.101.0** (`4fe83d837`, 2026-12-22). It is the version under `[pkg.rust]` in `channel-rust-stable.toml` (channel date 2026-12-24), read on 2026-12-25. The fallback to 1.99.0 was not needed: format, clippy and `cargo doc` pass with no code or lint change. `rustup` installed it on this machine from `rust-toolchain.toml`, and `rustc --version` in the worktree reports 1.101.0.

## TDD Cycle Evidence

All tests are in `src-tauri/src/config_tests.rs` (unit, they only read text). Command: `cargo test -p elepe --lib config_tests`.

| Task | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|
| 1.1, 1.2 | 15/15 | 15 passed, 4 failed: `the_toolchain_file_names_an_exact_version` ("stable is not X.Y.Z"), `no_workflow_asks_for_a_rust_version`, `every_job_that_runs_cargo_installs_the_toolchain_first` ("job rust of ci.yml"), `a_change_of_the_rust_version_checks_the_shell` | 19/19 | Four tests, one for each rule | Shared helpers `repo_text`, `workflows`, `jobs`, `filter_paths` |
| 1.3, 1.4 | 19/19 | 19 passed, 1 failed: `windows_is_checked_on_a_fixed_image` ("no windows job on windows-2025") | 20/20 | The toolchain test from 1.1 now covers the new job too | None needed |
| 1.5 | N/A | N/A (gates only) | See below | N/A | N/A |

No YAML crate was added. The workflow is read as text, with comment lines left out.

## Gates (1.5, this Windows machine, 1.101.0)

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0: 1388 passed, 0 failed, 3 ignored |
| `RUSTDOCFLAGS="-D warnings" cargo doc --workspace --exclude elepe --no-deps --all-features --locked` | exit 0 (extra: the Ubuntu `rust` job runs it) |
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 198 files, 4873 passed, 4 skipped |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |

Each of the two commits also passed `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace` before it was made.

## Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib config_tests`: 20 passed, 0 failed |
| Runtime harness | The `windows` job in CI. Not run yet: it needs the push (STOP A) |
| Rollback boundary | Revert the two commits: `ci.yml`, `rust-toolchain.toml`, `config_tests.rs`, `README.md`, `docs/development.md`. No app code |

## Line count

`git diff --numstat main...HEAD` without `openspec/` and `Cargo.lock`: 186 added, 10 deleted, **196** (limit 800).

## For the first CI run

Not proven here, to be read in phase 2:

- `rustup toolchain install` with no name on both runner images (fallback: `rustup show`, task 2.2).
- Ubuntu has Unix-only code that 1.101.0 has not linted on this machine.
- `aws-lc-sys` uses the `prebuilt-nasm` feature in the lockfile's build, and this machine builds it with no NASM, so no NASM step is expected.
- The runner's temporary folder is a short (8.3) path. `log_leaks.rs` already adds both the written and the resolved path.
- A pull request restores no cache for the `windows` job until a run on `main` has saved one.

## Deviations

None from design or tasks.

## Phase 2: the first Windows run

Run <https://github.com/x8ar/elepe/actions/runs/51743485655>, reported by the maintainer. All jobs passed.

| Job | Duration |
|---|---|
| `windows` | 7 min 23 s |
| `rust` | 1 min 29 s |
| `tauri-shell` | 3 min 25 s |
| `ui` | 2 min 27 s |

- Windows tests: 1388 passed, 0 failed, 3 ignored, the same as locally.
- `rustup toolchain install` read the file and installed 1.101.0 on Windows and on Ubuntu, the same as local `rustc --version`. Task 2.2 was not needed.
- Nothing failed, so task 2.3 needed no fix.

## PR 2: phases 3 to 5

### Commits

| Commit | Tasks |
|---|---|
| `6632acb feat(installer): ask before deleting and remove the Spotify login` | 3.1 to 3.4 |
| `a923f3c ci: build, install and uninstall the installer on Windows` | 4.1 to 4.5 |
| `cf6f888 docs: what uninstalling keeps and deletes` | 5.1 |

### TDD Cycle Evidence

All tests are in `src-tauri/src/config_tests.rs` and only read text. Command: `cargo test -p elepe --lib config_tests`.

| Task | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|
| 3.1 to 3.4 | 20/20 | 20 passed, 7 failed: the settings, the login, both conditions, the question, the refusal message, the texts and ASCII | 27/27 | One test for each rule | Shared helper `hook_macro` |
| 4.1 to 4.5 | 27/27 | 27 passed, 5 failed: both refusals, the `installer` job, the `packaging` filter, ASCII now over four files | 32/32 | `the_workflows_upload_and_publish_nothing` is a guard: it passed from the start | None needed |
| 5.1 | N/A (documents) | N/A | N/A | N/A | N/A |
| 5.2 | 32/32 | Red proof: 31 passed, 1 failed (`both_hooks_act_only_on_a_ticked_box_outside_an_update`) with the line removed, restored after | N/A | N/A | N/A |

### What was checked without running anything

- `check-installer.ps1`: only parsed, with `Parser::ParseFile` (PowerShell 7.7.1): 0 errors.
- Its patterns for the generated script were copied into a throwaway script that only reads text, and tried on the script CLI 2.12.1 generated for 1.0.0 with the hook's include line added: every pattern matches once, in order, and the 27 text names are equal both ways.
- `hooks-test.nsi`: compiled with the local makensis, `-V2 -WX`, with `IDNO` and with `IDYES`, both exit 0, and also with the red proof applied. The programs were deleted without being run.
- `English.nsh` against `English.nsh` of tag `tauri-cli-v2.12.1`: three lines differ.
- `RUSTFLAGS="-D warnings" cargo check --release -p elepe --features tauri/custom-protocol --locked`: exit 0.

### Gates (5.2, this Windows machine, 1.101.0)

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0: 1400 passed, 0 failed, 3 ignored |
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 198 files, 4873 passed, 4 skipped |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |

Each commit also passed `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace`.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib config_tests`: 32 passed, 0 failed |
| Runtime harness | The `installer` job in CI. Not run yet: it needs the push. Never on this machine |
| Rollback boundary | Revert the three commits: `src-tauri/windows/`, `tauri.conf.json`, `ci.yml`, `config_tests.rs`, `CHANGELOG.md`, `docs/`. Nothing stored changes format |

### Line count

`git diff --numstat feat/release-build...HEAD` without `openspec/` and `Cargo.lock`: 725 added, 3 deleted, **728** (limit 800). The largest parts are `check-installer.ps1` (272) and the config tests (256). Above the design's 430 to 580.

### Red proof (task 5.5)

`proof/installer-red` is one commit, `test: temporary red proof, do not merge`, on top of the head of `feat/uninstall-box`. It removes `${AndIf} $UpdateMode <> 1` from `NSIS_HOOK_POSTUNINSTALL`. In CI the `installer` job must fail at the case `answer Yes, flags [/TICKED /UPDATE]`. The config test also fails, so `windows` and `tauri-shell` are red too.

### For the first installer run (5.3, 5.4)

Not proven here: whether `cmdkey` works on the runner, whether `/P` shows its window and ends, where makensis is, whether `?e` gives 1168, and the whole of `check-installer.ps1`, which has never run.

### Deviations in PR 2

- After an uninstall the script waits, within the 60 seconds, for the install folder, the uninstall key and the uninstaller's temporary copy (`~nsu*.tmp`) to be gone, not only the folder. The template deletes the data and runs the second hook after it removes the folder, so a check made at once could pass before a wrong deletion.
- The second lock comes right after the names are read, before the installer is looked at.
- After each install the script also checks that the uninstall key is there, so that "the key is gone" later means something.
- One config test more than design decision 11 lists: the message when Windows keeps the login.

## PR 2 in CI (5.3 to 5.5)

**Green run:** https://github.com/x8ar/elepe/actions/runs/51745348349 on `8b5c1f1`. All jobs passed. `installer` took 5m46s with no cache, `windows` 3m35s.

- One installer, `Elepé_1.0.0_x64-setup.exe`, and 27 text names. The script refused to run without the runner's variables (exit 3).
- `/S` and then `/P`: install, install over it, uninstall. The marker and both logins were there after every step.
- The deletion step, seven cases:

| Answer | Flags | Login planted | Result | Login left |
|---|---|---|---|---|
| Yes | `/TICKED` | yes | `state=1 deleted=1 error=0` | no |
| Yes | `/TICKED /UPDATE` | yes | `state=1 deleted= error=` | yes |
| Yes | none | yes | `state=0 deleted= error=` | yes |
| Yes | `/UPDATE` | yes | `state=0 deleted= error=` | yes |
| Yes | `/TICKED` | no | `state=1 deleted=0 error=1168` | no |
| No | `/TICKED` | yes | `state=0 deleted= error=` | yes |
| No | `/TICKED /UPDATE` | yes | `state=1 deleted= error=` | yes |

- Nothing uploaded: the run has 0 artifacts, and the only release, `v1.0.0`, has 0 files.
- 5.4: no fallback was needed. makensis, `-WX`, `?e`, `cmdkey` and `/P` all work on the runner.

**Red proof:** https://github.com/x8ar/elepe/actions/runs/51746242174. With the update condition taken out of the second hook, `installer` failed at `answer Yes, flags [/TICKED /UPDATE]`: `state=1 deleted=1`, expected `deleted=`. `windows` and `tauri-shell` failed too, at the config test. The commit was then removed from the branch.
