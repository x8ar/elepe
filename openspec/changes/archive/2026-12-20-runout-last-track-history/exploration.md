## Exploration: runout-last-track-history (let a side's last track end naturally so Spotify lists it)

### Problem

Observed live on 2026-12-19 (Engram `elepe/spotify/recently-played-behaviour`): a side's last track, played 116 of 119 s and then paused by Elepé's runout detection, never appeared in Spotify's `GET me/player/recently-played`, even 80+ min later. A 49 s track played to its natural end through a context-less `uris` play appeared within about 30 s. Short primes and short starts never appear either. So every side's last track may be missing from Spotify's history and from the History panel's play list, which imports it.

### Current State

**Runout detection (core, pure).**
- Constants, `crates/elepe-core/src/turntable/clock.rs:10-23`: DRIFT_TOLERANCE_MS 3000, RUNOUT_MARGIN_MS 1500 (:12), FINAL_CHECK_DELAY 750 ms (:14), MIN_POLL 1 s, MAX_POLL 10 s, IDLE_POLL 30 s, SETTLE 2 s.
- Poll cadence while playing: `poll_interval(remaining) = clamp(remaining/2, 1 s, 10 s)` (`clock.rs:110-112`), used by `Turntable::next_poll_delay` (`machine.rs:127-138`) and planned by `driver.settle` (`driver.rs:394-420`). The gap shrinks 10 s, then 4 s, 2 s, then 1 s for the last 2 s of the side. A forced confirming poll is also scheduled at expected_end + 750 ms (`machine.rs:586-591`, `Effect::ScheduleTick`; `driver.rs:331-334`; a timer wake with no landing check runs `poll()`, `driver.rs:163-168`).
- Reading a snapshot, `clock.rs:162-196` (`read`):
  - an item not on the side, or no item, gives `Runout(OffSide)`;
  - on the last track, `progress + 1500 >= track length` gives `Runout(LastTrackEnding)` (:187);
  - on the last track with `!is_playing`, it gives `Runout(LastTrackStopped)` (:189);
  - on an earlier track with `!is_playing`, it gives `Paused`.
- Machine: `on_snapshot` (`machine.rs:325-371`) re-anchors the clock and on `Reading::Runout` calls `run_out` (:469-495). `run_out` sets `State::Runout` and emits `Effect::Pause` first (:483). It then emits `Effect::LogSide` (`completed = side_ms + 3000 >= side length`, :478) and, once per placement, `LogAlbumComplete`. In Runout, a later poll that sees `is_playing` re-sends Pause (`machine.rs:211-215`). Runout is polled every 30 s (`driver.rs:152-154`, IDLE_POLL), or 1 s after a failed pause (`driver.rs:323-330`, urgent).
- The documented pause window is [end - 1.5 s, end + 0.75 s] (tests: `src-tauri/src/runtime/tests/side.rs:109-129`, `landing.rs:416`). Observed live: about 3 s early (116 of 119 s). The code window does not explain 3 s, so the real pause position is unverified (see the probe).
- Special case: a snapshot of None (HTTP 204, no active device) while Playing is NOT a runout. `machine.rs:346-349` lifts the needle with `Fault::NoDevice` (State::NeedleUp, no side listen, no runout). The mapping in `playback.rs:445-467` gives None for an empty body, and `track_uri` None for a null item (:459-461), which reads as OffSide.
- Another existing quirk: on the last track, a pause made from the Spotify app reads as LastTrackStopped, that is, a runout with completed=false (side_ms + 3000 < length).

**What a side sends.**
- **The play request.** `play_side(uris, offset, position_ms)` (`ports/playback.rs:34`) maps to `PUT me/player/play` with `{"uris": [...], "offset": {"position": n}, "position_ms": ms}` (`playback.rs:411-417, 480-496`). There is no context.
- **Modes.** Before the request, shuffle and repeat are set off (`reset_modes`). On eject, `release()` restores them.
- **Priming.** Priming (`context_uri`, the album as context, `playback.rs:421-427, 502-507`) is only a landing correction, never the side's request (spec "Play a side").
- **At runout.** Elepé sends only `PUT me/player/pause` (`driver.rs:323-330`). A 403 "Restriction violated" (a pause on an already paused player) is mapped to Ok (`playback.rs:469-476, 544-550`).

