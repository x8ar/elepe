# Design: Opening the shelf costs a few requests (shelf-refresh-cost)

[V] marks a fact read in the source at the given place. [A] marks an assumption. Everything else is a decision of this design.

## Technical approach

Three changes on the existing ports, in this order:

1. A service in the shell checks one album when the listener uses it.
2. The refresh reads only the list of saved albums and stores each page as it arrives.
3. The HTTP client keeps one quota pause per kind of request and saves it through a small port.

No migration and no new window element. `elepe-core` gains types and port methods, and still knows nothing of Spotify, SQLite or Tauri.

## 1. Library port and sync

Today `sync_shelf` reads every page, then writes everything and removes (`crates/elepe-core/src/shelf.rs:30-57` [V]). The adapter reads the tracks of every album while it builds a page (`crates/elepe-spotify/src/library.rs:196-235` [V]).

**Decision 1.1: an album's tracks are complete or absent.**

```rust
pub struct AlbumDetails { pub id: String, pub uri: String, pub title: String,
                          pub artists: Vec<String>, pub image_url: Option<String> }
pub struct SavedAlbum { pub details: AlbumDetails, pub tracks: Option<Vec<Track>> }

// LibraryPort
async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>>;
```

The adapter gives `Some` only when the inline list is present, has no `next`, and matches its stated total if it has one. The inline list goes through `in_play_order`, so the drop rule and the order are the same as today. The adapter never asks for tracks by itself.
- Reason: a partial list cannot be represented, so it cannot be stored by mistake.
- Rejected: a `complete: bool` beside the tracks (easy to ignore); passing the stored ids to the adapter (puts a domain rule in it).

**Decision 1.2: the core decides which tracks to read.** The sync reads the stored ids once, at the start, with `repo.list`. For each page:

| Album | Action |
|---|---|
| Stored | `update_details` |
| New, `Some(tracks)` | `upsert` |
| New, `None` | `album_tracks`, then `upsert`; if the read fails, skip it and go on |

A skipped album is counted in `SyncReport.waiting` and tried at the next refresh. An id already seen in this run is skipped, as today (`shelf.rs:36-38` [V]). `retain_only` runs once, after the last page. A page or storage failure ends the run with an error and removes nothing.

**Decision 1.3: two new repository operations.**

```rust
// ShelfRepo
async fn update_details(&self, albums: &[AlbumDetails]) -> PortResult<()>;
async fn replace_tracks(&self, album_id: &str, tracks: &[Track]) -> PortResult<bool>;
```

- `update_details` writes title, artists, cover and the read time. It leaves `album_tracks`, `total_tracks` and `saved_at` alone, so the count and disc numbers survive. Today's `upsert` cannot serve: it rewrites the tracks and the count (`crates/elepe-store/src/shelf_repo.rs:17-26, 119-148` [V]). There is no saved order to protect: the list is sorted by artists, title and id (`shelf_repo.rs:13-15` [V]).
- `replace_tracks` replaces the tracks and count of one album. It returns `false` and writes nothing when the album is no longer stored.
- Rejected: `upsert` with optional tracks, where one call would mean two things.

**Transactions.** Each repository call is one transaction, as today (`shelf_repo.rs:161-191` [V]). A page uses up to two. A crash between them leaves whole albums, and the next refresh repeats the work safely. Rejected: one transaction per refresh, because it loses the progress D3 wants.

**A page that shifts while the listener saves or removes albums.** Pages are read by offset (`library.rs:176-181, 229-230` [V]).
- Saving one repeats an entry, which is skipped. The new album waits for the next refresh.
- Removing one can hide another album from the run, which would then leave the shelf until the next refresh. This exists today and is accepted. Its history stays.

## 2. The check at use

**Decision 2.1: a service of its own, `src-tauri/src/album_check.rs`.**

```rust
pub struct AlbumCheck { /* library, repo, clock, entries by album id */ }
impl AlbumCheck {
    /// Returns when the stored tracks are ready to be read. Never fails.
    pub async fn before_use(&self, album_id: &str);
}
```

It is a managed state. `sides_of` calls it after `pressed_sides` found nothing; the `turntable_load` command calls it when the platter is empty. Both then read the repository as now (`src-tauri/src/commands/shelf.rs:274-283`, `commands/turntable.rs:200-211` [V]).
- Reason: the constructors of `ShelfService` and `TurntableService` stay, and so do their call sites.
- Rejected: placing it in either service (the other would depend on it); a decorator over `ShelfRepo` (history reads the same repository and would trigger checks).

