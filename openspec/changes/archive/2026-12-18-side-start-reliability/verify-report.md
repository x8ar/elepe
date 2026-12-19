# Verify report: side-start-reliability

Date: 2026-12-18. Branch `feat/m1-device-37` (main plus `2a55b24`, a docs commit). Mode: Strict TDD, store `openspec`. Source, tests and other artifacts were not edited; this report is the only file written.

## Verdict

0 CRITICAL, 3 WARNING, 5 SUGGESTION. Every delta-spec requirement and scenario maps to a test that exists and passes. All six project gates pass. Tasks: 45 of 47 done; 6.1 is this verification, 6.2 is a follow-up note (not agent work). The live checks 5.1 and 5.2 are ticked by the maintainer with evidence recorded in `tasks.md`; they were read, not re-run (nothing here plays audio or touches the Spotify account).

## Executed checks (observed)

| Command | Exit | Result |
|---|---|---|
| `cargo fmt --all --check` | 0 | clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | clean |
| `cargo test --workspace` | 0 | 24 suites, 809 passed, 0 failed, 1 ignored (the ignored test predates this change, see apply-progress batch 1) |
| `pnpm -C ui lint` | 0 | `eslint .` clean |
| `pnpm -C ui typecheck` | 0 | `tsc --noEmit` clean |
| `pnpm -C ui test` | 0 | 192 files, 4592 passed, 4 skipped |

The 809 matches apply-progress batch 5 exactly. 79 landing tests and 26 prime tests ran green in this run.

## Spec to test map

Base spec requirements "Play a side" and "Choose a track" (modified) and "The needle lands where it was dropped" (added), `specs/turntable-playback/spec.md`.

| Scenario | Test (file: name) |
|---|---|
| Start side B | existing base tests, unchanged; `src-tauri/tests/drop_needle_args.rs` green unchanged |
| A primed side still plays from its own URIs | `crates/elepe-core/src/turntable/tests/landing.rs:215` `the_side_is_sent_again_from_its_own_uris_once_the_primed_track_shows`; driver `src-tauri/src/runtime/tests/landing.rs:242` `a_stubborn_track_is_primed_at_300_ms_and_the_side_is_sent_again`; adapter `crates/elepe-spotify/tests/playback.rs:258` (prime body never carries `uris`) |
| Drop mid-side, Choice does not play, Single-side album | existing base tests, unchanged |
| A primed drop starts on the chosen track | `tests/landing.rs:72` helper `primed(4)` used by 186 and 215 (prime and re-send name track 4); driver 242 |
| Right landing sends nothing extra | core `tests/landing.rs:144` `a_right_landing_asks_for_nothing`; driver `runtime/tests/landing.rs:54` and 96 |
| A wrong start on the side is corrected once | core 186, 215; driver 242 (call order Play, State, Prime, State, Play, State) |
| The side request continues where the primed track had got to | core 365 `the_side_is_sent_again_where_the_primed_track_has_played_to`, 377, 395 (no skip after a continued position); `landing/tests.rs:472` |
| Without a right read the side request keeps the start position | core 246, 414; `landing/tests.rs:497` |
| A slow request still leaves the full time to read | core 439, 458, 477; `landing/tests.rs:390, 423, 450`; driver `runtime/tests/landing.rs:206` |
| Shuffle and repeat are off again after a prime | adapter `tests/playback.rs:289` (play, then shuffle, then repeat, no GET) |
| The side still stops by itself after a correction | driver `runtime/tests/landing.rs:401` `after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard` |
| A corrected landing is not a skip | core `tests/landing.rs:640` (track 0: skipped false, completed true, album completes); proptest in `tests/properties.rs` |
| Stale read is inconclusive; stale then wrong is corrected | core 158, 176; `landing/tests.rs:89`; driver `runtime/tests/landing.rs:114` |
| Paused read; read with no track / failed read | `landing/tests.rs:62, 76, 81`; core 158; driver 170 (fault, suspension, volume untouched) |
| Giving up leaves the normal poll in charge | core 197; `landing/tests.rs:197, 211`; driver `runtime/tests/landing.rs:136` |
| Duplicate URI counts as right | `landing/tests.rs:95` |
| The correction also fails | core `tests/landing.rs:275`; driver 291; `landing/tests.rs:297` (see W2 for the log) |
| The priming request is rejected | core 300; driver 320 (see W2 for the log) |
| A resume is corrected at the same position | core 336; driver 367 |
| A lift cancels the check / the correction | core 519 (lift and eject, checking and priming), 106; driver 344 |
| Nothing is checked without a start | core `tests/landing.rs:82` (idle, cued: no landing) and 543; no driver-level test (S2) |

