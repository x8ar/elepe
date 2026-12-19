# Verify Report: surco-v1-foundation (Elepé v1)

Date: 2026-12-18 (system date). First verify report for this change; no earlier report existed, so there is no history to preserve. Later runs append a dated section below.

## Scope

| Item | Value |
|------|-------|
| Change | `surco-v1-foundation` |
| Branch and HEAD | `feat/m1-device-37` at `41057a1` (main `414aba7` plus docs commits); the worktree has one untracked file, `design/art/elepe.lnk`, unrelated to the change |
| Artifacts read | `proposal.md`, `design.md` (spot reads), `tasks.md`, the 6 specs (57 requirements; five domains read in full, app-shell read by requirement and scenario headings plus targeted test lookups), the tail of `apply-progress.md` (5.57 readiness note, final live pass part 2, closing ticks), `openspec/config.yaml`, `CLAUDE.md` |
| TDD mode | Strict TDD (`strict_tdd: true`); runner `cargo test --workspace && pnpm -C ui test` |
| Not run on purpose | Anything that plays audio, launches the app, or calls the real Spotify account. That includes the `side` example, `pnpm tauri dev`, and the ignored OS credential store test |
| Method limit | Requirement-to-test mapping is by test file and test name (requirement level). I did not audit each of the 153 app-shell scenarios line by line. Where a name alone does not prove a scenario, the table says so |

## Observed task state

`tasks.md`: 362 checkbox lines, 362 `[x]`, 0 `[ ]`. The `apply-progress.md` section "5.57 preparation" (dated 2026-12-18) still says "Not ready to archive" and counts 12 open tasks; it is superseded by the two sections after it (final live pass part 2 and verdict, closing ticks), which tick 5.70f, 5.69q, 5.69, 5.56, 5.70, 5.73f, 5.73, 5.74, 5.66, 5.68, 5.6 and 5.57. The USER-owned ticks were made by the orchestrator on the maintainer's recorded word, which is what that note says is allowed. This verify changed no task state.

## Checks executed (all in `C:\elepe`, results observed in this run)

| Command | Exit | Result |
|---------|------|--------|
| `cargo fmt --all --check` | 0 | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | clean (build was cached; finished in 2.9 s) |
| `cargo test --workspace` | 0 | 809 passed, 0 failed, 1 ignored (`auth::token_store::tests::the_keyring_store_roundtrips_through_the_operating_system`, "uses the operating system credential store") |
| `pnpm -C ui lint` | 0 | `eslint .` clean |
| `pnpm -C ui typecheck` | 0 | `tsc --noEmit` clean |
| `pnpm -C ui test` | 0 | 192 files passed; 4592 tests passed, 4 skipped |
| `pnpm -C ui tokens:check` | 0 | `build-tokens.mjs --check` clean |
| `pnpm -C ui art:check` | 0 | `art:check: ok` |

Not run: `verify.build_command` from config (`pnpm -C ui build && cargo build --workspace`; not in the requested list), coverage (config `coverage: null`, no tool), E2E (config `e2e: null`).

## Strict TDD compliance

| Check | Result | Details |
|-------|--------|---------|
| TDD evidence reported | Yes | `apply-progress.md` has 35 tables headed `Task / RED / GREEN / REFACTOR` (slices 1 to 5b) and 17 `TDD Cycle Evidence` tables (slice 5j onward, with Test file, Layer, Safety net, RED, GREEN, TRIANGULATE, REFACTOR) |
| Honest exceptions | Yes | Tests that passed on first run are labelled with the reason (for example task 5.37, task 5.52g `bounds.test.ts`: "not red", with a vacuity check). Live checks are recorded as not run until the user was present (task 4.26 before 2026-10-08) |
| GREEN now | Yes | Every suite above passes in this run |
| Assertion quality (sampled, not exhaustive) | No CRITICAL | A scan for `expect(true).toBe(true)`, `expect(1).toBe(1)`, `assert!(true)` found 0 hits. 21 `*.css.test.ts` files assert stylesheet rules and pixel geometry; this is by design, because the specs state exact art-pixel rules (no scroll, whole pixels, palette), so I do not count them as implementation-coupling defects |
| Test layers | Unit and integration only | Rust: core unit and proptest, adapter integration with wiremock and fixtures, shell tests on the Tauri mock runtime. UI: Vitest with jsdom and `mockIPC`. No E2E (documented deviation, see S2) |

