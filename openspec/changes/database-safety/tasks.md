# Tasks: A database that is never lost in silence

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,570 to 2,070 authored, over 6 PRs (design "PR Slices") |
| 400-line budget risk | High (PR 4 and PR 5 come close to 400) |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 to PR 6, in the design's order and content |
| Delivery strategy | ask-on-risk, already resolved by the maintainer |
| Chain strategy | stacked-to-main (settled by the maintainer, 2026-12-24) |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

The maintainer has settled six PRs, stacked to main. No further decision is needed before apply.

**Changed on 2026-12-24, after PR 1:** the maintainer raised the limit to 800 authored lines per PR. The phases stay as they are, and the PRs become four: phase 1; phases 2 and 3; phase 4; phases 5 and 6. Phases 2 and 3 came out at 1,296 lines, so they ship as two PRs: phase 2, with 963 lines and the maintainer's exception, because its first commit alone does not pass clippy; and phase 3, with 333. Where this file says "PR 2" to "PR 6" in a task, read "phase".

### Suggested Work Units

| Unit (lines) | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 (220-300) | Schema 3 fixture, fingerprints, guards | 1 | `cargo test -p elepe-store --test released_schemas --test migrations` | N/A: tests only | Revert, tests and docs only |
| 2 (300-380) | Cases, order of the open, words in the log | 2 | `cargo test -p elepe-store` and `cargo test -p elepe --test log_leaks` | N/A: only the log changes, proven by tests on temporary folders | Revert the PR; no stored format changes |
| 3 (200-280) | Look before SQLite, retry, held and no permission | 3 | `cargo test -p elepe-store` | The Windows-only tests, run on this machine | Revert the PR |
| 4 (300-390) | The box, Elepé closes, stand-ins removed | 4 | `cargo test -p elepe` | USER 4.6 and 4.7 | Revert: the window opens as before |
| 5 (320-400) | Checked copy before a schema change | 5 | `cargo test -p elepe-store` and `cargo test -p elepe --test log_leaks` | The real pending change from a schema 2 file, in a temporary folder | Revert, only while no script 004 exists |
| 6 (230-320) | Reuse of identical copies, crash tests, measuring, docs | 6 | `cargo test -p elepe-store` | Child process that aborts; timing on 5 and 50 MB | Revert the PR; copies already made are plain databases |

## How every phase works

- Phases are sequential, and the note above says which ones share a PR. Each PR is stacked on the one before it. Tasks run in order with one writer; none runs in parallel.
- Push, pull requests and merges are the maintainer's. They are not tasks here.
- TDD: write the tests, run them, see them fail (RED), write the code until they pass (GREEN), then tidy. Record RED and GREEN output in `apply-progress.md`. A test marked "guard" already passes: record that it does. One commit per work unit, tests included, Conventional Commits, no AI attribution.
- No task opens a database under the release or development data folder, or under the roaming profile folder. Tests use temporary folders and invented rows only. The development copy's folder is touched only in task 4.7, with the maintainer's word and a backup.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/`, `Cargo.lock` and generated files. Over 800 in one PR: stop and report. Never cut tests or comments to fit.
- GATES: `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo test --workspace`; `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`. A new worktree needs `pnpm install` and `pnpm -C ui build` once. No UI file changes, so the UI gates run only in task 6.9.
- Windows-only tests (`#[cfg(windows)]`) run on this Windows machine by the implementer, with the command and result recorded in `apply-progress.md`, because CI is Ubuntu only. Unix-only tests (`#[cfg(unix)]`) cannot run here: record them as pending until CI runs them.
- "Files as before" means: every row, the schema number and the list of files are unchanged. Every failure test asserts it through one shared test helper.

## Phase 1: Released schemas stay readable (PR 1)

Serves: database-safety "Released schemas stay readable".

