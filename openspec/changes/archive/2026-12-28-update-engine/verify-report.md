# Verification report: update-engine

Date: 2026-12-28. Code verified: `main` at `d6a2888` (phases 1 to 13, #212 to #233).

## Verdict

**PASS WITH WARNINGS.** Critical: 0. Warning: 2. Suggestion: 4. Tasks: 98 ticked, 0 open.

The code does what the specs ask, with one gap against a MUST (W1). Nothing found changes what installed copies trust. Several behaviours can only be proven by the step 7 work or the step 8 rehearsal; they are listed below.

## Checks

| Check | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0; no failure; 3 ignored (start box, one spotify, one store), not run |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, warnings denied | exit 0 |
| `pnpm -C ui lint`, `typecheck`, `tokens:check`, `art:check`, `notices:check` | all exit 0 |
| `pnpm -C ui test`, alone, with a browser set | **failed**: 9 failed, 5404 passed, 4 skipped, in 6 of 209 files |
| The same 6 files run again, alone | exit 0; 181 of 181 passed |

Not run: `rules.verify.build_command` of `openspec/config.yaml` (not in the requested list; clippy and the tests compiled the workspace), installers, `check-installer.ps1`, `hooks-test.nsi`, any release build or app run, ignored tests. GitHub was not contacted, so the CI results in `apply-progress.md` (12.5, 13.9) are its claims and were not checked. Coverage: no tool configured. CodeGraph: the worktree has no index, so files were read directly.

## Findings

### Critical

None.

### Warning

**W1. A second launch can put the blank window over the screen box.**
`src-tauri/src/instance.rs:49-53` brings the main window forward with focus, whatever else is open. `src-tauri/src/screen.rs:219` only takes the window out of the topmost ones once, before the box is made. The delta `app-launch` (spec line 11) says "The window MUST NOT cover the box"; design decision 8 (line 219) says a second launch brings the window forward as today. The two disagree.
For a listener: the natural answer to a screen that shows nothing is to open Elepé again. The window is transparent, so it can then sit unseen over the only box that says where to get a good version. Found by reading; not observed, and no test covers it. Decide before the first installer: skip the raise while the box is open, or record the exception in the spec.

**W2. The UI suite failed under load.**
9 tests in `App.panels.test.tsx`, `mockup.test.ts`, `fringe.test.ts`, `sheets/index.test.ts`, `SleeveBack.card.test.tsx` and `SleeveLines.test.tsx` failed: eight with a 5 s test timeout and one with the browser timing out. All passed alone. This change edits none of these files. It does not touch a listener, but the gate is not reliably green on this computer.

### Suggestion

**S1. The fixed values are guarded in the settings only, not in the code.**
`src-tauri/src/update/mod.rs:46` builds the plugin and `src-tauri/src/update/plugin.rs:87` configures its client. A later `.pubkey(...)` on the plugin builder, or a certificate relaxation in `configure_client`, would pass every test: the settings tests read JSON, the adapter tests build their own plugin, and the wiring tests only check that it loads. A wrong key in code would mean installed copies never update again. The code today is correct and the spec asks only for the settings; a test on these two call sites would close it.

**S2. Two ways a look or a download end with no result line.**
A look dropped by a yes or by closing writes nothing (`ask`, `service.rs:255`), and a panic of the source during a download writes "not installed" but no "download ended" line (`service.rs:296`). `local-log` asks for a line for each look and each download. It only makes a support log harder to read.

**S3. A rolled back release can make one yes fail.**
If the release page offers an older but skipped or put off number while a newer offer is on the screen, the yes is answered `WrongVersion` (`plugin.rs:11-14`, documented there). The offer comes back and an asked look repairs it.

**S4. The order "lower the window, then show the box" is sent, not confirmed.**
`screen.rs:219` posts the change to the main thread and starts the box on another. With "always on top" chosen and a busy main thread, the box could be made first. Unproven either way; try it by hand in the rehearsal.

## Asked points

| Point | Result |
|---|---|
| 1. Address, key, strict versions, install mode | Correct in `tauri.conf.json`: the one HTTPS address, `requireSignedVersion: true`, `passive`. `trusts_only_ours` compares the whole section, so any extra key, spelling or value fails (`any_other_updater_section_is_refused`, 17 altered copies). The key equals the committed fixture, and the committed public signature verifies with it, so key and fixture cannot be changed together unnoticed. Other config files may not hold a section or a key. Gap: S1 |
| 2. Yes, side playing, failures | The only way to a download is `update_start` with the version on offer. The install asks the driver to put away in one request, holds, flushes and checks `closed`. Every failure path, a panic included, returns to the offer |
| 3. Development copy | `source_for` returns none for it: no plugin, no source, no timer, no file. Identity follows `tauri::is_dev()`. The webview has no `updater:` permission |
| 4. Logs, events, answers | Lines are fixed sentences with `code` or `kind`. The snapshot holds the installed and offered versions, which the spec asks the screen to learn, and no address, path, signature or error text |
| 5. Closing | `on_run_event` closes the updates, then the screen watch, then puts back, flushes and writes the exit line. The history queue keeps refused writes, `flush` answers whether it is empty. A write that never succeeds blocks updates and is lost at close (accepted) |
| 6. Screen box | One per run, never in a development copy. Behind the app's window: W1 and S4 |
| 7. `update.json` | Wrong values count as absent one by one, unknown keys are kept, a broken file is kept aside, an unreadable one is never replaced |
| 8. Main specs | See "For the archive" |

## Spec coverage

"Proven" means a named test that passed in this run. Files: core `crates/elepe-core/src/update/tests.rs`; svc and inst `src-tauri/src/update/service/tests.rs` and `tests/install.rs`; plug `update/plugin/tests.rs`; file `update/file/tests.rs`; cfg `config_tests.rs`; scr `screen.rs`; start `start.rs`.

### app-update

| Requirement / scenario | Proof |
|---|---|
| A development copy never looks / runs for a long time | `a_copy_with_no_source_has_no_timer_writes_nothing_and_answers_off`, `a_development_copy_has_neither_and_every_request_answers_off` |
| / a request to check | `with_no_source_every_request_answers_off` |
| When Elepé looks / a start | `one_look_is_made_10_seconds_after_the_window_is_shown_and_none_before`, `the_updates_are_wired_after_the_turntable_and_start_after_the_window` (reads source text) |
| / no internet | Partly: `an_automatic_failure_leaves_everything_as_it_was`. "Window as fast" **not proven**: step 8 |
| / a day later | `the_next_look_is_due_when_24_hours_of_wall_clock_time_have_passed`, `a_computer_that_slept_looks_within_a_minute_of_waking` |
| / the clock is set back | `a_last_look_in_the_future_is_due_and_is_written_over`, `a_clock_set_back_during_a_run_is_due` |
| / a failed look on request | `an_asked_look_answers_with_the_offer_up_to_date_or_the_code` |
| Looks and downloads end / never answers | `a_look_that_is_never_answered_ends_after_15_seconds`, `dropping_a_look_that_is_never_answered_closes_its_connection` |
| / endless download | `a_download_ends_10_minutes_after_it_started`, `a_download_ends_after_30_seconds_with_no_new_bytes`, `dropping_a_download_closes_its_connection` |
| What a look sends / requests observed | `a_look_sends_nothing_of_the_copy_or_the_listener`, `a_download_sends_nothing_of_the_copy_or_the_listener`. Real GitHub: **step 8** |
| Only a higher version / higher | `a_higher_version_is_offered_and_compared_as_numbers`, `versions_are_compared_as_numbers` |
| / same or lower | `an_equal_or_lower_version_is_nothing_higher` (core and plug) |
| / missing or wrong answer | `an_answer_that_is_not_whole_is_a_bad_answer` |
| / file address without HTTPS | `a_file_address_that_is_not_https_is_refused`, `a_release_source_asks_over_https_only`. A redirect to HTTP has no test of its own; it rests on `https_only` |
| Not now and skip / not now | `not_now_drops_the_offer_until_it_is_asked_for_or_the_next_run`, `not_now_is_never_written_and_the_offer_returns_with_the_next_run`. The three keys: **step 7** |
| / skipped stays skipped | `a_skipped_version_stays_skipped_after_a_restart` |
| / higher after a skip | `a_version_higher_than_the_skipped_one_is_offered` |
| / asking by hand | `a_skipped_version_is_only_offered_when_asked_for` |
| What is remembered / first start | `a_missing_file_remembers_nothing_and_writes_no_line`, `the_time_of_a_look_is_written_when_it_starts` |
| / broken file | `a_file_that_is_not_an_object_of_json_is_kept_aside_before_the_next_save` |
| / one value not understood | `a_value_that_is_not_understood_is_absent_and_the_other_holds` |
| / file of a later version | `a_save_keeps_the_keys_it_does_not_know_and_the_other_value` |
| / save fails | `a_skip_that_cannot_be_saved_holds_for_the_run` |
| Nothing without a yes / offer left alone | `nothing_is_downloaded_without_a_yes`, `nothing_downloads_or_installs_without_a_yes_for_that_version` |
| / failure not repeated | `after_a_failure_nothing_starts_by_itself_also_after_a_restart` |
| Correctly signed file / wrong signature, no signed version, other version | `a_file_that_is_not_signed_for_the_offer_gives_no_package` |
| / cut short | the same, and `a_dropped_connection_fails_and_a_new_attempt_works` |
| What every copy trusts / address, key, strict off, relaxing setting | `the_settings_trust_the_release_address_and_key_and_nothing_else`, `any_other_updater_section_is_refused`, `the_key_in_the_settings_is_the_one_the_maintainer_signs_with`. A real release build signed with that key: **step 8 and the gate** |
| One update at a time / two presses | `two_presses_give_one_download`, `a_second_yes_is_under_way_and_changes_nothing` |
| / daily look during a download | `a_look_that_is_due_during_a_download_waits_for_its_end` |
| Never while a side plays / at the yes | `a_side_that_plays_refuses_the_yes` |
| / side starts during the download | `a_needle_dropped_during_the_download_goes_on_and_nothing_installs_later` |
| / needle drop during the install step | `a_drop_or_a_load_queued_behind_the_put_back_is_refused`, `every_command_but_an_eject_is_refused_during_the_hold` |
| Put back and history first / needle up | `the_record_is_put_back_and_the_history_written_before_the_installer_starts` |
| / nothing on the platter | `with_nothing_on_the_platter_what_waits_is_still_written` |
| / history cannot be written | `history_that_cannot_be_written_stops_the_update_and_waits_on` |
| / Spotify does not answer | `a_player_that_does_not_answer_stops_the_update_after_10_seconds` |
| / Spotify answers with an error | `an_error_from_spotify_does_not_stop_the_update` |
| Passive install keeps files / one version to the next | Files: the CI installer job only (not checked here). No question, reopening, nothing plays, login in real use: **not proven, step 8** |
| A failed update leaves Elepé usable / installer does not launch | `an_installer_that_does_not_start_brings_the_offer_back_and_is_not_tried_by_itself`. A real blocked launch: **step 8** |
| / full disk | `an_install_that_fails_before_the_launch_was_not_saved`. A real full disk: **step 8** |
| / internet drops | `a_dropped_connection_fails_and_a_new_attempt_works` |
| Closing during an update / during a download | `closing_during_a_download_runs_nothing_and_leaves_no_file`; in the install step `closing_during_the_put_back_...`, `closing_during_the_flush_...`, `closing_right_before_the_file_is_handed_over_...`. After the hand over, closing does not stop the installer (known, accepted) |
| What the screen can ask / ready after the offer | `an_offer_made_before_anyone_listens_is_in_the_state` |
| / nothing visible | By reading only: no component uses the update client or event. No test |
| / screen permissions | `no_plugin_command_is_exposed_to_the_webview`, `the_webview_may_call_exactly_the_app_commands_besides_window_controls` |

### release-build

| Requirement / scenario | Proof |
|---|---|
| Key only for a release build / no key | `only_the_release_overlay_asks_for_signed_update_files`; this run passed with no key supplied. The ordinary build: CI only |
| / CI output | `the_installer_is_signed_with_a_key_made_for_the_run_and_deleted`, `no_workflow_reads_a_secret`. Reading a real log: **not proven here** |
| CI proves the signed version / version in it | Script: `the_version_of_the_workspace_passes`. A real signed build: CI only |
| / missing or different | `a_signature_without_a_version_fails`, `another_version_fails`, `a_file_that_does_not_decode_fails` |
| / nothing leaves the runner | `the_workflows_upload_and_publish_nothing` |
| One version over another / files survive | `the_installer_check_keeps_the_listeners_files_over_a_higher_version` reads the script; the run itself is CI only. **Not proven here** |
| / loses a file; program not replaced | `the_installer_check_proves_that_its_update_checks_can_fail`; same limit. The installer check now and then hanging in CI has no proven cause |

### app-launch

| Requirement / scenario | Proof |
|---|---|
| Screen box / screen appears | `ready_before_the_end_gives_no_box`, UI "says the screen is ready after the first commit and not before" |
| / never appears | `an_unanswered_box_is_shown_at_the_end_of_the_wait_and_closes_elepe`, `the_screen_box_holds_the_approved_words_and_nothing_else`. The exit line after it: **not proven** (no test asserts it) |
| / slow computer | `the_box_is_off_the_main_thread_and_a_late_ready_keeps_elepe_open` |
| / always on top | `the_window_is_not_on_top_while_the_box_is_open_and_is_again_after` (order of calls only). Real stacking: **not proven**, W1 and S4 |
| / always on top after a slow computer | the same |
| / fails later | `a_failure_shows_one_box_and_closing_it_closes_elepe`; history by the exit path, no end to end test |
| / several failures | the same, `a_failure_after_a_box_was_shown_gives_none` |
| / no internet | By construction: the box uses no network. No test of its own |
| / development copy | `a_development_copy_shows_no_box` |
| / closed before the wait ends | `closing_elepe_before_the_wait_ends_shows_no_box` |
| What the box says / content, data folder, development folder, newer database, download lines, rest unchanged | `each_failure_says_why_and_where_the_log_is`, `each_database_failure_says_why_and_where_the_files_are`, `locked_and_held_share_a_text_and_each_gives_the_address_once`, `with_no_data_folder_the_box_names_no_log` |
| / folder is usable | `the_folder_of_the_box_is_the_folder_of_the_log`. Pasting it by hand: maintainer |
| The box opens what it names / releases page, folder | `every_box_opens_the_releases_page`, `a_link_word_gives_its_fixed_target`. The real click: by hand (task 1.4) |
| / links cannot be shown | `the_plain_box_is_shown_once_and_only_when_the_other_cannot_be`, `without_version_6_of_the_common_controls_there_are_no_links` |

### local-log

`log_leaks` below is `nothing_planted_reaches_the_log`.

| Requirement / scenario | Proof |
|---|---|
| Never holds / database, unreadable reply, request with an album, failed login, refused text | `log_leaks` |
| / failed update | `log_leaks`, `a_look_that_fails_writes_a_code_and_nothing_of_the_answer`, the download and install ones |
| Privacy test / clean log | `log_leaks` |
| / a leak is caught | By design of `log_leaks`; not re-run with a planted leak |
| Events / start and exit | Start: `each_copy_writes_its_start_line_into_the_logs_folder_of_its_data_folder`. Exit line: **not proven** (no test asserts it; older than this change) |
| / login, logout, lost login | `login_and_logout_are_written_at_info`, `a_rejected_refresh_that_clears_the_login_writes_a_line` |
| / failed command | `every_error_made_writes_one_warning_with_its_code`, `a_sync_with_no_network_records_one_failed_command` |
| / token cannot be saved | `a_login_that_cannot_be_saved_writes_an_error_with_no_token` |
| / database case, schema change | `log_leaks` |
| / preferences not read, choice not understood, kept aside, not saved, nothing from the file, normal differences | `log_leaks` (preferences flow, line by line) |
| / check and cancel, Client ID file fails | `log_leaks` |
| / update installed | `an_installed_update_writes_the_look_the_download_and_the_installer_in_that_order`, `before_the_installer_one_line_is_written` |
| / screen does not appear | `log_leaks`, scr box tests |

## For the archive

Each MODIFIED requirement, compared with the main spec:

| Requirement | Scenarios of the main spec | Changed on purpose |
|---|---|---|
| app-launch "What the box says" | All kept but one by name: "The other texts are unchanged" is replaced by "The rest of the texts is unchanged" | Download lines added; "words approved before" now means apart from those lines; "newer database" now says the address once |
| app-launch "The box opens what it names" | All three kept | Widened to any box, the screen box included |
| local-log "What the log never holds" | All kept, one added | Update address, signature, key and answer added |
| local-log "Privacy is checked by a test" | Both kept | Update marker and flows added |
| local-log "Events that are recorded" | All kept, two added; every bullet kept | The exit line bullet now allows the installer line in its place; update and screen lines added |

No requirement or other scenario would be lost. Watch:

- `app-shell` "Always on top" says the window stays above other windows until toggled off. The screen box lowers it for a while. Merging leaves that exception only in `app-launch`.
- `app-launch` Purpose covers a failed start only; it should also name the screen box.
- `release-build` "The installer is built and checked in CI" speaks of exactly one installer with the version of `Cargo.toml`. CI now also builds a second, higher one in another folder. The added requirement covers it, but the wording reads oddly beside it.
- The `local-log` delta starts from `client-id-setup`, which is archived and in the main spec. Nothing is missing on that account.
- W1: settle it first, or the main spec will state a MUST the code does not keep.

## Known and accepted

- Only step 7 or the step 8 rehearsal can prove: the notice and its keys, the real download, the real launch, `process::exit` and reopening with `/R`, antivirus or Smart App Control, a full disk, a clean machine, the first run after installing, the match of a release signature with the key.
- After the file is handed over, closing does not stop the installer.
- Windows proxy settings are not read. Open decision before the first installer (`docs/development.md`).
- The installer check hangs now and then in CI; cause not proven.

## Strict TDD

| Check | Result |
|---|---|
| TDD evidence reported | Yes, a table for each phase in `apply-progress.md` |
| Test files named there exist and pass now | Yes, the Rust suite; the UI ones too (W2 files are not theirs) |
| RED | Historical claims; cannot be replayed |
| Assertion quality | No tautology found by search; sampled tests assert behaviour. Not every test was read line by line. A few wiring order tests read source text |
| Coverage | Skipped, no tool |
| Linter and type checker | Clean |

Layers: Rust unit and integration tests (stand-in servers, mock runtime), UI component tests (Vitest); no end to end test exists. Counts by layer were not made for this change.
