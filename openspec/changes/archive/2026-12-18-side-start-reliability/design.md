# Design: The needle lands where it was dropped (side-start-reliability)

## Technical Approach

Approach (a), placement P3 from `exploration.md`, refined so that all landing logic is pure and lives in the core:

- **Core (`elepe-core`)** judges every landing read and owns the whole schedule: when to read again, when to give up, when to prime, when to send the side again, when to accept. It never reads time; the driver passes `now` as it already does for `observe`. A new pure module `turntable/landing.rs` holds the verdict, the per-start landing state and the timing constants. `machine.rs` arms a landing in `start()` and turns each step into effects.
- **Port** gains one method, `PlaybackPort::prime(context_uri, track_uri, position_ms)`.
- **Adapter (`elepe-spotify`)** implements `prime` as one `PUT /me/player/play` with `context_uri` plus `offset.uri` (no `uris`), the existing no-active-device fallback, then `reset_modes` again (D4).
- **Driver (`src-tauri`)** owns one more timer, `check_at`, next to `tick_at`. It executes `Effect::CheckLanding { after }` by arming the timer, reads `state()` when it fires, and feeds `Observation::Landed`. It executes `Effect::Prime` through the port.

The side is always played from its own URIs; the album context is used only for the one priming request, as the delta spec `specs/turntable-playback/spec.md` ("Play a side", "Choose a track", "The needle lands where it was dropped") requires. Maintainer decisions applied: D1 (a) accept a failed correction with a `warn!`, D2 (a) USER live check of history, D3 timing table as tunable constants, D4 (a) reset shuffle and repeat after every prime.

## Architecture Decisions

### Decision 1: The core owns the landing schedule; the driver owns only the timer and the read

**Choice**: The core decides every next step and emits `Effect::CheckLanding { after }`, `Effect::Prime { .. }` and `Effect::PlaySide { .. }`. The driver is mechanical: arm a timer, read, feed `Observation::Landed(snapshot)`.
**Alternatives considered**: (1) The proposal's split: the driver arms a check after every `PlaySide` and re-reads while inconclusive, the core only judges. (2) P1, everything inside `SpotifyPlayback::play_side`.
**Rationale**: The re-read bound, the prime window (earliest 300 ms, latest 1.5 s) and the "one correction" rule are decisions that depend on time. With the core owning them, every rule is a table test on `Rig` with a fake clock, and the shell holds no quirk logic. This follows the existing pattern: the core already owns `SETTLE`, `MIN_POLL` and `FINAL_CHECK_DELAY` and emits `ScheduleTick`. Alternative (1) splits one rule across two crates and puts timing branches in the shell, where they can only be tested on Tokio time. Alternative (2) was rejected in the exploration (blocks the drop reply, touches every fake and 16 adapter tests).
**Cost**: `start()` now emits a third effect, so the two exact-effect assertions in `turntable/tests/commands.rs` (lines 166 and 518) gain one line each. `drop_needle_args.rs` stays unchanged, because `FakePlayback::calls()` does not record `state()`.

### Decision 2: `CheckLanding` carries a delay, not an instant

**Choice**: `Effect::CheckLanding { after: Duration }`. The driver arms `Instant::now() + after` when it executes the effect, which is after the preceding `PlaySide` or `Prime` in the same effect list has returned.
**Alternatives considered**: An absolute `at`, like `ScheduleTick`.
**Rationale**: The spec measures the first read from the moment the request returns. Only the driver knows when the HTTP request returned; effects already run in order, so a delay placed after the request counts from its return with no new plumbing.
**Amended 2026-12-18 (first live gate run)**: the core's own bounds (give up, latest re-send) were first measured from the `now` it received when it asked for the request, on the assumption that this is "at or before" the request and so only earlier than the spec's values. Live, the side request took 1.2 to 1.7 s, so a 2 s give-up left about 0.5 s of reads (two). The driver now reports each request that returned as `Observation::RequestReturned` (see Decision 5) and the bounds count from that instant.

### Decision 3: Port method `prime(context_uri, track_uri, position_ms)` with a do-nothing default

**Choice**:

```rust
async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
    Ok(())
}
```

