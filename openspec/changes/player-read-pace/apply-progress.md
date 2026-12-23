# Apply progress: player-read-pace

Mode: Strict TDD. Branch `feat/player-read-pace`, PR 1a (stacked to `main`).

## Task 1a.1 `fix(core): read a pause seen late as a pause`

### RED

`cargo test -p elepe-core turntable`, tests written, code unchanged: `test result: FAILED. 191 passed; 4 failed`.

| Test | Observed failure |
|---|---|
| `clock::tests::a_pause_seen_after_the_clocks_end_is_still_a_pause` | estimate 618000, track 0, progress 1: left `Runout { cause: Ended, side_ms: 618000 }`, right `Paused { side_ms: 1 }` |
| `clock::properties::a_stop_outside_the_tail_that_is_not_a_clean_stop_is_never_a_runout` | minimal input one 10,000 ms track, estimate 8000: left `Runout { cause: Ended, side_ms: 8000 }`, right `Paused { side_ms: 1 }` |
| `tests::observation::a_pause_seen_after_the_end_lifts_the_needle_and_logs_nothing` | left `[LogSide(.. completed: true ..)]`, right `[]` |
| `tests::observation::a_late_pause_resumes_and_the_side_then_counts` | the resume failed: `InvalidTransition { state: "runout", command: "drop-needle" }` |

Guards, passing from the start: `clock::tests::a_stop_measured_inside_the_last_two_seconds_is_the_end`, `clock::tests::a_clean_stop_is_told_by_its_uri_on_a_side_that_repeats_its_first_track`, `clock::properties::a_stop_measured_inside_the_tail_is_always_the_end_and_played_through`.

The proptest run of the RED step saved a regression seed. The repository tracks none, and the unit test covers the same shape, so it was removed.

### GREEN and refactor

`cargo test -p elepe-core turntable`: `195 passed; 0 failed`. The named unchanged tests are among them. The refactor step was the doc comment of `read`.

RUST GATES: `cargo fmt --all --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` 972 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

- `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` (property) was removed, as the task asks: it pinned the fault. The two properties above replace it.
- What it also covered, a stopped player with no item or no player in the tail, is now covered by unit tests only (`another_item_means_the_side_ran_out`, `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it`). A foreign item stays covered by the property `an_item_that_is_not_on_the_side_is_always_a_runout`.
- No other existing test had to change.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 195 passed |
| Runtime harness | N/A here: the live check is task 1a.5 (USER), still pending |
| Rollback boundary | Revert this commit: `clock.rs` and its tests |

## Task 1a.2 `feat(spotify): add a read-only player example`

No automated test: a developer tool whose run needs a real login. `cargo clippy --workspace --all-targets -- -D warnings` compiles it and is clean. RED and GREEN do not apply. The example was **not** run.

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 972 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### What one run sends, from reading the code

- One `state()` call in the file. `SpotifyPlayback::state()` is `read_player()`: one `GET /me/player`, no device list, no request that changes the player.
- The default client retries a `429`, a `5xx` or a network failure up to 3 times, so one `state()` call could send 4 reads. The example sets `max_retries: 0` to keep it to one.
- A `401` still renews the login and sends the read once more (`http/client.rs`).
- Before the read, `auth.status()` renews the login when no access token is cached, which is always the case in a fresh process. That is a request to the accounts service.
- The example does not load the saved quota pauses, as the `shelf` example does not either. An interactive read waits for none.

### For the live check (1a.5)

- `progress_ms` that Spotify leaves out or sends as `null` is read as 0 (`playback.rs`, `player_from`), so "progress: 0 ms" cannot tell a missing progress from a real 0.
- "item: no" also covers an item without a URI.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | N/A: no automated test; clippy `--all-targets` compiles it |
| Runtime harness | N/A: running it needs the maintainer's word (1a.5) |
| Rollback boundary | Revert this commit: the example and its section in `docs/development.md` |

## Task 1a.3 `docs(sdd): record the gates of PR 1a`

FULL GATES on the code of `6827a1b` (the commits after it change only `openspec/`).

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 972 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` | 198 files passed; 4814 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count (`git diff --numstat main...HEAD` without `openspec/`, `Cargo.lock` and generated files): 264 added plus 17 deleted, **281**. Under the 400 budget, over the 170 to 230 estimate: the example is 96 lines and the tests of 1a.1 are 149 added.

## Pending in phase 1a

1a.4, 1a.5 (the live check, before PR 1a merges), 1a.7 and 1a.8 are USER tasks. 1a.6 is conditional on the answer of 1a.5. Nothing was pushed.

## Live check of design section 8 (1a.5), 2026-12-22

- The maintainer played a side, paused it from the Spotify app and touched nothing else. 608 s after the pause was reported, the `player` example read the player once. The Spotify app was still open.
- Answer: `no player` (exit 0). It is the second row of the table: a pause that nobody saw looks like an end once Spotify has dropped the player. How long Spotify keeps it was not measured; it is 10 minutes or less here.
- The fallback (1a.6) was needed. The maintainer approved Decision 8.1 and closed 1a.5 the same day.

The two-login test of `release-identity` 5.4 ran before and after it. The development login, its logout and the console logout left the released copy logged in, and the listener's folder kept the same 368 hashes. The console login itself timed out before the browser returned, so that step is still to be done.

## Task 1a.6 `fix(core): count an end Spotify does not show only after a recent read`

The maintainer approved design Decision 8.1 on 2026-12-22, so the fallback is applied. Commit `6a10f46`.

Safety net before any edit: `cargo test -p elepe-core turntable` 195 passed; `cargo test -p elepe runtime` 93 passed.

### RED

`cargo test -p elepe-core turntable`, tests written, code unchanged: `test result: FAILED. 198 passed; 3 failed`.

| Test | Observed failure |
|---|---|
| `tests::observation::no_player_at_the_end_long_after_the_last_playing_read_does_not_count` | left `[LogSide(.. completed: true ..)]`, right `completed: false` |
| `tests::observation::an_item_off_the_side_long_after_the_last_playing_read_does_not_count` | first case, other music playing: left `[Pause, LogSide(.. completed: true ..)]`, right `completed: false` |
| `tests::properties::an_end_not_shown_on_the_side_counts_only_within_a_minute_of_a_playing_read` | minimal input `silent_ms = 60001, gone = false`: counted |

Guards, passing from the start: `no_player_right_after_a_playing_read_counts` (exactly 60 s, and a resume as a sighting), `a_clean_stop_counts_however_old_the_last_playing_read_is` (also a stop measured in the tail), `a_side_shorter_than_a_minute_counts_without_a_read`. The stuck player after a long silence is already held by `a_stuck_end_is_paused_and_logged`.

The proptest run of the RED step saved a regression seed. The repository tracks none, and the unit tests cover the same shape, so it was removed.

### GREEN and refactor

`cargo test -p elepe-core turntable`: 201 passed, 0 failed. `cargo test -p elepe runtime`: 93 passed, 0 failed. Refactor: doc comments only.

- `clock.rs`: the constant `SEEN_PLAYING` (60 s).
- `machine.rs`: `seen_playing_at`, set by the drop (also a resume) and by a snapshot read as playing on the side; `run_out` takes `unseen` and needs `!unseen` to mark the side completed. State, effects, faults and pauses are unchanged. Phase 1b adds its own causes to `unseen`.
- Landing reads do not set the sighting: they fall within seconds of the drop, which already counts.

### Spec wording

The delta spec of turntable-playback did not say that the drop counts, and its scenario "No active player at the end" still counted the side with no recent read. Both now say what Decision 8.1 and the code say.

### Tests changed

- `no_player_at_the_end_is_the_runout_not_a_fault`: it jumped to the end with no playing read. It now reads the side playing 59 s before, and still expects the side to count.
- No other existing test had to change.

### Gates

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 978 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` | 198 files passed; 4814 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

The first UI test run shared the machine with the Rust gates and had 2 timeouts of 5 s in `scripts/art/sheets/index.test.ts` (4812 passed). The whole suite run alone passed.

Line count of PR 1a against the merge base with `main`, without `openspec/`, `Cargo.lock` and generated files: 421 added plus 24 deleted, **445**, of which 1a.6 is 166. **Over the 400 budget.** The task forecasts did not include the fallback; 96 of the lines are the developer example. The maintainer decides between `size:exception` and a split before the PR.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 201 passed |
| Runtime harness | N/A: a fake clock proves the 60 s rule; the live shape was seen in 1a.5 and no new live run was made |
| Rollback boundary | Revert `6a10f46`: `clock.rs`, `machine.rs` and their tests; 1a.1 stays |

---

# PR 1b: End not seen, sleep, bounded failed reads

Branch `feat/player-read-pace-1b`, from the end of PR 1a (`86271cc`). Mode: Strict TDD.

## Task 1b.1 `fix(core): space failed reads after the end and give up after five minutes`

Safety net before any edit: `cargo test -p elepe-core turntable` 201 passed; `cargo test -p elepe runtime` 93 passed.

### RED

Tests written, code unchanged. The core tests did not compile (`deadline` and `Observation::DeadlineReached` missing, both added by this task). `cargo test -p elepe runtime`: 93 passed, 2 failed. Then only the two missing names were added, with `deadline()` returning `None`: `cargo test -p elepe-core turntable`: 201 passed, 5 failed.

