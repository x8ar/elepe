# Design: The title moves on when the track does (track-title-pace)

Claims marked [V] were read in the code, the tests or the installed sources, with file:line. Claims marked [A] are assumptions or arithmetic nobody has run. Nothing was built, run or sent to Spotify for this design.

Short names: `core/` is `crates/elepe-core/src/turntable/`, `runtime/` is `src-tauri/src/runtime/`, `ui/` is `ui/src/features/turntable/`.

## Technical approach

Option A of the proposal, with its three approved decisions. The core remembers which track is shown and says when the next one begins. The driver adds that instant to the ones it already waits for, and sends a state when it comes. The UI does not change.

```
core:   next_track_at() -----> driver: wait() --- instant reached ---> announce()
                                                                         | show_track(now)
read ->  observe(Snapshot) -> the clock is corrected                     | view() -> state -> UI
         and the track shown is kept or follows          every state ----+
```

One idea carries the design: **the track shown is a stored value, not something worked out from the clock each time.** Without it, a late answer brings the old title back (Decision 1.2).

## 1. Core

### Decision 1.1: `Position.track` becomes the track shown

`Turntable` gets one field, `shown: usize`, the index on the side of the track on display. It has a meaning only while `Playing`.

| State | `Position.track` | `Position.track_ms` | `Position.side_ms` |
|---|---|---|---|
| Playing | `shown` | `side_ms` minus the start of `shown`, never under 0 | The clock, as today |
| Any other | From `locate`, as today | As today | As today |

Everything that uses `Position`, or could seem to:

| User | What it reads | Effect |
|---|---|---|
| `snapshot_from` (`src-tauri/src/commands/turntable.rs:137-139`) | All three | The only production reader [V] |
| Resume | `locate` on the clock (`core/machine.rs:515-521`), not `Position` | None [V] |
| Cued drop | `locate` on the clock (`:490-494`) | None [V] |
| History | Only the state and the side events (`runtime/history.rs:66-79`) | None [V] |
| Back of the sleeve | `snapshot.track` (`ui/SleeveBack.tsx:127`), never open while a side plays (`ui/TurntableView.tsx:344-350`) | Gets the true track, since the needle is up [V] |
| `side` example | The state's name and the fault (`src-tauri/examples/side.rs:302-308`) | None [V] |

- **Reason.** The type is documented as "Where the needle is, for display" (`core/types.rs:281`) [V], and its one reader is the display. A second field would make every reader choose, and only one choice would ever be right.
- **`track_ms` goes with `track`.** During a hold it is 0 and `side_ms` is up to 3 s before the start of that track. So "start of the track + `track_ms` = `side_ms`" does not hold then, and the doc comment of `Position` says so. During a landing check that has crossed a start, `track_ms` can pass the track's length by a little.
- **`estimatePosition`** adds the elapsed time to both (`ui/turntableState.ts:226-233`). During a hold its `trackMs` would run up to 3 s ahead, until the next state. No production code reads `trackMs`: the counter, the progress bar and the arm use `sideMs` (`ui/plateCounter.ts:37`, `ui/PlayingView.tsx:41`, `ui/motion/motionEngine.ts:326-327`) [V].
- **Generated files.** The comments of `TurntableSnapshot` are copied into `ui/src/ipc/bindings/`. They stay as they are, so no binding changes.
- Rejected: keeping `Position` true and adding `shown_track` to the view. More to carry, and `track_ms` would go with the wrong track on the wire.

### Decision 1.2: the track shown is stored, because answers describe the past

A read is given to the core as of half its round trip ago (`runtime/driver.rs:648`, `:670`) [V]. So this can happen with a slow answer:

| Real time | Event |
|---|---|
| 57 s | A read leaves |
| 60 s | The clock reaches the start of track 2. The title moves on |
| 61 s | The answer arrives, as of 59 s: track 1, at 58.5 s |

