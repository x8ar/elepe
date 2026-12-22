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