**Decision 2.2: one entry per album holds the check.** The entry has its start on the monotonic clock, one spawned task and a state: `Waiting`, `Applied`, `Failed` or `GivenUp`.
- The first caller creates the entry and the task. Others join it. This covers the sides and the load, which the UI sends at the same moment (`ui/src/features/turntable/turntableStore.ts:111-133` [V]).
- For 10 minutes from the start the entry answers at once, whatever its result. It lives in memory only; old entries are dropped when a new one is made.
- The clock is the injected core `Clock`. `RuntimeClock` follows tokio's paused time (`src-tauri/src/runtime/clock.rs` [V]).

**Decision 2.3: one deadline, 2 seconds from the start of the check, not from each caller.** The sleeve and the load therefore give up together. The change of state happens under the entry's lock: the task holds it while it calls `replace_tracks`, and a caller whose time is up takes it to set `GivenUp`. After either, the tracks do not change until the next check.

The task is never cancelled, because a rotated refresh token is saved only after its answer arrives (`crates/elepe-spotify/src/auth/mod.rs:413-416` [V]). Rejected: `timeout` around the request itself.

**Decision 2.4: a late answer is kept for a later use.** It stays in the entry and is written at the first use after the 10 minutes, before the new check starts. An open sleeve and its record still agree. An entry that holds a late answer is not dropped before that use. Rejected: dropping it, because a listener whose Spotify always takes more than 2 seconds would never see a hidden song leave; writing it on arrival, because the sleeve could show one list and the record hold another.

**Decision 2.5: only a complete answer replaces tracks.** `album_tracks` returns every page or an error (`library.rs:237-260` [V]). An album that left the shelf meanwhile gets `false` from `replace_tracks` and does not return.

**Decision 2.6: a record on the platter is not checked.** Its pressed sides are served first. After a real restart the platter is always empty, because the driver starts with a new turntable and closing puts the record back (`src-tauri/src/lib.rs:231-245` [V]). A reload of the web view keeps the driver, so the pressed sides still answer.

**Decision 2.7: the check has background priority.** It then obeys the pause for album tracks and is refused locally, without waiting. Rejected: interactive priority, which ignores the pause (`crates/elepe-spotify/src/http/limiter.rs:145-151` [V]) and spends the reserve for play and pause. Cost: until slice 2 lands, a check made during the 40-request refresh waits for a token and may give up.

**The crate's track count.** The database count follows `replace_tracks`, and the next snapshot carries it. Nothing else is needed: the crate hides that text (`ui/src/features/shelf/shelf.css:170-174` [V]) and the button has its own label (`CrateView.tsx:197` [V]). No other view uses the field.

**What the listener sees while waiting.**
- Opening a sleeve: "Opening the sleeve…", as today (`ui/src/features/shelf/SleeveView.tsx:150-155` [V]).
- Putting a record on: the trip starts when the load answers, so up to 2 seconds later. Nothing says so meanwhile, and a second press is ignored (`turntableStore.ts:146-167` [V]). The trip's own 1.5-second wait starts only when the record's state arrives (`motion/useRecordReady.ts:7` [V]), so the check does not use it up.
- No new element is proposed. If the wait feels broken live, a text is the maintainer's choice.

## 3. The quota pause

**Decision 3.1: `Failure::Quota(Option<Duration>)`.** `classify` drops the wait for a quota today (`crates/elepe-spotify/src/http/api_error.rs:25-34, 68-79` [V]). Missing means one hour.

**Decision 3.2: the header is capped at 7 days where it is parsed** (`http/client.rs:348-353`). An absurd value would overflow `Instant::now() + duration` and panic, both for a quota and for a plain rate limit (`limiter.rs:127-138` [V]). The cap is a small departure from "as long as Spotify says": after 7 days Elepé asks once more. Rejected: no cap; a checked addition that ignores the wait, which would ask again at once.

**Decision 3.3: each background request states its kind.**

