# Verify report: player-read-pace

Date: 2026-12-22. Verified commit: `d91efd5` (branch `docs/player-read-pace-close`, the final code of the change).

## Verdict

**PASS WITH WARNINGS.** All gates pass and every scenario has at least partial test proof. No CRITICAL finding. 7 WARNING and 7 SUGGESTION findings. The warnings are places where the delta specs, or a main spec this change does not touch, say something the code does not do. Correct them before C.2, or the archive writes untrue requirements into `openspec/specs/`.

Task C.1 says "on merged `main`". This run was made on the branch above. The check that merged `main` has the same tree is left to the orchestrating session and is not part of this report.

## Gates

All run on this code, exit code 0.

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1139 passed, 0 failed, 1 ignored (the OS credential store test) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, warnings denied | clean |
| `cargo build --workspace` | pass |
| `pnpm -C ui test` (browser tests with a local Chrome) | 198 files, 4844 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | pass |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | pass |

The working tree was clean after the gates, so the generated bindings match the Rust types. Coverage: skipped, no coverage tool is configured. No example, app or login was run and nothing was sent to Spotify.

## Scenarios

Test bodies were read, not only their names. Every test named passed in the run above.

- **Covered**: a test asserts the outcome.
- **Composed**: the outcome is proven in parts; no single test goes end to end.
- **Partial**: a clause is not asserted, or differs from the code (see the finding).

Files: `core/` is `crates/elepe-core/src/turntable/`, `rt/` is `src-tauri/src/runtime/tests/`, `cmd/` is `src-tauri/src/commands/`, `sp/` is `crates/elepe-spotify/tests/`, `ui/` is `ui/src/features/turntable/`.

### turntable-playback: added requirements

