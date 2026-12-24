# Verify report: local-log

Date: 2026-12-23. Source: branch `docs/local-log-close` at `504b77c`, whose code equals merged `main` (`db4012d`). Artifact store: openspec. Strict TDD project.

## Verdict

**PASS WITH WARNINGS.** No CRITICAL finding, 5 WARNING, 6 SUGGESTION. The code does what the change decided, nothing sends the log anywhere, and the four deltas do not drift from the main specs. Every gate passes; the UI suite failed once on a timeout outside this change and passed on the rerun.

Task 7.1 (a day of real use, maintainer) is still open, so "No traffic for the log" has no live result yet.

## Completeness

| Item | State |
|------|-------|
| Phases 0 to 6 | All tasks ticked. PRs #146 to #160 and the earlier ones are merged |
| 7.1 USER, procedure G | Open |
| 7.2 gates and verify | This report. Not ticked here |
| 7.3 archive, 7.4 USER | Open |

## Gates

| Gate | Exit | Result |
|------|------|--------|
| `cargo fmt --all --check` | 0 | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | pass |
| `cargo test --workspace` | 0 | 1260 passed, 0 failed, 2 ignored (32 result lines) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | 0 | pass |
| `cargo build --workspace` | 0 | pass |
| `pnpm -C ui lint` | 0 | pass |
| `pnpm -C ui typecheck` | 0 | pass |
| `pnpm -C ui tokens:check` | 0 | pass |
| `pnpm -C ui art:check` | 0 | pass |
| `pnpm -C ui metrics:check` | 0 | pass |
| `pnpm -C ui build` | 0 | pass |
| `pnpm -C ui test`, first run, local Chrome | 1 | 1 failed, 4871 passed, 4 skipped. See W1 |
| `pnpm -C ui test`, second run | 0 | 198 files, 4872 passed, 4 skipped |

The tree was clean after the builds and tests, so no generated file changed. The app was not started, and no example was run. No coverage tool is configured.

## Nothing is sent, and what cannot reach the file

Checked by reading the code.

- The only readers and writers of the log files are `src-tauri/src/log/writer.rs` (append, rename, size) and test code. No production code reads a log file or line back.
- The only IPC command of the change, `log_folder_open` (`src-tauri/src/commands/log.rs`), takes no argument and returns nothing or the fixed sentence "Log folder did not open.". No command returns log content or the folder path. The webview has no filesystem, HTTP or opener permission.
- Network code is in `elepe-spotify` only (the Spotify API and token endpoints), and it holds no reference to the log. There is no updater or telemetry, and the UI makes no request of its own.
- New crates in the shipped build (`tracing-subscriber` with its three small dependencies, `tauri-plugin-single-instance`, `rfd`) do not use the network. `tracing-subscriber` is built with `registry` and `std` only: no `env-filter`, no `tracing-log`, so the level cannot be changed from outside and library lines do not come in.
- Forbidden values are stopped four times: static `code()` words for every error type, the field list and value shapes in `log/fields.rs`, the source test `tests/log_lines.rs` (no formatted message, no printed value), and the planted-value test `tests/log_leaks.rs`.
- Tokens, codes, `state`, Client ID, account name, IDs, titles and artists have no field on the list to travel in. Panic messages are written only when they are fixed strings, and the place is cut so that no folder above the crate stays.

## Scenarios: local-log

"Covered" means a passing test that was read and proves it. Live results are those recorded in `apply-progress.md`; they were not repeated.