**Prior measurement (task 4.8, 2026-10-08).**
- **What was measured.** `openspec/changes/archive/2026-12-18-surco-v1-foundation/tasks.md:222` and `design.md:496` record it. With shuffle and repeat off, a context-less `uris` play STOPS by itself after the last `uris` item: it was paused at +22.7 s of a 20 s probe, and "nothing leaks".
- **Gaps:**
  - the Autoplay setting state at that time was not recorded;
  - the shape of the post-end snapshot (item, progress_ms, 204 or not) was not recorded;
  - the verdict function only says "not playing after was playing" (`src-tauri/examples/side.rs:137-149`), which a 204 would also satisfy.
- **Why the margin exists.** The 1.5 s margin and the OffSide path were the mitigation for the then-unverified autoplay risk (foundation `explore.md:21`; `design.md:382`).

**Listening history.** There are two independent paths.
1. **The `plays` table** (`crates/elepe-store/src/migrations/001_initial.sql:31-38`, UNIQUE(track_uri, played_at), source IN ('recently_played','elepe')).
   - It is filled ONLY by the Poller, which reads `GET me/player/recently-played` at start and every 15 min (`src-tauri/src/runtime/poller.rs:13-15, 55-79`; core `history.rs:24-51`; `crates/elepe-spotify/src/history.rs:86-103`).
   - `PlaySource::Elepe` exists (`ports/play_log.rs:10-15`) and the schema allows it, but nothing writes it (a grep over *.rs finds only tests and the text mapping).
   - The History panel's play list is `PlayLog::recent` (`src-tauri/src/commands/history.rs:70-85`).
2. **`album_listens` and `side_listens`.** The Recorder writes them from the turntable's own events (SideListened, AlbumHeardInFull; `src-tauri/src/runtime/history.rs:73-102`), driven by the local clock, not by Spotify.

What this means today:
- If Spotify omits a side's last track, the plays list in the History panel lacks it, and nothing else fills it.
- Side and album completion ("Heard in full") is NOT affected: the early pause is within the 3 s drift tolerance of the end, so completed=true (`machine.rs:478`).
- Specs: listening-history "Recently-played polling" (`spec.md:9-21`) covers the Spotify import only. "Heard in full" (:23-51) is about sides played to runout and is unaffected. Neither pins per-track local logging.

**Spec lines that pin the runout.**
- `openspec/specs/turntable-playback/spec.md:43-56` "Runout" says: "When the last track of a side ends, the system MUST pause playback, enter a runout state, and wait". Its scenarios are "Side ends" (WHEN that track ends THEN paused) and "Spotify continues" (auto-continue after the URI list, runout detected, THEN the app pauses it).
- The text already says "ends". The 1.5 s margin is NOT in the spec; it lives in code, tests and the archived foundation design (`design.md:382`).
- Related requirements:
  - "Clock" (:34-41) says polling adapts near the last track's end.
  - "Play a side" (:9-23) refers to the stop.
  - "The side still stops by itself after a correction" (:332-336) also refers to the stop.

### Affected Areas (for option 1)

- `crates/elepe-core/src/turntable/clock.rs`:
  - remove or zero the margin branch in `read` (:187), along with `RUNOUT_MARGIN_MS` and `RunoutCause::LastTrackEnding`;
  - decide how a natural stop is classed as complete (see risks);
  - maybe add a tighter tail poll and tick.
- `crates/elepe-core/src/turntable/machine.rs`:
  - `run_out`: skip Pause when the player is already stopped?
  - `on_snapshot`: the None handling at the expected end (:346-349);
  - `tick_after` (:586-591).
- Tests that pin the margin:
  - `clock/tests.rs:198-212`;
  - `clock/properties.rs:98`;
  - `runtime/tests/side.rs:109-129`;
  - `runtime/tests/landing.rs:416`;
  - core `turntable/tests/scenarios.rs:54-83`, which already exercises both `stop_at_end` and foreign. The fake Device is `turntable/tests.rs:81-189`; the sim's FOREIGN is at `runtime/tests/sim.rs:18,99`.