## Spec coverage by domain

Legend: T = automated test (file or test name); L = recorded live evidence in `apply-progress.md`.

### spotify-auth (5 of 5 covered)

| Requirement | Evidence |
|-------------|----------|
| PKCE login | T: `crates/elepe-spotify/tests/auth.rs` (`login_exchanges_the_code_with_pkce_and_no_client_secret`, `a_state_mismatch_rejects_the_login_and_stores_nothing`, `denying_consent_leaves_the_app_logged_out_and_login_can_be_retried`), `auth/pkce.rs` (RFC 7636 vector), `auth/loopback.rs`; `src-tauri/src/commands/auth/tests.rs`. L: real logins in every live pass |
| Secure token storage | T: `the_keyring_store_follows_the_store_contract_on_the_mock_backend`, `a_restart_gets_a_new_access_token_from_the_stored_refresh_token`, `no_secret_reaches_the_webview_in_any_result`, `refresh_tokens_do_not_show_in_debug_output`, capability tests in `src-tauri/src/config_tests.rs`. L: OS Credential Manager round trip passed once with `--ignored` (apply-progress task 2.2 note); not re-run here (see W2) |
| Refresh | T: `a_token_about_to_expire_is_refreshed_before_it_is_handed_out`, `a_revoked_refresh_token_is_cleared_and_login_is_required`, `a_transient_refresh_failure_keeps_the_stored_token` |
| Configurable client ID | T: `a_missing_client_id_stops_before_anything_starts`, `login_without_a_client_id_never_starts_and_names_the_setting`, `config_reads_client_id_and_port_from_the_lookup` |
| Logout | T: `logout_removes_the_stored_and_in_memory_tokens`, `a_credential_store_failure_on_logout_is_reported_not_swallowed`, `AuthContainer.test.tsx`, `SettingsView.test.tsx` (log out by keyboard) |

### album-shelf (6 of 6 covered)

| Requirement | Evidence |
|-------------|----------|
| Shelf listing | T: `crates/elepe-spotify/tests/library.rs` (`pages_through_the_whole_library_with_an_offset_cursor`, `maps_an_album_with_durations_and_play_order`, `album_tracks_follows_every_page`) |
| Local cache (offline start, disc numbers) | T: `list_shows_the_cached_shelf_as_stale_without_calling_spotify`, `an_offline_start_still_shows_the_cached_shelf_as_stale`, `crates/elepe-store/tests/migrations.rs` (`a_version_2_file_keeps_its_tracks_and_their_disc_is_unknown`, `opening_a_version_2_file_loses_no_album_track_or_history_row`), `shelf.rs` (`disc_numbers_round_trip`, `a_refresh_gives_a_stored_album_its_discs`), `library.rs` (`no_request_is_made_for_the_discs_alone`, `a_missing_number_is_unknown`) |
| Sync changes | T: `removes_albums_that_are_no_longer_saved`, `removing_an_album_leaves_play_history_alone`, `a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served`; UI: `ShelfContainer.test.tsx`, `TurntableContainer.load.test.tsx` (album left the shelf) |
| Crate flip | T: `features/shelf/crateFlip.test.ts` (6 frames, gif-measured steps, title on last frame, no sideways move, whole pixels), `useCrateFlip.test.tsx`, `CrateView.test.tsx`, `crate.css.test.ts`, `crateLayout.test.ts`, `App.motion.test.tsx` (reduced motion). L: 5.70c capture against `60-crate.gif`, final live pass |
| Rate-limit resilience | T: `waits_out_a_short_retry_after_and_still_returns_the_page`, `a_long_retry_after_is_reported_and_no_request_is_made_meanwhile`, `a_failed_sync_keeps_the_cached_shelf_visible_and_stale` |
| Empty and unauthenticated states | T: `an_empty_shelf_and_a_logged_out_session_are_different_states`, `sync_without_a_session_asks_for_login_and_makes_no_request` |

