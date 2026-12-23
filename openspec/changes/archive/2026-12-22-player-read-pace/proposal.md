# Proposal: Ask Spotify about the player less often (player-read-pace)

## Intent

**Problem.** Elepé reads the player far more than it needs to. One 22-minute side costs about 137 reads, and a record left at the runout costs 120 an hour with no end. The side's own clock already knows where the needle is, so when nothing happens outside Elepé these reads bring nothing new. After `shelf-refresh-cost` they are by far the largest expense.

Four faults sit in the same code:

- When Spotify says "slow down" to any request, even one for the shelf, Elepé also holds back play, pause and volume.
- When a pause does not reach Spotify, the needle goes up, the music goes on, and nothing says so or tries again.
- A side paused from Spotify can be counted as heard if Elepé sees the pause too late.
- When reads fail after the end of a side, Elepé asks again every second without a bound. A pause that fails at the runout does the same.

**Why now.** The maintainer set the order: this change comes before `local-log` Phase 2. It ships in 1.1.0.

**Success.** A side costs about 50 reads and a night at the runout about 10. The listener's own presses go out even while Spotify slows the reads down.

**Not proven.** Spotify does not publish its limits, so fewer reads do not promise that a refusal never happens.

## Reads before and after

Reads of the player (`GET me/player`), computed from the code with no network delay, not measured. "Side" includes the landing read and the forced read at the end.

| Case | Today | After |
|---|---|---|
| One 22-minute side | about 137 | about 50 |
| One hour of playing | about 375 | about 140 |
| One runout, first hour | 120 | 10 |
| 8 h at the runout | 960 | 10 |
| Each return to the window | 1, no limit | 1, at most one every 5 s |
| Nothing on the platter, cued or needle up | 0 | 0 |

A side also costs 1 or 2 volume and mode reads, as today. With no active device, a volume read adds a request for the device list, as today.

## Decided (2026-12-22)

The maintainer approved these. They are not open.

1. While a side plays, Elepé reads every 30 s at most (today 10 s). The tightening near the end and the forced read at the end stay. A pause or skip made in Spotify may take up to 30 s to show.
2. Elepé reads when its window gets the focus, at most once every 5 s.
3. At the runout Elepé watches for 5 minutes, then stops reading until the listener comes back. After that, other music is not paused while the listener stays away.
4. A side paused from Spotify is not counted as heard when Elepé sees the pause only after the side's clock has reached its end.
5. After a plain 429, each press of play, pause or volume is sent once. A refusal of a background or player read does not block presses. If the press is refused too, presses wait as Spotify asks.
6. If a pause does not reach Spotify, the display says so and it is tried again when the wait ends.
7. This change comes before `local-log` Phase 2.

Also in scope, as a plain fix: failed reads after the end of a side no longer repeat every second without a bound.

## Decisions O1 to O5

All five are decided. The maintainer approved the recommended option of each on 2026-12-22, and the delivery in six PRs: O1-A, O2-A, O3-A, O4-A and the texts of O5, whose final wording is approved live. The other options stay here as a record.

**O1. After the 5 minutes, does coming back to Elepé pause other music?** The read made on return would find it playing, and today's rule pauses anything that plays at the runout.
- **O1-A (recommended): no.** Once the 5 minutes are over, Elepé pauses nothing more for that side. The read on return only refreshes what Elepé shows. The next side that ends starts its own 5 minutes.
- O1-B: yes, the return starts the watch again. A late autoplay would be stopped, but so would music the listener chose.

**O2. What may a late pause stop, and for how long is it tried?** The wait can be long. By then the listener may have dropped the needle again, changed the record or put on other music.
- **O2-A (recommended): only the side that was meant to stop.**
  - Before trying again, Elepé reads the player once. It pauses only if a track of that side is still playing.
  - A new drop of the needle cancels it. Taking the record off or putting on another does not, because the old side may still be sounding.
  - It is given up when that side would have ended. Only that side's songs were sent, so nothing of it can still play.
  - It waits as long as Spotify asked. If Spotify gave no wait (no network, for example), it tries after 5 s and then every 30 s. A quota refusal with no wait counts as one hour.
  - Limits: if the listener starts the same side again from Spotify during the wait, Elepé cannot tell and pauses it once. A song that starts between the read and the pause, about a second, could be paused too.
- O2-B: pause whatever is playing. It saves one read, but can stop music the listener chose.

**O3. What does a press do while presses are waiting?** Today it is held for up to 30 s and then sent.
- **O3-A (recommended): it is answered at once with "Too many requests. Wait a moment."** Nothing starts by itself later. Only a pause is tried again, as in point 6.
- O3-B: hold it and send it when the wait ends. The music could start long after the press.

**O4. Does a side count as heard when Elepé could not see it end?** It happens in two cases: the computer slept in the middle of the side, or Spotify could not be read for 5 minutes after the end.
- **O4-A (recommended): no.** After a sleep, if Spotify shows the side paused, the needle goes up at that place and the side can go on. In every other case where the end was missed, the needle rests in the runout and the side is not counted. A side that really played on another speaker while the computer slept is lost from the count.
- O4-B: yes, by the clock. That side is kept, but a side cut short by closing the laptop counts too.

