# Design: Let a side's last track end naturally so Spotify lists it

## Technical Approach

All decisions live in the pure core (`crates/elepe-core/src/turntable/`), behind the existing `PlaybackSnapshot` port. The adapters, the IPC layer and the UI do not change. The driver gains one log arm.

The change follows the proposal (all ten decisions approved as recommended) and the spec delta in `specs/turntable-playback/spec.md`:

1. `clock::read` becomes the single pure verdict function for every poll, including a 204 (no player). It decides from the clock the turntable held **before** the snapshot, so a clean stop's progress 0 never moves the needle before the verdict is taken.
2. The runout margin (`RUNOUT_MARGIN_MS`) disappears. A playing last track on the side is never a runout before the side's end.
3. Two new bounds, both tunable constants in `clock.rs`: the **tail** (last 2 s of the side) and the **grace** (1.5 s past the side's end).
4. `Turntable::on_snapshot` keeps its shape: decide, then re-anchor. Every reading now carries the position the clock must take, which for a runout comes from the clock and for a frozen tail reading is the clock itself.
5. A runout sends `Effect::Pause` only when the snapshot that decided it says the player is playing (Decision 3A, generalised).
6. A stuck end is logged through a new log-only effect, `Effect::StuckAtEnd`, executed by the driver as one `info!` line (Decision 1A).
7. The forced check moves to the instant the clock reaches the side's end plus the grace.

Delivery is three stacked slices (see "Delivery and size"), because the honest forecast is well over the 400-line budget.

## The rules

### Bounds

| Name | Value | Meaning |
|---|---|---|
| `RUNOUT_TAIL_MS` | 2,000 | The last 2 s of the side. A stop here is the end; a reading here on the last track never pulls the clock back. Probe: progress freezes 0.9 to 1.0 s before the end, and dips about 200 ms (run 4). |
| `RUNOUT_GRACE_MS` | 1,500 | How long past the side's end a player still "playing" the tail is given before it is a stuck end. Probe: the clean stop arrives about 0.7 s after the freeze, so the stuck verdict comes about 2.5 s after the freeze, more than three times the observed stop. |
| `FINAL_CHECK_DELAY` | = grace (1.5 s) | The forced check: when the clock reaches end + grace. Today 750 ms. |
| `DRIFT_TOLERANCE_MS` | 3,000 (unchanged) | Forward jumps beyond it mark a skip; "played through" is within it of the end. |

### The verdict position

`at = max(estimated, measured)`, where `estimated` is the clock before the snapshot and `measured` is the snapshot's position on the side (track start + progress) when its item is on the side; otherwise `at = estimated`. It is the clock as the snapshot would correct it forward: forward corrections are always applied, backward ones are what the tail rule filters. `in tail` means `at >= length - RUNOUT_TAIL_MS` (past the end included).

### Verdict table (`clock::read`)

Rows are evaluated top to bottom; the first match wins. `end(cause)` is `Reading::Runout { cause, side_ms: min(at, length) }`.

| # | Snapshot | Condition | Reading | Pause sent by the machine |
|---|---|---|---|---|
| 1 | none (204) | in tail | `end(Ended)` | no (not playing) |
| 2 | none (204) | before the tail | `NoPlayer` (needle up, `Fault::NoDevice`, as today) | no |
| 3 | item not on the side, or no item | playing | `end(OffSide)` | yes, at any time, no grace |
| 4 | item not on the side, or no item | not playing, in tail | `end(Ended)` | no |
| 5 | item not on the side, or no item | not playing, before the tail | `end(OffSide)` (as today) | no (3A) |
| 6 | on the side | not playing, in tail | `end(Ended)` (clean stop, shape a, also on the first track at 0) | no |
| 7 | on the side | not playing, before the tail | `Paused { side_ms: measured }`, on any track including the last (4A) | no |
| 8 | on the side, last track, `measured` in tail | playing, `at >= length + RUNOUT_GRACE_MS` | `end(Stuck)` (shape b) | yes |
| 9 | on the side, last track, `measured` in tail | playing, `measured < estimated` | `Playing { side_ms: estimated }` (tail hold: frozen or dipping progress does not pull the clock back) | no |
| 10 | on the side | playing, anything else | `Playing { side_ms: measured }` (as today; a seek back outside the tail is followed) | no |

Consequences, each pinned by a test:

- A playing last track on the side is a runout only through row 8, which needs `at >= length + 1.5 s`. So no pause is ever sent while the last track plays on the side before the side's end.
- A seek forward beyond the drift tolerance still marks the run skipped (the machine compares the reading's position with `estimated`, as today), and the side still reaches runout by the clock (Decision 6).
- A seek into the tail behaves like the natural end (rows 6, 8, 9 apply as they would at the real end).
- A blank side (length 0) is all tail. Blank sides are never played (`Record::playable` refuses them); a playing read of one is still `OffSide` (row 3).

### `Turntable::on_snapshot` ordering

```text
1. settle window and landing hold guards                       (unchanged)
2. backoff_until = None                                         (unchanged)
3. layout of the side                                           (was after the 204 check)
4. estimated = clock.position_ms(now)                           the clock BEFORE this snapshot
5. reading   = read(layout, estimated, snapshot.as_ref())       THE DECISION, taken first
6. NoPlayer  -> stop the clock, needle up, Fault::NoDevice, return
7. side_ms   = reading.side_ms()
   if jumped_forward(drift_ms(side_ms, estimated)) { skipped = true }
8. fault = None
9. clock.correct(side_ms, now)                                  never the 0 of a clean stop:
                                                                a runout's side_ms comes from `at`,
                                                                a held tail reading's is `estimated`
10. Playing  -> tick_after
    Paused   -> as today (landing None, clock stop, NeedleUp)
    Runout   -> run_out(side, side_ms, cause, playing = snapshot.is_some_and(|s| s.is_playing), now)
```

### `run_out`

```text
completed = side_ms + DRIFT_TOLERANCE_MS >= length              formula unchanged; side_ms is now the
                                                                verdict position, not the reported progress
landing = None; clock.stop(now); state = Runout
effects = [Pause]            only if `playing`
        + [StuckAtEnd{side}] only if cause == Stuck
        + LogSide(completed) + maybe LogAlbumComplete            (unchanged)
```

The existing rule "in Runout, a later poll that sees the player playing re-sends Pause" (`machine.rs:211-215`) is untouched and now also covers a late restart after a clean stop with no pause sent.

### `tick_after`

`at = clock.expected_end(length + RUNOUT_GRACE_MS, now)`: the instant the clock reaches end + grace. Before the end this equals today's `expected_end(length) + delay`, with the delay now 1.5 s. Past the end it no longer drifts later on every held reading (today's form would reschedule to `now + delay` each time). Under the quota suspension, this single forced check resolves both end shapes on its own.

### Latency at the end (worst cases)

| Shape | When Elepé reaches runout | Pause |
|---|---|---|
| (a) clean stop | the first poll after the stop (1 s polls in the tail), or the forced check at end + 1.5 s | none |
| (b) stuck end | exactly at end + 1.5 s (the forced check), plus the pause round trip (0.3 to 0.5 s observed) | one |
| 204 or no item at the end | the next poll | none |
| other content (never seen live) | the first poll that sees it, at most about 1 s after the end | one |

## Architecture Decisions

### Decision: One pure verdict function decides every poll, the 204 included

**Choice**: `read(layout, estimated_ms, snapshot: Option<&PlaybackSnapshot>) -> Reading`, with a new `Reading::NoPlayer` for a 204 before the tail. The machine only dispatches.
**Alternatives considered**: keep `read(&PlaybackSnapshot)` and add a tail check for `None` in `on_snapshot`; add a second function `read_absent`.
**Rationale**: the runout rules are one table (above). Keeping them in one pure function lets one table-driven test file pin all of it, and keeps `machine.rs` from growing a second, partial copy of the tail logic. The churn is mechanical (`Some(&snapshot)` at the existing call sites in `clock/tests.rs`).

### Decision: Decide from the clock as the snapshot would correct it forward

**Choice**: the verdict position is `max(estimated, measured on the side)`.
**Alternatives considered**: the estimate alone; the measured position alone.
**Rationale**: the measured position alone is exactly today's bug (a clean stop reports the first track at 0, so the side reads as paused at its start). The estimate alone fails when the player is legitimately ahead of the clock, for example a stop reported on the last track at its very end while the clock lags by a second or two: that would lift the needle instead of reaching runout. Forward corrections are already always applied, so taking the maximum is the clock's own rule, applied before the decision instead of after it.

### Decision: The tail hold lives in `read`

**Choice**: on the last track, a playing reading whose measured position is in the tail and behind the clock reads as `Playing { side_ms: estimated }`. `SideClock::correct` is unchanged.
**Alternatives considered**: a new `SideClock::correct_forward`, called by the machine when it knows it is in the tail; a counter of frozen polls.
**Rationale**: `read` already has the layout, the track and the estimate, so the rule is one row of the table and testable without a machine. `Reading::Playing.side_ms` is redefined as "the position the clock takes", which is what the machine already does with it. A frozen-poll counter would add state to the machine and depend on poll cadence.

### Decision: A runout pauses exactly when the player says it is playing

**Choice**: `run_out` emits `Effect::Pause` if and only if the deciding snapshot exists and has `is_playing`. This covers the stuck end and an item not on the side while playing; it skips a clean stop, a 204, no item while stopped, and a paused foreign item.
**Alternatives considered**: a per-cause "needs pause" flag; always pause (Decision 3B, rejected by the maintainer).
**Rationale**: it is the same rule the Runout state already applies to later polls, so one sentence describes Elepé's pausing at and after a runout. A pause on a 204 would fail with "no active device"; a pause after a natural end has an unverified effect on listing. The property test states it directly ("a runout pauses exactly when the player plays").

### Decision: Stuck end by the clock, with the forced check at end + grace

**Choice**: row 8 of the table, and `tick_after` targeting `expected_end(length + RUNOUT_GRACE_MS)`.
**Alternatives considered**: keep the forced check at end + 750 ms (Decision 2B, rejected); count frozen polls; compare successive progress values.
**Rationale**: the clock is the one signal that keeps moving in shape (b). Targeting the instant the clock reaches end + grace makes the check land exactly when row 8 becomes true, so a single forced read settles the stuck end even while adaptive polling is suspended for quota.

### Decision: Reshape `RunoutCause`

**Choice**: `Ended`, `Stuck`, `OffSide`. `LastTrackStopped` goes in slice 2 (Decision 4A makes it a pause); `LastTrackEnding` goes with the margin in slice 3.
**Alternatives considered**: keep the old variants and add new ones.
**Rationale**: the cause is used only inside `elepe-core` (re-exported from `turntable/mod.rs`, no ts-rs export, no IPC, no stored data), so reshaping it is a two-way door. `Ended` covers every stop-at-the-end shape, which the machine treats the same way.

### Decision: The stuck-end log line travels as a log-only effect

**Choice**: `Effect::StuckAtEnd { side: char }`, emitted after `Pause` in a stuck runout, executed by the driver as `info!(side = %side, "the player did not stop at the end of the side; paused it (is crossfade on?)")`.
**Alternatives considered**: `tracing` inside `elepe-core` (the core has no logging or I/O dependency, and should not gain one); `Effect::Pause { reason }` (touches every pause site and test).
**Rationale**: the same pattern as `Effect::Mislanded` ("for the log only"). `Effect` is internal to the core and the driver (no serde, no ts-rs), so a new variant is a two-way door. The only exhaustive matches are `driver.rs::execute` and the test rig's `apply`.

### Decision: "Played through" from the verdict position, formula unchanged

**Choice**: `completed = side_ms + DRIFT_TOLERANCE_MS >= length`, where `side_ms` is now `min(at, length)`.
**Alternatives considered**: a separate completion computed from `estimated` in `run_out`.
**Rationale**: with the reading carrying the clock-derived position, the existing formula is already correct for every shape (clean stop, stuck end, 204, item not on the side), and a stop reported ahead of a lagging clock still counts.

### Decision: The test doubles model the observed end shapes

**Choice**: the core scripted `Device` (`turntable/tests.rs`) and the runtime `SimPlayer` (`runtime/tests/sim.rs`) learn the observed shapes. Both freeze the last track's reported progress 1 s before its end, then:
- **stops** (the default; crossfade off): not playing, item back on the queue's first track, progress 0;
- **sticks** (crossfade on, several tracks): keeps reporting the last track playing at the frozen progress until paused;
- **vanishes**: no player (`None`) from the end;
- **continues** (kept, never seen live): other content plays.

The core `Device` replaces `pub stop_at_end: bool` with `pub end: End` (`Stops`, `Sticks`, `Vanishes`, `Continues`), records `pub paused_at: Vec<Duration>`, and gains `read(now) -> Option<PlaybackSnapshot>` used by `Rig::poll` (the existing `snapshot(now)` stays for the tests that call it). The sim gains `set_stuck_end()` and `set_gone_at_end()`; `set_autoplay()` stays; its default becomes the clean stop, replacing today's "stopped on the last track at its full length", which was never observed.
**Alternatives considered**: keep today's doubles and test the shapes only at the `read` level.
**Rationale**: the freeze is what would expose a clock pulled back in the tail (the deck would never reach runout in the stuck shape and `run_while_playing` would panic), so whole-side scenarios against faithful doubles are the real guard. Making the clean stop the default means every existing runout test runs against what Spotify actually does with crossfade off.

### Decision: Three stacked slices

**Choice**: see "Delivery and size". Slice 1 teaches the doubles (behavior-neutral), slice 2 adds the new readings while the margin is still in place (Decision 9A's slice 1), slice 3 removes the margin (9A's slice 2).
**Alternatives considered**: one PR (9A's default); 9A's two slices.
**Rationale**: the forecast is about 850 to 1,100 authored lines, so one PR is out. With 9A's two slices, the second would be about 650 lines, because the doubles and every per-shape scenario arrive with the margin removal. Pulling the doubles ahead keeps every slice close to the budget and keeps strict TDD honest: in slice 3 the per-shape expectations flip from "paused before the end" to "no pause" or "paused at end + 1.5 s", so they are observed RED first. This needs the maintainer's approval (see Open Questions).

## Data Flow

```text
  driver.poll()                         (unchanged)
     | playback.state() -> Option<PlaybackSnapshot>
     v
  Turntable::observe(Snapshot(opt), at)
     |
     v
  on_snapshot:
     estimated = clock.position_ms(at) ---------------------------+
     reading   = clock::read(layout, estimated, opt) <-- decision |
     |                                                            |
     +-- NoPlayer ------> NeedleUp + Fault::NoDevice              |
     +-- skip check: drift(reading.side_ms, estimated) <----------+
     +-- clock.correct(reading.side_ms)   (never the stop's 0)
     |
     +-- Playing ------> [ScheduleTick at clock reaching end + grace]
     +-- Paused -------> NeedleUp
     +-- Runout -------> [Pause if playing] [StuckAtEnd if Stuck] LogSide [LogAlbumComplete]
                              |                  |
                              v                  v
                        driver: pause()     driver: info! line
```

## File Changes

| File | Action | Slice | Description |
|---|---|---|---|
| `crates/elepe-core/src/turntable/clock.rs` | Modify | 2, 3 | S2: `RUNOUT_TAIL_MS`, `RUNOUT_GRACE_MS`; `RunoutCause` gains `Ended`, `Stuck`, loses `LastTrackStopped`; `Reading::NoPlayer`; `Reading::side_ms() -> Option<u64>`; `read` takes `Option<&PlaybackSnapshot>` and follows the table, with the margin branch kept after row 8. S3: remove `RUNOUT_MARGIN_MS`, `LastTrackEnding` and the margin branch; `FINAL_CHECK_DELAY` becomes `Duration::from_millis(RUNOUT_GRACE_MS)`. |
| `crates/elepe-core/src/turntable/machine.rs` | Modify | 2, 3 | S2: `on_snapshot` ordering above; `run_out(side, side_ms, cause, playing, now)` with the conditional `Pause` and `StuckAtEnd`. S3: `tick_after` targets `expected_end(length + RUNOUT_GRACE_MS)`. |
| `crates/elepe-core/src/turntable/types.rs` | Modify | 2 | `Effect::StuckAtEnd { side: char }`, log only. |
| `crates/elepe-core/src/turntable/mod.rs` | Modify | 2, 3 | Module docs: the "Runout" paragraph, the transition table rows ("side over" emits `Pause` only when the player still plays, and maybe `StuckAtEnd`; "paused in Spotify" on any track before the tail); the "Time" paragraph (forced check at end + grace). The re-export line is unchanged. |
| `src-tauri/src/runtime/driver.rs` | Modify | 2 | `Effect::StuckAtEnd` arm: one `info!` line. |
| `src-tauri/src/runtime/mod.rs` | Modify | 3 | Module docs: forced check 1.5 s after the expected end; a runout pauses only a player that still plays; the stuck-end log line. |
| `crates/elepe-core/src/turntable/tests.rs` | Modify | 1, 2 | S1: `End` shapes with the 1 s freeze, `read(now)`, `paused_at`, a unit test of the device itself. S2: `StuckAtEnd` in `Rig::apply`'s no-op arm. |
| `crates/elepe-core/src/turntable/clock/tests.rs` | Modify | 2, 3 | See Testing Strategy. |
| `crates/elepe-core/src/turntable/clock/properties.rs` | Modify | 2, 3 | See Testing Strategy. |
| `crates/elepe-core/src/turntable/tests/observation.rs` | Modify | 2, 3 | See Testing Strategy. |
| `crates/elepe-core/src/turntable/tests/scenarios.rs` | Modify | 1, 2, 3 | See Testing Strategy. |
| `crates/elepe-core/src/turntable/tests/properties.rs` | Modify | 1, 2, 3 | See Testing Strategy. |
| `crates/elepe-core/src/turntable/tests/commands.rs` | Modify | 3 | Forced check `+ 750 ms` to `+ 1_500 ms` (lines 171-173, 527-529). |
| `crates/elepe-core/src/turntable/tests/landing.rs` | Modify | 3 | Forced check `+ ms(750)` to `+ ms(1_500)` (line 54). |
| `src-tauri/src/runtime/tests/sim.rs` | Modify | 1 | End shapes: default clean stop with freeze, `set_stuck_end`, `set_gone_at_end`; a unit test of the shapes. |
| `src-tauri/src/runtime/tests/side.rs` | Modify | 3 | See Testing Strategy. |
| `src-tauri/src/runtime/tests/landing.rs` | Modify | 3 | See Testing Strategy. |
| `src-tauri/src/runtime/tests/polling.rs` | Modify | 3 | See Testing Strategy. |
| `src-tauri/examples/side.rs` | Modify | 3 | Driver mode: wording ("checks the runout", "nothing played after the runout"); count the pause calls the driver made and print whether the player stopped by itself or was paused; print the runout's delay after the expected end; after the watch, one `GET me/player/recently-played` (via `SpotifyRecentPlays::recently_played(Some(drop time))`) printing whether the side's last track is listed, yes or no with relative seconds, never names or URIs. The yes/no lookup is a pure helper with a unit test. |
| `docs/development.md` | Modify | 3 | "Turntable (plays audio)": the `--driver` bullet (runout, pause only when needed, the listing check); a crossfade note (below). |
| `docs/v2-ideas.md` | Modify | 3 | New section "A hint after a stuck end" (below). |

Nothing is created or deleted. No change to `crates/elepe-spotify`, `crates/elepe-store`, `src-tauri/src/commands`, `ui/`, the schema, or any generated file.

### Docs text (for the apply phase, to adjust in place)

`docs/development.md`, a new bullet in "Turntable (plays audio)":

> **Crossfade.** Spotify ends a side in one of two ways. With "Crossfade songs" off, the player stops by itself after the last track (it reports the side's first track, paused at 0:00); Elepé reaches the runout without sending a pause, and Spotify lists the last track in recently played, so it reaches the History panel. With crossfade on, a side of more than one track does not stop: the player keeps reporting the last track as playing, frozen about a second before its end. Elepé pauses it 1.5 s after the side's end and writes one info line to its log, and Spotify then leaves that last track out of recently played. The Web API exposes neither setting, so Elepé cannot read it. A record does not crossfade either.

`docs/v2-ideas.md`, a new section:

> ## A hint after a stuck end
>
> - With Spotify's crossfade on, a side of more than one track does not stop by itself. Elepé pauses it, but Spotify then leaves the side's last track out of recently played, so it is missing from the History panel.
> - Elepé cannot read the setting, but it does see the stuck end. A hint could appear only after one, once, in the deck's own words (for example on the display at runout), suggesting turning crossfade off: a record does not crossfade either.
> - It fits with "Spotify Developer setup inside Settings" above, which could say it once up front.
> - Needs new display text, a field over IPC, a mockup and art approval.

## Interfaces / Contracts

All internal to `elepe-core` and the shell's driver. Nothing here is exported to the UI.

```rust
// crates/elepe-core/src/turntable/clock.rs (after slice 3)

/// The last stretch of a side. A stop here is the end of the side, and a
/// reading of the last track here that would pull the clock back is how the
/// player reports its tail, not a seek.
pub const RUNOUT_TAIL_MS: u64 = 2_000;
/// How long past the end of a side a player that still reports the last track
/// playing, inside the tail, is given before it counts as stuck and is paused.
pub const RUNOUT_GRACE_MS: u64 = 1_500;
/// The forced check comes when the clock reaches the side's end plus the grace.
pub const FINAL_CHECK_DELAY: Duration = Duration::from_millis(RUNOUT_GRACE_MS);

/// Why the side is over.
pub enum RunoutCause {
    /// The player stopped by itself (or is gone, or on nothing) at the end.
    Ended,
    /// The player kept "playing" the tail of the last track past the grace.
    Stuck,
    /// The player is playing an item that is not on the side, or is on one
    /// before the tail.
    OffSide,
}

pub enum Reading {
    /// Still on the side and playing; `side_ms` is where the clock goes.
    Playing { side_ms: u64 },
    /// Paused before the tail, on any track; `side_ms` is where it stopped.
    Paused { side_ms: u64 },
    /// The side is over; `side_ms` is the verdict position, capped at the side.
    Runout { cause: RunoutCause, side_ms: u64 },
    /// No player, before the tail.
    NoPlayer,
}

impl Reading {
    /// The position the clock takes, or `None` without a player.
    pub const fn side_ms(self) -> Option<u64>;
}

/// Interprets a poll against the side being played. `estimated_ms` is the
/// clock just before the snapshot; the verdict is taken from it (raised to a
/// position the snapshot measures ahead of it on the side), never from a
/// progress that went back.
pub fn read(layout: &SideLayout, estimated_ms: u64, snapshot: Option<&PlaybackSnapshot>) -> Reading;
```

```rust
// crates/elepe-core/src/turntable/types.rs
pub enum Effect {
    // ...
    /// The player kept "playing" the end of the side past the grace and was
    /// asked to pause (Spotify does this with crossfade on). For the log only.
    StuckAtEnd {
        /// The side's letter.
        side: char,
    },
}
```

Slice 2 carries `RunoutCause::LastTrackEnding` and `RUNOUT_MARGIN_MS` as today, with the margin branch evaluated after row 8 and before row 9, and keeps `FINAL_CHECK_DELAY` at 750 ms and `tick_after` as today.

## Testing Strategy

Strict TDD per slice: every behavior change below is observed RED before the code that makes it GREEN. Runner: `cargo test --workspace && pnpm -C ui test`; closure checks: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `pnpm -C ui typecheck`.

### Slice 1: the scripted players learn the end shapes (behavior-neutral)

| File | Test | Kind |
|---|---|---|
| `turntable/tests.rs` | new `the_scripted_device_ends_a_side_in_each_observed_shape`: around the end, each `End` freezes at length - 1 s, then stops on the first track at 0 / stays playing frozen / reads `None` / plays other content | new (RED: no `End`) |
| `tests/scenarios.rs` | `a_side_that_ends_is_paused_and_waits`: loop over the four `End` shapes instead of `stop_at_end`; still one pause, before the end, played through (today's margin behavior, flipped in slice 3) | modified |
| `tests/properties.rs` | `a_listen_without_skips_logs_every_side_and_the_album_exactly_once`: `end in` the four shapes instead of `stop_at_end in any::<bool>()`; still one pause per side | modified |
| `runtime/tests/sim.rs` | new `the_sim_ends_a_side_in_each_observed_shape` (clean stop by default, stuck, gone, autoplay) | new (RED) |
| runtime tests | no expectation changes: the margin still pauses every shape before the end | none |

### Slice 2: the new readings, margin still in place

`clock/tests.rs`:
- New `the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half`.
- New `a_clean_stop_on_the_first_track_in_the_tail_is_the_end`: estimate 618,000 and 621,000, `snapshot(false, 0, 0)` gives `Runout { Ended, 618_000 / 620_000 }` (RED: today `Paused`).
- New `a_stop_before_the_tail_is_a_pause_on_any_track`: replaces `stopping_on_the_last_track_is_a_runout`; estimate 480,000, last track paused at 100,000 gives `Paused { 480_000 }`; the boundary 617,999 with `snapshot(false, 0, 0)` gives `Paused { 0 }` (RED).
- New `a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end`: estimate 617,000, `snapshot(false, 2, 239_000)` gives `Runout { Ended, 619_000 }`.
- New `no_player_is_the_end_in_the_tail_and_a_missing_device_before_it`: `None` at 617,999 gives `NoPlayer`; at 618,000 `Runout { Ended, 618_000 }`; at 700,000 `Runout { Ended, 620_000 }` (RED).
- New `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back`: with progress below the margin in this slice (measured 618,200 against estimate 618,400 gives `Playing { 618_400 }`; a reading ahead corrects forward) (RED).
- New `a_reading_behind_the_clock_outside_the_tail_is_followed`: estimate 619,000, measured 617,000 gives `Playing { 617_000 }` (guard).
- New `a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over`: frozen at 618,200 playing, estimate 621,499 gives `Playing`, 621,500 gives `Runout { Stuck, 620_000 }` (RED).
- New `no_item_while_playing_is_off_side_at_any_time`.
- Modified `another_item_means_the_side_ran_out`: the third case (no item, not playing, estimate 620,000) becomes `Ended`; the two playing cases stay `OffSide`.
- Modified: every `read(..., &snapshot)` call becomes `read(..., Some(&snapshot))`; `stopping_before_the_last_track_is_only_a_pause` and `a_repeated_uri_...` otherwise unchanged.

`clock/properties.rs`:
- Modified `an_item_that_is_not_on_the_side_is_always_a_runout`: the cause is `OffSide` when playing or before the tail, `Ended` otherwise; `side_ms <= length` stays.
- New `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through`: any snapshot not playing (any track, any progress, foreign, no item) or `None`, estimate in the tail, gives `Runout { Ended, side_ms }` with `side_ms + DRIFT_TOLERANCE_MS >= length` (RED).
- New `before_the_tail_a_stop_on_the_side_is_a_pause`: any on-side track not playing, `at` before the tail, gives `Paused` (RED for the last track).
- New `a_tail_reading_never_pulls_the_clock_back`: last track playing, measured in the tail; the result is never `Playing { side_ms < estimated }` (the margin's runout is allowed in this slice) (RED).
- `playing_before_the_last_track_never_ends_the_side`: unchanged apart from `Some(&snapshot)`.

`tests/observation.rs`:
- Rewritten `stopping_on_the_last_track_after_a_jump_is_a_runout_that_was_skipped_into` into `a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip`: effects `[]`, `NeedleUp`, the resume plays from track 1 at 100,000, eject logs `unfinished(true)` (RED, 4A).
- New `a_clean_stop_at_the_end_is_played_through_without_a_pause`: at 20 min + 200 ms, `snap(0, 0, false)` gives `[LogSide(A, completed)]`, `Runout`, no `Pause` (RED).
- New `no_player_at_the_end_is_the_runout_not_a_fault`: at 20 min - 1 s, `None` gives `[LogSide(A, completed)]`, `Runout`, fault `None` (RED).
- New `an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause` (RED, 3A).
- New `a_stuck_end_is_paused_and_logged`: clock at 20 min + 1.5 s, last track playing frozen inside the tail (below the margin in this slice) gives `[Pause, StuckAtEnd { side: 'A' }, LogSide(A, completed)]` (RED).
- Modified `pausing_in_the_player_lifts_the_needle_where_it_stopped`: add the near-start case, `snap(0, 0, false)` at 5 s gives `NeedleUp` at 0, not a runout.
- `a_missing_device_lifts_the_needle_and_says_so`, `another_item_mid_side_ends_the_listen_unfinished` and `snapshots_right_after_starting_are_ignored_while_the_player_settles`: unchanged (guards).

`tests/scenarios.rs`:
- New `a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through`: drop, play into the last track, `device.pause(now)`, poll gives `NeedleUp`; resume; run to the end; the log is `[A, completed, not skipped]` (RED: today a runout logged not completed).

`tests/properties.rs`:
- Modified `the_rules_hold_whatever_happens`: "runout must pause" becomes "a runout pauses exactly when the snapshot says the player plays" (RED: today a stopped player at a runout is paused).

### Slice 3: the margin goes

`clock/tests.rs`:
- Replaced `the_last_track_ends_the_side_within_the_margin` with `the_last_track_playing_to_its_end_is_never_a_runout`: estimate 618,000, `snapshot(true, 2, 238_500)` gives `Playing { 618_500 }`; frozen at 239,000 with estimate 619,500 gives `Playing { 619_500 }` (RED).
- Extended `a_frozen_reading_in_the_tail_does_not_pull_the_clock_back` and `a_player_stuck_in_the_tail_...` to the observed values: frozen 1 s before the end, and the 200 ms dip (RED).
- Replaced `the_forced_check_comes_after_the_side_should_have_ended` with `the_forced_check_comes_when_the_grace_runs_out`: `FINAL_CHECK_DELAY == Duration::from_millis(RUNOUT_GRACE_MS)` and 1.5 s (RED).

`clock/properties.rs`:
- Replaced `the_last_track_near_its_end_is_always_a_runout` with `the_last_track_playing_on_the_side_before_its_end_is_never_a_runout`: any layout, estimate before the end, last track playing with any progress up to its length, gives `Playing` (RED: the margin). This is the property behind "no pause while the last track plays".

`tests/observation.rs`:
- Modified `a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip`: `+ 750` becomes `+ 1_500` (RED).
- New `a_stuck_end_is_held_until_the_grace_and_then_paused`: from 20 min - 1 s, the frozen reading (1 s before the end, playing) is held, the position never goes back, each reading schedules the tick at 20 min + 1.5 s, and the reading at that instant gives `[Pause, StuckAtEnd, LogSide(completed)]` (RED).

`tests/scenarios.rs`:
- Rewritten `a_side_that_ends_is_paused_and_waits` into `a_side_that_ends_reaches_runout_whatever_shape_the_end_takes`: for each `End`, `Runout`, played through, and pauses `Stops 0, Sticks 1, Vanishes 0, Continues 1`; noticed no later than end + `FINAL_CHECK_DELAY`; the device is not playing afterwards (RED).
- New `the_last_track_is_never_paused_before_the_side_ends`: for each shape, every `device.paused_at` is at or after the side's end (RED: the margin pauses 1.5 s early).
- New `a_stuck_end_is_paused_when_the_grace_runs_out`: `Sticks`, exactly one pause at 20 min + 1.5 s (RED).
- New `a_seek_into_the_tail_ends_like_the_natural_end`: `jump_to` the last track 1.5 s before its end at 5 min; `Runout`, no pause with `Stops`, logged completed and skipped (RED).
- New `a_seek_back_on_the_last_track_is_followed_to_the_later_end`: runout no earlier than the later end (guard).
- `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `if_the_player_starts_up_again_during_runout_it_is_paused_again`, `polling_is_slow_far_from_the_end_and_quick_near_it`: unchanged, now run against the clean stop (guards).

`tests/properties.rs`:
- Modified `a_listen_without_skips_logs_every_side_and_the_album_exactly_once`: pauses equal the number of sides for `Sticks` and `Continues`, zero for `Stops` and `Vanishes` (RED).

`tests/commands.rs`, `tests/landing.rs`: forced check `750` to `1_500` (RED).

`runtime/tests/side.rs`:
- Rewritten `a_side_runs_out_pauses_once_and_waits` into `a_side_runs_out_by_itself_with_no_pause_and_waits`: still playing at end - 2.001 s, `Runout` by end + 1.5 s, `pauses()` empty, listen completed (RED).
- Modified `after_the_runout_nothing_plays_until_the_flip`: `pauses()` empty instead of one (RED).
- New `a_stuck_end_is_paused_when_the_grace_runs_out`: `set_stuck_end()`, `pauses() == [end + 1.5 s]`, `Runout`, completed, not playing (RED).
- New `no_player_at_the_end_is_the_runout_not_a_fault`: `set_gone_at_end()`, `Runout`, fault `None`, `pauses()` empty, completed (RED).
- New `spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it`: `set_autoplay()`, one pause at or after the end and no later than end + 1 s; other content served at most once, by the poll that triggered the pause (RED).

`runtime/tests/landing.rs`:
- Modified `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard`: drop `set_autoplay()` (other content is covered in `side.rs` and `faults.rs`); `pauses()` empty, `Runout` by end + 1.5 s, nothing foreign served, fault `None` (RED).

`runtime/tests/polling.rs`:
- Modified `the_quota_pause_still_lets_the_end_of_the_side_be_checked`: polls `[300 ms, 10 s, 121.5 s, 151.5 s, 181.5 s]`, `pauses()` empty (RED).
- Modified `polling_is_lazy_far_from_the_end_and_tightens_near_it`: the bound becomes the side's end (20 min) instead of `pauses()[0]`, which no longer exists.

`runtime/tests/faults.rs`: `a_failed_pause_at_the_runout_is_reported_and_retried_within_a_second` (autoplay) and `a_spotify_that_jumps_to_other_content_is_paused` stay as they are (guards).

`src-tauri/examples/side.rs`: a unit test for the recently-played lookup helper (listed with relative seconds, not listed, an earlier play of the same track ignored); the existing `verdict` and `describe` tests stay.

### Not unit-tested

The driver's `info!` line for `StuckAtEnd` (no log capture in the runtime tests; the arm is one line, and the stuck path is covered through the effect in core and the pause in the runtime sim). Spotify's real behavior: covered by the live checks.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification, or process-integration boundary. The `side` example gains one read-only Web API call (`GET me/player/recently-played`) with the scope the app already holds, and prints no names or URIs.

## Migration / Rollout

No migration required. No one-way door, confirmed against the code:

- No schema or stored data change (`plays`, `album_listens`, `side_listens` untouched; `SideListen` keeps its shape).
- No IPC binding or ts-rs export: `Reading`, `RunoutCause`, `Effect` and the constants are internal to `elepe-core` and the driver; `TurntableView` and `Phase` are unchanged.
- No UI text or art.
- No Spotify request shape change: the same `play`, `pause` and `state` requests; only fewer pauses.
- Reverting the slices restores today's runout exactly. Plays that Spotify lists in the meantime are real plays and stay.

### Live checks (after slice 3, before archive)

1. **Orchestrator live check (needs the maintainer's OK; plays real audio on the maintainer's Spotify).** On an album other than *Deltron 3030*, with a multi-track side whose last tracks are short, and Spotify's other settings as in the probes:
   - **Crossfade off**: `cargo run -p elepe --example side -- <ALBUM> --driver --from-track <last> --play`. Expect the polls to show the progress freeze about 1 s before the end, then the player not playing on side track 1 at 0.0 s; state `runout` within about 1 s of the expected end; no `PAUSE requested` line before the tool's own final pause; `side A listened: completed=true`; the summary "the player stopped by itself; no pause was sent"; and the recently-played check reporting the side's last track listed.
   - **Crossfade on**: the same command. The probes reached the stuck end only when the last track followed another track (runs 1 and 3), and a lone track stopped cleanly (run 2), so a start on the last track may also stop cleanly. If it does, repeat with `--from-track <last - 1>`. Expect the stuck end: polls frozen about 1 s before the end with `playing=true`, one `PAUSE requested` about 1.5 s after the expected end, `runout`, `completed=true`, and the last track not listed (known, documented).
2. **USER check (maintainer, last task).** In the app, play a real side to its end with crossfade off: the deck reaches runout within a few seconds of the end and the last track appears in the History panel after the next import (restart, or 15 min). Repeat with crossfade on: the deck reaches runout and is not left playing. Pause from Spotify mid-way through the last track: the needle goes up and the side resumes and still counts as played through.

## Delivery and size

Authored lines (additions plus deletions), stacked to `main` (the cached chain strategy):

| Slice | Content | Forecast |
|---|---|---|
| 1. `test(turntable)`: scripted players learn the observed end shapes | core `Device` shapes and its test; sim shapes and its test; the shape loops in one scenario and one property | about 170 to 220 |
| 2. `feat(turntable)`: decide the runout from the clock, margin still in place | `clock.rs`, `machine.rs`, `types.rs`, `mod.rs` docs, the driver arm; clock tests, clock properties, observation tests, one scenario, one property | about 350 to 420 |
| 3. `feat(turntable)`: let the last track end by itself | margin removal, forced check, `tick_after`; the tests that pin the margin (core and runtime); new per-shape scenarios and runtime tests; runtime docs; the example; `docs/development.md`, `docs/v2-ideas.md` | about 380 to 470 |
| Total | | about 900 to 1,100 |

The proposal's forecast (260 to 420) did not count the doubles, the per-shape scenarios or the runtime tests that strict TDD needs. If `sdd-tasks` finds slice 3 over the budget, its autonomous cut is: slice 3 keeps the margin removal, every test it breaks (core and runtime), the runtime docs and both docs files; a slice 4 takes the new runtime shape tests (`side.rs`) and the example's changes. Both stay green on their own, and the live checks run after the last slice. Each slice is green on its own: slice 1 changes no behavior; slice 2 changes only the listener's pause on the last track (now a pause), runouts with a stopped player (no pause), and a 204 or stop inside the tail before the margin fires; slice 3 removes the margin, which slice 2 already made safe (the stuck end is handled, so the deck is never left playing).

Guard lines for `sdd-tasks`:

- Decision needed before apply: Yes (three slices instead of the two of Decision 9A; see Open Questions)
- Chained PRs recommended: Yes
- 400-line budget risk: High

## Accepted edge cases

- A clean stop observed while the clock lags the player by more than the tail (2 s) reads as a pause at the side's start: the needle goes up on track 1. Unlikely with 1 s polls in the tail and the clock running freely through the freeze; the tail width is the tunable.
- A seek forward to the last seconds of the side that ends before the next poll (up to 10 s away), followed by a clean stop, also reads as a pause at the side's start. Today's code does the same.
- A seek back followed by a pause inside the same second, while the clock is in the tail, reads as the runout (the spec: a stop inside the tail cannot be told apart from the end).
- A player that buffers inside the last 2 s and resumes only after end + 1.5 s is paused on a nearly finished track. Not seen in the probes.

## Open Questions

**Resolved 2026-12-19:** the maintainer approved all three as recommended: three stacked slices (with the optional slice 4 cut), the spec bullet reworded to "no item while not playing" (done in the delta), and the recently-played check in the `side` example.

- [x] **Delivery (blocking before apply):** approve three stacked slices (doubles, readings with the margin, margin removal) instead of Decision 9A's two, with the optional slice 4 cut above. Recommended: yes, because the forecast is about 900 to 1,100 lines and only this split keeps each slice near 400 with every flipped expectation observed RED.
- [x] **Spec wording (blocking before apply):** the delta's Runout bullet "A player that reports no active player, or no item, while the clock is in the tail or past the side's end MUST be a runout ... with no pause request sent" also covers a player reporting **no item while playing** in the tail. This design pauses that case (it is an item not on the side while playing, the same as row 3 and the delta's own "Spotify continues" bullet, and the same rule as the Runout state). Recommended: reword the bullet to "no active player, or no item while not playing". The scenario "No item at the end is the runout" already says "not playing" and needs no change.
- [x] **Example scope (non-blocking):** the `side` example's driver mode gains the recently-played check so the orchestrator can verify the listing in the live check without the app. Recommended: keep it (about 30 lines, one read-only call, no names or URIs printed); the alternative leaves the listing to the USER check only.
