# Design: Ask Spotify about the player less often (player-read-pace)

Claims marked [V] were read in the code, the tests or the installed sources, with file:line. Claims marked [A] are assumptions or arithmetic nobody has run. Nothing was built, run or sent to Spotify for this design.

Short names: `core/` is `crates/elepe-core/src/turntable/`, `spotify/` is `crates/elepe-spotify/src/`, `runtime/` is `src-tauri/src/runtime/`.

## Technical approach

The core keeps every rule and takes time as an argument, as today. It learns four things: a late pause, an end nobody saw, a watch with an end, and a pause that is still owed. The driver keeps one loop that owns the turntable. Requests that change the player stay inside the loop, in order. Reads move to a task of their own, so a press never waits for one. The HTTP limiter keeps two waits, one for presses and one for everything else. The UI keeps the focus event it already has and sends it to the driver.

```
window focus -> fader -> volume_get(focus) -> driver.look()
                                               | side plays or runout: one player read
                                               | otherwise: volume read only
press ------> command ----------------------> loop: handle -> play / pause (inline, in order)
timers -----> deadline, landing, owed, poll -> loop: spawn one read
                                                        |
read task: playback.state() -> answer --------> loop: observe -> effects -> announce
```

## 1. Core: how a side ends

### Decision 1.1: a stopped player is judged by where it stopped

Today a stopped player on a side track is the end when the later of the clock and the measured position is in the tail (`core/clock.rs:217-223` [V]). The clock alone can therefore turn a pause into an end. New rule for a player that is **not playing** on a track of the side, first match wins:

| Shape | Verdict |
|---|---|
| Measured position in the last 2 s of the side | `Runout(Ended)` |
| Clock in the tail or past it, URI equal to the side's first URI, progress 0 | `Runout(Ended)`, the clean stop |
| Anything else | `Paused` at the measured position |

- Reason: a paused player reports its own place, and the clean stop is the only end that reports a place outside the tail.
- The clean stop compares the URI, not the index: `index_of` picks the repeated URI nearest to the clock (`core/clock.rs:198-202` [V]), so a side that repeats its first track would otherwise miss it.
- No player, and no item while stopped, stay an end when the clock is in the tail (`core/clock.rs:191-213` [V]). Whether such a side counts is Decision 8.1.
- `on_snapshot` already moves the clock back to the measured place and lifts the needle (`core/machine.rs:355-367` [V]), so the side can go on with its run intact.
- Crossfade is not touched: that player still says it is playing, so it takes the `Stuck` branch (`core/clock.rs:225-235` [V]).
- Rejected: comparing with the previous poll. It needs state, and says nothing when that poll was refused.
- Limits: a pause at exactly 0 on the first track, seen after the clock's end, looks like a clean stop. A clean stop that reported a few milliseconds instead of 0 would be read as a pause and the side would not count.

### Decision 1.2: an end nobody saw is a runout that does not count

Two new observations reach `Turntable::observe`:

| Observation | Sent by the driver when | Effect while `Playing` |
|---|---|---|
| `Slept { uncounted }` | The computer slept (section 2) | The clock moves on by `uncounted`; `unseen = true`; `woke_at = now`; the forced check is scheduled again |
| `DeadlineReached` | `Turntable::deadline()` has passed | Reads failed for 5 minutes: runout with `unseen` |

A snapshot read as `Playing` clears `unseen`. In `run_out`, `completed` also needs `!unseen`. A late pause clears it too, so the side can resume and count.

What each ending records (`SideListen`, `core/types.rs`):

| Ending | State | `completed` | `skipped` | Pause sent | `LogAlbumComplete` |
|---|---|---|---|---|---|
| Clean stop; no player or no item at the end after a recent read (8.1) | Runout | true | as it was | no | if due |
| Stuck (crossfade) | Runout | true | as it was | yes | if due |
| Pause seen late | NeedleUp | nothing logged yet | as it was | no | no |
| Slept through, stopped or no player | Runout | false | as it was | no | no |
| Slept through, other music | Runout | false | as it was | only inside the watch | no |
| Reads failed for 5 minutes | Runout | false | as it was | no | no |