A side that was read when it ended still counts, also when earlier reads were refused.

**O5. What does the display say when a pause does not arrive?** Proposed texts, to be approved on the device. A test checks that each fits its row in both fonts.

| When | Row 1 | Row 2 |
|---|---|---|
| It will be tried again (recommended) | "Spotify did not pause." | "Elepé will try again." |
| The wait outlasts the side, so it will not (recommended) | "Spotify did not pause." | "Pause it in Spotify." |

A screen reader hears: "Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify." The first case adds that Elepé will try again. The message goes away when the pause arrives, when the side is no longer playing or when the needle goes down again.

## What changes

1. **Pace.** The longest wait between reads while playing goes from 10 s to 30 s.
2. **Focus.** Getting the focus asks for one read. The fader asks for its own today, so the two become one: during a side or a runout the turntable's read also brings the volume, and otherwise only the volume is read. The 5 s limit covers both.
3. **Runout.** The watch lasts 5 minutes from the end of the side.
4. **Late verdict.** A player stopped on a track of the side, before its last 2 seconds, is a pause even if the clock is past the end. The shape of a clean stop (first track, at 0) is still the end.
5. **Failed reads after the end.** They are spaced out, up to 30 s apart, and stop after 5 minutes (O4).
6. **429.** Reads and presses wait separately. A refused press is not repeated by the client, and the rest of the requests of that press are not sent.
7. **Failed pause.** It is remembered, shown and tried again (O2, O5). Taking the record off also brings the next try forward, since the lift key is no longer there to press.

## What does not change

- Nothing plays on open. The focus read never starts anything and never moves a needle that is up. If the listener resumes from Spotify with the needle up, Elepé still does not follow it.
- The landing check, the forced read 1.5 s after the end and the pause of a stuck player.
- During the first 5 minutes of a runout, whatever plays is still paused. A return to the window can now make that happen sooner.
- A stop inside the last 2 seconds of a side is still the end.
- The quota pause of the shelf and the history, and the one-hour pause of the driver's own reads after a quota refusal. The focus read respects every wait on reads.
- No database, preference or login change, and no new permission.

## Out of Scope

- Hints from the Windows media session instead of reads. It goes to `docs/v2-ideas.md`.
- Following playback the listener starts in Spotify with the needle up.
- The log (`local-log`) and the open items of `release-identity`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `turntable-playback`:
  - "Clock": the 30 s pace, the focus read, and the bound on failed reads after the end.
  - "Runout": the 5-minute watch, a pause seen late, a sleep and an end nobody saw. Today it says that any player not playing past the end is a runout, and that other music is paused "at any time". Its scenario "Something that starts after a clean stop is paused again" gets the time limit.
  - "Volume control": one read per focus. That read still sets the fader even when the level repeats the last poll.
  - "Device and error handling": separate waits for presses and reads, one send per press, and the failed pause with its message and its retry.
- `album-shelf`:
  - "Rate-limit resilience": the wait of a plain 429 on a background request does not hold back play, pause and volume.
- `listening-history`:
  - "Heard in full": a side paused from Spotify and seen late, or whose end was not seen, does not count.

"Quota pause" in `album-shelf` and "The needle lands where it was dropped" in `turntable-playback` stay as they are.

## Approach