At 59 s the clock was still in track 1. A rule that compares the clock before and after the read sees no start crossed, and shows track 1 again. With `shown` stored, the core knows that track 2 is already on display.

Rejected: letting the driver remember the last track sent, as the proposal had it. The rule for the hold needs that value, and the rule belongs in the core.

### Decision 1.3: when `shown` changes

| Event | `shown` |
|---|---|
| The side is sent: a drop, a resume, or again after a correction (`send_side`, `core/machine.rs:847`) | The track at the place the needle goes down |
| `show_track(now)`, once `next_track_at()` has come | The track at the clock, whatever number of starts it passed |
| A read of the side playing, later than `shown` | That track, at once |
| A read of the side playing, earlier than `shown`, unless the clock moved back by more than 3 s | Kept: this is the hold. It covers a late answer slightly *ahead* of the clock of its own instant |
| A read earlier than `shown`, clock moved back by **more than 3 s** | The track read, at once |
| Everything else | Not touched, and not used unless `Playing` |

"Moved back" is the drift the core already works out: the measured position minus the clock, both at the instant of the read (`core/machine.rs:584-594`) [V]. The clock is corrected exactly as today.

**The hold has no timer and no end of its own.** `next_track_at()` looks only for starts after the one of `shown`. When the clock comes back to the start of `shown` there is nothing to do.

| Case | Result |
|---|---|
| Two reads in a row behind, each by 3 s or less | Each read is judged alone, as the spec says, so the title stays |
| Then a read forward | The hold ends by itself |
| Lift, eject, a pause seen in Spotify, a runout, a failed start | The state is no longer `Playing`: `Position` is true again. A resume starts from the clock |
| Any other press while playing | Refused, and changes nothing (`core/machine.rs:252-274`) [V] |
| Sleep | The clock moves forward (`:707-713`) [V]. `shown` stays until `show_track` finds the track at the clock |
| Tail of the last track | The clock is not pulled back there (`core/clock.rs:273-278`) [V], so nothing is behind |

How long can a hold last? A read adds 3 s at most. Reads are further apart than that, except in the last 6 s of a side or when a focus read falls next to a poll [A, from `poll_interval`, `core/clock.rs:150-152`]. A player frozen for longer than 3 s between two reads is more than 3 s behind, and the title follows.

Rejected: adding up the drifts of several reads and giving up the hold past 3 s in total. It needs another field, and it would show new, old, new, which is what decision 1 of the maintainer avoids.

### Decision 1.4: when the next track begins

```rust
impl Turntable {
    /// When the track after the one shown begins, by the side's clock.
    pub fn next_track_at(&self) -> Option<Duration>;
    /// Moves the track shown on to the clock's, once `next_track_at` has come.
    pub fn show_track(&mut self, now: Duration);
}
impl SideLayout {
    /// The first start after the one of `track` that is inside the side.
    pub fn next_start_ms(&self, track: usize) -> Option<u64>;
}
/// clock.rs, next to `jumped_forward`: behind by more than the tolerance.
pub fn fell_back(drift: i64) -> bool;
```

- `next_track_at` is `clock.ends_at(next start)`, which also works for an instant already past (`core/clock.rs:127-133`) [V].
- It is `None` unless the state is `Playing`, while a landing is pending, and on the last track.
- **No spin.** `next_track_at() <= now` means the clock is at or past that start, to the millisecond: both use the same anchor (`core/clock.rs:84-91`, `:129-133`) [V]. A start belongs to its own track (`core/layout.rs:70-77`) [V]. So `show_track` always moves to a later start, and the next instant is a later one or `None`.
- **Zero-length tracks.** `next_start_ms` wants a start *greater* than the current one and *less* than the side's length. `show_track` locates the clock capped at the side's length minus 1 ms. Both together step over an empty track in the middle, at the front or at the end. Without the cap, an empty last track would appear when the side ends, as it does today [V, `core/machine.rs:141-142`].
- **Repeated tracks.** `shown` is an index, so a song that is twice on a side is no problem here. `index_of` can still pick the wrong one of two equal songs in a row, near their boundary (`core/layout.rs:79-88`) [V]. That is an older limit, which this change neither fixes nor worsens.
- `show_track` is a method and not an `Observation`: it has no effects and nothing outside was seen. `deadline()` keeps its observation because it has effects.