- [x] 1.1 RED: create `crates/elepe-store/tests/released_schemas.rs` with: the schema 3 fixture opened by `Database::open` has the same `(type, name, tbl_name, sql)` list as a new database and keeps every row of all six tables; the SHA-256 of every script in `crates/elepe-store/src/migrations/` (read-only) matches a value kept in the test, with a comment saying a value may change only if the script was never released; a script with no fingerprint fails; a released schema from 3 to the one before the newest with no fixture fails, and schema 3 is required by name. Test the two guard functions with invented lists, since today's list is empty. Add `sha2` 0.11 as a dev-dependency in `crates/elepe-store/Cargo.toml`. Done when the fixture and fingerprint tests fail.
- [x] 1.2 Make the fixture once: throwaway worktree at tag `v1.0.0` outside this one, a small throwaway test there that creates a database in a temporary folder with that code, write out its `sqlite_schema.sql` texts, then remove the worktree and folder. Write `crates/elepe-store/tests/fixtures/schema-3.sql`: the `CREATE` texts as stored, invented rows in all six tables (with disc numbers and the recently-played cursor), `PRAGMA user_version = 3`, LF line endings. No real data at any point. Done when the file holds the tag's schema and how it was made is recorded.
- [x] 1.3 GREEN: fill the fingerprints in `crates/elepe-store/tests/released_schemas.rs`; in `crates/elepe-store/tests/migrations.rs` replace `release_1_0_0_file`, which uses the live scripts, with the fixture, keeping its assertions. Then edit one released script for a moment (a comment only), see the fingerprint test fail, and undo it; record both. Done when the tests pass and the scripts are unchanged; commit.
- [x] 1.4 Add to `docs/development.md` what a fixture is, how to make the next one and that a released script is never edited. Done when committed.
- [x] 1.5 Run GATES and the line count. Done when all pass and the count is recorded.

## Phase 2: Failures told apart (PR 2)

Serves: database-safety "Failures are told apart", "A leftover write log is never thrown away", "A failure changes and removes nothing", "Damage that a start does not see"; local-log "Events that are recorded". Design decisions 1, 2, 3, 10.

- [x] 2.1 RED: in `crates/elepe-store/src/open/tests.rs`, a table test of the classification: each cause of design decision 1 in each of the three stages (ordinary open, copy, update) gives its case; `code()` of the nine cases is a different word each, letters only; `kind()` is letters only and holds no planted path or SQL; `from_folder` gives no permission, full disk or other. `CannotOpen` and `ReadOnly` in the ordinary open give "other" until PR 3. Done when they fail.
- [x] 2.2 GREEN: create `crates/elepe-store/src/open.rs` with `OpenFailure`, `OpenError { failure, kind }` (implements `std::error::Error` with a fixed text, keeps no source error) and the classification; declare and export in `crates/elepe-store/src/lib.rs`. Done when 2.1 passes; commit.
- [x] 2.3 RED: in `crates/elepe-store/src/open/tests.rs`, with the shared "files as before" helper: a newer database is "newer", also with rows only in `-wal`, and `elepe.db` and `-wal` keep the same bytes; a number of -1, random bytes and a broken header are "damaged" with the file byte for byte as before; a broken `sqlite_schema` is "damaged"; a missing and an empty `elepe.db` beside a `-wal` with content are "damaged" and both files keep their bytes; no database, and an empty one with no `-wal` or an empty `-wal`, open normally; a second connection holding a lock is "locked" (short patience), and released in time it opens; after the lock is gone the same rows are read; a folder with a finished copy and a preferences file still holds them after a failure. Done when the new cases fail (note the ones that already pass as guards).
- [x] 2.4 RED: in the same file, with invented migrations through `open_with`: a new database where a script sets `max_page_count` and then inserts is "full disk" (a real `SQLITE_FULL`); an older database whose script has a bad statement after a good one is "update failed", with the old number and every row. Guard: a current database with a damaged page in a table the start does not read opens, the later query on that table returns a `StoreError`, and no file is removed (spec "A damaged page found later"). Done when the two cases fail.
- [x] 2.5 GREEN: in `crates/elepe-store/src/open.rs`, add the private `Patience` and `open_with`, and the order of design decision 2, steps 2 and 4 to 9 without the read-only check: leftover `-wal`; 5 s busy timeout and `SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE` on before the first read; `user_version` first, above ours is "newer", below zero "damaged"; read `sqlite_schema`; then `journal_mode = WAL`, `foreign_keys`, `to_latest`, and the setting off again. Move `Database::open` to it in `crates/elepe-store/src/db.rs`; `open_in_memory` and queries keep `StoreError`; expose the shipped list as needed in `crates/elepe-store/src/migrations/mod.rs`. Done when 2.3 and 2.4 pass with all existing store tests; commit.
- [x] 2.6 RED: in `src-tauri/src/storage.rs` tests, a folder that cannot be created and a database that cannot be opened give their case word with no path; in `src-tauri/tests/log_leaks.rs`, `database_flow` expects `code=<case> kind=<cause>`, and a newer and a damaged database each write their own word, with no path, file name or error text. Done when they fail.
- [x] 2.7 GREEN: in `src-tauri/src/storage.rs`, write `code` (the case) and `kind` with the same fixed sentence, classifying the folder error with `OpenError::from_folder`; the stand-ins and the signature of `open` stay. Keep `io_code`. Done when 2.6 and `src-tauri/tests/log_lines.rs` (read-only) pass; commit.
- [x] 2.8 Run GATES and the line count. Done when all pass and the count is recorded.

