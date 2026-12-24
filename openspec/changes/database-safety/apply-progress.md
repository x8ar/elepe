# Apply progress: database-safety

Mode: Strict TDD. Runner: `cargo test --workspace`. Delivery: ask-on-risk, stacked to main. After phase 1 the limit went up to 800 authored lines per PR.

Done: Phase 1 (tasks 1.1 to 1.5), Phase 2 (tasks 2.1 to 2.8), Phase 3 (tasks 3.1 to 3.4), Phase 4 (tasks 4.1 to 4.7, the last two checked by the maintainer), Phase 4b (tasks 4.8 to 4.11), Phase 5 (tasks 5.1 to 5.7, reviewed and accepted) and Phase 6 (tasks 6.1 to 6.9).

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

## Phase 2: Failures told apart

Commits: `c24ba78` (2.1, 2.2), `53b330f` (2.3 to 2.5), `4350c6f` (2.6, 2.7).

### RED

- 2.1: `cargo test -p elepe-store --lib` with the tests and an empty `open.rs`: compile failure, `OpenError`, `OpenFailure` and `Stage` not found (27 errors).
- 2.3 and 2.4: run against a stub `open_with` that did what `Database::open` did before, mapping every error with the new classification. 7 failed: newer (two tests and the one with a copy and preferences, `Other` in place of `Newer`), the four damaged files (`Other` in place of `Damaged`), the leftover write log (it opened), the failed schema change and the tables with no number (`Other` in place of `UpdateFailed`).
- Already passing with the stub, so guards: the lock that stays, the lock that ends in time, the first start and first start cut short, the damaged page found later. The full disk case of 2.4 also passed with the stub, because the classification of 2.2 already names a real `SQLITE_FULL`; it could not be seen failing apart from 2.1.
- 2.6: the `storage.rs` tests did not compile (no `failure` or `kind` on the private error), and `log_leaks` failed with all four expected lines missing.

### GREEN