`SpotifyPlayback`, `FakePlayback`, `SimPlayer`, `UnavailablePlayback` (returns its error, like its other commands) and the example's `Logged` wrapper (forwards and prints) override it. `OnlyState` keeps the default.
**Alternatives considered**: (1) No default, every implementer must write it. (2) An optional context argument on `play_side`. (3) A port method that does the whole correction (`play_side_verified`).
**Rationale**: The default follows the precedent of `release()` and `volume()`: for a device without the quirk, doing nothing is the truthful behavior. (2) would blur the rule that the side's request never carries a context, which the adapter test `the_play_body_names_uris_and_a_position_never_a_context` pins. (3) moves timing back into the adapter (Decision 1). `context_uri` is passed explicitly instead of "the record's album" so that M2 cross-album pressings can pass each track's own album later.
**One-way door**: None. All implementers are in this repo; the method can be renamed or removed with the feature. The irreversible part is the account-side effect of a primed start, covered by the D2 live check.

### Decision 4: Verdict by URI and `is_playing` only

**Choice**: `landed_on(layout, requested, snapshot)` returns:

| Snapshot | Verdict |
|---|---|
| `None` (no device, or a failed read, see Decision 6) | Inconclusive |
| `is_playing == false` | Inconclusive |
| `track_uri == None` | Inconclusive |
| `track_uri == layout.uris()[requested]` | Right (a duplicate URI anywhere on the side is right) |
| `track_uri` is another URI of the side | Wrong { found } (`found` from `index_of(uri, requested)`) |
| `track_uri` not on the side | Inconclusive (stale previous item) |

**Alternatives considered**: An extra progress guard (`progress_ms <= position_ms + elapsed + slack`) to reject a stale on-side track that has been playing for a while.
**Rationale**: The spec defines Wrong as "playing another track of the same side" and nothing else. The common stale on-side case (the track that was lifted) is paused, so `is_playing` already rules it out. The position at which Spotify starts a wrong track is not measured, so a progress guard would rest on an unverified assumption. The one-correction bound limits the cost of the rare remaining false positive (the listener was playing another track of this side in Spotify itself just before the drop) to one short restart.

### Decision 5: Landing state machine with three stages

**Choice**: `Turntable` gains `landing: Option<Landing>`. `Landing { track, position_ms, since, stage }`, where `since` is the instant the latest request of this start returned (amended 2026-12-18, first live gate run: the driver reports it with `Observation::RequestReturned`; until then it is the instant of the read that asked for the request), and `stage` is one of `Checking`, `Priming`, `Verifying`. `Landing::step(verdict, now) -> Step` is pure:

| Stage | Verdict | Step | Next stage |
|---|---|---|---|
| Checking | Right | `Settled` | none |
| Checking | Wrong { found } | `Prime` | Priming, `since = now` |
| Checking | Inconclusive, `now + REREAD < since + GIVE_UP` | `ReadAgain(REREAD)` | Checking |
| Checking | Inconclusive, otherwise | `Settled` (gave up) | none |
| Priming | Right | `Resend` | Verifying, `since = now` |
| Priming | Wrong or Inconclusive, `now + REREAD < since + RESEND_BY` | `ReadAgain(REREAD)` | Priming |
| Priming | Wrong or Inconclusive, otherwise | `Resend` | Verifying, `since = now` |
| Verifying | Right | `Settled` | none |
| Verifying | Wrong { found } | `Accept { found }` | none |
| Verifying | Inconclusive | as Checking: `ReadAgain` or `Settled` | Verifying or none |

The machine maps steps to effects:

| Step | Effects | State change |
|---|---|---|
| `Settled` | none | `landing = None` |
| `ReadAgain(d)` | `CheckLanding { after: d }` | none |
| `Prime` | `Prime { context_uri: album uri, track_uri: uris[track], position_ms }`, `CheckLanding { after: PRIME_FIRST_READ }` | none |
| `Resend` | `PlaySide { same uris, offset: track, position_ms: resend position }`, `ScheduleTick { .. }`, `CheckLanding { after: FIRST_READ }` | clock re-anchored: `started_at = now`, `started_from_ms = track start + resend position`, `clock = running(started_from_ms, now)` |
| `Accept { found }` | `Mislanded { side, requested: track, found }` | `landing = None` |

The resend position (amended 2026-12-18, first live gate run): the latest right read's `progress_ms` plus the time since that read, so the requested track continues where the primed one had got to. The first live run saw the right track play about 1 s (read `progress_ms` 902 to 1175) before the re-send restarted it from 0, which the listener heard. A re-send that happens at the `RESEND_BY` bound with no right read keeps the position of the start. A resend only follows a right read at that read's own instant, so the time since the read is zero in the core; the remaining gap (about half a round trip) is only on the early side, so it never reads as a jump forward. The clock starts at the continued position too (`started_from_ms`), or the next poll would read the difference as a skip.