### side-packing (7 of 7 covered)

All in `crates/elepe-core/src/packing/tests.rs` (36 tests) and `properties.rs` (8 proptest properties, with an exhaustive oracle).

| Requirement | Evidence |
|-------------|----------|
| Side limit and ordering | `album_fits_in_two_sides`, `short_album_still_has_two_sides`, `assert_covers_in_order` invariant, `invariants_hold_for_album_sized_inputs` |
| Even side count | `long_album_becomes_a_double_lp`, `odd_minimum_rounds_up_to_four_sides`, `a_93_minute_album_of_17_tracks_is_pressed_on_four_sides`, `five_equal_oversized_tracks_the_last_two_share_side_d`, `never_a_side_after_d`, `packing_matches_the_exhaustive_oracle` |
| Blank final side | `single_track_album_leaves_side_b_blank`, `three_oversized_tracks_leave_side_d_blank`, `a_short_single_of_three_tracks_is_whole_on_side_a` (and the two-track, exactly 22 minutes, over-limit, four-track and release-disc variants of the spec) |
| Balanced split | `balanced_cut_splits_four_equal_tracks_two_and_two`, `ties_resolve_to_the_earliest_cut`, `packing_is_deterministic` |
| Oversized track | `thirty_minute_track_sits_alone`, `a_disc_that_is_one_overlong_track_sits_alone_on_its_side` |
| Release discs | `three_discs_of_54_32_and_23_minutes_take_a_b_then_c_then_d`, `two_discs_of_12_and_20_minutes_are_a_side_each`, `a_long_disc_and_a_short_one_keep_the_limit`, `three_short_discs_fill_four_sides_and_the_earliest_disc_splits`, `three_discs_of_one_track_leave_d_blank`, `four_discs_get_a_side_each_with_the_limit_lifted`, `discs_numbered_1_and_3_are_two_discs`, `numbers_that_do_not_count_give_todays_packing`, `an_album_of_one_disc_and_more_than_3_tracks_packs_as_before`, `no_side_holds_two_release_discs`, `every_small_album_on_every_split_into_discs_matches_the_oracle` |
| Edge inputs | `empty_album_has_no_sides`, `zero_duration_tracks_do_not_fail`, property `invariants_hold_for_small_cases` |

### listening-history (5 of 5 covered)

| Requirement | Evidence |
|-------------|----------|
| Recently-played polling | T: `crates/elepe-store/tests/play_log.rs` (`polling_over_the_real_log_resumes_from_the_cursor_and_stores_each_play_once`), core `history.rs` (`a_later_poll_asks_only_for_plays_after_the_stored_cursor`, `a_play_returned_again_is_not_stored_twice`), `src-tauri/src/runtime/poller/tests.rs` (poll at startup then per interval). L: slice 5a live check (2026-10-08) |
| Heard in full | T: core `turntable/tests/scenarios.rs` and `properties.rs` (`a_needle_lift_skip_keeps_the_album_from_being_logged`, `sides_played_in_any_order_complete_the_set_at_the_last_runout`, `pausing_and_resuming_does_not_spoil_a_complete_listen`, `putting_the_record_back_before_the_set_is_done_forgets_the_sides_heard`, `a_side_played_through_keeps_counting_when_it_is_replayed_badly`, `choosing_a_track_and_dropping_there_is_a_skip_but_the_first_track_is_not`), `crates/elepe-store/tests/listen_log.rs`, `runtime/history/tests.rs`. L: slice 5a live check (single logged, EP with seek drags not logged) |
| Gap tolerance | T: `a_full_page_of_fifty_advances_the_cursor_without_error` (store and core), `a_full_page_of_fifty_still_moves_the_cursor_to_the_newest_play` |
| History paging | T: `HistoryView.paging.test.tsx`, `historyState.test.ts` (includes the Tokyo time-zone case), `components/paging.test.ts`, `Pager.test.tsx`, `App.history.test.tsx` ("Page 2 of 3"), `history.css.test.ts`, `bounds.test.ts`. L: final live passes |
| Persistence and migrations | T: `migrations.rs` (`reopening_an_existing_file_keeps_its_data`), `listen_log.rs` (`the_log_of_albums_heard_in_full_survives_a_restart`), `play_log.rs` (`plays_and_the_cursor_survive_a_restart`) |

