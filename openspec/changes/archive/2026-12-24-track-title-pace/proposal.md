# Proposal: The title moves on when the track does (track-title-pace)

Claims marked [V] were read in the code or the specs. Claims marked [A] are assumptions or arithmetic. Nothing was built, run or sent to Spotify for this proposal.

Short names: `core/` is `crates/elepe-core/src/turntable/`, `runtime/` is `src-tauri/src/runtime/`, `ui/` is `ui/src/features/turntable/`.

## Intent

**Problem.** When one track of a side ends and the next starts, the display goes on showing the old title. The maintainer saw it last 15 to 25 seconds in real use on 2026-12-23.

**Cause.**

- The title is `snapshot.track`, an index that Rust works out when it sends a state (`ui/TurntableView.tsx`, `recordFor`) [V].
- The driver sends a state after a command, a read of the player, a deadline or a sleep. Reaching the end of a track is none of these (`runtime/driver.rs`, `announce`) [V].
- Reads are up to 30 s apart since `player-read-pace`, where 1.0.0 had 10 s (`core/clock.rs`, `MAX_POLL`) [V]. The fault was already there, up to 10 s long.
- When the quota pause suspends reads for an hour, the title can stay still for the rest of the side [V, from the code].

The core already knows better. It has the start of every track and a running clock, and `Turntable::position(now)` gives the right track at any moment (`core/machine.rs`) [V]. Nobody is told.

**Why now.** The 30 s pace ships in 1.1.0, which is not released yet.

**Success.** The title moves on when the track ends by Elepé's own clock, with no more requests. The next read corrects it if the listener skipped or sought in Spotify.

## What lags today

| Place | Source | Today |
|---|---|---|
| Display, row 1 (title) | `snapshot.track` | **Lags** [V] |
| Screen reader, "Now playing: ..." (`ui/PlayingView.tsx`) | `snapshot.track` | **Lags** [V] |
| Back of the sleeve, marked track | `snapshot.track` | Does not lag: it cannot be open while a side plays, and a lift sends a fresh state [V] |
| Counter on the plate, its spoken text, progress bar | Side position, moved on by the UI every second | Follows a clock [V] |
| Needle and arm | Side position, every frame | Follows a clock [V] |
| Drop/Lift key, keys of the strip, heading, Flip | Phase and side, not the track | Not affected [V] |
| Rings, label, platter motion | Side and phase | Not affected [V] |
| Where a lift resumes | The core's clock | Not affected [V] |
| History of sides | Events of the side, never the track | Not affected [V] |
| Runout | The core's clock and the forced read | Not affected [V] |

So two places lag, and both read the same field.

## Scope

### In Scope

- The title and the "Now playing" announcement move on at each track boundary, by the core's clock.
- A small correction from a read does not make them go back and forth.
- Tests with the fake clock, spec changes and one line in `CHANGELOG.md`.

### Out of Scope

- The number and pace of reads.
- Showing a skip, a seek or a pause made in Spotify sooner. It may take up to 30 s, or a moment on focus, as approved in `player-read-pace`.
- A start that Spotify puts on the wrong track twice and that Elepé accepts. The title then shows the requested track until the next read [V].
- Setting the clock from the landing read. It could make the title more exact after a drop (see "How exact it is"), but it touches skips and the count of heard sides.

## Options

| | A. The driver sends a state at the boundary (recommended) | B. The UI works out the track from its own clock |
|---|---|---|
| Source of truth | Rust, as today | Two: Rust's index and the UI's |
| Places to change | Core and driver. No UI, IPC or binding change | Title and announcement, each with the same rule |
| Computer sleep | The driver already moves the clock on and sends a state [V] | The page's clock may not count the sleep [A] |
| Frozen or stopped clock | No boundary ahead, so nothing is sent | Works, from the phase |
| Start of a side (settle and landing) | The core knows a landing is pending and can wait | The UI is not told, so it could move on during a correction |
| Zero-length tracks | `locate` already steps over them [V] | The rule has to be written again |
| Track lengths not loaded in the UI | Works: the core always has the side it was pressed with [V]. The display says "track N" as today | Does not work until they arrive |
| Back and forth | One rule, in the core, tested with a fake clock | The UI cannot tell a correction from a seek without more rules |
| Window hidden or minimised | Not affected | Page timers may slow down [A] |
| Cost | One more timer in the driver, one state per track | Fewer lines, no Rust change |

