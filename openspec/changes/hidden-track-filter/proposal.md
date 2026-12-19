# Proposal: A hidden track stays off the record (hidden-track-filter)

When the listener hides a track in Spotify, Elepé leaves it off the record. On every refresh the Spotify adapter reads each album's tracks for the listener's market and drops the tracks Spotify says the listener cannot play. The core, the store, the packing, the turntable and the UI keep working on the list they receive, so they do not change.

## Intent

**Problem.** Elepé stores every track Spotify lists and sends all of them in a side's `uris`. It never reads `is_playable`. Verified live on 2026-12-18 (`exploration.md`, section 10):

- A track the listener hides in Spotify comes back from `GET albums/{id}/tracks?market=from_token` as `is_playable=false`, `restrictions.reason="market"`, with the same URI and no `linked_from` (4 of 4 hidden tracks, L7). Without `market`, `is_playable` is absent but `restrictions.reason="market"` is still present.
- A hide takes effect within minutes, and an unhide clears it (*Underwater* #9, L3).
- The inline tracks of `GET me/albums` never show a hidden track, with or without `market`: all 570 look playable and none has `restrictions` (L2, L7).
- When a hidden track is on a side, the player either stays paused at 0 or reports a URI that is not on the side. The landing check reads both as inconclusive and gives up after 2 s, so the drop does nothing and nothing says so. A hidden first track can also look like a wrong landing and cost a useless correction (side-start-reliability, "Hidden first track").

**Why it matters.** Hiding a track is the listener's explicit choice in Spotify. Elepé ignores it today and then fails silently when it reaches that track. From 1.1 every listener with hidden tracks will hit this.

**Why now.** It is the open follow-up of the archived `side-start-reliability` ("Problem 2"), and it should land before the first installer.

**What success looks like.** After a refresh, no hidden track is on any side of any record, so it is never sent, and nothing else about the shelf or the turntable changes.

## Scope

### In Scope

1. **Per-album track read for the market.** Every album of a refresh gets its tracks from `GET albums/{id}/tracks?market=from_token`, on every page, through the existing `album_tracks` pagination. The inline tracks of `me/albums` are no longer used, because they cannot show a hidden track.
2. **The filter.** A track is dropped when Spotify marks it as not playable (rule in decision D6). A track whose playability fields are missing stays playable, so the forgiving-parse rule of the adapter holds.
3. **URIs as Spotify returns them** for the market, unchanged. No relinking was seen on this shelf, and `linked_from` no longer exists.
4. **A debug log** of the number of tracks dropped per album. No user-facing text.
5. **Doc updates:** the `library.rs` module docs, the `LibraryPort` doc comments ("tracks the listener can play, in play order") and the fixtures README.
6. **Spec delta** for `album-shelf` (see Capabilities).
7. **Deferred ideas recorded** in `docs/v2-ideas.md`: greyed display of hidden tracks, a "the needle did not land" fault, and a fresh track read when a record is loaded (see Approach, "Alternatives not taken").

### Out of Scope (non-goals)

- **The 3 off-side drops of the side-start-reliability live gate.** L1 showed that their albums have no hidden, restricted or relinked track. This change does not fix them. The maintainer downgraded them on 2026-12-18 to an observation to watch: they happened under a burst of probe drops on a test machine with an unusual audio setup, and they are reopened only if they recur in normal use. The deferred "needle did not land" fault would make any such drop visible.
- **Greyed or marked hidden tracks** on the sleeve back or the groove list (option b of the exploration). It needs migration 004, a new DTO field, regenerated bindings and an approved design. Deferred.
- **A "the needle did not land" fault** when the landing check gives up with no right read. It touches the turntable machine, IPC bindings and UI text. Deferred.
- **Skipping at play time** (option c). Rejected in the exploration: the clock and the side lengths would lie.
- **Telling the listener that tracks were dropped.** A debug log only.
- **Picking up a hide made while a record is loaded, or before the next refresh.** See decision D4.
- **Incremental refresh.** Not possible for this signal (see Approach).
- **Any schema, IPC, binding or UI change.**

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `album-shelf`:
  - **New requirement "Tracks the listener cannot play"**: a track that the provider reports as not playable for the listener (hidden by the listener, or restricted in their market) MUST NOT be in the album's track list on the shelf, so it is on no side, never sent to the player and not counted in the album's number of tracks. A track whose playability is not stated MUST be kept. The remaining tracks MUST keep their order and the URIs the provider gave for the listener's market. Scenarios: a hidden track is left out; an album with nothing hidden is unchanged; a track with no playability fields is kept; an unhidden track comes back at the next refresh; a hide made after the last refresh is still on the record until the next refresh, and a record on the platter keeps its pressing (D4); an album whose every track is hidden (per D3).
  - **"Local cache", scenario "The first refresh fills the disc numbers"**: its line "no request is made for the disc numbers alone: the refresh's own answers carry them" stays true, but every album now gets a track request of its own. The spec phase should check that the line still reads correctly next to the new requirement, and reword it if it does not. Its test (`no_request_is_made_for_the_discs_alone`) changes either way.
  - Unchanged: "Shelf listing", "Sync changes", "Rate-limit resilience", "Empty and unauthenticated states".
- `side-packing`: **no delta.** Packing takes the album's ordered track list, which `album-shelf` now defines. "Every track MUST appear in exactly one side" and "no track is ever dropped" still hold for that list. The spec phase adds a delta only if review finds the wording ambiguous.
- `turntable-playback`: no delta. "The record keeps the sides it was pressed with" already covers a refresh while a record is on the platter.

## Approach

Option (a) of the exploration: filter at the Spotify adapter, before anything reaches the core.

| Layer | Change |
|---|---|
| `elepe-spotify/src/library.rs` | `ApiTrack` gains `is_playable: Option<bool>` and an optional `restrictions` presence. `playable()` applies the filter (D6) and keeps its ordering rule. `album_tracks` sends `market=from_token` on every page. `complete()` always calls `album_tracks`, so the inline track list and `is_complete` go away. A `debug!` logs the dropped count with the album id. `me/albums` is unchanged. |
| `elepe-core/src/ports/library.rs` | Doc comments only. |
| Core, store, packing, turntable, IPC, UI | No change. `write_album` already replaces an album's tracks wholesale, and `total_tracks` is written from `album.tracks.len()`. |

**Why at the adapter.** Hiding is a provider fact, so the provider adapter decides it. The domain keeps one meaning for `Album::tracks` (the tracks in play order), the side `uris` stay exact, and packing, the landing check and the clock need nothing new.

**Request volume and refresh cost.** The shelf refreshes in full: once each time the app opens (after the cached shelf is shown) and whenever the UI asks for a refresh. There is no incremental refresh today.

- Requests per refresh go from `ceil(albums / 50)` (plus one for each album over 50 tracks) to `ceil(albums / 50) + albums`.
- All of them are background requests through the shared limiter (bucket 10, 2 kept for interactive calls, refill 2 per second). Interactive calls (playback, volume) keep their reserve, so the turntable stays responsive during a refresh.

| Shelf | Requests today | Requests after | Refresh time at the limiter's pace |
|---|---|---|---|
| 39 albums (today) | 1 | 40 | about 16 s (8 at once, then 2 per second) |
| 300 albums | 6 | 306 | about 2.5 min |
| 500 albums | 10 | 510 | about 4 min |

- During that time the cached shelf is shown and marked stale, as it is today. Nothing waits on the refresh except the stale mark.
- **Only changed albums cannot be re-fetched.** A hide changes nothing that `me/albums` returns: the inline tracks look normal (L7), and an album has no version or snapshot id to compare. Every album has to be read on every full refresh to see a hide.
- **A longer refresh is more exposed to throttling.** A 429 whose `Retry-After` is more than 30 s (`max_wait`) fails the whole sync, and the cached shelf stays as it was (the atomic sync of today). On 39 albums the risk is small. Decision D5 records it.

**Alternatives not taken.**

- **Read the tracks when a record is loaded**, one interactive request per load, instead of per album per refresh. It would catch a hide made after the last refresh and cost far fewer requests. But it adds a network step to every load, needs an offline fallback to the cached tracks, and can press a record differently from the sleeve the crate just showed. It touches the turntable commands and the core load path, which is more weight than this change needs. Recorded in `docs/v2-ideas.md`.
- **Get Album (`albums/{id}`) instead of the track list.** Also one request per album, so it saves nothing, and whether its tracks show a hide is not verified.
- **Keep the inline tracks and fetch only albums that look affected.** Impossible: the inline list never shows a hide.

## Decisions (maintainer)

Each one has a recommended answer.

**Resolved 2026-12-18:** the maintainer approved D1 to D6 as recommended: (a) for every decision. D3 keeps the existing copy "That record has nothing to play."

| # | Decision | Options | Recommended |
|---|---|---|---|
| D1 | A hidden track on the record | (a) it disappears from the record; (b) it shows greyed and is skipped | **(a)**. No schema or UI change, and the sides stay exact. (b) goes to `docs/v2-ideas.md` |
| D2 | The record then differs from the physical album | (a) accept fewer tracks and possibly different sides, stated in the spec; (b) keep the physical sides and leave a gap | **(a)**. The listener chose to hide the track. A record on the platter keeps its pressing until it is put back |
| D3 | An album whose every track is hidden | (a) it stays on the shelf with 0 tracks, and loading it hits the existing "nothing to play" refusal (`DomainError::EmptyAlbum`, `NOTHING_TO_PLAY`); (b) it is kept off the shelf until a track is unhidden | **(a)**. The album is still saved, so removing it would make the shelf disagree with Spotify. The maintainer should check that the existing copy reads right in that case. The 4 hidden tracks seen live are on albums with other playable tracks (L7); a full-shelf scan (L4) was not run |
| D4 | A hide made after the last refresh | (a) the track is still sent until the next refresh, and a loaded record keeps it until it is loaded again; (b) re-read the tracks on load (see Alternatives) | **(a)** for this change. The next app open picks it up. (b) is recorded as a later idea |
| D5 | Per-album fetch cost | (a) accept one request per album per refresh (40 today, about 16 s), with the atomic sync as it is; (b) also make a long refresh survive one throttled album (for example by keeping that album's cached tracks) | **(a)**. Proportionate to a 39-album shelf. (b) changes the core sync and can follow if large shelves show it is needed |
| D6 | The exact drop rule | (a) drop when `is_playable == Some(false)` or `restrictions` is present; (b) `is_playable` decides when present, and `restrictions` decides only when `is_playable` is absent | **(a)**, the direction from the exploration. Both give the same answer on every track seen live. They differ only for `is_playable=true` with `restrictions`, which was never observed. The design confirms it, and a unit test pins it |

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-spotify/src/library.rs` | Modified | Fields, filter, `market=from_token`, always complete per album, debug log, docs |
| `crates/elepe-spotify/tests/library.rs` | Modified | Every album test now serves `albums/{id}/tracks`. New tests for the filter and for `market` on every page |
| `crates/elepe-spotify/tests/fixtures/` | New, Modified | Track-list fixtures for the albums of the existing pages, one with hidden tracks (L7 shape, scrubbed), README |
| `crates/elepe-core/src/ports/library.rs` | Modified | Doc comments only |
| `src-tauri/examples/side.rs` | Unchanged | Its `saved_albums` call makes one more request per album |
| `docs/v2-ideas.md` | Modified | Greyed hidden tracks, "needle did not land" fault, track read on load |
| `openspec/changes/hidden-track-filter/specs/album-shelf/spec.md` | New (spec phase) | Delta spec |

## One-way doors

| Door | Reversible? | Note |
|---|---|---|
| Stored data | Yes | No migration. The next refresh rewrites `album_tracks` and `total_tracks` wholesale, so a revert or a later move to option (b) loses nothing |
| Writes to the listener's Spotify account | Not applicable | Only GETs are added |
| Listening history | Yes | `side_listens` is keyed by album and side letter. When a hide changes an album's sides, older listens stay with the same letter, as already happens after the disc-number change. Nothing is lost or rewritten |
| Behavior commitment | Yes | "A hidden track is not on the record" goes into the spec, so a later change that shows it greyed must amend that requirement |

No one-way door.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Spotify changes `is_playable`, `restrictions` or `market` without notice, as it did with `linked_from` and `country` in 2026 | Med | Missing fields keep the track. The worst case is today's behavior, not a lost track |
| A future `restrictions.reason` drops a track that would have played | Low | D6 records the rule; the debug log shows the drops |
| A long refresh on a large shelf hits a throttle and fails as a whole | Low today, Med at hundreds of albums | Cache untouched, retried on the next open; D5 (b) is the follow-up |
| The listener is surprised by a record shorter than the album | Low | It follows the listener's own hide; stated in the spec |
| A hide after the last refresh still fails silently | Med | D4; picked up at the next open; the "did not land" fault is a deferred idea |
| The 3 off-side drops are taken as fixed | Med | Listed as a non-goal; the success criteria do not claim them |
| Test churn: every album test needs a per-album mock | High (by design) | Small shared helper and trimmed fixtures; counted in the forecast |

## Rollback Plan

- Revert the single PR. No migration, IPC or binding change to undo.
- The next refresh after the revert stores every track again, hidden ones included, so the shelf returns to today's behavior on its own.
- The spec delta is reverted with the PR.

## Dependencies

- None in code. `openspec/specs/album-shelf/spec.md` exists as the base for the delta.
- The live check in the success criteria needs the maintainer's account with at least one hidden track. It is GET-only plus one normal drop, and the maintainer runs it.

## Size forecast

About 330 to 400 authored changed lines, tests and the spec delta included. The exploration said about 260, but always reading per album moves every existing album test onto the per-album path.

| Part | Lines |
|---|---|
| `library.rs`: fields, filter, `market`, always complete, removal of `is_complete` and inline tracks, log, docs | about 60 |
| Unit tests of the filter (replacing the `is_complete` test) | about 50 |
| Wiremock tests: per-album mocks in existing tests, new filter and `market` tests | about 90 |
| Fixtures and README | about 70 |
| Spec delta | about 55 |
| Port docs and `docs/v2-ideas.md` | about 25 |
| **Total** | **about 350** |

One PR fits the 400-line budget, with medium risk of crossing it. If it does, the natural split is the adapter with its tests in one slice, and the docs and deferred ideas in another. Delivery strategy is `ask-on-risk`: the tasks phase forecasts it.

## Success Criteria

- [ ] A track that Spotify returns with `is_playable=false` or with `restrictions` is not in the album's tracks, on any side, or in the side's `uris` (adapter tests, plus a packing check that the album yields the shorter sides).
- [ ] A track with neither field is kept, in its place in the order.
- [ ] Every `albums/{id}/tracks` request carries `market=from_token`, on every page (wiremock).
- [ ] An album with nothing hidden yields exactly the tracks, order and URIs it has today.
- [ ] Live, maintainer-owned: after a refresh, each track the maintainer has hidden (today *Me Muevo Con Dios* #10 and #22, *LYKE MIIKE* #20, *Happier Than Ever* #10) is missing from its record, and a side that held one of them plays from the track before it straight to the track after it.
- [ ] The proposal and the spec make no claim about the 3 off-side drops.
- [ ] `cargo test --workspace`, `pnpm -C ui test`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint` and `pnpm -C ui typecheck` pass.