- `ended_at` stays the moment the app notices, because the recorder stamps events when they are emitted (`runtime/history.rs:193-199` [V]). After a sleep it can be hours late. Such a side never counts as heard, so no album date is affected.
- A `Stuck` verdict sends its one pause even after the watch, since the side itself has not stopped.
- Rejected: a new state "lost". Every screen would need it, to show the same thing as a runout.

### Decision 1.3: reads that fail after the end are spaced and bounded

- Let `since` be the later of the side's expected end and `woke_at`. After it, the next read waits `now - since`, between 1 s and 30 s. That doubles the gap: about 13 reads in 5 minutes [A].
- `deadline()` returns `since + 5 min` while playing. The driver wakes for it **without a read**, because a `Retry-After` or the quota pause can outlast it. It applies to a rate limit too, which today returns early and does nothing else (`core/machine.rs:460-463` [V]).
- A successful read moves the clock, and the deadline with it.
- Counting from the wake matters: after a long sleep the network may need seconds to return. Counting from the end alone would give up before the first good read and lose the paused place that O4 promises. **The delta spec says "5 minutes after the end"; it needs "or after the wake, if later".**
- Rejected: a count of failures. A refused read costs no time, so ten failures may be ten milliseconds.

### Decision 1.4: the pace

`MAX_POLL` goes from 10 s to 30 s (`core/clock.rs:25` [V]). The interval stays half of what is left (`:117-119` [V]) and the forced check stays at the end plus 1.5 s. A 429 with no wait uses `MAX_POLL` as its back-off, so it becomes 30 s too.

For a quiet 22-minute side [A]: 1 landing read, 42 at 30 s, then at about 30, 15, 7.5, 3.75, 1.9, 0.9 and -0.1 s before the end. That is 50 reads, and 52 with a stuck player, which is the limit in the success criteria. There is no room for more.

`next_poll_delay` returns `Option<Duration>`: `None` when there is nothing to read. It replaces `is_pollable` in the driver (`runtime/driver.rs:152-154` [V]), so one place decides.

### Decision 1.5: the watch at the runout

- `watch_until = min(now, expected end) + 5 min`, set in `run_out`. Reads come every 30 s (`IDLE_POLL`, renamed `WATCH_POLL`) and only when they fall inside it. Measured: 10 reads from the one that signals the runout on; the spec allows 11. A stuck side makes two more between the clock's end and that read. The expected end comes from the clock before the read corrects it, or an end seen hours late would start a new watch.
- After it, `next_poll_delay` is `None` and a snapshot that plays asks for no pause, also one from a focus (O1). If the first read to see the end comes after the watch, other music is left alone.
- `Slept { uncounted }` in `Runout` shortens the watch by the same amount, so slept time counts.

### Decision 1.6: a failed pause at the runout

Today it raises `urgent` and repeats every second (`runtime/driver.rs:323-330`, `:414-416` [V]). `urgent` goes away. The core notes `not_before = now + max(30 s, the wait given)`; an hour for a quota refusal without a wait. The watch keeps reading, and a snapshot that plays asks for a pause only after `not_before` and inside the watch. A focus read inside those 30 s does not send it sooner.

"Given up when that side would have ended" cannot apply here: the side has already ended, so it would allow no retry at all. The bound is the watch.

### Shape of the core

```rust
pub enum Observation { /* today's, plus */ Slept { uncounted: Duration }, DeadlineReached,
    PauseReturned(Result<(), PortErrorKind>), OwedRead(Result<Option<PlaybackSnapshot>, PortErrorKind>) }

impl Turntable {
    pub fn next_poll_delay(&self, now: Duration) -> Option<Duration>;
    pub fn deadline(&self) -> Option<Duration>;        // act without a read
    pub fn owed_read_at(&self) -> Option<Duration>;    // section 5
    pub fn unpaused(&self) -> Option<Unpaused>;        // for the display: WillRetry | GivenUp
}
```

## 2. Sleep

### What the platform says