- 2.2: `cargo test -p elepe-store --lib`: 6 passed.
- 2.5: `cargo test -p elepe-store`: all passed (18 unit tests and every test file).
- 2.7: `cargo test -p elepe --lib storage`: 10 passed; `--test log_leaks --test log_lines`: 1 and 5 passed. `code` and `kind` are listed names of shape word in `log/fields.rs`, and `log_leaks` compares the whole written line, so both are shown.
- Extra check: with `NO_CKPT_ON_CLOSE` switched off for a moment, `a_newer_write_log_is_left_as_it_was` failed (16 passed, 1 failed). Undone.

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 2.1, 2.2 | `src/open/tests.rs` | Unit | New files | Compile failure | 6 passed | Every cause in four parts of the open, through SQLite, migration and system errors | None needed |
| 2.3 to 2.5 | `src/open/tests.rs` | Integration, real files | Store and shell tests passing before | 7 failed | 18 passed | Four damaged files, two newer ones, four first starts, two failed changes | Damage type alias for clippy |
| 2.6, 2.7 | `storage.rs`, `tests/log_leaks.rs` | Integration | 10 storage tests passing | Compile failure and missing lines | Passed | Folder, taken name, newer, damaged | Removed the private error of `storage.rs` |
| 2.8 | Gates | N/A | N/A | N/A: checks | Passed | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe-store` and `cargo test -p elepe --test log_leaks`: exit 0 |
| Runtime harness | N/A: only the log changes, proven on temporary folders with the real writer |
| Rollback boundary | Revert the three commits; no stored format changes |

### Gates (task 2.8)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1316 passed, 0 failed, 2 ignored.

### Line count

Against `d612160`, without `openspec/` and `Cargo.lock`: 914 added, 49 deleted, 963 in all. **Over the 800 limit with Phase 2 alone**, above the forecast of 300 to 380. 595 of them are the tests in `src/open/tests.rs`. Nothing was cut to fit.

### Deviations

- The store commit of 2.5 also changes `storage.rs` (the error type) and one expected line of `log_leaks.rs`, or the shell would not build.
- The classification has four parts in place of three: the copy stage is split in two, the database itself (`Source`) and the copy, as the table of design decision 1 needs. Both are made only by tests until phase 5, under a narrow `expect(dead_code)`.
- A system error "read-only file system" is "no permission", not "other": the spec says so for a database that can only be read.
- `migrations/mod.rs` did not change: `pending_migrations` of the library tells a newer database.

## Phase 3: Look before SQLite does

Commit: `47d3a93` (3.1 to 3.3).

### RED

- 3.1 and 3.2: with the tests written, `cargo test -p elepe-store --lib open::` did not compile (no `look`, `Look`, `after_a_clean_look`, `asks_for_a_second_look` or `Patience::step`).
- The same run on this Windows machine with those names as stubs that do nothing: 18 passed, 6 failed:
  - `windows::a_file_another_program_keeps_is_held`: `elepe.db` shared with no one was `Other`, not `Held`.
  - `windows::a_file_held_for_a_moment_opens`: `-shm` held for 300 ms gave `Other`, `CannotOpen`.
  - `windows::a_read_only_file_is_no_permission_at_once`: the database opened.
  - `a_folder_in_place_of_a_file_is_other`: kind `CannotOpen`, not `IsADirectory`.
  - `only_the_second_look_makes_a_missing_write_log`: no write log was made.
  - `a_clean_second_look_leaves_other_or_no_permission`: no second look was asked for.
- Already passing, so a guard: `windows::a_newer_database_that_can_only_be_read_is_newer`.

### GREEN

- `cargo test -p elepe-store --lib open::`: 24 passed, 0 failed.
- Windows-only tests, run on this machine (Windows 11), `cargo test -p elepe-store --lib open::tests::windows`:

```
running 4 tests
test open::tests::windows::a_newer_database_that_can_only_be_read_is_newer ... ok
test open::tests::windows::a_read_only_file_is_no_permission_at_once ... ok
test open::tests::windows::a_file_held_for_a_moment_opens ... ok
test open::tests::windows::a_file_another_program_keeps_is_held ... ok
test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 21 filtered out; finished in 6.43s
```

- **Pending CI (Linux):** `open::tests::a_folder_or_a_file_with_no_write_permission_is_no_permission` (`#[cfg(unix)]`). It was not compiled or run here: there is no Linux target on this machine.

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 3.1 | `src/open/tests.rs`, `windows` | Integration, real files | 17 open tests passing | 3 failed, 1 guard | 4 passed | Three files, two share modes, newer in the database and in the write log | Removed an unfulfilled lint expectation |
| 3.2 | `src/open/tests.rs` | Unit and integration | Same | 3 failed; unix test pending CI | Passed | Both SQLite answers, two that are not looked at again, three folders | None needed |
| 3.3 | Production code | N/A | Same | From 3.1 and 3.2 | 24 passed | N/A | `open_with`, `open_sqlite` and `read_number` kept apart |
| 3.4 | Gates | N/A | N/A | N/A: checks | Passed | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe-store`: exit 0 |
| Runtime harness | The Windows-only tests above, with real handles and the real read-only attribute |
| Rollback boundary | Revert `47d3a93`; no stored format changes |

### Gates (task 3.4)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1323 passed, 0 failed, 2 ignored.

### Line count

Phase 3 alone, against `9115623`, without `openspec/`: 359 added, 26 deleted, 385 in all. Phases 2 and 3 against `d612160`, without `openspec/` and `Cargo.lock`: 1247 added, 49 deleted, 1296 in all. **Over the 800 limit.** Nothing was cut to fit.

A natural split is at `9115623`: one PR for phase 2 (963 lines, itself over 800) and one for phase 3 (385). To keep both under 800: `c24ba78` alone (the cases and their classification, 332 lines), then `53b330f` to `9115623` (the order of the open and the log, about 650), then phase 3.

### Deviations

- Each of the three files is checked for being a folder, not only `elepe.db`: Windows answers "access denied" for a folder, which would read as "no permission".
- A folder in place of a file has the kind `IsADirectory`, so the expected lines of `log_leaks.rs` and `storage.rs` changed with it.
- A file held or made read only between the clean look and the SQLite open is not tried again with SQLite: after the second look it is "other", as design decision 4 says.

## Phase 4: The box, and Elepé closes

Commits: `b00fe56` (4.1 to 4.3), `4ab54f9` (4.4), `fa255fa` (4.5).

### RED

- 4.1: `cargo test -p elepe --lib start::` with the tests written: compile failure, no `StartFailure::Database`.
- 4.1 again, with a stub variant (empty reason, empty code): 12 passed, 5 failed: `each_database_failure_says_why_and_where_the_files_are`, `locked_and_held_share_a_text_and_only_newer_gives_the_address`, `a_database_failure_is_the_word_database_in_the_log`, `every_failure_has_a_word_the_log_keeps` and `the_window_comes_before_the_database_and_the_database_before_spotify`. Guards that already passed: `two_database_failures_show_one_box` (the one box rule exists) and the tests of the five earlier texts.
- 4.2: the lib tests did not build (17 errors: `storage::open` returned `Storage`, and no `Database` variant), and `idle_launch`, `log_leaks` and `second_launch` did not build for the old return type.

### GREEN

- `cargo test -p elepe`: all passed (575 lib tests), 1 ignored (`start_box`).
- `cargo test -p elepe --test start_box`: 1 ignored. It was not run with `--ignored`.

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 4.1 | `src/start.rs` | Unit | Workspace at 1323 passed (phase 3) | Compile failure, then 5 failed with a stub | Passed | Nine cases, two identifiers, one box | None needed |
| 4.2 | `src/storage.rs`, `tests/log_leaks.rs`, `idle_launch.rs`, `second_launch.rs` | Integration | Same | Build failure | Passed | Folder, damaged, newer, taken name | `opened` helper in the tests |
| 4.3 | Production code | N/A | Same | From 4.1 and 4.2 | Passed | N/A | Reasons carry their full stop, so the address has none |
| 4.4 | `tests/start_box.rs` | Manual, ignored | Same | N/A: an ignored test that shows real boxes | Compiles and is skipped | N/A | None needed |
| 4.5 | `docs/development.md`, `CHANGELOG.md` | Docs | N/A | N/A: docs | N/A | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe`: exit 0 |
| Runtime harness | Not run by the implementer: tasks 4.6 and 4.7 (USER) |
| Rollback boundary | Revert the commits of the phase: the window opens as before; no stored format changes |