### turntable-playback (11 of 11 covered; two requirements diverge by design, see W3)

| Requirement | Evidence |
|-------------|----------|
| Play a side | T: `crates/elepe-spotify/tests/playback.rs` (`plays_exactly_the_side_uris_from_the_requested_track_and_position`), `src/playback.rs` (`the_play_body_names_uris_and_a_position_never_a_context`), `src-tauri/tests/drop_needle_args.rs`, core `dropping_the_needle_plays_exactly_that_side_in_order`. L: 4.26 live check, final pass |
| No autoplay | T: `src-tauri/tests/idle_launch.rs` (3 tests), `a_first_launch_is_idle_with_an_empty_history_and_asks_the_player_for_nothing`, `a_cued_record_stays_silent_however_long_it_waits`, `loading_cues_side_a_and_starts_nothing` |
| Clock | T: core `turntable/clock/tests.rs` and `properties.rs` (`correcting_lands_exactly_on_the_measurement`, `polling_stays_within_its_bounds_and_never_speeds_up_with_more_time`, `a_running_clock_never_goes_backwards`), `a_rate_limited_poll_backs_off_for_as_long_as_asked` |
| Runout | T: `a_side_that_ends_is_paused_and_waits`, `nothing_plays_after_runout_until_the_listener_flips_and_drops`, `if_the_player_starts_up_again_during_runout_it_is_paused_again`, `stopping_on_the_last_track_is_a_runout`. L: 4.26 and 5a live checks reached runout; a natural runout is not listed in the final pass (see W1) |
| Flip | T: `flipping_at_runout_turns_to_the_next_side_and_starts_nothing`, `flipping_on_the_last_side_is_refused_and_the_record_stays_on`; UI: `TurntableView.test.tsx` ("Flip: turn the record over") |
| Choose a side | T: `another_disc_can_be_chosen_while_cued_with_the_needle_up_or_at_runout`, `nothing_can_be_chosen_while_a_side_plays_and_it_keeps_playing`, `SideChooser.test.tsx`, `SleeveBack.test.tsx`. L: 4.26 |
| Choose a track | T: `the_needle_drops_on_the_chosen_track_of_the_chosen_side_only`, `a_track_chosen_with_the_needle_up_is_not_a_resume`, `on_a_single_side_album_choosing_a_track_keeps_the_side`, `GrooveList.test.tsx`. L: 4.26 and final pass part 2 (mid-side drops) |
| The record keeps the sides it was pressed with | T: `the_pressing_is_the_album_and_the_plan_the_record_was_pressed_with_and_none_with_no_record`, `the_side_that_plays_and_the_one_flip_offers_are_those_of_the_pressing`, `a_refresh_does_not_change_the_sides_of_the_record_on_the_platter_and_after_the_eject_the_new_sides_are_served` (shell), `useSideRecord.test.tsx`, `useShownRecord.test.tsx` |
| Needle lift | T: `lifting_the_needle_pauses_and_remembers_the_position`, `a_confirmed_needle_lift_plays_the_chosen_track_and_counts_as_a_skip`, `DropLiftKey.test.tsx`, `SideChooser.test.tsx` (confirmation) |
| Volume control | T: `crates/elepe-spotify/tests/playback.rs` (device and memory-per-device cases, `with_no_active_device_the_volume_is_that_of_the_device_a_drop_would_wake`), `src-tauri/src/commands/volume/tests.rs`, `the_snapshot_volume_is_null_until_a_poll_sees_the_player`, UI `volume/` (`sender.test.ts` throttle, `FaderView.test.tsx` slider keys, `FaderContainer.test.tsx`, `volumeStore.test.ts`, `fader.test.ts`), `App.volume.test.tsx`, `TurntableContainer.loggedOut.test.tsx` ("Log in to control the volume"). L: 5.34, final pass |
| Device and error handling | T: `a_missing_device_is_a_fault_on_the_turntable_not_a_failed_command`, `missing_premium_is_reported_as_its_own_fault`, `every_fault_has_its_own_code`, `commands/error.rs`. L: fault states not listed in the final pass (see W1) |