| Scenario | Code | Test or live check | State |
|----------|------|--------------------|-------|
| The first line | `log/mod.rs` (`plugin`, `turn_on`, `started`) | `log/mod.rs`: `each_copy_writes_its_start_line_into_the_logs_folder_of_its_data_folder`; `writer.rs`: `a_missing_folder_is_created_when_the_log_opens`; live C | Covered |
| Rotation by size | `log/writer.rs` (`put`, `rotate`) | `writer.rs`: `rotation_keeps_three_files_with_the_newest_lines_in_the_current_one`, `a_line_that_just_fits_stays_and_the_next_one_rotates` | Covered |
| A restart appends | `writer.rs` (`reopen`) | `a_restart_appends_and_counts_what_the_file_already_holds` | Covered |
| A killed process keeps its lines | `writer.rs` (one `write_all`) | `a_line_is_there_after_the_process_is_killed` | Covered |
| The folder cannot be written | `writer.rs` | `a_read_only_file_loses_lines_in_silence_until_it_can_be_written`, `a_file_where_the_folder_should_be_is_left_alone`; `log/mod.rs`: `a_data_folder_that_cannot_be_made_fails_as_it_did_without_a_log`; live F (app ran with a file in place of `logs`) | Covered |
| Rotation fails | `writer.rs` (`rotate`) | `a_blocked_rename_loses_lines_grows_nothing_and_reports_the_count`, `a_file_held_without_sharing_blocks_the_rotation_until_it_is_released`, `when_only_the_first_rename_works_the_next_try_goes_on` | Covered |
| An allowed field | `log/layer.rs`, `log/fields.rs` | `layer.rs`: `a_line_holds_the_utc_time_the_level_the_sentence_and_the_fields`, `every_allowed_shape_is_written_as_its_value` | Covered |
| An unknown field | `fields.rs` | `layer.rs`: `an_unknown_name_keeps_the_name_and_loses_the_value`; `fields.rs`: `a_name_that_is_not_listed_holds_nothing` | Covered |
| No override | `layer.rs` (`LEVEL`), `Cargo.toml` features | `layer.rs`: `the_shipped_level_is_information`. No test sets a variable | Partial (constant and feature list) |
| A database that cannot be opened | `storage.rs` | `storage.rs`: `a_database_that_cannot_be_opened_is_a_typed_error_with_no_path`; `tests/log_leaks.rs` (`database_flow`) | Covered |
| A reply that cannot be read | `http/client.rs`, `error.rs` codes | `log_leaks.rs` (`shelf_flow`) | Covered |
| A request that names an album | `http/client.rs` (no path field) | `log_leaks.rs` (`shelf_flow`); `crates/elepe-spotify/tests/http.rs` compares whole lines | Covered |
| A failed login | `auth/mod.rs` | `log_leaks.rs` (`login_flow`: wrong `state`, browser that does not open) | Covered |
| A library reports an error | `layer.rs` (`Targets`) | `a_line_of_a_library_is_dropped_at_every_level` | Covered |
| Clean log | all | `log_leaks.rs`: `nothing_planted_reaches_the_log` | Covered |
| A leak is caught | `log_leaks.rs` | Mutation recorded in `apply-progress.md`, "The leak caught, twice". Not repeated; the exact expected lines were read | Covered (recorded) |
| Start and exit | `log/mod.rs`, `lib.rs` (`RunEvent::Exit`) | Start line: test above. Exit line: live C only | Partial (exit is live only) |
| Login, logout and lost login | `auth/mod.rs` | `tests/auth.rs`: `login_and_logout_are_written_at_info`, `a_rejected_refresh_that_clears_the_login_writes_a_line` | Covered |
| A failed command | `commands/error.rs` (`IpcError::new`) | `error.rs`: `every_error_made_writes_one_warning_with_its_code`; `commands/shelf/tests.rs`: `a_sync_with_no_network_records_one_failed_command` | Covered |
| A token that cannot be saved | `auth/mod.rs` (`save_login`) | `tests/auth.rs`: `a_login_that_cannot_be_saved_writes_an_error_with_no_token`, `a_rotated_token_that_cannot_be_saved_writes_an_error_with_no_token` | Covered |
| A panic in a background task | `log/panic.rs` | `a_panic_in_a_spawned_task_leaves_a_line_before_the_previous_hook_runs` | Covered |
| A message that quotes data | `panic.rs` (`message`) | `a_message_built_from_data_is_not_written`, `only_a_fixed_string_is_a_message` | Covered |
| A panic in a dependency | `panic.rs` (`place`) | `the_place_is_cut_to_the_crate_and_the_path_inside_its_src` | Covered (see S1) |
| The right folder | `commands/log.rs`, `lib.rs` | `commands/log.rs`: `the_folder_of_the_running_copy_is_created_if_missing_and_shown`; `tests/identity.rs`; live F on the development copy | Covered. The release copy key was not checked live |
| The folder cannot be opened | `commands/log.rs`, `SettingsView.tsx` | `a_folder_the_system_cannot_show_is_a_fixed_sentence_and_holds_no_path`; `TopBarContainer.test.tsx`: "shows the failure line when the folder does not open, and keeps focus"; live F | Covered |
| No traffic for the log | none | Static reading above. Task 7.1 pending | Not covered by test or live check |