- `Instant` does not promise whether a suspend counts, and says it varies by platform and Rust version: standard library documentation of `std::time::Instant`, in the installed toolchain [V]. On Windows it reads `QueryPerformanceCounter` (`library/std/src/sys/time/windows.rs:29-47` [V]).
- `SystemTime` reads the wall clock (`GetSystemTimePreciseAsFileTime`, same file `:74-80` [V]). It moves on through a sleep.
- tokio 1.53.2 parks for a duration worked out from `Instant`, then fires every timer that is due (`src/runtime/time/mod.rs:225-256`, `290-337` [V]). I found nothing about suspend there.
- Assumed [A]: that `QueryPerformanceCounter` counts sleep, and that the parked wait does not. If so, a timer can fire up to one whole wait after the wake.

### Decision 2.1: measure how late a timer is, on both clocks

Each time the loop's wait returns, for whatever reason:

```
late      = max(mono_elapsed, wall_elapsed) - planned      (0 if woken early)
uncounted = wall_elapsed - mono_elapsed                    (0 if negative)
slept     = late > 60 s || uncounted > 60 s
```

`late` is measured across the wait only. `uncounted` is measured since the previous wake. While a side plays the wait is never longer than 30 s, even with a read under way or reads suspended; that wake makes no request.

| Case | Counts sleep | Does not count sleep |
|---|---|---|
| `mono_elapsed` | large, so `late` is large | small |
| `wall_elapsed` | large | large, so both are large |
| Side clock | already moved | moved on by `uncounted` |

- A slow answer cannot trip it: reads are in their own task, and a press awaited in the loop is outside the measured wait.
- A busy machine delays a timer by far less than 60 s [A].
- A focus that wakes the loop before the timer does is covered, since the check runs on every wake.
- A read sent before the sleep is dropped, and a new one is made.
- A wall clock set forward by more than a minute looks like a sleep. The next read that shows the side playing corrects the clock and clears the mark. Set backwards, it is ignored.
- Not seen: a sleep under a minute or so, and, if the monotonic clock counts sleep, one that falls entirely while the loop awaits a press.
- The function is pure and lives in the core; the driver passes the four numbers.
- Rejected: Windows power events (`WM_POWERBROADCAST`). They need a window hook, tell the time of nothing, and do not work off Windows. Rejected: comparing request durations, which takes a slow network for a sleep.

## 3. Driver

### Decision 3.1: reads leave the loop, writes stay in it

Today `serve`, `poll` and `check_landing` are awaited one after another (`runtime/driver.rs:158-172` [V]), so a press waits for the read before it. With one read slot:

```rust
reading: Option<(Purpose, JoinHandle<Answer>)>   // Purpose: Poll | Landing | Owed

loop {
    let planned = self.next_timer();             // at most 30 s while a side plays
    let wake = select! {
        biased;
        request = self.requests.recv() => Request(request),
        answer  = finished(&mut self.reading) => Answer(answer),   // pending() when empty
        ()      = sleep_until(planned) => Timer,
    };
    self.notice_sleep(planned);                  // may observe Slept and drop `reading`
    match wake {
        Request(None)          => break,
        Request(Some(request)) => self.serve(request).await,  // an accepted command drops `reading`
        Answer(answer)         => self.take(answer).await,    // observe, execute, settle, announce
        Timer                  => self.on_timer().await,      // the first one due, below
    }
}
```

- Dropping a `JoinHandle` detaches its task, which runs on (tokio 1.53.2 `src/runtime/task/join.rs:18`, `:35` [V]). The answer is lost and the login renewal is not. That matters: `ensure_token` saves the renewed login only after the answer (`spotify/auth/mod.rs:363-419` [V]).
- So no generation number is needed: an overtaken answer has nobody to receive it.
- The task records when it sent and when it received, so `observed_at` stays exact even if the loop was busy.
- A press can still wait for a login renewal under way, because it needs that login. This is correct.
- A command the turntable refuses changes nothing, so it does not drop the read.
- A read task that panics counts as no answer, and the next one is planned.
- Rejected: writes in tasks too. A drop right after a lift could reach Spotify first. Rejected: cancelling the read. It can lose the session. Rejected: a second actor for reads, which needs its own channel and shutdown for the same result.

### Decision 3.2: order