### app-shell (23 of 23 covered at requirement level)

| Requirement | Evidence |
|-------------|----------|
| Vocabulary | T: `historyVocabulary.test.tsx` (never "playlist" or "queue"), `App.test.tsx`, `AuthView.test.tsx`. L: 4.26, 5a |
| Frameless window | T: `config_tests.rs` (`main_window_is_frameless`, `default_window_is_transparent_hidden_and_not_always_on_top`, `opaque_fallback_stays_frameless_but_drops_transparency`), `TopBarView.test.tsx`, `TopBarContainer.test.tsx`. L: slice 1 screenshot; transparent versus opaque build not re-checked in the final pass (W1) |
| Settings panel | T: `SettingsView.test.tsx`, `settingsLayout.test.ts`, `App.settings.test.tsx`, `windowSize.test.ts`, `panelStage.css.test.ts` ("above every control and the scene, under the trip overlay and the settings panel") |
| Always on top | T: `a_saved_pin_is_applied_before_the_window_is_sized_and_shown`, `an_unpinned_window_is_unpinned_explicitly_before_it_shows` (`src-tauri/src/window/tests.rs`), `startPreferences.test.ts`, `preferencesStore.test.ts`. L: slice 1 (`WS_EX_TOPMOST`), final pass restart check |
| Integer scaling | T: `window/tests.rs` (74 tests: largest whole multiple, re-fit on monitor change, 1x on a small display), `scaling.css.test.ts`, `artScale.test.ts`. L: 5.18 spike, 5.56 at 100, 125, 150 percent |
| Palette restriction | T: `styles/palette.test.ts`, `scripts/art/palette.test.ts`, `label/palette.test.ts`; `art:check` ok, `tokens:check` ok |
| Legibility | T: `styles/legibility.test.ts`, `fringe.test.ts` (browser-conditional skip, see S5), `fonts.test.ts`, `fonts.build.test.ts`, `plateCounter.test.ts`, `PlateGlass.test.tsx` |
| Turntable motion reflects state | T: `motion/spin.test.ts`, `frames.test.ts`, `transitions.test.ts`, `useMotion.test.tsx`, `SceneView.test.tsx`, `TurntableContainer.scene.test.tsx`, `scripts/art/sheets/{arm,arm-shadow,strobe,record}.test.ts`. L: final live pass (trip, shadows, strobe) |
| Record trips | T: `motion/trip.test.ts`, `TripOverlay.test.tsx`, `tripOverlay.css.test.ts`, `panelRects.test.ts`, `flipMat.test.ts`, `dimMask.test.ts`, `TurntableContainer.load.test.tsx`. L: 5.69, 5.72, 5.70f approved |
| Cover-derived centre label | T: `label/{coverPalette,archetypes,palette,resample,wear,seed,fixtures}.test.ts`, `CenterLabel.test.tsx`, `SleeveBack.card.test.tsx`, `labelClip.test.ts`. L: 5.73f and item (11) of 5.70f approved |
| Track list on the back of the sleeve | T: `SleeveBack.test.tsx`, `SleeveBack.card.test.tsx`, `sleeveBackLayout.test.ts`, `SideChooser.test.tsx`, `GrooveList.test.tsx`, `TurntableView.pullout.test.tsx`. Decision (h), clipped titles on the sleeve back, has no recorded live outcome (W1) |
| Crate shelf | T: `CrateView.test.tsx`, `crateLayout.test.ts`, `ShelfView.test.tsx`, `shelf.css.test.ts` |
| Layout spacing | T: `keys.css.test.ts`, `turntable.css.test.ts`, `rowChrome.css.test.ts`, `closeKeys.test.tsx`, `bounds.test.ts` (measured row geometry at every scale), `components/pager.css.test.ts` |
| Reduced motion and flash limit | T: `App.motion.test.tsx`, `FitLine.test.tsx`, `Marquee.test.tsx`, `useCrateFlip.test.tsx`. L: 5.56 reduced motion run (part 1) |
| Title marquee | T: `components/Marquee.test.tsx`, `marqueeSteps.test.ts`, `marquee.css.test.ts`, `FitLine.test.tsx` |
| No scrolling | T: `noScroll.css.test.ts`, `bounds.test.ts`, `fringe.test.ts` (scrollbar rule) |
| Optional CRT effect | T: `components/crt.test.tsx`, `atoms.css.test.ts`, `App.panels.test.tsx`. L: restart keeping CRT (final pass part 1) |
| Listening history access | T: `App.history.test.tsx`, `HistoryContainer.test.tsx`, `TopBarView.test.tsx` |
| Display preferences persist | T: `startPreferences.test.ts`, `preferencesStore.test.ts`, `src-tauri/tests/preferences.rs` (10), `commands/preferences/tests.rs`, `preferences/tests.rs`. L: restart check (final pass part 1) |
| Observable states | T: `displayLine.test.ts`, `displayLayout.test.ts`, `TurntableView.display.test.tsx`, `TurntableView.pending.test.tsx`, `plateCounter.test.ts` |
| Calm interaction | T: `src-tauri/tests/idle_launch.rs`, `TurntableView.hint.test.tsx`, `useTimedHint.test.tsx`. Static support only; "calm" is partly a design judgement, covered by the maintainer's live approval |
| Skip friction | T: `DropLiftKey.test.tsx`, `SideChooser.test.tsx` (keyboard needle-lift confirmation) |
| Token isolation | T: `config_tests.rs` (`csp_only_allows_ipc_and_the_cover_cdn`, `capabilities_grant_no_filesystem_shell_or_http_access`, `the_webview_may_call_exactly_the_app_commands_besides_window_controls`), `no_secret_reaches_the_webview_in_any_result`, `the_dtos_have_no_field_that_could_carry_a_secret_or_a_provider_uri` |