| Test | Observed failure |
|---|---|
| `tests::observation::failed_reads_after_the_end_are_spaced_up_to_thirty_seconds` | waits left `[1, 1, 1, 1, 1, 1, 1, 1]`, right `[1, 1, 2, 4, 8, 16, 30, 30]` |
| `tests::observation::five_minutes_of_failed_reads_is_a_runout_that_does_not_count` | `deadline()` was `None` |
| `tests::observation::a_wait_longer_than_five_minutes_still_gives_up_at_the_deadline` | `deadline()` was `None` |
| `tests::observation::a_side_read_within_five_minutes_of_the_end_counts_after_refused_reads` | `deadline()` was `None`; the counting itself is a guard |
| `tests::properties::no_sequence_of_failures_stretches_a_gap_past_thirty_seconds_or_outlasts_the_deadline` | left `None`, right `Some(1500s)` |
| `runtime::tests::faults::failed_reads_after_the_end_stop_and_the_needle_rests_in_the_runout` | before the deadline the state was already `Runout`: reads every second used up the scripted failures |
| `runtime::tests::faults::the_end_is_given_up_without_a_read_under_the_quota_pause` (added to the task's list) | left `Playing`, right `Runout` |

The proptest regression seed of the RED step was removed.

### GREEN and refactor

`cargo test -p elepe-core turntable`: 206 passed. `cargo test -p elepe runtime`: 95 passed.

- `clock.rs`: `MAX_UNREAD_GAP` (30 s), `UNREAD_LIMIT` (5 min) and `SideClock::ends_at`, the instant the clock reaches the end, also once past (`expected_end` answers `now` then).
- `machine.rs`: the `unseen` argument of `run_out` that 1a.6 left is now a field, so there is one mark for an end nobody saw. The 60 s rule and the deadline set it; a drop clears it. Clearing on a playing read comes with 1b.2, where it can first be observed.
- `driver.rs`: the timer branch moved to `on_timer`, which asks the turntable's deadline first. No timer is stored for it.
- `woke_at` is added with `Slept` in 1b.2.

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 985 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

No existing test changed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 206 passed; `cargo test -p elepe runtime`: 95 passed |
| Runtime harness | N/A: fake clocks and Tokio's paused time prove it |
| Rollback boundary | Revert this commit; 1a stays |

## Task 1b.2 `feat(core): judge a side that was slept through`

Safety net: the gates of 1b.1.

### RED

Tests written, code unchanged: the observation tests did not compile (`Observation::Slept` missing). Then only the missing names were added: `sleep::slept` returning `None` and the variant, which `observe` ignored. `cargo test -p elepe-core turntable`: 209 passed, 10 failed.

| Test | Observed failure |
|---|---|
| `sleep::tests::a_clock_that_counts_sleep_shows_it_as_a_late_timer` | left `None`, right `Some(0ns)` |
| `sleep::tests::a_clock_that_does_not_count_sleep_falls_behind_the_wall_clock` | left `None`, right `Some(3600s)` |
| `sleep::tests::a_wake_before_the_timer_is_judged_by_the_clocks_alone` | left `None`, right `Some(600s)` |
| `tests::observation::a_side_slept_through_with_a_clean_stop_is_not_counted` | no forced check scheduled again: left `[]` |
| `tests::observation::a_side_slept_through_with_no_player_is_not_counted` | same |
| `tests::observation::a_side_slept_through_into_other_music_is_not_counted` | same |
| `tests::observation::a_side_paused_during_a_sleep_can_go_on_and_then_counts` | same |
| `tests::observation::a_playing_read_after_a_short_sleep_clears_the_mark` | logged with `skipped: true`: the clock had not moved on, so the read looked like a jump |
| `tests::observation::a_wake_after_the_end_with_a_dead_network_gives_up_five_minutes_after_the_wake` | deadline left `1500s`, right `360s` |
| `tests::observation::a_sleep_drops_the_landing_check` (added to the task's list) | the landing was still pending |

Guards, passing from the start: `sleep::tests::a_slow_answer_is_not_a_sleep`, `sleep::tests::a_wall_clock_set_back_is_not_a_sleep`, `tests::observation::a_sleep_means_nothing_unless_a_side_is_playing` (added to the task's list).

### GREEN and refactor

`cargo test -p elepe-core`: 307 passed. Refactor: `unread_since` holds the "end or wake, the later" instant for both the deadline and the spacing of reads.

- `sleep.rs`: the pure rule. It takes the planned wait, the wait on both clocks and the time since the previous wake on both clocks, and answers the uncounted time when the computer slept.
- `machine.rs`: `Slept` sets the same `unseen` mark as 1b.1, moves the clock, keeps `woke_at` and schedules the forced check. A playing read clears the mark. A paused read needs no clearing: the needle goes up, and the drop that follows clears it.

### One addition to the design

`Slept` also drops a pending landing check. The bounds of a landing run on the monotonic clock, so where that clock does not count sleep, a read hours later could still prime or send the side again and start music after a wake.

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 998 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

No existing test changed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core`: 307 passed |
| Runtime harness | N/A: fake clocks prove it; the driver part is 1b.3 |
| Rollback boundary | Revert this commit; 1b.1 stays |

## Task 1b.3 `feat(shell): notice that the computer slept`

Safety net: the gates of 1b.2.

### RED

Tests written, driver unchanged. `cargo test -p elepe runtime`: 98 passed, 3 failed.

| Test (`runtime::tests::polling`) | Observed failure |
|---|---|
| `a_sleep_past_the_end_leaves_the_side_uncounted` | left `NeedleUp`, right `Runout`: the clean stop was read with a clock that had not moved |
| `a_sleep_that_the_monotonic_clock_counts_leaves_the_side_uncounted_too` (added) | the side was logged with `completed: true` |
| `a_sleep_is_noticed_within_thirty_seconds_without_a_read` (added) | the last announced position was `Some(10000)`: nothing woke under the quota pause |

The counted-clock test first passed against the unchanged driver: its jump went past the 1b.1 deadline, which ended the side by itself. The jump was shortened to stay inside the five minutes, and then it failed as above.

Guards, passing from the start: `a_thirty_second_wake_makes_no_request`, `a_sleep_before_the_end_does_not_put_the_read_off` (added), `slow_answers_are_not_taken_for_a_sleep` (added). Each was checked by breaking the finished code once, and each then failed: polling on any timer wake; measuring lateness from the previous wake, awaited work included; replanning the next read without keeping one already due. The code was restored after each.

### GREEN and refactor

`cargo test -p elepe runtime`: 101 passed, 0 failed. Refactor: the two clocks are read together as a `Stamp`.

- The wait returns what it planned and when it began. Lateness is measured across the wait only; the clock difference since the previous wake. Awaited reads and presses move both clocks alike, so neither measure takes them for sleep.
- `Slept` is observed before the wake is handled. The next read is then replanned, but only ever earlier.
- A timer wake with nothing due sends nothing; before, any timer wake that was not a landing read polled.

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 1004 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Test support changed

`runtime/tests.rs`: `bench_with` now builds on a shared `bench_on`, and `sleepy_bench` adds a clock whose wall time can be moved, with a device that plays on through the sleep. No existing test changed, and none in the driver moved the clock in one jump.

### Not covered in PR 1b

Reads and presses are still awaited inside the loop. A sleep that falls while a read is awaited is noticed only after that answer has been observed, so that one answer is judged without the mark. PR 2 (reads in their own task, a read sent before a sleep dropped) closes it for reads.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe runtime`: 101 passed |
| Runtime harness | N/A: Tokio's paused time and a test clock prove it; a real sleep is task 7.9 (USER, optional) |
| Rollback boundary | Revert this commit; 1b.1 and 1b.2 stay, without anything sending `Slept` |

## Task 1b.4 `docs(sdd): record the gates of PR 1b`

FULL GATES on the code of `d89ae79` (the commit after it changes only `openspec/`).

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1004 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the Rust builds) | 198 files passed; 4814 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `3fddb26`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 817 added plus 27 deleted, **844**. **Over the 400 budget**, and over the 330 to 420 forecast.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `745102c` (1b.1) | 297 | 18 | 315 |
| `194978c` (1b.2) | 258 | 6 | 264 |
| `d89ae79` (1b.3) | 274 | 15 | 289 |

The planned cut after 1b.1 leaves 315 in the first PR and more than 400 in the second (1b.2 with 1b.3). One PR per commit keeps all three under the budget; each commit passed the Rust gates on its own. The maintainer decides the delivery before the push. No test or comment was cut to fit.

## Pending in phase 1b

1b.5 is a USER task. Nothing was pushed, and no example, app or login was run.

## A full side played live (1a.8), 2026-12-22

The maintainer played a one-sided record of 6 minutes to its end on a release copy built from `adedbbe` (after #126) and touched nothing. The history shows it as heard in full, so the clean stop still counts.

---

# PR 2: Reads out of the loop

Branch `feat/player-read-pace-2`, from the end of PR 1b (`25855fe`). Mode: Strict TDD.

## Task 2.1 `refactor(shell): read the player in its own task`

Commit `c065067`. Safety net before any edit: `cargo test -p elepe runtime` 101 passed.

### RED

Tests and test support written (`SimPlayer` notes when a `state()` ran to its end and can be told to panic), driver unchanged. `cargo test -p elepe runtime`: 103 passed, 10 failed.

| Test (`runtime::tests::reads`) | Observed failure |
|---|---|
| `a_lift_during_a_slow_read_pauses_at_once_and_the_late_answer_changes_nothing` | the press returned at 18 s, not 15 s |
| `a_refused_command_keeps_the_read` | refused at 18 s, not 12 s |
| `a_press_and_a_landing_check_keep_their_order` | the pause went out at 4.3 s, not 1 s |
| `a_read_sent_before_a_sleep_is_not_used` (monotonic clock misses the sleep) | reads `[0.3 s, 10 s]`: none made again |
| `a_read_sent_before_a_sleep_that_the_monotonic_clock_counts_is_not_used` | same |
| `a_read_dropped_by_a_sleep_before_the_end_is_made_again_at_once` | same |
| `a_read_that_panics_leaves_the_driver_polling` | the panic ended the driver task: reads `[0.3 s, 10 s]`, not `[.., 20 s]` |
| `a_landing_read_that_panics_counts_as_one_that_says_nothing` | the panic ended the driver task: reads `[0.3 s]` |
| `closing_with_a_read_under_way_does_not_wait_for_it` | the task ended at 18 s, not 12 s |
| `the_deadline_is_met_with_a_read_under_way` | answered at 610 s, not 421 s |

On the first run the two sleep tests of the clock that misses the sleep expected the new read at 18 s. The sim of `sleepy_bench` records device time, which includes the time slept, so the expectations became 618 s and 318 s. They were run again against the old driver and failed as above.

`a_sleep_noticed_before_the_answer_drops_the_read_under_way` was added after GREEN, when breaking the code showed that no test covered it. Run against the old driver it fails too: reads `[0.3 s, 10 s, 618 s]`, not `[.., 615 s]`.

Guards, passing from the start, each checked by breaking the finished code:

| Guard | Break | Result |
|---|---|---|
| `an_overtaken_read_runs_to_its_end` | a press aborts the task instead of detaching it | fails |
| `the_check_at_the_end_is_made_after_a_read_that_was_under_way` | a due forced check is cleared when the answer arrives | fails |

### GREEN and refactor

`cargo test -p elepe runtime`: 114 passed, 0 failed. Refactor: `until`, `finished` and `after_suspension` as small functions; module doc of `runtime`.

Other breaks of the finished code, each caught: dropping the read before the command is judged (`a_refused_command_keeps_the_read`); never dropping it on an accepted command (the lift and the order tests); using an answer that arrives after a sleep (the three tests where the answer wakes the driver); keeping the slot taken after a sleep (`a_sleep_noticed_before_the_answer_drops_the_read_under_way`); not bringing the dropped read forward (`a_read_dropped_by_a_sleep_before_the_end_is_made_again_at_once`).

One break is **not caught**: taking the receive instant in the loop instead of in the task. The loop is never busy while a read it will still use is under way (a write runs with the slot empty, or after the read was dropped), so no test can tell the two apart today. `the_clock_is_corrected_for_half_the_round_trip` covers the halving.

### Choices the design left open

- A dropped read is made again at once, or at the end of the quota pause if one is in force.
- A landing read without an answer is observed as a failed one (`Landed(None)`), so the landing goes on. A poll without an answer is not observed; the next one is planned.
- The deadline does not drop the read under way. Its answer then meets the runout, where only a playing player is paused, as at any runout poll; nothing is logged twice and the side does not come back.

### Gates

`cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo doc` with `-D warnings` clean; `cargo test --workspace` 1017 passed, 0 failed, 1 ignored.

No poll instant moved. No existing test changed: `tests.rs` gains the module line and `tests/sim.rs` the two test hooks.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe runtime`: 114 passed |
| Runtime harness | N/A: a slow simulated player proves the order; nothing was run against Spotify |
| Rollback boundary | Revert `c065067`; no pace change to undo. The PR 1b gap for a sleep during a read opens again |

## Task 2.2 `docs(sdd): record the gates of PR 2`

FULL GATES on the code of `c065067` (the commit after it changes only `openspec/`).

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1017 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 198 files passed; 4814 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `25855fe`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 491 added plus 57 deleted, **548**. **Over the 400 budget**, and over the 230 to 300 forecast. `driver.rs` is 223, `tests/reads.rs` 288, the rest 37. It is one work unit: the driver change and its tests do not split into two passing halves. The maintainer decides `size:exception` before the push. No test or comment was cut to fit.

## Pending in phase 2

2.3 is a USER task. Nothing was pushed, and no example, app or login was run.

---

# PR 3a: The 30 s pace

Branch `feat/player-read-pace-3`, from the end of PR 2 (`8419cec`). Mode: Strict TDD. The maintainer approved two PRs for phase 3: 3a is task 3.1, 3b is tasks 3.2 to 3.5.

## Task 3.1 `feat(core): read a playing side every thirty seconds at most`

Safety net before any edit: `cargo test -p elepe-core turntable` 219 passed; `cargo test -p elepe runtime` passed.

### RED

Changed and new expectations written first, code unchanged.

`cargo test -p elepe-core turntable`: 215 passed, 4 failed, each `left: 10s, right: 30s`: `polling_is_half_the_time_left_within_bounds`, `a_rate_limited_poll_backs_off_for_as_long_as_asked`, `the_poll_interval_follows_the_time_left_and_the_state`, `polling_is_slow_far_from_the_end_and_quick_near_it`.

`cargo test -p elepe --lib runtime`: 90 passed, 26 failed, all on instants of the 10 s pace. The new `a_quiet_22_minute_side_makes_at_most_52_reads_never_over_30_s_apart_and_reads_its_end` failed with `stuck: false: 137 reads`.

Then the tests of `next_poll_delay` returning `Option` were written: `cargo test -p elepe-core turntable` did not compile (16 errors, `mismatched types` and no method `expect` on `Duration`).

### GREEN and refactor

`cargo test -p elepe-core turntable`: 219 passed. `cargo test --workspace`: 1019 passed, 0 failed, 1 ignored. Refactor: `cargo fmt`, the doc comment of `next_poll_delay`.

- `MAX_POLL` is 30 s. The halving near the end, `MIN_POLL` and the check at the end plus 1.5 s are untouched.
- `next_poll_delay` returns `None` when there is nothing to read and replaces `is_pollable` in the driver.
- A 429 with no wait now backs off 30 s, as the design says.

### Reads per quiet 22 minute side, measured

| Player at the end | Reads | Last read |
|---|---|---|
| Stops by itself | 50 | 1320.1 s, the clean stop |
| Stuck (crossfade) | 52 | 1321.5 s, the forced check |

The same as the design. 52 is the limit, with no room to spare. Those are answers that take no time. A wait counts from the answer, so slow answers make fewer reads (48 at 1 s, 46 at 2 s on a stuck side) and put consecutive reads 30 s plus the answer time apart, as it did at 10 s.

### The 60 s rule with 30 s reads

`a_side_gone_at_its_end_counts_after_failed_reads_in_the_last_minute` is a guard: it passes with the finished code. Broken on purpose, it fails: with every failed read backing off 30 s (the network case) and with a sighting limit of 59 s (the 429 case).

- Network failures keep the pace. Seven reads fall in the last minute, so one or two that fail lose nothing.
- One 429 with no wait puts the next read 30 s off and takes the reads of the last minute with it. With instant answers the sighting is then exactly 60 s old and the side counts.
- **Not met in one case.** With answers that take time, one such 429 can leave the sighting older than 60 s. Measured with a scripted player: sighting at 1259.5 s, the 429 to the read sent at 1289 s answered in 1 s, the next read at 1319.5 s finds no player, the side does **not** count. It needs the phase of the reads to fall there, a refusal with no wait, and no player at the end; a clean stop still counts. At 10 s this could not happen. A `Retry-After` of 30 s or more does the same. The rule was not changed: the maintainer decides.
- Two 429s with no wait in the last minute: the side does not count, also with instant answers. The spec allows it ("reads were refused").

### Existing tests changed

Named by the task: the four core tests above (`a_rate_limited_poll_backs_off...` now asks for a 45 s wait, since 20 s no longer exceeds the pace; `polling_is_slow_far...` expects more than 40 polls, not 100) and the 11 driver tests of `polling.rs`, `faults.rs` and `landing.rs`.

Not named by the task:

| Test | Why |
|---|---|
| `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `no_sequence_of_failures_stretches_a_gap...`, `failed_reads_after_the_end_are_spaced_up_to_thirty_seconds`, `a_wait_longer_than_five_minutes...`, `a_wake_after_the_end_with_a_dead_network...`, `run_while_playing` | `Option` return only, no value changed |
| `the_end_is_given_up_without_a_read_under_the_quota_pause` (`faults.rs`) | first poll at 30 s |
| `a_thirty_second_wake_makes_no_request`, `a_sleep_is_noticed_within_thirty_seconds_without_a_read` (`polling.rs`) | the quota pause now starts with the poll at 30 s |
| 14 tests of `reads.rs` | written in PR 2, after the design: each starts from the first poll, now at 30 s |
| `ejecting_mid_side_pauses_logs_the_listen_and_stops_polling` (`side.rs`) | 2 polls before the eject, not 4 |
| `the_view_carries_the_volume_the_last_poll_reported`, `an_eject_after_a_poll_keeps_the_volume_that_poll_saw` (`volume.rs`) | waited 11 s for a first poll |
| `a_poll_brings_the_volume_to_the_turntable_snapshot`, `a_poll_that_finds_no_player_still_reports_no_device`, helper `run_out` (`commands/turntable/tests.rs`) | waited 15 s or exactly 30 s for a first poll |

The last three rows were found by running the suite after the code.

### Gates

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1019 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 4814 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` | pass |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe runtime`, `cargo test -p elepe-core turntable`: pass |
| Runtime harness | N/A: paused time and the simulated player prove the counts; nothing was run against Spotify |
| Rollback boundary | Revert the 3.1 commit; brings back 10 s |

Lines since `8419cec`, without `openspec/`, `Cargo.lock` and generated files: 194 added plus 118 deleted, **312**.

---

# PR 3b: The focus read and the fader

On the same branch, after the 3.1 commit (`d9ef1d4`).

## Task 3.2 `feat(shell): look at the player when asked`

Safety net: the gates of 3.1.

### RED

Tests written, driver unchanged. `cargo test -p elepe --lib runtime::tests::reads` did not compile: `unresolved import crate::runtime::Look` and no method `look` on `DriverHandle` (the names the task adds). So none of the 13 new tests has a behavior RED; five were checked by breaking the finished code.

The task names six: `ten_looks_in_five_seconds_make_one_read`, `a_look_reads_at_once_and_lifts_the_needle_after_a_pause_in_spotify`, `a_look_while_cued_or_needle_up_reads_nothing_and_moves_nothing`, `a_look_during_the_quota_pause_sends_nothing`, `a_look_during_a_landing_takes_no_read_slot`, `a_press_that_overtakes_a_look_answers_nothing` (the press goes out at the instant of the focus, with a read that takes 8 s).

Added: `the_five_seconds_count_both_kinds_of_look`, `a_look_joins_the_poll_under_way`, `a_look_dropped_by_a_sleep_answers_nothing`, `a_failed_look_answers_nothing_and_counts_as_a_failed_poll`, `a_look_whose_read_panics_answers_nothing`, `a_look_that_finds_no_player_leaves_the_volume_to_be_read`.

### GREEN and refactor

`cargo test -p elepe --lib runtime`: 128 passed. Refactor: `drop_read`, `answer_looks` and `suspended`; module doc of `runtime`.

| Break of the finished code | Caught by |
|---|---|
| No 5 s limit | `ten_looks...`, `the_five_seconds_count_both_kinds_of_look` |
| Reads during the quota pause | `a_look_during_the_quota_pause_sends_nothing` |
| A look reads while a landing is pending | `a_look_during_a_landing_takes_no_read_slot` |
| A look reads in any state | `a_look_while_cued_or_needle_up...`, `a_look_during_a_landing...` |
| A dropped read does not answer its looks | `a_look_dropped_by_a_sleep...` fails; the press test never ends (the run was stopped by hand) |

No existing test changed. `runtime/tests.rs`, listed by the task, needed no change.

### One choice the design left open

A look whose poll finds no player answers `OnlyVolume`, not a level: there is none, and the fader must still show the device a drop would use. That focus then reads the player twice (the poll, and the volume read, which also asks for the device list). The delta spec says "read the player once"; "Volume control" asks for that device's level. The maintainer may want one of the two reworded.

### Gates

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 1031 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib runtime`: 128 passed |
| Runtime harness | N/A: paused time and the simulated player prove the counts |
| Rollback boundary | Revert the 3.2 commit, after 3.3 |

## Task 3.3 `feat(volume): make the focus read and the fader's read one`

Safety net: the gates of 3.2.

### RED

Rust, tests written first: `cargo test -p elepe --lib volume` did not compile (`unresolved import super::read`, the function the task adds).

UI, `pnpm exec vitest run src/ipc/client.test.ts src/features/turntable/volume`: 111 passed, 2 failed: `marks the read the window's focus asks for...` (the payload carried no `focus`) and `makes one call, marked as the focus's` (`get` was called with no argument).

New Rust tests: `a_focus_read_answers_what_the_driver_saw`, `a_focus_read_with_nothing_to_show_is_null`, `a_focus_read_with_the_needle_up_reads_only_the_volume`, `a_read_that_is_not_for_the_focus_is_never_turned_away` (added).

UI guards, passing before the code because the fader's direct read already behaved so, each broken on purpose:

| Guard | Break | Result |
|---|---|---|
| `an answer that repeats the last poll sets the fader` | the focus listener does nothing | fails |
| `a null answer changes nothing` (fader), `a null answer keeps the level and the notice it has` (store) | any answer is taken as a volume | fail |
| `does not move the cap on a focus read while an input is pending` | a read clears the pending level | fails |
| `logged out: the focus makes no call` | not broken on purpose | |

### GREEN

`cargo test -p elepe volume`: pass. UI volume and client tests: 113 passed.

- `volume_get` takes an optional `focus`; calls without it work (`tests/idle_launch.rs`, unchanged, passes). `null` is the answer of a look with nothing to show.
- The use case is `commands::volume::read`, which asks `TurntableService::look`. `commands/turntable.rs` changed for that, outside the task's list. `lib.rs` needed no change.
- The fader stays mounted under the settings panel: the panel is a sibling of the `inert` device, and `TurntableContainer`, which renders the fader, does not unmount. Read from `App.tsx`; the listener did not move.
- No new command, event, permission or binding.

### A limit kept as it was

The store shows the listener's pending level over any read, so a focus answer does not move the cap while a set is on its way. Once the set is confirmed, a read that was sent before it can still move the cap back until the next read. That was so with the fader's own read; a look that joins a poll already under way makes the window a little wider. Not changed.

### Gates

FULL GATES: fmt, clippy and `cargo doc` clean; `cargo test --workspace` 1035 passed, 0 failed, 1 ignored; `pnpm -C ui test` 198 files, 4821 passed, 4 skipped; `lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` pass.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe volume`, `pnpm -C ui test`: pass |
| Runtime harness | N/A: paused time and simulated players; the app was not started |
| Rollback boundary | Revert the 3.3 commit; the fader reads for itself again |

## Task 3.4 `fix(volume): keep the known level when an automatic read is refused`

### RED

`pnpm exec vitest run src/features/turntable/volume`, tests written first: 89 passed, 5 failed: `keeps the level and shows no notice when a read is refused with ...` (both codes), `settles as unavailable, with no notice, when the first read is refused with ...` (both codes) and `does not move the cap on a refused read while an input is pending` (added).

Guard: `still says so when a set is refused with ...` passed before the code. Broken on purpose (the sender stays quiet too), it fails.

### GREEN

94 passed. A refused read leaves the level, the pending input and any notice as they were; `refused` in the store's state is what makes an unknown level read as unavailable and not as checking.

### Gates on the 3.4 code

The same run is recorded under 3.5. `cargo test --workspace` 1035 passed, 0 failed, 1 ignored; `pnpm -C ui test` 4828 passed, 4 skipped.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `pnpm exec vitest run src/features/turntable/volume`: 94 passed |
| Runtime harness | N/A: nobody provokes a real 429 |
| Rollback boundary | Revert the 3.4 commit: the store and its tests |

## Task 3.5 `docs(sdd): record the gates of PR 3`

FULL GATES on the code of `9401d9d` (the commit after it changes only `openspec/`).

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1035 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 198 files passed; 4828 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `8419cec`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 824 added plus 148 deleted, **972**, against a forecast of 380 to 480.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `d9ef1d4` (3.1) | 194 | 118 | 312 |
| `c1543d8` (3.2) | 324 | 9 | 333 |
| `7fd5d2b` (3.3) | 233 | 16 | 249 |
| `9401d9d` (3.4) | 73 | 5 | 78 |

PR 3a is 3.1: 312, under the budget. PR 3b is 3.2 to 3.4: 630 added plus 30 deleted, **660**, **over the 400 budget**. A cut after 3.2 gives 333 and 327, both under it; the second half is 3.3 with 3.4. At 3.2 the Rust gates passed, and the UI was as at 3.1. The maintainer decides between that cut and `size:exception` before the push. No test or comment was cut to fit.

## Pending in phase 3

3.6 is a USER task. Nothing was pushed, and no example, app or login was run.

## Task 3.5b `fix(core): leave room for a refused read in the last sighting of a side`

The case found in 3.1: with answers that take time, one 429 without `Retry-After` near the end left the last sighting older than 60 s. The maintainer approved 90 s on 2026-12-22 (design Decision 8.1).

### RED

Tests written, code unchanged.

| Test | Observed failure |
|---|---|
| `runtime::tests::polling::a_side_gone_at_its_end_counts_after_a_refused_read_with_slow_answers` (new) | polls ended at 929 s and 959.5 s as expected, then `completed: false` |
| `tests::observation::no_player_right_after_a_playing_read_counts` (moved to 90 s) | `completed: false`, expected `true` |
| `tests::properties::an_end_not_shown_on_the_side_counts_only_within_ninety_seconds_of_a_playing_read` (moved and renamed) | minimal input `silent_ms = 60001`: not counted |

`cargo test -p elepe-core turntable`: 217 passed, 2 failed. `cargo test -p elepe --lib runtime`: 128 passed, 1 failed. The proptest regression seed of the RED step was removed.

`no_player_at_the_end_long_after_the_last_playing_read_does_not_count` moved from 60,001 to 90,001 ms; it passes before and after.

The runtime test scripts one refusal. In the app the limiter would also refuse, without sending, any read made inside the wait; in this phase of the reads none is due before the player is gone.

### GREEN

`SEEN_PLAYING` is 90 s. `cargo test -p elepe-core turntable`: 219 passed. `cargo test -p elepe --lib runtime`: 129 passed.

### Gates

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 1036 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

Lines outside `openspec/`: 40 added plus 10 deleted, **50**. It adds to the PR of 3.2 to 3.4.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 219 passed; `cargo test -p elepe --lib runtime`: 129 passed |
| Runtime harness | N/A: paused time and the simulated player reproduce the case |
| Rollback boundary | Revert this commit: the constant and its tests |

---

# PR 4: The runout watch

Branch `feat/player-read-pace-4`, from the end of 3.5b (`13f5016`). Mode: Strict TDD.

## Task 4.1 `feat(core): stop watching the runout after five minutes`

Safety net before any edit: the gates of 3.5b.

### RED

Tests written with today's names, code unchanged. `cargo test -p elepe-core turntable`: 216 passed, 10 failed. `cargo test -p elepe --lib runtime`: 131 passed, 6 failed.

| Test | Observed failure |
|---|---|
| `tests::observation::the_runout_is_read_every_thirty_seconds_for_five_minutes` | a read still planned after 4:30 |
| `tests::observation::a_runout_before_the_clock_reaches_the_end_is_watched_from_the_runout` | pause after the watch |
| `tests::observation::a_first_read_of_the_end_after_the_watch_pauses_nothing` | pause |
| `tests::observation::a_stuck_player_seen_after_the_watch_keeps_its_one_pause` | a second pause |
| `tests::observation::a_side_given_up_has_no_watch_left` | a read still planned |
| `tests::observation::slept_time_counts_against_the_watch` | a read still planned |
| `tests::observation::a_side_slept_through_into_other_music_is_not_counted` (changed) | pause half an hour after the end |
| `tests::properties::no_pause_is_asked_for_after_the_watch_except_for_a_stuck_player` | failed |
| `tests::scenarios::nothing_plays_after_runout...` (changed) | a read still planned after 20 minutes |
| `tests::scenarios::if_the_player_starts_up_again...` (changed) | pause six minutes on |
| `runtime::tests::polling::eight_hours_at_the_runout_make_at_most_11_reads_all_in_five_minutes` | a read every 30 s for 8 hours |
| `runtime::tests::polling::after_the_watch_the_driver_wakes_for_nothing` | 3,946 wall clock reads against 106 |
| `runtime::tests::polling::the_next_side_has_its_own_watch` | side A still read past its five minutes |
| `runtime::tests::reads::music_six_minutes_after_the_end_is_left_alone_also_after_a_look` | the look read the player |
| `runtime::tests::reads::slept_time_counts_against_the_watch` | same |
| `runtime::tests::reads::a_sleep_after_the_last_read_of_the_watch_is_noticed` | same |

The proptest regression seeds of the RED steps were removed.

Guards, passing from the start: `runtime::tests::polling::music_four_minutes_after_the_end_is_paused`, `runtime::tests::reads::a_look_in_the_last_seconds_of_the_watch_still_reads`, and the changed assertion of `the_rules_hold_whatever_happens` (a player is left alone only with no read planned).

### GREEN and refactor

`cargo test -p elepe-core turntable`: 226 passed. `cargo test -p elepe --lib runtime`: 137 passed.

- `clock.rs`: `IDLE_POLL` is `WATCH_POLL`; `WATCH_LIMIT` is 5 minutes.
- `machine.rs`: `watch_until`, set in `run_out`; `may_read(at)` says whether a read still feeds the turntable (a side playing, or a runout inside its watch); a poll at the runout is planned only inside it.
- `driver.rs`: the poll, the look, the sleep timer and the sleep check ask `may_read`; a poll that a quota pause would put past the watch is not planned.

| Break of the finished code | Caught by |
|---|---|
| The look asks for a next poll instead of `may_read` | `a_look_in_the_last_seconds...` |
| No watch at all | 18 tests, `music_four_minutes...` among them |
| A poll is planned past the watch | `after_the_watch_the_driver_wakes_for_nothing` |
| The watch counted from the corrected clock | 6 tests, `a_first_read_of_the_end...` among them |
| No exception for a stuck player | `a_stuck_player_seen_after_the_watch...` |
| The sleep timer only while a side plays | nothing at first |

`a_sleep_after_the_last_read_of_the_watch_is_noticed` was rewritten after GREEN for that last row: it let 31 s pass after the wake, by which the watch was over on the monotonic clock anyway. It now looks at once after the wake. The new version fails with the break and against the code before this task.

### Reads at the runout in 8 hours, measured

Side A of the short record ends at 120 s.

| Player at the end | From the read that signals the runout | From the clock's end | Last read |
|---|---|---|---|
| Stops by itself | 10 | 10 | 390.1 s |
| Stuck (crossfade) | 10 | 12 | 391.5 s |

A stuck player is read at 120.1 s and 121.1 s while it still counts as playing, before the check of 121.5 s signals the runout. The spec scenario "A night at the runout" says at most 11 "from the end of the side on": it holds counted from the runout, not from the clock's end of a stuck side. Those two reads belong to the pace of a playing side (3.1) and were not changed.

### Choices and notes

- "Expected end" of design 1.5 is taken from the clock's estimate before the read corrects it: the correction caps the position at the side's length, which would start a fresh five minutes for an end seen hours late.
- After the watch a look reads no turntable state and answers `OnlyVolume`, as during cued or needle up. Design 3.3 says "Side playing or runout: reads now"; it needs "or a runout inside its watch". The spec scenario "the player is read" holds through the volume read.
- A runout poll refused for the quota pauses reads for an hour, so no poll is planned at all then.

### Gates

RUST GATES: fmt clean; clippy clean; `cargo test --workspace` 1051 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 226 passed; `cargo test -p elepe --lib runtime`: 137 passed |
| Runtime harness | N/A: paused time, the simulated player and a test clock prove it |
| Rollback boundary | Revert this commit: brings back the endless watch |

## Task 4.2 `fix(core): wait thirty seconds before pausing the runout again`

Safety net: the gates of 4.1.

### RED

`cargo test -p elepe --lib runtime::tests::faults`, tests written, code unchanged: 8 passed, 4 failed.

| Test | Observed failure |
|---|---|
| `a_failed_pause_at_the_runout_is_reported_and_retried_after_thirty_seconds` (renamed from `..._within_a_second`) | retried after 1 s |
| `a_refused_runout_pause_waits_as_long_as_asked` | retried after 1 s |
| `a_look_does_not_bring_the_runout_pause_forward` | already 2 pauses at 130 s |
| `a_failed_runout_pause_is_not_sent_after_the_watch` | 41 retries one second apart |

The core tests did not compile (`Observation::PauseReturned` missing, added by this task). With only the variant added and ignored by `observe`: 228 passed, 2 failed: `a_failed_runout_pause_waits_thirty_seconds_or_as_long_as_asked` and `a_quota_refusal_holds_the_runout_pause_past_the_watch`, both a pause asked for at once.

Guards, passing from the start: `a_pause_that_arrives_holds_nothing_back`, `a_new_runout_does_not_inherit_the_wait_of_the_one_before`.

### GREEN and refactor

`cargo test -p elepe-core turntable`: 230 passed. `cargo test -p elepe --lib runtime`: 140 passed.

- `clock.rs`: `PAUSE_RETRY_WAIT` (30 s) and `QUOTA_PAUSE_WAIT` (1 h).
- `machine.rs`: `PauseReturned` at the runout sets `pause_not_before`; a playing read asks for a pause only from then on, inside the watch. A new runout starts with no wait.
- `driver.rs`: every pause is reported back; `urgent` is gone, so a quota pause of reads is never skipped.

| Break of the finished code | Caught by |
|---|---|
| A new runout keeps the old wait | `a_new_runout_does_not_inherit...` |
| A pause that arrives keeps the wait | `a_pause_that_arrives...` |
| A quota refusal waits 30 s | `a_quota_refusal...` |
| The given wait is not read | the core table and `a_refused_runout_pause...` |
| The driver does not report the pause | two tests of `faults.rs` |

### What a failed pause does until Phase 7

`urgent` never retried the pause of a lift or of an eject: the turntable is then needle up or idle, with no poll to plan, and `settle` cleared the flag at once. So nothing changes for them. The failure is reported as `PauseFailed` (no sink shows it today) and logged, and the pause is not sent again. The retry comes with 6.2 and 7.1. A runout pause is the only one that was repeated.

A wait given for a runout pause is served by the first read after it, up to 30 s later. A sleep does not shorten it; the watch, shortened by the sleep, ends the retries anyway.

### Gates

RUST GATES: recorded under 4.3.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 230 passed; `cargo test -p elepe --lib runtime`: 140 passed |
| Runtime harness | N/A: paused time and the simulated player prove it |
| Rollback boundary | Revert this commit; 4.1 stays, and a failed runout pause is retried after 1 s again |

## Task 4.3 `docs(sdd): record the gates of PR 4`

FULL GATES on the code of `11f29dd` (the commit after it changes only `openspec/`).

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1058 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 4828 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `13f5016`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 657 added plus 72 deleted, **729**. **Over the 400 budget**, and far over the 150 to 220 forecast.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `8949e7c` (4.1) | 490 | 56 | 546 |
| `11f29dd` (4.2) | 176 | 25 | 201 |

Tests are most of it. A cut after 4.1 gives two halves that each passed the Rust gates: 201 for the second, and 546 for the first, still over the budget, because 4.1 does not split into two passing halves. The maintainer decides between `size:exception` and that cut before the push. No test or comment was cut to fit.

## Pending in phase 4

4.4 is a USER task. Nothing was pushed, and no example, app or login was run.


## Task 5.1 `feat(spotify): keep a press's wait apart from the wait on reads`

Safety net: `cargo test -p elepe-spotify` before any edit, all targets passed.

### RED

Tests written first. So that they could run, only the name was added: `Priority::PlayerRead` (treated as `Interactive`), and `block_for` took the refused class and ignored it. `cargo test -p elepe-spotify --no-fail-fast`: 9 tests failed on behaviour.

| Test | File |
|---|---|
| `a_refused_press_holds_every_class_and_the_wait_never_shrinks` (replaces `a_block_delays_every_caller_and_never_shrinks`) | `src/http/limiter.rs` |
| `a_refused_read_holds_the_reads_and_no_press` | `src/http/limiter.rs` |
| `a_429_of_a_background_call_holds_background_calls_but_no_press` (renamed from `a_429_blocks_later_calls_globally`) | `tests/http.rs` |
| `an_unreasonable_wait_of_a_plain_429_is_limited_to_7_days` (changed: the press is sent) | `tests/http.rs` |
| `a_refused_read_of_the_player_the_shelf_or_the_history_leaves_presses_going_out` | `tests/http.rs` |
| `a_refused_press_is_sent_once_and_the_next_one_is_refused_at_once` | `tests/http.rs` |
| `a_refused_player_read_is_sent_once` | `tests/http.rs` |
| `a_player_read_that_says_the_quota_is_used_up_pauses_nothing` | `tests/http.rs` |
| `a_refused_read_of_the_player_leaves_the_listeners_presses_going_out` | `tests/playback.rs` |

Guards, passing from the start:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `a_player_read_may_take_the_reserve_too` | player reads leave the reserve | yes |
| `a_refused_press_holds_the_background_calls_too` | a press's 429 holds presses only | yes |
| `a_background_call_refuses_instead_of_waiting_past_max_wait` (replaces `refuses_instead_of_waiting_past_max_wait`) | not broken | |
| `a_wait_that_has_ended_holds_nothing` | not broken | |
| `nothing_is_sent_later_for_a_read_refused_during_a_wait` | not broken | |
| `a_press_and_a_player_read_are_still_repeated_after_a_server_error` | not broken | |

### GREEN and refactor

`cargo test -p elepe-spotify`: all passed (lib 58 and 1 ignored, `http` 43, `playback` 52).

One test was wrong after the code was right: the mock of the renamed test answered `GET` only, so the new press got a 404. A `PUT` answer was added.

- `limiter.rs`: two waits, one for presses and one for player reads and background calls; a press or a player read is refused at once during its wait, a background call sleeps as before.
- `client.rs`: a 429 of a press or a player read is returned, never repeated; a quota refusal of a player read pauses nothing, as before.
- `playback.rs`: `state`, `volume` and its device list are `PlayerRead`; the rest, the mode read included, is `Interactive`.

### Outside this task

A read refused locally reaches the core as `RateLimited` with the time left. While a side plays the core plans the next poll after it. At the runout the core does not look at a failed poll, so it reads every 30 s as before; during a longer wait those reads are refused locally and send nothing. No core code changed.

### Gates

RUST GATES on this commit: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1069 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-spotify`: all passed |
| Runtime harness | N/A: nobody provokes a real 429; the mock server proves it |
| Rollback boundary | Revert this commit: brings back one wait for every caller |

## Task 5.2 `feat(spotify): stop a press at its first refusal`

Safety net: the gates of 5.1.

### RED

Tests written, code unchanged: `cargo test -p elepe-spotify --test playback`, 56 passed, 9 failed.

| Test | Row of design 4.2 |
|---|---|
| `a_refused_mode_read_fails_the_drop_and_the_next_drop_reads_the_modes_again` | mode read |
| `a_refused_mode_write_before_the_side_starts_sends_no_more_of_the_drop` | see "Gap in the design table" |
| `a_refused_device_list_or_play_on_the_device_fails_the_drop_and_the_prime` | device list, `prime` |
| `a_refused_mode_write_after_the_side_starts_stops_the_rest_and_keeps_the_side` | shuffle and repeat after `play` |
| `a_refused_mode_read_after_the_side_starts_stops_the_rest_and_keeps_the_side` | mode read after `play` |
| `a_refused_mode_write_of_a_prime_stops_the_rest_and_keeps_the_prime` | `prime` and its modes |
| `a_refused_device_list_or_second_send_fails_a_volume_change` | `set_volume` and its device list |
| `a_release_stops_at_the_first_refusal_and_keeps_the_settings_for_the_next` | `release` |
| `a_refused_read_of_the_state_or_the_volume_fails_the_read` | `state`, `volume` and its device list |

All use `Retry-After: 0` and a client with no jitter, so the limiter holds nothing and only the adapter's own stop can keep the next request back.

Guards, passing from the start:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `the_mode_read_before_the_first_side_goes_out_during_a_read_wait_and_the_settings_are_handed_back` | the mode read is a player read | yes |
| `a_refused_play_fails_the_drop_and_nothing_follows` | a refused play goes on to the device list | yes |
| `a_refused_prime_pause_or_volume_change_is_the_only_request` | the same | yes |
| `a_drop_during_the_wait_is_refused_at_once_and_nothing_is_sent_later` | a press sleeps out its wait | yes |
| `a_drop_refused_to_slow_down_leaves_the_needle_up_and_nothing_starts_later` (`runtime/tests/faults.rs`) | the driver takes a refused drop as started | yes |

The guard of the wait was first written with a wait longer than the client's longest sleep, so the break did not fail it. The wait is now 3 s, shorter than that sleep.

### GREEN and refactor

`cargo test -p elepe-spotify`: all passed (`playback` 65). The existing mode failure tests pass unchanged: a quota refusal still tries both and the side counts as started.

- `playback.rs`: `asks_to_slow_down` (a `RateLimited` error, from Spotify or from the limiter) stops the press or the read where it happens. A refused mode read notes nothing, so the next drop reads again.
- `sim.rs`: `fail_next_play`, for the driver guard.

### Gap in the design table

Design 4.2 lists shuffle and repeat after `play` only. They are also sent before it. A request to slow down there fails the drop and sends nothing more, `play` included, as the spec asks ("the rest of the requests of that press MUST NOT be sent").

### Gates

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1083 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-spotify --test playback`: 65 passed |
| Runtime harness | N/A: nobody provokes a real 429; the mock server and the simulated player prove it |
| Rollback boundary | Revert this commit; 5.1 stays, and a press stops only by the limiter's wait |

## Task 5.3 `docs(sdd): record the gates of PR 5`

FULL GATES on the code of `11ae3b0`.

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1083 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 4828 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `ceff1a8`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 803 added plus 87 deleted, **890**. **Over the 400 budget**, and over the 350 to 450 forecast.

| Commit | Added | Deleted | Total |
|---|---|---|---|
| `400d6ab` (5.1) | 338 | 56 | 394 |
| `11ae3b0` (5.2) | 470 | 32 | 502 |

The proposed cut after 5.1 applies: the first PR is inside the budget, and each commit passed the Rust gates on its own. The second is still over it, mostly tests (399 of 502), and does not split into two passing halves. The maintainer decides on a `size:exception` for it before the push. No test or comment was cut to fit.

The press refused during a wait shows the existing text of `rate_limited`, "Too many requests." with "Wait a moment.". No UI file changed.

## Pending in phase 5

5.4 is a USER task. Nothing was pushed, and no example, app or login was run.

## Task 6.1 `feat: carry the wait of a quota refusal to the core`

Safety net before any edit: `cargo test --workspace` 1083 passed, 0 failed, 1 ignored.

### RED

The two tests written, code unchanged: both targets failed to compile, `error[E0559]: variant PortErrorKind::QuotaExceeded has no field named retry_after`. The missing name is what the task adds.

Then the type change alone, with the old behaviour (the client passes `None`, the runout pause waits an hour):

| Test | Observed failure |
|---|---|
| `turntable::tests::observation::a_quota_wait_holds_the_runout_pause_for_as_long_as_given` | left `[]`, right `[Pause]` (`cargo test -p elepe-core turntable`: 230 passed, 1 failed) |
| `the_quota_wait_reaches_the_port` (`elepe-spotify/tests/playback.rs`) | left `QuotaExceeded { retry_after: None }`, right `Some(120s)` (65 passed, 1 failed) |

### GREEN and refactor

The client hands the `Retry-After` of a quota refusal on; the runout pause uses it, or one hour without one. The driver's one-hour pause of reads and the poller's are unchanged. A refusal the limiter makes itself for a suspended background kind carries no wait: no pause reads it.

A given wait shorter than 30 s is held to 30 s at the runout (design 1.6, `max(30 s, the wait given)`), as for a plain 429. The test pins 5 s as 30 s.

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1085 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

Mechanical only: `QuotaExceeded` became `QuotaExceeded { retry_after: None }` where a value is built or compared, and `QuotaExceeded { .. }` in `matches!`. No assertion changed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable` and `cargo test -p elepe-spotify --test playback`, both green in the workspace run |
| Runtime harness | N/A: nobody provokes a real quota refusal; the mock server proves the wait reaches the port |
| Rollback boundary | Revert this commit: the type and its passing through |

## Task 6.2 `feat(core): remember a pause that is still owed`

### RED

Tests written first. `cargo test -p elepe-core turntable` did not compile: no `Observation::OwedRead`, no `owed_read_at`. Both names are what the task adds. With those two added as stubs (the observation does nothing, `owed_read_at` is always `None`): 235 passed, 15 failed, the 15 being these in `tests/owed.rs`:

`a_lift_or_an_eject_while_playing_is_owed_until_its_pause_arrives`, `a_wait_given_is_waited_out`, `no_wait_given_means_five_seconds_then_every_thirty`, `a_quota_refusal_with_no_wait_counts_as_an_hour`, `a_missing_login_or_premium_is_never_tried_again`, `a_wait_longer_than_the_side_is_never_tried_again`, `a_read_that_shows_the_side_playing_sends_the_pause_once`, `other_music_at_the_retry_is_left_alone`, `a_failed_read_sends_nothing_and_is_tried_later`, `a_drop_that_reaches_the_player_cancels_it_and_a_failed_drop_does_not`, `an_eject_and_a_new_record_keep_it`, `an_eject_cannot_shorten_a_wait_spotify_asked_for`, `it_is_given_up_when_the_side_would_have_ended`, `a_sleep_moves_every_instant`, `the_end_of_the_owed_pause_does_not_end_the_side_that_is_on`.

`no_active_device_owes_nothing` passed against the stubs, where `deadline()` is never set for an owed pause, so it was not observed failing.

Guards, passing against the stubs, each broken on purpose once the code was green:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `a_read_that_answers_after_the_side_would_have_ended_sends_nothing` | no end check on the read | yes |
| `the_record_that_is_on_does_not_move_the_owed_pause` | a poll of the record on drops the owed pause | yes |
| property `a_pause_is_only_asked_for_after_a_read_that_shows_that_side_playing_and_never_after_its_end` | a failed read sends the pause; any playing item counts; no end check | yes, all three |

### GREEN and refactor

`cargo test -p elepe-core turntable`: 250 passed, 0 failed.

- `owed.rs` holds the pause beside the record: `uris`, `ends_at`, `next` (`Sent`, `At`, `Never`), `tried`, `wait_until`.
- `asked_wait` is now the one place that says what wait a refusal asks for; the runout pause uses it too.
- `DeadlineReached` now checks which deadline passed: the end of an owed side does not run out a side that plays.

### Choices where the design says nothing

- A wait of zero (`Retry-After: 0`) counts as no wait: 5 s, then 30 s (one hour for a quota refusal, so a quota wait of zero now holds the runout pause an hour, not 30 s). Taken at its word it would be read and paused again at once, over and over, until the side's end.
- A wait under 30 s is used as given for the owed pause (design 5.2, `At(now + wait)`); only the runout pause is held to 30 s.
- A failed read counts as a try: after it, a failure with no wait waits 30 s, not 5 s.
- A read that fails for a missing login or Premium ends the tries, as a pause does (design 3, "App close and logout").
- An eject brings the try forward also with no record on (closing sends one).

### What the driver does today with it (nothing until 7.1)

The driver does not call `owed_read_at`, so nothing is read or sent again. It does follow `deadline()`: after a failed pause on a lift or an eject it now wakes once when that side would have ended, observes `DeadlineReached`, logs its warning "the player could not be read after the side's end" (the wrong words for this case) and announces a view equal to the one before. A temporary driver test, not committed, showed for both a lift and an eject: no read, no second pause, one more state event equal to the last. The listener sees nothing: the UI keeps its notice and position on an equal snapshot, and the history reads only playing states.

### For 7.1

- The warning in `on_timer` must be said only for a side that plays.
- The driver notices a sleep only while a side plays or its runout is watched, so `Slept` never reaches an owed pause with the needle up or no record on. 7.1 has to widen that.

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1104 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

No existing test changed. `properties.rs` gained the property and `tests.rs` the module line.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 250 passed |
| Runtime harness | The temporary driver test above; the retry itself has no runtime path before 7.1 |
| Rollback boundary | Revert this commit: `owed.rs`, its tests and its hooks in `machine.rs` |

## Task 6.3 `feat(core): say what became of a failed pause`

### RED

Tests written first. `cargo test -p elepe-core turntable` did not compile: no `Unpaused`, no `unpaused()`, both names the task adds. With them as stubs (`unpaused()` always `None`): 252 passed, 8 failed.

| Test | Source of the pause |
|---|---|
| `tests::owed::a_failed_pause_says_whether_it_will_be_tried_again` | owed |
| `tests::owed::it_is_still_to_be_tried_while_a_new_try_is_out_and_after_a_drop_that_failed` | owed |
| `tests::owed::a_try_that_would_fall_past_the_side_is_given_up_in_words` | owed |
| `tests::observation::a_failed_runout_pause_says_whether_it_will_be_tried_again` | runout |
| `tests::observation::a_runout_pause_is_given_up_once_the_watch_has_ended` | runout |
| `tests::observation::a_sleep_that_leaves_no_room_in_the_watch_gives_the_runout_pause_up` | runout |
| `tests::observation::what_is_said_of_a_runout_pause_goes_when_nothing_plays_or_with_a_command` | runout |
| `tests::observation::a_stuck_player_paused_after_the_watch_is_not_to_be_tried_again` | runout |

A second RED during the task: the deadline of the watch was first the watch's last instant, where a read may still be planned and would have been lost to it. The test was changed to ask for the instant just after: left `Some(1500s)`, right `Some(1500.001s)`.

Guards, passing against the stubs, each broken on purpose once the code was green:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `nothing_is_said_while_the_first_pause_is_out_or_once_it_arrives` | something is said before any try failed | yes |
| `what_is_said_goes_when_the_pause_is_no_longer_owed` | the end of the side does not drop the owed pause | yes |
| `no_active_device_owes_nothing` (6.2, not observed failing there) | no active device keeps the owed pause | yes |

### GREEN and refactor

`cargo test -p elepe-core turntable`: 260 passed, 0 failed. `core::Fault` is unchanged.

- Owed pause: nothing until a try has failed; then `GivenUp` when there is no next try, else `WillRetry`. `Owed` gained `failed` for that, one field more than design 5.1.
- Runout pause: `WillRetry` while its wait ends inside the watch, else `GivenUp`. It goes with a read that shows nothing playing, a command that succeeds, a pause that arrives or a new runout.
- `deadline()` also covers the end of the watch while a failed runout pause is `WillRetry`. The design does not ask for it, but without it nothing wakes the driver when the watch ends, and the display would keep saying it will try again.

### Choices where the design says nothing

- A runout pause refused because no device is active says nothing, as for an owed pause. The spec's runout paragraph does not say; the retry itself is unchanged.
- A runout pause refused for a missing login or Premium still says `WillRetry` while the watch can send it, because the runout retry of 4.2 does send it again. The spec's "MUST NOT be tried again" is written for the pause of a lift.

### What the driver does today with it

Nothing reads `unpaused()`: no view or event carries it. The one difference is the new deadline: when the watch ends with a failed runout pause still to be tried (reads failing after it), the driver wakes once, logs the same ill-worded warning as in 6.2 and announces a view equal to the one before. A temporary driver test, not committed, compared this commit with the one before: same reads, same pauses, one more equal state event. With reads that answer, the pause is retried or given up as it fails, and the event count is the same.

A failed pause on a lift or an eject, after this commit: the driver warns and emits `PauseFailed` as before (nothing forwards it to the window), the core remembers the pause and says `WillRetry`, no one asks, nothing is read or sent again, and it is dropped when the side would have ended.

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1114 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

No test from before this task changed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe-core turntable`: 260 passed |
| Runtime harness | The temporary driver test above; the display has no runtime path before 7.3 |
| Rollback boundary | Revert this commit; 6.2 stays |

## Task 6.4 `docs(sdd): record the gates of PR 6`

FULL GATES on the code of `dae202a`.

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1114 passed, 0 failed, 1 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings` | clean |
| `pnpm -C ui test` (run after the builds) | 198 files; 4828 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | clean |
| `pnpm -C ui tokens:check`, `art:check`, `metrics:check` | pass |
| `pnpm -C ui build` | built |

Line count since `999d2bb`, without `openspec/`, `Cargo.lock` and generated files (`git diff --numstat`): 1246 added plus 77 deleted, **1323**. **Over the 400 budget**, and far over the 380 to 480 forecast. The excess is mostly tests.

| Commit | Source | Tests | Total |
|---|---|---|---|
| `6c5cce5` (6.1) | 46 | 196 | 242 |
| `eeb14d9` (6.2) | 320 | 472 | 792 |
| `dae202a` (6.3) | 119 | 192 | 311 |

"Tests" counts the files under `tests/` and `tests.rs`. The phase can be cut after 6.1 and after 6.2: each commit passed the Rust gates on its own. The first and third slices are inside the budget. The second is over it with its source inside it and its tests the rest, and does not split into two passing halves; the maintainer decides on a `size:exception` for it. No test or comment was cut to fit.

Nothing the listener can see changed: no UI file, no view, event or text changed, and the runtime and command tests from before the phase pass unchanged but for the new shape of `QuotaExceeded`. The one difference in the driver is described in 6.3. One thing differs in behaviour and not in sight: a runout pause refused for the quota with a wait is now held for that wait (30 s at least), not for an hour.

## Pending in phase 6

6.5 is a USER task. Nothing was pushed, and no example, app or login was run.

# PR 7: Retry, close, texts, changelog, docs

## Task 7.1 `feat(shell): try a failed pause again`

Safety net before any edit: `cargo test --workspace` 1114 passed, 0 failed, 1 ignored.

### RED

Tests written first. `cargo test -p elepe --lib runtime`: 144 passed, 10 failed.

| Test | Observed failure |
|---|---|
| `a_failed_pause_when_lifting_the_needle_is_reported` (changed) | pauses `[5s]`, expected `[5s, 10s]` |
| `a_refused_pause_is_sent_once_after_the_wait_and_not_before` | pauses `[5s]`, expected `[5s, 25s]` |
| `with_no_wait_it_is_tried_after_5_s_and_then_every_30_s` | no try, expected `[10s, 40s, 70s, 100s]` |
| `an_eject_reads_at_once_and_a_new_record_keeps_the_owed_pause` | pauses `[5s]`, expected `[5s, 6s]` |
| `a_pause_is_not_tried_after_the_side_would_have_ended` | no read, expected `[10s, 40s, 70s, 100s]` |
| `only_a_side_that_cannot_be_read_is_warned_about` | the warning was logged once for the owed deadline |
| `a_press_drops_the_owed_read_and_it_is_made_again` | polls `[300ms]`, expected `[300ms, 10s, 12s]` |
| `an_owed_read_leaves_the_platter_the_volume_and_the_events_alone` | pauses `[5s]`, expected `[5s, 10s]` |
| `an_owed_read_that_panics_is_tried_again_thirty_seconds_later` | polls `[300ms]`, expected `[300ms, 10s, 40s]` |
| `an_owed_read_goes_out_under_the_quota_pause_and_obeys_its_own_wait` | polls `[300ms, 30s]`, expected `[.., 45s, 145s]` |

A second RED: with the owed read in place and the sleep rule unchanged, `a_sleep_is_noticed_while_a_pause_is_owed` failed (polls `[300ms, 665s]`, expected `[300ms]`).

Guards, passing from the start, each broken on purpose once the code was green:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `a_look_does_not_bring_an_owed_try_forward` | a look makes the owed read | yes |
| `nothing_wakes_the_driver_once_nothing_is_owed_or_to_be_read` | a 30 s timer at all times | yes, with `after_the_watch_the_driver_wakes_for_nothing` |
| `a_new_drop_cancels_the_owed_pause` | a drop that reaches the player keeps the owed pause | yes |

### GREEN and refactor

`cargo test -p elepe --lib runtime`: 154 passed, on three runs.

- `Purpose::Owed` uses the one read slot; its timer is after the landing check and before the poll, and comes from `Turntable::owed_read_at` at each wait. A dropped read is therefore planned again with nothing kept in the driver.
- `take_owed` calls neither `settle` nor `announce`, so the answer cannot move the poll plan, the volume or the view. It passes the receive instant, not the midpoint, since a wait counts from the answer and no position is taken from it. A read with no answer goes in as a failed read, so it is tried again after 30 s and not at once.
- A sleep is noticed while anything is timed by the core (`may_read` or a `deadline`), which covers a pause owed with the needle up or no record on.
- The warning about a player that could not be read is now said only when a playing side is given up.
- The log test uses one global subscriber that writes per thread: a scoped one lost the callsite to other tests running beside it.

### The quota pause of reads

The owed read is not held by the driver's one-hour pause, which is on adaptive polling, as the forced check and the landing read are not either. It follows the owed pause's own waits (design 5.2): a quota refusal of the pause or of the read already holds it for the wait given, or an hour. Its refusal does not start or move the driver's pause, since it is no poll.

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1127 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

`a_failed_pause_when_lifting_the_needle_is_reported` also asserts the retry, as the task asks.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib runtime`: 154 passed |
| Runtime harness | N/A: the driver against the simulated player with paused time is the runtime path; a real refusal is not provoked |
| Rollback boundary | Revert this commit; phases 5 and 6 stay |

## Task 7.2 `feat(shell): let closing finish an owed pause`

### RED

Tests written first, against a wrapper of the fake player whose reads can be slow and whose pauses can be refused one by one. No new name was needed. `cargo test -p elepe --lib commands::turntable`: 44 passed, 4 failed.

| Test | Observed failure |
|---|---|
| `closing_waits_for_the_owed_pause` | closing took 0 s, expected 1 s |
| `closing_waits_at_most_three_seconds` | 0 s, expected 3 s |
| `closing_lets_a_read_under_way_finish` | 0 s, expected 1 s |
| `closing_waits_for_a_read_that_a_press_had_dropped` | 0 s, expected 1 s |

Guards, passing from the start, each broken on purpose once the code was green:

| Guard | Broken on purpose | Failed |
|---|---|---|
| `closing_is_at_once_with_nothing_to_wait_for` | closing waits for a try held back too | yes |
| `a_pause_owed_after_logout_is_not_repeated` | a lost login is tried again | yes |

### GREEN and refactor

`cargo test -p elepe --lib`: 463 passed.

- `DriverHandle::settled` sends the `OwedSettled` request of the design, answered once no try is due or out, and then waits until no read is under way. Each read task holds a counter for as long as it runs, so a dropped read, or one that panics, is counted until it ends.
- `put_back_for_exit` puts `Eject` and `settled` under the one 3 s limit. Its warning now says the app closed before it was done with the player, since the record may already be back.
- A try that is not due is not waited for: one held by a wait Spotify asked for, however short, and the 5 s retry after an eject whose own pause failed. Design: `Eject` makes an owed pause due at once "unless a wait is ahead".
- Only the driver's reads are waited for. A volume read the fader asks for on its own goes straight to the adapter, as before this change.

RUST GATES: `cargo fmt --all --check` clean; clippy with `-D warnings` clean; `cargo test --workspace` 1133 passed, 0 failed, 1 ignored; `cargo doc` with `-D warnings` clean.

### Tests changed

No test from before this task changed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib commands::turntable`: 48 passed |
| Runtime harness | N/A: the close path is the service against a driver with paused time; the app is not started |
| Rollback boundary | Revert this commit; 7.1 stays |

## Task 7.3 `feat(turntable): say that Spotify did not pause`

### RED

Rust tests written first: `cargo test -p elepe --lib` did not compile, with no `TurntableView::unpaused` and no `FaultCode::PauseWillRetry` or `PauseGivenUp`, the names the task adds. With them as stubs (the driver always says `None`, the snapshot maps nothing): 463 passed, 6 failed.

| Test | Observed failure |
|---|---|
| `a_pause_that_did_not_arrive_has_its_own_code_with_a_record_on_or_not` | fault `None`, expected `PauseWillRetry` |
| `the_empty_platter_still_says_that_spotify_did_not_pause` | fault `None`, expected `PauseWillRetry` |
| `what_is_said_of_an_owed_pause_is_announced_only_when_it_changes` | nothing said, expected `WillRetry` |
| `an_owed_pause_that_will_not_be_tried_again_is_said_until_the_side_would_have_ended` | nothing said and no view, expected `GivenUp` and one view |
| `a_runout_pause_given_up_is_said_until_the_listeners_next_action` | nothing said, expected `WillRetry` |
| `an_owed_read_leaves_the_platter_the_volume_and_the_events_alone` (changed) | 3 views, expected 4 |

UI tests written next, code unchanged: 22 failed, 380 passed, in `bounds.test.ts` (the six faces and scales), `turntableState.test.ts` (both codes and the idle fault) and `TurntableView.test.tsx` (both codes with and without a record, the announcement and the precedence).

Guard: `a_fault_of_the_listeners_own_command_wins_over_the_owed_pause` passed against the stubs; with the order reversed it failed.

### GREEN and refactor

- `snapshot_from` fills `fault` with the command's fault, or else with what the view says of an unpaused side.
- `take_owed` announces only when that changes, so retries are silent. Commands, polls and the deadline announce as they did.
- The idle state has an optional `fault`, and the view passes it to the display.
- The status element keeps its text across a retry, so a screen reader is not told twice.
- `ui/src/ipc/bindings/FaultCode.ts` was written by `cargo test`.

### A precedence the design does not ask for

The display puts a snapshot fault above the volume failure and the notice. With that order, a fader moved during a wait would be hidden behind "Spotify did not pause.", while the spec says such a press MUST be answered with "Too many requests. Wait a moment.". So the two pause codes stand behind the volume failure and the notice in `displayLine`; every other fault keeps its place.

### How long "Pause it in Spotify." can stay

- Owed pause (lift or put back): until the side would have ended, or until a drop reaches the player.
- Runout pause given up: no read is made after the watch, so it stays until the listener's next command that succeeds (turn the record over, choose a side, put it back), or until Elepé is closed. Pausing in Spotify does not remove it. A read still inside the watch that shows nothing playing does.

### Gates

FULL GATES on this code: `cargo fmt`, clippy and `cargo doc` clean; `cargo test --workspace` 1139 passed, 0 failed, 1 ignored; `pnpm -C ui test` 198 files, 4844 passed, 4 skipped; `lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check` and `build` pass.

### Tests changed

- `an_owed_read_leaves_the_platter_the_volume_and_the_events_alone` (7.1) now expects the one view that takes the message away.
- The three lists of faults have the two codes (`bounds.test.ts`, `turntableState.test.ts`, `TurntableView.test.tsx`).
- Mechanical: the `TurntableView` values built in Rust tests have `unpaused: None`.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test | `cargo test -p elepe --lib` and `pnpm -C ui test`, counts above |
| Runtime harness | The browser run of 7.5 with a stand-in shell |
| Rollback boundary | Revert this commit; 7.1 and 7.2 stay and say nothing |

## Task 7.4 `docs: note 1.1.0 changes to player reads`

Docs only. `cargo fmt --all --check` clean. 1.0.0 untouched. No line of `docs/v2-ideas.md` was found made false; one section was added.

The proposal's lines were checked against what was built:

| Line | Result |
|---|---|
| 30 seconds | Ending corrected: the extra read is made when the window gets focus, so a click on an Elepé already in front does nothing |
| Runout, 5 minutes | True, kept |
| Slow down | Corrected: a refusal of a read does not hold presses, but a refusal of a press does |
| Failed pause | Corrected: there is not always another try (a wait longer than the side, login or Premium missing, no device) |
| Not heard | True, kept |

## Task 7.5 text check

A stand-in shell outside the repository answers the IPC calls from memory with invented names; no app, no login, no request to anyone. It served the built UI to a headless Chrome with its own temporary profile and took 24 screenshots: both codes; needle up, runout and empty platter; both faces; 2x and 3x.

- Both rows are complete and inside the display in all 24; nothing is cut, overlapping or misaligned, and the page raised no error.
- Seen beside the message, not from this change: with an empty platter at 2x the shelf's album and artist line ends in an ellipsis.
- 4x was not photographed; `bounds.test.ts` checks the two codes there.

## Task 7.7 gates of PR 7

FULL GATES on the branch after 7.4:

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo test --workspace` | 1139 passed, 0 failed, 1 ignored (1114 before the phase) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, warnings denied | clean |
| `pnpm -C ui test` | 198 files, 4844 passed, 4 skipped |
| `lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` | pass |

Authored lines since `c82844d`, additions plus deletions, without `openspec/`, `Cargo.lock` and generated files:

| Commit | Source | Tests | Docs | Total |
|---|---|---|---|---|
| `651743f` retry | 74 | 340 | 0 | 414 |
| `03e1077` close | 87 | 219 | 0 | 306 |
| `7446feb` texts | 92 | 223 | 0 | 315 |
| `9e43b88` docs | 0 | 0 | 23 | 23 |
| Phase | 253 | 782 | 23 | 1058 |

The phase is over the 400-line budget, mostly tests. It can be cut as the tasks forecast: `651743f` and `03e1077` (720 lines), then the rest (338). The first cut is still over 400; cutting after `651743f` as well gives 414, 306 and 338. `7446feb` needs the two before it.

USER tasks 7.6, 7.8, 7.9 and 7.10 are open.