1. Requests, always first.
2. A finished read.
3. Timers, first one due: `deadline`, landing check, owed read, poll.

Reads share one slot, so a timer due while a read is under way waits for it. The forced check keeps today's rule: it stays due until a read is **sent** after it. The landing check and the owed read do not compete in practice: the first needs a side playing and the second ends when a drop succeeds.

### Decision 3.3: "look now"

`DriverHandle::look()` answers one of three things:

| Situation | Driver | Answer |
|---|---|---|
| Last look under 5 s ago, or reads suspended for quota | Nothing | `Nothing` |
| Side playing or runout inside its watch, no landing pending | Reads now, or joins the poll under way | `Volume(level)` once it arrives |
| Cued, needle up, empty, a runout after its watch, or a landing pending | Nothing | `OnlyVolume`: the caller reads the volume |

- The limit lives in the driver, so it covers both kinds.
- While a landing is pending (2 s at most) the landing reads already watch the player, and a slow focus read must not take their slot.
- A press that overtakes the read answers `Nothing`.
- A plain 429 wait on reads is held by the limiter: the read is refused locally and nothing is sent.
- A failed focus poll counts as a failed poll, as today.

### App close and logout

- **Close.** `put_back_for_exit` sends `Eject` and waits up to 3 s (`src-tauri/src/commands/turntable.rs:252-258` [V]). `Eject` makes an owed pause due at once, but its read is now in a task. So closing also waits, inside the same 3 s, for a small request `OwedSettled` that answers when that one try is over or nothing is owed. Nothing is stored, and after the close nothing is owed.
- **Logout.** The logout itself is unchanged. The next try finds no session, so it is not repeated, and the display says "Pause it in Spotify." until the side would have ended.

## 4. HTTP

### Decision 4.1: three classes, two waits

Everything in `playback.rs` is `Interactive` today (`spotify/playback.rs:280-284`, `:323` [V]), and one `blocked_until` holds every caller (`spotify/http/limiter.rs:74`, `:138-142`, `:173-175` [V]).

| | `Interactive` (a press) | `PlayerRead` (new) | `Background` |
|---|---|---|---|
| Wait it obeys | presses | reads | reads |
| Its 429 starts | both waits | reads only | reads only |
| Wait in force | refused at once | refused at once | sleeps up to 30 s, as today |
| 429 repeated by the client | never | never | up to 3 times, as today |
| 5xx and network errors | up to 3 repeats, as today | as today | as today |
| 401 | one login renewal, as today | as today | as today |
| Token bucket | whole, short sleeps | whole, short sleeps | leaves the reserve |
| Quota pause per kind | not read | not read | as today |

- A press's 429 also holds reads, because Spotify counts them together.
- A read refused at once goes back to the driver, which plans the next. A read that slept in the client would also spoil "half the round trip".
- **5xx and network errors on presses do not change.** Play, pause and volume set a state, so a repeat is harmless, and the approved point 5 is about a plain 429. **The delta spec says "sent once, with no automatic repeat"; it needs "after a refusal to slow down".** Cost, as today: with a dead network a press can hold the loop for about a minute (4 tries of up to 15 s, `spotify/http/client.rs:62-70` [V]).
- Rejected: only `Press` and `Background`. Player reads would start sleeping 30 s and lose the use of the reserve. Rejected: two limiters. They would not share the bucket.

### Decision 4.2: a press is all of its requests

| Call | Class | After a 429 inside it |
|---|---|---|
| Mode read before the first side | press | The drop fails with "Too many requests. Wait a moment."; nothing more is sent; the modes are read again at the next drop |
| `play` | press | The drop fails |
| Device list when no device is active, then `play` on it | press | The drop fails |
| Shuffle and repeat before `play` | press | The drop fails and `play` is not sent |
| Shuffle and repeat after `play` | press | The rest is not sent; the drop still succeeds, because the side is sounding |
| `prime` and its modes | press | Same as `play` |
| `pause`, `set_volume` and its device list | press | The press fails |
| `release` (modes handed back) | press | Stops at the first refusal and keeps the settings for the next `release` |
| `state`, `volume` and its device list | player read | The read fails |