Adapter prime tests (`crates/elepe-spotify/tests/playback.rs`): 258 body, 289 order, 310 remembered modes untouched, 335 no-device fallback, 376 and 406 error kinds reset no mode, 428 failed reset does not fail the prime.

## Design decisions

Decisions 1 to 11 are honoured in code: core owns the schedule (`landing.rs:217`, `machine.rs:383`); `CheckLanding { after }` (`machine.rs:410, 449, 581`); port `prime` with default; verdict by URI and `is_playing` only (`landing.rs:102`); three-stage `Landing` (`landing.rs:126`); failures degrade to accept (`machine.rs:206`, `driver.rs:351`); bounded poll hold (`machine.rs:338`, `landing.rs:237`); cancellation by state with no token (the machine accepts `SelectSide`, `SelectTrack` and `DropNeedle` only outside `Playing`, `machine.rs:156-169`); modes reset around a prime (adapter); landing reads side-effect free (`driver.rs:273-299`); the narrowing of `surco-v1-foundation/design.md:72` is recorded, not edited.

Deviations are recorded in `apply-progress.md` (batches 1 to 5): test location of the fake tests, `land_after` helper name, `Landing::track()` and `position_ms()` accessors, paused-in-Spotify clears the landing, quiet read-again path (see S3), `started_at` moves to the return, 400 ms (not 300 ms) in three poll-failure tests, `Wake::Timer`.

## Live-gate tuning 4C consistency

Consistent across spec, design and code.

- Bounds count from the request's return: spec paragraph "Every bound counts from when a request returned" (spec.md:71); design Decision 2 amendment and Decision 5 (`since`); code `Observation::RequestReturned` fed after `play_side` and `prime` (`driver.rs:314, 349`), `on_request_returned` (`machine.rs:375`), `Landing::request_returned` (`landing.rs:192`), const guard `GIVE_UP <= SETTLE` (`landing.rs:79`). Tests: `landing/tests.rs:390-470`, `tests/landing.rs:439-509`, driver 206.
- Re-send continues the right track's progress: spec.md:76 and scenarios 95 to 104; design Decision 5 resend paragraph; code `note_progress` and `resend_position_ms` (`landing.rs:197-211`), `machine.rs:399-418` (clock restarts at `track start + resend_ms`). Tests: `tests/landing.rs:365-437`, `landing/tests.rs:472-510`. The apply-progress mutation (dropping `started_from_ms`) failed 6 tests.
- Residual: the core's "time since the right read" term is always zero (re-send is decided on the right read itself), so the re-send is early by about half a round trip, never a forward jump. Live: -73, -92, -157, -811 ms (tasks.md 5.1). Documented.

## Core stays free of I/O and clocks

A search of `crates/elepe-core/src/turntable` and `ports/playback.rs` for `Instant`, `SystemTime`, `tokio`, `reqwest`, `std::fs`, `std::net`, `tracing`, `println!` and `log::` found nothing outside tests. `landing.rs` imports only `std::time::Duration`; `now` always comes from the caller. All logging is in the driver and adapter.

## Generated files and secrets

- `git diff --name-only eba69af..HEAD` over `ui/src/ipc/bindings`, `ui/src/styles/tokens.css`, `ui/src/assets/sprites` and `design/tokens` is empty. The changed set is Rust core, adapter, `src-tauri`, `docs/development.md` and `openspec/`. `git status`: only the untracked `design/art/elepe.lnk` (unrelated, never staged).
- Logs added by this change carry a kind, a side letter or 1-based track numbers, never URIs, titles or account data: `driver.rs:284, 316, 343, 351, 363-368`. `Logged::prime` in the example prints a 1-based track number and a position, no URI (`side.rs:217-228`). Adapter `debug!(%error ...)` lines at `playback.rs:327-394` pre-date this change.

## Strict TDD compliance

