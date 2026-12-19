# Exploration: side-start-reliability

Written by the orchestrator from the `sdd-explore` result of 2026-12-18. The phase agent had no file-write tool. Its Engram copy is `sdd/side-start-reliability/explore`.

## The problem

Verified live on 2026-12-18 on the release build, with the Spotify desktop app on Windows and a Premium account.

- On a drop, Elepé sends one `PUT /me/player/play` with `{"uris": <the side's track URIs in order>, "offset": {"position": n}, "position_ms": 0}`.
- For some specific tracks, Spotify answers 2xx but starts a different track. This happened every time:
  - FILIPENSES, side A, "NO se XQ" (offset 5 of 6): track 0 starts.
  - My Beautiful Dark Twisted Fantasy, side B, "All Of The Lights" (offset 0): the next track, Monster, starts.
  - Other tracks on the same sides start correctly.
- A temporary probe played about 3 s per case. It gave the same results for both albums:
  1. Side list with offset by position, today's request: the wrong track.
  2. Side list with offset by uri: the wrong track.
  3. The track alone: nothing plays.
  4. `context_uri` set to the album, with offset by uri: the correct track. On FILIPENSES the context came back with `shuffle_state=true`.
  5. Request 1 again, right after request 4: the correct track.
- `GET albums/{id}/tracks?market=from_token` shows `is_playable=true`, no `linked_from` and the same URIs for every track of both albums. So the cause is not market availability or relinking.
- A related public report says a `uris` list does not reliably start the requested item. The only workaround in it is a second play call after about 300 ms: <https://community.spotify.com/t5/Spotify-for-Developers/PUT-me-player-play-with-ordered-uris-array-does-not-reliably/td-p/7534291>.
- Second, smaller issue: a track the listener has hidden in Spotify comes back as `is_playable=false`, `restrictions.reason="market"`. Elepé never reads that field. So the track goes into a side, and Spotify skips it silently. This was seen on Quevedo's *Underwater*, track #9, "Los oídos cambian".

## Current state

### The drop path

1. The UI calls `dropNeedle` (`ui/src/ipc/client.ts`), which invokes `turntable_drop_needle` with no arguments. The track was cued earlier by `turntable_choose_track`, which plays nothing.
2. `TurntableService::drop_needle` (`src-tauri/src/commands/turntable.rs:216`) sends `Command::DropNeedle{track:None}` to the driver and waits for the reply view.
3. In the core (`crates/elepe-core/src/turntable/machine.rs`):
   - From `Cued`, `drop_cued` calls `drop_on_track`, which sets `skipped = (target != 0)`.
   - From `NeedleUp`, `resume` uses `locate(clock)` for the track and the offset into it.
   - Both end in `start()`, which returns `[PlaySide{uris, offset: track, position_ms}, ScheduleTick{expected_end+750ms}]`.
4. `driver.rs` `execute` awaits `playback.play_side(...)`. This blocks the driver loop. Only an error becomes `Observation::PlayFailed`. Then `settle()` plans the first poll, and `announce()` shows the requested track.
5. `crates/elepe-spotify/src/playback.rs` `play_side`:
   - On the first side, it reads the player once to remember the listener's shuffle and repeat.
   - `reset_modes` turns shuffle off, then repeat off.
   - It sends `PUT play` with `play_body`. Only `NoActiveDevice` leads to the device list and one re-send by `device_id`.
   - A 2xx answer is trusted. Nothing reads the player afterwards.
   - The wiremock test `turns_shuffle_and_repeat_off_before_the_side_starts` pins the order.

### How a wrong start is treated today

- **First poll:** it comes after half the time left on the side, clamped to 1 to 10 s (`poll_interval`, with `MIN_POLL` 1 s and `MAX_POLL` 10 s). On any side longer than 20 s that is 10 s. The wrong track stays on screen that long.
- **Settle window:** `on_snapshot` (`machine.rs:300`) ignores snapshots for `SETTLE` = 2 s after `started_at`.
- **Track match:** `read()` (`turntable/clock.rs:162`) matches the reported URI against the expected track (`index_of(uri, expected_track)`).
  - Any URI on the side is accepted. The clock is re-anchored, so a wrong start that lands on the side reads as "the listener moved the needle".
  - Only a URI that is not on the side reads as `RunoutCause::OffSide`.
- **Skips:** `skipped` is set only on a forward drift above 3 s (`jumped_forward`).
  - In the Monster case, a drop on the first track is counted as a skip.
  - In the FILIPENSES case, `skipped` was already true from `target != 0`.
- **Resume:** it sends the same request, so it is exposed the same way.
- Nothing models "the needle landed in the wrong groove".

### Existing test seams