The stop is written out, not left to the wait, because a `Retry-After: 0` would let the next request through. Other failures of the modes behave as today, a quota refusal included: both are tried and the side counts as started (`crates/elepe-spotify/tests/playback.rs:178-188`, `:428-447` [V]).

### Decision 4.3: the quota refusal carries its wait

`QuotaExceeded { retry_after: Option<Duration> }` in `HttpError` and `PortErrorKind`. Today the wait is read and dropped (`spotify/http/client.rs:281-284` [V]). Only the owed pause uses it. The driver's own one-hour pause of reads stays (`runtime/driver.rs:20` [V]). About 45 mentions change, mostly in tests [V].

### Effect on every caller

| Caller | Change |
|---|---|
| Shelf, album check, history poller, account | Still `Background`. They wait for a 429 of anyone, as today. Their own 429 no longer holds a press |
| Turntable | Presses as in 4.2; polls and landing reads are player reads. During a wait the landing check gets local refusals, which count as "says nothing", so the side plays on |
| Fader | `volume_get` is a player read, `volume_set` a press |
| Login check and login example | `me`, `Background`: no change. Token requests do not pass the limiter |
| `side` example | Uses the same adapter, so it follows the same rules |

## 5. The owed pause

### Decision 5.1: what is kept, in the core

A new `core/owed.rs`, held by `Turntable` outside the record, so an eject or a new record does not touch it. There is at most one: a second lift needs a drop, and a drop that worked cancels the first.

| Field | Use |
|---|---|
| `uris` | Tracks of the side that was meant to stop |
| `ends_at` | When that side would have ended, counted from the needle at the lift |
| `next` | `Sent` (waiting for the answer), `At(instant)` or `Never` |
| `tried` | Whether the 5 s retry has been used |
| `wait_until` | A wait Spotify asked for, which an eject cannot shorten |

### Decision 5.2: lifecycle

| Event | Result |
|---|---|
| Lift, or eject while playing | Kept as `Sent` |
| The pause arrives | Gone |
| It fails with a wait | `At(now + wait)` |
| It fails with no wait | `At(now + 5 s)` the first time, then every 30 s |
| Quota with no wait | `At(now + 1 h)` |
| No active device | Gone: nothing is sounding |
| No session, no Premium | `Never` |
| The next try would fall at or after `ends_at` | `Never` |
| `At` is reached | One player read |
| The read shows a track of `uris` playing | The pause is sent once |
| The read shows a pause, other content or no player | Gone |
| The read fails | No pause; next try after its wait, or 30 s |
| A drop succeeds | Gone |
| A drop fails | Kept, and hidden behind the drop's own fault |
| Eject | Due now, unless `wait_until` is ahead or it is `Never` |
| `ends_at` | Gone, through `deadline()` |
| Sleep | Every instant above moves by the uncounted time |

- A refused drop keeps it, because the old side is still sounding. The spec says a "new drop" cancels it; this design reads that as a drop that reached Spotify.
- "Once more" at an eject means a read and then a pause. If presses are waiting, nothing can go out, and the try stays at the end of the wait. If only reads are waiting, the read fails and the try waits for that.
- Found in phase 6: a wait of zero counts as no wait, or the pause would be tried in a tight loop. A field `failed` keeps the display quiet while the first pause has not answered.
- Found in phase 6: `deadline()` also covers the end of the runout watch while a failed runout pause is still to be tried, so that "Elepé will try again." does not outlive the last try. A runout pause refused because no device is active says nothing.
- The limits accepted in O2 stand.
- Rejected: keeping it in the driver. The rules need the side's tracks and a fake clock. Rejected: a retry in the HTTP client, which cannot read the player first.

## 6. UI

### Decision 6.1: one focus read

The fader already listens to the window's focus while logged in (`ui/src/features/turntable/volume/FaderContainer.tsx:63-69` [V]) and is mounted with the deck. That event calls `volume_get` with `focus: true`. The backend asks `look()`:

- `Volume(level)`: returned as the answer. The turntable has already announced its own state.
- `OnlyVolume`: the volume is read, as today.
- `Nothing`: `null`.