## Phase 3: Look before SQLite does (PR 3)

Serves: database-safety "Failures are told apart" (locked, held, no permission), "A failure changes and removes nothing". Design decision 4. Between this PR and PR 4 a database that can only be read shows the vague message; nothing is released in between.

- [x] 3.1 RED (Windows only): in `crates/elepe-store/src/open/tests.rs`, under `#[cfg(windows)]`: `elepe.db` held with no sharing is "held"; held with reading allowed is "held", not "no permission"; held for 300 ms opens normally; the read-only attribute is "no permission"; newer and read only is "newer"; the same held and read-only cases for `-wal` and `-shm`. Each with "files as before". Done when they fail on this machine and the output is recorded.
- [x] 3.2 RED: in the same file: a folder in place of `elepe.db` is "other"; a `CannotOpen` or read-only result after a clean second look gives "other" or "no permission" (pure function test). Under `#[cfg(unix)]`, a folder and a file with no write permission through `chmod` are "no permission", skipped for root. Done when the cross-platform cases fail.
- [x] 3.3 GREEN: in `crates/elepe-store/src/open.rs`, add the look of design decision 4: open `elepe.db` (created when missing), and `-wal` and `-shm` when present, then close them before SQLite opens; Windows 32 and 33 retry every 250 ms for 5 s in all, then "held"; `PermissionDenied` at once; a folder is checked by itself; a bad look still lets SQLite read the number; the `is_readonly` check; the second look after `CannotOpen`, `ReadOnly` or a read-only open, creating a missing `-wal` when `elepe.db` is not empty. Done when 3.1, 3.2 and Phase 2 tests pass; record the Windows run; commit.
- [x] 3.4 Run GATES and the line count. Done when all pass, the Windows results are recorded and the Unix-only tests are listed as pending CI.

## Phase 4: The box, and Elepé closes (PR 4)

Serves: app-launch "A failed start is visible" and "What the box says"; listening-history "Persistence and migrations". Design decision 8.