### Requirements with no test and no live evidence

None found at requirement level. Scenarios with thin support or no recorded live outcome are listed under W1 and W2.

## Documented divergence with `side-start-reliability` (expected, not a defect)

The requirements "Play a side" (spec line 9) and "Choose a track" (spec line 92) in this change say the app MUST NOT use an album context. `openspec/changes/side-start-reliability/specs/turntable-playback/spec.md` MODIFIES both: the side's own request carries exactly its track URIs and never an album context, with one permitted exception, a single priming request that uses an album context, made only under "The needle lands where it was dropped". The code now matches the narrowed text, not this change's original wording:

- `crates/elepe-spotify/tests/playback.rs`: `a_prime_sends_the_album_as_context_at_the_track_and_never_the_side_uris` (the exception) and an assertion that the side-playing body has no `context_uri` (`an album context leaked`, line 89).
- `crates/elepe-spotify/src/playback.rs`: `the_play_body_names_uris_and_a_position_never_a_context` and `the_prime_body_names_a_context_a_track_and_a_position_never_uris`.
- `design.md:72` of this change is narrowed by `side-start-reliability` Decision 11, which does not edit it.

Resolution is already planned: archive this change first (the base `openspec/specs/` is empty), then archive `side-start-reliability`, whose delta merges the two modified requirements and adds the third. The two requirement headers in this change match the delta's targets ("Play a side", "Choose a track"). The base spec created at this change's archive carries the pre-narrowing text until that second archive.

## Findings

### CRITICAL

None.

### WARNING