- **Core:** `Rig`, `Device` and `snap()` in `turntable/tests.rs`. `tests/observation.rs` covers settle, drift, skip and off-side. `tests/scenarios.rs` has 33 `play_side`/`PlaySide` uses. `clock/tests.rs` covers `read()`.
- **`FakePlayback`:** in `crates/elepe-core/src/testing/playback.rs`.
- **`SimPlayer`:** in `src-tauri/src/runtime/tests/sim.rs`, on paused Tokio time. It always starts exactly the requested offset and has no stubborn-track mode yet.
- **`src-tauri/tests/drop_needle_args.rs`:** asserts the exact `PlaybackCall::Play` list. It stays green if a normal drop adds no call.
- **Adapter:** `crates/elepe-spotify/tests/playback.rs` pins the exact body, the absence of `context_uri`, and the order of the requests.

### Spec in force (`surco-v1-foundation`)

- `turntable-playback`: "Play a side" and "Choose a track" both say the system MUST NOT use an album context.
- `design.md:72`: the port row records that an album context was rejected.
- `design.md:496`: Spotify stops by itself after the `uris` list, and the runout pause is only a safety net.
- `album-shelf` and `side-packing` say nothing about unplayable tracks.

## Problem 1: the wrong track starts

The Spotify reference describes `offset` for a `context_uri` of an album or playlist. It does not promise it for `uris`: <https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback>.

### Approaches

| # | Approach | Pros | Cons | Effort |
|---|---|---|---|---|
| a | Verify after play. On a mismatch, prime with the album context, then re-send the side list | Matches the verified fix (probe 4, then 5). A normal drop costs one extra read and is not audible. The side still plays from its own `uris`, so Spotify stops by itself and the order is untouched | The wrong track is audible for the check delay. A primed drop stutters briefly. Needs the album URI and a new port method. Needs a narrow exception to "no album context" | Medium |
| b | Always play via album context with `offset.uri` | One request | **Rejected**: see below | High and regressive |
| c | Offset by `uri` instead of position | Tiny | The probe shows it does not fix the problem. Duplicate URIs on a side make it ambiguous | Low and useless |
| d1 | A plain second `play` after about 300 ms (the community workaround) | No album context, no port change, no spec exception | Not shown to work yet. The probe repeated request 1 only after the context request | Low, if it works |
| d2 | Remember failing tracks for the session and prime them first | Removes the audible wrong track on repeats | Extra state. Helps only a second drop | Low, optional |
| d3 | Report a fault when the retry also lands wrong | Honest, no loop | A new `Fault`, which touches the IPC bindings and the UI text | Medium |

**Why (b) is rejected**

- **Bleed into the next side.** An album context runs past the side's last track, into the next album track or into Spotify's own continuation. Today the player stops by itself. With a context, Elepé learns about the end only by polling. The tick is at `expected_end + 750 ms`, and polling near the end is every 1 s. So about 1 to 2 s of the next side would be heard before `Effect::Pause`. This violates "Runout" and "Flip".
- **Shuffle.** The probe showed `shuffle_state=true` after the FILIPENSES context started. That comes after `reset_modes` has run, so the order could break.
- **Foreign tracks.** The context also holds tracks that are not on the side.
- **Spec impact.** It rewrites two spec rules and the design decision for every drop, not only for the failing tracks.

### Where (a) would live

| Placement | How | Pros | Cons |
|---|---|---|---|
| P1, adapter only | `play_side` sleeps, reads, primes and re-sends | Port trait unchanged. Easy wiremock tests | `play_side` needs the album URI. That touches the fakes, `SimPlayer`, `OnlyState`, `auth_backend`, the example and about 16 adapter tests. It also blocks the driver and the drop reply on every drop |
| P2, driver | A timer reads `state()` and calls a new port method | Does not block the reply | The quirk logic sits in the shell, outside the pure core |
| **P3, core + driver (recommended)** | The driver schedules a check after any `PlaySide` and feeds a new `Observation::Landed(snapshot)`. The pure core returns `Effect::Prime` then `PlaySide`, once, guarded by a `retried` flag | Pure and property-testable with `Rig`. The core already knows `Record.album.uri`. A normal drop emits nothing new, so `drop_needle_args.rs` and the existing assertions stay green. It can also stop a wrong landing counting as a skip | Most code. New `Observation` and `Effect` variants |

**Constraints for any placement**

