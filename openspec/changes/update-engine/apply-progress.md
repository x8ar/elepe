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