| Scenario | Proof (file: test) | Status |
|---|---|---|
| A change made in Spotify shows on return | rt/reads.rs: `a_look_reads_at_once_and_lifts_the_needle_after_a_pause_in_spotify`; ui/volume/FaderContainer.test.tsx: "makes one call, marked as the focus's" | Composed |
| Ten focus events make one read | rt/reads.rs: `ten_looks_in_five_seconds_make_one_read`; cmd/volume/tests.rs: `a_focus_read_answers_what_the_driver_saw`; ui/volume/FaderContainer.test.tsx: "an answer that repeats the last poll sets the fader", "a null answer changes nothing" | Composed |
| Cued or needle up changes only the fader | rt/reads.rs: `a_look_while_cued_or_needle_up_reads_nothing_and_moves_nothing`; cmd/volume/tests.rs: `a_focus_read_with_the_needle_up_reads_only_the_volume` | Covered |
| A focus during a wait sends nothing | rt/reads.rs: `a_look_during_the_quota_pause_sends_nothing`; sp/http.rs: `nothing_is_sent_later_for_a_read_refused_during_a_wait`; sp/playback.rs: `a_refused_read_of_the_state_or_the_volume_fails_the_read` | Composed for a 429 wait |
| A lift during a slow read | rt/reads.rs: `a_lift_during_a_slow_read_pauses_at_once_and_the_late_answer_changes_nothing` | Covered |
| A side slept through is not counted | core/tests/observation.rs: `a_side_slept_through_with_a_clean_stop_is_not_counted`, `..._with_no_player_is_not_counted`, `..._into_other_music_is_not_counted`; rt/polling.rs: `a_sleep_past_the_end_leaves_the_side_uncounted`, `a_sleep_that_the_monotonic_clock_counts_leaves_the_side_uncounted_too`; core/sleep.rs: both clock kinds | Covered; no real sleep (7.9 pending) |
| A side paused during a sleep can go on | core/tests/observation.rs: `a_side_paused_during_a_sleep_can_go_on_and_then_counts` | Covered |
| A player that is gone after refused reads does not count | core/tests/observation.rs: `no_player_at_the_end_long_after_the_last_playing_read_does_not_count` | Covered |
| A player that is gone right after the side was seen playing counts | core/tests/observation.rs: `no_player_right_after_a_playing_read_counts`; rt/polling.rs: `a_side_gone_at_its_end_counts_after_a_refused_read_with_slow_answers` | Covered |
| Every read fails after the end | rt/faults.rs: `failed_reads_after_the_end_stop_and_the_needle_rests_in_the_runout`; core/tests/observation.rs: `five_minutes_of_failed_reads_is_a_runout_that_does_not_count`; core/tests/properties.rs: `no_sequence_of_failures_stretches_a_gap_past_thirty_seconds_or_outlasts_the_deadline` | Covered |
| A side read when it ended still counts | core/tests/observation.rs: `a_side_read_within_five_minutes_of_the_end_counts_after_refused_reads` | Covered |
| A refused read does not block a press | sp/http.rs: `a_refused_read_of_the_player_the_shelf_or_the_history_leaves_presses_going_out`; sp/playback.rs: `a_refused_read_of_the_player_leaves_the_listeners_presses_going_out`, `the_mode_read_before_the_first_side_goes_out_during_a_read_wait_and_the_settings_are_handed_back` | Composed (drop, lift and fader share the press class) |
| A refused press is answered at once and nothing starts later | rt/faults.rs: `a_drop_refused_to_slow_down_leaves_the_needle_up_and_nothing_starts_later`; sp/playback.rs: `a_drop_during_the_wait_is_refused_at_once_and_nothing_is_sent_later`; sp/http.rs: `a_refused_press_is_sent_once_and_the_next_one_is_refused_at_once` | Composed (W2 for a lift) |
| A refused press is not repeated | sp/playback.rs: `a_refused_play_fails_the_drop_and_nothing_follows`, `a_refused_prime_pause_or_volume_change_is_the_only_request`, and the other `a_refused_...` press tests | Covered |
| The read before the first side is part of the press | sp/playback.rs: `the_mode_read_before_the_first_side_goes_out_during_a_read_wait_and_the_settings_are_handed_back` | Covered |
| A refused pause is tried again after the wait | rt/faults.rs: `a_refused_pause_is_sent_once_after_the_wait_and_not_before` | Covered |
| No wait given | rt/faults.rs: `with_no_wait_it_is_tried_after_5_s_and_then_every_30_s`; core/tests/owed.rs: `no_wait_given_means_five_seconds_then_every_thirty` | Covered |
| Other music at the retry is left alone | core/tests/owed.rs: `other_music_at_the_retry_is_left_alone`, `what_is_said_goes_when_the_pause_is_no_longer_owed` | Covered |
| A new drop cancels the owed pause | rt/faults.rs: `a_new_drop_cancels_the_owed_pause`; core/tests/owed.rs: `a_drop_that_reaches_the_player_cancels_it_and_a_failed_drop_does_not` | Covered |
| Taking the record off keeps the owed pause | rt/faults.rs: `an_eject_reads_at_once_and_a_new_record_keeps_the_owed_pause`; cmd/turntable/tests.rs: `the_empty_platter_still_says_that_spotify_did_not_pause` | Covered |
| Given up when the side would have ended | rt/faults.rs: `a_pause_is_not_tried_after_the_side_would_have_ended`; core/tests/owed.rs: `it_is_given_up_when_the_side_would_have_ended`; core/tests/properties.rs: `a_pause_is_only_asked_for_after_a_read_that_shows_that_side_playing_and_never_after_its_end` | Covered |
| A wait longer than the side | core/tests/owed.rs: `a_wait_longer_than_the_side_is_never_tried_again`; ui/TurntableView.test.tsx: "takes both rows and is told as a status" (`pause_given_up`) | Covered |
| A failed pause at the runout is not repeated every second | rt/faults.rs: `a_failed_pause_at_the_runout_is_reported_and_retried_after_thirty_seconds`, `a_failed_runout_pause_is_not_sent_after_the_watch`, `a_runout_pause_given_up_is_said_until_the_listeners_next_action`; ui/TurntableView.test.tsx for the rows | Covered |

### turntable-playback: Clock and Runout