**Recommendation: A.** The core owns the clock, the track lengths, the landing and the corrections, so the rule has one home. The UI already takes any state the driver sends and needs no change.

Also rejected: one extra read at each boundary, or a faster pace. Both add requests.

## Approach

**Core.** It says when the next track of a playing side begins, and which track is shown. There is no such instant while the needle is up, on the last track, or while a landing is pending. All of it is pure and takes time as an argument.

**Driver.** One more timer, which behaves like this:

- It fires at the boundary, also while a read is under way, since it needs no read.
- It only sends a state. It does not plan reads again, so the next read and the forced read at the end keep their instants.
- It compares with the last track sent. Several boundaries passed at once, or a boundary already told by a read, make one state or none.

**Cases.**

| Case | Result |
|---|---|
| Sleep of more than about a minute | The state sent on waking already carries the track by the clock. The read that follows corrects it |
| Shorter sleep that the clock did not count | The title is late by that much until the next read, like the counter |
| Boundary during a landing check (a resume close to the end of a track) | Nothing is sent until the check is over, 2 s after the request returned at most in the usual case. Then the title catches up |
| Zero-length track | Never shown. The next track with a length is |
| End of the last track | No boundary. The runout decides, as today |
| Reads failing, refused or suspended | The title goes on by the clock |

"Lengths not known" does not exist in the core: a side is laid out from its tracks' lengths, and a missing one could only be a zero [V]. If a listed length is wrong, the title is wrong by that difference until the next read.

### Going back and forth

Elepé's clock starts when the needle goes down, before the request returns. Live requests took 1.2 to 1.7 s (recorded in the turntable-playback spec), and neither their return nor the landing read moves the clock [V]. So Elepé can be 1 to 2 s ahead until the first read, up to 30 s later [A]. A read just after a boundary may then still report the old track near its end. Today that would pull the clock back over the boundary, and option A alone would show new, old, new.

**What the listener should see:** the new title stays.

- When a read moves the clock back over a boundary by no more than `DRIFT_TOLERANCE_MS` (3 s), the title already shown is kept until the clock reaches that boundary again.
- When it moves back by more, it is a seek or a skip back, and the title follows at once.
- The clock itself is corrected exactly as today. Only the track shown is held. The counter may step back a second or so, as today.
- The hold ends with a lift, a runout or any other command, so a resume goes to the true place.

`DRIFT_TOLERANCE_MS` is today the size above which a jump forward counts as a skip. Using the same size backwards gives one meaning to "too small to be the listener". The cost: a listener who seeks back less than 3 s over a boundary sees the new title for up to 3 s too long.

**Crossfade.** The next track starts before the old one ends, so Spotify should be ahead of Elepé's clock, not behind [A]. The title is then late by up to the length of the crossfade, until a read corrects it. There is no back and forth. A read more than 3 s ahead already counts as a skip today [V], and this change neither fixes nor worsens that. Elepé cannot read the crossfade setting.

### How exact it is

The title follows Elepé's clock, not Spotify's sound. Before the first read after a drop it may move on 1 to 2 s early [A]. After a read the difference should be under a second [A].

## What must not change

- The number and the pace of requests: 30 s at most, closer near the end, one forced read 1.5 s after the end, at most 52 reads for a quiet 22 minute side.
- Runout detection, the 5 minute watch and the owed pause.
- What counts as heard or skipped, and the history.
- The order of tracks, and that nothing plays on open.
- Motion. A state with the same phase, record and side starts no transition [V].
- The fader. The extra state repeats the last polled level, which the fader ignores (volume control spec).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `turntable-playback`: a requirement next to "Clock" for the track shown. It moves on at the boundary by the clock and without a read, is held for a correction of up to 3 s, follows a larger one, and waits for a pending landing. "Clock" keeps its pace and its rule that every reading outside the tail corrects the clock.
- `app-shell`: "Observable states" says that, while a side plays, the first row and the "Now playing" announcement name the track by the side's clock, and that each change of track is announced once.