```rust
// elepe-core/src/ports/quota.rs
pub enum RequestKind { SavedAlbums, AlbumTracks, RecentPlays, Account }
pub struct QuotaPause { pub kind: RequestKind, pub from: UtcMillis, pub until: UtcMillis }

#[async_trait]
pub trait QuotaPauseRepo: Send + Sync {
    async fn load(&self, owner: &str) -> PortResult<Vec<QuotaPause>>;
    async fn save(&self, owner: &str, pause: &QuotaPause) -> PortResult<()>;
}
```

`ApiRequest` gains `.kind(RequestKind)`, set in `library.rs`, `history.rs` and `profile.rs`. The limiter replaces `background_suspended_until` with one deadline per kind, never shortened. A background request without a kind shares one deadline of its own that is not saved, so a forgotten kind still pauses.

Rejected: deriving the kind from the path (hidden, breaks silently); one pause for all (D4-B).

**Decision 3.4: an interactive refusal pauses no background kind.** Today it suspends all of them (`client.rs:240-245` [V]). The driver already has its own pause for player reads.

**Decision 3.5: rows in `sync_cursors`.**

| Column | Content |
|---|---|
| `name` | `quota_pause_saved_albums`, `quota_pause_album_tracks`, `quota_pause_recent_plays`, `quota_pause_account` |
| `value` | `<from> <until> <owner>`, both times in RFC 3339 UTC |
| `updated_at` | as today |

`owner` is the first 16 hex characters of the SHA-256 of the Client ID, computed in the adapter, where `sha2` is already a dependency [V]. The Client ID is not a secret (`auth/mod.rs:114` [V]), but its fingerprint is enough to compare. No token, account or album is stored. Rejected: the Client ID itself; a new table (D4).

**Decision 3.6: monotonic time while running, wall clock only when loading.** A saved pause becomes `until - now` when read. It is ignored when it begins in the future, has ended, cannot be parsed or has another owner. More than 7 days left counts as 7 days.

**Decision 3.7: loaded once, before the first background request; saved before the error returns.** A `QuotaPauseRepo` and a `Clock` are given to `SpotifyHttp` through an optional builder, so tests and examples without them work as now. A storage failure is logged and leaves a pause in memory only. Interactive requests never wait for the load.

**Startup order** in `lib.rs`: `data_dir`, `storage::open`, `spotify(..., pauses)`, poller, services. Today Spotify is built first (`lib.rs:180-198` [V]). `Storage` gains `pauses`, with an `Unavailable` stand-in like the others.

**Who does what during a pause**

| Part | Behaviour |
|---|---|
| Poller | No change. Refused locally, it sleeps one hour (`src-tauri/src/runtime/poller.rs:55-91` [V]), so it may resume up to an hour late |
| Account read | Refused locally. The name shows as "Spotify account" (`commands/auth.rs:112-129` [V]) and is asked for again at the next status |
| Driver | Keeps its one-hour pause of player reads (`runtime/driver.rs:20` [V]), in memory only (D6) |
| Play, pause, volume | Interactive: never read a pause (`playback.rs:280-284` [V]) |

**Separate finding: a plain rate limit also stops play and pause.** A `429` that does not name the quota blocks every caller for its whole `Retry-After`, and a wait over 30 seconds fails at once (`client.rs:246-254`, `limiter.rs:152-154` [V]). A long one would disable the turntable until it ends or the app restarts. This design leaves it alone, apart from the cap in 3.2. That is safe for this change, because the reported message comes only from the quota reason. It is not harmless: if Spotify sends long waits without that reason, pauses are neither saved nor per kind. The quota shape itself is still a guess (`crates/elepe-spotify/tests/fixtures/README.md:6-11` [V]). The optional probe would settle it.

## 4. Errors and UI

**Decision 4.1: a refresh that fails part-way returns the shelf and the problem.**

```rust
ShelfSnapshot::Ready { albums, stale: bool, problem: Option<IpcError> }
```

Today a failure returns `Err` and the UI keeps the old list (`ui/src/features/shelf/shelfState.ts:62-73` [V]), so the pages just stored would stay unseen until the next open. `sync` now returns `Ready` with `stale: true` and the problem. A lost session, a storage failure and a start without network still return `Err`. `list` always gives `None`. The binding `ShelfSnapshot.ts` is regenerated by `cargo test`. Rejected: a second `shelf_list` after each failure.

**Decision 4.2: the UI chooses the quiet status by code.** `Problem` gains `paused`, true for `QUOTA_EXCEEDED`. `statusOf` then gives the paused text with `role="status"`. No error code or variant is added. `IpcError` keeps fixed sentences and never provider text (`src-tauri/src/commands/error.rs:68-79` [V]).

