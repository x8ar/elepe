# Verify report: shelf-refresh-cost

Date: 2026-12-21

## Verdict

**Pass with warnings.** 0 critical, 2 warnings, 6 suggestions. 60 of 62 scenarios are proven, 2 partly, none unproven.

Verified on the branch that carries PR 4. Its tree is identical to the local `main`, which already holds the merge of PR #116.

Updated the same day: tests only were added for four of the scenarios first found partly proven. The three cargo checks `fmt`, `clippy` and `test` were run again; the other commands were not.

## Task state

- Done: 1.1 to 5.10.
- Open in `tasks.md`: 5.11 (the merge it describes is already in local `main`), 6.1, 6.2, 6.3.

## Commands

All exit codes were 0. The working tree stayed clean after them. The build folder was the worktree's own.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | passed |
| `cargo clippy --workspace --all-targets -- -D warnings` | passed |
| `cargo test --workspace` | 966 passed, 0 failed, 1 ignored (system credential store), 28 suites |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | passed |
| `cargo build --workspace` | passed |
| `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check`, `build` | all passed |
| `pnpm -C ui test`, alone, with an installed Chrome | 192 files, 4620 passed, 4 skipped |

No coverage tool is configured, so coverage was not measured.

## Strict TDD

- `apply-progress.md` has RED and GREEN evidence for every phase. The named test files exist and pass now. The historical RED runs cannot be replayed and were not.
- Where a test passed at RED, the record says so and gives the reason.
- The new and changed tests that were read assert behaviour. No tautology and no loop over a possibly empty set was found.
- Layers: unit and fake-based tests (core, shell), integration tests with a mock server and SQLite (adapters), component tests (UI). No end-to-end test.

## Scenarios

"Composed" means that no single test runs the whole scenario, but the named tests together cover each step through the real code.

Short names: `check` = `src-tauri/src/album_check/tests.rs`; `shelf-cmd` = `src-tauri/src/commands/shelf/tests.rs`; `deck` = `src-tauri/src/commands/turntable/tests.rs`; `core` = `crates/elepe-core/src/shelf.rs`; `http`, `library`, `history` = `crates/elepe-spotify/tests/`.

### listening-history

| Scenario | Proof | State |
|---|---|---|
| Resume | `history::asks_only_for_plays_after_the_cursor`; poller `a_second_poll_asks_only_for_what_came_after_the_first` | proven |
| Duplicate | `crates/elepe-store/tests/play_log.rs::polling_over_the_real_log_resumes_from_the_cursor_and_stores_each_play_once` | proven |
| The poll at startup is skipped during its pause | `history::a_saved_pause_of_the_recent_plays_stops_the_poll_at_startup`; `src-tauri/src/runtime/poller/tests.rs::a_poll_refused_at_startup_waits_out_the_pause_and_then_catches_up` | proven, composed |
| Polling resumes after the pause | `history::a_refused_poll_pauses_the_recent_plays_alone_and_resumes_at_the_cursor`; the poller test above | proven |
| Another kind of pause does not stop the poll | `history::a_pause_of_the_saved_albums_does_not_stop_the_poll` | proven |

### turntable-playback

| Scenario | Proof | State |
|---|---|---|
| A refresh does not change the sides of the record on the platter | `shelf-cmd::a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served`; `deck::the_side_that_plays_and_the_one_flip_offers_are_those_of_the_pressing` | proven |
| After the eject the new sides are served | the first test above; `crates/elepe-store/tests/shelf.rs::new_discs_for_a_stored_album_leave_its_history_rows_as_they_are` | proven, composed |
| Sides read before the record is pressed are replaced by the pressed ones | `ui/.../turntableStore.test.ts`: "sides asked before the load are replaced by the pressed ones", "an equal answer keeps the same object and changes nothing on screen" | proven |

### album-shelf: the check of an album at use