- [x] 4.1 RED: in `src-tauri/src/start.rs` tests (fake `Notice`): for each of the nine cases, the whole text with "Elepé could not start.", the approved reason from the proposal's table, and the closing lines "Elepé did not delete anything. Your files are in this folder:" with the data folder of the release and of the development identifier; "locked" and "held" give one text; only "newer" holds the releases address; no user name, error text, "playlist" or code place; the five earlier texts are unchanged (guard); the log word is `Database`; two database failures show one box. Done when they fail.
- [x] 4.2 RED: in `src-tauri/src/storage.rs` tests, `open` returns `Err` with the case for a folder that cannot be created and for a database that cannot be opened; remove `an_unusable_location_reports_storage_errors_instead_of_stopping_the_app`. Update `src-tauri/tests/log_leaks.rs`, `src-tauri/tests/idle_launch.rs` and `src-tauri/tests/second_launch.rs` for the new return type, and have `log_leaks.rs` expect the case line. Done when they fail to build or pass for that reason; record it.
- [x] 4.3 GREEN: in `src-tauri/src/storage.rs`, `open` returns `Result<Storage, OpenFailure>`; delete the four stand-ins and the private error type. In `src-tauri/src/start.rs`, add `StartFailure::Database(OpenFailure)`, its texts, and correct the module comment. In `src-tauri/src/lib.rs`, call `start::fail` on the error, keeping the order window, database, Spotify and no `?` in `setup`. Done when 4.1, 4.2 and the order tests pass; commit.
- [x] 4.4 Add the nine cases to the ignored test in `src-tauri/tests/start_box.rs`, skipping repeated texts. Done when it compiles and `cargo test` skips it; commit.
- [x] 4.5 Update "A start that fails" in `docs/development.md` and add the box to `CHANGELOG.md` under 1.1.0. Run GATES and the line count. Done when committed, all pass and the count is recorded.
- [x] 4.6 USER: run `cargo test -p elepe --test start_box -- --ignored` and read every database text in the real box. A changed wording goes into `src-tauri/src/start.rs` and its tests before the PR.
- [x] 4.7 USER: one start of a development copy with an invented newer database. First give the word to touch the development data folder and back it up (`elepe.db`, `elepe.db-wal`, `elepe.db-shm` together). Expect the "newer" box, the development folder in it, and no window. While the box is open, launch again: no window and no second box. Then check the invented file is unchanged and restore the backup. An agent may only prepare the invented file in a temporary folder.

## Phase 4b: Links in the box (its own PR)

Serves: app-launch "The box opens what it names". Design decision 11.

- [x] 4.8 RED: in `src-tauri/src/start.rs` tests: the box of each failure as data (heading, body, links); only "newer" has the `releases` link; every box that names a folder has the `folder` link; the plain text of each box holds the approved words; a link word gives its fixed target and any other word gives none; when the box with links cannot be shown, the plain one is shown once. Done when they fail.
- [x] 4.9 GREEN: implement it with `winsafe` in `src-tauri/src/start.rs` (or a module beside it) and `src-tauri/Cargo.toml`, keeping `rfd` for the plain box. The unit tests, the integration tests and the app must all start with the new import. Done when 4.8 and all tests pass; commit.
- [x] 4.10 Update `src-tauri/tests/start_box.rs`, `docs/development.md` and the changelog line. Run GATES and the line count. Done when committed and recorded.
- [x] 4.11 USER: read the new boxes and use both links.

## Phase 5: A checked copy before a schema change (PR 5)

Serves: database-safety "A checked copy before a schema change", "A copy that fails stops the update", "Copies are never overwritten or thrown away"; listening-history "Persistence and migrations"; local-log "Events that are recorded". Design decisions 6 and 7.