### Decision 1.5: a pending landing

While it is pending the requested track is shown, also in states sent for another reason. When it settles, `next_track_at()` is suddenly in the past. The driver's next turn sees it and sends one state, with no code for this case.

**The proposal is not quite right here.** It says that the title then catches up. That is so when the check gives up. If the first landing read already finds the next track, the core takes it for a wrong landing, primes the requested track and sends the side again (`core/landing.rs:116-122`, `:222-226`) [V]. Then the clock starts again in the requested track, the title is right, and the listener hears the end of that track again. This happens today with a resume in the last second or two of a track [A]. It is out of scope, and it decides where the live check lifts the needle (section 6).

## 2. Driver

### Decision 2.1: one more instant, asked for on every turn

No new field and nothing to set again. `wait()` asks the core each time, as it does with `deadline()` (`runtime/driver.rs:441`) [V]:

```rust
let track_at = self.turntable.next_track_at().map(|at| self.timer_at(at));
let next = [deadline_at, track_at, watch_at].into_iter().chain(reads)...
```

`on_timer` gets one branch, after the deadline and **before** the check for a read under way (`:399-411`):

```rust
} else if self.turntable.next_track_at().is_some_and(|at| at <= now) {
    self.announce();
}
```

`announce` becomes `&mut self` and calls `show_track(now)` before it builds the view. So a state sent for any other reason carries the right track too.

| Question | Answer |
|---|---|
| Does it plan or move a read? | No. It does not call `settle`, `poll` or `execute`. `poll_at`, `tick_at` and `check_at` are fixed instants held in fields (`:288-293`) [V]. A read due at the same instant goes out on the next turn, at once |
| Does it fire during a slow read? | Yes. Only the timers of reads are held while the slot is taken (`:435-440`) [V] |
| Can it spin? | No, by Decision 1.4. A timer that fires a hair early finds nothing due and waits again, as the deadline does today |
| After a command, a read or a sleep? | The next turn asks the core again |
| Several starts passed at once? | One state, with the track at the clock |
| A start already told by a read or a sleep? | `announce` moved `shown` on, so there is nothing left to send |
| While a press is awaited? | A drop has a landing pending and a lift has the needle up, so there is no start to miss |
| A `view()` in the instant before the timer is served? | It still names the old track. The state follows in the next turn |

### Decision 2.2: the sleep detection stays as it is

- Lateness is the time waited minus the time **planned** (`core/sleep.rs:28-32`, `runtime/driver.rs:447-450`) [V]. A shorter plan with the same delay gives the same lateness.
- The time the clock did not count is measured from the previous wake. A sleep falls whole between two wakes, so an extra wake does not split it.
- A wake at a start only makes the 30 s sleep watch begin again (`:434`) [V]. A sleep is never noticed later than before.
- After a sleep, `notice_sleep` runs first and ends in `announce` (`:489-494`) [V]. The state on waking has the right track, and the timer then finds nothing due.
- A sleep of under a minute that the clock did not count is not seen. The title is late by that much until the next read, as the proposal says.

## 3. UI: nothing to change