| Scenario | Proof | State |
|---|---|---|
| Sleeve and then record make one read | `shelf-cmd::the_sleeve_and_then_the_record_make_one_read_and_hold_the_same_tracks` | proven |
| A record put on from the crate is checked | `deck::a_record_put_on_from_the_crate_is_checked_and_the_hidden_track_is_not_sent`; read count in `shelf-cmd::the_album_on_the_platter_is_not_checked_and_keeps_its_sides_after_a_hide` | proven, composed |
| Both asked at the same moment share one read | `shelf-cmd::the_sides_and_the_load_asked_together_share_one_read`; `check::two_callers_at_the_same_moment_make_one_read` | proven |
| A long album is read on every page | `library::a_60_track_album_is_read_in_2_requests_for_the_listeners_market`, `a_failure_on_page_2_gives_an_error_and_no_tracks` | proven |
| A failed check leaves the stored tracks | `check::an_unreachable_or_refused_read_leaves_the_tracks_without_waiting`; `deck::offline_the_record_is_pressed_on_its_stored_one_disc_sides` | proven |
| A failed check also serves for 10 minutes | `check::a_failed_check_also_serves_for_10_minutes` | proven |
| After 10 minutes the next use checks again | `check::for_10_minutes_an_album_is_not_read_again_and_then_it_is` | proven |
| A slow answer is not waited for | `check::callers_give_up_2_seconds_after_the_start_of_the_check`, `a_late_read_completes_and_changes_nothing_within_the_10_minutes` | **partly**: "still signed in" rests on the read not being cancelled, with a fake provider and no login renewal |
| A slow answer is used at a later use | `check::a_late_answer_is_stored_at_the_first_use_after_10_minutes_before_the_new_check` | proven |
| A check during the pause makes no request | `library::a_refused_track_read_pauses_tracks_at_a_check_and_at_a_refresh`; the refused case of `check` | proven, composed |
| An album removed meanwhile is not added back | `shelf-cmd::an_album_a_refresh_removes_while_its_check_waits_is_not_added_back`; `check::an_album_removed_while_the_read_waits_is_not_added_back` | proven |
| The record on the platter is not checked | `shelf-cmd::the_album_on_the_platter_is_not_checked_and_keeps_its_sides_after_a_hide` | proven |

### album-shelf: quota pause

| Scenario | Proof | State |
|---|---|---|
| The provider's wait is followed | `http::a_quota_pause_lasts_as_long_as_the_provider_says` | proven |
| No wait given means one hour | `http::a_quota_without_a_wait_pauses_for_one_hour` | proven |
| An unreasonable wait is limited | `http::an_unreasonable_quota_wait_is_limited_to_7_days` | proven |
| A refused player read leaves the shelf alone | `http::a_refused_interactive_request_pauses_no_background_kind` (player requests are all interactive in `playback.rs`) | proven, composed |
| The pause survives a restart | `http::a_quota_refusal_is_saved_before_the_error_returns`, `a_saved_pause_stops_its_kind_in_a_new_client_until_it_ends`; `crates/elepe-store/tests/quota_pauses.rs::a_pause_of_each_kind_survives_a_reopened_database`; `src-tauri/src/auth_backend.rs::the_client_reads_the_saved_pauses_before_it_asks_spotify_anything` | proven (startup order in `lib.rs` has no test) |
| One kind does not stop another | `http::a_pause_of_one_kind_leaves_the_others`; `library::a_refused_track_read_pauses_tracks_at_a_check_and_at_a_refresh` | proven |
| Play, pause and volume still go out | `http::interactive_requests_are_sent_while_every_kind_is_paused` | proven |
| A pause that begins in the future is ignored | `http::a_saved_pause_that_cannot_be_trusted_is_ignored` | proven |
| Another Client ID starts without a pause | the same test; `quota_pauses.rs::another_owner_gets_no_pause` | proven |
| A plain rate limit is not a quota pause | `http::only_a_background_quota_refusal_of_a_named_kind_is_saved` | proven |

### album-shelf: what the listener reads

| Scenario | Proof | State |
|---|---|---|
| A stored shelf shows a quiet status | `ShelfView.test.tsx` "a stored shelf: a quiet status that is not an alert, and its albums stay usable"; `bounds.test.ts` "fits without moving" | proven |
| An empty shelf says when to come back | `ShelfView.test.tsx` "an empty shelf: one paragraph that says when to come back" | proven |
| The turntable message names no duration | `turntableState.test.ts` "names no minutes or hours when the quota is used up" | proven |
| Another kind of pause leaves the shelf alone | `history::a_saved_pause_of_the_recent_plays_stops_the_poll_at_startup` (the refresh succeeds during that pause); `shelf-cmd::a_failed_sync_returns_the_cached_shelf_as_stale_with_the_problem` (a successful refresh carries no problem); `ShelfView.test.tsx` "shows no paused text" | proven, composed |

### album-shelf: local cache