**Alternatives considered**: A boolean `retried` flag on the turntable (exploration); putting the logic inline in `machine.rs`.
**Rationale**: The stage makes "at most one prime and one re-send per start" structural: there is no transition from Verifying back to Priming. A separate pure `step` keeps the table testable without the machine and keeps `machine.rs` small. The module is `turntable/landing.rs` rather than `clock.rs` (proposal): `clock.rs` is about the side clock, and the landing is its own concept.

### Decision 6: Failures degrade to "accept", never to a fault

**Choice**:
- A failed landing read is fed as `Observation::Landed(None)`, which is Inconclusive. The driver logs it at `debug!`, and does not touch `suspended_until`, `volume` or `seen`.
- A failed `prime` is fed as `Observation::PrimeFailed(kind)`. The core ends the landing (`landing = None`), sets no fault and emits nothing. The driver logs the error at `warn!`. This holds for every error kind, including `NoActiveDevice`: if the device is really gone, the next normal poll after `SETTLE` reports it, as today.
- A failed correction re-send arrives as the existing `Observation::PlayFailed` and keeps its existing meaning (needle up with a fault), and the landing is cleared with it.
**Alternatives considered**: Treating a failed prime like `PlayFailed` (needle up with a fault); a dedicated `LandingReadFailed` observation; re-sending the side after a failed prime.
**Rationale**: The spec says a rejected prime is accepted with a warning and no fault (D1). A failed read and an absent device mean the same thing to the verdict, so a separate observation would be ceremony. A re-send after a failed prime is pointless (the probe showed an identical re-send starts the same wrong track) and adds an audible restart.

### Decision 7: Polls are held only while a correction is in flight, and only for a bounded time

**Choice**: `on_snapshot` returns early when `landing.holds_polls(now)`: true only in `Priming` and only while `now < since + RESEND_BY`. Checking and Verifying need no hold, because `SETTLE` (2 s from `started_at`, which the re-send re-anchors and `RequestReturned` moves to the return of the request) already covers them; a const assertion in `landing.rs` pins `GIVE_UP <= SETTLE`.
**Alternatives considered**: Ignoring polls whenever `landing.is_some()`.
**Rationale**: During priming the player is in the album context and may still show the wrong track; a poll then would re-anchor the clock on the wrong track and could mark a forward jump (a skip). The hold is bounded by time, so if landing reads ever stop arriving (a driver bug, or the dormant intermediate slice in the chain) polling can never be blocked for more than 1.5 s.

### Decision 8: Cancellation by state, with no generation token

**Choice**: `Observation::Landed` and `PrimeFailed` are handled only in `State::Playing` with a landing armed. `start()` always replaces the landing. Every exit from `Playing` clears it: `lift`, `needle_up` (fault), `run_out`, `eject`. The driver's `settle()` clears `check_at` when `turntable.landing_pending()` is false, the same way it clears `tick_at` outside `Playing`.
**Alternatives considered**: An epoch number carried by `CheckLanding` and `Landed`.
**Rationale**: The driver loop is sequential: a command is served only between timer wakes, and a landing read in flight completes before the next command. So a read always belongs to the current start. While playing, only `LiftNeedle` and `Eject` are accepted (`SelectSide`, `SelectTrack` and `DropNeedle` are refused in `Playing`), so "the listener chose another side or track" always passes through a lift first. A lift during priming pauses the album-context playback; the following resume sends the side's exact URIs, so the context is never resumed. An eject pauses and releases as today.

### Decision 9: Mode resets around a prime (D4)

**Choice**: `SpotifyPlayback::prime` sends the play request, then `reset_modes()` (shuffle off, then repeat off), best effort, as `play_side` does. The re-send is an ordinary `play_side`, which resets the modes again before it starts. A correction's request order is: `PUT play` (context), `PUT shuffle=false`, `PUT repeat=off`, then reads, then `PUT shuffle=false`, `PUT repeat=off`, `PUT play` (uris).
**Alternatives considered**: Reset only when a read shows a mode on; reset only before the re-send.
**Rationale**: D4 (a) was approved. The probe saw `shuffle_state=true` after the FILIPENSES context started. The extra two PUTs only happen on a corrected drop. `prime` does not read or overwrite the remembered listener modes: `remember` runs only on the first `play_side`, which always precedes a prime.

### Decision 10: Landing reads are side-effect free in the driver

**Choice**: The landing read feeds only `Observation::Landed`. It does not update `volume`, `seen` or `suspended_until`, and it does not call `settle()` or `announce()` unless the core returned effects (a prime or a re-send), in which case it does both.
**Alternatives considered**: Treating a landing read like a poll.
**Rationale**: Keeps today's poll and view behavior byte-for-byte for a right landing, so existing view and volume tests keep their meaning. After a re-send the view must show the re-anchored clock, so it announces then.

