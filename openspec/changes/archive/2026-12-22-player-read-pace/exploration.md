# Exploration: player-read-pace

[V] means verified in the code or an official page. [A] means assumed or inferred. Read counts are computed from the code with zero round trip, not measured.

## Current state

### Where player state is read

| Source | What it sends | Evidence |
|---|---|---|
| Driver poll | `GET me/player` | [V] `src-tauri/src/runtime/driver.rs:233-266` |
| Landing check | `GET me/player` 300 ms after a start returns, again every 250 ms while inconclusive, up to 2 s; also after a correction | [V] `driver.rs:273-299`, `crates/elepe-core/src/turntable/landing.rs:61-73` |
| Volume read | `GET me/player`, plus `GET me/player/devices` when there is no active device | [V] `crates/elepe-spotify/src/playback.rs:561-569` |
| Volume read triggers | Deck mount and login, **every window focus**, album change (load, eject), needle going down | [V] `ui/src/features/turntable/volume/FaderContainer.tsx:63-88` |
| Shuffle and repeat | One `GET me/player` before the first side played on a record; a second if there was no device | [V] `playback.rs:480-494` |
| Recently played | Not `me/player`: at start and every 15 min (5 min after a failure, 1 h on quota) | [V] `src-tauri/src/runtime/poller.rs:15-27,83-91` |

Drop sends mode writes and `play`. Lift sends only `pause`. Choose track, choose side and flip send nothing. Eject sends `pause` if playing and restores the modes. None of these schedules a poll unless the resulting state is Playing or Runout ([V] `driver.rs:400-426`, `machine.rs:222-321`).

### Interval per phase

| Phase | Driver reads | Evidence |
|---|---|---|
| Idle, cued, needle up | **None** | [V] `driver.rs:150-154,408-411` |
| Playing | `remaining on the side / 2`, clamped to 1 s to 10 s. So 10 s until 20 s remain, then it tightens | [V] `clock.rs:22-27,115-119`, `machine.rs:127-138` |
| Track boundary | Nothing special | [V] same |
| End of side | One forced read at end + 1.5 s | [V] `machine.rs:607-617` |
| Runout | Every 30 s, **with no end** | [V] `machine.rs:128-133` |
| No device | Playing before the tail lifts the needle, so reads stop. In runout they continue | [V] `machine.rs:349-354,211-216` |
| Minimized, hidden, background | No difference. The driver knows nothing of the window | [V] `driver.rs:158-186`; window events only refit (`window.rs:587-592`) |
| Failed pause | Next poll after 1 s | [V] `driver.rs:324-329,414-423` |
| Quota refusal on a poll | Polls off for a fixed 1 h (`Retry-After` ignored); the forced end read still runs | [V] `driver.rs:20,255-258` |
| 429 on a poll while playing | Next poll delayed by `Retry-After`, or 10 s | [V] `machine.rs:460-462` |
| Machine asleep | Nothing runs; overdue timers fire after wake. Whether the monotonic clock counts sleep time on Windows is not established | [A] |

`polling_suspended` reaches the UI bindings, but I found no UI code that acts on it ([V] search of `ui/src`; only fixtures).

### Counts today

| Case | Reads of `me/player` |
|---|---|
| One 22 min side | 130 at 10 s, 6 in the tail, 1 landing: **about 137**. Plus 1 mode read (first side) and 1 volume read: about 139 |
| One hour of playing | **about 375** |
| Runout | **120 an hour** |
| 8 h at runout, machine awake | **960** |
| Idle, cued, needle up | 0, plus 1 per window focus |

The earlier estimates (135, 120, 960) hold.

### What each read is for, and how late it may be

| Behaviour | Needs periodic reads? | What a late read costs |
|---|---|---|
| End of side, clean stop (crossfade off) | No: the clock and the forced read do it | Nothing while the forced read stays |
| End of side, player stuck (crossfade on) | No: forced read pauses it | Nothing. The last track is left out of recently played anyway ([V] archived `runout-last-track-history/design.md`) |
| Pause made in Spotify | Yes | UI keeps "playing". **If unseen until the tail, the side is logged as completed** (see below) |
| Skip or seek in Spotify | Yes | `skipped` set late. A forward skip that ends the side early and is unseen can end as completed |
| Spotify closed or device gone | Yes | "No device" late. In the last interval it is judged a runout, completed |
| Something else played | Yes | Elepé **pauses** the listener's other music, up to one interval later |
| Music started while at runout | Yes, 30 s | It is paused, including music the listener chose much later or on another device ([V] `machine.rs:211-216`) |
| Volume shown | Weakly | Cosmetic; focus already re-reads it |
| History of tracks heard | No | Comes from the separate recently-played poller |
| Shuffle and repeat restore | No | One read at the first drop |
| Side `ended_at` | Detection time | Off by up to one interval |