| Concern | Evidence |
|---|---|
| The title and the announcement change | Both come from `snapshot.track` (`ui/TurntableView.tsx:182-192`, `ui/PlayingView.tsx:28-36`) [V] |
| No motion starts | `transitionFor` looks at phase, record and side (`ui/motion/transitions.ts:82-100`). A test already pins a change of track (`transitions.test.ts:68-69`) [V] |
| A motion under way goes on | With no new transition the engine leaves its sequence alone (`ui/motion/motionEngine.ts:256-284`) [V] |
| Focus stays | It moves only when the heading's key changes, which is phase and side (`ui/TurntableView.tsx:127`, `:283-290`) [V] |
| A timed notice stays | The hint clears on the same key (`:322-324`). A notice is kept while the phase is the same (`ui/turntableState.ts:70-73`) [V] |
| The fader stays | A volume equal to the last one polled is ignored (`ui/volume/FaderContainer.tsx:98-104`) [V] |
| The title's scrolling | It starts again only when the text changes, because its key is the text (`ui/src/components/Marquee.tsx:195-196`) [V] |
| A press under way | An answer older than a pushed state is dropped, and the driver pushes again after every accepted command (`ui/turntableStore.ts:156-157`, `runtime/driver.rs:529-531`) [V] |

**Announced once.** The live region is one element whose text changes only with the track [V]. With the hold, no read brings the old text back. That a screen reader says each change of text once is [A]. Two tracks in a row with the same title are not announced twice, as today.

## 4. States sent, and the log

- At most one more state per change of track: a quiet side with 6 tracks sends 5 more, next to about 50 from its reads [A]. When a read and a start fall on the same instant there can be two states with the same track, which the UI shows as one.
- The recorder takes a state only to note when a run began, and keeps the first (`runtime/history.rs:67-71`) [V]. Nothing more is written to the database.
- **The log gets nothing new.** `announce` and `emit` write no line, except the existing warning when the window cannot be reached (`src-tauri/src/turntable_host.rs:33-35`) [V]. `note_unpaused` runs every turn but writes only on a change (`runtime/driver.rs:377-386`) [V].

## 5. File changes

| File | Action | What |
|---|---|---|
| `core/machine.rs` | Modify | `shown`, `next_track_at`, `show_track`, the rule in `on_snapshot`, `position` |
| `core/layout.rs`, `core/clock.rs` | Modify | `next_start_ms`, `fell_back` |
| `core/types.rs`, `core/mod.rs` | Modify | Docs of `Position` and of "Time" |
| `core/tests/track.rs` | Create | Core tests and the property |
| `core/tests.rs`, `core/layout/tests.rs`, `core/clock/tests.rs` | Modify | Module line, small tables |
| `runtime/driver.rs`, `runtime/mod.rs` | Modify | The instant, the branch, `announce`, docs |
| `runtime/tests/track.rs` | Create | Driver tests |
| `runtime/tests.rs`, `runtime/tests/sim.rs` | Modify | Album in milliseconds, `fall_behind` |
| `ui/TurntableContainer.test.tsx` | Modify | One test |
| `CHANGELOG.md` | Modify | The approved line |

No database, preference, permission, IPC or binding change.

## 6. Test plan

Strict TDD, tests in the same commit as the code. Fake clock in the core, Tokio's paused time in the driver. No test sleeps for real or calls Spotify. **No existing test should need an edit** [A]: those that count states or wakes were checked, and none crosses a start inside the counted stretch [V, `runtime/tests/{polling,reads,landing,faults}.rs`].

**`core/layout/tests.rs`, `core/clock/tests.rs`**
- `next_start_ms`: ordinary tracks, an empty one at the front, in the middle and at the end, the last track, a blank side.
- `fell_back`: 3,000 ms is not, 3,001 ms is.

**`core/tests/track.rs`**
- `next_track_at`: `None` when idle, cued, needle up, at the runout, on the last track and with a landing pending. The exact instant while playing, and again after a correction.
- `show_track` 1 ms before a start does nothing, exactly on it moves on, and a second call changes nothing.
- The hold: 1 s, 3,000 ms and 3,001 ms back; 10 s back; two reads in a row behind; then forward. `track_ms` is 0 and `side_ms` is true during it.
- The answer of Decision 1.2, given as of an instant before the start.
- A hold ended by a lift, an eject, a pause in Spotify and a runout. The resume asks for the true place.
- A skip forward. A sleep over two starts. A song twice on the side. Empty tracks.
- A landing that crosses a start and gives up, and one that is corrected.
- **Property:** for any side (1 to 8 tracks, empty ones included) and any steps of time with no reads, after `show_track(now)` the track shown is the one at the clock, it is never an empty one, it never goes back, and `next_track_at()` is `None` or later than `now`.