### Gates (task 4.5)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1328 passed, 0 failed, 2 ignored (4 new tests in `start.rs`, 2 new and 1 removed in `storage.rs`). No Windows-only or Unix-only test in this phase. No UI file changed.

### Line count

Against `fdca52d`, without `openspec/` and `Cargo.lock`: 301 added, 214 deleted, 515 in all. Under 800, above the forecast of 300 to 390. 179 of the deleted lines are in `storage.rs`, the stand-ins and their test among them.

### Deviations

- The order test in `start.rs` also checks that the database failure reaches `start::fail` before Spotify is set up.
- `StartFailure::reason` now holds its own full stop, because the "newer" reason ends with an address. The five earlier texts are the same, and their tests did not change.

### Not verified

- The real box (task 4.6) and a second launch while it is open (task 4.7).
- No test writes the line `Elepé could not start code=Database`, because `start::fail` shows a real box and ends the process. The word `Database` is tested.

## Live checks of phase 4 (2026-12-24)

- **4.6, approved by the maintainer.** Every box was shown with the ignored `start_box` test and read. The maintainer asked for the releases address to be a link: that is a follow-up in its own PR.
- **4.7, approved by the maintainer.** With the maintainer's word, the development data was backed up and an invented database with number 99 was put in its place. One start showed the "newer" box in about 0.7 s, with the development folder and no Elepé window. The process ended with code 1 when the box was closed.
- `elepe.db` kept its bytes. An empty `-wal` and a `-shm` appeared, as the design says.
- A second launch with the box open showed no window and no second box. Its process waited, still running after 6 s, and had ended once the first one ended. The single instance plugin gives up after 10 s by its source; that limit was not reached here.
- The log had the case (`code=Newer kind=Version`) and then `code=Database`, with no path.
- The development data was restored and has the same hashes as before.

