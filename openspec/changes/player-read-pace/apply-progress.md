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
- The fallback (1a.6) therefore waits for the maintainer's decision. The task stays unticked until the maintainer says so.

The two-login test of `release-identity` 5.4 ran before and after it. The development login, its logout and the console logout left the released copy logged in, and the listener's folder kept the same 368 hashes. The console login itself timed out before the browser returned, so that step is still to be done.
