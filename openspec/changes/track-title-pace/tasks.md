# Tasks: The title moves on when the track does

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 430 to 550 authored, tests included, outside `openspec/` (PR 1: 240 to 300; PR 2: 190 to 250) |
| 400-line budget risk | High for the change as one PR; each of the two PRs is under it |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 (core), then PR 2 (driver) |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

The maintainer has decided on two PRs, stacked to `main`.

### Suggested Work Units

| Unit (lines) | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 (240-300) | The core keeps the track shown and every state carries it | 1 | `cargo test -p elepe-core turntable` and `cargo test -p elepe runtime` | N/A: the title still moves only with a state; fake clocks prove the rules | Revert the PR, after PR 2 |
| 2 (190-250) | The title moves on at the boundary | 2 | `cargo test -p elepe runtime` and `pnpm -C ui test` | The live check (2.7) | Revert the PR; PR 1 can stay |

## How every phase works

- Order: phases and tasks are sequential, with one writer. None runs in parallel. PR 2 branches from `main` after PR 1 is merged.
- TDD: a RED task writes the tests and sees them fail; the GREEN task after it writes the code until they pass, then tidies. A "guard" test passes from the start; say so. A compile error is a RED only when the next task adds the missing name. Record RED and GREEN output in `openspec/changes/track-title-pace/apply-progress.md`.
- Commits are conventional, with tests and code together and no AI attribution. The branch builds and passes the gates at every commit, so a RED task is never committed alone.
- No test calls the real Spotify or waits real seconds: fake clocks and Tokio's paused time.
- No existing test should need an edit. If one does, stop and report.
- RUST GATES: `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo test --workspace`; `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`.
- FULL GATES: RUST GATES plus `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui tokens:check`, `pnpm -C ui art:check`, `pnpm -C ui metrics:check`, `pnpm -C ui build`.
- A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/`, `Cargo.lock` and generated files. Over 400: stop and report. Never cut tests or comments to fit.
- Tasks marked USER belong to the maintainer. An agent never ticks them. Push, PR, merge and release builds are asked for each time.

## Phase 1: Core (PR 1)

- [x] 1.1 RED: the track shown and the next start
  - Files: create `crates/elepe-core/src/turntable/tests/track.rs`; `crates/elepe-core/src/turntable/tests.rs` (module line), `crates/elepe-core/src/turntable/layout/tests.rs`.
  - `next_start_ms`: ordinary tracks; an empty one at the front, in the middle and at the end; the last track; a blank side.
  - `next_track_at`: `None` when idle, cued, needle up, at the runout, on the last track and with a landing pending; the exact instant while playing, and again after a correction.
  - `show_track`: nothing 1 ms before a start; moves on exactly on it; a second call changes nothing; the last track stays past the side's end.
  - Also: a sleep over two starts; a song twice on a side; a track with no length is never shown; the needle up over a start; a landing that crosses a start and gives up; a landing that is corrected and sends the side again (the requested track all along).
  - Property: for 1 to 8 tracks, empty ones included, and any steps of time with no reads, after `show_track(now)` the track shown is the one at the clock, is never empty and never goes back, and `next_track_at()` is `None` or later than `now`.
  - Done when: the tests fail because the three new names are missing.
- [x] 1.2 GREEN: store the track shown (design 1.1, 1.3 without the hold, 1.4, 1.5)
  - Files: `crates/elepe-core/src/turntable/layout.rs`, `crates/elepe-core/src/turntable/machine.rs`, `crates/elepe-core/src/turntable/types.rs`, `crates/elepe-core/src/turntable/mod.rs`.
  - Field `shown`; `SideLayout::next_start_ms`; `next_track_at` and `show_track`, the latter locating the clock capped at the side's length minus 1 ms; `send_side` sets `shown` to the track at the place the needle goes down (located, not the offset); a read of the side playing sets it to the track at the clock, as today; while `Playing`, `position` answers `shown`, with `track_ms` never under 0. Docs of `Position` and of "Time". The comments of `TurntableSnapshot` do not change, so no binding changes.
  - Commands: `cargo test -p elepe-core turntable`.
  - Done when: 1.1 passes and the older core tests pass unedited. Not committed yet: states can carry an old track until 1.4.
- [x] 1.3 RED: a state sent after a sleep carries the right track
  - Files: create `src-tauri/src/runtime/tests/track.rs`; `src-tauri/src/runtime/tests.rs` (module line).
  - Test with `sleepy_bench`: a sleep over two starts, and the tracks sent are the first and the third, never the second.
  - Commands: `cargo test -p elepe runtime`.
  - Done when: it fails because the state still names the first track.
- [x] 1.4 GREEN: `announce` calls `show_track` (design 2.1)
  - Files: `src-tauri/src/runtime/driver.rs`.
  - `announce` becomes `&mut self` and calls `show_track(now)` before it builds the view. No timer yet.
  - Commands: `cargo test -p elepe runtime`, then RUST GATES.
  - Done when: they pass. Commit 1.1 to 1.4 as `feat(core): keep the track shown on a side`.
- [x] 1.5 RED: a small correction does not bring the old title back
  - Files: `crates/elepe-core/src/turntable/tests/track.rs`, `crates/elepe-core/src/turntable/clock/tests.rs`.
  - `fell_back`: 3,000 ms is not, 3,001 ms is.
  - Held: 1 s and exactly 3,000 ms back; two reads in a row behind; the late answer of design 1.2, given as of an instant before the start, both behind and ahead of the clock of that instant. `track_ms` is 0 and `side_ms` is true during a hold.
  - Followed (guards): 3,001 ms and 10 s back, then on again at the start; a read forward after a hold; a skip forward into the third track.
  - Hold ended by: a lift (the resume asks for the true place), an eject, a runout, and a pause made in Spotify, also one read after the title moved on by the clock (at 190 s, so the first track is shown).
  - Done when: the held cases fail by showing the earlier track, `fell_back` fails to compile, and the guards are recorded as such.
- [x] 1.6 GREEN: the hold (design 1.3)
  - Files: `crates/elepe-core/src/turntable/clock.rs`, `crates/elepe-core/src/turntable/machine.rs`.
  - A read of the side playing that names a track earlier than `shown` keeps `shown` unless `fell_back(drift)`. A drift of zero or more is kept too: a late answer can be ahead of the clock of its own instant and still be before the start. The clock is corrected as today. No timer.
  - Commands: `cargo test -p elepe-core turntable`, then RUST GATES.
  - Done when: they pass. Commit 1.5 and 1.6 as `feat(core): hold the track shown through a small correction`.
- [x] 1.7 `docs(sdd): record the gates of PR 1`
  - Files: `openspec/changes/track-title-pace/apply-progress.md`, `openspec/changes/track-title-pace/tasks.md`.
  - Commands: FULL GATES and the line count.
  - Done when: all pass and the count is recorded.
- [x] 1.8 USER: approve push and PR 1, then merge. Merged as #162.

## Phase 2: Driver (PR 2)

- [x] 2.1 Guard first: the reads of a side do not move
  - Files: `src-tauri/src/runtime/tests/track.rs`, `src-tauri/src/runtime/tests.rs` (an album built from milliseconds).
  - The same 22 minutes as one track and as six (240,000, 173,137, 0, 500,000, 386,863 and 20,000 ms), put on with `load_long`. `polls()` must be equal, instant by instant, with a player that stops and one that sticks, and with answers of 0 s and 3 s. The first start falls on a read, at 240 s.
  - Commands: `cargo test -p elepe runtime`, then RUST GATES.
  - Done when: it passes BEFORE any change of the driver, recorded in `apply-progress.md`, and is committed as `test(shell): pin the reads of a side`.
- [x] 2.2 RED: the title moves on by the clock
  - Files: `src-tauri/src/runtime/tests/track.rs`, `src-tauri/src/runtime/tests/sim.rs` (`fall_behind`).
  - The state arrives at the start, with no request at that instant.
  - A slow read under way: the title moves on in time and the late answer, 1 s behind, sends no old title.
  - Tracks of 59.5 s and 90.5 s: the read at 60 s finds the player 1 s behind and the title stays; 10 s behind, it goes back and then on again.
  - Reads suspended by the quota: the title goes on through every track. Reads that fail: the same (added to the design's plan for the spec's MUST).
  - A sleep over two starts (first and third track sent); a sleep with a start in between is still noticed.
  - Stale landing reads past a start: nothing until the check gives up, then one state.
  - Needle up over a start: no state. One start makes one wake, counted by the reads of the wall clock.
  - Commands: `cargo test -p elepe runtime`.
  - Done when: every test that needs the timer fails, and each guard is named in `apply-progress.md`.
- [x] 2.3 GREEN: the timer (design 2.1, 2.2)
  - Files: `src-tauri/src/runtime/driver.rs`, `src-tauri/src/runtime/mod.rs` (docs).
  - `wait` adds `next_track_at` beside the deadline, outside the reads held by the taken slot. `on_timer` gets one branch, after the deadline and before the check for a read under way, that only calls `announce`. No `settle`, `poll` or `execute`, no new field, and the sleep detection is unchanged.
  - Commands: `cargo test -p elepe runtime`, then RUST GATES.
  - Done when: 2.2 passes, 2.1 is still green and unedited, and the older runtime tests pass unedited. Commit 2.2 and 2.3 as `feat(shell): move the title on when the track ends`.
- [x] 2.4 `test(turntable): pin one announcement per change of track`
  - Files: `ui/src/features/turntable/TurntableContainer.test.tsx`.
  - Two states with a different track, then one with the same: the title and "Now playing" change once, in the same element; the third changes no live region; the focus stays. A guard: there is no UI code to write.
  - Commands: `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`.
  - Done when: they pass.
- [x] 2.5 `docs: note that the title moves on with the track`
  - Files: `CHANGELOG.md`, under "Also fixed" of 1.1.0, the approved line: "When a song ends and the next one starts, the display shows the new title right away. It could take up to 10 seconds."
  - Commands: `cargo fmt --all --check`.
  - Done when: committed.
- [x] 2.6 `docs(sdd): record the gates of PR 2`
  - Files: `openspec/changes/track-title-pace/apply-progress.md`, `openspec/changes/track-title-pace/tasks.md`.
  - Commands: FULL GATES and the line count.
  - Done when: all pass and the count is recorded.
- [x] 2.7 USER (approved 2026-12-24): the live check of design section 6, best before PR 2 merges.
  - Copy: the design says the development copy, but it is not signed in. Best a release copy, built from the PR branch or from `main`, only with the maintainer's word; it opens the real shelf. It plays audio for about 6 minutes, crossfade off.
  - Steps: put on a record with short tracks and cue the second one. Drop the needle, lift about 15 seconds before the track ends (not closer), then resume. The title changes once, within about 2 s of the music, and does not go back for 30 s. The next change does the same with Elepé behind another window. Then go back in Spotify to the middle of the track before and click on Elepé: the old title returns at once.
  - Done when: the maintainer records the result.
- [x] 2.8 USER: approve push and PR 2, then merge. Merged as #163.

## Phase 3: Close

- [x] 3.1 Run FULL GATES and `cargo build --workspace` on merged `main`; run sdd-verify on all 21 scenarios and the success criteria. Files: `openspec/changes/track-title-pace/verify-report.md`. Done when the results are recorded, with 2.7 pending if it is.
- [ ] 3.2 Run sdd-archive for `openspec/changes/track-title-pace/`, merging the deltas into `openspec/specs/`. Done when archived.
- [ ] 3.3 USER: approve push, PR and merge of the verify and archive record. Any release build is asked for separately.

## Spec coverage

| # | Scenario | Tasks | Automated test |
|---|---|---|---|
| | **turntable-playback** | | |
| 1 | A boundary with no read | 1.1, 1.2, 2.2, 2.3 | Core and driver |
| 2 | The reads of a whole side are unchanged | 2.1, 2.3 | Driver |
| 3 | A reading 1 s behind does not bring the old track back | 1.5, 1.6, 2.2 | Core and driver |
| 4 | A step back of exactly 3 s is held | 1.5, 1.6 | Core |
| 5 | A step back of more than 3 s is followed | 1.5, 1.6 | Core |
| 6 | A reading 10 s behind is followed | 1.5, 1.6, 2.2 | Core and driver |
| 7 | A skip forward made in Spotify | 1.2, 1.5 | Core |
| 8 | A lift ends the hold | 1.5, 1.6 | Core |
| 9 | The needle is up over a boundary | 1.1, 2.2 | Core and driver |
| 10 | A sleep over two boundaries | 1.1, 1.3, 1.4, 2.2 | Core and driver |
| 11 | A track with no length is never shown | 1.1, 1.2 | Core |
| 12 | A boundary during a landing check | 1.1, 1.2, 2.2 | Core and driver |
| 13 | A landing check that sends the side again | 1.1, 1.2 | Core |
| 14 | Reads suspended by the quota | 2.2, 2.3 | Driver |
| 15 | The last track | 1.1, 1.2 | Core; the runout by existing tests |
| 16 | A pause made in Spotify that has not been read | 1.5, 1.6 | Core |
| | **app-shell** | | |
| 17 | The title moves on at a boundary | 2.2, 2.3, 2.4 | Driver and UI, apart; live in 2.7 |
| 18 | A screen reader hears a change of track once | 2.2, 2.4 | Partly: the text changes once. No test with a screen reader |
| 19 | A small correction announces nothing | 1.5, 2.2, 2.4 | Partly: core, driver and UI, apart |
| 20 | A seek back is announced once | 1.5, 2.2, 2.4 | Partly, as above |
| 21 | Tracks passed during a sleep are not announced | 1.3, 2.2, 2.4 | Partly, as above |

Without an automated test: how a screen reader reads the change of text (18 to 21), and the sentence of the app-shell requirement about a notice taking the rows, which has no scenario and relies on existing UI code.

## Success criteria of the proposal

| Criterion | Tasks |
|---|---|
| The new track is sent at the boundary, with no request | 2.2, 2.3 |
| The reads of a whole side are as before | 2.1 |
| Up to 3 s back never shows the old title; more does | 1.5, 1.6 |
| Each change of track is announced once | 2.4 |
| Runout, history, landing, sleep and fader tests pass unedited | every gate task |
| The live check passes | 2.7 |
| All checks of `CLAUDE.md` pass | 1.7, 2.6, 3.1 |