## Phase 4b: Links in the box (2026-12-24)

Commits: `87a3ea8` (4.8, 4.9 and the `start_box` test of 4.10), `c84acad` (docs and changelog).

### RED

- 4.8: with the tests written, `cargo test -p elepe --lib start::` did not compile: no `StartBox`, `Target` or `dialog`.
- 4.8 again, with stubs: 18 passed, 5 failed: `each_box_links_the_address_and_the_folder_it_names`, `the_box_with_links_says_the_words_of_the_plain_one`, `a_link_word_gives_its_fixed_target`, `the_plain_box_is_shown_once_and_only_when_the_other_cannot_be` and `without_version_6_of_the_common_controls_there_are_no_links`. `any_other_word_gives_no_target` passed on the stubs and is a guard.
- 4.9, the load failure: with the real code and no change in `build.rs`, the library's unit tests did not start: `0xc0000139`, `STATUS_ENTRYPOINT_NOT_FOUND`. It only showed once a test called the dialog function: before that the linker had dropped the import and all 23 tests passed.

### GREEN

- With delay loading in `build.rs`: `cargo test -p elepe` passed (581 lib tests), 1 ignored (`start_box`, not run).

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 4.8 | `src/start.rs` | Unit | Workspace at 1328 passed (phase 4) | Compile failure, then 5 failed with stubs | Passed | All 14 failures, with and without an identifier, other words | None needed |
| 4.9 | `src/start.rs`, `src/start/dialog.rs` | Unit, and a link without v6 | Same | From 4.8, then `0xc0000139` | Passed | Unit, integration, example, debug and release links | Text is built in one place, `StartBox::body` |
| 4.10 | `tests/start_box.rs` | Manual, ignored | Same | N/A: the old test stopped compiling with the new `show` | Compiles and is skipped | N/A | None needed |

### The common controls

`comctl32.dll` is delay loaded for every binary of the package (`/DELAYLOAD`, `delayimp.lib`, and `/IGNORE:4199` for binaries that import nothing from it). Before calling the task dialog, the code asks the loaded library for `TaskDialogIndirect`; without version 6 it is not there and the plain box is shown.

Import tables read from the built files:

| Binary | comctl32 | v6 manifest |
|---|---|---|
| Debug and release `elepe.exe` | delay loaded | yes |
| Library unit tests | delay loaded | no, and it starts |
| Integration tests | delay loaded | yes |

Before this phase `elepe.exe` already imported `TaskDialogIndirect` statically, from a dependency, so a program with no v6 manifest could not start at all. With delay loading it gets as far as the plain box.

### Real dialog