### Decision 11: This change narrows `surco-v1-foundation/design.md:72`

**Choice**: Record the narrowing here; do not edit the open change's design. Its port row ("Album context with offset" rejected) stays true for the side's queue; the album context is now allowed for the one priming request only. `design.md:496` (Spotify stops by itself after the `uris` list) stays true because the side is always re-sent as `uris`.
**Rationale**: Editing another open change's artifacts mixes histories; the archive phase merges the delta spec.

## Data Flow

```
UI drop ──▶ TurntableService ──▶ Driver ──handle()──▶ Turntable (core)
                                   │                       │
                                   │◀── [PlaySide, ScheduleTick, CheckLanding{300ms}]
                                   │
                                   ├─ play_side ──▶ SpotifyPlayback ──▶ PUT play {uris}
                                   ├─ arm check_at = now + 300 ms
                                   │
   check_at fires ─────────────────┼─ state() ──▶ GET /me/player
                                   ├─ observe(Landed(snapshot), at) ──▶ landed_on + Landing::step
                                   │◀── [] | [CheckLanding] | [Prime, CheckLanding] | [PlaySide, ScheduleTick, CheckLanding] | [Mislanded]
                                   └─ prime ──▶ SpotifyPlayback ──▶ PUT play {context_uri, offset.uri} + reset_modes
```

### Sequence: right landing (the common case)

```
Driver            Turntable              Spotify
  │ DropNeedle ──▶ │                       │
  │ ◀── PlaySide, ScheduleTick, CheckLanding(300ms)
  │ play_side ─────────────────────────────▶ PUT play {uris, offset n}
  │ (reply to UI, settle, announce)        │
  │ +300 ms: state() ──────────────────────▶ GET /me/player  -> track n, playing
  │ Landed ──────▶ │ Right: Settled        │
  │ ◀── []         │                       │
  │ (no settle, no announce; poll stays at +10 s)
```

### Sequence: wrong landing, corrected

```
Driver            Turntable              Spotify
  │ play_side ─────────────────────────────▶ PUT play {uris, offset 5}   (starts track 0)
  │ +300 ms: state() ──────────────────────▶ track 0, playing
  │ Landed ──────▶ │ Wrong{0}: Prime       │
  │ ◀── Prime, CheckLanding(300ms)         │
  │ prime ─────────────────────────────────▶ PUT play {context_uri album, offset.uri track 5}
  │                                        ▶ PUT shuffle=false, PUT repeat=off
  │ +300 ms: state() ──────────────────────▶ track 0 still (stale)
  │ Landed ──────▶ │ Priming, not yet: ReadAgain(250ms)
  │ +250 ms: state() ──────────────────────▶ track 5, playing
  │ Landed ──────▶ │ Right (progress p): Resend, clock re-anchored at p
  │ ◀── PlaySide(position p), ScheduleTick, CheckLanding(300ms)
  │ play_side ─────────────────────────────▶ PUT shuffle, PUT repeat, PUT play {uris, offset 5, position p}
  │ (settle, announce)                     │
  │ +300 ms: state() ──────────────────────▶ track 5, playing
  │ Landed ──────▶ │ Verifying, Right: Settled
```

If no read in Priming shows track 5, `Resend` happens at the latest read before `since + 1.5 s`. If the read after the re-send is Wrong, the core emits `Mislanded` and the driver logs `warn!`; nothing more is sent (D1).

### Sequence: stale reads, then give up

```
  │ (times counted from the return of the side request)
  │ +300, +550, +800, +1050, +1300, +1550, +1800 ms: state() -> previous item, off the side
  │ Landed x7 ──▶ │ Inconclusive: ReadAgain ... then Settled (1800 + 250 >= 2000)
  │ normal poll at +10 s takes over (SETTLE window already over)
```

### Sequence: lift during priming

```
  │ ◀── Prime, CheckLanding(300ms)         │
  │ prime ─────────────────────────────────▶ PUT play {context}
  │ LiftNeedle ──▶ │ lift: landing = None, State NeedleUp
  │ ◀── Pause      │
  │ pause ─────────────────────────────────▶ PUT pause
  │ settle(): landing_pending() == false -> check_at = None
  │ (no re-send; a later resume sends the side's exact uris and arms a new landing)
```

## File Changes

