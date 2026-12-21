# Proposal: Let a side's last track end naturally so Spotify lists it

## Intent

Every side's last track is missing from Spotify's recently-played list, and so from the History panel's play list, which imports it. The cause is Elepé's own runout: it pauses the last track 1.5 s (observed live: about 3 s) before its end (`RUNOUT_MARGIN_MS`, `crates/elepe-core/src/turntable/clock.rs:12,187`), and a track paused before its end is never listed (exploration, Engram `elepe/spotify/recently-played-behaviour`).

The live probes of 2026-12-19 (`exploration.md`, "Live probe results") are decisive:

- A last track left to end by itself is listed within 30 s, with `played_at` at its end (runs 2 and 4).
- No foreign item played after the side's URIs, and no 204 was seen after the end. The margin's original reason (an unverified autoplay leak) did not appear.
- The end of a side reads in one of two shapes, and today's `clock::read` handles neither:
  - **(a) Clean stop** (crossfade off, and a one-track side with crossfade on): about 0.7 s after progress freezes, the player reports `is_playing=false`, progress 0, with the item back on the side's FIRST track. Today that reads as `Paused` on an earlier track, so the needle would go up instead of a runout, and the side would be logged as not played through.
  - **(b) Stuck end** (crossfade on, multi-track side): the player stays "playing" the last track with progress frozen about 1 s before its end, for minutes, and never reports a stop. Only a pause clears it. The last track is not listed in this shape whatever Elepé does.
- The freeze about 1 s before the end happens in both shapes, so frozen progress near the end is how Spotify reports the tail, not a sign of crossfade.

Success means: with crossfade off, the side's last track is listed by Spotify and imported into the History panel; in both shapes Elepé reaches runout within a few seconds of the side's end, the side counts as played through, and the deck is never left "playing" a finished side.

## Scope

### In Scope

- Remove the runout margin: Elepé MUST NOT pause the last track of a side while it is on the side, playing and not past the side's end.
- Decide the runout from Elepé's own clock (the estimate has reached the side's end), using the snapshot only as a guard, for both end shapes (a) and (b).
- Keep the clock from being pulled back by the frozen progress the player reports in the last seconds of the side.
- Take "played through" (`completed` in `run_out`, `crates/elepe-core/src/turntable/machine.rs:478`) from the clock at the runout, not from the reported progress, which is 0 after a clean stop.
- Detect the stuck end (b) and pause it after a bounded grace past the side's end.
- Read a 204 or a null item at the side's end as a runout, not as "no device".
- Make a listener's pause on the last track, before the end, a pause (needle up), as it already is on every other track.
- Keep the "Spotify continues" path (an item not on the side while playing) pausing at the first poll that sees it, with no grace.
- Update the tests that pin the margin, and add tests for both end shapes, the 204 and null item at the end, real pauses on the first and last track, and seeks.
- Spec deltas: MODIFIED "Runout" and "Clock" in `turntable-playback`.
- A short note on crossfade in `docs/development.md` and an entry in `docs/v2-ideas.md` (Decision 1).
- Live checks: an orchestrator run of the real driver (`side --driver --play`, needs the maintainer's OK), and a maintainer check in the app (USER).

### Out of Scope

- Elepé writing its own plays (`PlaySource::Elepe`, exploration option 2). Not needed now that a natural end is listed.
- Any UI, IPC or schema change, including a crossfade hint on the deck (Decision 1 sends it to `docs/v2-ideas.md`).
- Reading or changing Spotify settings (the Web API exposes neither crossfade nor Automix).
- A near-zero margin with a tail poll (exploration option 4). Moot: no leak was seen.
- Appending any URI after the side's last track to force a listing under crossfade. It breaks "Play a side" (exactly the side's URIs) and would let another track sound.
- Changes to the recently-played poller, its 15 min cadence, or the listening-history spec.

## Decisions for the maintainer

**Resolved 2026-12-19:** the maintainer approved all ten decisions as recommended: 1A, 2A, 3A, 4A, 5A, 6 (confirm), 7A, 8 (none), 9A, 10 (both live checks).

Each decision has a recommended option. Approve them one by one; the spec and design phases follow the approved ones.

### Decision 1: listeners with crossfade on

With crossfade on, a multi-track side ends stuck (b). Elepé pauses it, but Spotify will not list that last track. Evidence adds one fact the brief did not have: Elepé cannot read the setting, but it CAN observe the stuck end itself, so a hint could be shown only after a stuck end, not to everyone.

