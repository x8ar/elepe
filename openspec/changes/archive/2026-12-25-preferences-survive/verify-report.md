# Verify report: preferences-survive

Date: 2026-12-25. Mode: Strict TDD. Checked at `9f8eb90`, base before the change `314aeb5`. Windows 11.

## Verdict

Pass with warnings: 0 critical, 2 warnings, 5 suggestions. Tasks 8.1 and 8.2 are the maintainer's and are pending.

`main` (`520f41a`) has the same tree as the checked commit, so both parts are already merged.

## Task state

| Tasks | State |
|---|---|
| 1.1 to 7.2 (13 tasks) | Ticked, and the code, tests and docs are there |
| 8.1 changelog line approval | Pending (maintainer) |
| 8.2 live check on the development copy | Pending (maintainer) |

## Checks

| Command | Result |
|---|---|
| `cargo fmt --all --check` | Exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | Exit 0 (up to date build) |
| `cargo test --workspace` | Exit 0: 1383 passed, 0 failed, 3 ignored |
| `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` | Exit 0 |
| `pnpm -C ui typecheck` | Exit 0 |
| `pnpm -C ui lint` | Exit 0 |
| `pnpm -C ui test` | Not rerun: nothing under `ui/` changed since `9f8eb90`. Earlier result at this code: 4873 passed |

Inside the workspace run: `elepe` library 611 (36 `preferences::tests`, 6 of them under `held`; 28 `commands::preferences::tests`), `tests/preferences.rs` 11, `log_leaks` 1, `log_lines` 5.

`git status` in the worktree was clean after the checks, so no binding was left changed. The `build_command` of `openspec/config.yaml` was not run. The app was not started and no real data was opened.

Authored lines outside `openspec/`, without the generated binding: first part 713, second part 551, each under 800.

## Scenarios: app-shell (30)

Short names: F = `src-tauri/src/preferences/tests.rs`, S = `src-tauri/src/commands/preferences/tests.rs`, I = `src-tauri/tests/preferences.rs`. W = Windows only.

| Scenario | Test | Result |
|---|---|---|
| Restart | S `a_choice_survives_a_restart` | Proven |
| Window size restart | I `a_window_size_set_through_preferences_set_reaches_the_fit_and_is_what_the_next_launch_reads`; F `a_file_from_before_the_window_size_...`, `a_window_size_outside_2_to_4_reads_as_automatic` | Proven |
| Always on top is not understood | F `a_value_not_understood_costs_only_its_own_choice` | Proven |
| The accessible font is not understood | Same, and F `a_number_in_place_of_a_switch_is_not_understood` | Proven |
| The CRT choice is not understood | Same, and I `a_launch_over_one_value_not_understood_reads_the_other_three` | Proven |
| The window size is not understood | Same (text), F `a_window_size_that_is_no_whole_number_is_not_understood` (fraction) | Proven |
| A whole number that is no window size | F `a_whole_number_that_is_no_window_size_reads_as_automatic` | Proven, see W1 |
| A key is missing | F `a_file_missing_a_key_...`; S `a_file_gone_at_the_save_...` (the exact file of the scenario) | Proven |
| A first launch | F `a_first_launch_gets_the_defaults_with_the_crt_effect_on` | Proven |
| An unknown key is kept | F `a_save_keeps_what_the_listener_did_not_change` | Proven |
| A value not understood is kept when another choice changes | Same; S `a_value_not_understood_stays_until_that_choice_changes` | Proven |
| A value not understood is replaced when that choice changes | F `a_value_not_understood_is_replaced_when_that_choice_changes` | Proven |
| A window size out of range is kept when another choice changes | S `a_window_size_out_of_range_stays_until_a_size_is_chosen` | Proven |
| A window size out of range is replaced when the size changes | Same | Proven |
| A missing key is added | F `a_save_adds_the_keys_the_file_lacks` | Proven |
| The file is gone at the save | S `a_file_gone_at_the_save_is_written_with_the_four_choices_in_force` | Proven |
| A failed save goes out with the next one | S `a_failed_save_goes_out_with_the_next_one` | Proven |
| A failed write leaves the old file | F `a_failed_write_leaves_the_previous_file_untouched`; S `a_failed_save_is_reported_...` | Proven |
| A save replaces the whole file | F `saving_creates_the_directory_and_leaves_no_temporary_file` | Proven |
| A broken file gives the defaults | F `a_file_that_is_not_an_object_...`, `an_unreadable_file_...`, `a_file_cut_short_...`, `a_start_leaves_a_broken_file_unchanged` | Proven |
| A broken file is kept aside | F `a_save_keeps_a_broken_file_aside` | Proven |
| Keeping aside fails | F `a_broken_file_that_cannot_be_kept_aside_stays`; S `..._fails_the_save_and_the_choice_holds` | Proven |
| A second broken file | F `a_second_broken_file_replaces_the_kept_one` | Proven |
| A good file that could not be read at start | S `a_file_not_read_at_start_keeps_what_the_listener_did_not_change` | Proven |
| A later save after a failed start read | Same | Proven |
| Still unreadable at the save | S `a_file_still_unreadable_at_the_save_is_not_replaced` | Proven |
| A file held for a moment at start | F `held::a_file_let_go_within_the_wait_is_read` | Proven (W) |
| A file held for a moment at a save | F `held::a_save_waits_for_a_file_to_be_let_go`, `a_broken_file_let_go_...` | Proven (W) |
| A file held longer than the wait | F `held::a_file_held_longer_than_the_wait_is_neither_read_nor_replaced` | Proven (W) |
| No permission to read | F `held::a_read_that_is_refused_is_not_waited_for` | By proxy (W), see S1 |

