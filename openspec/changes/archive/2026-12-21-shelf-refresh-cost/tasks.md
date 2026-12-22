# Tasks: Opening the shelf costs a few requests, not one per album

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,330 to 1,680 authored, tests included, outside `openspec/`, over 5 PRs |
| 400-line budget risk | High (PR 1 and PR 2 are close to 400 or over it) |
| Chained PRs recommended | Yes |
| Suggested split | PR 1, 2, 3a, 3b, 4, in order; fallback splits for PR 1 and PR 2 below |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

The maintainer prefers a split to a size exception.

### Suggested Work Units

| Unit (lines) | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 (380-450) | Check an album at use | 1 | `cargo test -p elepe album_check` | N/A: a real check needs the listener's login; live in 5.9 | Revert the PR; no stored format changes |
| 2 (380-500) | Cheap refresh, stored page by page | 2 | `cargo test -p elepe-core shelf` and `cargo test -p elepe-spotify --test library` | N/A: mock server and fakes prove the counts; live in 5.9 | Revert the PR; never stays without PR 1 |
| 3a (250-320) | Pause per kind in memory, `Retry-After`, 7-day cap | 3a | `cargo test -p elepe-spotify --test http` | N/A: a real quota refusal cannot be produced on demand | Revert the PR; nothing stored |
| 3b (220-280) | Saved pause and startup order | 3b | `cargo test -p elepe-store --test quota_pauses` and `cargo test -p elepe-spotify --test http` | N/A: same reason; live open in 5.9 | Revert the PR; older builds ignore the rows |
| 4 (100-150) | Texts, changelog, docs | 4 | `pnpm -C ui test` | Browser with invented records (5.6, 5.7) | Revert the PR |

Fallback splits, used only when the line count passes 400:

- PR 1 becomes 1a (tasks 1.1, 1.2: `replace_tracks`) and 1b (the rest).
- PR 2 becomes 2a (tasks 2.1 to 2.8: cheap refresh, a partial failure still returns an error as today) and 2b (tasks 2.9 to 2.12: `problem` in the snapshot and UI state).

## How every phase works

