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

## Deviations from the design

- A read and `send_side` locate the track with the same cap as `show_track` (the side's length minus 1 ms). The design says a read sets the track at the clock "as today", which could name an empty last track at the very end; the spec says a track with no length is never shown.

## Phase 2: Driver (PR 2)

Task 2.1, guard: `the_tracks_of_a_side_move_none_of_its_reads` passed before any change of the driver's timers (`cargo test -p elepe runtime`: 169 passed). RUST GATES: pass, 1284 tests.
