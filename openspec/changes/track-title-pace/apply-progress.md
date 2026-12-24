# Apply progress: track-title-pace

Strict TDD. Phase 1 is on `feat/track-title-pace`, phase 2 on `feat/track-title-pace-2`, both local.

## Phase 1: Core (PR 1)

Built: the core keeps the track shown (`shown`, `next_track_at`, `show_track`, `next_start_ms`), holds it through a correction of up to 3 s (`fell_back`), and `announce` calls `show_track` before it sends a state.

Commits:
- `f69324b feat(core): keep the track shown on a side` (1.1 to 1.4)
- `143fa65 feat(core): hold the track shown through a small correction` (1.5, 1.6)

### TDD evidence

| Task | RED | GREEN | REFACTOR |
|---|---|---|---|
| 1.1, 1.2 | `cargo test -p elepe-core turntable`: compile failed, 20 errors, only `next_start_ms`, `next_track_at` and `show_track` missing | `cargo test -p elepe-core`: 363 passed, no older test edited | `track_at` shared by `show_track`, the read and `send_side` |
| 1.3, 1.4 | `cargo test -p elepe runtime::tests::track`: the first state after the wake named track `Some(0)`, expected `Some(2)` | `cargo test -p elepe runtime`: 168 passed | None needed |
| 1.5, 1.6 | 3 failed by showing the earlier track (`(0, ..)` expected `(1, ..)`): up to 3 s back, two reads behind, late answer. Then `fell_back` not found, a compile error | `cargo test -p elepe-core turntable`: 282 passed | `cargo fmt` only |

Guards, passing from the start in 1.5: more than 3 s back is followed, a read in a later track is followed, and the hold ended by a lift, an eject, a runout and a pause made in Spotify.

### Gates of PR 1

| Command | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | 1283 passed, 0 failed, 2 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` (`-D warnings`) | pass |
| `pnpm -C ui test` | 198 files, 4872 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` | pass |

Bindings unchanged (`git status` clean after the test run).

Line count (`git diff --numstat main...HEAD` without `openspec/`): 617 added, 4 deleted, 621 in all. Over the 400 budget, and over the 240 to 300 forecast: 517 of the lines are tests (441 in `turntable/tests/track.rs`). Nothing was cut. Production code and its comments are about 100 lines. Recommendation: `size:exception` for PR 1.

## Phase 2: Driver (PR 2)

Built: the driver waits for `next_track_at` beside the deadline, also while a read is under way, and at that instant only calls `announce`. No read is planned or moved. No new field, and the sleep detection is unchanged. One UI test and the changelog line. No UI code.

Branch `feat/track-title-pace-2`, made from the tip of phase 1 (`ba6f3cd`) although PR 1 is not merged yet, as the maintainer approved.

Commits:
- `78c0069 test(shell): pin the reads of a side` (2.1)
- `cca3e92 feat(shell): move the title on when the track ends` (2.2, 2.3)
- `19734aa test(turntable): pin one announcement per change of track` (2.4)
- `a5cb8f6 docs: note that the title moves on with the track` (2.5)

### TDD evidence

| Task | RED | GREEN | REFACTOR |
|---|---|---|---|
| 2.1 | Guard: `the_tracks_of_a_side_move_none_of_its_reads` passed before any change of the timers | `cargo test -p elepe runtime`: 169 passed | None |
| 2.2, 2.3 | `cargo test -p elepe runtime::tests::track`: 8 failed, 4 passed. No state at the start (`[(0, 0)]` expected `[(0, 0), (1, 200000), (2, 440000)]`), 0 wall reads expected 2, 10 states expected 11 | `cargo test -p elepe runtime`: 179 passed, 2.1 unedited, no older test edited | None needed |
| 2.4 | Guard: passes from the start, there is no UI code | `TurntableContainer.test.tsx`: 21 passed | None |

The 8 that failed: the start with no request, the slow read, 1 s behind, 10 s behind, quota suspended, reads that fail, stale landing reads, one wake per start. Guards: the reads of a side, a sleep over two starts (from 1.3), a sleep with a start in between, needle up over a start.

The comparison of 2.1 was checked to bite: with a poll added to the new branch for one run, it failed. The line was then removed.

### Gates of PR 2

| Command | Result |
|---|---|
| `cargo fmt --all --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | 1294 passed, 0 failed, 2 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` (`-D warnings`) | pass |
| `pnpm -C ui test` | 198 files, 4873 passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, `build` | pass |

The UI suite ran three times in this phase. The first, at 2.4, had 1 failure: `src/App.escape.test.tsx`, "with focus in Settings: the first press closes only Settings, the second acts below", timed out at 5000 ms (4872 passed). That file alone then passed (31), and the two full runs after it passed.

Line count (`git diff --numstat ba6f3cd...HEAD` without `openspec/`): 334 added, 9 deleted, 343 in all. Under the 400 budget.

Bindings unchanged.

## Deviations from the design

- A read and `send_side` locate the track with the same cap as `show_track` (the side's length minus 1 ms). The design says a read sets the track at the clock "as today", which could name an empty last track at the very end; the spec says a track with no length is never shown.
- Task 2.1 does not use `load_long`. The packing always makes two sides, so it would split the six tracks. The test loads a plan with every track on side A.
- `album` in `runtime/tests.rs` now builds through the new `album_ms`. No test changed.

## Live check (task 2.7, 2026-12-24)

By the maintainer, in a release copy built from `b7ef41b`, probably with crossfade on:

- First change of track, after the lift and the resume: the title changed within 1 to 2 s.
- Second change, with another window over Elepé: about 1 s.
- Going back to the middle of the earlier track in Spotify: the title follows by itself after a while, at the next read, and at once with a click on Elepé. This is as designed.

The maintainer accepted the size of PR 1 (621 lines, 517 of them tests).
