# Proposal: Opening the shelf costs a few requests, not one per album (shelf-refresh-cost)

## Intent

**Problem.** Since 1.0.0, every open reads the tracks of every saved album, because the list of saved albums never shows a song the listener hid (`hidden-track-filter`, decision D5 a). For 39 albums the refresh went from 1 request to 40. Elepé now says at every open that its Spotify quota is used up. Two things make it worse:

- A refusal part-way keeps nothing, so the next open starts at zero. A very large library may never finish its first refresh.
- Elepé ignores the wait Spotify gives with a quota refusal. It pauses for a fixed hour, in memory only, so every restart asks again.

**Success.** An open costs a few requests, a hidden song still stays off the record that is played, and Elepé waits as long as Spotify says, also after a restart.

**Not proven.** Which quota ran out for the maintainer, and when it resets. Spotify groups endpoints but does not publish the groups, sizes or reset times. Today a refusal of *any* request pauses the shelf refresh too, so the message does not say which one was refused. This change does not promise to clear the message on the day it lands.

## Request count (from the code)

| Moment | 1.0.0 | After |
|---|---|---|
| Shelf refresh, 39 albums | 40 | 1 |
| Shelf refresh, 300 albums | 306 | 6 |
| Rest of an open: account, recent plays, volume | 3 to 4 | 3 to 4 |
| **Whole open, 39 albums** | **43 to 44** | **4 to 5** |
| Using a record | 0 | 1 |
| Player reads during a 22-minute side | about 135 | about 135 |
| Rest of that side: start, landing, volume, recent plays | about 10 | about 10 |
| Runout, until the record is turned or put back | 120 an hour | 120 an hour |
| Empty platter | recent plays 4 an hour; volume 1 to 2 per window focus | same |

This assumes no album over 50 tracks; each one costs 1.0.0 more. Login renewals go to another Spotify service and are not counted.

## Scope

### In Scope

1. A refresh that reads only the list of saved albums, plus the tracks of a new album over 50 tracks.
2. A check of one album for hidden tracks when the listener uses it.
3. A quota pause that follows `Retry-After` and survives a restart.
4. Calmer texts during the pause (D5).
5. A 1.1 section in `CHANGELOG.md` that explains the problem openly to listeners: what 1.0.0 did, what they saw and what changed. Its line about restarting to see a hidden song is updated for 1.1.
6. Spec deltas, and `docs/v2-ideas.md` without the idea this change delivers.

### Out of Scope

- The pace of player reads (D6).
- Visual corrections (their own change) and the log (`local-log`).
- A refresh key, or a refresh while the app stays open.
- The known-problem note on the 1.0.0 release page, handled apart.

## Decisions for the maintainer

All seven are decided. The maintainer approved the recommended option of D1 to D6 on 2026-12-21: D1-A, D2-A, D3-A, D4 (`Retry-After`, D4-A, the `sync_cursors` table), D5 (a quiet status; the final texts are approved live) and D6-A (player reads are the next change after this one).

**D1. Where do the tracks of a new album come from?**
- **D1-A (recommended): the list that comes with the saved albums, up to 50 tracks each.** An album with more is read in full, because a partial record is never stored. A first shelf of 300 costs 6 requests.
- D1-B: a read per new album at the refresh. No hidden song ever shows, but a first shelf costs 306 again.

With D1-A, a refresh never replaces the tracks of an album already stored, so a hidden song cannot come back. It updates only title, artists and cover. A changed album is noticed at use. Comparing `total_tracks` would not work: Elepé stores the count *without* hidden songs, so those albums would always look changed.

**D2. What is "use", and does it wait?**
- **D2-A (recommended): opening the sleeve or putting the record on, whichever comes first.**
  - One check covers both for 10 minutes, even if it failed, so the sleeve and the record agree.
  - Elepé waits at most 2 seconds. Offline, on failure, during a pause or after 2 seconds, the stored tracks stand and the record plays. A late answer is not used.
  - A record on the platter is not checked and keeps its sides.
- D2-B: only when the record goes on. Fewer requests, but the sleeve can show a song that the record then lacks.
- D2-C: only when the sleeve opens. The crate can put a record on without opening it, so hidden songs would slip through.

The 2 seconds are felt only when Spotify is slow. They delay the sleeve's tracks or the start of the record's trip.

**D3. What stays all-or-nothing?**
- **D3-A (recommended): only removals.** Each page of albums is stored as it arrives. Albums leave the shelf only after the whole list was read. A long album whose tracks cannot be read waits for the next refresh.
- D3-B: everything, as today. Simpler, but a refusal still loses all progress.

**D4. How does the quota pause work?**
- Length: **`Retry-After` (recommended)**, and one hour when it is missing.
- Reach: **D4-A (recommended): each kind of background request pauses on its own**: saved albums, album tracks, recent plays, account. A refused track read then does not stop the shelf. The kinds are Elepé's guess at Spotify's groups; if wrong, the cost is one refused request per kind. D4-B: one pause for all, simpler, but any refusal stops everything, perhaps for many hours.
- Storage: **the existing `sync_cursors` table (recommended)**. It already holds named sync values, so no migration is needed, and it holds only a kind and two times. A new table would be tidier, but needs a migration before the planned database backup exists.
- Play, pause and volume never stop for it.

**D5. What does the listener read during the pause?** Proposed texts, not settled. Each must fit its line without moving.