- **1A (recommended): accept and document.** No UI change. Elepé writes one info line to its log when it pauses a stuck end. `docs/development.md` notes that with crossfade on the last track of a side is not listed, and that a record does not crossfade either. `docs/v2-ideas.md` records the targeted hint (shown only after Elepé observed a stuck end) as an idea for a later version, for example with the 1.1 Spotify setup guide, which can say it once.
- 1B: a targeted hint on the display after a stuck end, in brand vocabulary. Needs new text, a new field over IPC, a mockup and art approval, and adds about 100 to 150 lines. Outside a tight v1 scope.
- 1C: a generic, always-shown hint. Rejected: it nags listeners whose setting is already off, and Elepé cannot know.

### Decision 2: when Elepé decides the runout and pauses a stuck player

Probe facts: progress freezes about 1 s before the end (0.9 to 1.0 s), a clean stop arrives about 0.7 s after the freeze begins (so around the computed end), and a pause lands in 0.3 to 0.5 s. A stuck player is silent (run 1 showed a Spotify error), so a longer grace costs no sound, only a little deck latency; a shorter grace risks cutting a track whose progress report merely lags.

- **2A (recommended):**
  - The **tail** is the last 2 s of the side. A reading on the last track inside the tail that does not move the clock forward (frozen, or the 200 ms dip seen in run 4) MUST NOT pull the clock back. Readings outside the tail correct the clock as today, so a seek back is still followed.
  - A player that is not playing while the clock is in the tail or past the end is a runout at once (shape a). Before the tail it is a pause.
  - The **grace** is 1.5 s past the side's end. If the player still reports the last track "playing" with progress inside the tail when the clock reaches end + 1.5 s, it is a stuck end (shape b): runout and pause. The forced check (`FINAL_CHECK_DELAY`, today 750 ms) moves to end + 1.5 s; the 1 s polls of the tail still catch a clean stop sooner.
  - That is about 2.5 s after the freeze begins, more than three times the 0.7 s seen, and the deck shows runout about 2 s after the end at worst.