Requirement text with no scenario of its own, "Events that are recorded": the logout, clear, refresh, 401, session, database and second launch lines have tests. The preferences, unwritten history, Spotify setup, client build and exit lines of `lib.rs` have none (W3). See also W2.

## Scenarios: app-launch

| Scenario | Code | Test or live check | State |
|----------|------|--------------------|-------|
| A second launch of the same identity | single instance plugin, `instance.rs` | live B (maintainer) | Live only |
| Release and development side by side | identifier per copy | live B and C | Live only |
| After the first copy closes | plugin | live B | Live only |
| The window is behind other windows | `instance.rs` (`bring_forward`) | `tests/second_launch.rs`: `the_window_is_restored_then_shown_then_given_focus` (order); live B | Covered |
| The window is minimised | same | same test; live B | Covered |
| Nothing plays | `instance.rs` | `a_second_launch_writes_one_fixed_line_and_leaves_the_turntable_alone` | Covered |
| One log writer | plugin order in `lib.rs` | `log/mod.rs`: `the_log_opens_after_the_single_instance_check_and_before_the_opener`; second launch test; live C | Covered |
| The running copy hangs | inside the plugin | live, run by the orchestrator (10 s) | Live only |
| The web runtime cannot start | `start.rs` (`open_window`, `fail`), `lib.rs` (`main_window`) | `a_missing_web_runtime_stops_before_a_window_is_asked_for`, `a_window_that_is_not_created_or_does_not_exist_is_a_failure`; live D | Covered |
| The data folder cannot be determined | `lib.rs` `setup` | `start.rs`: `with_no_data_folder_the_box_names_no_log` (text only). The path from the failure to the box rests on reading | Partial |
| A panic before the window shows | `start.rs` (`watch_panics`, `report_panic`) | `a_panic_on_the_main_thread_before_the_window_shows_the_box`, `two_failures_show_one_box`; panic child tests for the line. The real hook with the real box was not run | Partial |
| A panic after the window shows | `start.rs` (`window_shown`) | `a_panic_after_the_window_is_shown_shows_none`, `a_panic_off_the_main_thread_shows_none_and_spends_nothing` | Covered |
| A database that cannot be opened | `storage.rs` (`open` never fails) | `storage.rs`: `an_unusable_location_reports_storage_errors_instead_of_stopping_the_app`. Nothing shows the window opening with no box | Partial (W4) |
| Content of the box | `start.rs` (`text`) | `each_failure_says_why_and_where_the_log_is`; live E | Covered |
| The folder is usable | `start.rs` | `the_folder_of_the_box_is_the_folder_of_the_log`; live D. The recorded results do not mention the paste step | Live only |

## Scenarios: spotify-auth

All in `crates/elepe-spotify/tests/auth.rs`; code in `auth/mod.rs` (`ensure_token`, `login`, `logout`).

| Scenario | Test | State |
|----------|------|-------|
| Revoked | `a_revoked_refresh_token_is_cleared_and_login_is_required` | Covered |
| A newer token is stored | `a_newer_stored_token_survives_the_rejection_and_is_tried_once` | Covered |
| The newer token is rejected too | `a_newer_token_that_is_rejected_too_is_cleared_with_no_third_try` | Covered |
| The newer token meets a network error | `a_network_error_on_the_newer_token_keeps_it_and_is_reported` | Covered |
| A temporary failure keeps the login | `a_temporary_failure_keeps_the_login_and_a_later_refresh_works` (network, 429, 503), `a_refresh_that_times_out_keeps_the_login_and_a_later_one_works` | Covered |
| An old refresh and a new login, rejected | `a_login_wins_over_an_old_refresh_that_is_then_rejected` | Covered |
| An old refresh and a new login, accepted | `a_login_wins_over_an_old_refresh_that_then_succeeds` | Covered |
| Logout | `logout_removes_the_stored_and_in_memory_tokens` | Covered |
| Logout during a refresh | `logout_during_a_refresh_that_succeeds_leaves_no_token` | Covered |
| A slow refresh | same test (memory empty at once); `src-tauri/tests/logout.rs`: `nothing_says_logged_out_before_a_slow_logout_has_ended` | Covered |
| Logout during a refresh that fails | `logout_during_a_refresh_that_fails_still_ends_logged_out` | Covered |