The fader takes the answer as a direct read, which sets it even when it repeats the last poll. An answer that is not a volume already changes nothing (`volumeStore.ts:124-129` [V]).

- No new command, event or permission. **`window.rs` and `lib.rs` need no focus wiring**, unlike the proposal's table.
- Rejected: Tauri's focus event in Rust. The answer would reach the fader as a poll, and a repeated level is ignored there (`FaderContainer.tsx:90-102` [V]).
- To check in PR 3: that the fader stays mounted under the settings panel. If not, the listener moves up one level.

### Decision 6.2: automatic fader reads stay quiet during a wait

The fader also reads after a drop, a load and an eject. Now that reads are refused at once, a drop that worked could be followed by "Too many requests" from that read. So a **read** refused with `RATE_LIMITED` or `QUOTA_EXCEEDED` keeps the known level and shows no fault. With no level known yet it settles as unavailable, as the spec asks. A volume the listener **sets** still reports its failure.

### Decision 6.3: two fault codes

`FaultCode` gains `pause_will_retry` and `pause_given_up`, because the UI keeps one copy per code (`ui/src/features/turntable/turntableState.ts:111-160` [V]). The core's `Fault` does not change: it classifies provider errors, and the volume errors match on it exhaustively (`src-tauri/src/commands/error.rs:117-150` [V]). `snapshot_from` fills `fault` with the current command's fault, or else with `unpaused()`.

| Code | Row 1 | Row 2 | Widest, art px of 171 [A] |
|---|---|---|---|
| `pause_will_retry` | Spotify did not pause. | Elepé will try again. | 138 pixel, 136 accessible |
| `pause_given_up` | Spotify did not pause. | Pause it in Spotify. | 138 pixel, 136 accessible |

- Widths worked out by hand from the advance tables, at 2x and 4x, the widest scales. `bounds.test.ts:530-537` checks every fault at 2x, 3x and 4x in both faces, once the two codes join its list.
- Spoken text: "Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify." The first code adds "Elepé will try again."
- They are announced as a status, not an alert, and only when the code changes, so a retry every 30 s does not repeat them.
- Two rows as today and no new ones, so nothing scrolls. At 1x they clip with an ellipsis, like every fault.

### Decision 6.4: the message with no record on

`stateFromSnapshot` drops the fault when the platter is empty (`turntableState.ts:59-78` [V]). The idle state gets an optional `fault`, and the view passes it to the display. The display is at rows 20 to 59 and the shelf panel starts at row 64 (`design/art/layout.json:8`, `:21` [V]), so the message shows above the shelf. The settings panel covers it while open.

### A failed pause at the runout

Approved point 6 speaks of any pause, so the same codes show there: "will try again" while the watch can still send it, "Pause it in Spotify." once it cannot. It goes away when a read shows nothing playing, or with the next command.

## 7. Test plan

Strict TDD: each PR starts with failing tests. Time is a fake clock in the core and tokio's paused clock elsewhere. No test sleeps for real or calls Spotify.

**PR 1a.** New, core: the table of 1.1 row by row; a repeated first track; a late pause that resumes and then counts. Changes: `a_player_that_is_not_playing_in_the_tail_is_always_the_end_and_played_through` (`clock/properties.rs`) pins the fault; it becomes two properties: *stopped outside the tail and not a clean stop is never a runout*, and *stopped inside the tail is always one*. Unchanged on purpose: both clean stop tests in `clock/tests.rs` and all the stuck player tests.

**PR 1b.** New, core: every row of the table in 1.2; the gaps between failed reads; giving up with a wait longer than 5 minutes; a wake after the end with a dead network. Property: *for any sequence of failures the gap never exceeds 30 s and the side is over by the deadline*. New, pure function: both kinds of monotonic clock, a slow answer, a clock set back. New, driver: a sleep with a fake wall clock; a 30 s wake makes no request. Existing tests that move time in one jump must be checked against the 60 s rule; none in the driver uses `advance` [V].

**PR 2.** New, driver, with a slow `SimPlayer`: a lift during a slow poll pauses at once and the late answer changes nothing; the overtaken read runs to its end; a refused command keeps the read; order of a landing check and a press. Changes: none expected in the poll instants, since a spawned read starts at the same paused instant [A].