- **Check delay.** The 2 s `SETTLE` is too slow. A guess is 600 to 800 ms after `play_side` returns. It has to be measured (open question 2).
- **Stale snapshots.** The stale state is usually the lifted, paused track. So "wrong" should mean `is_playing && uri != expected`, optionally with a progress consistent with `position_ms + elapsed`. A paused, absent or unrelated snapshot is inconclusive and left to the normal poll.
- **Hidden first track.** A hidden first track would always look wrong. The one-retry bound limits that, and fixing Problem 2 removes most cases.
- **What a primed drop sounds like.** The wrong track for the check delay plus the request time. Then the right track from 0, then a restart when the side list is re-sent. A resume at `position_ms > 0` should carry the same position in both requests.
- **Clock.** A correction of about 1.5 s leaves the clock ahead. It does not mark a skip, because only forward drift above 3 s does. The first normal poll re-anchors.
- **Request cost.** A normal drop adds one `GET /me/player`. A corrected drop adds two `PUT play`. The gap needed between the prime and the re-send has not been measured.

### Recommendation for Problem 1

1. Run one more probe first: request 1, then request 1 again after about 300 ms, on both failing tracks.
   - If it works, use d1. It keeps "no album context" fully true, needs no album URI and no new port method, and has the smallest spec change.
2. Otherwise use (a) with P3:
   - one retry;
   - a second failure is accepted with a `warn!`;
   - the album context is used only for a one-off prime, never as the side's queue.
3. Either way, keep the correction behind one effect, so that step 1 changes only the adapter and one core branch.
4. Reject (b) and (c). Treat d2 and d3 as follow-ups.

## Problem 2: hidden or unavailable tracks

### What changes

- **Library fetch** (`crates/elepe-spotify/src/library.rs`):
  - `ApiTrack` gets `is_playable: Option<bool>`.
  - `playable()` drops tracks with `Some(false)`. A track with the field missing stays playable.
  - `page()` adds `market` for `me/albums` and for `albums/{id}/tracks`.
- **Inline tracks.** The tracks inside `me/albums` may not carry `is_playable`. That needs a live check, or dropping the inline list at one extra request per album.
- **Relinking.** With `market`, Spotify may return a different `uri` plus `linked_from`. The player reports the new URI, so that is the one to store. It needs a test and a decision.
- **Store.** No schema change if the port filters, since `album_tracks` is rewritten on each upsert. A migration is needed only to show hidden tracks greyed out.
- **Packing.** No code change. Sides get shorter and can differ from the physical album's sides.
- **Spec.** A new `album-shelf` requirement: a track that is not playable is not pressed.
- **Staleness.** A track hidden after the last refresh is still sent and skipped.

### Docs

The Get Album Tracks reference: <https://developer.spotify.com/documentation/web-api/reference/get-an-albums-tracks>.

- `market` takes an ISO country code. With a user token, "the country associated with the user account will take priority".
- `from_token` is not mentioned there.
- `DEFAULT_SCOPES` has no `user-read-private`. Confirm that the stored token still works without it.

### Same change or a separate one?

Separate. It touches another layer, other specs and other test setup, and it can change an album's sides. Order: Problem 1 first. The two share no files.

## Affected areas (Problem 1, P3)

- `crates/elepe-core/src/turntable/types.rs`: `Observation::Landed` and `Effect::Prime`.
- `crates/elepe-core/src/turntable/machine.rs`: the landing state set in `start()`, handled in `observe`, plus the `retried` flag.
- `crates/elepe-core/src/turntable/clock.rs`: a pure `landed_on` next to `read()`.
- `crates/elepe-core/src/ports/playback.rs`: one new default method.
- `crates/elepe-spotify/src/playback.rs`:
  - a new `prime`;
  - re-reset shuffle and repeat after a context start;
  - update the module docs and the `play_body` comment that say "never a context".
- `src-tauri/src/runtime/driver.rs`: a `check_at` timer like `tick_at`, in `wait()`, and `execute` handling `Prime`.
- Test seams:
  - `crates/elepe-core/src/testing/playback.rs`: `PlaybackCall::Prime`.
  - `src-tauri/src/runtime/tests/sim.rs`: a stubborn-track mode.
- Specs: `turntable-playback`, and the port row at `design.md:72`.

## Spec delta (Problem 1)

### Modified: "Play a side" and "Choose a track"

- The side plays from its exact URIs, in order.
- An album context MUST NOT be the side's queue.
- An album context MAY be used for one priming request when the player did not start the requested track. This applies only if a plain re-send is not enough.

### New: "The needle lands where it was dropped"

- After a drop or a resume, the system MUST check that the player is on the requested track.
- It MUST correct at most once per drop.
- A wrong landing MUST NOT count as a skip by the listener.

Scenarios:

- A right landing sends no extra request.
- A wrong landing gets one correction, and the run keeps "played through" if it began on the first track.
- A second wrong landing is accepted.
- A paused or absent snapshot is inconclusive.
- A resume is corrected at the same position.
- A lift before the check cancels it.

### Unchanged

"No autoplay", "Runout" and "Clock".

