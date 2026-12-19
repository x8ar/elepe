# Exploration: hidden-track-filter

Date: 2026-12-18. Branch `feat/hidden-track-filter-1` off main `1d62334`. Follow-up to the archived `side-start-reliability` ("Problem 2").

## 0. Summary

- Elepé stores every track Spotify lists and sends all of them in the side's `uris`. It never reads `is_playable`.
- A track Spotify will not play gives one of two outcomes:
  - The player stays paused at 0.
  - The player reports a URI that is not on the side.
- Both outcomes are `Verdict::Inconclusive` in the landing check (`landed_on`). The check gives up at 2 s, so the drop does nothing, silently.
- Recommended: **filter at the adapter** (option a). Keep `uri` as Spotify returns it for the user's market. No schema change, no UI change.
- Size is about 260 changed lines including tests and the spec delta, so it fits the 400-line budget in one PR.
- Two things must be settled live before the design (section 6):
  - Whether `me/albums` inline tracks carry `is_playable`.
  - Whether the 3 failing sides contain unplayable or relinked tracks. That is only a hypothesis today.

## 1. Current state: the fetch path

`crates/elepe-spotify/src/library.rs`:

- `ApiTrack` has only `uri`, `name`, `duration_ms`, `disc_number` and `track_number`. There is no `is_playable`, `restrictions` or `linked_from`.
- `playable()` is misnamed. It drops only entries without a URI. It then orders by `(disc_number, track_number)` when every track has both.
- `page()` adds `limit=50` and `offset` only. There is **no `market` parameter on either endpoint**.
- `saved_albums` calls `me/albums`, which returns whole album objects with the first 50 tracks inline.
- `complete()` uses the inline tracks when `is_complete()` is true: `next` is none and `total <= items.len()`. Otherwise it calls `album_tracks(id)`, which paginates `albums/{id}/tracks` by offset.
- `DEFAULT_SCOPES` (`crates/elepe-spotify/src/auth/mod.rs:67`) has 5 scopes: `user-library-read`, `user-read-playback-state`, `user-modify-playback-state`, `user-read-currently-playing`, `user-read-recently-played`. **`user-read-private` is absent.**
- The fixtures README says `GET /me` fixtures carry no `country` because that needs `user-read-private`, which Elepé does not request.
- Live evidence from side-start-reliability: `GET albums/{id}/tracks?market=from_token` worked with these scopes and returned `is_playable`. A hidden Quevedo track (*Underwater* #9) came back as `is_playable=false, restrictions.reason="market"`.
- Elepé's own fixtures confirm that `available_markets` is already absent from live answers.

## 2. Spotify Web API findings

Fetched 2026-12-18. The reader tool summarizes pages, so the quotes below are the tool's extracts, not guaranteed verbatim. Re-read the pages before the spec cites them.

**Does `is_playable` appear on simplified tracks in saved albums, album tracks and Get Album?**

- Yes, on all three.
- Get Album Tracks: "Part of the response when Track Relinking is applied. If `true`, the track is playable in the given market. Otherwise `false`." <https://developer.spotify.com/documentation/web-api/reference/get-an-albums-tracks>
- The simplified track schema in Get User's Saved Albums and Get Album lists the same field and the same `restrictions`. <https://developer.spotify.com/documentation/web-api/reference/get-users-saved-albums>, <https://developer.spotify.com/documentation/web-api/reference/get-an-album>
- The wording ties it to relinking being applied. Whether the field appears without `market` is **unverified** (live check L3).

**Does it require `market`?**

- The docs for all three endpoints say: "If a country code is specified, only content that is available in that market will be returned."
- With a user token, "the country associated with the user account will take priority over this parameter." Get Album Tracks adds: "If neither market or user country are provided, the content is considered unavailable for the client."
- Saved Albums and Get Album Tracks both document `market`.
- The relinking guide says relinking is applied when `market` is supplied. <https://developer.spotify.com/documentation/web-api/concepts/track-relinking>

**Does `market=from_token` work?**

- The relinking guide documents it: "`from_token` uses the country of the user the access token belongs to, so it needs a user access token."
- The three reference pages do not mention `from_token`.
- It is confirmed live for `albums/{id}/tracks` (2026-12-18). It is unverified for `me/albums`.

**`restrictions.reason`:**

- `market`: "The content item is not available in the given market."
- `product`: "...not available for the user's subscription type."
- `explicit`: "...explicit and the user's account is set to not play explicit content."
- "Additional reasons may be added in the future", so unknown values must be handled safely.
- In all cases `is_playable` is false and no replacement exists.

**`linked_from`:**

- It is the original track when a track was relinked to a playable copy in the market.
- It is **not in the schema** of Saved Albums, Get Album or Get Album Tracks.
- The February 2026 changelog lists "[REMOVED] **linked_from** - Original track when relinked." <https://developer.spotify.com/documentation/web-api/references/changes/february-2026>
- The December 2026 changelog's Personal-tier reverted list brings back only `available_markets` (Album, Audiobook, Chapter, Show, Track), `album_group`, `label` and `publisher`. **`linked_from` stays removed.** <https://developer.spotify.com/documentation/web-api/references/changes/december-2026>
- Consequence: the original URI of a relinked track is no longer obtainable. Only the URI valid in the user's market is.

**Does `market` need `user-read-private`?**

- No page says so. The relinking guide, the Saved Albums page and the Get Album Tracks page do not mention that scope.
- `GET /me` `country` did need it, but the February 2026 changelog removed `country` from the User object. Fetching the market from the profile is a dead end. `from_token` is the only way to avoid hard-coding a country.
- The profile page lists only `account_id`, `display_name`, `external_urls`, `href`, `id`, `images`, `type` and `uri`. <https://developer.spotify.com/documentation/web-api/reference/get-current-users-profile>

**Deprecated or removed items that matter here:**

| Item | Status | Source |
|---|---|---|
| `available_markets` (Album, Track) | Deprecated. Removed in Feb 2026. Reverted in Dec 2026 for the Personal tier only (Dev Mode renamed Personal). | Dec 2026 changelog |
| `linked_from` | Removed, not reverted | Feb 2026 changelog |
| User `country` | Removed, not reverted | Feb 2026 changelog |
| `external_ids` | Removed, reverted in March 2026 | March 2026 changelog |
| `GET /markets` | Removed | Feb 2026 changelog |

- Saved Albums, Get Album and Get Album Tracks all remain available.
- `is_playable`, `restrictions` and the `market` parameter are not mentioned in any 2026 changelog read. No deprecation of them was found.
- **Freshness caveats:**
  - The December 2026 page dates entries only to the month.
  - The migration guide does not say which tier the February removals hit. The December Personal list shows Elepé is on the affected tier.
  - A web search result hinted the Business and Personal changelogs differ. Only the Personal list was read. Elepé is a personal-tier app, so use Personal.
  - A Spotify change after these pages were read could still alter behavior.

## 3. Ripple analysis

**Library adapter**

- `ApiTrack`, `playable()` and `page()` change.
- `saved_albums` and `album_tracks` must send the market on every page.
- The inline `tracks.next` and pagination logic is unchanged.

**Core port**

- `crates/elepe-core/src/ports/library.rs`: only the doc comments change ("playable tracks only").
- `crates/elepe-core/src/shelf.rs` (`sync_shelf`) is unchanged.
- `Album::tracks` is already "tracks in play order", and the domain never alters the order.

**Store**

- `write_album` in `crates/elepe-store/src/shelf_repo.rs` deletes and re-inserts all `album_tracks` rows on every upsert. A filtered list simply replaces the old one.
- `albums.total_tracks` is written as `album.tracks.len()`, so the shelf's "N tracks" counts playable tracks.
- Migrations live in `crates/elepe-store/src/migrations/` (001 to 003), appended by `rusqlite_migration`'s `user_version`. 003 added `disc_number`.
- **Option (a) needs no migration.**
- A `playable` column for option (b) would be migration 004, nullable or `DEFAULT 1`. Old rows would read as playable until the next refresh.

**Side packing**

- `pack(&[Track], policy)` returns `Side { tracks: Range }` indexing into the slice it was given.
- Consumers index the **same** `album.tracks` with those ranges: `layouts()` in `turntable/layout.rs` and `AlbumSidesView::pressed` in `src-tauri/src/commands/shelf.rs`.
- Option (a) is safe because `album.tracks` is already filtered.
- Option (b) would break this pairing. Packing a filtered subset while the album holds the full list gives a `PlanMismatch` or wrong tracks. It needs an `Album::playable_tracks()` used consistently in all three places.
- Sides can change after a refresh for an album with hidden tracks. Fewer or shorter tracks can change the side count.
- The platter case is covered. The spec "The record keeps the sides it was pressed with" and `pressed_sides` keep a loaded record's pressing across a refresh, so a refresh never re-presses a record on the platter.

**Listening history**

- `album_listens` and `side_listens` are keyed by `album_id` and `side_label`. They never store track URIs, and `001_initial.sql` has no foreign key to `albums`.
- `plays` stores the URI Spotify reports (`recently_played`). It is never matched against `album_tracks`.
- No ripple from filtering or relinking.
- Old listens of a side letter that no longer exists are harmless.

**Turntable runtime**

- `SideLayout::new` builds `uris` and start offsets from the filtered tracks. No code change.
- **Inference, not run:**
  - An unplayable track on a side makes the player skip to the next on-side track.
  - `landed_on` then returns `Wrong{found}`.
  - That triggers `Prime`, which cannot help, and then ends in `Effect::Mislanded`.
  - Filtering removes this false positive. It was already flagged in side-start-reliability under "Hidden first track".
- When the player pauses or reports an off-side URI, the check is `Inconclusive` for the whole window and ends in `Step::Settled`. That is the observed silent no-op.
- `landing.rs`, `clock.rs` and `machine.rs` need no change for option (a).

**UI**

- The sleeve back, the groove list and `SleeveView` render `SideTrack { title, duration_ms }` from `AlbumSidesView`. A filtered album just shows fewer rows.
- The crate counter uses `total_tracks`.
- A greyed "hidden track" row (option b) needs a new DTO field and ts-rs bindings regenerated under `ui/src/ipc/bindings/`. It also needs a design and art decision, which belongs to the maintainer.

**Affected files, option (a)**

- `crates/elepe-spotify/src/library.rs`
- `crates/elepe-spotify/tests/library.rs` plus new fixtures under `crates/elepe-spotify/tests/fixtures/`, and the fixtures README
- `crates/elepe-core/src/ports/library.rs` (doc only)
- `openspec/specs/album-shelf/spec.md` (new requirement)
- Maybe `crates/elepe-spotify/examples/shelf.rs`

**Additional files, option (b)**

- `crates/elepe-core/src/model/album.rs` (`Track`)
- `crates/elepe-store/src/shelf_repo.rs` and `migrations/004_*.sql`
- `crates/elepe-core/src/packing/mod.rs`, `turntable/layout.rs`, `src-tauri/src/commands/shelf.rs`
- `SideTrack` DTO, the UI bindings, `SleeveView.tsx`, `GrooveList.tsx`, `SleeveBack.tsx`
- About 40 `Track { .. }` literals across roughly 26 files (Grep found 51 matches, some of them other types).

## 4. Options

| # | Approach | Pros | Cons | Effort |
|---|---|---|---|---|
| a | **Drop unplayable tracks at the adapter** | No schema or UI change. The side's `uris` stay exact, so the landing check, clock and packing are untouched. Easy to extend later. | Hidden tracks are invisible. Sides differ from the physical album. A track hidden after the last refresh is still sent. | Low, about 260 lines |
| b | Keep in the store with a flag, pack only playable, show greyed | Honest sleeve. The flag survives a track coming back. | Migration 004 (one-way door). Pack and layout range pairing must be redone. DTO, bindings and UI. Needs a design-approved greyed row. | High, about 600 to 750, so a chain |
| c | Keep everything and skip at play time | Sleeve unchanged. | Durations still count the skipped track, so the clock drifts. Offsets break. Side lengths lie. The player still has to be told what to skip. | Medium, brittle |

**Relinking sub-decision**

- **Store the URI Spotify returns for the market (recommended).**
  - It is the URI the player reports, so the landing check's on-side test and the `uris` list match.
  - If the URI was not relinked, nothing changes.
  - A relinked URI hypothetically explains the "player reports a URI not on the side" cases, which is why sending original URIs may cause the failure.
- Storing the original plus `linked_from` is no longer possible, because `linked_from` was removed in February 2026.

**One-way doors (distribution from 1.1)**

- Option (a) has none. It changes no stored shape. The next refresh rewrites `album_tracks` wholesale, so a later move to option (b) loses nothing.
- Option (b)'s migration 004 is a one-way door. Migrations are forward-only with no downgrade, so a released schema cannot be taken back.
- Dropping tracks silently is a behavior commitment. Document it in the `album-shelf` spec.

## 5. Product questions and size

Each question has a recommendation.

1. Should unplayable tracks disappear from the record, or show greyed? Recommend disappear now, and put greyed display in `docs/v2-ideas.md`.
2. Is it acceptable that a record has fewer tracks and different sides than the physical album? Recommend yes, and state it in the spec.
3. For a relinked track, keep the URI Spotify gives for the market? Recommend yes. The original is unobtainable anyway.
4. What about an album whose tracks are all unplayable? Recommend keep it on the shelf and let the existing empty-album fault apply, rather than silently shrinking the shelf.
5. If `me/albums` inline tracks lack `is_playable`, accept one extra `albums/{id}/tracks` request per album on each refresh? Decided by live checks L2 and L3. Recommend fetching only the albums where the inline list lacks the field.
6. A track hidden after the last refresh is still sent. Accept that for this change? Recommend yes, with a follow-up.
7. A silent no-op drop could get its own fault: "the needle did not land", after the landing check gives up with no right read. Recommend a separate change, because it touches the turntable machine, the IPC bindings and UI text.
8. Tell the listener when tracks were dropped? Recommend a debug log of the count only.

**Size estimate for option (a), changed lines including tests:**

| Part | Lines |
|---|---|
| `library.rs`: fields, filter, `market` query on both endpoints | about 45 |
| Unit and wiremock tests | about 110 |
| Fixtures | about 40 |
| Spec delta (new `album-shelf` requirement) | about 40 |
| Docs and comments | about 25 |
| **Total** | **about 260** |

- Option (b) is about 600 to 750, a chain of 2 to 3 slices.
- Option (c) is about 350 and not recommended.

## 6. Live, read-only checks (GET only, no audio)

Use a temporary example on the existing `SpotifyHttp` client, the same technique as the earlier probes. Do not commit it. Do not call `play`, `pause` or `transfer`.

- **L1: cause of the 3 failing sides.**
  - For the albums behind album index 32 and 34, resolve the ids from the stored shelf. The store lists by artist, then title, then id, and the live "index" must be mapped to ids first.
  - Run `GET albums/{id}/tracks?market=from_token&limit=50` and `GET albums/{id}/tracks?limit=50` for each.
  - Per track, compare `uri`, `is_playable`, `restrictions.reason` and the presence of `linked_from`.
  - Compare each answer with the stored `album_tracks.track_uri` read from the local database.
  - The result separates three causes: an unplayable track, a relinked URI, or neither.
  - If neither, filtering does not explain the 3 failures and the design needs rethinking.
- **L2: inline tracks of `me/albums`.**
  - Run `GET me/albums?limit=5&market=from_token` and the same without `market`.
  - Check whether `items[].album.tracks.items[]` carry `is_playable` and `restrictions`.
  - Check whether URIs differ from the no-market answer.
  - Check that `from_token` is accepted (no 400).
  - This settles open question 4 of the previous exploration and the size of the per-album fallback.
- **L3: `is_playable` without `market`.**
  - Run `GET albums/{id}/tracks?limit=50` on the known-hidden Quevedo *Underwater* album, with and without `market`.
  - This shows whether the field appears without `market` and whether the hidden track #9 stays `is_playable=false`.
  - It also records the `restrictions.reason` value actually returned.
- **L4: full-shelf scan.**
  - Run one `GET albums/{id}/tracks?market=from_token` per album, sequentially through the rate-limited client.
  - That is about one request per saved album. Get the maintainer's OK on the count first.
  - List every track with `is_playable=false`, every URI that differs from the stored one, and every album where all tracks are unplayable. This sizes the effect on real data.
- **L5: scopes and profile.**
  - Read the granted scopes from the stored token response. Do not print the token.
  - Run `GET me` and confirm `country` is absent, as the changelog says.
- **L6: relinking seen in history.**
  - Read the local `plays` table (`source='recently_played'`) for plays of albums 32 and 34. Optionally add one `GET me/player/recently-played?limit=50`.
  - Compare the URIs Spotify reports with the stored `album_tracks` URIs. A difference confirms relinking on playback without playing audio.

## 7. Recommendation

1. Run L1 to L3 first (a few GETs), and L4 if the maintainer agrees to the request count.
2. If L1 shows unplayable or relinked tracks on the failing sides, use option (a):
   - Add `market=from_token` to both endpoints.
   - Parse `is_playable`, and drop only `Some(false)`.
   - Treat a missing field as playable, so the forgiving-parse rule holds.
   - Keep the URI Spotify returns.
   - Log the count at debug level.
   - Add an `album-shelf` requirement: a track Spotify reports as not playable in the user's market is not pressed on a side.
3. If L2 shows no nested `is_playable`, add the per-album fetch only for albums whose inline list lacks it.
4. Keep option (b) and the "needle did not land" fault as separate follow-ups.
5. Strict TDD, in red order:
   - Unit tests of `playable()` for `Some(false)`, `None`, `restrictions` and a relinked URI.
   - Wiremock tests asserting `market` is on every page of both endpoints.
   - A wiremock test that a filtered album yields shorter sides through `pack` in `elepe-core`.
   - A store test that a re-sync with fewer tracks replaces the old list.

## 8. Risks

- The cause of the 3 live failures is a hypothesis until L1 runs.
- The docs quotes are second-hand. `is_playable` and `from_token` behavior on `me/albums` is unverified.
- Spotify has removed fields in 2026 (`linked_from`, `country`). It may change `market` or `is_playable` behavior again without notice. Keep parsing forgiving.
- If inline tracks lack `is_playable`, refresh cost rises by one request per album. That risks the rate limit on large shelves.
- A track whose playability changes between refreshes can appear or vanish, so sides can change after a refresh. A loaded record keeps its pressing.
- A track hidden after the last refresh is still sent and skipped silently, until a follow-up fault exists.
- A shorter record than the physical album may surprise listeners. Document it in the spec.
- An album with all tracks unplayable ends in the existing empty-album fault. Decide the UX (question 4).

## 9. Ready for proposal

Yes, with a condition. Run live checks L1 to L3 first, because they decide whether the fix is only a filter or also needs the per-album fallback, and whether it explains the 3 failures. Then run `sdd-propose` for option (a) as one change of about 260 lines. Defer option (b) and the "did not land" fault.

## 10. Live check results (2026-12-18, GET only, no audio)

Run with a temporary, uncommitted example on `SpotifyHttp` and a read-only look at the local database.

- **L5:** `GET me` returns only `account_id`, `display_name`, `external_urls`, `href`, `id`, `images`, `type` and `uri`. There is no `country`, as the changelog says. Every `market=from_token` request below succeeded with the current 5 scopes, so `market` does not need `user-read-private`.
- **L2:** the shelf has 39 saved albums and 570 inline tracks, and no inline list is paged.
  - Without `market`, `is_playable` is absent on all 570 inline tracks.
  - With `market=from_token`, `me/albums` is accepted, and `is_playable` is present and `true` on all 570.
  - No URI differs between the two answers. No album has an unplayable track today.
  - So the inline tracks do carry the field when `market` is sent: no per-album fallback is needed.
- **L1:** albums at saved index 32 (Deltron 3030, 24 tracks) and 34 (LOS FLAVORZ, 7 tracks) have every track `is_playable=true` with `market`, the same URIs with and without it, no `linked_from` and no `restrictions`. **The 3 off-side drops of the 2026-12-19 live gate are not explained by unplayable or relinked tracks.** Their cause is still unknown (a transient Spotify answer is the leading guess).
- **L3:** *Underwater* (saved index 17) track #9, "Los Oidos Cambian (Interlude)", is now `is_playable=true`. On 2026-12-18 it was `false` with `restrictions.reason="market"` while the maintainer had it hidden in Spotify. A track the listener hides comes back as unplayable for the market, and the flag clears when it is unhidden.
- **L6:** no local play has a saved-album context. Six plays have a URI not on the shelf but a title that is (*Money Trees*, *AIRE*, *HOT!* three times, *CANGREJOS*); they are most likely the same song from another release played from elsewhere, not relinks. No evidence of relinking.

- **L7, positive control (maintainer-hidden tracks):** the maintainer has 4 tracks hidden in Spotify: *Me Muevo Con Dios* (saved index 7) #10 and #22, *LYKE MIIKE* (index 0) #20, and *Happier Than Ever* (index 20) #10, hidden minutes before the run.
  - `albums/{id}/tracks?market=from_token`: all 4 come back `is_playable=false`, `restrictions.reason="market"`, same URI, no `linked_from`. Every other track of those albums is `true`.
  - `albums/{id}/tracks` without `market`: `is_playable` is absent, but `restrictions.reason="market"` is present on the same 4 tracks.
  - `me/albums` inline tracks, with or without `market`: **all 4 look normal** (`is_playable=true` with `market`, no `restrictions` on any of the 570 inline tracks either way).
  - A hide takes effect within minutes (*OverHeated*), and an unhide clears it (*Underwater* #9).

**What this changes:**

- The real-world trigger is a track the listener hides in Spotify, not market restrictions on this shelf. Elepé should respect a hidden track instead of sending it.
- **The inline tracks of `me/albums` never show a hidden track.** Only `albums/{id}/tracks` does. So the filter needs one `albums/{id}/tracks?market=from_token` request per album on each full refresh (39 today), which replaces the "no extra requests" reading of L2. The existing `album_tracks` pagination path can be reused for every album. Request volume on large shelves and the refresh cadence become design questions.
- The filter should drop a track when `is_playable` is `false`, or when `restrictions` is present; a missing field stays playable.
- The proposal must not claim to fix the 3 off-side drops.
