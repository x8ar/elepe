# Apply progress: release-build

Mode: Strict TDD. Delivery: three PRs, stacked to `main`. This is PR 1, branch `feat/release-build`, from `main` at `520f41a`.

## State

- Tasks 1.1 to 1.5 are done, on 2026-12-25.
- **STOP A.** The maintainer pushes `feat/release-build` and opens PR 1 (task 8.1). Nothing was pushed.
- Next: phase 2 (tasks 2.1 to 2.3), which needs the result of the first CI run.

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