Two corrections to the premises:

- **A late read at runout cannot let Spotify play the next side.** Only the current side's URIs are sent ([V] `playback.rs:411-417`). What could follow is autoplay or a user queue. Autoplay after a URI list has never been observed ([V] spec "Runout" and archived exploration).
- **Nothing releases the turntable when something else plays.** The side goes to Runout and the record stays. Modes are restored only on eject ([V] `driver.rs:206-214`).

**History risk.** `clock::read` treats any stopped player as `Ended` when `max(estimate, measured)` is in the tail ([V] `clock.rs:217-223`). A pause made mid-side and first seen after the clock reaches the tail is therefore logged `completed = true`. The window is at most 10 s today and grows with the interval. A laptop that sleeps mid-side could hit the same path [A].

### What the local clock already knows

Position, current track, track boundaries and the end of the side ([V] `machine.rs:109-121`, `ui/src/features/turntable/turntableState.ts:196-209`). Reads in the middle of a track only detect outside actions. When nothing outside happens, all of them are redundant.

## The path of a 429

1. `Retry-After` is parsed as seconds and capped at 7 days ([V] `http/client.rs:44,408-413`).
2. `classify`: reason `QUOTA_EXCEEDED` is a quota; any other 429 is a rate limit ([V] `api_error.rs:77-93`). The quota shape is still unconfirmed live ([V] `api_error.rs:8-11`).
3. Quota: per-`RequestKind` pause, background only. Interactive requests never read it ([V] `client.rs:337-352`, `limiter.rs:165-172`).
4. **Plain 429, the defect:** `self.limiter.block_for(wait + jitter)` runs for every request, whatever its priority or path ([V] `client.rs:285-287`). `blocked_until` applies to everyone ([V] `limiter.rs:138-142,173-175`).
   - Length: `Retry-After` (1 s if missing), up to 7 days, in memory only, so a restart clears it.
   - Over 30 s left: play, pause and volume fail at once without sending ([V] `client.rs:62-69`, `limiter.rs:129-131`).
   - 30 s or less: they sleep, then send. Up to 3 retries.
   - A 429 on the **recently-played poller or the shelf** blocks play and pause too.
5. What the listener sees:
   - Drop: needle back up, "Too many requests. Wait a moment." ([V] `machine.rs:188-192`, `turntableState.ts:132-138`).
   - Volume: the fader reports the same fault.
   - **Lift or eject: nothing.** The needle shows up while Spotify keeps playing. `PauseFailed` is dropped by the UI sink ([V] `driver.rs:324-329`, `turntable_host.rs:42-49`), and `settle` cancels the retry because needle up is not pollable ([V] `driver.rs:408-411`).
6. The driver awaits each request inline, so a poll sleeping through short waits and retries delays a lift queued behind it ([V] `driver.rs:158-171`, `client.rs:257-300`).

**Related finding.** After the side's end, a poll error that neither stops playback nor sets a back-off (network, 5xx, unexpected) leaves the state Playing with 0 remaining, so it polls **every 1 s with no bound** ([V] `machine.rs:459-470`, `clock.rs:117-118`). With 5xx each poll also retries 3 times.

**Is a command during `Retry-After` allowed?** The docs neither allow nor forbid a different, user-initiated request. They say: "read the `Retry-After` header and wait the specified number of seconds before retrying the request" and "Limit the number of retries to a small number". For quota they are stricter: "stop sending requests to the affected endpoints and don't retry automatically." Reading that one press may send one different request is [A].

## External facts