- [x] 5.1 RED: in `crates/elepe-store/src/backup/tests.rs`: a schema 2 file with rows partly only in `-wal` gives one copy in `backups` with number 2 and every row, plays and albums heard in full included, and the database at the newest schema with every row; the schema 3 fixture with one invented script more does the same from 3; a current and a new database make no `backups` folder. Done when they fail.
- [x] 5.2 RED: in the same file: the name is `elepe-schema-<n>-<UTC>.db`; a taken name gives `-2`, then `-3`, and the existing file keeps its bytes; earlier copies stay unchanged; a partial `elepe-unfinished.db` and its `-journal` are removed by exact name, a similar file name in `backups` stays, and an unfinished file is never taken for a copy. Under `#[cfg(windows)]`, an unfinished file held without sharing for a moment is retried and the copy is made. Done when they fail.
- [x] 5.3 RED: in the same file, each with "files as before": a file named `backups` in the way is "copy failed"; the invented bad script is "update failed", old number, every row, finished copy kept; a `CHECK` break in an older database is "damaged" with the number unchanged and no finished copy; a second connection that stops the exclusive hold is "locked"; no space in the copy stage is "full disk", for `SQLITE_FULL` and for the system's storage full (classification test; use a real cause too if one can be made on this machine, and record which). Done when they fail.
- [x] 5.4 GREEN: create `crates/elepe-store/src/backup.rs` per design decision 6 steps 1 to 6 and 7 without reuse: one connection with `NO_CKPT_ON_CLOSE` on, `PRAGMA main.locking_mode = EXCLUSIVE`, `BEGIN EXCLUSIVE; COMMIT`, read the number again, `quick_check(1)` on the source, `VACUUM INTO` the unfinished name, open the copy read only and check it and its number, `sync_all`, free name, rename. Then steps 8 and 9: `to_latest` on the same connection, close, ordinary open. Declare it in `crates/elepe-store/src/lib.rs` and call it from `crates/elepe-store/src/open.rs`. Done when 5.1 to 5.3 and all earlier tests pass; record the Windows run; commit.
- [x] 5.5 RED: in `src-tauri/tests/log_leaks.rs`, a schema 2 database in a folder with the planted name writes a line for the copy with `outcome=New`, then a later line for the schema change, with no path or file name. Done when it fails.
- [x] 5.6 GREEN: add `tracing` 0.1.44 in `crates/elepe-store/Cargo.toml` and the two fixed lines in `crates/elepe-store/src/backup.rs`. Done when 5.5 and `src-tauri/tests/log_lines.rs` (read-only) pass; commit.
- [x] 5.7 Run GATES and the line count. Done when all pass and the count is recorded.

## Phase 6: Reuse, crash tests, measuring and docs (PR 6)

Serves: database-safety "Copies are never overwritten or thrown away", "An interrupted update leaves a usable database". PR 5 and PR 6 must both be merged before script 004.

- [x] 6.1 RED: in `crates/elepe-store/src/backup/tests.rs`: two failed updates of the same database leave one finished copy, unchanged, with the second log outcome "reused"; a copy of the same number and length but other bytes is kept and a new one is made. Done when the first fails.
- [x] 6.2 GREEN: in `crates/elepe-store/src/backup.rs`, compare the checked copy byte for byte with finished copies of the same number and length; if equal, remove the unfinished file and write `outcome=Reused`. Done when 6.1 passes; commit.
- [x] 6.3 In `crates/elepe-store/src/backup/tests.rs`, the four interrupted cases: a partial unfinished file left by hand (next open makes and checks a new copy and updates); a child process of the test binary that calls `abort` after the copy and before the change; another that aborts inside the change through `M::up_with_hook` (old schema and every row, then updates); a completed update opened again makes no new copy. Each case is run to see the assertions can fail; record it. Fix `crates/elepe-store/src/backup.rs` if one does. Done when all pass on this machine; commit.
- [x] 6.4 Add an ignored timing test in `crates/elepe-store/src/backup/tests.rs` that builds invented databases of 5 and 50 MB in a temporary folder and times the check and the copy. Run it and record the times in `apply-progress.md`. A result that leaves the screen empty for long is reported to the maintainer, not fixed here. Done when both times are recorded; commit.
- [x] 6.5 In `docs/development.md`: where the copies are, that all are kept, how to go back (close Elepé, move `elepe.db`, `elepe.db-wal` and `elepe.db-shm` away together, copy the backup as `elepe.db`, use a version that reads that schema), and that deleting your data means the three files and `backups`. Done when committed.
- [x] 6.6 In `docs/roadmap.md`, change the migrations line: all copies are kept, in `backups`. Add the copy to `CHANGELOG.md` under 1.1.0. Done when committed.
- [x] 6.7 Check every row of the table below against its test and record any scenario with no automated proof in `apply-progress.md`. Done when recorded.
- [x] 6.8 Run GATES and the line count. Done when all pass, the Windows results are recorded and the count is recorded.
- [x] 6.9 Final UI gates, though no UI file changed: `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`; confirm `git diff` shows no change under `ui/`. Done when all pass.