| File | Action | Description |
|---|---|---|
| `crates/elepe-core/src/ports/playback.rs` | Modify | `PlaybackPort::prime` with default `Ok(())`; docs |
| `crates/elepe-core/src/testing/playback.rs` | Modify | `PlaybackCall::Prime { context_uri, track_uri, position_ms }`, recorded; fails with `fail_commands_with` like other commands |
| `crates/elepe-spotify/src/playback.rs` | Modify | `prime`, `prime_body`, a shared private `start_anywhere(&body)` for the no-active-device fallback used by `play_side` and `prime`; module docs gain a "Priming" section and the "never a context" line is narrowed to the side's request; `play_body` comment unchanged (still true) |
| `crates/elepe-spotify/tests/playback.rs` | Modify | wiremock tests for `prime` |
| `src-tauri/src/auth_backend.rs` | Modify | `UnavailablePlayback::prime` returns its error |
| `src-tauri/examples/side.rs` | Modify | `Logged::prime` prints and forwards, so the live gate sees the correction |
| `crates/elepe-core/src/turntable/landing.rs` | Create | Constants, `Verdict`, `landed_on`, `Landing`, `Stage`, `Step`, `holds_polls` |
| `crates/elepe-core/src/turntable/landing/tests.rs` | Create | Verdict table and step table |
| `crates/elepe-core/src/turntable/mod.rs` | Modify | Declare `landing`; re-export what the driver needs (`landing` constants are not needed by the driver) |
| `crates/elepe-core/src/turntable/types.rs` | Modify | `Observation::Landed`, `Observation::PrimeFailed`, `Observation::RequestReturned` (added 2026-12-18), `Effect::Prime`, `Effect::CheckLanding`, `Effect::Mislanded` |
| `crates/elepe-core/src/turntable/machine.rs` | Modify | `landing` field; armed in `start()`; `on_landed`, `on_prime_failed`, `resend`; poll hold in `on_snapshot`; cleared on exits; `landing_pending()` |
| `crates/elepe-core/src/turntable/record.rs` | Modify | `album_uri()` |
| `crates/elepe-core/src/turntable/tests.rs` | Modify | `Rig::apply` handles the new effects; `Rig::land(snapshot)` helper; `landing_at` |
| `crates/elepe-core/src/turntable/tests/landing.rs` | Create | Machine-level landing scenarios |
| `crates/elepe-core/src/turntable/tests/properties.rs` | Modify | At most one prime and two `PlaySide` per start; landing never sets `skipped` |
| `crates/elepe-core/src/turntable/tests/commands.rs` | Modify | Two exact-effect assertions gain `CheckLanding { after: 300 ms }` |
| `src-tauri/src/runtime/driver.rs` | Modify | `check_at`; `wait()` includes it; `check_landing()`; `execute` arms for `Prime`, `CheckLanding`, `Mislanded`; `settle()` clears `check_at` |
| `src-tauri/src/runtime/mod.rs` | Modify | Module docs mention the landing check |
| `src-tauri/src/runtime/tests/sim.rs` | Modify | `Call::Prime`; `prime()`; stubborn tracks; optional stale reads |
| `src-tauri/src/runtime/tests/landing.rs` | Create | Driver tests on paused time |
| `src-tauri/src/runtime/tests/{polling,faults,side}.rs` | Modify | Existing poll assertions account for the landing read (see Testing) |
| `src-tauri/tests/drop_needle_args.rs` | Unchanged | Must stay green unchanged |

No IPC, ts-rs bindings, UI, store or migration changes.

## Interfaces / Contracts

```rust
// crates/elepe-core/src/ports/playback.rs
/// Starts the album `context_uri` at `track_uri`, `position_ms` into it, and
/// then puts the side's player settings back (shuffle and repeat off).
/// Only for priming a track that the player did not start from a side's
/// URIs; it is never the request that plays a side. The default does
/// nothing: a device without that quirk needs no priming.
async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
    let _ = (context_uri, track_uri, position_ms);
    Ok(())
}
```

```rust
// crates/elepe-spotify/src/playback.rs
fn prime_body(context_uri: &str, track_uri: &str, position_ms: u32) -> Value {
    json!({
        "context_uri": context_uri,
        "offset": { "uri": track_uri },
        "position_ms": position_ms,
    })
}

async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
    self.start_anywhere(&prime_body(context_uri, track_uri, position_ms)).await?;
    self.reset_modes().await; // best effort, D4
    Ok(())
}
```

`start_anywhere` is today's `start(None)` plus the `NoActiveDevice` branch (list devices, re-send once by `device_id`). `play_side` keeps its own mode logic around it (remember, `modes_set`, re-reset when no device was active). A failed prime request returns the error and resets nothing.