| Scenario | Proof | State |
|---|---|---|
| Offline start | `shelf-cmd::an_offline_start_still_shows_the_cached_shelf_as_stale` | proven |
| An album stored before disc numbers were kept | `migrations.rs::a_version_2_file_keeps_its_tracks_and_their_disc_is_unknown`, `opening_a_version_2_file_loses_no_album_track_or_history_row` | proven |
| The check at use fills the disc numbers | `check::the_order_and_the_uris_are_the_providers_and_the_discs_are_filled`; the platter refresh test; `core::a_stored_album_is_not_read_and_keeps_its_tracks_while_its_details_change` | proven, composed |
| Offline and unchecked stays one disc | `deck::offline_the_record_is_pressed_on_its_stored_one_disc_sides` | proven |
| A 1.0.0 database opens whole | `migrations.rs::a_1_0_0_file_opens_with_everything_it_had` | proven |

### album-shelf: sync changes and rate limit

| Scenario | Proof | State |
|---|---|---|
| Album removed upstream | `core::removes_albums_that_are_no_longer_saved`; `crates/elepe-store/tests/shelf.rs::removing_an_album_leaves_play_history_alone` | proven |
| The album on the platter has left the shelf | `App.panels.test.tsx` "an album that is not on the shelf: the crate keeps what it had and does not gain the album" | **partly**: the cover's travel and swap, and the history, are not asserted there (behaviour unchanged by this change) |
| The album on the platter after a restart | `App.panels.test.tsx` "after a restart: ..." | proven |
| Refreshing 39 stored albums makes one request | `library::refreshing_39_stored_albums_makes_one_request` | proven |
| Refreshing 300 stored albums makes six requests | `library::refreshing_300_stored_albums_makes_six_requests` | proven |
| A first shelf of 300 albums | `library::a_first_shelf_of_300_albums_takes_six_requests` | proven |
| A new long album is read in full | `core::a_new_long_album_is_read_and_a_repeated_entry_is_read_once`; `library::a_60_track_album_is_read_in_2_requests_for_the_listeners_market` | proven, composed |
| A refresh keeps the stored tracks and updates the rest | the `core` stored-album test; store `updating_the_details_leaves_the_tracks_the_count_and_the_save_time` | proven |
| A refusal part-way keeps the pages already stored | `core::a_failed_page_keeps_the_earlier_pages_and_removes_nothing`; `shelf-cmd::a_refresh_refused_on_a_later_page_returns_the_pages_it_stored` | proven (with fewer pages than the scenario) |
| A new long album that cannot be read waits | `core::a_new_long_album_that_cannot_be_read_waits_for_the_next_refresh` | proven |
| Throttled | `http::honours_retry_after_on_429_then_succeeds`, `a_429_blocks_later_calls_globally`; the rate-limited case of `shelf-cmd::a_failed_sync_returns_the_cached_shelf_as_stale_with_the_problem` | proven |

### album-shelf: tracks the listener cannot play

| Scenario | Proof | State |
|---|---|---|
| A hidden track is left out of its album | `check::a_hidden_track_leaves_the_album` | proven |
| Restricted even if marked playable; restriction alone; not playable without restriction; no playability fields | `library::the_playable_flag_and_the_restriction_decide_what_stays` (four scenarios) | proven |
| An album with nothing hidden is unchanged | `check::an_album_with_nothing_hidden_is_unchanged` | proven |
| The order and the URIs of the remaining tracks are the provider's | `check::the_order_and_the_uris_are_the_providers_and_the_discs_are_filled` | proven |
| An unhidden track comes back at the next use | `check::an_unhidden_track_comes_back_in_its_place` | proven |
| A hide made after the last check is seen at the next one | `check::a_hide_made_after_a_check_is_kept_out_at_the_first_use_after_10_minutes`; `core::a_refresh_does_not_bring_a_hidden_track_back` | proven, composed |
| A hide does not change the record on the platter | `shelf-cmd::the_album_on_the_platter_is_not_checked_and_keeps_its_sides_after_a_hide` (hide, refresh, same sides and URIs; after the eject the next load leaves the hidden track out) | proven |
| The record may differ from the physical album | `shelf-cmd::a_hidden_track_changes_where_the_sides_split`; `library::a_track_the_listener_cannot_play_is_left_out` | proven |
| An album whose every track is hidden stays and cannot be played | `check::an_album_with_every_track_hidden_keeps_its_place_with_no_tracks`; `deck::an_album_whose_every_track_is_hidden_has_nothing_to_play` | proven |