| Check | Result |
|---|---|
| TDD evidence table reported | yes, per batch in `apply-progress.md` (batches 1 to 5) |
| Test files in the evidence exist | yes (all paths above resolve) |
| GREEN confirmed now | yes, all listed suites pass in this run |
| RED evidence | recorded per task with compile errors or failing counts; no fabricated RED seen. Exceptions: 3.4 (property was green on first run, then proved by a deliberate mutation) and the no-test tasks 1.5, 2.5, 3.7, 3.8, 4.5 (example, docs, compile-only arm) |
| Triangulation | multi-case in every group (stages, boundaries 1249/1250 and 1749/1750 ms, three failure kinds, track 0 and 4) |
| Safety net | recorded for modified files |

Assertion quality: no tautologies, no smoke-only tests, no ghost loops (loops run over fixed non-empty arrays: `tests/landing.rs:108, 160, 522, 534, 560`). Empty-effect assertions (`assert_eq!(effects, [])`) each have a companion test asserting the non-empty case. Mocks: none beyond the simulator and wiremock.

## Findings

### CRITICAL

None.

### WARNING

- W1. The "requested track heard within about 1 s of the drop" target was not met live. `proposal.md` "What success looks like", design USER gate item 2 and `tasks.md` 5.1(a) say about 1 s; the run recorded in 5.1 heard it about 3.3 to 4.2 s after the drop, mostly Spotify's own request latency. The maintainer approved 5.1 with the constants unchanged. The delta spec does not require 1 s (it bounds reads, not audibility), so no scenario fails, but the stated goal is not what was observed. Archive should carry the actual figure.
- W2. The two log requirements are verified by inspection only. Spec scenarios "The correction also fails" and "The priming request is rejected" require "a warning is written to the log". The `warn!` calls exist (`driver.rs:351` for a failed prime, `driver.rs:363-368` for the accepted failed correction), but no test asserts them because the repo has no log-capture harness (apply-progress batch 4). The no-fault and no-resend parts of both scenarios are tested.
- W3. Review budget: every slice exceeded 400 authored lines (411, 597, 867, 679 plus 585 for 4C; stack total about 2,554 against a 1,210 plan). It is recorded and each commit was green alone, and the PRs are merged. I found no recorded `size:exception` decision for PRs 2 to 4 in the artifacts read; I did not inspect the PR labels.

### SUGGESTION

- S1. `tasks.md` 5.1 and 5.2 are dated 2026-12-19 while the proposal, design, 4C notes and the current date are 2026-12-18. Probably UTC against local time; worth a one-line fix at archive.
- S2. "Nothing is checked without a start" has core coverage (`tests/landing.rs:82, 543`) but no driver-level test that opening the app or loading a shelf reads the player zero times. The existing poll and fault tests (`faults.rs`, `polling.rs`) show no reads before the first drop, which covers it indirectly.
- S3. `design.md` Decision 10 and the "Driver timer schedule" table still say "if effects: execute, settle, announce". The code skips `settle` and `announce` when the only effect is another `CheckLanding` (`driver.rs:291-298`), a deviation recorded in `apply-progress.md` batch 4 but not folded into the design text. The `Landing` sketch in design "Interfaces" also omits the private `right_read` field and the `track()` and `position_ms()` accessors.
- S4. After an accepted failed correction (D1), the existing drift rule stays in charge (maintainer decision, design Open Questions): the next poll can mark the side as skipped when the side plays on from a later track. Accepted and documented; the spec only protects a corrected landing. Noting it so the archived spec does not read as a stronger guarantee.
- S5. Archive note: `openspec/specs/` is still empty and `surco-v1-foundation` is not archived, so the archive phase must merge this delta into `openspec/changes/surco-v1-foundation/specs/turntable-playback/spec.md` (proposal Dependencies), as `tasks.md` 6.1 already says.

## Task state (observed, not edited)

45 of 47 checked. Unchecked: 6.1 (this verification) and 6.2 (open follow-ups: M2 pressings need each track's album URI, `hidden-track-filter` for problem 2, whether a 429 on a landing read is an error or a wait). 5.1 and 5.2 are ticked by the maintainer; their live evidence was not re-run here.

## Limitations

- No live run, no audio, no real Spotify call: success criteria that depend on the account (sound of a corrected drop, runout with no bleed on the real device, D2 history) rest on the maintainer's recorded evidence in `tasks.md` 5.1 and 5.2.
- No coverage tool is configured (`coverage: null`), so changed-file coverage was not measured.
- Log content was checked by reading the source, not by capturing output.

## Next recommended

`sdd-archive`. Nothing found gates it. W1 to W3 and S1, S3 to S5 are things for the archive notes.