| Scenario | Proof (file: test) | Status |
|---|---|---|
| Drift | core/clock/tests.rs: `correct_re_anchors_and_reports_the_drift`; rt/polling.rs: `the_clock_is_corrected_for_half_the_round_trip` | Covered |
| Frozen progress in the tail does not hold the clock back | core/clock/tests.rs: `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` | Covered |
| A seek back outside the tail is followed | core/clock/tests.rs: `a_reading_behind_the_clock_outside_the_tail_is_followed` | Covered |
| A quiet side is read few times | rt/polling.rs: `a_quiet_22_minute_side_makes_at_most_52_reads_never_over_30_s_apart_and_reads_its_end` | Covered |
| Side ends | core/tests/scenarios.rs: `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes` | Covered |
| The last track plays to its end | core/tests/scenarios.rs: `the_last_track_is_never_paused_before_the_side_ends`; core/clock/tests.rs: `the_last_track_playing_to_its_end_is_never_a_runout` | Covered |
| Frozen progress in the tail is not yet a runout | core/tests/observation.rs: `a_stuck_end_is_held_until_the_grace_and_then_paused` | Covered |
| A clean stop back on the first track is the runout and is played through | core/clock/tests.rs: `a_clean_stop_on_the_first_track_in_the_tail_is_the_end`; core/tests/observation.rs: `a_clean_stop_at_the_end_is_played_through_without_a_pause` | Covered; also seen live (1a.8) |
| A player stuck at the end is paused after the grace | core/tests/scenarios.rs: `a_stuck_end_is_paused_when_the_grace_runs_out` | Covered |
| Spotify continues | rt/side.rs: `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it` | Covered |
| A listener's pause on the last track lifts the needle | core/tests/scenarios.rs: `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through` | Covered |
| A pause near the start is not a runout | core/clock/tests.rs: `a_stop_before_the_tail_is_a_pause_on_any_track` | Covered |
| A pause inside the tail counts as the runout | core/clock/tests.rs: `a_stop_measured_inside_the_last_two_seconds_is_the_end` | Covered |
| No active player at the end is the runout, not a fault | core/tests/observation.rs: `no_player_at_the_end_is_the_runout_not_a_fault` | Covered |
| No item at the end is the runout | core/clock/tests.rs: `another_item_means_the_side_ran_out` (third case) | Covered |
| No active player before the tail still lifts the needle | core/tests/observation.rs: `a_missing_device_lifts_the_needle_and_says_so` | Covered |
| No item while playing before the tail is an item not on the side | core/clock/tests.rs: `no_item_while_playing_is_off_side_at_any_time` | Composed (the pause is the shared off-side path) |
| Something that starts after a clean stop is paused again | core/tests/scenarios.rs: `if_the_player_starts_up_again_during_runout_it_is_paused_again` | Covered |
| A seek forward is not played through | core/tests/observation.rs: `a_jump_forward_beyond_the_tolerance_counts_as_a_skip`; core/tests/scenarios.rs: `a_jump_made_in_the_player_counts_as_a_skip_only_when_forward` | Covered (marked skipped, which does not count) |
| A seek into the tail behaves like the natural end | core/tests/scenarios.rs: `a_seek_into_the_tail_ends_like_the_natural_end` | Covered |
| A pause seen after the clock's end is still a pause | core/clock/tests.rs: `a_pause_seen_after_the_clocks_end_is_still_a_pause`; core/tests/observation.rs: `a_pause_seen_after_the_end_lifts_the_needle_and_logs_nothing` | Covered |
| Music that starts 4 minutes after the end is paused | rt/polling.rs: `music_four_minutes_after_the_end_is_paused` | Covered |
| Music that starts after 6 minutes is left alone | rt/reads.rs: `music_six_minutes_after_the_end_is_left_alone_also_after_a_look` | Partial: no pause and runout are asserted; the focus makes no turntable read (W1) |
| A night at the runout | rt/polling.rs: `eight_hours_at_the_runout_make_at_most_11_reads_all_in_five_minutes` | Covered |
| The next side has its own watch | rt/polling.rs: `the_next_side_has_its_own_watch` | Covered |

### turntable-playback: Volume control