- W1. Live evidence the final pass did not record. The final live pass (part 1 and the part 2 verdict in `apply-progress.md`) lists no outcome for: transparent versus opaque builds, 1x, a monitor change in both directions beyond the R5-14 log, fault states, the logged-out state, a natural runout, the 5b-5h observations, decision (h) (clipped sleeve titles), touch input, and screen reader speech. The maintainer approved the pass as a whole and the closing note says "recorded, not reopened". Automated tests cover the logic of each (window fit tests, fault codes, logged-out fader, runout), so this is a live-confirmation gap, not a missing implementation. Touch input and screen reader speech have been carried over since the first 5.56 run and never recorded as run; the apply-progress note leaves "check them or record as not verified for v1" to the maintainer, and the closing section does not say which. Suggested: write "not verified for v1" in the archive record.
- W2. The OS credential store round trip (`the_keyring_store_roundtrips_through_the_operating_system`) is `#[ignore]` and was not run here, because it uses the real Windows Credential Manager and I avoided real-account side effects. Its only recorded run is the one in apply-progress task 2.2 (passed). Secure token storage is otherwise supported by the mock-backend contract test and by the live passes where login survived a restart.
- W3. Spec text divergence on "Play a side" and "Choose a track": expected and documented above; listed so the archive order is not missed. Archive `surco-v1-foundation` before `side-start-reliability`, then check the two headers match. That change's own open work (task 5.2, the D2 history check, USER, required before the 1.1 release; 6.2 follow-ups) is not part of this change.

### SUGGESTION

- S1. `proposal.md` Success Criteria still has 5 unticked `[ ]` boxes (login survives a restart without exposing tokens, a side plays exactly its tracks and pauses at runout, opening plays nothing, sides never exceed the limit by property tests, history persists). Each is supported by the evidence above. Bookkeeping only.
- S2. The proposal's "a few `tauri-driver` smoke tests" were replaced by Tauri mock-runtime tests (`src-tauri/tests/idle_launch.rs`, `drop_needle_args.rs`, `preferences.rs`) and `mockIPC` container tests. The reasons are recorded in apply-progress (slice 5a-1 deviation, task 5.4a). `openspec/config.yaml` keeps `e2e: null` and `coverage: null`, so there is no end-to-end layer and no coverage figure for the changed files.
- S3. The apply-progress section "5.57 preparation" is stale in its headline ("Not ready to archive", 12 open tasks) and is superseded by the two later sections. The archive should read the last sections as the state of record.
- S4. Date consistency: the part 2 verdict and closing ticks in apply-progress are dated 2026-12-19 while the system date of this run is 2026-12-18 (the 5.57 preparation is dated 2026-12-18). Cosmetic; worth a glance before the archive records dates.
- S5. 4 Vitest tests are skipped. `ui/src/styles/fringe.test.ts` has a browser-conditional skip (`it.skipIf(!exe)` at line 130 and `context.skip()` at line 136); I did not confirm that all four skips come from it. The same count (4 skipped) is recorded since task 5.52h, so it is stable, not new.
- S6. Assertion quality was sampled, not audited file by file: the change has about 200 test files and over 5,400 tests. The tautology scan was clean; the CSS test files assert stylesheet text on purpose.
- S7. Untracked `design/art/elepe.lnk` in the worktree; make sure it is not committed.

## Summary

Verified in this run: all eight requested commands exit 0 (809 Rust tests passed, 1 ignored; 4592 Vitest tests passed, 4 skipped; `art:check` and `tokens:check` ok). All 57 requirements map to at least one passing automated test, and the user-visible ones also to recorded live approval. 362 of 362 tasks are ticked. Strict TDD evidence is present and honest. There are 0 CRITICAL, 3 WARNING and 7 SUGGESTION findings. None blocks archive. Unknown or unverified: live touch and screen reader behaviour (never run), the real credential store in this run, and a scenario-by-scenario audit of the 153 app-shell scenarios.

Recommended next step: `sdd-archive` for `surco-v1-foundation`, then `sdd-verify` and `sdd-archive` for `side-start-reliability` (its own verify report already exists).