- 2B: grace 0.75 s (keep today's forced check). Faster deck, but only about 1 s of headroom over the observed clean stop, with one probe of evidence.
- 2C: grace 3 s. Safest for audio, slower runout on screen, no evidence it is needed.

All values are flagged tunable in the design, like the landing timings.

### Decision 3: a pause after a clean stop

- **3A (recommended): skip it.** When the snapshot that decides the runout shows the player not playing (clean stop, null item, or 204), no pause is sent. A pause is sent only when the player still reports playing (stuck end, or an item not on the side). Reasons: the runs that were listed did not need it; whether a pause after a natural end affects listing is unverified; one request fewer; a pause on a 204 would fail with "no active device". The existing rule that re-pauses in runout when a later poll sees the player playing (`machine.rs:211-215`) still covers a late restart.
- 3B: always pause (harmless, 403 mapped to Ok). Simpler code, but it keeps an unverified interaction with listing and sends a request to a device that may be gone.

### Decision 4: a listener who pauses

- **4A (recommended):** a pause before the tail is a pause on any track, including the last: the needle goes up and the side can resume with its run intact. Today a pause on the last track is a runout logged as not completed (`RunoutCause::LastTrackStopped`), which also contradicts "Heard in full" ("Pausing and resuming at the same place MUST NOT disqualify a side"). A pause on track 1 near the start reads as a pause, not as shape (a), because the clock is not in the tail. A pause inside the last 2 s of the side cannot be told apart from the end and counts as the runout, played through.
- 4B: keep a pause on the last track as a runout (completed=false). Keeps today's quirk and needs its own special case once the margin is gone.

### Decision 5: a 204 or a null item at the end

- **5A (recommended):** with the clock in the tail or past the end, a 204 or a snapshot with no item is a runout (played through, no pause, no fault). Before the tail, unchanged: a 204 lifts the needle with "no device" (`machine.rs:346-349`) and a null item while playing is an item not on the side. Not seen live, but today it would lose the side's runout and its listen.
- 5B: leave it as today. A closed or switched device right at the end would show a "no device" fault instead of the runout.

### Decision 6: seeks

No new behavior is proposed; confirm. A seek back is followed by the clock (outside the tail it corrects as today). A seek forward beyond the drift tolerance still marks the run skipped (`machine.rs:356-358`) and then reaches runout by the clock, not played through for "Heard in full". A seek into the tail behaves like the natural end.

### Decision 7: spec impact

- **7A (recommended):** MODIFIED "Runout" and MODIFIED "Clock" in `openspec/specs/turntable-playback/spec.md`; no change to `listening-history`.
  - "Runout": the last track MUST be left to play to its end, with no pause while it plays on the side before the side's end; the runout is decided by the clock with the snapshot as a guard; playback MUST be stopped at runout, with a pause only when the player has not stopped by itself; an item not on the side is still paused at once. Scenarios: "Side ends" kept and reworded; "Spotify continues" kept; new: "The last track plays to its end", "A clean stop on the side's first track is the runout and is played through", "A player stuck at the end is paused after the grace", "A listener's pause on the last track lifts the needle", "A pause near the start is not a runout", "No player at the end is the runout, not a fault".
  - "Clock": add that frozen progress in the last seconds of the side MUST NOT hold the clock back, with one scenario.
  - "The side still stops by itself after a correction" (in "The needle lands where it was dropped") still reads true ("playback is paused and runout is signalled"); left as is unless the spec phase finds a contradiction.
  - "Heard in full" needs no text change; Decision 4A makes the code match it.

### Decision 8: one-way doors

None. Confirmed against the code: `RunoutCause`, `RUNOUT_MARGIN_MS` and `FINAL_CHECK_DELAY` are used only inside `elepe-core` (no IPC binding, no ts-rs export); no migration, no stored data, no UI text, no Spotify request shape changes. Reverting the change restores today's behavior exactly.

### Decision 9: size and delivery

Forecast, authored lines (additions plus deletions): core `clock.rs` and `machine.rs` about 80 to 130; core tests (clock tests, properties, scenarios, the fake device gaining both end shapes) about 120 to 180; runtime tests (`side.rs`, `landing.rs`, `sim.rs`) about 40 to 80; the `side` example and docs about 20 to 30. Total about 260 to 420: **400-line budget risk Medium**.

- **9A (recommended): one PR.** If `sdd-tasks` forecasts over 400, the autonomous split is: slice 1 adds the clock tail rule and the new runout readings (shapes a and b, 204, Decision 4) while the margin is still in place, so behavior barely changes; slice 2 removes the margin and updates the tests that pin it. Splitting by end shape is not autonomous: dropping the margin without the stuck-end rule leaves a crossfade-on deck "playing" forever.

### Decision 10: live verification

- **Orchestrator live check (needs the maintainer's OK, plays real audio):** `cargo run -p elepe --example side -- <ALBUM> --driver --from-track <last> --play` on a short last track, once with crossfade off (expect a clean stop, runout with no pause call, played through) and once with crossfade on (expect the stuck end paused about 1.5 s after the end). Then read recently-played: the crossfade-off run lists the track. The example's wording "checks the runout pause" is updated to accept a runout with no pause.
- **USER task (maintainer, last task):** in the app, play a real side to its end with crossfade off; the deck reaches runout within a few seconds and the last track appears in the History panel after the next import (restart or 15 min). Repeat with crossfade on; the deck reaches runout and is not left playing. Also pause from Spotify on the last track mid-track: the needle goes up and the side resumes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `turntable-playback`: "Runout" (no pause before the last track ends; clock-decided runout with both end shapes, stuck-end grace, no pause after a clean stop, 204 or null item at the end, a real pause on the last track is a pause) and "Clock" (frozen tail progress does not hold the clock back).

## Approach

Exploration option 1, confirmed by the probes. All logic stays in the pure core (`elepe-core`), behind the existing `PlaybackSnapshot` port; the shell and adapters do not change.

1. `clock.rs`: remove `RUNOUT_MARGIN_MS` and `RunoutCause::LastTrackEnding`. `read` gains the clock's view of the side's end: whether the estimate is in the tail or past the end + grace. The verdict becomes:
   - an item not on the side while playing: runout, pause (unchanged, any time);
   - not playing (any on-side item, no item) with the clock in the tail or past the end: runout, no pause;
   - still playing the last track with progress in the tail and the clock past end + grace: stuck runout, pause;
   - not playing before the tail: pause, on any track;
   - otherwise playing.
2. Clock correction: on the last track inside the tail, a reading that would move the clock back is not applied. Elsewhere the clock corrects as today.
3. `machine.rs`: `on_snapshot` decides the runout before it re-anchors the clock, so the progress 0 of a clean stop never resets the needle. `run_out` takes `completed` from the clock's estimate (capped at the side's length) and emits `Effect::Pause` only for a runout that needs it. A snapshot of None in the tail is a runout, not `Fault::NoDevice`. `tick_after` schedules the forced check at end + grace. The stuck end writes an info line to the log.
4. Tests first (strict TDD): the fake device in `crates/elepe-core/src/turntable/tests.rs` learns both end shapes and a 204 at the end; the runtime sim learns the same; tests that pin the 1.5 s window are rewritten to the new rule.
5. Docs: crossfade note in `docs/development.md` ("Turntable (plays audio)"), hint idea in `docs/v2-ideas.md`.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `crates/elepe-core/src/turntable/clock.rs` | Modified | Margin removed; tail and grace; new verdicts in `read`; tail-aware correction |
| `crates/elepe-core/src/turntable/machine.rs` | Modified | `on_snapshot` order, None at the end, `run_out` completion from the clock and conditional pause, `tick_after` at end + grace |
| `crates/elepe-core/src/turntable/mod.rs` | Modified | Re-export of `RunoutCause` follows its variants |
| `crates/elepe-core/src/turntable/clock/tests.rs`, `clock/properties.rs` | Modified | Margin tests replaced by tail, grace and shape tests |
| `crates/elepe-core/src/turntable/tests.rs`, `tests/scenarios.rs` | Modified | Fake device end shapes; scenarios for both shapes, pauses and seeks |
| `src-tauri/src/runtime/tests/side.rs`, `landing.rs`, `sim.rs` | Modified | Pause window assertions moved to the new rule; sim end shapes |
| `src-tauri/examples/side.rs` | Modified | Driver mode accepts a runout with no pause call |
| `openspec/specs/turntable-playback/spec.md` | Modified (delta) | "Runout" and "Clock" |
| `docs/development.md`, `docs/v2-ideas.md` | Modified | Crossfade note; targeted hint idea |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Spotify changes how a side ends (a third shape, or a 204) | Low | Decision 5 covers a 204 and a null item; any unknown on-side shape still reaches runout by the forced check at end + grace; the live checks re-test both known shapes |
| A clean stop arrives later than the grace and is paused as stuck | Low | 2.5 s after the freeze vs 0.7 s observed; the pause then lands on a finished track; values flagged tunable |
| The clock lags the audio (buffering in the tail) and a stuck pause cuts the last second | Low | Only inside the last 2 s and only after end + 1.5 s; seen nowhere in the probes |
| Autoplay or a queued track starts after a clean stop, with no pause sent | Low | Never seen (no Autoplay toggle in this desktop version); the runout state still pauses any later playing poll (every 30 s), as today |
| The evidence is four runs on one machine with one album | Medium | Both live checks at the end (orchestrator driver run and USER check) on a different album before archive |
| Crossfade-on listeners still lose the last track from history | Certain for them | Decision 1: documented, logged, hint idea kept for a later version |
| Size near the 400-line budget | Medium | Decision 9: one PR, with an autonomous two-slice split if the task forecast goes over |

## Rollback Plan

Revert the change's commits on `main`. No migration, stored data, IPC binding or UI text is involved, so the revert restores the 1.5 s margin and today's runout exactly; plays already imported from Spotify stay, as they are real plays. If only the stuck-end grace misbehaves, its value is one constant in `clock.rs`.

## Dependencies

- None external. The probe evidence is recorded in `exploration.md`.
- The live checks need the maintainer's OK, the Spotify desktop app, and the maintainer switching crossfade off and on.

## Success Criteria

- [ ] No pause is sent while the last track plays on the side before the side's end (tests pin it; the driver check's call log shows it).
- [ ] Shape (a): a stop on the side's first track at progress 0, after the end, is a runout, played through, with no pause sent.
- [ ] Shape (b): a last track stuck "playing" in the tail is paused once the clock passes end + grace, and the side is played through.
- [ ] An item not on the side while playing is still paused at the first poll that sees it.
- [ ] A 204 or null item at the end is a runout with no fault; before the tail it behaves as today.
- [ ] A listener's pause before the tail, on the first or the last track, lifts the needle and the side can resume played through.
- [ ] `cargo test --workspace`, `pnpm -C ui test`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint` and `pnpm -C ui typecheck` pass.
- [ ] Live, crossfade off: the side's last track is in Spotify's recently-played and in the History panel after the next import.
- [ ] Live, crossfade on: the deck reaches runout within about 2 s of the end and is never left playing.