## Spec coverage

"Existing" means a test already in the repository, which must stay green.

### database-safety

| Scenario | Task |
|---|---|
| A newer database | 2.3, 2.5; box 4.1, 4.3 |
| A lock that is not released | 2.3 |
| A lock that is released in time | 2.3 |
| A file held without sharing | 3.1, 3.3 |
| A file held that others may read | 3.1, 3.3 |
| A file held for a moment | 3.1, 3.3 |
| A file that is not a database | 2.3 |
| A schema number below zero | 2.3 |
| A database that can only be read | 3.1 (Windows), 3.2 (Unix); no window 4.3 |
| A full disk | 2.4; copy stage 5.3 |
| An unknown failure | 2.1, 3.2; box 4.1 |
| A missing database with a leftover write log | 2.3 |
| An empty database with a leftover write log | 2.3 |
| A first start | 2.3 |
| A first start cut short | 2.3 |
| Rows after a failure | 2.3, 3.1, 5.3 (shared helper) |
| Files after a failure | 2.3, 5.2, 5.3 |
| A start after the cause is gone | 2.3 |
| A damaged page found later | 2.4 |
| A pending schema change | 5.1 |
| A current database | 5.1 |
| A new database | 5.1 |
| Damage found before a schema change | 5.3 |
| A name already taken | 5.2 |
| Older copies are kept | 5.2 |
| Repeated failed updates | 6.1, 6.2 |
| No space for the copy | 5.3 (see the note below) |
| The copy cannot be written | 5.3 |
| The schema change fails | 2.4, 5.3 |
| Ended while copying | 6.3 |
| Ended between the copy and the schema change | 6.3 |
| Ended during the schema change | 6.3 |
| Ended after the schema change | 6.3 |
| A schema 3 database | 1.1 to 1.3 |
| An edited released script | 1.1, 1.3 |
| A released schema with no example | 1.1, 1.3 |

### app-launch

| Scenario | Task |
|---|---|
| The web runtime cannot start | Existing (`start.rs`), 4.3 |
| The data folder cannot be determined | Existing (`start.rs`), 4.1 |
| A panic before the window shows | Existing (`start.rs`) |
| A panic after the window shows | Existing (`start.rs`) |
| A database that cannot be opened | 4.1 to 4.3, 4.7 |
| A second launch while the box is open | 4.7 only (USER) |
| Content of the box | 4.1, 4.6 |
| The folder is usable | Existing text tests; live check done with the local log change |
| A database failure names the data folder | 4.1, 4.6 |
| A development copy names its own folder | 4.1, 4.7 |
| A newer database says where to get the program | 4.1, 4.6 |
| The other texts are unchanged | 4.1 |
| The releases page | 4.8, 4.9; USER 4.11 |
| The folder (link) | 4.8, 4.9; USER 4.11 |
| Links cannot be shown | 4.8, 4.9 |

### local-log

| Scenario | Task |
|---|---|
| Start and exit | Existing |
| Login, logout and lost login | Existing |
| A failed command | Existing |
| A token that cannot be saved | Existing |
| A database failure names its case | 2.6, 2.7, 4.2 |
| A schema change is recorded | 5.5, 5.6 |

### listening-history

| Scenario | Task |
|---|---|
| Restart | Existing (`storage.rs`), 4.2 |
| A schema change keeps the history | 5.1 |
| A schema change that cannot be made | 4.3, 5.3 |

### Notes on proof

- "No space for the copy": the design names no real cause for a full disk during `VACUUM INTO`. Unless task 5.3 finds one, it is proven by the classification only, and the unchanged rows by the other copy failures.
- "A second launch while the box is open" has no automated test: it needs two real processes.
