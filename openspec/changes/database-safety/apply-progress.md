# Apply progress: database-safety

Mode: Strict TDD. Runner: `cargo test --workspace`. Delivery: ask-on-risk, resolved to six PRs, stacked to main.

Done: Phase 1 (tasks 1.1 to 1.5), which is PR 1. Phases 2 to 6 are pending.

## Phase 1: Released schemas stay readable

### Baseline

`cargo test --workspace` before any change: 1294 passed, 0 failed, 2 ignored.

### RED (task 1.1)

`cargo test -p elepe-store --test released_schemas`.

1. With both guard functions as empty stubs: 1 passed, 4 failed. The two guard tests failed on their invented lists (`left: []`), and the fixture tests failed because `schema-3.sql` did not exist. The fingerprint test passed only because of the stub.
2. With the guards written and no fingerprint kept: 2 passed (the guard tests), 3 failed. The fingerprint test reported "has no fingerprint" for all three scripts, the fixture opening test got "not found" and the fixture test said `schema-3.sql is missing`.

### How the fixture was made (task 1.2)

A throwaway worktree at tag `v1.0.0` (commit f311f6b) in a temporary folder, with its own target folder. A throwaway test there called `Database::open` on a path in a temporary folder and wrote out `sqlite_schema.sql` in `rowid` order (`user_version` 3). The worktree was removed with `git worktree remove` and its target folder deleted. The `CREATE` texts were copied into the fixture by script and compared with `diff`: identical. The rows are invented and written by hand. LF line endings. No real database was opened.

### GREEN (task 1.3)

- `cargo test -p elepe-store --test released_schemas --test migrations`: 5 passed and 8 passed, 0 failed.
- The three fingerprints were taken from the scripts as they are at tag `v1.0.0` and match what the test computes from the working files.
- A comment line added for a moment to `003_release_discs.sql`: 4 passed, 1 failed, "003_release_discs.sql was edited, its SHA-256 is now ...". Undone with `git checkout`; `git status` and `git diff v1.0.0` on the migrations folder show no change.
- Extra check: with `schema-3.sql` moved away for a moment, 3 passed and 2 failed (the fixture opening and the fixture presence tests).

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 1.1 | `tests/released_schemas.rs` | Unit and integration | New file | Seen failing | See 1.3 | Guards: edited, new and missing script; four fixture lists | Fixture test loops over fixtures |
| 1.2 | `tests/fixtures/schema-3.sql` | Integration | New file | Test from 1.1 failed without it | Passed | Skipped: one released schema | None needed |
| 1.3 | `tests/migrations.rs` | Integration | 1294 passed before | Fingerprint test failing | 8 of 8 passed, assertions unchanged | Edited script seen failing | None needed |
| 1.4 | `docs/development.md` | Docs | N/A | N/A: docs | N/A | N/A | N/A |
| 1.5 | Gates | N/A | N/A | N/A: checks | Passed | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe-store --test released_schemas --test migrations`: exit 0, 13 passed |
| Runtime harness | N/A: tests and docs only, no shipped code changed |
| Rollback boundary | Revert the two commits of the phase: `crates/elepe-store/tests/`, the `sha2` dev-dependency (with `Cargo.lock`) and the docs section |

### Gates (task 1.5)

| Gate | Result |
|------|--------|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` | exit 0: 1299 passed, 0 failed, 2 ignored (5 new tests) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'` | exit 0 |

No Windows-only or Unix-only test in this phase.

### Line count

`git diff --numstat main...HEAD`, without `openspec/` and `Cargo.lock`: 365 added, 23 deleted, 388 in all. Under 400, above the forecast of 220 to 300.

| File | Added | Deleted |
|------|-------|---------|
| `crates/elepe-store/tests/released_schemas.rs` | 255 | 0 |
| `crates/elepe-store/tests/fixtures/schema-3.sql` | 90 | 0 |
| `docs/development.md` | 16 | 0 |
| `crates/elepe-store/tests/migrations.rs` | 3 | 23 |
| `crates/elepe-store/Cargo.toml` | 1 | 0 |

### Deviations

- The fixture opening test is not tied to schema 3: it opens schema 3 by name and then each later fixture, and reads the table names from the fixture. Without this, a later fixture would be required to exist but never opened. Today it behaves as the task describes, with all six tables.
- The guard for scripts also fails when a kept fingerprint has no script (a script deleted or renamed).