A temporary test, not committed, showed the "newer" box and the window box. Each was captured and closed by a script within about two seconds, one with a close message and one with Escape. Both showed the title, error icon, heading, words, links and one OK button (in the system's language), with nothing cut. No link was used.

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe`: exit 0 |
| Runtime harness | The temporary dialog above; `cargo build -p elepe` and `--release` link. No built program was started |
| Rollback boundary | Revert `87a3ea8` and `c84acad`: the plain box returns; no stored format changes |

### Gates (task 4.10)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1334 passed, 0 failed, 2 ignored.

### Line count

Against `45ab178`, without `openspec/` and `Cargo.lock`: 395 added, 64 deleted, 459 in all. Under 800.

### Deviations

- `comctl32.dll` is delay loaded and checked before the call. Design decision 11 only asks for the fallback.
- `dirs` 7 (already in the tree through Tauri) is a direct dependency on Windows, for the real folder behind the folder link.
- The "newer" reason has a line break before the address, in both boxes.
- `Notice::show` takes the box as data (`StartBox`) and not a string.
- `Cargo.lock` was edited to hold only the new entries; Cargo had also moved `windows-sys` for three unrelated crates.

### Not verified

- A real click or key press on either link (task 4.11).
- The running app with its comctl32 imports delay loaded: the window code uses `SetWindowSubclass` and others from it. The tests use a mock runtime, and no built program was started. Start a development copy once.
- The plain box on a system without the task dialog: the tests prove the path is taken, not the box itself.
- Linux: not compiled here; CI covers it.

## Live checks of phase 4b (2026-12-24)

- **4.11, confirmed by the maintainer.** In the real box, the address opened the releases page, the folder opened, and the box stayed open after each click.
- The development copy, in its debug and release profiles, opened its window and closed with code 0 with the common controls loaded late.

## Phase 5: A checked copy before a schema change

Commits: `0db98f3` (5.1 to 5.4), `29249ba` (5.5, 5.6).

### Baseline

`cargo test -p elepe-store` before any change: 77 passed. Workspace after phase 4b: 1334 passed, 2 ignored.

### RED

- 5.1 to 5.3: `cargo test -p elepe-store --lib` with the tests written and `backup.rs` as stubs that do nothing: 26 passed, 9 failed.
  - `a_schema_2_database_is_copied_with_every_row_and_then_updated` and `an_unfinished_copy_held_for_a_moment_is_retried`: no copy in `backups`.
  - `the_schema_3_fixture_is_copied_before_an_invented_change_and_stays_held`: the hook inside the change found the database readable and no copy, so "update failed".
  - `a_copy_is_named_after_its_schema_and_time_and_replaces_nothing`: the unfinished file stayed.
  - `an_unfinished_copy_is_replaced_and_every_other_file_stays`: the partial files stayed and no copy was added.
  - `a_copy_that_cannot_be_written_stops_the_update`, `damage_found_before_a_schema_change_stops_it_with_no_copy` and `another_program_that_reads_stops_the_hold`: the database opened and was updated.
  - `only_a_whole_copy_with_the_same_number_passes_the_check`: the wrong number passed.
- Guard: `a_current_and_a_new_database_make_no_copy` passed on the stubs.
- "Update failed keeps the finished copy" is proven by the two older tests of `open/tests.rs` (a failed change, and tables with no number). Their new assertions were written after the code, so the copy call was removed for a moment: both failed with "not one copy". Undone.
- 5.5: `cargo test -p elepe --test log_leaks`: both new lines missing.

### GREEN

- `cargo test -p elepe-store`: all passed, 35 unit tests (25 before).
- `cargo test -p elepe --test log_leaks --test log_lines`: 1 and 5 passed.
- Windows-only tests, run on this machine (Windows 11): `backup::tests::an_unfinished_copy_held_for_a_moment_is_retried` and the four of `open::tests::windows`: ok.

### Checks that the tests can fail

| Line removed for a moment | Tests that failed |
|---|---|
| `locking_mode = EXCLUSIVE` | The hook test and `another_program_that_reads_stops_the_hold` |
| The check of the source | `damage_found_before_a_schema_change_stops_it_with_no_copy` |
| The call that makes the copy | The two older update-failed tests |
| The call that checks the copy | **None**, see "Not proven" |

### Found while building

SQLite does not load `CHECK` rules on a database opened read only, so `quick_check` there answers `ok` for a row that breaks one. Damage is judged on the source, through the held writable connection, so design decision 7 holds. The check of the copy (read only, decision 6 step 6) covers the structure, `NOT NULL` and the number. The test of the copy check uses a ruined page, not a broken `CHECK`.

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 5.1 | `src/backup/tests.rs` | Integration, real files | 77 store tests passing | 2 failed, 1 guard | Passed | Schema 2 with rows only in the write log, schema 3 fixture, current and new | None needed |
| 5.2 | `src/backup/tests.rs` | Unit and integration | Same | 3 failed | Passed | Three names at one time, similar file names, a held file | None needed |
| 5.3 | `src/backup/tests.rs`, `src/open/tests.rs` | Integration | Same | 4 failed | Passed | Two copy blockers, two kinds of damage, a reader | Shared helper `assert_fails_with` |
| 5.4 | Production code | N/A | Same | From 5.1 to 5.3 | 35 passed | N/A | `open::connect` shared by both connections |
| 5.5, 5.6 | `src-tauri/tests/log_leaks.rs` | Integration | Passing before | Both lines missing | Passed | Order of the lines, no file name | None needed |
| 5.7 | Gates | N/A | N/A | N/A: checks | Passed | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe-store` and `cargo test -p elepe --test log_leaks`: exit 0 |
| Runtime harness | The real pending change from a schema 2 file and from the schema 3 fixture, in temporary folders. No program was started |
| Rollback boundary | Revert `29249ba` and `0db98f3`, only while no script 004 exists. Copies already made are plain databases |

### Gates (task 5.7)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1344 passed, 0 failed, 2 ignored. No UI file changed.

### Line count

Against `5a1e49a`, without `openspec/` and `Cargo.lock`: 663 added, 48 deleted, 711 in all. Under 800 for phase 5. **Phase 6 is forecast at 230 to 320, so phases 5 and 6 together will pass 800** and need two PRs or the maintainer's exception.

### Deviations

- `rusqlite` is a new dev-dependency of the shell, for the schema 2 database of `log_leaks.rs`.
- `migrations/mod.rs` gives the shipped scripts one by one, so a test can add an invented one.
- Two tests of `open/tests.rs` changed with the behaviour: a finished copy now exists before a failed update.
- If the database is still older after the update, because another program put an old one back meanwhile, the case is "update failed". The design does not name this.

### Not proven

- **Full disk during the copy:** the classification only (`SQLITE_FULL` and the system's storage full). No real cause was made: it would need a small volume, which needs administrator rights.
- **The copy is checked before it gets its name:** `check_copy` is tested by itself, but no real cause makes `VACUUM INTO` write a bad copy, so no test fails if the call is removed. The same holds for `sync_all`: a test cannot see it.
- **The hold has no gap:** the tests show it is refused beside a reader before any copy, and still held during the change. Between the two it rests on the code: one connection, and the mode is never set back.
- **The rename never replaces:** the name is looked up first, as design decision 6 says. Another program that made that exact name between the two would be replaced.
- Linux: not compiled here; CI covers it.

## Phase 6: Reuse, crash tests, measuring and docs

Branch `feat/database-safety-6`, on top of phase 5, which ships as its own PR. Commits: `aad3600` (only a checked copy gets a name), `38a4c07` (6.1, 6.2), `f2d5408` (6.3), `a1ba08b` (6.4), `0147490` (6.5, 6.6).

### A checked copy, held by the types

Phase 5 recorded that removing the call to `check_copy` failed no test. `check_copy` now also saves to disk and returns a private `Checked` value, which only it makes in shipped code, and `keep` takes nothing else. RED was a compile failure of the naming test. With the call removed, the crate does not compile (`expected Checked, found PathBuf`). This replaces the second point of "Not proven" of phase 5 for the check. The type does not prove `sync_all`: removing only that call fails no test.

### RED (task 6.1)

With the matcher and the byte comparison as stubs: 13 passed, 3 failed (`failed_updates_of_the_same_database_leave_one_copy` found three copies, and the two helper tests). `log_leaks` lacked only the `outcome=Reused` line.

Three tests passed on the stubs and are guards. Each was then seen failing:

| Change made for a moment | Test that failed |
|---|---|
| Equal length counts as equal bytes | `a_copy_with_other_bytes_is_kept_and_a_new_one_is_made` (and the comparison test) |
| Any name of ours counts as a finished copy | `only_a_finished_copy_of_the_same_schema_is_reused` |
| A copy that cannot be read counts as equal | `a_finished_copy_that_cannot_be_read_does_not_stop_the_update` |

### The four interrupted cases (task 6.3)

The partial unfinished file is `an_unfinished_copy_is_replaced_and_every_other_file_stays`, which now also reads the new copy and the updated number. The other three are one test with a real child process of the test binary that calls `abort`. The child does nothing without its folder. A test subscriber aborts on the first log line of the update (after the copy) or on the second (after the change), so nothing is added to shipped code. During the change, a hook aborts after more than 4 MB was written inside the transaction, and the test checks that the write log holds more than 1 MB.

| Case | Change made for a moment | Failure seen |
|---|---|---|
| Ended while copying | The unfinished file is not removed | The partial and the held file tests |
| After the copy | The copy's log line moved after the change | "after the copy": number 3, not 2 |
| During the change | The invented script commits half way | "during the change": number differs |
| After the change | A current database counts as older and is copied | The child test, with the current database test |

### Times (task 6.4)

`cargo test -p elepe-store --lib timing -- --ignored --nocapture`, Windows 11, invented plays, warm cache. "Copy" is `VACUUM INTO`, the check of the copy, the save to disk and the name. "Whole update" is the open from start to finish.

| Database | Build | Source check | Copy | Whole update |
|---|---|---|---|---|
| 5 MB | debug | 20 ms | 68 ms | 101 ms |
| 50 MB | debug | 199 ms | 597 ms | 752 ms |
| 5 MB | release, two runs | 13 to 15 ms | 62 to 64 ms | 88 ms |
| 50 MB | release, two runs | 132 to 137 ms | 426 to 467 ms | 499 to 596 ms |

Nothing long enough to report as a problem. A slower disk would take longer.

### Spec coverage (task 6.7)

Store tests are in `open/tests.rs` (O), `backup/tests.rs` (B) and `tests/released_schemas.rs` (R).

| Scenario | Proof |
|---|---|
| A newer database | O `a_newer_database_keeps_its_bytes`, `a_newer_write_log_is_left_as_it_was` |
| A lock not released, released in time | O `a_lock_that_stays_is_locked_and_nothing_is_lost`, `a_lock_that_ends_in_time_opens` |
| A file held without sharing, readable, for a moment | O `windows::a_file_another_program_keeps_is_held`, `windows::a_file_held_for_a_moment_opens` (Windows only) |
| Not a database, number below zero | O `a_file_that_cannot_be_used_is_damaged_and_keeps_its_bytes` |
| A database that can only be read | O `windows::a_read_only_file_is_no_permission_at_once`; Unix test pending CI |
| A full disk | O `a_full_disk_while_making_a_new_database_is_full_disk` |
| An unknown failure | O `each_cause_has_its_case_in_each_stage`, `a_folder_in_place_of_a_file_is_other` |
| Missing or empty database with a leftover write log | O `a_write_log_with_no_database_is_damaged_and_stays` |
| A first start, also cut short | O `no_database_and_an_empty_one_open_as_new` |
| Rows and files after a failure | O helper `before`, `a_failure_removes_no_copy_and_no_preferences` |
| A start after the cause is gone | O `a_lock_that_stays_is_locked_and_nothing_is_lost` |
| A damaged page found later | O `a_damaged_page_that_the_start_does_not_read_fails_later` |
| A pending schema change; history kept | B `a_schema_2_database_is_copied_with_every_row_and_then_updated`, the schema 3 fixture test |
| A current database, a new database | B `a_current_and_a_new_database_make_no_copy` |
| Damage found before a schema change | B `damage_found_before_a_schema_change_stops_it_with_no_copy` |
| A name already taken | B `a_copy_is_named_after_its_schema_and_time_and_replaces_nothing` |
| Older copies are kept | B `an_unfinished_copy_is_replaced_and_every_other_file_stays` |
| Repeated failed updates | B `failed_updates_of_the_same_database_leave_one_copy`, `log_leaks` |
| No space for the copy | **Classification only** (O, the table) |
| The copy cannot be written | B `a_copy_that_cannot_be_written_stops_the_update` |
| The schema change fails | O `a_schema_change_that_fails_is_update_failed_and_keeps_every_row` |
| Ended while copying | B, a partial file left by hand, **not a process ended during `VACUUM INTO`** |
| Ended between, during, after | B `a_process_that_ends_during_an_update_leaves_it_for_the_next_start` |
| Schema 3, edited script, missing example | R |
| App launch: web runtime, data folder, panics, box texts, links | `start.rs` tests; links used by the maintainer (4.11) |
| A database that cannot be opened | `storage.rs` and `start.rs` tests; the box and exit by the maintainer (4.7) |
| A second launch while the box is open | **Maintainer only** (4.7) |
| A database failure names its case, a schema change is recorded | `log_leaks.rs` |
| Restart, a change that cannot be made | `storage.rs` tests, the order test of `start.rs`, the store tests above |

The other local-log scenarios are covered by tests that existed before this change.

### TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| Checked value | `src/backup/tests.rs` | Unit | 1344 passing | Compile failure | Passed | N/A: a rule of the types | `keep` consumes the value |
| 6.1, 6.2 | `src/backup/tests.rs`, `log_leaks.rs` | Unit and integration | Same | 3 failed, 3 guards, one line missing | 41 passed | Other bytes, other names, unreadable, block boundary | `remove` shared |
| 6.3 | `src/backup/tests.rs` | Real child processes | 41 passing | Passed at once: behavior from phase 5; each seen failing by a change | 43 passed | Three abort points and a partial file | One loop for the three |
| 6.4 | `src/backup/tests.rs` | Manual, ignored | Same | N/A: a measurement | Ran in both profiles | N/A | N/A |
| 6.5, 6.6 | Docs | Docs | N/A | N/A: docs | N/A | N/A | N/A |
| 6.8, 6.9 | Gates | N/A | N/A | N/A: checks | See below | N/A | N/A |

### Work unit evidence

| Evidence | Value |
|----------|-------|
| Focused test command | `cargo test -p elepe-store`: exit 0 |
| Runtime harness | Child processes that abort; timing on 5 and 50 MB, all in temporary folders. No program was started |
| Rollback boundary | Revert the five commits; copies already made are plain databases |

### Gates (task 6.8)

`cargo fmt --all --check`, clippy with `-D warnings` and the doc gate: exit 0. `cargo test --workspace`: 1352 passed, 0 failed, 3 ignored (the timing test is the new one). Windows-only tests run on this machine: the four of `open::tests::windows`, `a_file_another_program_holds_is_held`, the held unfinished file and the held finished copy: ok.

### Line count

Phase 6 alone, against `25a6fff`, without `openspec/` and `Cargo.lock`: 452 added, 40 deleted, 492 in all. Under 800, above the forecast of 230 to 320.

### Deviations

- A finished copy is compared only when it is a regular file: a folder or a link under its name is ignored.
- A copy that cannot be read is skipped at once, with no wait. At worst one more copy is made.

### UI gates (task 6.9)

`pnpm -C ui test` with `ELEPE_BROWSER` set: 198 files, 4873 passed, 4 skipped. `pnpm -C ui lint` and `pnpm -C ui typecheck`: exit 0. `git diff main...HEAD -- ui` is empty.

A first run of the UI tests, at the same time as the cargo gates, failed 2 tests on the 5 s default timeout (`App.test.tsx`, `archetypes.test.ts`). The run above, with nothing else running from here, passed them.