**Decision 4.3: texts.** Widths in art pixels, computed from the font tables in `ui/src/features/window/textMetrics.ts`. Results at 4x equal those at 2x.

| Place | Text | Pixel 2x / 3x | Accessible 2x / 3x | Room |
|---|---|---|---|---|
| Crate status, first proposal (D5) | "Saved shelf. Refresh paused." | **178.5** / 119 | **179** / 119 | 172 |
| Crate status, candidate | "Saved shelf, not refreshed." | 166 / 111 | 165 / 110 | 172 |
| Turntable, short instruction | "Try again later." | 99.5 / 66 | 92 / 62 | 171 |

- The first proposal of D5 does not fit at 2x or 4x in either font, and `FitLine` would move it (`CrateView.tsx:242-251` [V]). "Saved shelf, not refreshed." fits everywhere, measured in a real browser at 2x, 3x and 4x, and still says that the shelf is the saved one. The maintainer approves the final texts live.
- Empty shelf: the D5 text replaces both sentences shown today (`ShelfView.tsx:105-116` [V]). It is a paragraph, so it wraps and stays still.
- Turntable: the explanation loses "Wait for about an hour." The short instruction "Wait about an hour." names the hour too (`turntableState.ts:139-145` [V]) and needs a new text.
- `bounds.test.ts` checks each line in both fonts at 2x, 3x and 4x, and the paragraph's height.

## Data flow

```
open:   UI -> shelf_list -> stored shelf
        UI -> shelf_sync -> sync_shelf -> page -> store page -> ... -> remove
sleeve: album_sides   -+-> AlbumCheck (one read, 2 s) -> repository -> pack
put on: turntable_load-+
quota:  429 -> classify -> limiter[kind] -> QuotaPauseRepo -> sync_cursors
```

## 5. Tests, RED first

No test calls Spotify or waits real seconds. Time comes from tokio's paused clock and `FakeClock`; slow answers are gates in the fakes. Tests that need a Tauri mock app go in `src-tauri/tests/`.

| Layer | New tests |
|---|---|
| Core, fakes | Pages stored before a failure; no removal after it; stored tracks never read or replaced; a long new album read, or skipped and retried; repeated entry; removal after a skip |
| Spotify, wiremock | 1 request for 39 albums, 6 for 300; `None` when the inline list has more; 2 requests for 60 tracks; one kind's pause leaves the others; `Retry-After` kept and capped; interactive calls sent during every pause; a saved pause stops the first request |
| Limiter, paused time | One deadline per kind; never shortened; ends on time |
| Store | `update_details` keeps tracks, count and discs; `replace_tracks` on a missing album; pause rows round trip, bad value, other owner; the recent-plays cursor is unaffected |
| Shell | Sides and load share one read; 10 minutes after success and failure; both give up at 2 seconds; a late answer changes nothing at once and is stored at the first use after 10 minutes; album removed meanwhile; platter not checked; partial refresh returns its albums and the problem |
| UI | Paused status is not an alert; empty shelf text; no hour on the turntable; widths |

Existing tests that change:

- **Core** `shelf.rs`: `a_failed_page_leaves_the_cached_shelf_untouched`.
- **Store** `tests/shelf.rs`: `a_refresh_gives_a_stored_album_its_discs` moves to the check.
- **Spotify** `tests/library.rs`: `pages_through_the_whole_library_with_an_offset_cursor`, `no_request_is_made_for_the_discs_alone`, `every_album_reads_its_own_track_list`, `a_throttled_track_read_fails_the_page`, `a_track_the_listener_cannot_play_is_left_out`, `an_album_with_every_track_hidden_stays_with_no_tracks`, `fetches_the_tracks_when_the_page_has_none_inline`, `waits_out_a_short_retry_after_and_still_returns_the_page`, plus those that read `.tracks`.
- **Spotify** `tests/http.rs`: `quota_exceeded_suspends_background_calls_but_not_interactive_ones`; the quota tests in `api_error.rs`; in `limiter.rs`, `suspension_refuses_background_but_not_interactive_until_it_ends`.
- **Shell** `commands/shelf/tests.rs`: `a_failed_sync_keeps_the_cached_shelf_visible_and_stale`, `snapshots_serialize_to_the_tagged_shapes_the_ui_expects`, `the_dtos_have_no_field_that_could_carry_a_secret_or_a_provider_uri`, and the `sides_of` tests. The `ShelfRepo` stand-in in `commands/history/tests.rs` gains the new methods.
- **UI**: `shelfState.test.ts`, `shelfStore.test.ts`, `ShelfView.test.tsx`, `turntableState.test.ts:272-273`, `bounds.test.ts`.

