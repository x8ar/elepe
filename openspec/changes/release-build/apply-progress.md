# Apply progress: release-build

Mode: Strict TDD. Delivery: four PRs, stacked to `main`. All merged: #175, #176, #177, #178. Open: 8.8 and 8.9, both the maintainer's. The verify findings are fixed on `docs/release-build-close` (phase 9, at the end of this file), not pushed. Next: archive.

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

## PR 3: phases 6 and 7 (stopped after 7.2)

Branch `feat/third-party-notices`, stacked on `feat/uninstall-box`. Tasks 6.1 to 7.2 are done. Nothing was pushed.

**Stopped on the size limit.** 741 authored lines of 800 after 7.2. Tasks 7.3 to 7.6 need about 110 to 150 more (estimate), which passes the limit. The maintainer decides: a size exception, or a split (PR 3a: the commits below; PR 3b: 7.3 to 7.6).

### Commits

| Commit | Tasks |
|---|---|
| `72d0130 chore: add the WebView2 loader licence text` | 6.2 |
| `af864ad feat: write the third-party notices` | 6.1, 6.3, 6.4 |
| `e42dab9 chore: generate the third-party notices` | 7.1 |

### Trial (6.1)

- cargo-about **0.9.3**, installed with `cargo install cargo-about --version 0.9.3 --locked --features cli`. Without `--features cli` no program is installed.
- Command: `cargo about generate --frozen --fail --format json --config about.toml --manifest-path src-tauri/Cargo.toml --output-file <temporary file>`, after `cargo fetch --locked`. No fallback was needed. The output goes to a file because the tool refuses a pipe under PowerShell.
- `no-clearly-defined` no longer exists in 0.9.3 (the tool dropped that web service), and the line is refused. It is not in `about.toml`. `--frozen` creates no HTTP client.
- JSON: `overview`, `licenses[]` (`id`, `text`, `source_path`, `used_by[].crate`), `crates[]` (`package` with `name`, `version`, `authors`, `manifest_path`; `license`).
- 284 crates, 4 of them ours. Licences named: MIT 256, Unicode-3.0 19, Apache-2.0 6, BSD-3-Clause 5, MPL-2.0 5, ISC 4, Zlib 1 (the tool's counts, ours included). All were already accepted.

### WebView2 loader (6.2)

The crate does not name its SDK version. The version resource of its `WebView2Loader.dll` says 1.0.3800.47, and the three x64 loader files of that NuGet package have the same SHA-256 as the crate's. So the design's fallback 1.0.3595.46 was not used. `LICENSE.txt` of the package was copied byte for byte. Its `NOTICE.txt` covers build tools of the SDK (Antlr, StringTemplate), not the loader, and was left out.

### TDD Cycle Evidence

| Task | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|
| 6.3, 6.4 | `vitest run scripts/notices.test.ts`: suite failed, `./notices.mjs` not found | 21 passed. One test was wrong first (it changed a tag the parser does not read) and was corrected | Several cases for each rule | Part rule changed from `=` to `#`: the aws-lc licence draws its own `=` headings |

### Local proofs (7.1, 7.2)

- `pnpm -C ui notices:check` on the committed file: exit 0.
- One line removed from the file: "THIRD-PARTY-NOTICES.txt is stale. Run `pnpm notices`.", exit 1. Restored.
- `Zlib` removed from `about.toml`: cargo-about fails on `foldhash` 0.2.0, exit 1. Restored. Tree clean after each.

### Gates before `af864ad`

| Gate | Result |
|---|---|
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 4894 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | exit 0 |
| `cargo test --workspace` | exit 0: 1400 passed, 0 failed, 3 ignored |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `vitest run scripts/notices.test.ts`: 21 passed |
| Runtime harness | `pnpm notices`, then `notices:check`: exit 0. The `notices` CI job does not exist yet (7.4) |
| Rollback boundary | Revert the three commits: they only add files and three package scripts |

### Line count

`git diff --numstat feat/uninstall-box...HEAD` without `openspec/`, `Cargo.lock`, the generated file and the copied text: **741** added, 0 deleted. Generated: 14,293 lines, 749,570 bytes. Copied: 27 lines.

### Deviations

- Where cargo-about only has a standard text, the script reads the crate's own licence files. The tool misses names such as `license-mit` and `LICENSE_MIT`, which left 38 third-party crates with `<year> <copyright holders>`. No `clarify` entry was used.
- `NOTICE` and `COPYRIGHT` files of each crate are added.
- A crate entry shows the crate's own licence expression, not the one cargo-about chose.
- `about.toml` has no `no-clearly-defined`; the run has `--fail` and `--output-file`; the install needs `--features cli`.

### Still with standard text

`alloc-stdlib`, `rusqlite_migration`, `ts-rs`, `ts-rs-macros`, `webview2-com`, `webview2-com-macros`, `webview2-com-sys`: they ship no licence file. The file says so, with the authors their manifest names.

### For the maintainer's reading (8.7)

- `rug` and `gmp-mpfr-sys` (LGPL-3.0+) are in the standard library part, with the GPL and LGPL texts. The compiler ships no library of either, so they do not ship; the design says to list every entry. Decide whether to keep them.
- The `schemars_derive` text is a whole Rust source file, which cargo-about took as its licence.
- The standard library part has 231 crates with 1.101.0 (the design read 141), so it is about 8,000 lines, not 3,000 to 5,000.

### For 7.3 to 7.6

- The `notices` job must install with `--features cli`.
- Not proven: `COPYRIGHT-library.html` has the same content on Ubuntu as on Windows.
- `feat/uninstall-box` moved (`ab5c670`, records only). This file will likely conflict at its end.

## PR 3b: tasks 7.3 to 7.6

The maintainer approved the split on 2026-12-25. PR 3a is `feat/third-party-notices` (6.1 to 7.2, pushed). PR 3b is `feat/ship-notices`, stacked on it. Tasks 7.3 to 7.6 are done. Nothing of 3b was pushed.

**STOP E.** The maintainer pushes `feat/ship-notices` and opens PR 3b (task 8.6).

### Commits

| Commit | Tasks |
|---|---|
| `c6c2581 fix: name the build tools and drop source files from the notices` | review notes |
| `32308ef chore: regenerate the third-party notices` | review notes |
| `9fbc481 feat(installer): ship the notices and the licence` | 7.3, 7.4 |
| `5eace0c docs: third-party notices` | 7.5 |

### TDD Cycle Evidence

| Task | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|
| Review notes | 4 failed, 23 passed: source file dropped, sentence of the library list, build tools listed, Vite's own licence | 27 passed | Two cases passed from the start (guards): a source file that is all a crate has is kept; no name is mentioned that is not on the list | None needed |
| 7.3, 7.4 | Rust: 32 passed, 3 failed (`resources`, filters, installer check). Vitest: 29 passed, 2 failed (install command, fetch then check) | Rust 35 passed, Vitest 31 passed | The two committed-file cases passed from the start (guards) | The install command is one constant, `CARGO_ABOUT_INSTALL` |

### Review notes, with evidence

- **LGPL entries stay, and the file now says what they are.** `library/Cargo.lock` at tag 1.101.0, which builds the standard library, has 50 packages and neither `rug` nor `gmp-mpfr-sys`. Only `compiler-builtins/libm-test` asks for them: `publish = false`, outside the library workspace, behind its `build-mpfr` feature. The toolchain ships no `.rlib` of either in `lib/rustlib/x86_64-pc-windows-msvc/lib`.
- **`schemars_derive`:** a source file is dropped when the crate has a licence file. The copyright line of the code copied from `regex-syntax` goes with it. That code is part of a macro that runs while building, not of the program.
- **Vite puts code into the app.** `ui/dist` holds Vite's `modulepreload` polyfill and Rolldown's CommonJS wrapper (the same as `__commonJSMin` in its runtime). Both are listed: Vite's core licence, and Rolldown's `LICENSE` and `THIRD-PARTY-LICENSE` (Rollup, esbuild).
- **`COPYRIGHT-library.html` is the same on Linux and Windows.** The file of the `rustc-1.101.0-x86_64-unknown-linux-gnu` archive (its SHA-256 as published) and the local one: 2,599,602 bytes, SHA-256 `6ff267b906703be75054cd9148037ad347f3afa78f189108e60bd9933a0e3766`. So `notices` stays on `ubuntu-latest`.
- The `notices` job installs with `--features cli`, and a test holds the whole command equal to the script's.

### Gates (7.6, on `5eace0c`)

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0: 1403 passed, 0 failed, 3 ignored |
| `pnpm -C ui notices:check` | exit 0 |
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 199 files, 4904 passed, 4 skipped (on the code of `9fbc481`; only documents changed after) |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | exit 0 |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib config_tests`: 35 passed; `vitest run scripts/notices.test.ts`: 31 passed |
| Runtime harness | The `notices` and `installer` jobs in CI. Not run yet: they need the push. `check-installer.ps1` was only parsed, 0 errors |
| Rollback boundary | Revert PR 3b: the job, the `resources` map, the two checks of the script, the docs and the changes of the generator |

### Coverage (release-build)

The rows of this PR have their proof: each kind is there (7.3), only the version changes (6.3), unknown licence and stale file (7.2 locally), unlisted npm dependency (6.3). Still open: a dependency without a refresh and installed and removed (CI 7.7), and the first file read (USER 8.7).

### Line count

`git diff --numstat feat/third-party-notices...HEAD` without `openspec/`, `Cargo.lock` and the generated file: 296 added, 22 deleted, **318** (limit 800). Generated: 99 added, 60 deleted; the file is now 14,332 lines, 752,742 bytes.

### Not checked

- The workflow was not run or parsed as YAML: no parser here. The config tests read it, and the diff was read.
- PR 3a alone holds the older file: the changes of the review notes are in 3b.

## PR 3b in CI (7.7)

**Green run:** https://github.com/x8ar/elepe/actions/runs/51751744649. The `notices` job passes on Ubuntu with the file written on Windows, so no fallback. The `installer` job passes with the two files, and `windows` is green.

## Checks by hand (8.3 and 8.5, 2026-12-25)

**The maintainer**, in a second local Windows account, with installers 1.0.0 and 1.0.1 built from PR 2:

| Check | Result |
|---|---|
| H11 upgrade, box unticked | Pass: everything kept |
| H13 older over newer, box unticked | Pass: everything kept |
| H2 uninstall, box unticked | Done with no trouble, but what was left was not looked at. Accepted by the maintainer, and proved below |
| H9 Elepé open, Yes, close accepted | Pass: everything gone, no file left |

The five texts and the changelog lines were approved. Nothing was cut off, so 5.6 is not needed. No file stayed behind, so 5.7 is not needed.

**A machine, at the maintainer's request.** A temporary branch, never merged, drove the windows of the real installers built from PR 3b on a throwaway runner: https://github.com/x8ar/elepe/actions/runs/51756365361, 0 failures, with a screenshot of each window. It compared the texts of the box, the question and both upgrade pages letter by letter.

| Case | Result |
|---|---|
| Newer over older, older over newer, same version again, box unticked | Everything kept |
| Upgrade, box ticked, No | Upgraded, everything kept |
| Box ticked, Cancel | Nothing changed |
| Uninstall, box unticked, then install again | Program gone, everything kept, and still there after the install |
| Box ticked, Enter | Enter answers No: everything kept |
| Elepé open, Yes, close refused | Program and data kept |
| Elepé open, Yes, close accepted | Program, data and login gone, 0 files left |
| No login, Yes | Data gone, no message |
| A file in use, Yes | Program and login gone, that file stays, no message |

In every case the development copy, its login, the old `dev.elepe.app` folder and the Client ID variable were not touched.

**Against the checks by hand (H1 to H13).** By a person: H9, H11 and H13 passed; H2 was done, but what was left was not looked at. The machine run covers H1, H2, H3 (the reinstall, not the optional real login), H4, H5, H7, H8, H9, H10, H11, H12 and H13. H6 only in part: Yes was taken with Elepé open, with a file in use and with no login, but not in the plain case, and `%APPDATA%\x8ar.elepe` and the install record are not named among what it looked at. So H1, H3 to H8, H10 and H12 are still to be done by a person, and H2 to be looked at, in 8.9.

**Not covered by it:** the text for a login that Windows does not delete. No case made Windows refuse, so it has only been read.

**PR 2 (#176)** was merged after this. The checks before the release (8.9) stay open.

**CI on `main` started by hand (8.2):** https://github.com/x8ar/elepe/actions/runs/51757560975, green, and the `installer` job ran.

**Notices file read (8.7):** on 2026-12-25 the maintainer was shown the parts to look at and approved the file as it is, with the full list of the standard library. #177 and #178 merged.

## Phase 9: the verify findings (2026-12-25)

On `docs/release-build-close`, not pushed. Tasks 9.1 to 9.5 are done.

### Commits

| Commit | Tasks |
|---|---|
| `68a6744 chore: add the licence texts of the installer parts` | 9.1 |
| `3f7bb9f feat: list what the installer carries in the notices` | 9.1 |
| `8f55747 chore: regenerate the third-party notices` | 9.1 |
| `a22d45f test: hold an entry of each kind in the notices` | 9.3 |
| `51b88d8 ci: give every push to main its own run` | 9.2 |
| `07bc46b ci: refuse a third deletion condition and lint on clippy.toml` | 9.4 |
| `9181703 docs(sdd): bring the release build records in step with the code` | 9.5 |

### What the installer and `uninstall.exe` carry of others

Read in the `installer.nsi` and `utils.nsh` that an earlier build of CLI 2.12.1 left in `target/release/nsis/x64`, in `bundler/nsis/mod.rs` of the Tauri repository at tag `tauri-cli-v2.12.1`, and in the Modern UI headers of the NSIS folder the CLI downloaded.

| Part | Evidence |
|---|---|
| NSIS 3.11 | `mod.rs` names `nsis-3.11.zip`, SHA-1 `EF7FF767E5CBD9EDD22ADD3A32C9B8F4500BB10D`. A fresh download has that SHA-1, and its `COPYING` is byte for byte the one on this machine |
| Stock plugins | `nsDialogs::`, `System::` and `NSISdl::` are called by the script; `StartMenu::` by `Pages/StartMenu.nsh`, whose page is inserted; `LangDLL.dll` is reserved by `MUI_RESERVEFILE_LANGDLL` (`Localization.nsh:194`) |
| `nsis_tauri_utils` 0.5.3 | `mod.rs` names the release and SHA-1 `75197FEE3C6A814FE035788D1C34EAD39349B860`, which the DLL on this machine has. `SemverCompare`, `RunAsUser` and `StrReplace` are called. Its `Cargo.toml` asks for `semver` and `windows-sys`, both already listed among the crates |
| Tauri installer script | The installer is compiled from the template in `tauri-bundler`, whose `License-MIT.md` holds the Cargo-Bundle and Tauri lines |
| Not carried | The WebView2 bootstrapper is downloaded while installing. `FileAssociation.nsh` is included and no macro of it is inserted. `DISPLAYLANGUAGESELECTOR` is false. No licence page, sidebar or header image of others: the icons and graphics of the pages are NSIS's own |

### TDD Cycle Evidence

| Task | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|
| 9.1 | 5 failed, 30 passed (no part, no `installerNotices`, no `checkTauriCli`) | 35 passed | Pinned, another and no CLI version, and the real lockfile | None needed |
| 9.3 | With the earlier notices file: 2 failed, 34 passed (the heading, and `NSIS`) | 36 passed | The older kinds are guards that passed from the start | None needed |
| 9.2 | `cargo test -p elepe --lib config_tests`: 35 passed, 1 failed | 36 passed | Group and cancel line | None needed |
| 9.4 | 36 passed, 2 failed | 38 passed | The new pattern was also tried with `pwsh` on the generated script: one match, none with any of three added conditions | None needed |

### Gates (on `9181703`)

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0: 1406 passed, 0 failed, 3 ignored |
| `pnpm -C ui notices:check`, `lint`, `typecheck` | exit 0 |
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 4909 passed, 4 skipped |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `vitest run scripts/notices.test.ts`: 36 passed; `cargo test -p elepe --lib config_tests`: 38 passed |
| Runtime harness | `pnpm notices`, then `notices:check`: exit 0. The workflow and `check-installer.ps1` run only in CI, after a push |
| Rollback boundary | Revert the commits above; no program code changes |

### Line count

`git diff --numstat c251a85..9181703` without `openspec/`, `Cargo.lock`, the notices file and the copied texts: 198 added, 10 deleted, **208** (limit 800). Generated: 217 added. Copied: 196 lines.

### Deviations

- The Tauri installer script is listed too. The finding named the plugin and the task added NSIS; the script is also of others and is compiled into both programs.

### Not checked

- No installer was built or run; the generated script read is from an earlier build.
- The plugins compiled in were read from the scripts, not from the built file.
- The workflow was not run or parsed as YAML.
- Which exact versions of `semver` and `windows-sys` the plugin was built with: its repository has no lockfile.

