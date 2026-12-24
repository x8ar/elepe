# Verify report: database-safety

**Verdict: PASS WITH WARNINGS.** 0 CRITICAL, 4 WARNING, 8 SUGGESTION. No defect of behavior was found. The warnings are about weak proof and one spec delta.

Verified on branch `docs/database-safety-archive` at `7b76f08` (41 commits after `b7ef41b`), Windows 11, mode Strict TDD. All 6 phases are ticked in `tasks.md`. No source, test or doc was left changed. No real database was opened and the app was not started.

## Gates

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace` | exit 0: 1352 passed, 0 failed, 3 ignored (box test, keyring test, timing test) |
| `cargo doc` gate (`-D warnings`, without `elepe`) | exit 0 |
| `git diff b7ef41b HEAD -- ui` | empty, so the UI gates were not run again |
| `git diff v1.0.0 -- crates/elepe-store/src/migrations/*.sql` | empty |
| Coverage | not available, no tool configured |

## Checks made by changing code for a moment (all restored)

| Change | Result |
|---|---|
| Shipped wait 5 s to 1 s | no test failed |
| Second look removed (`open.rs:238`) | no test failed |
| `is_readonly` check disabled (`open.rs:264`) | no test failed |
| Fold on close allowed again in `connect` | 2 tests failed, as they should |
| Answer of the bad look ignored | 2 Windows tests failed, as they should |
| No retry of the rename | no test failed |
| `sync_all` removed (`backup.rs:151`) | no test failed |

Two temporary probe tests (removed): the hold returned "locked" after 0.63 s with a 0.5 s wait and succeeded when a reader left after 1.5 s with the shipped wait, so the hold does wait. After a failed update, rows that were only in the `-wal` were all still there.

## Findings

### CRITICAL

None.

### WARNING

1. **The path "SQLite refuses or opens read only after a clean look" has no test of its wiring.** `crates/elepe-store/src/open.rs:238` and `:264` can both be removed with all tests green. `a_clean_second_look_leaves_other_or_no_permission` (`open/tests.rs:625`) tests two pure functions, and `only_the_second_look_makes_a_missing_write_log` (`:645`) calls `look` directly. This is the only protection, if the first look misses it, against a read-only database opening as if all were well.
2. **The 5 second wait of the spec is not pinned.** `open.rs:193` can be 1 s with all tests green. `a_lock_that_ends_in_time_opens` releases at 300 ms, and the "stays" tests use the short test wait.
3. **The app-launch delta lists a new requirement as modified.** "The box opens what it names" (`specs/app-launch/spec.md:91`) is under `## MODIFIED Requirements` (line 3), and `openspec/specs/app-launch/spec.md` has no requirement of that name. It should be under `## ADDED Requirements`, or archive must add it by hand so it is not lost.
4. **"No space for the copy" is proven by classification only.** `each_cause_has_its_case_in_each_stage` maps the causes to "full disk". No test makes a copy run out of space and then checks the number, the rows and the files. `apply-progress.md` says the same.

### SUGGESTION

1. `apply-progress.md:416` says the `Checked` type now holds `sync_all` too. The type only forces the call to `check_copy`. Removing `sync_all` alone leaves every test green, so "saved to disk before it gets its name" rests on reading `backup.rs:151`.
2. The retry of a held file at the rename (`backup.rs:184`) has no test. It is in the design, not in the spec.
3. "Rows after a failure": add `-wal`-only rows to the "update failed" test. `a_schema_change_that_fails_...` (`open/tests.rs:555`) uses rows already folded into the database. The behavior was right in the probe.
4. The held, read-only and read-only newer cases are `#[cfg(windows)]` and CI runs on Linux, so they only run by hand. A Windows job would keep them.
5. `CHANGELOG.md:39` says "Its links open the download page and the folder". Only the "newer" box has the download link.
6. `docs/development.md:157` "To delete your data" names the database files and `backups`, not the preferences or the logs.
7. `docs/roadmap.md:34` says each release is tested on "a real database" of every earlier schema. The fixtures hold the real schema and invented rows.
8. The main spec "What a second launch does" says the running copy brings its window forward. While a database box is open it cannot, and only the new scenario says so. An exception there would avoid two rules that disagree.

## Spec compliance

O = `crates/elepe-store/src/open/tests.rs`, B = `crates/elepe-store/src/backup/tests.rs`, R = `crates/elepe-store/tests/released_schemas.rs`, S = `src-tauri/src/start.rs` tests, L = `src-tauri/tests/log_leaks.rs`.

"Closes and shows no window" is proven for all database cases by the same chain: `storage::open` returns the case, S `the_window_comes_before_the_database_and_the_database_before_spotify` reads the source of `lib.rs`, and the maintainer saw it for "newer" (4.7).

### database-safety

| Scenario | Proof | Level |
|---|---|---|
| A newer database | O `a_newer_database_keeps_its_bytes`, `a_newer_write_log_is_left_as_it_was` | Proven |
| A lock that is not released | O `a_lock_that_stays_is_locked_and_nothing_is_lost` | Partial: not the 5 s (W2) |
| A lock that is released in time | O `a_lock_that_ends_in_time_opens` | Partial: only 300 ms (W2) |
| A file held without sharing | O `windows::a_file_another_program_keeps_is_held` | Proven, Windows only |
| A file held that others may read | same test, share "readers" | Proven, Windows only |
| A file held for a moment | O `windows::a_file_held_for_a_moment_opens` | Proven, Windows only |
| A file that is not a database | O `a_file_that_cannot_be_used_is_damaged_and_keeps_its_bytes` | Proven |
| A schema number below zero | same test | Proven |
| A database that can only be read | O `windows::a_read_only_file_is_no_permission_at_once`; Unix test runs only in CI | Proven on Windows; see W1 |
| A full disk | O `a_full_disk_while_making_a_new_database_is_full_disk` (real `SQLITE_FULL`) | Proven for a new database |
| An unknown failure | O `each_cause_has_its_case_in_each_stage`, `a_folder_in_place_of_a_file_is_other` | Proven |
| Missing database with a leftover write log | O `a_write_log_with_no_database_is_damaged_and_stays` | Proven |
| Empty database with a leftover write log | same test | Proven |
| A first start | O `no_database_and_an_empty_one_open_as_new` | Proven |
| A first start cut short | same test, states made by hand | Proven |
| Rows after a failure | O helper `before` in newer, held, read-only, copy failed and hold cases | Partial: not every case with `-wal`-only rows (S3) |
| Files after a failure | O `a_failure_removes_no_copy_and_no_preferences`, helper `before` | Partial: a finished copy and preferences together only for "newer" |
| A start after the cause is gone | O `a_lock_that_stays_is_locked_and_nothing_is_lost` | Proven |
| A damaged page found later | O `a_damaged_page_that_the_start_does_not_read_fails_later` | Partial: store error, not the words on screen |
| A pending schema change | B `a_schema_2_database_is_copied_with_every_row_and_then_updated` | Proven |
| A current database | B `a_current_and_a_new_database_make_no_copy` | Proven |
| A new database | same test | Proven |
| Damage found before a schema change | B `damage_found_before_a_schema_change_stops_it_with_no_copy` | Proven |
| A name already taken | B `a_copy_is_named_after_its_schema_and_time_and_replaces_nothing` | Proven |
| Older copies are kept | B `an_unfinished_copy_is_replaced_and_every_other_file_stays` | Proven |
| Repeated failed updates | B `failed_updates_of_the_same_database_leave_one_copy` | Proven |
| No space for the copy | classification table only | Partial (W4) |
| The copy cannot be written | B `a_copy_that_cannot_be_written_stops_the_update` | Proven |
| The schema change fails | O `a_schema_change_that_fails_is_update_failed_and_keeps_every_row` | Proven |
| Ended while copying | B partial file left by hand | Partial: no process ends during `VACUUM INTO` |
| Ended between copy and change | B `a_process_that_ends_during_an_update_leaves_it_for_the_next_start` (real abort) | Proven |
| Ended during the change | same test | Proven |
| Ended after the change | same test | Proven |
| A schema 3 database | R `every_fixture_opens_as_a_new_database_with_every_row` | Proven |
| An edited released script | R `no_released_script_has_been_edited`, guard test | Proven |
| A released schema with no example | R `every_released_schema_has_a_fixture`, guard test | Proven |

### app-launch

| Scenario | Proof | Level |
|---|---|---|
| The web runtime cannot start | S `a_missing_web_runtime_stops_before_a_window_is_asked_for`, text tests | Partial: the box and end of process are not automated |
| The data folder cannot be determined | S `with_no_data_folder_the_box_names_no_log` | Partial: same limit |
| A panic before the window shows | S `a_panic_on_the_main_thread_before_the_window_shows_the_box` | Proven |
| A panic after the window shows | S `a_panic_after_the_window_is_shown_shows_none` | Proven |
| A database that cannot be opened | `storage.rs` tests, S order test, `two_database_failures_show_one_box`; maintainer 4.7 | Partial: source text and a live check |
| A second launch while the box is open | maintainer 4.7 | No automated proof |
| Content of the box | S `each_database_failure_says_why_and_where_the_files_are` (whole text) | Proven |
| The folder is usable | S `a_link_word_gives_its_fixed_target`, `the_folder_of_the_box_is_the_folder_of_the_log` | Partial: paste and open are live checks |
| A database failure names the data folder | S whole text test | Proven |
| A development copy names its own folder | same test, `.dev` | Proven |
| A newer database says where to get the program | S `locked_and_held_share_a_text_and_only_newer_gives_the_address` | Proven |
| The other texts are unchanged | S `each_failure_says_why_and_where_the_log_is` | Proven |
| The releases page | S link tests; maintainer 4.11 | Partial: `dialog::follow` is live only |
| The folder (link) | same | Partial: same |
| Links cannot be shown | S `the_plain_box_is_shown_once_and_only_when_the_other_cannot_be`, `without_version_6_of_the_common_controls_there_are_no_links` | Partial: the plain box itself is not seen |

The nine database texts and the two closing lines match the proposal word for word.

### local-log

| Scenario | Proof | Level |
|---|---|---|
| A database failure names its case | L `database_flow` (exact lines, nothing after the values), O `every_case_has_its_own_word` | Proven |
| A schema change is recorded | L, copy line before the change line, no file name | Proven |
| Start and exit; Login, logout and lost login; A failed command; A token that cannot be saved | tests from earlier changes | Unchanged scenarios, not read again; the suite passes |

No path, file name or error text reaches the database log lines: `OpenError` keeps only the case and a name of letters, and L checks the planted values and the file names.

### listening-history

| Scenario | Proof | Level |
|---|---|---|
| Restart | `storage.rs` `the_play_history_and_its_cursor_survive_a_restart` and siblings | Proven |
| A schema change keeps the history | B schema 2 test (plays and albums heard in full, in the copy and after) | Proven |
| A schema change that cannot be made | B copy blockers and O failed change, S order test | Partial: "closes after its box" as above |

## Design and order

- The order is as designed: hold (`PRAGMA main.locking_mode = EXCLUSIVE`, `BEGIN EXCLUSIVE`), number read again, source check, `VACUUM INTO`, copy check and sync, name, then `to_latest` on the same connection.
- Each stage gives the failure of the design table. A newer database is named before the answer of the look. A new or current database makes no copy.
- A failed start removes only `elepe-unfinished.db` and its journal, by exact name, and only when a copy is about to be made. A failed open does not fold the `-wal`.
- The schema 3 fixture was not edited after the commit that froze it (`6ce98cd`).

## TDD compliance

- Each phase has a TDD cycle evidence table in `apply-progress.md`, with RED notes. The test files exist and pass now.
- Tests of 6.3 passed at once (behavior from phase 5); this is stated there, with the change that made each fail.
- Layers: unit and integration (cargo), one group with real child processes, three ignored manual tests in the workspace. No end to end tool.
- Assertion quality: no tautology or loop over an empty list found. The order test in `start.rs` reads source text; it is the only automated proof of the order.

## Limits

- Linux was not compiled or run here. The Unix permission test depends on CI.
- The maintainer's live checks 4.6, 4.7 and 4.11 are taken as reported.

## Next

`sdd-archive`, after the PR of phase 6 is merged. Handle W3 when the delta is applied. W1 and W2 are small tests that could be added before or after.

## After the report

- W3 is settled: the new requirement is now under `## ADDED Requirements` in the delta.
- S1, S6 and S7 are settled in `apply-progress.md`, `docs/development.md` and `docs/roadmap.md`.
- The PR of phase 6, #171, passed CI on Linux and is merged.