- `openspec/specs/turntable-playback/spec.md` "Runout" (MODIFIED), possibly "Clock".
- Option 2 only:
  - a core Effect and Event, plus the recorder;
  - PlayLog/PlayRecord with `PlaySource::Elepe`;
  - the listening-history spec (ADDED);
  - the UI is unaffected (PlayedTrack carries no source).

### Approaches

1. **Let the last track end naturally (the maintainer's option 1).** Drop the margin. A runout is then the player stopped on the last track, an off-side item, or the forced tick at end + 750 ms finding the track over. The pause stays only as a safety net; idempotent 403 handling exists.
   - Pros:
     - It is the smallest code change, mostly deletion.
     - It reuses LastTrackStopped and OffSide.
     - It fixes both Spotify's history and Elepé's imported history in one move.
     - Task 4.8 says Spotify stops by itself on a context-less `uris` play, so the foreign-item risk is probably nil.
   - Cons:
     - It depends on unverified Spotify behavior: the end-of-list snapshot shape, autoplay and queued items.
     - A queue or autoplay item could sound for about 1 to 2 s (side-start-reliability `exploration.md:87` estimated 1 to 2 s for the same polling).
     - A 204 after the end would become NeedleUp/NoDevice instead of a runout.
   - Effort: Low to Medium (about 150 to 250 authored lines with tests, under the 400-line budget).
2. **Keep the early pause, and log the last track in Elepé's own plays (source 'elepe').** The turntable raises a new per-track event at runout (it knows the album and artists through Record), and the recorder writes a PlayRecord.
   - Pros: it does not depend on Spotify's behavior, and it works even if the probe fails.
   - Cons:
     - It does not fix Spotify's own history.
     - Per-track logging must be deduplicated against the poller. UNIQUE is (track_uri, played_at) and the timestamps differ, so there are duplicates whenever Spotify does list the track.
     - It touches more of the code: core, shell, spec and tests.
     - `PlaySource::Elepe` has never been written.
   - Effort: Medium (about 250 to 400 lines).
3. **Leave it, and document the limit.**
   - Pros: zero risk.
   - Cons: every side's last track is missing from the History panel's play list and from Spotify's history.
   - Effort: none (docs only).
4. **A near-zero margin plus a tail poll** (for example, a margin of 0 to 300 ms and a poll every 250 to 500 ms in the last 3 s).
   - Pros: it keeps a hard stop right at the end, if foreign content is a real risk.
   - Cons:
     - Nobody has verified that a pause 0.3 s before the natural end gets the play listed. The 116/119 data point says an early pause is not listed, not how early is too early.
     - It makes more requests.
     - Play requests took more than 1 s live, so if a pause is as slow it may land after the end anyway. It buys little over option 1.
   - Use it only if the probe shows a foreign item sounding for too long.
   - Effort: Medium.

### Recommendation

Option 1, gated on a short live probe (below) before the proposal commits to it. The probe is cheap (2 plays) and answers the three unknowns that decide the design:
- whether a natural end is listed after the pause-after-end that Elepé would send;
- exactly what the player reports after the last item;
- whether a foreign item can sound.

If the probe shows a foreign item sounding too long, fall back to option 4. If the natural end is also not listed, fall back to option 2.

The "Runout" requirement needs a MODIFIED delta:
- The last track MUST be left to play to its end, with no pause before the track has ended.
- Content other than the side MUST NOT sound longer than a stated bound. The value is a maintainer decision.
- Keep the "Spotify continues" scenario.
- Add "The last track plays to its end".
- Add "A stop after the last track is a runout, and counts as played through when the clock puts the needle at the end".

### Risks

- **Spotify behavior.** All of it is unverified:
  - what `GET me/player` returns after the last item (is_playing false with an item and progress? a null item? a 204?);
  - whether progress_ms is 0 or the duration;
  - whether Autoplay or a user queue continues after a `uris` list;
  - why the paused 116/119 play was not listed: the pause suppresses it, a completion rule, or something about that run's primes;
  - whether recently-played has any minimum play time. The Web API reference documents none: it says only that podcast episodes are unsupported and gives the limit/after/before semantics (https://developer.spotify.com/documentation/web-api/reference/get-recently-played).
- **A 204 after the end.** `machine.rs:346-349` would lift the needle with `Fault::NoDevice`, so the side would be neither a runout nor logged.
- **Progress after a natural stop.** LastTrackStopped uses the measured side_ms. If the player reports 0, completed = (start + 0 + 3000 >= length) is false, and the side would be logged as not completed, which breaks "Heard in full". The clock's estimate is the right input.
- **Foreign sound window.** Detection comes at most about 1 s after the end (1 s polls, or the tick at +0.75 s), plus the pause round trip. A play request took 1.2 to 1.7 s live; pause latency is unmeasured. The worst case is about 1 to 3 s, and the probe measures it.
- **Tests.** The tests and the archived sim assume the margin. They change in the same commit as the code (strict TDD).
- **The pause itself.** The pause after a natural end could itself affect listing (unverified). The probe includes it.

### Live probe plan (needs the maintainer's OK; plays real audio)

**Tool.** A throwaway, uncommitted example in `crates/elepe-spotify/examples/`, following `shelf.rs`: KeyringTokenStore, SpotifyAuth with NoBrowser, SpotifyHttp, ELEPE_SPOTIFY_CLIENT_ID. It needs the login example run before. It uses:
- `SpotifyPlayback::play_side` / `pause` / `release`, for the same request shape and mode handling as the app;
- SpotifyHttp with `ApiRequest::get("me/player")`, for the RAW response. `PlaybackPort::state()` collapses 204, a null item and progress into a snapshot, which hides exactly what we need;
- `SpotifyRecentPlays::recently_played(None)`, for the listing.

It prints no titles or URIs; it matches by yes/no and relative seconds, like `side.rs`.

The existing `side` example fits worse. Its probe mode plays only the last 20 s from an offset (below a possible 30 s rule), samples at 1 Hz and never checks the listing. Its `--driver --from-track N` mode reproduces TODAY's early pause through the real driver; it is the right end-to-end gate after the change, not the probe.

**Setup:**
- The Spotify desktop app is open.
- Note whether Autoplay is ON. Probe with it ON, the risky setting, and skip an OFF run unless ON shows a stop.
- The queue is empty.
- A short track T of 45 to 60 s (the earlier control was 49 s), and any other track X.

**Play 1, a rehearsal of option 1.** `play_side([X, T], 0, X.duration - 3000)`, so X sounds for 3 s and T plays whole, with no pause.
- Sample raw `GET me/player` at 2 Hz from T.end - 4 s to T.end + 10 s. Per sample, record: is_playing, whether the item is present and equal to T, progress_ms, HTTP 204, and currently_playing_type.
- Detect the first sample that is not "T playing":
  - If a foreign item is playing, record its progress_ms (how long it had sounded when first seen), send a pause at once, and record the request round trip and the next sample.
  - If the player simply stopped, record the shape, and at about T.end + 1.5 s send a pause as the code would (expect Ok through the 403 mapping).
- Then GET recently-played at +30 s, +90 s and +3 min: is T listed, and with what played_at relative to T.end?

**Play 2, a control for the current behavior.** Play T alone from 0, and send a pause when raw progress >= T.duration - 1500 (the margin).
- Read progress_ms right after the pause (the true pause position) and the pause round trip.
- Check recently-played at +90 s and +3 min. Expect T not listed if the pause is the cause.

**Order.** Run Play 2 only if Play 1 lists T. If Play 1 does not list T, run Play 1b (Play 1 without the final pause) to isolate the pause. That is 2 plays in total (3 at most), about 3 minutes of audio.

**Decision table:**

| Play 1 result | Choice |
|---|---|
| Listed, and the player stops (no foreign item) | Option 1 as is |
| Listed, and a foreign item sounded under about 1.5 s | Option 1 with a tail poll |
| A foreign item sounded longer | Option 4, or a bound decided by the maintainer |
| Not listed | Option 2 |

### Ready for Proposal

Yes for option 1, conditional on the probe. The orchestrator should run the probe (after the maintainer agrees) before `sdd-propose`, or have the proposal state the probe as a gate task.

### Open questions for the maintainer

- Is Spotify's Autoplay ON on the desktop app in use, and is it fine to probe with it ON?
- Which short track (45 to 60 s) and which other track may play for the probe, and may two plays run (about 3 minutes of sound)?
- How long may foreign content sound at a runout before it counts as a leak (for example 1 s, 2 s)?
- If the natural end is not listed, do you still want option 2 (Elepé's own plays log), or leave it?
- Should a listener-queued track after the side count as a leak to guard against, or are autoplay and queue behavior out of scope?

### Live probe results (2026-12-19, maintainer OK)

These ran through a throwaway, uncommitted example on `crates/elepe-spotify`, deleted afterwards. It used `SpotifyPlayback::play_side` for the same request shape as a side, raw `GET me/player` sampled at about 1.4 Hz, and raw `GET me/player/recently-played`. All tracks are from *Deltron 3030*: New Coke (41,506 ms), St. Catherine St. (43,506 ms), National Movie Review (53,080 ms).

The maintainer's Spotify desktop settings were:
- crossfade ("Hacer una transicion gradual entre las canciones") ON at 1 s, until the last run, when the maintainer turned it off;
- gapless ON;
- Automix ON;
- no Autoplay toggle in this desktop version.

| Run | uris (offset 0) | Crossfade | What happened at the end of the last track | Listed? |
|---|---|---|---|---|
| 1 | [New Coke from 3 s before its end, National Movie Review] | ON | Progress froze at 52,089 (0.99 s before the end). `is_playing` stayed true with the same item and frozen progress for 5+ min. The maintainer saw a Spotify error like "this file can't be played because it is not on your computer". A pause cleared it. | No (5+ min) |
| 2 | [St. Catherine St.] alone | ON | A freeze at 42,523 for about 0.7 s, then `is_playing=false`, same item, progress 0. Spotify paused by itself, with no error. | Yes, within 30 s, `played_at` = end |
| 3 | [St. Catherine St. from 3 s before its end, New Coke] | ON | Froze at 40,522 (about 1 s before the end), still "playing" 6 s later. A pause landed in 0.3 s. | No (3 min) |
| 4 | [New Coke from 3 s before its end, St. Catherine St.] | OFF | Progress dipped about 200 ms, then froze 0.9 s before the end for about 0.7 s. Then `is_playing=false`, with the item back to the FIRST uri of the list and progress 0. | Yes, within 30 s, `played_at` = end |

Other observations:
- A track that ends by moving on to the next uri is listed even after only 3 s of play: New Coke in run 1, and St. Catherine St. in run 3.
- No foreign item ever played, and no 204 was seen after the end.
- The freeze about 1 s before the end happens with crossfade off too. It is how Spotify reports progress near the end, not proof of crossfade.

What this changes:
- **Option 1 works.** A side's last track that is left to end is listed, as long as the player is not stuck.
- **Two end shapes.** The end of a multi-track side reads as either:
  - (a) stopped on the side's FIRST track at progress 0 (crossfade off). Today's `clock::read` would class that as `Paused` on an earlier track, not as a runout;
  - (b) stuck "playing" on the last track with frozen progress just before its end (crossfade on). It never reports a stop.
- **The clock decides the runout.** In both shapes, Elepé must decide the runout from its own clock (the estimate has passed the side's end), with the snapshot only as a guard. "Played through" must also come from the clock, since the player reports progress 0.
- **Crossfade on.** Elepé can detect the stuck state and pause, but that last track will still not be listed. What to do for listeners with crossfade on is a product decision for the proposal: accept it, or suggest turning crossfade off, since a record does not crossfade either.
- **Option 4 is moot.** The foreign-item leak did not appear, so option 4 (a near-zero margin plus a tail poll) is not needed for that.