## Scenarios: app-shell (Settings panel)

UI paths are under `ui/src/`. Code: `features/window/SettingsView.tsx`, `TopBarContainer.tsx`, `settings.css`, `settingsLayout.ts`.

| Scenario | Test | State |
|----------|------|-------|
| Open and close | `TopBarContainer.test.tsx`: "opens a panel over the display with the toggles and closes it from the button", "opens from the keyboard" | Covered |
| Session block in settings | `App.settings.test.tsx`: "shows the account name and Log out in the panel and nowhere else" | Covered |
| Log out by keyboard | `TopBarContainer.test.tsx`: "Log out is visible on opening and logs out with one Enter, then the panel goes" | Covered |
| Escape | `TopBarContainer.test.tsx`: "Escape removes the panel and returns focus to the button" | Covered |
| Window size row | `SettingsView.test.tsx`: "has a Window size key between CRT effect and Log out...", "is built like the toggle rows..."; `bounds.test.ts` fit cases | Covered |
| Window size by keyboard | `TopBarContainer.test.tsx`: "focus stays on the Window size key while the size changes, and the new size is announced" | Covered |
| Nothing to choose | `SettingsView.test.tsx`: "with nothing to change it is aria-disabled, keeps focus and a press does nothing" | Covered |
| The panel is above the trip's dither | `features/window/settings.css.test.ts`: "(R3-8) is above the trip overlay's dither..." | Covered |
| One size with and without a record | `App.panels.test.tsx`: "with a record on Settings has the same size as with none" | Covered |
| A record arrives while the panel is open | `App.panels.test.tsx`: "a record arriving while it is open, and leaving again, changes nothing..." | Covered |
| Bare margins | `features/turntable/TurntableView.test.tsx`: "hides the strip, which stays mounted with its keys, and marks the section..." | Covered |
| Over the sleeve back | `features/turntable/scene/SleeveLines.test.tsx`: "is not drawn while Settings is open, and is back on close"; `turntable.css.test.ts`: "has no shadow while Settings is open..." | Covered |
| Closing over the sleeve back | `App.panels.test.tsx`: "over the sleeve back: closing leaves its page and its question as they were" | Covered |
| Escape over the sleeve back | `App.escape.test.tsx`: "the first press closes only Settings, the second acts below" (sleeve back rows) | Covered |
| A trip's lines still show beside the panel | z-order tests only, as at `panels-over-record` | Live record only |
| Open the log folder by keyboard | `SettingsView.test.tsx` and `TopBarContainer.test.tsx`: "a click, Enter and Space ..."; "asks the backend for the folder and for nothing that plays"; live F | Covered |
| The folder cannot be opened | `SettingsView.test.tsx`: "keeps an empty line for a failure..."; `TopBarContainer.test.tsx` failure cases; `settings.css.test.ts` | Covered |
| The log key fits | `settingsLayout.test.ts`: "fits the panel's inner height..."; `SettingsView.test.tsx` width and one line cases; captures at 2x, 3x, 4x | Covered |

## Spec drift

None. The three MODIFIED requirements were compared with `openspec/specs/` as they stand now:

- `app-shell` "Settings panel": only additions (the log key paragraph and three scenarios).
- `spotify-auth` "Refresh" and "Logout": only additions.

Archiving undoes no later edit. `local-log` and `app-launch` are new capabilities.

## Design against what was built

The design holds. Deviations, none of which breaks a requirement:

| Design says | Built |
|-------------|-------|
| `ErrorCode::code()` returns a `String` from the debug name | Exhaustive match returning `&'static str` |
| An error under a listed name goes through the word check | A value recorded as an error is always withheld |
| `Writer::line` method; lost count after the next success | `line` is the `LineSink` method; the count is written before the next line |
| Place rule uses `src` only | Also `unknown` for home and `target` cases; a dependency with no `src` gives its crate folder |
| "The start failed" is written by `start.rs` | True for every failure but a panic, which writes its panic line only; the `Panic` code never reaches the file |
| Box names the log folder | No folder for a missing data folder (approved) or a panic before the settings are read |
| `app.opener().open_path` | The free function `tauri_plugin_opener::open_path` |
| File changes table | Also `src-tauri/src/test_log.rs` and `src-tauri/tests/log_folder.rs` |
| PRs of at most 400 lines | Several commits and PRs are larger, recorded in `apply-progress.md` (S6) |