| Scenario | Proof (file: test) | Status |
|---|---|---|
| Drag sets volume | ui/volume/FaderView.test.tsx: "jumps to the pointer on press, follows the drag..."; ui/volume/sender.test.ts: "sends at most one request per 250 ms", "always sends the final value..." | Composed |
| External change is reflected | ui/TurntableContainer.volume.test.tsx: "moves the cap to a level changed outside Elepé..." | Covered |
| Keyboard step | ui/volume/FaderView.test.tsx (key table); ui/volume/fader.test.ts (`keyStep`); ui/TurntableContainer.volume.test.tsx: "sends a keyboard step to the device..." | Composed |
| Device without volume support | ui/TurntableContainer.volume.test.tsx: "is off with a reason on a device that cannot change volume" | Covered |
| No active device | ui/TurntableContainer.volume.test.tsx: "is off with a reason when there is no device" | Covered |
| Load and eject keep a known volume | rt/volume.rs: `a_load_before_any_poll_carries_no_volume_not_no_device`; ui/TurntableContainer.volume.test.tsx: "a load snapshot without a volume keeps the level read at mount"; ui/volume/FaderContainer.test.tsx: "reads the volume again when a record is loaded and when it is ejected" | Covered |
| A poll that finds no player still reports no device | cmd/turntable/tests.rs: `a_poll_that_finds_no_player_still_reports_no_device` | Covered |
| Idle device level shown at launch | sp/playback.rs: `with_no_active_device_the_volume_is_that_of_the_device_a_drop_would_wake`, `with_no_active_device_a_volume_change_is_sent_once_more_to_that_device_by_id`; ui/TurntableContainer.volume.test.tsx mount read | Composed |
| Volume re-read when the needle drops | ui/volume/FaderContainer.test.tsx: "the fader reads the volume again when the needle goes down" | Covered |
| With the needle up the fader keeps the level last seen on the device | sp/playback.rs: `a_level_seen_by_a_state_read_is_remembered_too`, `a_level_set_from_the_fader_while_idle_is_the_one_reported_next_not_the_lists`, `a_device_never_seen_active_reports_the_device_lists_level` | Covered |
| A stale polled level does not move the fader | ui/volume/FaderContainer.test.tsx: "a level set from the fader is not overwritten...", "a new polled level that differs...", "an answer that repeats the last poll sets the fader" | Covered |
| Logged out | ui/TurntableContainer.loggedOut.test.tsx: "the fader reason reads Log in to control the volume"; `ui/src/App.volume.test.tsx`: "logged out makes no volume_get call..." | Covered |
| Failed first read never sticks | ui/volume/volumeStore.test.ts: "a failed first volume_get never leaves the fader at Checking..." | Covered |
| Request failure rolls back | ui/TurntableContainer.volume.test.tsx: "restores the last confirmed level and tells why..."; `ui/src/bounds.test.ts` (faults fit their rows) | Covered for a set (W5 for a read) |
| Volume is not a skip | ui/TurntableContainer.volume.test.tsx: "is not a skip..."; rt/volume.rs: `a_volume_change_is_not_a_skip_and_moves_nothing` | Covered |

### listening-history: Heard in full

| Scenario | Proof (file: test) | Status |
|---|---|---|
| Complete | core/tests/scenarios.rs: `both_sides_played_through_log_the_album_once`; `src-tauri/src/runtime/history/tests.rs`: `hearing_the_album_in_full_completes_its_listen` (date) | Covered |
| Sides out of order | core/tests/scenarios.rs: `sides_played_in_any_order_complete_the_set_at_the_last_runout` | Covered |
| Record put back | core/tests/scenarios.rs: `putting_the_record_back_before_the_set_is_done_forgets_the_sides_heard` | Covered |
| Skipped | core/tests/scenarios.rs: `a_needle_lift_skip_keeps_the_album_from_counting_as_heard_in_full` | Covered |
| Needle dropped mid-side | core/tests/scenarios.rs: `choosing_a_track_and_dropping_there_is_a_skip_but_the_first_track_is_not` | Covered |
| A pause seen late does not count the side | core/tests/observation.rs: `a_pause_seen_after_the_end_lifts_the_needle_and_logs_nothing`, `a_late_pause_resumes_and_the_side_then_counts` | Covered |
| A side slept through does not count | core/tests/observation.rs: `a_side_slept_through_with_no_player_is_not_counted` and its clean stop and other music siblings | Covered |
| An end that could not be read does not count | core/tests/observation.rs: `five_minutes_of_failed_reads_is_a_runout_that_does_not_count` | Covered |

### album-shelf: Rate-limit resilience

| Scenario | Proof (file: test) | Status |
|---|---|---|
| Throttled | sp/http.rs: `a_429_of_a_background_call_holds_background_calls_but_no_press`; `crates/elepe-spotify/src/http/limiter.rs`: `a_refused_read_holds_the_reads_and_no_press` | Covered |
| A throttled shelf does not block play, pause or volume | sp/http.rs: `a_refused_read_of_the_player_the_shelf_or_the_history_leaves_presses_going_out` | Covered |

No scenario is without proof. 73 scenarios: 63 turntable-playback, 8 listening-history, 2 album-shelf.