| Where | Today | Proposed |
|---|---|---|
| Crate with a stored shelf | "Elepé has used up its Spotify request quota. Try again later." (alert) | "Saved shelf, not refreshed." (quiet status; the first proposal, "Saved shelf. Refresh paused.", does not fit at 2x) |
| Empty shelf | the same | "Spotify is not answering more requests for now. Open Elepé later to fill your shelf." |
| Turntable | "... Wait for about an hour. ..." | the same without the hour, which may be wrong |

**D6. Does the pace of player reads belong here?**
- **D6-A (recommended): no, a change of its own.** The runout depends on it, and nothing proves that these reads were refused.
- D6-B: yes. Reading every 30 seconds instead of 10 would save about 85 requests per side, but a pause or skip made in Spotify would show up to 30 seconds late.

The cost of leaving it out is real: after this change, player reads are by far the largest expense. One side costs more than three opens of 1.0.0, and a record left at the runout overnight costs about 960. If the probe shows them refused, that change should come next.

**D7. Who gets the fix? Decided by the maintainer on 2026-12-21:** it ships in 1.1 only. There is no 1.0.1. A 1.0.0 database must open without losing anything.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `album-shelf`:
  - "Local cache": unknown disc numbers are filled at the check, not at the first refresh.
  - "Sync changes": pages are stored as they arrive; removals need the whole list.
  - "Rate-limit resilience": the quota pause, its length, its reach and restarts.
  - "Tracks the listener cannot play": checked at use, not at every refresh; no longer all-or-nothing.
- `listening-history`: "Recently-played polling" asks at startup unless its pause is still running.

`turntable-playback` keeps "The record keeps the sides it was pressed with". The spec phase confirms that its wording covers a check as well as a refresh.

## Approach

- **Core:** the library port says whether an album's tracks are complete. The shelf repository can update an album without touching its tracks. The sync stores page by page.
- **Check:** one service in `src-tauri` serves both the sleeve and the load. Putting a record on asks for the sides and the load at the same moment, so both must share one check. After 2 seconds Elepé stops waiting but does not cancel the request: a cancelled login renewal could lose the listener's session. The crate's track count follows the result.
- **Pause:** `classify` keeps `Retry-After`, the limiter holds one deadline per kind, and a small port saves it. Storage must then open before the Spotify client. A pause that starts in the future (the clock was moved) is ignored. Another Client ID starts without one.
- **Driver:** its own one-hour pause stays (D6).

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-core/src/shelf.rs`, `ports/`, `testing/` | Modified | Page-by-page sync, ports, fakes |
| `crates/elepe-spotify/src/library.rs` | Modified | Inline tracks for new albums |
| `crates/elepe-spotify/src/http/` | Modified | `Retry-After`, pause per kind |
| `crates/elepe-store/src/` | Modified | Update without tracks, saved pause |
| `src-tauri/src/commands/{shelf,turntable,error}.rs`, `lib.rs` | Modified | Check at use, wiring, texts |
| `ui/src/features/{shelf,turntable}/` | Modified | Status, track count, texts |
| `CHANGELOG.md`, `docs/v2-ideas.md` | Modified | Listener note, delivered idea |

## Slices

| PR | Content | Lines |
|---|---|---|
| 1 | Check at use | 350-400 |
| 2 | Cheap refresh | 350-400 |
| 3 | Quota pause | 350-400 |
| 4 | Texts, changelog, docs | 100-150 |

About 1,150 to 1,350 authored lines with tests, outside `openspec/`. The check comes first, so hidden songs stay off the record at every step.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| The quota that ran out is the player's | Unknown | Optional probe; D6 as the next change |
| A record never used before plays a hidden song offline | Low | Accepted cost; checked at the next use |
| The kinds do not match Spotify's groups | Medium | At most one refused request per kind |
| Spotify gives a very long wait | Medium | The stored shelf works; D5 says so |
| Conflicts with `local-log` Phase 2 in the error files and `lib.rs` | Medium | Land one before starting the other |

## Optional live probe

Only with the maintainer's word: at most 4 read-only requests, one each for saved albums, album tracks, player state and recent plays. It records only the endpoint group, status, reason and `Retry-After`. It would show which are refused now, not the size of any quota.

## Rollback Plan

- Revert the PRs in reverse order. PR 1 can stay alone; PR 2 must not stay without PR 1.
- The schema does not change, so an older build opens the same database and ignores the saved pause.
- After a revert, the next full refresh reads every album again, with its old cost.
- Once 1.1.0 is out, a rollback is a new release.

## Dependencies

- The `CHANGELOG.md` text needs the maintainer's approval.

## Success Criteria

Tests use a mock server or fakes and never call Spotify.

- [ ] A refresh of 39 stored albums makes 1 request, and of 300 makes 6, with none for album tracks.
- [ ] A first refresh of 300 albums of up to 50 tracks makes 6. One new album of 60 tracks adds 2.
- [ ] Opening a sleeve and then putting that record on makes 1 track request. So does putting it on from the crate.
- [ ] A song hidden after the last check is on neither the sleeve nor the record at the next use, and a later refresh does not bring it back.
- [ ] Offline, refused or slower than 2 seconds: the stored tracks show and the record plays.
- [ ] A refusal on page 4 of 6 keeps the first 3 pages and removes nothing.
- [ ] After a quota refusal with `Retry-After`, a restarted app sends no request of that kind until the time has passed; play, pause and volume still go out.
- [ ] A 1.0.0 database opens with every album, track and history entry.
- [ ] The 1.1 section of `CHANGELOG.md` says what 1.0.0 did, what listeners saw and what changed.
- [ ] Live, by the maintainer: the shelf opens with the approved texts, and a hidden song is gone at the next use.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