**PR 3.** Changes, because they pin 10 s: in the core `polling_is_half_the_time_left_within_bounds`, `the_poll_interval_follows_the_time_left_and_the_state`, `a_rate_limited_poll_backs_off_for_as_long_as_asked`, `polling_is_slow_far_from_the_end_and_quick_near_it`; in `runtime/tests/polling.rs` the lazy pace, the half round trip, the rate limit and both quota tests; in `faults.rs` the missing device and the jump to other content. New: a 22-minute side makes at most 52 reads and never waits over 30 s; ten focuses make one read; focus while cued, needle up, suspended and during a landing. UI: a focus answer that repeats the last poll sets the fader; `null` changes nothing; 6.2.

**PR 4.** Changes, because they pin the endless 30 s: `nothing_plays_after_runout...`, `if_the_player_starts_up_again_during_runout_it_is_paused_again`, `the_forced_check_comes_when_the_grace_runs_out`, and `a_failed_pause_at_the_runout_is_reported_and_retried_within_a_second`, which becomes 30 s. New: 8 hours make at most 11 reads; music at 4 and at 6 minutes, also after a focus; the next side has its own watch. Property: *no pause is asked for after the watch, whatever the snapshots*, except the one of a stuck player.

**PR 5.** Changes: `a_429_blocks_later_calls_globally` (`tests/http.rs:193`) is renamed for background calls and gains the press that goes out; the week-long wait test (`:411-419`) asserts that a press **is** held, and now asserts that it is sent, with one more request counted; `a_block_delays_every_caller_and_never_shrinks` and `refuses_instead_of_waiting_past_max_wait` in the limiter. New: every cell of 4.1 for 429, and every row of 4.2 with the exact list of requests seen.

**PR 6.** New, core: every row of 5.2. Property: *a pause is only asked for after a read that shows a track of that side playing, and never after `ends_at`*. New, HTTP: the quota wait reaches the port. Changes: mechanical, the 45 mentions.

**PR 7.** New, driver: refused, tried after the wait, sent once; eject and a new record; a drop cancels it; closing waits at most 3 s. New, UI: both codes with and without a record, spoken text, `bounds.test.ts`. Changes: the three lists of faults (`bounds.test.ts:119`, `turntableState.test.ts:209`, `TurntableView.test.tsx:701`) and `a_failed_pause_when_lifting_the_needle_is_reported`.

## 8. The live check

**No existing tool does it.** `examples/side.rs` reads the player only after playing; `examples/login.rs` reads only the account [V]. PR 1a adds `crates/elepe-spotify/examples/player.rs`, about 70 lines: it uses the stored development login, calls `state()` once and prints playing yes or no, item yes or no, and the progress. No names, no URIs. It cannot change the player. It sends one read, plus a login renewal if one is due.

The maintainer pauses a side in the middle in Spotify, waits 10 minutes, and allows the run. **It has not been run.**

| Answer | Meaning |
|---|---|
| Stopped, with item and the paused progress | The design stands |
| No player, or no item | Looks like an end: fallback |
| Item at progress 0 | Looks like a clean stop: fallback |

**Answer, 2026-12-22: no player** after 10 minutes (the Spotify app was still open).

### Decision 8.1: an end that Spotify does not show needs a recent read

Approved by the maintainer on 2026-12-22, in place of a wider fallback.

| What the read that finds the side over shows | Counts |
|---|---|
| A stop on the side: measured in the tail, or the clean stop | Always |
| The stuck player | Always |
| No player, no item, or an item that is not on the side | Only if a read saw the side playing in the last 90 s |

- A paused player keeps its own place until Spotify drops it, so it never looks like a clean stop. Only the last row is ambiguous.
- The core keeps the time of the last snapshot read as `Playing` on the side; the start of the side by a drop counts as one, so a side shorter than a minute is safe.
- The state is the runout in every case; only `completed` changes. Before the tail nothing changes: no player is still "no device".
- It was 60 s at first. With reads every 30 s, one 429 without `Retry-After` near the end used up that minute, so the maintainer approved 90 s on 2026-12-22: it leaves room for one such refusal and a slow answer. Cost: a side heard in full is lost only when the reads of its last 90 s failed and the player was also gone at the end.
- Rejected: asking the same of a clean stop. It would lose every side heard while reads are refused.