**`runtime/tests/track.rs`**
- **The reads of a side do not move.** The same 22 minutes as one single track and as six tracks (240,000, 173,137, 0, 500,000, 386,863 and 20,000 ms). With one track there is never a start to wait for, so its reads are today's. `polls()` must be equal, instant by instant: with a player that stops and one that sticks, and with answers of 0 s and 3 s. The first start falls on a read, at 240 s. This test passes before the change too: it is written first and must stay green.
- The state arrives at the start, with no request at that instant.
- A slow read is under way: the title moves on in time, and its late answer, 1 s behind, sends no old title.
- Tracks of 59.5 s and 90.5 s: the read at 60 s finds the player 1 s behind and the title stays. 10 s behind, it goes back and then on again.
- Reads suspended by the quota: the title goes on through every track.
- A sleep over two starts: the tracks sent are the first and the third. A sleep with a start in between is still noticed.
- Stale landing reads past a start: nothing until the check gives up, then one state.
- Needle up over a start: no state. One start makes one wake, counted by the reads of the wall clock.

**`ui/TurntableContainer.test.tsx`**
- Two states with a different track, then one with the same track. The title and "Now playing" change once, in the same element, and the third state changes no live region. The focus stays. There is no UI code to write, so it passes from the start and only pins the contract.

### The live check

By the maintainer, in the development copy. It plays audio on the maintainer's Spotify, about 6 minutes. Crossfade off.

1. Put on a record with short tracks and cue the second one.
2. Drop the needle. Lift it about **15 seconds** before the track ends, then resume. Not closer: see Decision 1.5.
3. Listen to the change of track. The title changes once, within about 2 s of the music, and does not go back in the next 30 s.
4. Let it play to the next change, with Elepé behind another window. Same result.
5. After that change, go back in Spotify to the middle of the track before, and click on Elepé. The old title returns at once.

## 7. Size and delivery

Authored lines, additions plus deletions, outside `openspec/` [A]:

| PR | Content | Lines |
|---|---|---|
| 1. Core | Fields, rule, methods, docs (100-120), core tests (120-150), `announce` calls `show_track`, and one driver test of a sleep (20-30) | 240-300 |
| 2. Driver | Timer and docs (20-30), driver tests and helpers (150-190), UI test (20-30), changelog | 190-250 |

**In total 430 to 550, over the 400 budget, so two PRs are right.** The proposal said 270 to 370, with fewer driver tests.

- PR 1 stands alone: the title still moves on only with a state, as today. It must include the change of `announce`. Without it, a state sent after a sleep or a failed read would carry an old track.
- PR 2 needs PR 1. Both go to `main`, one after the other, and both before 1.1.0.
- Rollback: revert 2, then 1. Nothing is stored.

## Threat matrix

N/A. No routing, shell, subprocess, version control automation, executable file or process integration is touched.

## Risks

| Risk | Mitigation |
|---|---|
| A place that sends a state and skips `show_track` | `announce` is the only one that emits a state (`runtime/driver.rs:883-885`) [V] |
| The clock is over 3 s ahead after a very slow start, and the title flips once | Accepted in the proposal. The live check looks for it |
| A resume at the very end of a track plays that end again | Older than this change. Not touched |

## Open questions

- [x] Two PRs as above, or a single one of about 500 lines? Two, stacked to `main`: the maintainer has always chosen to split work over the budget.

## Assumptions to confirm

- The line estimates, and that no existing test needs an edit.
- Reads and starts at the same paused instant keep the read's instant. The comparison test proves it.
- How a screen reader treats the change of text.