```rust
// crates/elepe-core/src/turntable/types.rs
pub enum Observation {
    // ...existing...
    /// A landing read answered. A failed read is `None`, like no device:
    /// both are inconclusive for a landing.
    Landed(Option<PlaybackSnapshot>),
    /// The priming request failed.
    PrimeFailed(PortErrorKind),
    /// A request that starts the player on a track (`PlaySide` or `Prime`)
    /// returned. The landing bounds and the settle window count from this
    /// instant. Added 2026-12-18 after the first live gate run.
    RequestReturned,
}

pub enum Effect {
    // ...existing...
    /// Start the album as a context at one track, to prime it. Never the
    /// side's queue: a `PlaySide` always follows.
    Prime { context_uri: String, track_uri: String, position_ms: u32 },
    /// Read the player once, `after` from when the request before this
    /// effect returned, and report it as `Observation::Landed`. Replaces any
    /// landing read scheduled earlier.
    CheckLanding { after: Duration },
    /// The correction did not take: the side plays on from `found`. For the
    /// log only.
    Mislanded { side: char, requested: usize, found: usize },
}
```

```rust
// crates/elepe-core/src/turntable/landing.rs  (tunable; confirmed by the live gate)
pub const FIRST_READ: Duration = Duration::from_millis(300);       // after a side request returns
pub const REREAD: Duration = Duration::from_millis(250);           // while inconclusive
pub const GIVE_UP: Duration = Duration::from_secs(2);              // after the side request returned
pub const PRIME_FIRST_READ: Duration = Duration::from_millis(300); // after the prime returns
pub const RESEND_BY: Duration = Duration::from_millis(1_500);      // after the prime returned
const _: () = assert!(GIVE_UP.as_millis() <= SETTLE.as_millis());

pub enum Verdict { Right, Wrong { found: usize }, Inconclusive }
pub fn landed_on(layout: &SideLayout, requested: usize, snapshot: Option<&PlaybackSnapshot>) -> Verdict;

pub struct Landing { track: usize, position_ms: u32, since: Duration, stage: Stage }
enum Stage { Checking, Priming, Verifying }
pub enum Step { Settled, ReadAgain(Duration), Prime, Resend, Accept { found: usize } }

impl Landing {
    pub fn new(track: usize, position_ms: u32, now: Duration) -> Self;
    /// The latest request returned at `now`: every bound counts from here.
    pub fn request_returned(&mut self, now: Duration);
    /// The requested track was read playing, `progress_ms` into it, at `at`.
    pub fn note_progress(&mut self, progress_ms: u32, at: Duration);
    /// Where to send the side again: the latest right read's progress plus the
    /// time since it, or the position of the start when no read was right.
    pub fn resend_position_ms(&self, now: Duration) -> u32;
    pub fn step(&mut self, verdict: Verdict, now: Duration) -> Step;
    pub fn holds_polls(&self, now: Duration) -> bool;
}
```

```rust
// crates/elepe-core/src/turntable/machine.rs
/// A landing read is expected: a side was started and its landing is not
/// settled yet. The driver drops its landing timer otherwise.
pub fn landing_pending(&self) -> bool;
```

### Driver timer schedule

| Event | Driver action |
|---|---|
| `Effect::CheckLanding { after }` | `check_at = Instant::now() + after` (replaces) |
| `wait()` | sleeps until `min(poll_at, tick_at, check_at)` |
| Timer wake with `check_at <= now` | `check_landing()`: clear `check_at`; return if `!landing_pending()`; `state()`; feed `Landed(snapshot or None)` at `observed_at(sent, received)`; if effects: `execute`, `settle`, `announce` |
| Timer wake otherwise | `poll()` as today |
| `Effect::PlaySide` | `playback.play_side(..)`; on return `observe(RequestReturned)` at the instant it returned, on error `PlayFailed` |
| `Effect::Prime` | `playback.prime(..)`; on return `observe(RequestReturned)`, on error `warn!` and queue the core's reaction to `PrimeFailed(kind)` |
| `Effect::Mislanded` | `warn!` |
| `settle()` | also clears `check_at` when `!landing_pending()` |