## Proposal success criteria

| Criterion | Proof | Status |
|---|---|---|
| 22 minute side: at most 52 reads, 30 s apart, end read at 1.5 s | `a_quiet_22_minute_side_makes_at_most_52_reads_never_over_30_s_apart_and_reads_its_end` | Met |
| 8 hours at the runout: at most 11 reads, in the first 5 minutes | `eight_hours_at_the_runout_make_at_most_11_reads_all_in_five_minutes` (counted from the signalling read) | Met |
| Ten focus events in 5 s make 1 read, fader shows its level | `ten_looks_in_five_seconds_make_one_read` and the fader tests above | Met, composed |
| A focus with the needle up or cued changes nothing | `a_look_while_cued_or_needle_up_reads_nothing_and_moves_nothing` | Met |
| A press during a slow read does not wait | `a_lift_during_a_slow_read_pauses_at_once_and_the_late_answer_changes_nothing`, `a_press_that_overtakes_a_look_answers_nothing` | Met |
| A late pause lifts the needle and does not count; a clean stop counts | `a_pause_seen_after_the_end_lifts_the_needle_and_logs_nothing`, `a_clean_stop_at_the_end_is_played_through_without_a_pause` | Met |
| Music at 4 minutes paused, after 6 not, also after a focus | `music_four_minutes_after_the_end_is_paused`, `music_six_minutes_after_the_end_is_left_alone_also_after_a_look` | Met |
| 429 on shelf, history or player read lets presses out; on a press, holds the next | `a_refused_read_of_the_player_the_shelf_or_the_history_leaves_presses_going_out`, `a_refused_press_is_sent_once_and_the_next_one_is_refused_at_once` | Met |
| Refused pause sent once per wait, only if the side plays; a drop cancels | `a_refused_pause_is_sent_once_after_the_wait_and_not_before`, `other_music_at_the_retry_is_left_alone`, `a_new_drop_cancels_the_owed_pause` | Met |
| Failed pause message fits both fonts, also with no record | `ui/src/bounds.test.ts`: "every fault message and todo fits one row..." (2x, 3x, 4x, both faces); `TurntableView.test.tsx` with an empty platter | Met at 2x to 4x; 1x is not tested (the design says it clips, like every fault) |
| Failed reads after the end spaced to 30 s, stop after 5 minutes | `failed_reads_after_the_end_stop_and_the_needle_rests_in_the_runout` | Met |
| A side slept through is not counted | the sleep tests above | Met with fake clocks; live check 7.9 not done |
| Live, by the maintainer: paused player check and texts | 1a.5 (recorded in apply-progress: no player after about 10 minutes, which led to Decision 8.1); 7.8 (ticked in tasks.md) | Live only; no automated test |
| All test, format, lint and type checks pass | the gates above | Met |

## Delta specs against the main specs (archive safety)

- All five MODIFIED requirements match a title in `openspec/specs/`: `Clock`, `Runout`, `Volume control` (turntable-playback), `Rate-limit resilience` (album-shelf), `Heard in full` (listening-history).
- Compared by script, sentence by sentence and scenario by scenario: **no main-spec scenario is missing from any delta**, so archiving loses no scenario. The body changes are all intended rewordings or additions.
- Four main scenarios are reworded on purpose: "A pause inside the tail counts as the runout", "No active player at the end is the runout, not a fault", "Something that starts after a clean stop is paused again", "Throttled".
- The five ADDED titles do not collide with any main requirement.
- The proposal lists "Device and error handling" as modified; the delta adds new requirements instead and leaves it as it is. Nothing is lost.

## Findings

### CRITICAL

None.

### WARNING

Found by reading the code against the wording. None was reproduced with a new test, since this phase changes no test.