## Tests (strict TDD), in red order for P3

1. `clock/tests.rs`: a `landed_on` table covering:
   - the right track;
   - a wrong track on the side while playing;
   - paused;
   - absent;
   - off the side;
   - duplicate URIs.
2. `tests/observation.rs`:
   - a wrong `Landed` gives `[Prime, PlaySide]` once;
   - a second one gives nothing;
   - a right one gives nothing;
   - a lift discards the check;
   - no skip is set.
3. Driver tests with `SimPlayer` in stubborn mode:
   - the call order is `Play, State, Prime, Play`;
   - the check runs at the right time on paused time;
   - a normal drop makes no extra calls.
4. Adapter wiremock:
   - the prime body has `context_uri` and `offset.uri`, and no `uris`;
   - shuffle and repeat are re-reset.
5. `drop_needle_args.rs` stays green, unchanged.

## Size estimate (changed lines, tests included)

- Problem 1 with P3: about 750, which is over the 400-line budget. (A plain re-send, about 300, was ruled out by the probe below.)
- Problem 2: about 220.
- A possible chain for Problem 1:
  1. The port method, the adapter's `prime`, `FakePlayback` and the wiremock tests (about 200).
  2. The core landing logic and its tests (about 300).
  3. The driver timer, the `SimPlayer` mode and the spec delta (about 250).

## Open questions for the maintainer

1. Run the extra probe (request 1, then request 1 again after about 300 ms) on both tracks before the design? Recommended: yes.
2. How soon after `PUT play` does `GET /me/player` show the new item, and does it ever show a stale item as playing? Reads at 200, 400, 800 and 1200 ms would settle the check delay.
3. If the correction also fails, accept it silently, or show the listener a fault?
4. Problem 2: use `market=from_token` or a country code? Do the inline tracks of `GET /me/albums` carry `is_playable`?
5. Leave hidden tracks off the record, or show them greyed out? Is a record with fewer tracks than the album acceptable?
6. One change or two? Recommended: this change covers Problem 1 only, and a second change `hidden-track-filter` covers Problem 2.
7. Does a primed track count in Spotify's history? This can only be seen live.

## Probe results (2026-12-18, after the exploration)

Temporary examples drove the real `SpotifyPlayback::play_side` on the maintainer's account. Each sampled `GET /me/player` at 150, 300, 500, 800 and 1500 ms after the request, then paused. The examples were deleted afterwards.

- **The two original tracks no longer fail.** "NO se XQ" and "All Of The Lights" started right on a plain request, on a request re-sent after 300 ms, and on a plain request again. The morning's album-context probe had played them once, and that healed them on Spotify's side. So the failure is per track, and it heals itself after one album-context play.
- **Scan of fresh tracks.** The scan tried the last track of side A and the first track of side B, on 24 albums and 41 requests.
  - It found 3 new genuine wrong starts. In each, Spotify played another track of the same side: index 0 twice, index 2 once.
  - The wrong item was readable from 150 to 300 ms and stayed wrong.
- **A plain re-send does not fix it.** It was tried on one genuine failure, the third, and the identical request started the same wrong track again. Approach (d1) is ruled out.
- **The album-context prime fixes it.** The right track was playing 300 to 800 ms after `context_uri` plus `offset.uri`. A plain `play_side` right after it then started the right track every time.
  - Score so far for approach (a): 5 of 5, counting the 2 morning tracks and the 3 new ones.
- **Stale reads.** For 150 to 800 ms after a request, Spotify often still reports the previous item, which is not on the side; once, it did for the whole 1.5 s.
  - The check must ignore off-side items. It must judge only an on-side URI that differs from the requested track, or give up after a bound.
  - In the one case where the off-side item lasted 1.5 s, the prime made the right track play by 800 ms.
- **Device.** Spotify's desktop app goes idle (`NoActiveDevice`) after some minutes paused. That is the existing device path, not part of this bug.

These results answer open questions 1 and 2. Problem 1 uses approach (a): verify, then prime with the album context and re-send.

## Risks

- The failure is on Spotify's side and undocumented, so a Spotify update could change it. The check must cost little when the bug is absent.
- A stale snapshot or a hidden first track can trigger an unneeded restart. The one-retry bound and the `is_playing` and progress guards limit this.
- A prime may turn shuffle back on, so shuffle and repeat must be reset again after a context start.
- A prime may affect Spotify's recently-played list or play counts. Not verified.
- The wrong track is still audible for the check delay. The change shortens it but does not remove it.
- The suite cannot test the timing constants live, so a maintainer-owned live gate is needed.
- The Problem 2 filter can change an existing album's sides after the first refresh.
- `market=from_token` is undocumented, and relinking changes URIs.