Resulting timeline (from the request's return, with instant answers): right landing reads at 300 ms. Stale reads at 300, 550, 800, 1050, 1300, 1550, 1800 ms, then give up. Prime at the first Wrong read; prime reads every 250 ms from 300 ms after it returned; re-send on the first Right read, at that read's progress, or at the last read that fits before 1.5 s after the prime returned, from the position of the start.

### Logging

| Where | Level | Message (no URIs, titles or account data) |
|---|---|---|
| Driver, executing `Prime` | `info!` | the side started on another track; priming the requested one |
| Driver, `prime` error | `warn!` with `kind` | the priming request failed; the side plays on |
| Driver, `Mislanded` | `warn!` with side letter and 1-based track numbers | the needle landed on another track again; the side plays on |
| Driver, landing read error | `debug!` with `kind` | could not read where the needle landed |
| Adapter, mode reset after prime fails | `debug!` (existing `reset_modes`) | could not reset a player mode |

## Testing Strategy

Strict TDD: each row is written red first, in this order, inside its slice.

| Layer | What to test (red order) | Approach |
|---|---|---|
| Adapter unit | 1. `prime_body` has `context_uri`, `offset.uri`, `position_ms` and no `uris` | `#[test]` in `playback.rs`, next to the `play_body` test |
| Adapter integration | 2. `prime` sends exactly that body to `PUT me/player/play`. 3. Then `shuffle=false`, then `repeat=off`, in that order, after the play. 4. No `GET me/player` (does not touch remembered modes). 5. `NoActiveDevice` lists devices and re-sends once by `device_id`, then resets. 6. Any other error is returned and no mode is reset. 7. A failed mode reset does not fail `prime` | wiremock, `crates/elepe-spotify/tests/playback.rs`, existing request-order helpers |
| Fakes | 8. `FakePlayback` records `PlaybackCall::Prime` and honors `fail_commands_with` | unit test in `testing/playback.rs` or the core tests that use it |
| Core, verdict | 9. `landed_on` table: right; wrong on side while playing; paused on side; absent snapshot; no track; off side; duplicate URI of the requested track | table test, `landing/tests.rs` |
| Core, step | 10. Step table: every row of Decision 5, with boundary instants (an inconclusive read at 1749 ms reads again, at 1750 ms gives up, since `now + REREAD < since + GIVE_UP` decides; the same rule at the 1.5 s Priming bound re-sends); every bound counts from `request_returned`, a slow request included; `resend_position_ms` is the latest right read plus the time since it, else the position of the start; `holds_polls` true only in Priming before `RESEND_BY` | table test, pure, fake instants |
| Core, machine | 11. Drop emits `CheckLanding(300 ms)` after `ScheduleTick` (update the two `commands.rs` assertions). 12. Right `Landed` emits nothing. 13. Wrong emits `[Prime{album uri, track uri, 0}, CheckLanding(300 ms)]`. 14. Priming Right emits `[PlaySide{same uris, offset, position = the read's progress}, ScheduleTick, CheckLanding]` and re-anchors the clock (position after the re-send counts from it, started at that progress, and the next poll does not read a skip); a slow request moves the give-up, re-send and settle bounds to its return. 15. Verifying Wrong emits `[Mislanded]` and then nothing for any further `Landed`. 16. `PrimeFailed` clears the landing, no fault, no effects. 17. Resume primes at the resume position and re-sends from where the read puts the track (the resume position when no read was right). 18. Lift and eject clear the landing; a later `Landed` emits nothing; `landing_pending()` false. 19. A poll during Priming is ignored; after `RESEND_BY` it is not. 20. Corrected drop on track 0 that runs out logs `skipped: false`, `completed: true`. 21. `Landed` outside `Playing` emits nothing | `Rig` with `FakeClock`, `turntable/tests/landing.rs` |
| Core, properties | 22. For any sequence of `Landed` snapshots (right, wrong, stale, paused, absent) and instants after a drop: at most one `Prime` and at most two `PlaySide` per start; `skipped` unchanged by `Landed`; landing always settles within `GIVE_UP + RESEND_BY + GIVE_UP` of the drop | proptest, `turntable/tests/properties.rs` |
| Driver | 23. A right drop: plays once, one read at 300 ms, nothing else in the first 2 s. 24. A stubborn track: call order `Play, State, Prime, State.., Play, State`; prime at 300 ms; re-send no sooner than 300 ms and no later than 1.5 s after the prime, at the position the read showed; the view shows the requested track. A side request that takes 1.5 s still gets reads until 2 s after it returned. 25. A track that stays stubborn: one `Prime`, two `Play`, then nothing more; side plays on; no fault. 26. Prime failure: no re-send, no fault. 27. Lift during priming: `Pause`, no second `Play`, no further reads. 28. Resume on a stubborn track: the prime carries the resume position and the re-send continues from the read. 29. After a correction the side runs out by itself, the runout pause comes, and no `FOREIGN` item is read before it. 30. Stale reads (sim reports the previous item for 1.5 s): no prime, reads stop at the bound | `SimPlayer` on `start_paused` Tokio time, `runtime/tests/landing.rs` |
| Driver, existing | The landing read is a real `state()` call, so: `faults.rs:42` expects `[ms(300), secs(10), secs(20)]`; `polling.rs` cadence test drops reads before `SETTLE` from its gap check and gains `ms(300)`; `polling.rs` rate-limit and quota tests script their failure after `elapse(ms(300))` so it still hits the first poll; `side.rs:229` count goes from 3 to 4 | explicit updates in the slice that wires the driver; each keeps its original meaning |
| Contract | `src-tauri/tests/drop_needle_args.rs` unchanged and green | existing |

`SimPlayer` additions: `Call::Prime { context_uri, track_uri, position_ms }`; `set_stubborn(track_uri, instead: usize)`: a `play_side` whose offset points at that URI starts index `instead`, until a `prime` of that URI heals it (or `set_stubborn_forever` for row 25); `prime` plays the track alone from `position_ms`, the closest the sim gets to a context; `set_stale_reads(duration)`: `state()` reports the previous item for that long after each start.

### USER live gate (maintainer-owned; agents never tick these)

Runs on the release build and the `side` example (`--driver --from-track N --play`, which plays real audio: ask before running). A track heals after one prime, so each failing track gives exactly one observation; the gate starts with a fresh scan.

1. **Scan.** Like the probe: last track of side A and first track of side B across many albums, through the driver, until wrong starts appear. Keep every `Logged` timeline.
2. **Timing and sound (D3).** On each wrong start: the requested track is heard within about 1 s of the drop; the timeline shows Play, read, Prime, reads, Play, read; tune the constants in `landing.rs` if the timeline says so.
3. **Order and runout.** After a corrected drop: shuffle and repeat are off; the side stops by itself at runout, no track of the next side or any other content is heard.
4. **History (D2).** Some minutes after a primed drop: Spotify's recently played and Elepé's recently-played import do not show the sub-second primed start. Required before the 1.1 release.
5. **Right landings.** A few normal drops and resumes sound exactly as before.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification, or process-integration boundary. The only external effect is one more Spotify Web API request type over the existing rate-limited client, covered by the D2 live check.

## Migration / Rollout

No migration required. Nothing is persisted; no IPC change.

### Chain forecast (400-line budget)

Authored changed lines, tests included. The estimate is above the proposal's (about 850) because the core now owns the schedule and its tests, and because existing driver poll assertions need updating.

| Slice | Content | Lines | Ships |
|---|---|---|---|
| 1 | Port `prime` with default; `SpotifyPlayback::prime`, `prime_body`, `start_anywhere`, docs; `FakePlayback` `Prime`; `UnavailablePlayback`; `Logged`; adapter unit and wiremock tests | about 230 | Dormant: nothing calls `prime` |
| 2 | `turntable/landing.rs`: constants, `Verdict`, `landed_on`, `Landing`, `step`, `holds_polls`; verdict and step table tests | about 270 | Dormant: not wired |
| 3 | Core wiring: types, `machine.rs`, `record.rs`, `Rig`, machine and property tests, the two `commands.rs` updates; driver gets compile-only no-op arms for the three new effects | about 380 | Dormant: the core emits `CheckLanding` but the driver ignores it, so no `Landed` arrives and `holds_polls` never triggers |
| 4 | Driver `check_at`, `check_landing`, effect execution, `settle`; `SimPlayer` stubborn and stale modes; driver tests; existing driver test updates | about 330 | Live behavior |

Total about 1,210. Three slices (merging 2 and 3) would put the core slice at about 650, over budget; four slices keep every slice under 400. Each slice builds, passes all gates and is revertible alone. The maintainer picks the chain strategy at the tasks phase (`ask-on-risk`).

### Rollback

- Revert slice 4 alone: the driver stops executing `CheckLanding` and `Prime` (back to no-op arms), so no landing read, prime or re-send ever happens. The core's pending landing expires by time and never holds polls past 1.5 s, and only in Priming, which is unreachable.
- Full rollback: revert the chain's merges in reverse order; the delta spec goes with them.

## Open Questions

- [x] Resolved (maintainer, 2026-12-18): keep the existing drift rule. Skip accounting after an accepted failed correction (D1): this design leaves the existing drift rule in charge, so if the side plays on from a later track, the first poll can mark a forward jump (tracks were really not heard). The spec only protects a corrected landing. Non-blocking; confirm at tasks or verify.
- [ ] M2 pressings: the prime uses the record's `album.uri`. Cross-album pressings will need each track's own album URI (`Track` has none today). Out of scope.
- [ ] Whether the http client turns a `429` on a landing read into an immediate error or a wait; either way the read is inconclusive and bounded by 2 s. Non-blocking.