## Success criteria of the proposal

| Criterion | State |
|---|---|
| 39 stored albums 1 request, 300 make 6, none for tracks | met, tested |
| First refresh of 300 makes 6; a new 60-track album adds 2 | met, tested (second half composed) |
| Sleeve then record, or crate alone: 1 track request | met, tested |
| A hidden song is gone at the next use and a refresh does not bring it back | met. "Next use" means the next check, after the 10 minutes |
| Offline, refused or slower than 2 seconds: stored tracks, record plays | met, tested |
| Refusal on page 4 keeps 3 pages and removes nothing | met, tested at a smaller size |
| Quota refusal survives restart; play, pause and volume still go out | met, tested |
| A 1.0.0 database opens whole | met for the schema, tested. The app now looks in a new folder, so the listener copies the files as the changelog says |
| The 1.1 section of the changelog | met, approved |
| Live: approved texts and a hidden song gone | partly observed: the hidden song passed live on 2026-12-21; no quota pause was seen live |
| All checks pass | met |

The "whole open costs 4 to 5 requests" figure has no test and was not measured live.

## Decisions D1 to D6

| Decision | State |
|---|---|
| D1-A inline tracks up to 50, stored tracks never replaced by a refresh | follows (`library.rs::whole_list`, `shelf.rs::sync_shelf`) |
| D2-A check at sleeve or record, 10 minutes, 2 seconds, not cancelled, platter not checked | follows (`album_check.rs`, `sides_of`, `load_checked`) |
| D3-A pages stored as they arrive, removals only after the whole list | follows |
| D4 `Retry-After`, 7-day cap, one hour default, pause per kind, `sync_cursors` | follows (`client.rs`, `limiter.rs`, `saved_pauses.rs`, `quota_pauses.rs`) |
| D5 quiet texts with no duration | follows; approved by the maintainer |
| D6-A player reads unchanged | follows; the driver code is untouched |

## Findings

### Critical

None.

### Warnings

1. **A main spec requirement is left out of date and the deltas do not touch it.** `openspec/specs/album-shelf/spec.md` lines 11 to 16 ("Shelf listing": all saved albums are listed with their track list; "all albums are present"). After this change a new long album whose tracks cannot be read is absent until a later refresh, and a refresh stopped part-way lists only the pages stored. The other outdated texts (lines 20, 34 to 44, 156 to 262 of that file, the listening-history requirement and the turntable-playback requirement) are all replaced by the deltas. No main spec names an hour of pause.
2. **Two scenarios are only partly proven** (marked above). The code reading shows no wrong behaviour in them.

### Suggestions

1. **A new long album can stay missing without a word.** Scenario: the track reads are paused for several days, and the listener saves a 60-track set. Each refresh succeeds, shows no status, and the set does not appear. The spec allows this.
2. **A plain rate limit at the check also holds the needle.** Scenario: the check made when a record is put on gets a 429 without the quota reason and a long `Retry-After`. The limiter blocks every caller, so the needle cannot drop until the wait ends (at most 7 days). Not new in this change and already listed as a follow-up, but a request now runs just before play.
3. **One changelog sentence is broader than the code.** "When Spotify asks Elepé to wait, it waits that long ... even if you close it in between. Play, pause and volume are not held back by this wait." This is true for quota refusals of background requests. A refused player read still waits a fixed hour in memory only, and a plain rate limit does hold play and pause.
4. **The wait at "Put it on the turntable" is silent.** Scenario: within the 2 seconds the listener flips to another album and presses the key again. The press is ignored, the crate is already on the second album, and then it moves back to the first when that record arrives. The design accepts the ignored press; the live check found the wait acceptable.
5. **A kept late answer can be lost in theory.** A new check made more than 10 minutes after one whose request is still running replaces the entry, so that answer is never stored, against the wording of the check requirement. The client's timeouts make this practically unreachable. Recorded in `apply-progress.md`.
6. **Small record drift.** `apply-progress.md` still says tasks 5.6 to 5.9 are not ticked while `tasks.md` ticks them, and task 5.11 is open although its merge is in local `main`.

## Not verified

- No real Spotify call, no run of the app, no read of any credential or listener database.
- The shape of a real quota refusal is still not captured, so the detection by reason rests on a provisional fixture.