## 9. Delivery

Eight PRs instead of six: the late verdict must be checked live before anything else, and moving reads out of the loop deserves its own review. Lines are additions plus deletions, estimated [A], outside `openspec/` and generated files.

| PR | Content | Main files | Lines |
|---|---|---|---|
| 1a | Late verdict, `player` example | `core/clock.rs`, tests, `examples/player.rs` | 170-230 |
| 1b | End not seen, sleep, bound on failed reads | `core/{clock,machine,types}.rs`, new `core/sleep.rs`, `runtime/driver.rs` | 330-400 |
| 2 | Reads out of the loop | `runtime/driver.rs`, tests | 230-300 |
| 3 | 30 s pace, focus read, fader | `core/`, `runtime/driver.rs`, `commands/volume.rs`, `ui/src/ipc/client.ts`, `volume/` | 330-400 |
| 4 | 5-minute watch, failed pause at the runout | `core/machine.rs`, `runtime/driver.rs` | 150-210 |
| 5 | Two waits, press rules | `spotify/http/{limiter,client}.rs`, `spotify/playback.rs` | 330-400 |
| 6 | Owed pause rules, quota wait | new `core/owed.rs`, `core/{machine,types}.rs`, `ports/error.rs`, `spotify/http/error.rs` | 340-400 |
| 7 | Retry in the driver, close, texts, changelog, docs | `runtime/{driver,view}.rs`, `commands/turntable.rs`, `ui/src/features/turntable/`, `CHANGELOG.md`, `docs/v2-ideas.md` | 330-400 |

About 2,200 to 2,750 lines.

- **Order.** As listed. 1a and 1b before the pace drops, so the count is right first. 3 needs 2. 7 needs 5 and 6. PR 6 changes nothing the listener can see. PRs 5 to 7 go out in the same release.
- **Rollback.** Nothing stored changes. Revert in reverse order; 7 before 6 before 5. Reverting 3 alone brings back 10 s and the fader's own read. 1a can stay alone.
- **Generated.** `FaultCode` through ts-rs on `cargo test`.
- **Not needed.** Database, preferences, login, `build.rs`, capabilities, `window.rs`.

### What local-log Phase 2 will find

This change lands first. That design names log lines by number in `driver.rs`, `client.rs`, `playback.rs` and `turntable_host.rs`, so all of those need a refresh. In particular: the log lines of `poll` and `check_landing` move to `take`; `QuotaExceeded` carries data, which its exhaustive `code()` must match; `PauseFailed` changes; two new files and one example are not on its list. New lines here log only `kind` and counts, never a track.

## Threat matrix

N/A. No new command, permission, network destination, stored data or process. The example prints no name, URI or token.

## Risks

| Risk | Mitigation |
|---|---|
| A clean stop does not report exactly 0 | Archived live results say 0; the first full side played live after 1a must count |
| Paused player reports nothing after 10 minutes | It happened: Decision 8.1 |
| Moving reads changes an order some test does not pin | PR 2 changes no pace, so every existing instant must hold |
| A press blocked for a minute by a dead network | As today; not made worse |

## Open questions

None. The maintainer decided on 2026-12-22 that a failed pause at the runout shows the message too, and approved the eight PRs.

The delta spec already carries the three wordings this design asked for: "or after the computer woke if that was later" (1.3), the 429 as the only refusal that is not repeated (4.1), and a drop that reaches the player (5.2).

The live check of section 8 needs a development login. None exists until task 5.4 of `release-identity`, so both run together, 5.4 first.

## Assumptions to confirm

- How Windows counts sleep in the monotonic clock and in tokio's wait. The rule holds either way; a real sleep in the middle of a side is the live proof.
- What a paused player reports after 10 minutes (section 8).
- The read counts, the text widths and the line estimates: arithmetic, until the tests run.
- The shape of a real quota refusal, which the code already marks as provisional (`spotify/http/api_error.rs:8-11` [V]).