## 6. Slices

Each builds and passes alone. Lines are rough and exclude `openspec/`.

| PR | Content | Hidden songs after it | Lines |
|---|---|---|---|
| 1. Check at use | `replace_tracks`, `AlbumCheck`, both commands | Off: the refresh still reads every album | 350-400 |
| 2. Cheap refresh | `SavedAlbum`, `update_details`, page-by-page sync, `problem` in the snapshot and UI state, both examples, fixture notes | Off once the album was checked | 350-400 |
| 3. Quota pause | `Retry-After`, kinds, limiter, port, store, startup order | Same | 380-450 |
| 4. Texts and docs | Quiet status, texts, `bounds.test.ts`, `CHANGELOG.md`, `docs/v2-ideas.md` | Same | 100-150 |

- In slice 1 only, a refresh that read an album before a hide can overwrite a newer check. Slice 2 ends that.
- From slice 2 on, a new album can play a hidden song until its first successful check. D1 accepts this.
- If slice 3 passes 400 lines, split it: 3a, pause per kind in memory with `Retry-After`; 3b, saved pause and startup order.

## File changes

| File | Change |
|---|---|
| `crates/elepe-core/src/shelf.rs`, `ports/{library,shelf,mod}.rs`, `testing/` | Modify |
| `crates/elepe-core/src/ports/quota.rs` | Create |
| `crates/elepe-spotify/src/{library,history,profile}.rs`, `http/{client,api_error,limiter}.rs`, `examples/shelf.rs` | Modify |
| `crates/elepe-store/src/shelf_repo.rs` | Modify |
| `crates/elepe-store/src/quota_pauses.rs` | Create |
| `src-tauri/src/album_check.rs` | Create |
| `src-tauri/src/{lib,storage,auth_backend}.rs`, `commands/{shelf,turntable}.rs`, `examples/side.rs` | Modify |
| `ui/src/features/{shelf,turntable}/`, `ui/src/bounds.test.ts` | Modify |
| `ui/src/ipc/bindings/ShelfSnapshot.ts` | Generated |

**What `local-log` Phase 2 onward will find.** No new error variants, so its exhaustive `code()` tables do not grow. Its log lines will have moved in `client.rs`, `library.rs` and `lib.rs`. `storage.rs` has one more `Unavailable` type. `spotify()` takes the saved pauses and runs after `storage::open`, which its Phase 5 rewrite of the setup must keep. New log lines here use only its allowed fields.

## Threat matrix

N/A: no routing, shell, subprocess, VCS automation, executable-file or process-integration boundary.

## 7. Migration and rollback

- No migration, so a 1.0.0 database opens as it is.
- An older build reads its cursor by exact name (`crates/elepe-store/src/play_log.rs:118-127` [V]) and ignores the pause rows. It also ignores the pause, and its next full refresh reads every album at the old cost.
- Revert in reverse order. PR 2 must not stay without PR 1.

## 8. Live checks for the maintainer

Tests cover restarts and request counts, so one open of the real app is enough.

1. **Texts, in a browser with invented records.** The UI runs with a stand-in for the shell, so no login and no request is needed: the crate status and the empty shelf, in both fonts, at 2x and 3x, and the turntable text.
2. **Normal, one open (4 to 5 requests).** Hide a song in Spotify beforehand. Open that album's sleeve, put it on, and confirm the song is on neither. In the same session, put another album on straight from the crate and judge the wait.

## Open questions

None blocks the build. The texts ("Saved shelf, not refreshed.", the empty shelf, "Try again later." on the turntable) are approved live by the maintainer in PR 4.

Assumptions to confirm while building:

- Tauri runs async commands inside its tokio runtime, so `tokio::spawn` works there.
- Inline tracks carry URIs that the player also reports. They are read without a market, and the landing check compares URIs (`crates/elepe-core/src/turntable/landing.rs:116` [V]). A mismatch would affect only a new album whose first check failed.