## Scenarios: local-log (12)

L = `src-tauri/tests/log_leaks.rs`.

| Scenario | Test | Result |
|---|---|---|
| Start and exit | `log/mod.rs` `each_copy_writes_its_start_line_...` | Start line only, see S5 |
| Login, logout and lost login | L `login_flow` and the expected sentences | Proven |
| A failed command | `commands/shelf/tests.rs` (`command_failed`); L | Proven |
| A token that cannot be saved | L `login_flow` | Proven, level not asserted |
| A database failure names its case | L `database_flow` (exact lines) | Proven |
| A schema change is recorded | L `database_flow` (exact lines and order) | Proven |
| Preferences that are not read | L `preferences_flow` (exact lines; the `InUse` half is W) | Proven |
| A saved choice that is not understood | L `preferences_flow` | Proven |
| A broken file kept aside | L `preferences_flow` | Proven |
| Preferences that are not saved | L `preferences_flow` | Proven |
| Nothing from the file reaches the log | L `preferences_flow` and the planted value check | Proven |
| Normal differences between versions | L `preferences_flow` (no line at all) | Proven |

## Delta merge check

- app-shell: "Display preferences persist" exists by that name in the main spec. The MODIFIED block holds the whole earlier text and both earlier scenarios, with additions only.
- app-shell: the two ADDED requirements have names that the main spec does not have.
- local-log: "Events that are recorded" exists by that name. The MODIFIED block holds the whole earlier text and all six earlier scenarios, with additions only.

Both deltas merge without losing text.

## Strict TDD evidence

- RED and GREEN are recorded in `apply-progress.md` for phases 1 to 5; phase 6 is docs. The named test files exist and pass now. Historical RED runs were not repeated.
- Assertion audit of the changed test files: no tautology, no test without a production call, no loop over a possibly empty set of cases. 0 critical, 0 warnings.
- Coverage: skipped, no coverage tool is configured.

## Findings

### Critical

None.

### Warnings

- W1. The spec says a whole window size outside 2x to 4x, "however large", is read as no choice and costs nothing else. A number too large for the JSON reader (for example `1e400`) makes the whole file not understood: all four give defaults and the next save keeps the file aside. `apply-progress.md` records this, but the spec text does not. Very unlikely in practice; narrow the wording before archive.
- W2. CI runs on Ubuntu only, so the three held file scenarios, the no permission proxy, the refused rename and the `InUse` log line have no regression cover there. They passed in this run on Windows.

### Suggestions

- S1. "No permission to read" is proven with a folder in place of the file (error 5), not with a file whose permission was taken away.
- S2. "At most 250 ms in all" is only loosely tested (between 200 ms and 2 s), and no test shows that the steps of one save share the deadline. The file calls themselves are not bounded, as `apply-progress.md` says.
- S3. A file saved with a UTF-8 byte order mark is not understood (read in the code, not run; the old code rejected it too). For task 8.2, save `preferences.json` without one.
- S4. If the last rename fails after a broken file was kept aside, with no crash, no `preferences.json` remains and the next start gives the defaults. The spec words this exception for a crash only, and no test covers it.
- S5. "Start and exit", carried over unchanged, has no test for the exit line, and the token scenario does not assert the error level. Both predate this change.

## Not proven

- The flush before the rename (`sync_all`) was checked by reading the code.
- Nothing was run on Linux.
- The behavior in the running app (task 8.2).