## TDD compliance

| Check | Result |
|-------|--------|
| Evidence reported | Yes, a table for every phase and slice |
| RED files exist | Yes |
| GREEN confirmed | Yes, all pass now |
| Triangulation | Adequate |
| Safety net | Recorded for modified code |

New Rust test files are mostly unit tests (`log/`, `start.rs`, `commands/log.rs`) with integration tests in `src-tauri/tests/`. UI tests are component tests. No end-to-end layer is configured. No tautology and no assertion without production code was found in the tests read. Some assert source text or CSS rules (W5). RED runs are historical and were not repeated.

## Findings

### CRITICAL

None.

### WARNING

- **W1. The UI suite failed once.** `ui/scripts/art/sheets/index.test.ts:57`, "is reproducible from one run to the next", passed the 5 s default limit. It passed alone (4 of 4) and in the second full run. Not part of this change, but it can fail a gate at random.
- **W2. One rejected refresh can leave no line of its own.** `crates/elepe-spotify/src/auth/mod.rs:431`: if reading the store fails right after `invalid_grant`, the `?` returns before any of the rejection warnings. The spec asks for each rejected refresh. The caller still records a failed command or a session warning, with the store's code.
- **W3. Event lines with no test.** `src-tauri/src/lib.rs:100`, `111`, `163`, `303`, `308`. The table "Scenarios or parts with no automated test" in `tasks.md` lists only the setup and exit lines; the preferences line (163) and the unwritten history line (303) are missing from it, and from the live records.
- **W4. "A database that cannot be opened" is not shown end to end.** No test or recorded live check shows the window opening with no box. The code supports it (`storage::open` cannot fail).
- **W5. Tests that read source or CSS instead of behaviour.** `src-tauri/src/start.rs` (`the_window_comes_before_the_database_and_the_database_before_spotify`, `neither_setup_nor_build_leaves_an_error_to_tauri`), `src-tauri/src/log/mod.rs` (the two order tests), `ui/src/features/window/settings.css.test.ts`. They are honest about it, but a rewrite that keeps the behaviour can break them.

### SUGGESTION

- **S1.** `src-tauri/src/log/panic.rs:70`: for a git dependency the place starts with the revision folder, not the dependency's name. `Cargo.lock` has no git dependency today.
- **S2.** `log/panic.rs:102`: a fixed panic message of a dependency is written. The panic requirement allows it, while "Only Elepé writes to the log" reads as if no library text could arrive. One sentence in the spec would settle it.
- **S3.** `src-tauri/tests/log_leaks.rs` does not plant `StoreError::Migration` or the PKCE verifier, and the account name is never read with success (line 413 refuses it).
- **S4. Stale statements in the change's files.** `apply-progress.md:3` (stops at Phase 5), `:5-31` (status table shows USER tasks and pushes as Open, no Phase 6 row), `:140` (says the design still names `dirs` 6.0.0), `:377-379` ("Next" points to Phase 2), `:1060` (6.6 and 6.7 open). `design.md:24` (`build()` can return `Ok` with no window, superseded in section 7), `:606` and `:614` (key label still an open question, approved in check F). `tasks.md:7` (753 lines merged, 12 PRs). The status table is worth fixing before archive.
  Corrected after this report, with S5 and S6.
- **S5.** `docs/roadmap.md:30` still says the log "will" be in the data folder.
- **S6.** `apply-progress.md:510`, `797`, `889`, `1004` say size exceptions need the maintainer's acceptance; no record of the acceptance was found beyond the approved PRs.

## Not checked, or not checked live

- Task 7.1: a day of real use, reading the log, and watching that nothing is sent for it (maintainer).
- The log key over a loaded record: seen in captures only. The key in the release copy.
- A full disk: cannot be produced by a test; the handling rests on reading `log/writer.rs`.
- A data folder that the system cannot give, and a real panic before the window shows.
- Whether Windows sign-out or shutdown writes the exit line. A missing line there would look like a forced close.
- This run started no app and read nothing under the user's application data folders.

## Next

No finding blocks the archive. Run task 7.1; a finding there reopens the phase that owns it. Then fix the stale status table if wanted and archive (7.3).