- **W1. A focus after the runout watch is not a turntable read.** "Reading when the window gets the focus" says that "at the runout it is a read of the turntable that also brings the volume". `look` in `src-tauri/src/runtime/driver.rs` answers `OnlyVolume` once `may_read` is false, so only the volume is read and the turntable view is not refreshed. This also weakens "A read made then ... MUST only refresh what the app shows" in "Runout". Design 3.3 and the test `music_six_minutes_after_the_end_is_left_alone_also_after_a_look` agree with the code. Fix: say "at the runout while its watch runs".
- **W2. A lift refused with a wait does not show "Too many requests. Wait a moment.".** "Presses while Spotify asks to slow down" says every press made during the wait MUST be answered with it. For a lift, the failed pause goes to the owed pause and sets no turntable fault (`core/machine.rs`, `PauseReturned` while the owed pause awaits its answer), so the display shows "Spotify did not pause." as "A pause that does not arrive" asks. The two requirements conflict for a lift. Fix: except the pause of a lift or of taking the record off.
- **W3. "It MUST go away ... with the next press that succeeds" (runout pause) is not true.** The spec defines a press as play, pause or volume. A volume change never reaches the turntable, so it does not remove the message. Turning the record over, choosing a side or taking the record off do remove it, and they are not presses in that definition (`core/machine.rs`, `handle`). The accepted behaviour is "until the listener's next action on the record". Fix the sentence to say that.
- **W4. A given-up owed pause keeps its message while the side is no longer playing.** The spec says the message MUST go away "when the side is no longer playing". With no more tries there are no reads, so a pause made in Spotify is not seen: the message stays until the side would have ended or a drop reaches the player (apply-progress 7.3 records this). This is not the runout case the maintainer accepted. Fix: state the bound.
- **W5. A refused automatic volume read is not surfaced.** "Volume control" (MODIFIED) says "If a volume request fails, the fader MUST restore the last confirmed value and MUST surface the failure". Since 3.4, a read refused with `RATE_LIMITED` or `QUOTA_EXCEEDED` keeps the level and shows nothing (`ui/volume/volumeStore.ts`, `refresh`), which the design (6.2) and its tests intend. The delta does not carry the exception.
- **W6. A runout pause refused for no active device says nothing.** The spec says that a runout pause that does not arrive MUST show the same message. `on_runout_pause` shows none for `NoActiveDevice` (design 5.2: nothing is sounding). Fix: add the exception.
- **W7. `app-shell` is contradicted and has no delta.** Its "Idle display copy" and "Not connected" scenarios say that with no record the rows are "The platter is empty" with "Put a record on." or "Connect to Spotify first.". With a pause owed, the rows now read "Spotify did not pause." instead, including after a logout ("Pause it in Spotify.") until the side would have ended. Fix: add an `app-shell` delta, or note the exception there.

### SUGGESTION

- **S1.** "Clock" says no periodic reads while nothing is on the platter or the needle is up. An owed pause reads the player every 30 s in those states when no wait is given. Name the exception.
- **S2.** "A sleep of more than about a minute MUST be recognised whether or not the system clock counts the time slept" has an edge the design accepts (2.1): if the monotonic clock counts sleep, a sleep that falls entirely while a press is awaited is not seen. No test covers it.
- **S3.** "A press ... MUST be sent without waiting for a read" does not hold when that read is renewing the login: the press needs the same login (design 3.1).
- **S4.** The delta does not say that a `Retry-After` of zero counts as none. It holds for the owed pause (tested); for a poll, zero does not start the 30 s back-off that a missing value does (`on_poll_failed`).
- **S5.** Coverage is composed, not end to end, for a focus during a 429 wait, the fader after ten focus events, and a drag. The two rows "Too many requests." and "Wait a moment." are checked through `describeFault` and the spoken text, not pinned as literals.
- **S6.** Strict TDD: apply-progress has no table named "TDD Cycle Evidence". It records RED, GREEN and guards per task, and the test files it names exist and pass. Task 3.2 has only a compile-error RED for its 13 new tests (allowed by tasks.md), with five checked by breaking the code. No tautological assertion was found by search or in the test bodies read.
- **S7.** Task 1a.4 (USER) is still unticked although 1a.5, which depends on it, is done. Its subject belongs to `release-identity`.

## Task state

- Done: every implementation and gate task of phases 1a to 7.
- Open: 1a.4 (USER, see S7), 7.9 (USER, optional live sleep check, not done), 7.10 (USER, pending by design), C.2 and C.3 (pending by design).
- C.1: ticked with this report, except the check of merged `main` noted above.

## Recommended next step

Decide W1 to W7 (wording changes to the delta specs, plus an `app-shell` delta for W7), then run C.2.

## After the report

The orchestrating session corrected the wording of the deltas for W1 to W7, S1, S3 and S4, without changing any code: the behaviour is the approved one and the text now says it. W7 is covered by a new delta for `app-shell`, proven by the empty platter tests named above.