- **Core.** The rules live in `crates/elepe-core/src/turntable/`: the pace, the length of the watch, the verdict, and what a late pause may stop. All are pure and tested with a fake clock.
- **Driver.** It gets a "look now" request and keeps the pause that is still owed. A press must not wait behind a read. The read is not cancelled, because a cancelled login renewal could lose the session. An answer that a press has overtaken is not used.
- **Sleep.** The driver knows when it meant to wake. A read that is far later than planned means the computer slept. The design confirms how the Windows clock counts sleep; the rule must hold either way.
- **HTTP.** The limiter keeps one wait for presses and one for everything else. Today player reads and presses share one priority, so they need to be told apart. The mode read before the first side belongs to the press. Otherwise a wait on reads would lose the shuffle and repeat to give back.
- **UI.** A new fault code with two texts. The display shows a fault only with a record on the platter today, so a pause that fails while taking the record off needs a small addition.

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-core/src/turntable/{clock,machine,types}.rs` | Modified | Pace, watch, verdict, end not seen, owed pause |
| `crates/elepe-core/src/ports/error.rs` | Modified | A quota refusal carries its wait |
| `crates/elepe-spotify/src/http/{limiter,client,error}.rs` | Modified | Two waits, no repeat of a refused press |
| `crates/elepe-spotify/src/playback.rs` | Modified | Tells presses from reads |
| `src-tauri/src/runtime/{driver,view}.rs` | Modified | Focus read, sleep, retry |
| `src-tauri/src/{turntable_host,window,lib}.rs`, `commands/turntable.rs` | Modified | Focus wiring, failed pause to the UI |
| `ui/src/features/turntable/` | Modified | One focus read, fault texts |
| `ui/src/ipc/bindings/` | Generated | New fault code |
| `CHANGELOG.md`, `docs/v2-ideas.md` | Modified | Listener lines, media session idea |

## Slices

The design splits these six into eight, with the same scope (design.md, section 9). That table rules.

Each PR goes to `main` with its tests, written first. Lines are additions plus deletions, estimated, outside `openspec/` and without generated files.

| PR | Content | Lines |
|---|---|---|
| 1 | Late verdict, end not seen, bound on failed reads after the end | 300-380 |
| 2 | 30 s pace and the focus read, with the fader sharing it | 300-380 |
| 3 | 5-minute watch at the runout | 150-220 |
| 4 | Separate waits for presses and reads | 280-360 |
| 5 | Failed pause: remembered and tried again | 300-380 |
| 6 | Failed pause on the display, changelog, docs | 180-250 |

About 1,500 to 2,000 lines. PR 1 comes first so the count is right before the pace drops. PR 5 needs PR 4. PRs 5 and 6 go out in the same release.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| A natural end looks like a pause, and a heard side is not counted | Low | Clean stop kept as the end; property tests; live check before PR 1 merges |
| A press waits behind the read that its own click caused | Medium | Presses go first; test with a slow read |
| The fader keeps an old level because the focus read repeats the last poll | Medium | The focus read is marked as one to trust; test |
| Autoplay that starts more than 5 minutes after the end goes on | Low | Accepted with point 3; autoplay after a side was never observed |
| Spotify dislikes a press during its wait | Low | One send, then presses wait too. Its docs neither allow nor forbid it |
| A late pause stops the wrong music | Low | O2 |
| Conflicts with `local-log` Phase 2 in the driver and the HTTP client | Medium | This change lands first; line numbers in its design need a refresh |

## Rollback Plan

- Nothing stored changes, so any PR can be reverted without touching the listener's data.
- PRs 2 and 3 are the savings. Reverting PR 2 brings back the 10 s pace and the fader's own focus read. Reverting PR 3 brings back the endless watch.
- Revert PR 6 before PR 5, and PR 5 before PR 4. PR 1 can stay alone.
- Once 1.1.0 is out, a rollback is a new release.

## Live check

**Smallest one, before PR 1 merges.** The maintainer pauses a side in Spotify in the middle, waits 10 minutes, and Elepé's tools read the player once. It shows whether a paused player still reports its song and position, which the late verdict needs. It plays audio on the maintainer's Spotify and sends 1 read-only request, so **only the maintainer can allow it**. If the player reports nothing after 10 minutes, the design must cover that shape before PR 1 merges.

**At the end, by the maintainer.** The texts of O5 on the device, using a fake refusal. If wanted, a sleep in the middle of a side. Nobody provokes a real 429.

## Dependencies

- The live check, allowed by the maintainer, before PR 1 merges.
- The maintainer's approval of the changelog lines.

## Changelog lines (1.1.0, proposed)

> ### Fewer questions to Spotify
>
> - While a side plays, Elepé asks Spotify what is happening every 30 seconds instead of every 10. If you pause or skip in Spotify, Elepé can take up to 30 seconds to show it, or a moment if you click on Elepé.
> - When a side ends, Elepé keeps the runout quiet for 5 minutes. After that, music you put on in Spotify is left alone.
> - If Spotify asks Elepé to slow down, your play, pause and volume are still sent.
> - If a pause does not reach Spotify, the display tells you and Elepé tries again.
> - A side you paused in Spotify and did not finish no longer counts as heard.

## Success Criteria

Tests use a mock server or fakes and never call Spotify.

- [ ] A 22-minute side with nothing happening makes at most 52 player reads, never more than 30 s apart, and its end is still read 1.5 s after the clock reaches it.
- [ ] 8 hours at the runout make at most 11 reads, all in the first 5 minutes.
- [ ] Ten focus events in 5 s make 1 read, and the fader shows the level it brought.
- [ ] A focus with the needle up or cued changes neither the needle nor the player.
- [ ] A press made during a slow read is sent without waiting for it.
- [ ] A pause in the middle of a side, first seen after the clock's end, lifts the needle and does not count. A clean stop still counts.
- [ ] Music that starts 4 minutes after the end is paused. Music that starts after 6 minutes is not, also after a focus (O1).
- [ ] After a 429 on the shelf, the history or a player read, play, pause and volume each go out. After a 429 on a press, the next one is not sent until the wait ends.
- [ ] A refused pause is sent again after the wait, once per wait, and only if that side is still playing (O2). A new drop cancels it.
- [ ] The message of a failed pause fits its rows in both fonts, also after the record is taken off.
- [ ] With every read failing after the end, reads are spaced up to 30 s and stop after 5 minutes.
- [ ] A side slept through is not counted (O4).
- [ ] Live, by the maintainer: the paused player check and the texts.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