## Affected Areas

| Area | Impact | Lines [A] |
|---|---|---|
| `core/machine.rs` | Modified: next boundary, track shown, hold | 40-60 |
| `core/tests/` | New tests and one property | 110-140 |
| `runtime/driver.rs` | Modified: the timer | 20-35 |
| `runtime/tests/` | New tests | 80-110 |
| `ui/` tests | One test: a new state changes the title and announces it once | 15-25 |
| `CHANGELOG.md` | One line | 1-2 |

About 270 to 370 authored lines, outside `openspec/`. It fits one PR, near the 400 budget. If it grows past that, the split is the core first, which changes nothing visible, and then the driver.

No database, preference, permission, IPC or binding change.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| The new timer moves a read | Low | It never plans reads. A test compares the instants of every read of a side with today's |
| The title names a track that is not sounding, because the listener paused or sought in Spotify | Medium | Lasts until the next read, 30 s at most when reads work. The counter and the needle already behave so (decision 2) |
| The clock is more than 3 s ahead after a very slow start, so the title still flips once | Low | The next read settles it. The live check looks for it |
| The timer fires again and again at one boundary | Low | It compares with the last track sent. Test with the clock exactly on a boundary |
| A shorter wait in the loop upsets the detection of a sleep | Low | Lateness is measured against the planned wait. The sleep tests run with a boundary in between |
| Conflict with `local-log`, which also edits the driver | Low | Small change in its own branch. Rebase before the PR |

## Checks

**Tests, written first, with the fake clock and the simulated player:**

- The title moves on at the boundary, with no read at that instant.
- Same reads at the same instants as before, for a whole side of several tracks.
- A read 1 s behind just after a boundary does not bring the old title back. One 10 s behind does.
- Skip forward in Spotify: the next read moves the title.
- Needle up over a boundary: nothing is sent.
- A sleep over two boundaries, a zero-length track, a boundary during a landing check, a slow read under way, reads suspended by the quota.
- Property: with no reads, the track shown is always the one at the clock's position.

**One live check, by the maintainer.** It plays audio on the maintainer's Spotify. Drop the needle on a side and listen across two boundaries, the first of them less than 30 s after a drop (lift and resume close to the end of a track). The title changes once each time, within about 2 s of the music, and never goes back.

## Rollback Plan

Revert the PR. Nothing is stored and no contract changes, so the title goes back to moving at the next read. After 1.1.0 is out, a rollback is a new release.

## Dependencies

- None in code. The live check needs the maintainer.

## Changelog line (1.1.0, under "Also fixed", proposed)

> - When a song ends and the next one starts, the display shows the new title right away. It could take up to 10 seconds.

## Corrections made by the design

- The size is 430 to 550 lines, so there are two PRs, not one.
- The core remembers the track shown, not the driver.
- After a landing check the title does not always "catch up": when the check sends the side again, the requested track is right and stays.

## Decisions for the maintainer

**All three approved by the maintainer on 2026-12-23, as recommended**, with one change to the changelog line: it says 10 seconds, the delay of 1.0.0, because 30 was never released.

1. **Does the title stay on the new track when Spotify reports the old one for a moment?** Recommended: yes, for differences of up to 3 s. The alternative is to follow every read exactly, and see the title flip now and then.
2. **Is it fine that the title moves on by the clock when the music was paused or moved in Spotify and Elepé has not read it yet?** Recommended: yes. The needle and the counter already do it, and a read or a focus corrects it. A screen reader may hear a title that has not started. Avoiding it needs more requests.
3. **Does this go into 1.1.0, with the changelog line above?** Recommended: yes, because 1.1.0 is the version that would take the fault from 10 s to 30 s.

## Success Criteria

- [ ] In tests, the state with the new track is sent when the clock reaches the boundary, with no request.
- [ ] The reads of a whole side are the same, at the same instants, as before the change.
- [ ] A correction of up to 3 s back over a boundary never shows the old title again. A larger one does.
- [ ] Each change of track is announced once to a screen reader.
- [ ] Runout, history, landing, sleep and fader tests pass without edits.
- [ ] The maintainer's live check passes.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