- Order: phases are sequential. Each PR branches from `main` after the one before it is merged. Tasks inside a phase run in order, with one writer; none runs in parallel. `local-log` Phase 2 touches the same error files and `lib.rs`, so it does not run at the same time as this change.
- TDD: write the tests, run them, see them fail (RED), then write the code until they pass (GREEN), then tidy. Record RED and GREEN output in `apply-progress.md`. A RED test may need empty signatures to compile. One commit per work unit, tests included, Conventional Commits.
- No test calls the real Spotify or waits real seconds: mock server, fakes, gates, tokio paused time and `FakeClock`. Shell tests that need a Tauri mock app live in `src-tauri/tests/`.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/`, `Cargo.lock` and generated files. Over 400: split or stop and report. Never cut tests or comments to fit.
- GATES: `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo test --workspace`; `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`. When `ui/` changes, also `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui build`. A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- Tasks marked USER belong to the maintainer. An agent never ticks them.

## Phase 1: Check at use (PR 1)

Until Phase 2 lands, a refresh that read an album before a hide can overwrite a newer check, and a check made during a long refresh may give up (design 2.7). Both are accepted for this slice.

- [x] 1.1 RED: in `crates/elepe-store/tests/shelf.rs`, tests that `replace_tracks` replaces the tracks, disc numbers and count of one album only, and returns `false` and writes nothing for an album that is not stored. Done when they fail.
- [x] 1.2 GREEN: add `replace_tracks` to `ShelfRepo` in `crates/elepe-core/src/ports/shelf.rs`, and implement it in `crates/elepe-store/src/shelf_repo.rs` (one transaction), `crates/elepe-core/src/testing/stores.rs`, the unavailable stand-in in `src-tauri/src/storage.rs` and the stand-in in `src-tauri/src/commands/history/tests.rs`. Done when 1.1 passes; commit.
- [x] 1.3 RED: create `src-tauri/src/album_check/tests.rs` with fakes and paused time: two callers at the same moment make one read; for 10 minutes no second read, after success and after failure; after 10 minutes a new read; unreachable and refused (quota) reads leave tracks and count, and a refusal returns without time passing; callers give up 2 seconds after the start of the check, not of their call; the read is not cancelled and completes later, changing nothing then or within the 10 minutes; a late answer is stored at the first use after 10 minutes, before the new check, even when that one is slow too; an entry holding a late answer is not dropped before that use, other old entries are. Done when they fail.
- [x] 1.4 RED: in `src-tauri/src/album_check/tests.rs`, tests of what a successful check stores: a hidden track leaves (4 of 5, count 4, its URI on no side); an unhidden track comes back in its place; the provider's order and URIs; nothing hidden is unchanged; every track hidden gives an album with no tracks and count 0; disc numbers are filled; a hide made after a check is kept out only at the first use after 10 minutes; an album removed while the read waits is not added back. Done when they fail.
- [x] 1.5 GREEN: create `src-tauri/src/album_check.rs` (`AlbumCheck::before_use`, one entry per album, one spawned task, states `Waiting`, `Applied`, `Failed`, `GivenUp`, injected core `Clock`; design 2.2 to 2.5) and declare it in `src-tauri/src/lib.rs`. Confirm that `tokio::spawn` works inside a Tauri async command and record it in `openspec/changes/shelf-refresh-cost/apply-progress.md`. Done when 1.3 and 1.4 pass; commit.
- [x] 1.6 RED: in `src-tauri/src/commands/shelf/tests.rs` and `src-tauri/src/commands/turntable/tests.rs`: sleeve then load makes one read and both hold the same tracks; a load from the crate alone is checked and the hidden track is not sent to the player; sides and load asked together share one read; the album on the platter is not checked and keeps its pressed sides, also after a hide; offline, the record is pressed on its stored one-disc sides; an album whose every track is hidden is refused with "That record has nothing to play." and no play request. Done when they fail.
- [x] 1.7 GREEN: manage `AlbumCheck` in `src-tauri/src/lib.rs`; call it from `sides_of` in `src-tauri/src/commands/shelf.rs` after `pressed_sides` found nothing, and from `turntable_load` in `src-tauri/src/commands/turntable.rs` when the platter is empty (through a helper the tests can call). The constructors of `ShelfService` and `TurntableService` do not change. Done when 1.6 and `src-tauri/tests/idle_launch.rs` (read-only) pass; commit.
- [x] 1.8 In `crates/elepe-spotify/tests/library.rs`, confirm or add, through `album_tracks`: restricted but marked playable, restriction with no playable flag, not playable with no restriction, neither field; a 60-track album read in 2 requests that both carry `market=from_token`; a failure on page 2 returns an error and no tracks. Done when they pass (they describe behaviour that exists, so no RED is expected; record that); commit.
- [x] 1.9 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 1.10 USER: approve push and PR 1, then merge. Approved and merged on 2026-12-21 as #106, #107 and #108.

## Phase 2: Cheap refresh (PR 2)

- [x] 2.1 RED: in the tests of `crates/elepe-core/src/shelf.rs`: each page is stored as it arrives; a page failure keeps earlier pages and removes nothing (replaces `a_failed_page_leaves_the_cached_shelf_untouched`); a stored album is never read for tracks and keeps them, with title, artists and cover updated; a later refresh does not bring a hidden track back; a new album with inline tracks makes no track read; a new long album is read; when that read fails it is skipped, counted in `SyncReport.waiting`, the others are stored and removed, and the next refresh tries it again; a repeated entry is kept once. Done when they fail.
- [x] 2.2 RED: in `crates/elepe-store/tests/shelf.rs`, `update_details` changes title, artists, cover and read time and leaves tracks, disc numbers, count and `saved_at`; rewrite `a_refresh_gives_a_stored_album_its_discs` so that `replace_tracks` gives the discs and a refresh does not. Done when they fail.
- [x] 2.3 RED: in `crates/elepe-spotify/tests/library.rs`: 1 request for 39 albums and 6 for 300, none for tracks; `Some` only when the inline list is present, has no `next` and matches its stated total, else `None`; inline tracks follow the drop rule and order. Rewrite the existing tests that expect track reads at the refresh (design section 5) so that they call `album_tracks`. Done when the new cases fail.
- [x] 2.4 GREEN: add `AlbumDetails` and `SavedAlbum` to `crates/elepe-core/src/ports/library.rs` and export them from `crates/elepe-core/src/ports/mod.rs`; add `update_details` to `crates/elepe-core/src/ports/shelf.rs`; rewrite `sync_shelf` in `crates/elepe-core/src/shelf.rs` (ids read once with `list`, page by page, `retain_only` after the last page, `waiting` in `SyncReport`); update `crates/elepe-core/src/testing/remote.rs`, `crates/elepe-core/src/testing/stores.rs` and `crates/elepe-core/src/testing/tests.rs`. Done when 2.1 passes.
- [x] 2.5 GREEN: in `crates/elepe-spotify/src/library.rs`, build `SavedAlbum` from the inline list through `in_play_order`; the adapter asks for no tracks by itself. Done when 2.3 passes.
- [x] 2.6 GREEN: implement `update_details` in `crates/elepe-store/src/shelf_repo.rs`, the unavailable stand-in in `src-tauri/src/storage.rs` and the stand-in in `src-tauri/src/commands/history/tests.rs`; adapt `src-tauri/src/auth_backend.rs`, `crates/elepe-spotify/examples/shelf.rs`, `src-tauri/examples/side.rs` and `ScriptedLibrary` in `src-tauri/src/commands/shelf/tests.rs` to the new port. Done when 2.2 passes and the workspace builds with all targets; commit 2.1 to 2.6 as one work unit, or more if each builds.
- [x] 2.7 RED then GREEN: rewrite in `src-tauri/src/commands/shelf/tests.rs` the test of a refresh that does not change the pressed sides: the refresh leaves the stored tracks, the sleeve of the album on the platter makes no read, and after the eject and more than 10 minutes a check gives sides A to D. Add a test that an album removed by a real `sync_shelf` while its check waits for the answer is not added back. Keep `ui/src/features/turntable/turntableStore.test.ts` (read-only) passing for sides read before the pressing. Done when they pass; commit.
- [x] 2.8 Note in `crates/elepe-spotify/tests/fixtures/README.md` that the inline track list of the saved albums is now read, and that it does not show a hidden track. Record in `openspec/changes/shelf-refresh-cost/apply-progress.md` the assumption that inline URIs are the ones the player reports (checked live only by 5.9). Done when committed.
- [x] 2.9 RED: in `src-tauri/src/commands/shelf/tests.rs`: a refresh refused on a later page returns `Ready` with `stale: true`, the stored albums and the problem; a lost session, a storage failure and a start without network still return `Err`; `list` and a successful refresh give no problem. Update the serialization and no-secret DTO tests. Done when they fail.
- [x] 2.10 GREEN: add `problem: Option<IpcError>` to `ShelfSnapshot::Ready` in `src-tauri/src/commands/shelf.rs`; `ui/src/ipc/bindings/ShelfSnapshot.ts` is regenerated by `cargo test`, never edited. Done when 2.9 passes.
- [x] 2.11 RED then GREEN: in `ui/src/features/shelf/shelfState.test.ts` and `ui/src/features/shelf/shelfStore.test.ts`, a `ready` snapshot with a problem replaces the albums and shows the problem; then implement in `ui/src/features/shelf/shelfState.ts` and `ui/src/features/shelf/shelfStore.ts`. Add `problem: null` to the snapshots in `ui/src/App.history.test.tsx`, `ui/src/App.motion.test.tsx`, `ui/src/App.panels.test.tsx`, `ui/src/App.settings.test.tsx`, `ui/src/App.test.tsx`, `ui/src/App.volume.test.tsx` and `ui/src/features/shelf/ShelfContainer.test.tsx`. Done when the UI tests pass, the two R3-6 tests of `ui/src/App.panels.test.tsx` about an album that left the shelf and a restart included; commit.
- [x] 2.12 Run GATES with the `ui` commands and the line count. Done when all pass and the count is recorded.
- [x] 2.13 USER: approve push and PR 2, then merge. Approved and merged on 2026-12-21 as #109, #110 and #111.

## Phase 3: Quota pause in memory (PR 3a)

- [x] 3.1 RED: tests in `crates/elepe-spotify/src/http/api_error.rs` (a quota keeps its wait, or none) and `crates/elepe-spotify/src/http/limiter.rs` (one deadline per kind, never shortened, ends on time, background without a kind has its own, interactive never refused; replaces `suspension_refuses_background_but_not_interactive_until_it_ends`). Done when they fail.
- [x] 3.2 RED: in `crates/elepe-spotify/tests/http.rs`, with paused time: a `Retry-After` of 6 hours holds back that kind for 6 hours and no longer; none means one hour; many years means 7 days, without panic, also on a plain `429`; one kind's pause leaves the others; a refused interactive request pauses no background kind; with every kind paused, interactive requests are sent (replaces `quota_exceeded_suspends_background_calls_but_not_interactive_ones`). Done when they fail.
- [x] 3.3 RED: each background request states its kind: in `crates/elepe-spotify/tests/library.rs` (saved albums; album tracks, at a refresh and at a check, make no request during their pause while the saved albums are still read), `crates/elepe-spotify/tests/history.rs` (recent plays; a saved-albums pause does not stop them; after the pause the plays after the cursor are asked for) and `crates/elepe-spotify/tests/profile.rs` (account). Done when they fail.
- [x] 3.4 GREEN: create `crates/elepe-core/src/ports/quota.rs` with `RequestKind` and export it from `crates/elepe-core/src/ports/mod.rs`; add `Failure::Quota(Option<Duration>)` in `crates/elepe-spotify/src/http/api_error.rs`; cap the header at 7 days where it is parsed, default one hour, `ApiRequest::kind` and no pause from an interactive refusal in `crates/elepe-spotify/src/http/client.rs`; one deadline per kind in `crates/elepe-spotify/src/http/limiter.rs`; set the kind in `crates/elepe-spotify/src/library.rs`, `crates/elepe-spotify/src/history.rs` and `crates/elepe-spotify/src/profile.rs`. No new error variant. Done when 3.1 to 3.3 pass; commit.
- [x] 3.5 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 3.6 USER: approve push and PR 3a, then merge. Approved and merged on 2026-12-21 as #112.

## Phase 4: Saved pause and startup order (PR 3b)

- [x] 4.1 RED: create `crates/elepe-store/tests/quota_pauses.rs`: a pause round trips per kind through `sync_cursors` and a reopened database; another owner and an unparsable value are not returned; the recently-played cursor is unaffected. In `crates/elepe-store/tests/migrations.rs`, a database with the 1.0.0 schema and albums, tracks, disc numbers and history opens with everything still there (it may pass at once, since there is no migration; record that). Done when the pause tests fail.
- [x] 4.2 GREEN: add `QuotaPause` and `QuotaPauseRepo` to `crates/elepe-core/src/ports/quota.rs` and `crates/elepe-core/src/ports/mod.rs`; write `crates/elepe-store/src/quota_pauses.rs` (names and value of design 3.5) and export it from `crates/elepe-store/src/lib.rs`. Done when 4.1 passes; commit.
- [x] 4.3 RED: in `crates/elepe-spotify/tests/http.rs`, with a fake pause repo and `FakeClock`: a saved pause stops the first request of its kind in a new client, and it is sent after the time left; a pause that begins in the future, has ended or has another Client ID is ignored; more than 7 days left counts as 7; a quota refusal is saved before the error returns; a plain `429` saves nothing; a failing repo still pauses in memory; interactive requests do not wait for the load; the pauses are loaded once. In `crates/elepe-spotify/tests/history.rs`, a saved recent-plays pause stops the request at startup. Done when they fail.
- [x] 4.4 GREEN: in `crates/elepe-spotify/src/http/client.rs` and `crates/elepe-spotify/src/http/limiter.rs`, add the optional builder taking a `QuotaPauseRepo`, a `Clock` and the owner (first 16 hex characters of the SHA-256 of the Client ID); monotonic time while running, wall clock only at load; a storage failure is logged with no token, account or album. Done when 4.3 passes and `crates/elepe-spotify/tests/redaction.rs` (read-only) passes; commit.
- [x] 4.5 RED: in `src-tauri/src/runtime/poller/tests.rs`, a poll refused at startup makes no further attempt before its sleep ends, leaves the cursor unchanged and keeps the stored history readable, and resumes afterwards; in `src-tauri/src/storage.rs` tests, an unopened database gives an unavailable pause repo that returns the typed error. Done when the new cases fail (the poller case may pass at once, since the poller does not change; record that).
- [x] 4.6 GREEN: add `pauses` to `Storage` with its `Unavailable` stand-in in `src-tauri/src/storage.rs`; `SpotifyBackend::ports` takes the pause repo and the clock in `src-tauri/src/auth_backend.rs`; in `src-tauri/src/lib.rs` the order is data folder, `storage::open`, Spotify with the pauses, poller, services; adapt `src-tauri/examples/side.rs`. Done when 4.5 and `src-tauri/tests/idle_launch.rs` (read-only) pass; commit.
- [x] 4.7 Run GATES and the line count. Done when all pass and the count is recorded.
- [x] 4.8 USER: approve push and PR 3b, then merge. Approved and merged on 2026-12-21 as #113, #114 and #115.

## Phase 5: Texts, changelog, docs and live checks (PR 4)

- [x] 5.1 RED: in `ui/src/features/shelf/shelfState.test.ts` and `ui/src/features/shelf/ShelfView.test.tsx`: `QUOTA_EXCEEDED` sets `paused`; a stored shelf shows the quiet text with `role="status"`, not an alert, with its albums usable; an empty shelf shows the paragraph; no text states a duration; another error and a successful refresh show no paused status. In `ui/src/features/turntable/turntableState.test.ts`, neither the explanation nor the short instruction names minutes or hours, and the explanation still says the side plays on, the runout is watched and the position may be less exact. Done when they fail.
- [x] 5.2 RED: in `ui/src/bounds.test.ts`, each new line fits in both fonts at 2x, 3x and 4x without moving, and the empty-shelf paragraph fits its height. Done when they fail.
- [x] 5.3 GREEN: `paused` in `ui/src/features/shelf/shelfState.ts`; texts in `ui/src/features/shelf/ShelfView.tsx` ("Saved shelf, not refreshed." and the empty-shelf text of D5) and `ui/src/features/turntable/turntableState.ts` ("Try again later." and the explanation without the hour). Done when 5.1 and 5.2 pass; commit.
- [x] 5.4 Write the 1.1 section of `CHANGELOG.md` for listeners, saying openly what 1.0.0 did (it read every saved album at each open), what they saw (the quota message at every open; changes such as hiding a song showed only after a restart) and what changed. Leave the 1.0.0 section as released. Done when committed for review.
- [x] 5.5 In `docs/v2-ideas.md`, remove "A fresh track read when a record is loaded", and correct any remaining line that the change makes false. Done when committed.
- [x] 5.6 Prepare a browser run of the UI with a stand-in shell and invented records, outside the repository: no login and no request. Done when the crate status, the empty shelf and the turntable text can be shown in both fonts at 2x and 3x.
- [x] 5.7 USER: review those texts in the browser and approve them. Changed wording goes into the files of 5.3 and their tests before the PR. Approved on 2026-12-21 as written.
- [x] 5.8 USER: approve the `CHANGELOG.md` 1.1 text. Approved on 2026-12-21.
- [x] 5.9 USER: with your word for closing the running copy and building the release copy, one open of the release copy. Hide a song in Spotify beforehand; open that album's sleeve, put it on, and confirm the song is on neither. In the same session put another album on straight from the crate and judge whether the wait is acceptable. A finding reopens the phase that owns it. Done on 2026-12-21: passed.
- [x] 5.10 Run GATES with the `ui` commands and the line count. Done when all pass and the count is recorded.
- [x] 5.11 USER: approve push and PR 4, then merge. Approved and merged on 2026-12-21 as #116.

## Phase 6: Verify and archive

- [x] 6.1 Run GATES, the `ui` commands and `cargo build --workspace` on merged `main`; run sdd-verify and check every scenario and success criterion. Done when `openspec/changes/shelf-refresh-cost/verify-report.md` records the results.
- [x] 6.2 Run sdd-archive for `openspec/changes/shelf-refresh-cost/`, merging the deltas into `openspec/specs/`. Done when archived.
- [ ] 6.3 USER: approve push, PR and merge of the verify and archive record.

## Follow-ups (not tasks of this change)

- The pace of player reads (D6): the next change.
- A plain rate limit with a long wait also stops play and pause (design, separate finding). The check at use now sends a request just before playing, so take it together with the pace of player reads.
- Pressing "Put on the turntable" and flipping to another album within 2 seconds: the second press is ignored and the crate goes back to the first album. Nothing on screen says that the record is on its way.
- When 1.1.0 is out, change the last sentence of the published 1.0.0 release note.
- The optional live probe of the proposal runs only with the maintainer's word.

## Spec coverage

| Scenario | Tasks |
|---|---|
| **listening-history** | |
| Resume | 3.3 (existing cursor tests stay) |
| Duplicate | 3.5 (existing tests, unchanged behaviour) |
| The poll at startup is skipped during its pause | 4.3, 4.5 |
| Polling resumes after the pause | 3.3, 4.5 |
| Another kind of pause does not stop the poll | 3.3 |
| **turntable-playback** | |
| A refresh does not change the sides of the record on the platter | 2.7 |
| After the eject the new sides are served | 2.7 |
| Sides read before the record is pressed are replaced by the pressed ones | 2.7 (existing UI tests) |
| **album-shelf: the check of an album at use** | |
| Sleeve and then record make one read | 1.6, 1.7 |
| A record put on from the crate is checked | 1.6, 1.7 |
| Both asked at the same moment share one read | 1.3, 1.6 |
| A long album is read on every page | 1.8 |
| A failed check leaves the stored tracks | 1.3, 1.6, 1.8 |
| A failed check also serves for 10 minutes | 1.3 |
| After 10 minutes the next use checks again | 1.3 |
| A slow answer is not waited for | 1.3 |
| A slow answer is used at a later use | 1.3 |
| A check during the pause makes no request | 1.3, 3.3 |
| An album removed meanwhile is not added back | 1.1, 1.4, 2.7 |
| The record on the platter is not checked | 1.6 |
| **album-shelf: quota pause** | |
| The provider's wait is followed | 3.2 |
| No wait given means one hour | 3.2 |
| An unreasonable wait is limited | 3.2, 4.3 |
| A refused player read leaves the shelf alone | 3.2 |
| The pause survives a restart | 4.1, 4.3 |
| One kind does not stop another | 3.2, 3.3 |
| Play, pause and volume still go out | 3.2 |
| A pause that begins in the future is ignored | 4.3 |
| Another Client ID starts without a pause | 4.1, 4.3 |
| A plain rate limit is not a quota pause | 4.3 |
| **album-shelf: what the listener reads** | |
| A stored shelf shows a quiet status | 2.9, 2.11, 5.1, 5.2, 5.7 |
| An empty shelf says when to come back | 5.1, 5.2, 5.7 |
| The turntable message names no duration | 5.1, 5.7 |
| Another kind of pause leaves the shelf alone | 3.3, 5.1 |
| **album-shelf: local cache** | |
| Offline start | 2.9 |
| An album stored before disc numbers were kept | 4.1 |
| The check at use fills the disc numbers | 1.4, 2.1, 2.2, 2.7 |
| Offline and unchecked stays one disc | 1.6 |
| A 1.0.0 database opens whole | 4.1 |
| **album-shelf: sync changes** | |
| Album removed upstream | 2.1 |
| The album on the platter has left the shelf | 2.11 (existing R3-6 tests) |
| The album on the platter after a restart | 2.11 (existing R3-6 tests) |
| Refreshing 39 stored albums makes one request | 2.1, 2.3 |
| Refreshing 300 stored albums makes six requests | 2.1, 2.3 |
| A first shelf of 300 albums | 2.1, 2.3 |
| A new long album is read in full | 1.8, 2.1 |
| A refresh keeps the stored tracks and updates the rest | 2.1, 2.2 |
| A refusal part-way keeps the pages already stored | 2.1, 2.9 |
| A new long album that cannot be read waits | 2.1 |
| **album-shelf: rate-limit resilience** | |
| Throttled | 3.2 (existing `Retry-After` tests stay) |
| **album-shelf: tracks the listener cannot play** | |
| A hidden track is left out of its album | 1.4 |
| A restricted track is left out even if marked playable | 1.8 |
| A restriction alone drops the track | 1.8 |
| A track stated as not playable with no restriction is left out | 1.8 |
| A track with no playability fields is kept | 1.8 |
| An album with nothing hidden is unchanged | 1.4 |
| The order and the URIs of the remaining tracks are the provider's | 1.4 |
| An unhidden track comes back at the next use | 1.4 |
| A hide made after the last check is seen at the next one | 1.4, 2.1 |
| A hide does not change the record on the platter | 1.6, 2.7 |
| The record may differ from the physical album | 1.8 (existing packing assertion in the library tests) |
| An album whose every track is hidden stays and cannot be played | 1.4, 1.6 |

### Parts with no automated test

| Part | Why | Checked by |
|---|---|---|
| Startup order in `lib.rs` | Building the real Spotify ports would need a login; the new parameter makes the compiler require the open storage first | 4.6, review, 5.9 |
| Inline URIs match the player's | Needs the real player | 5.9, only for albums played there |
| The wait felt when putting a record on | Judgement | 5.9 |