- [V] [Rate limits](https://developer.spotify.com/documentation/web-api/concepts/rate-limits): a 429 without `reason` is a rate limit; "Rate limits are based on how many requests are sent within a short period of time." No numbers are published. The page as fetched does not mention a rolling window.
- [V] [Get playback state](https://developer.spotify.com/documentation/web-api/reference/get-information-about-the-users-current-playback): `progress_ms` is "Progress into the currently playing track or episode. Can be `null`." `timestamp` is "when playback state was last changed (play, pause, skip, scrub, new song, etc.)". Elepé ignores `timestamp` and does not read `item.duration_ms` ([V] `playback.rs:11-13,117-155`).
- Push: I found no official Web API webhook or event stream [A, absence]. [Soloist's WebSocket API](https://developer.spotify.com/documentation/soloist/reference/websocket-api) belongs to a separate playback app and does not replace control of the desktop app.
- Windows: [`GlobalSystemMediaTransportControlsSessionManager`](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssessionmanager) gives [V] sessions of other apps; each session raises `PlaybackInfoChanged`, `TimelinePropertiesChanged` and `MediaPropertiesChanged` ([session](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession)), from Windows 10 1809, capability `globalMediaControl`. Limits [A]: this PC only (not a side playing on a phone or speaker); I saw no Spotify URI in the listed API, so it could not identify an off-side item; Spotify's update behaviour is unknown. It could only be a "read now" hint, as a new adapter behind a new port, outside `elepe-core`.

## Specs, tests and constants that pin the pace

| Where | What |
|---|---|
| `turntable-playback` "Clock" | "polling adapted near the last track's end and on rate limiting" (no numbers) |
| `turntable-playback` "Runout" | Off-side item paused "at the first poll that sees it"; "Something that starts after a clean stop is paused again"; "A player that is not playing while the clock is in the tail ... MUST be a runout" |
| `turntable-playback` "Volume control" | "the driver polls lazily while a side plays"; "External change is reflected" |
| `turntable-playback` "The needle lands where it was dropped" | Landing timings; "the normal polling of the clock takes over" |
| `turntable-playback` "Needle lift", "Device and error handling" | Affected by the 429 and failed-pause work |
| `album-shelf` "Quota pause", "Rate-limit resilience" | "Play, pause and volume MUST NOT be stopped by any quota pause"; honour `Retry-After` on 429 |
| `listening-history` "Heard in full" | Affected by the history risk |
| Constants | `MIN_POLL`, `MAX_POLL`, `IDLE_POLL`, `RUNOUT_TAIL_MS`, `RUNOUT_GRACE_MS`, `FINAL_CHECK_DELAY` (`clock.rs`); `QUOTA_SUSPENSION` (`driver.rs:20`); `max_wait` 30 s, `max_retries` 3 |
| Core tests | `turntable/clock/tests.rs:118,143`, `clock/properties.rs`, `tests/observation.rs:380-425`, `tests/scenarios.rs:200,604-607` |
| Runtime tests | `runtime/tests/polling.rs` (10 s pace, 10 and 55 s back-off, 151.5 and 181.5 s runout); `landing.rs`, `side.rs`, `faults.rs` also read poll instants |
| HTTP tests | `crates/elepe-spotify/tests/http.rs:170-219` (`a_429_blocks_later_calls_globally` pins the defect), `:873` |

## Interplay with open changes

- `local-log`: Phase 1 is ticked; Phases 2 to 7 are open. Phase 2 edits log lines in `driver.rs`, `client.rs` and `playback.rs` ([V] its `design.md:139-158`), so expect small conflicts and stale line numbers. Its log would also show refusals during a live check, with no telemetry.
- `release-identity`: open items are 5.4 (USER), 6.1 and 6.2. No file overlap found. Better closed first so its verification does not include this work.

## Affected areas

- `crates/elepe-core/src/turntable/clock.rs`: interval cap, paused-against-ended verdict.
- `crates/elepe-core/src/turntable/machine.rs`: pace, bounded runout watch, errors past the end.
- `src-tauri/src/runtime/driver.rs`, `view.rs`: a "look now" request, pause retry.
- `src-tauri/src/lib.rs` or `window.rs`: focus to driver.
- `crates/elepe-spotify/src/http/{client,limiter}.rs`, `playback.rs`: split the block.

## Approaches

Side = 22 min. All keep the landing read and the forced end read.

| | A. Longer cap | B. Cap, focus read, bounded runout (recommended) | C. Pace by visibility | D. Aggressive |
|---|---|---|---|---|
| Idea | Playing cap 30 s | A, plus read on focus; runout watched 5 min, then only on focus or press | 10 s visible, 60 s minimized; runout as B | 60 s cap, or a read at each track boundary |
| Per side | about 50 | about 50 | visible 137, minimized about 29 | about 30 to 35 |
| Per playing hour | about 140 | about 140 | 375 or 80 | about 80 to 95 |
| Runout per hour | 120 | 10 per runout, then only focus | same as B | same as B |
| 8 h overnight | 960 | **about 10** | about 10 | about 10 |
| Worst visible delay | 30 s | 30 s; near 0 once Elepé is focused; after 5 min at runout, other music is not paused | 10 or 60 s | 60 s |
| History risk | Window 10 to 30 s | Same; lower with the verdict fix | Window up to 60 s when minimized | Window 60 s |
| Runout risk | Very low | Low: a late autoplay after 5 min goes unseen | Low | Low to medium |
| Size (changed lines, with tests) [A] | 100 to 180 | 300 to 450 | 400 to 550 | 350 to 500 |

- Reading only near the end (about 8 per side) is rejected: skips, pauses and other playback would go unseen for the whole side.
- Events from the Windows media session are a later idea: large, Windows only, and unproven. It belongs in `docs/v2-ideas.md`.
- C saves nothing for someone who keeps the record player visible, which is a likely way to use it [A].

**Plain 429, alongside any approach:**

- Keep two waits: one for background and player reads, one for commands. A background or read refusal does not block commands.
- A press sends its request once, even during a wait. If that is refused, commands wait too.
- Player reads never sleep or retry inside the driver; they are rescheduled.
- A failed pause is retried after the wait and the listener is told.

## Recommendation

**B, plus the verdict fix, plus the 429 split.** It cuts a side from about 137 reads to 50, a playing hour from 375 to 140, and a night at runout from 960 to about 10.

The verdict fix is this: a stopped player on a side track, with a measured position outside the tail and not the clean-stop shape (first track at 0), is Paused even if the clock says tail. It does not cover a forward skip or a vanished device; those keep a 30 s window.

Suggested slices, since the total may exceed 400 lines: (1) verdict fix, 30 s cap, focus read, errors past the end; (2) bounded runout watch; (3) 429 split and pause retry.

## Decisions for the maintainer

1. **How often should Elepé look while a side plays?** Recommended: every 30 s. Other options: 60 s, or keep 10 s. The cost is that a pause or skip made in Spotify can take 30 s to show.
2. **At the runout, how long should Elepé keep watching?** Recommended: 5 minutes, then only when you return to Elepé or press a key. After that it no longer pauses music you start in Spotify. Other option: keep watching every 5 minutes.
3. **Should Elepé look when you return to its window?** Recommended: yes, at most once every 5 s.
4. **Should this change also stop a paused side from counting as heard?** Recommended: yes, because slower reads make the fault more likely.
5. **After Spotify says "slow down", should play, pause and volume still try?** Recommended: yes, once per press.
6. **If a pause does not reach Spotify, what happens?** Recommended: say so on the display and try again when the wait ends.
7. **Before or after the local log?** Recommended: after `local-log` Phases 2 to 4, if the first installer allows it, so live checks can be read from the log. Otherwise do this first.

## What only a live check can prove

- **Smallest one that matters:** pause Spotify in the middle of a side, wait 10 minutes, read `me/player` once. It confirms that a paused player still reports its track and position, which the verdict fix depends on. It needs the maintainer's permission and was not run.
- Optional: sleep the PC mid-side and wake it after the side would have ended, to see whether it is logged as completed.
- Not provable safely: Spotify's real rate limit, or how long its `Retry-After` can be. Do not provoke it.

## Risks

- History: a longer interval widens the false "completed" window. The fix covers pauses, not forward skips or a vanished device.
- The runout watch change alters spec behaviour and needs deltas.
- The 429 split could send a request while Spotify still asks to wait; the docs do not say this is allowed for commands.
- Fewer reads do not prove any limit will be avoided, because the numbers are unpublished.

## Ready for proposal

Yes, once the decisions above are taken.

## Checked by the orchestrator

Read again in the code on 2026-12-22 and confirmed: the shared block of a plain 429 (`client.rs`, `limiter.rs`), the failed pause that nobody retries or shows once the needle is up (`driver.rs`, `turntable_host.rs`), the stopped player judged as an ended side when the clock is in the tail (`clock.rs`), and the endless reads every 30 s at the runout, each of which pauses whatever plays (`machine.rs`).

Decision 7: the maintainer had already set the order, this change before `local-log` Phase 2. It stands.
