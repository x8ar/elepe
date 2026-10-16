# Tasks: Elepé v1 Foundation (M1)

## Review Workload Forecast

Re-planned after slice 4a. Estimates keep running about 2x low (slice 1: ~700 planned, ~2,470 landed; slice 3: ~1,100 planned, ~4,340 landed; slice 4a: ~900 planned, ~3,230 landed, 65% of it tests), so the remaining figures below are recalibrated. The budget is counted on **authored lines only**.

| Field | Value |
|-------|-------|
| Review budget | 2,000 authored changed lines per PR from slice 5b-3c on (raised from 800 → 1,200 → 1,800 → 2,000 by the maintainer: tests weigh about as much as the code they cover) |
| Excluded from the count | Generated files: `Cargo.lock`, `pnpm-lock.yaml`, recorded JSON API fixtures, generated `tokens.css`, ts-rs bindings, binary assets |
| Landed | PR 1 ~2,470 (`size:exception`), PR 2a, 2b, 2c ~2,035, PR 3a/3b/3c ~4,340 in total (split at the core+store+spotify / shell / UI boundaries) |
| Slice 4a | ~3,230 authored lines in two self-contained commits: clock + polling + runout detection (~900) and the state machine (~2,330). Either commit is a valid split point (each passes the full CI set); the second is cohesive and was not trimmed |
| Slice 4b | ~2,670 authored lines, delivered as three PRs within budget: playback adapter (~630), driver (~1,330), and the 4.8 example plus README and live-run fixes (~760) |
| Slice 4c | Split in two. 4c (IPC and the shuffle/repeat restore, tasks 4.6 and 4.6b) landed at ~2,000 authored lines in two self-contained commits: restore ~620 and IPC ~1,380 (~900 of it tests). The UI (task 4.7, ~1,500 estimated) is a separate PR |
| Slice 4e | Amendment, ~1,780 authored lines planned (history runs 1.5-2x high), two stacked PRs: 4e-1 core + shell (~950; `drop_needle` keeps its optional args so the 4d UI works) and 4e-2 UI (~830; switches to the choose commands and removes the args). 4e-1 may land near 1,800, so keep tasks 4.9-4.17 and 4.18-4.19 as separate commits (valid split points) |
| Slice 4e-1 landed | ~1,425 authored lines in four commits, each green on its own: core + the driver and shell tests it forces (~920), shell choose commands and `disc` (~260), pins for the legacy drop paths (~40), `drop_needle` argument test and its Windows manifest (~200). Commit 1 absorbed the "adjust the existing tests" half of 4.18 because a commit that changes the flip rule cannot be green otherwise. 4e-2 starts from this branch |
| Slice 4e-2 landed | ~1,610 authored lines against main in three commits, each green on its own: client and store choose calls (~100), UI choosers, confirmation, runout and the removal of the drop target (~1,320), `turntable_drop_needle` without arguments (~210). Task 4.26 (live audio check) waits for the user |
| Slice 5a-1 landed | ~1,476 authored lines in two commits, each green on its own: core use case + time helper + store (play log, listen log, migration 002) (~1,243), and the Spotify recently-played adapter (~233, fixtures excluded). 5a-2 (shell recorder and poller, commands, UI, tests) is a separate PR, estimated ~1,900 |
| Slice 5a-2 landed | ~1,747 authored lines in three code commits (placement event ~146, recorder and host ~1,083, poller ~530), each green on its own |
| Slice 5a-3a landed | ~816 authored lines in three code commits (history commands ~600, idle-launch test 168, typed client ~57), each green on its own |
| Slice 5a-3b landed | ~1,463 authored lines against main in two code commits, each green on its own: history state and store (~650), views, container, App wiring and vocabulary check (~813) |
| Slice 5b | Amendment after the approved brief (before G1 round 1, see the next rows), ~6,750 authored lines planned (history runs 1.5-2x high) in five stacked PRs, each green alone: 5b-1 art tooling (~1,300), 5b-2 window and preferences (~1,350), 5b-3 generators and rotsprite (~1,100), 5b-4 scene and motion (~1,400), 5b-5 composition and restyle (~1,600). Art PNGs, `layout.json` data, vendored fonts and `review.json` are excluded. Gates: G1 after 5b-1, G2 during 5b-3 (blocks 5b-4), G3 after 5b-5 |
| Slice 5b-2a landed | ~1,967 authored lines (budget 2,000) against `feat/m1-icon-pipeline` in five code commits, each green on its own: window sizing and zoom with config defaults, tasks 5.19 and 5.20 (~434); preferences file, commands and startup wiring, 5.21 to 5.23 (~868); preferences store and root attributes, 5.24 (~440); `--px` from the window width, 5.25 (~113); fonts, 5.26 (~110, excluding the vendored OTF and licence). 5b-2b is tasks 5.27 to 5.29 (font stack and text size, top bar, palette CSS), estimated ~900 |
| Slice 5b, G1 round 1 | Scope amendment from the maintainer's review of the first mockups (2026-10-09): sleeve back with the track list, crate shelf, cover-derived centre label, minimal record with track-gap rings, spacing rule, 90 px bay. The art half lands on branch `feat/m1-art-g1-round1` (tasks 5.12a-5.12c, 5.15a, 5.17a); the UI half adds ~600 lines to 5b-4 and ~900 to 5b-5 (tasks 5.42a-5.42e, 5.46a-5.46c, 5.47a) |
| Slice 5b-3b landed | ~1,317 authored lines in four commits, each green on its own (half-tone pass, angles, `arm-down`/`arm-up`/`target-light` drafts, mockups). The arm was rejected at G2 round 1; only the half-tone pass, the `target-light` draft and the mockup plumbing survive |
| Slice 5b-3c | Amendment (G2 round 1, "Tonearm from geometry"), tasks 5.34a-5.34l, ~2,600 authored lines planned (deletions of the rotsprite arm count) in two stacked PRs on `feat/m1-tonearm`, each green alone: 5b-3c-1 geometry renderer, poses, layout rules and chassis (5.34a-5.34e, ~1,300; 5.34d and 5.34e share a commit) and 5b-3c-2 the `arm`, `arm-shadow`, `arm-base` and `cue-lever` sheets, mockups and the retirement of `arm-down`/`arm-up` (5.34f-5.34k, ~1,300). Risk: past rework ran about 2x over plan, so each PR could land near 2,000 (budget 2,000 per PR); every task ends in a green commit, and if 5b-3c-1 passes ~1,800 close it after 5.34c (tonearm.mjs only) and move 5.34d-5.34e to the second PR |
| Estimated remaining | ~10,800 authored lines (5b-1 to 5b-5 plus the G1 round 1 additions, plus ~2,600 for 5b-3c; 5b-4 also grows by ~250); 5b-4 may split into 5b-4a scene and motion and 5b-4b label and rings, and 5b-5 into 5b-5a composition and restyle, 5b-5b sleeve back and crate, 5b-5c marquee and CRT |
| 2,000-line budget risk | Medium-High (4b, 4e-1, 5a and the 5b-3c pair sit near the budget; expect to split at a commit boundary). The session budget for new work is 2,000 authored lines per PR |
| Chained PRs recommended | Yes |
| Suggested split | PR1 → PR2a → PR2b → PR2c → PR3a → PR3b → PR3c → PR4a → PR4b → PR4c → PR4e-1 → PR4e-2 → PR5a → PR5b-1 → PR5b-2 → PR5b-3 → PR5b-3c-1 → PR5b-3c-2 → PR5b-4 → PR5b-5 (5b-5a → 5b-5b if over budget) |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No (resolved: 12 chained PRs, stacked-to-main, 1,800 authored-line budget)
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Rollback boundary |
|------|------|-----------|----------------------|-------------------|
| 1 | Scaffold, packing, ports | PR 1 | `cargo test -p elepe-core` | whole scaffold |
| 2a | Rate-limited Spotify HTTP client | PR 2a | `cargo test -p elepe-spotify http` | `elepe-spotify/src/http` |
| 2b | PKCE auth and keyring token store | PR 2b | `cargo test -p elepe-spotify auth` | `elepe-spotify/src/auth` |
| 2c | Auth IPC and auth UI | PR 2c | `cargo test --workspace && pnpm -C ui test` | auth IPC/UI |
| 3a | Core shelf sync, store, Spotify library | PR 3a | `cargo test -p elepe-store -p elepe-spotify` | `crates/elepe-store`, `elepe-spotify/src/library.rs` |
| 3b | Shelf IPC | PR 3b | `cargo test -p elepe` | shelf commands |
| 3c | Shelf UI | PR 3c | `pnpm -C ui test` | `ui/src/features/shelf` |
| 4a | Turntable state machine + clock | PR 4a | `cargo test -p elepe-core turntable` | `elepe-core` turntable modules |
| 4b | Playback adapter, driver, poller | PR 4b | `cargo test --workspace` | playback adapter, runtime |
| 4c | Turntable commands and UI structure | PR 4c | `cargo test --workspace && pnpm -C ui test` | turntable IPC/UI |
| 4e-1 | Core choose side/track, flip refusal, run rule, placement; shell choose commands, `disc` | PR 4e-1 | `cargo test --workspace` | `elepe-core` turntable, `src-tauri` commands/runtime |
| 4e-2 | Side/groove choosers, confirmation, runout flip, store; drop args removed | PR 4e-2 | `pnpm -C ui test && cargo test -p elepe` | `ui/src/features/turntable`, `ui/src/ipc` |
| 5a | History persistence on the core's placement facts | PR 5a | `cargo test --workspace && pnpm -C ui test` | history modules/UI |
| 5b-1 | Palette tokens, `layout.json`, art scripts, chassis and record generators, CI `art:check` | PR 5b-1 | `pnpm -C ui test && pnpm -C ui art:check && pnpm -C ui tokens:check` | `pnpm -C ui art:mockup` for G1 | `ui/scripts/art/`, `design/art/`, CI step |
| 5b-2 | Zoom spike, window sizing, preferences, top bar, fonts, root `--px` | PR 5b-2 | `cargo test -p elepe && pnpm -C ui test` | `pnpm tauri dev` at 125% and 150% (spike, user-assisted) | `src-tauri/src/{window,preferences}.rs`, `ui/src/features/{window,preferences}` |
| 5b-3 | Remaining generators, rotsprite, tonearm master, `AlbumSidesView.image_url` | PR 5b-3 | `pnpm -C ui test && cargo test -p elepe` | `art:gen`, `art:mockup`; G2 retouch by the user | `ui/scripts/art/sheets/`, `commands/shelf.rs` field |
| 5b-3c-1 | Tonearm geometry renderer, poses, `cueLever`/`targetLight` layout rules, chassis draft change (5.34a-5.34e) | PR 5b-3c-1 | `pnpm -C ui exec vitest run scripts/art` | `art:gen`, `art:check`; contact sheet of the poses at 4x (agent looks) | `ui/scripts/art/{tonearm,layout}.mjs`, `design/art/layout.json`, `sheets/chassis.mjs` |
| 5b-3c-2 | `arm`, `arm-shadow`, `arm-base`, `cue-lever` sheets, mockups 05-08, retire `arm-down`/`arm-up`, docs (5.34f-5.34l) | PR 5b-3c-2 | `pnpm -C ui test && pnpm -C ui art:check` | `art:gen`, `art:build` (18 pending), `art:mockup` 05-08 looked at; G2 retouch by the user | `ui/scripts/art/sheets/`, `design/art/generated/` |
| 5b-4 | Scene layers, motion models, `useMotion`, turntable screen, ring radii, derived centre label | PR 5b-4 (may split 5b-4a / 5b-4b) | `pnpm -C ui test && pnpm -C ui art:check` | `pnpm tauri dev` with a playing record | `ui/src/features/turntable/{motion,scene}`, `ui/src/assets/sprites/` |
| 5b-5 | Device composition, restyle, sleeve back, crate shelf, History key, marquee, CRT, screen states (split 5b-5a / 5b-5b / 5b-5c) | PR 5b-5 | `pnpm -C ui test && cargo test --workspace` | G3 live check at 100/125/150% | `ui/src/components/`, feature `.css`, `Marquee`, CRT layer |

Visual work (retro look, pixel art, animation) is gated on the completed `design/brief/` and needs user review. Before the gate: structure only, neutral `--elepe-*` styling.

## Slice 1: Scaffold + core

- [x] 1.1 Create root `Cargo.toml` workspace, `crates/elepe-core`, `src-tauri`, `ui/` (Vite+React+TS)
- [x] 1.2 Add CI `.github/workflows/ci.yml` (fmt, clippy, test, vitest)
- [x] 1.3 RED: `crates/elepe-core/src/packing/tests.rs` for spec scenarios (two sides, even count, blank final side, oversized, balanced 10x4, empty)
- [x] 1.4 GREEN: `model/`, `packing/` DP per design; `error.rs`
- [x] 1.5 RED+GREEN: proptests (order, limit, even count, blank rule, DP = brute force n≤10)
- [x] 1.6 Define `ports/` traits and `testing` fakes (feature `fakes`)
- [x] 1.7 Spike: transparent + always-on-top flag in `src-tauri/tauri.conf.json`, opaque fallback
- [x] 1.8 Add `ui/src/styles/tokens.css` generator from `design/tokens/tokens.json` (neutral placeholders)
- [x] 1.9 Set `strict_tdd: true` and `test_command` in `openspec/config.yaml` once the scaffold builds

## Slice 2a: Spotify HTTP client (PR 2a)

- [x] 2.3 RED: limiter tests (bucket, `Retry-After`, 401 refresh, quota fixture) in `tests/http.rs`
- [x] 2.4 GREEN: `http/client.rs`, `http/limiter.rs`, log redaction

## Slice 2b: Auth core (PR 2b)

- [x] 2.1 RED: PKCE, state mismatch, denial, missing client ID, revoked refresh, logout (wiremock) in `crates/elepe-spotify/tests/auth.rs`
- [x] 2.2 GREEN: `auth/` (pkce, loopback, token_store), keyring `elepe`

## Slice 2c: Auth IPC and UI (PR 2c)

- [x] 2.5 Auth IPC in `src-tauri/src/commands/auth.rs`; DTO serialization test (no secrets)
- [x] 2.6 `ui/src/features/auth/` container + view (structure only), Vitest with IPC mocks

## Slice 3: Store + shelf

- [x] 3.1 RED: migration 001, shelf sync/removal, idempotent plays in `crates/elepe-store/tests/`
- [x] 3.2 GREEN: `migrations/`, `db.rs`, `shelf_repo.rs`
- [x] 3.3 RED+GREEN: `elepe-spotify/src/library.rs` paging and 429 (fixtures)
- [x] 3.4 `shelf_list`, `album_sides` commands; cached-first and stale state
- [x] 3.5 `ui/src/features/shelf/` container + view (states: empty, populated, stale, logged out)

## Slice 4a: Turntable core (PR 4a)

- [x] 4.1 RED: state machine tests (no autoplay, runout, flip, last side, lift, no device) in `turntable/tests/`
- [x] 4.2 GREEN: `turntable/` handle + effects (`machine.rs`, `types.rs`, `record.rs`)
- [x] 4.3 RED+GREEN: clock and adaptive polling with fake `Clock` (`clock.rs`, `layout.rs`; landed first)

## Slice 4b: Playback wiring (PR 4b)

- [x] 4.4 `elepe-spotify/src/playback.rs` (exact `uris`, no context), contract fixtures
- [x] 4.5 `src-tauri/src/runtime/` driver + poller; runout pause test
- [x] 4.8 Measure autoplay leak past `uris` (open question). Live run on 2026-10-08: with shuffle and repeat off, Spotify **stops by itself** after the last `uris` track (paused at +22.7 s of a 20 s probe), so nothing leaks; the runout pause remains as a safety net. The first live run also exposed two adapter defects, fixed in this PR: body-less writes now send `Content-Length: 0` (Spotify answered 411), and shuffle/repeat are reset before play

## Slice 4c: Turntable IPC and UI (PR 4c)

- [x] 4.6 Turntable commands and events (`src-tauri/src/commands/turntable.rs`, `turntable_host.rs`; the driver starts with the app, nothing plays on open)
- [x] 4.6b Follow-up from PR 4b: remember the listener's shuffle/repeat on the first side and put them back when the record goes back in its sleeve and on app exit (`PlaybackPort::release`, adapter + driver)
- [x] 4.7 `ui/src/features/turntable/` containers + views; needle-lift confirm (keyboard accessible), structure only. PR 4d, split at the budget: 4d-1 landed the store, typed IPC client and event listener (commit `feat(ui): add the turntable store...`, ~1,310 authored lines); 4d-2 landed the views, container, shelf wiring and App composition (~1,630 authored lines in two commits)
  - [x] 4.7a Store + typed IPC client + `turntable://state` listener + error and fault mapping (`turntableState.ts`, `turntableStore.ts`, `ipc/client.ts`, `ipc/events.ts`)
  - [x] 4.7b Views (idle, cued, playing, needle up with the confirm gesture, runout, faults), container, "put on the turntable" in the sleeve, App composition

## Slice 4e: Choose side and track (amendment; two stacked PRs before 5a)

Spec: `turntable-playback` "Choose a side", "Choose a track", "Flip"; `listening-history` "Heard in full". Design: "Amendment: Choosing Sides and Tracks (slice 4e)". Core keeps `DropNeedle{track: Some}` for tests. Every commit must pass the full CI set.

### 4e-1: Core + shell (PR 4e-1, ~950 lines, CI green alone)

- [x] 4.9 RED: `crates/elepe-core/src/turntable/tests/commands.rs` for `SelectSide` from `Cued`/`NeedleUp`/`Runout` (result `Cued{s}` at track 0, re-choosing the loaded side allowed, blank side `NOTHING_TO_PLAY`, bad index `UNKNOWN_TARGET`), `SelectTrack` from `Cued`/`NeedleUp` (clock stopped at `track_start_ms(t)`), refusal from `Idle`/`Playing` (state and playback untouched), and no `PlaySide` effect on any choice
- [x] 4.10 GREEN: widen `SelectSide` and add `Command::SelectTrack` in `turntable/{types,machine}.rs`; a choice from `NeedleUp` discards the resume position and emits `LogSide{completed: false}` for the abandoned run; `DropNeedle` from `Cued` drops at the cued track, from `NeedleUp` resumes
- [x] 4.11 RED: `Flip` tests in `turntable/tests/commands.rs` (`Runout` only, to `next_playable`; refused with `NOT_ALLOWED` on the last side, record stays loaded; `Playing` refused); update the flip-to-sleeve scenarios in `turntable/tests/scenarios.rs`
- [x] 4.12 GREEN: `Flip` refusal on the last side in `turntable/machine.rs` (supersedes 4a deviation 2)
- [x] 4.13 RED: run rule and heard-in-full tests in `turntable/tests/{scenarios,observation}.rs`: choose-then-drop at track 3 is `skipped`; a resume leaves `skipped` unchanged; a pause and resume does not disqualify; sides played in any order complete the set; a replayed side stays counted (sticky); `put_away` resets; `LogAlbumComplete` is emitted once per placement; `SideListen` and `LogAlbumComplete` carry `placement`, which increments on `Load`
- [x] 4.14 GREEN: `Record.played_through: Vec<bool>`, `heard_in_full()` and the `album_logged` flag in `turntable/record.rs`; the `placement: u64` counter and effect fields in `turntable/{machine,types}.rs`; skipped-on-landing rule
- [x] 4.15 RED+GREEN: proptest in `turntable/tests/properties.rs` (random choose/drop/lift sequences: a choice never emits `PlaySide`; `LogAlbumComplete` at most once per placement)
- [x] 4.16 RED: driver tests in `src-tauri/src/runtime/` that flip past the last side no longer releases the record; GREEN: remove that release trigger in the driver
- [x] 4.17 RED: command and DTO tests in `src-tauri/src/commands/turntable.rs` and `commands/shelf.rs` (`turntable_choose_side{side}`, `turntable_choose_track{track}` mapping to `NOT_ALLOWED`/`UNKNOWN_TARGET`/`NOTHING_TO_PLAY`; `SideView.disc == index / 2 + 1`); GREEN: add the commands (indices as `u32`), `SideView.disc`, the `build.rs` allowlist entries and capability permissions; regenerate ts-rs bindings in `ui/src/ipc/bindings/`
- [x] 4.18 Keep `turntable_drop_needle{side?, track?}` working unchanged for the 4d UI; adjust the ~40 existing tests that assume flip-to-sleeve or the old skip rule in `turntable/tests/*.rs` and `src-tauri/src/runtime/` tests, one commit, no behaviour added
- [x] 4.19 Verify the `drop_needle` argument transition (design risk): add a `src-tauri` test that invokes `turntable_drop_needle` with no payload, with `{}`, and with legacy `{side, track}` and asserts that missing optional args deserialise to `None` and extra keys are ignored; record the result in `apply-progress.md` before 4e-2 removes the arguments

### 4e-2: UI (PR 4e-2, ~830 lines, stacked on 4e-1)

- [x] 4.20 RED+GREEN: `ui/src/ipc/client.ts` and `ui/src/features/turntable/turntableStore.ts`: add `chooseSide(i)`, `chooseTrack(i)`; `dropNeedle()` takes no target; remove `NeedleTarget`; Vitest with IPC mocks asserts the exact command names and payloads
- [x] 4.21 GREEN (src-tauri): remove the `side`/`track` arguments from `turntable_drop_needle` once 4.20 lands; test that a legacy payload is still tolerated (per 4.19)
- [x] 4.22 RED+GREEN: `SideChooser` (Cued, NeedleUp, Runout): one group per disc, side buttons, `aria-current` on the loaded side, blank sides disabled, arrow keys send no command; Vitest keyboard tests
- [x] 4.23 RED+GREEN: `GrooveList` (Cued, NeedleUp): ordered track buttons, `aria-current` on the cued track; in `Cued` a press sends `chooseTrack`
- [x] 4.24 RED+GREEN: in `NeedleUp` mid-side a side or track press arms the confirmation (focus on the question, Tab to Confirm, Escape cancels) and Confirm sends the choice, not a drop; at runout a choice is unconfirmed
- [x] 4.25 RED+GREEN: runout view: primary first-focused flip labelled "Turn the record over" (same disc) or "Put on side C" (next disc), then `SideChooser`; on the last side only the chooser and "Put back in the sleeve"; Playing renders no chooser; update the existing view tests for `Cued`, `NeedleUp`, `Runout`
- [x] 4.26 Live check with the user present (audio): choose a side and a track from cued, from needle up mid-side with the confirmation, and at runout; drop plays from the chosen groove; lift/resume keeps the place; flip on the last side is refused; vocabulary check passes; record the outcome in `apply-progress.md`

## Slice 5a: History (PR 5a)

- [x] 5.1 RED+GREEN: recently-played poller, cursor, 50-cap, dedup in `elepe-store/src/play_log.rs`, `listen_log.rs`
  - [x] 5.1a Use case `elepe-core/src/history.rs` (`sync_recent_plays`: cursor, dedup, 50-cap gap tolerance), `SqlitePlayLog`, migration 002 (play title and artists), `SpotifyRecentPlays` adapter, `UtcMillis` RFC 3339 helper
  - [x] 5.1b Shell: run the poll at startup and periodically (quota suspension aware), `SpotifyPorts` gains the history reader, an unavailable stand-in
- [x] 5.2 RED+GREEN: persistence only for the core's facts: group `side_listens` under one `album_listens` row per `placement`, write `complete` on the core's once-per-placement `LogAlbumComplete`, mark the placement `abandoned` on eject; the predicate (played through in any order, sticky, pause allowed, forward jump disqualifies) stays in the core (4.13-4.14) and is not re-derived here
  - [x] 5.2a Store half: `SqliteListenLog` (start, record side, finish, `heard_in_full`), `ListenLog::heard_in_full` on the port and its fake
  - [x] 5.2b Shell half: a recorder that turns the driver's `SideListened`, `AlbumHeardInFull` and a new put-back event into those calls, one `album_listens` row per placement
- [x] 5.3 `history_recent`, `history_albums` commands; `ui/src/features/history/`
  - [x] 5.3a Backend: `commands/history.rs` (`HistoryService`, `PlayedTrack`, `HeardAlbumView`), allowlist and capability entries, ts-rs bindings, DTO tests; typed `historyApi` in `ui/src/ipc/client.ts`
  - [x] 5.3b UI: `ui/src/features/history/` (container, view, store, state; refresh on mount and when the turntable returns to idle)
- [x] 5.4 Vitest vocabulary check ("playlist"); `tauri-driver` smoke tests (idle launch, shelf)
  - [x] 5.4a Shell half: mock-runtime idle-launch test (`src-tauri/tests/idle_launch.rs`) asserting that launching issues no play or pause call (replaces `tauri-driver`, see the 5a-1 deviation)
  - [x] 5.4b Vitest vocabulary check across the history views and copy

## Slice 5b: Retro window (PR 5b, gated on the design brief)

- [x] 5.5 GATE: confirm `design/brief/` complete; ask user to review (approved 2026-10-08; base window size and icon/wordmark settle with the first mockup)
- [ ] 5.6 Retro window, pixel art, motion from the brief; user review required. Parent of tasks 5.7-5.57 below, in five stacked PRs (`stacked-to-main`: each merges before the next starts). Spec: `app-shell` (amended). Design: "Amendment: Retro Window (slice 5b)". Every commit passes the full CI set; tests stay with their code; code tasks are RED then GREEN. **USER** marks a task only the user can do; **BLOCKING** means later PRs cannot start or integrate until it is done. Binary art, vendored fonts and generated files are excluded from the line budget

### 5b-1: Palette, art tooling, first mockup (PR 5b-1, ~1,300 lines planned; split at the budget into 5b-1a = 5.7-5.11, merged as PR #27, and 5b-1b = 5.12-5.16, ~1,980 authored lines against main including the first-pass generators of 5.12)

- [x] 5.7 RED: `ui/scripts/build-tokens.test.ts` asserts `color.ink/shade/sage/mist` plus semantic aliases (hex values from `design/brief/brand.md`) reach `tokens.css`; GREEN: add them to `design/tokens/tokens.json`, regenerate `ui/src/styles/tokens.css`, `tokens:check` passes
- [x] 5.8 Add dev dependency `pngjs` (`ui/package.json`, lockfile); RED+GREEN `ui/scripts/art/png.mjs`, `palette.mjs` (reads tones from `tokens.json`): in-palette passes, off-palette fails, semi-transparent fails, full transparency passes; fixture PNGs in `ui/scripts/art/fixtures/`
- [x] 5.9 RED+GREEN `ui/scripts/art/draw.mjs`: midpoint circle, scanline fill, ellipse, Bayer 4x4 ordered dither, bevels; pixel-exact expectations on tiny buffers
- [x] 5.10 RED+GREEN `design/art/layout.json` (base size, palette reference, layer rectangles and anchors) with a reader and validator `ui/scripts/art/layout.mjs`: missing layer, overlapping bay and out-of-bounds anchor are rejected
- [x] 5.11 RED+GREEN `ui/scripts/art/quantize.mjs` (box downscale, snap to the four tones; port of the prototype): output contains only palette tones
- [x] 5.12 RED: determinism-hash tests for `sheets/chassis.mjs` and `sheets/record.mjs`; GREEN: first-pass generators, `art:gen` writes `design/art/generated/` reproducibly
- [x] 5.13 RED+GREEN `ui/scripts/art/build.mjs`: `retouched/<sheet>.png` wins over `generated/<sheet>.png`; copies the winner to `ui/src/assets/sprites/` and writes `manifest.json` (frame size, count, anchor); only approved sheets are integrated, pending ones are listed (see 5.15)
- [x] 5.14 RED+GREEN `ui/scripts/art/approve.mjs` and `check.mjs`, `design/art/review.json`: approval stores SHA-256 and date; `check` fails on off-palette PNG, regeneration mismatch, stale assembled sprites, integrated sheet without matching approval, and stale retouch (`<sheet>.base.sha256` differs from the generated file)
- [x] 5.15 `ui/scripts/art/mockup.mjs` (`art:mockup`): static 3x composite of each brief screen into a gitignored folder; wire `art:gen|build|mockup|approve|check` in `ui/package.json`; add `design/art/reference/` and the mockup folder to `.gitignore`
- [x] 5.16 Add `pnpm -C ui art:check` beside `tokens:check` in `.github/workflows/ci.yml`; write `design/art/README.md` (layout, scripts, the retouch loop, Pixelorama/Aseprite export settings)
- [x] 5.12a RED+GREEN `design/art/layout.json` and `layout.mjs` (G1 round 1): bay 90 x 90, smaller keys, top bar 15 high, a `sleeveBack` layer and a `text` section (wordmark, three top-bar buttons, display title, line and progress bar); `validateLayout` rejects text with less than 3 art px of air to its container or to a neighbour, and keys closer than 3 px to each other or to the bay
- [x] 5.12b RED+GREEN `sheets/chassis.mjs` (G1 round 1): 2 x 2 strobe dots, 36 of them, symmetric; smaller key wells; bay of 90; pinned hash and `generated/chassis.png` updated
- [x] 5.12c RED+GREEN `sheets/record.mjs` and new `sheets/rings.mjs` (G1 round 1): the record is a plain dark disc with a lit rim and a subtle dithered sheen (new `dropOrphans` primitive in `draw.mjs` keeps the sheen free of stray pixels), no groove texture; the `rings` sheet has one single-ring frame per radius 26 to 58 (33 frames); registered in `sheets/index.mjs`; pinned hashes and `generated/` updated. Approach for track-gap rings: runtime stacking of these frames (see design, decisions table)
- [x] 5.15a `art/mockup.mjs` (G1 round 1): text boxes read from `layout.json`, a stand-in for the seeded centre label (two-tone split in the cover colours), an example side with four tracks (three rings), and a new screen `04b-sleeve-back` (the pulled-out sleeve back with sides A to D grouped by disc, their tracks as outlined boxes, and a label stand-in)
- [x] 5.17a Record the G1 round 1 decisions in `design.md` ("G1 decisions (round 1)") and `apply-progress.md`; 5.17 stays open for the icon and wordmark, the CRT look and the toggles
- [x] 5.17b Record the G1 round 2 decisions (size, text size, CRT, settings panel, wordmark) in the spec, brief, design.md and apply-progress.md; 5.17 stays open for the icon
- [x] 5.17 **USER, BLOCKING (gate G1)**: review the `art:mockup` output of the brief screens at 3x. Decide: base window size and layout (settles `layout.json`), icon and wordmark, the CRT look (opaque scanlines on the display), and where the accessible-font and CRT toggles live (the brief names only the pin in the top bar). Record the decisions in `apply-progress.md`; 5b-2 starts after this. Rounds 1 and 2 settled everything except the icon. Still open: the icon masters are in the pipeline (5.17c, 5.17d) but not approved; 5.17 closes after the maintainer runs `pnpm -C ui art:approve icon` and `pnpm -C ui art:build` and commits the result
- [x] 5.17c Icon chosen at G1 round 2: Recraft V4.1 concept 8 (a record from above, four sheen wedges, a lowercase "é" on the label) with a 1 px `sage` rim (variant c). Final set (v3): six four-tone masters at 16, 20, 24, 30, 32 and 36 px, drawn by the agent under the maintainer's direction (the glyph moved 1 px left in 30, 32 and 36 for optical centring), approved by the maintainer as a set on 2026-10-10 and tracked in `design/art/icon/` (5.17d). The formal `art:approve icon` is still the maintainer's step (see 5.17)
- [x] 5.17d RED+GREEN icon in the art pipeline: one approvable `icon` unit over the six masters in `design/art/icon/` that `art:check`, `art:approve` and `art:build` know; every other size (40, 48, 60, 64, 72, 96, 128, 256) is a whole-factor nearest-neighbour upscale of a master; `art:build` writes `icon.ico` (13 PNG entries, hand-rolled encoder in `ui/scripts/art/ico.mjs`), `32x32.png`, `128x128.png` and `icon.png` into `src-tauri/icons/` without resampling (not `tauri icon`, which would blur the pixel art); `bundle.icon` lists those four files

### 5b-2: Window, preferences, fonts, top bar (PR 5b-2, ~1,350 lines)

- [x] 5.18 **SPIKE, USER-assisted, BLOCKING**: before building on it, prove `set_zoom(1 / scale_factor)` on WebView2 at 100%, 125% and 150% (user changes Windows scaling and a monitor move): one CSS px equals one device px, no seams, ClearType and text acceptable. Record the result and the decision in `apply-progress.md`: **zoom** (proceed), else **fractional `--px = N / devicePixelRatio`**, else **canvas scene** (changes 5b-4). Later tasks in this PR assume the decision; amend them if the fallback is chosen
- [x] 5.19 RED: `src-tauri/src/config_tests.rs` expects default `alwaysOnTop: false` (replaces the `true` assertion at line 24, rename `default_window_targets_transparent_always_on_top`), `visible: false`, `transparent: true`, `shadow: false`, and the opaque config with `backgroundColor: "#1c211d"` (same toggles); GREEN: edit `src-tauri/tauri.conf.json` and `tauri.opaque.conf.json` in the same commit
- [x] 5.20 RED+GREEN `src-tauri/src/window.rs`: `pick_scale` = clamp(min(floor(w/200), floor(h/300)), 1, `MAX_SCALE = 4`) from the physical work area (1x floor, cap at 4, 125% and 150% work areas, small display); apply inner size `200N x 300N`, zoom and show; `ScaleFactorChanged` recomputes the scale and zoom, and the inner size is re-applied after Windows' own DPI resize (the 5.18 spike showed that a `set_size` inside the `ScaleFactorChanged` handler is overridden by the suggested rectangle: 760 x 900 became 952 x 1127 at 125%); a test covers the order
- [x] 5.21 RED+GREEN `src-tauri/src/preferences.rs`: defaults `alwaysOnTop: false`, `accessibleFont: false`, `crt: true` (G1 round 2), round trip, unreadable file gives defaults and a warning, atomic write (temp + rename); `tempfile` tests
- [x] 5.22 RED+GREEN `src-tauri/src/commands/preferences.rs`: `preferences_get`, `preferences_set` (set applies always-on-top itself); `build.rs` allowlist, capability `allow-preferences-get|set` (no new `core:window` permission), ts-rs `Preferences` binding in `ui/src/ipc/bindings/`; DTO and allowlist tests
- [x] 5.23 RED+GREEN startup wiring in `src-tauri/src/lib.rs`: saved `alwaysOnTop` applies before the window shows (mock-runtime test); `src-tauri/tests/idle_launch.rs` still passes
- [x] 5.24 RED+GREEN `preferencesApi` in `ui/src/ipc/client.ts` and `ui/src/features/preferences/` store; `main.tsx` loads it before the first render and sets `data-font` and `data-crt` on the root; Vitest with `mockIPC` (defaults, with `data-crt` on; load failure keeps defaults)
- [x] 5.25 RED+GREEN pure `artScale` (N = `innerWidth / 200`) and the root `--px` in `ui/src/features/window/` (or `styles/`): scales 1 to 4, non-integer input floors
- [x] 5.26 Fonts: verify first that `geist` ships `GeistPixel-Square.woff2` and the exact import path under `node_modules/geist/dist/fonts/` (it is not yet a dependency; add it and RED-test that the Vite asset import resolves, adjusting the design path if it differs); add `@fontsource/atkinson-hyperlegible`; vendor GNU Unifont OTF and its OFL text in `ui/src/assets/fonts/unifont/`; `@font-face` in `ui/src/styles/base.css`; CSP `'self'` check. Done with one path difference: `geist` ships the file but its `exports` map does not list it, so the style sheet reaches it as `../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2` instead of through the package name
- [x] 5.27 RED+GREEN font stack and accessible-font toggle: `[data-font="accessible"]` switches to Atkinson, Latin pixel face falls back to Unifont for non-Latin glyphs (spec "Non-Latin title", "Accessible font"); text size rule T-B (G1 round 2): pure `textSize(N, areaHeight)` gives font-size (1000 / 38) x k device px with k = max(1, floor(9.5N / 19)), capped so the 19k cap height fits the text area, and Atkinson sized to the same cap height; Vitest asserts the attribute, the computed stack and k at scales 1 to 4. Done: `features/window/textSize.ts` (`textSize`, `trackTextSize` setting `--text-k`, `--text-cap`, `--text-size`), `:root[data-font="accessible"]` in `base.css` sizes Atkinson from the cap height (cap ratio 0.668 against Geist Pixel 0.722, both from the fonts' OS/2 tables)
- [x] 5.28 RED+GREEN `ui/src/features/window/`: `TopBarContainer` (`windowApi` minimize and close through `@tauri-apps/api/window`, pin toggle via `preferencesApi`) and `TopBarView` (`data-tauri-drag-region` on the bar only; in order the settings (gear) button with `aria-expanded`, the `aria-pressed` pin, minimize and close; no other buttons; Tab/Enter/Space); neutral in-palette CSS stand-ins, not sprites (unapproved sheets cannot be integrated yet); `App.tsx` mounts it and the drag region moves off `<main>`; existing App tests unchanged. Done with a settings button that toggles `aria-expanded` and closes on Escape with focus returned; the panel itself is mounted in 5.49, so nothing renders under it yet
- [x] 5.29 Palette base CSS in `ui/src/styles/base.css` (`mist` on `ink`, contrast pairs per brief) and a Vitest contrast check of the token pairs against the spec "Contrast" scenario. Done; the placeholder semantic tokens (background, surface, text, text-muted, border, accent, focus) now point at palette tones so existing screens keep an allowed text pair

### 5b-3: Generators, rotsprite, cover URL (PR 5b-3, ~1,100 lines)

- [x] 5.30 RED+GREEN `AlbumSidesView.image_url: Option<String>` from the `albums` row in `src-tauri/src/commands/shelf.rs`: DTO test (present and absent), ts-rs binding regenerated, `ui/src/ipc/` fixtures updated
- [x] 5.31 RED+GREEN generators `ui/scripts/art/sheets/{lid,strobe,sheen,label-ring,flip}.mjs`: palette and determinism-hash tests per sheet, frame counts per the sprite inventory
- [x] 5.32 RED+GREEN generators `sheets/{keys,titlebar,icons,display-frame,bevel}.mjs` (bevel as 9-slice for `border-image`): palette and determinism-hash tests
- [x] 5.33 RED+GREEN `ui/scripts/art/rotsprite.mjs`: scale2x x3, nearest rotate, downsample, snap; output frames are in-palette and the 12 groove angles plus runout/rest are distinct
- [x] 5.34 Tonearm and target-light pipeline (done in PR 5b-3b; the rotsprite arm (`arm-down`, `arm-up`) was rejected at G2 round 1 and is replaced by tasks 5.34a-5.34l below, which keep this entry as the record; the `target-light` draft stays and feeds G2 sub-task 5.36j; the drafts are generated in `design/art/generated/` from the maintainer-approved masters in `design/art/retouched/`, with no retouch copy or `base.sha256` until the maintainer exports one): AI reference to `quantize` to a draft in `design/art/retouched/` (master), `rotsprite` produces the 13-frame `arm-down` and 14-frame `arm-up` drafts, `target-light` draft (2 frames); drafts committed with `base.sha256`
- [x] 5.34a RED+GREEN (G2 round 1, PR 5b-3c-1) `ui/scripts/art/tonearm.mjs` parts and `sample(s, n)`: counterweight, stem, pivot cap with its `ink` screw, yoke bar at -38 degrees, J-shaped tube (radius 2.6, centre line per the design), knurled collar, headshell at 24 degrees (three holes r 1.55, two `sage` screws, finger-lift wire) and the stylus; each part returns its material; cylinder shading from the fixed light L = normalise(-0.55, -0.60, 0.58) (`mist` above 0.66, `sage` above 0.30, else `shade`), flat parts `shade` with a lit `sage` edge. Tests: tone thresholds at known offsets, part boundaries, stylus at 0.75 of the headshell half-length, `sample` determinism. Reference: `design/art/reference/tonearm/proc-v2/proc.mjs` (read-only) Done in `tonearm.mjs` (tests in `tonearm.geometry.test.ts`): the pivot cap lies over the yoke so its ink screw shows, and the through-holes are drawn `ink`.
- [x] 5.34b RED+GREEN per-pose renderer in `ui/scripts/art/tonearm.mjs`: inverse rotation of every pixel centre into arm coordinates, union of the parts, a continuous 1 px `ink` outline (every empty pixel 4-adjacent to the union), anchor on the pivot pixel, then `halftone.mjs` on the rendered frame. Tests at several angles: tube body at least 5 px wide plus outline, every empty 4-neighbour of the arm is `ink` (outline continuity), identical anchor, four tones only, light stays upper-left while the arm turns, byte-identical output (hash) Done: `armCells`, `armCanvas`, `renderArm`; the knurl is laid on the frame lattice in `armCanvas`.
- [x] 5.34c RED+GREEN poses and frame in `ui/scripts/art/tonearm.mjs`: `angleForRadius` by bisection on the stylus distance to the spindle (P (168.5, 84), S (78.5, 132.5)); 12 grooves for radii 58 to 26 in equal steps, runout at r 22, rest = smallest turn away from the record in 0.5 degree steps that keeps every headshell pixel at x >= 150, m swing poses between rest and the lead-in at most 5 degrees apart; pose order grooves 0-11, runout 12, rest 13, swing 14 onward; frame = swept bounds of all poses plus outline, parity matched to `armPivot`. Tests: stylus within 0.5 px of the target radius for each groove and the runout, rest rule (and the previous 0.5 degree step violates it), swing spacing, frame holds every pose, pinned angles replace the 5.34 values Done: `stylusAngle`, `armPoses`, `poseFrame`. The pivot and spindle are the layout pixel centres (P = armPivot, S = spindle, as offsets), not (168.5, 84): m = 4 swing poses (the "m about 7" estimate was loose; the prototype also gives 4), rest -9, frame 101 x 125, anchor (82, 23).
- [x] 5.34d RED+GREEN `design/art/layout.json` and `ui/scripts/art/layout.mjs`: new `cueLever` rect (start `{x: 179, y: 90, w: 11, h: 16}`) and `targetLight` moved beside the headshell (start `{x: 178, y: 178, w: 8, h: 12}`); `validateLayout` rejects a missing `cueLever`, a target light closer than 2 px to any pixel of the rest and swing poses including outline and the 3 px shadow, a cue lever closer than 1 px to the arm (not its shadow) at rest, and either one outside the chassis or closer than 3 px to the platter or the bay; adjust the starting rects until the rules pass Done: the starting rects satisfy the rules unchanged.
- [x] 5.34e RED+GREEN `ui/scripts/art/sheets/chassis.mjs`: remove the base plate, ring and cap, draw the target-light well at the new `targetLight` rect; pinned hash and `design/art/generated/chassis.png` updated. Lands in the same commit as 5.34d because `art:check` regenerates `chassis` from `layout.json`. The `chassis` draft was never approved, so `review.json` is untouched. End of PR 5b-3c-1 (geometry, poses, layout) Done: `chassis.png` regenerated, hash pinned.
- [x] 5.34f RED+GREEN `ui/scripts/art/sheets/arm.mjs` registered in `sheets/index.mjs` (PR 5b-3c-2): 14 + m frames in the 5.34c order, one frame size and anchor, no shadow; hash and `design/art/generated/arm.png` pinned; `arm-down` and `arm-up` stay registered until 5.34k so the mockups stay green
- [x] 5.34g RED+GREEN `ui/scripts/art/sheets/arm-shadow.mjs`: derived from the winning `arm` sheet (retouched wins over generated), 2 x (14 + m) frames, each pose as an `ink` silhouette plus outline, solid first then checker (`ink` where (x + y) is even); tests: silhouette matches `arm` plus outline, same frame size and anchor, checker parity in device coordinates after a (k, k) shift, a retouched `arm` fixture changes the shadow, determinism
- [x] 5.34h RED+GREEN `ui/scripts/art/sheets/arm-base.mjs` (`armBase` layer, 42 x 42): dark disc r about 19.5 with a `shade` ring, light inner plate r about 12.5 lit upper left, silver L-shaped arm lock upper right, knurled anti-skating dial (r about 4) on the right of the rim, lift platform below the arm; tests: four tones, plate centred on the pivot, hash
- [x] 5.34i RED+GREEN `ui/scripts/art/sheets/cue-lever.mjs` (`cueLever` layer, 2 frames): at least 2 px thick plus outline, a light knob at the tip, out of the lower-right rim; down lies along the rim, up stands clear of it; tests: two distinct frames, thickness, the up tip lies further from the rim, four tones, hash
- [x] 5.34j RED+GREEN `ui/scripts/art/mockup.mjs` and its tests: mockups 05-08 show `arm-base`, `cue-lever`, `arm-shadow`, `arm` and the target light per state with the arm tuple: cued = rest, shadow 3, lever up, light on; playing = groove 5 of 12, shadow 1, lever down, light off; needle up = current groove, shadow 3, lever up, light on; runout = runout pose, shadow 1, lever down, light off; no use of `arm-down` or `arm-up`
- [x] 5.34k Retire the rotsprite arm: remove `arm-down` and `arm-up` from `ui/scripts/art/sheets/index.mjs`, delete `sheets/arm-down.mjs`, `sheets/arm-up.mjs`, their tests, `design/art/generated/arm-down.png`, `design/art/generated/arm-up.png`, `design/art/retouched/arm-master.png` and the master readers in `tonearm.mjs`; `rotsprite.mjs` stays in the toolbox. Acceptance: `art:check` ok and `art:build` reports 18 pending, 0 approved, 0 stale
- [x] 5.34l Bookkeeping: `design/art/README.md` (sheet list, the arm retouch loop and the extra `arm-shadow` approval after each `arm` retouch, the lever and light rects), `apply-progress.md` (slice 5b-3c with the tuned part values and pinned angles); `design.md` only if tuning changed the numbers in "Arm parts"
- [x] 5.35 RED+GREEN `art:build` reports per-sheet status (approved, pending, stale) and `art:check` stays green with unapproved sheets kept out of `ui/src/assets/sprites/`; update `design/art/README.md`
- [ ] 5.36 **USER, BLOCKING (gate G2)**: retouch and approve each sheet in Pixelorama or Aseprite (open at 3x, save the source in `design/art/source/`, export the PNG to `design/art/retouched/`, run `art:mockup` for context, then `pnpm -C ui art:approve <sheet>`). Only the user runs `art:approve`. Unapproved art blocks 5b-4 integration. May start per sheet as soon as its draft exists (chassis and record after 5b-1; the arm sheets after 5.34k). G2 round 1 amendment: 18 sheets now. `arm-shadow` is derived from the winning `arm`, so approve `arm` first and re-approve `arm-shadow` after every `arm` retouch; the `chassis` draft changed (5.34e) and must be approved in its new form. The sub-task letters of the unchanged sheets are kept, so `arm-base`, `cue-lever` and `rings` (missing from the first list) are added at the end
  - [ ] 5.36a `chassis`
  - [ ] 5.36b `lid`
  - [ ] 5.36c `record`
  - [ ] 5.36d `strobe`
  - [ ] 5.36e `sheen`
  - [ ] 5.36f `label-ring`
  - [ ] 5.36g `flip`
  - [ ] 5.36h `arm` (14 + m frames, no shadow; retouching it makes `arm-shadow` stale)
  - [ ] 5.36i `arm-shadow` (2 x (14 + m) frames, derived from the winning `arm`; re-approve after each `arm` retouch)
  - [ ] 5.36j `target-light`
  - [ ] 5.36k `keys`
  - [ ] 5.36l `titlebar`
  - [ ] 5.36m `icons`
  - [ ] 5.36n `display-frame`
  - [ ] 5.36o `bevel`
  - [ ] 5.36p `arm-base` (42 x 42, static)
  - [ ] 5.36q `cue-lever` (2 frames: down, up)
  - [ ] 5.36r `rings` (33 frames; left out of the first list by mistake, pending since 5b-1b)

### 5b-4: Scene and motion (PR 5b-4, ~1,400 lines, plus ~250 for the arm tuple and the swing, drop and lift sequences added at G2 round 1; starts when 5.36 is complete)

- [ ] 5.37 Precondition: `art:build` integrates all 18 approved sheets (chassis, lid, record, rings, strobe, sheen, label-ring, flip, arm, arm-shadow, arm-base, cue-lever, target-light, keys, titlebar, icons, display-frame, bevel; `arm-shadow` approved against the final `arm`) into `ui/src/assets/sprites/` with `manifest.json`; `pnpm -C ui art:check` is green (binary commit, excluded from the budget)
- [ ] 5.38 RED+GREEN `ui/src/features/turntable/motion/spin.ts`: linear ramp to 33⅓ rpm in 0.7 s, down in 0.9 s, `phase += speed * dt`, target speed 1 only in `playing`
- [ ] 5.39 RED+GREEN `motion/frames.ts`: strobe and sheen index from phase (at most 10 fps at full speed), the arm is a tuple `{pose, shadow, lever, light}` (G2 round 1): `playing` = groove pose round(progress * 11) of the 12 grooves, shadow 1, lever down, light off; `runout` = runout pose, shadow 1, lever down, light off; `needle_up` = the current groove pose, shadow 3, lever up, light on; `cued` = rest pose, shadow 3, lever up, light on; shadow k selects the `arm-shadow` frame (solid for 1, checker for 2 and 3) and its (k, k) offset; label angle = phase * 360; clamping
- [ ] 5.40 RED+GREEN `motion/transitions.ts`: `transitionFor(prev, next)` gives `load | eject | drop | lift | flip | null` from successive snapshots; 12 fps sequences. Arm sequences (G2 round 1): any change of resting pose (cued to a groove, needle up to rest after a new choice, runout to rest) is a lifted swing (shadow 3, lever up) whose angle follows a smoothstep, each frame showing the nearest pose and holding it until the eased angle reaches the next, at most 8 frames; `drop` = lifted swing to the groove, then 3 frames with the lever going down, the shadow 3 to 2 to 1 and the light off (at most 11 frames); `lift` = the reverse in place (shadow 1 to 2 to 3, lever up, light on); tests: frame counts, the held pose when the eased angle has not moved on, the shadow order, the light changing only with the lever; reduced motion gives the final tuple at once
- [ ] 5.41 RED+GREEN `motion/useMotion.ts`: one rAF loop with an injected scheduler `{now, request, cancel}`, running only while something moves, writes to refs (no per-frame re-render), progress from `estimatePosition`; reduced motion (`matchMedia`) renders final frames, no loop, label still; the store is untouched
- [ ] 5.42 RED+GREEN `SceneView` layers back to front per the design (chassis, bay, record, rings (5.42e), sheen, strobe, derived centre label (5.42d, from `image_url`), label ring, arm base, cue lever, arm shadow, arm, target light, keys, display frame), positioned in `--px` from `layout.json`, all `aria-hidden` with no focusables; the target light changes only on a state change
- [ ] 5.42a RED+GREEN `features/turntable/label/palette.ts`, `extractPalette(rgba, width, height)`: downsample, median-cut quantize in OKLab weighted by area, merge perceptually close colours, return the dominant plus up to two contrasting colours (max 3) and a near-monochrome flag; synthetic images: a two-colour cover, a gradient, a near-monochrome cover (flagged, selects mono); the same pixels always give the same palette
- [ ] 5.42b RED+GREEN `label/seed.ts`: `hashSeed(albumId)` (FNV-1a) and `mulberry32(seed)`; the same id gives the same sequence, different ids give different sequences
- [ ] 5.42c RED+GREEN `label/archetypes.ts` and `labelFor(albumId, palette)`: ten pure archetypes (split, rings, rim, rays (five), stripes (three vertical), quadrants, halftone, band, mono (one colour with a fine darker line, chosen for near-monochrome covers) and lines (lower-half stripes thickening toward the rim), as approved by the maintainer in design/art/mockup/label-archetypes-draft-2.png; no side letter or other text) returning shapes in a unit disc, chosen and coloured from the seed only; tests: the same id and palette give deeply equal labels (two separate calls), 200 distinct ids reach all ten archetypes with none above 25% (mono only for near-monochrome palettes), every colour used belongs to the palette, every shape stays inside the disc
- [ ] 5.42d RED+GREEN `CenterLabel` (inline SVG, vector so the edges stay crisp while it rotates): loads the cover with `crossOrigin="anonymous"` into an offscreen canvas, caches the palette per album id, renders `labelFor`; falls back to a plain `shade` label while the palette loads or if the cover cannot be read; first check (one minute) that the Spotify image CDN sends CORS headers and record it in `apply-progress.md`; if it does not, replace the canvas read with a Rust command that returns the palette (amend this task)
- [ ] 5.42e RED+GREEN `motion/rings.ts`, `ringRadii(trackDurationsMs)`: one radius per track boundary in 26 to 58 following the cumulative time fraction, at least 2 px apart, none for a single track, three for four tracks; `RingsLayer` stacks one `rings` frame per radius over the record; tests with 1, 2, 4 and 20 tracks
- [ ] 5.43 RED+GREEN turntable screen: `TurntableContainer` feeds `SceneView` and `useMotion`; spec scenarios Playing, Paused, Runout, Reduced motion (each asserts the arm tuple of its state); all existing turntable view and container tests unchanged
- [ ] 5.44 Replace the top-bar stand-ins from 5.28 with the approved `titlebar` sprites; tests unchanged

### 5b-5: Composition, restyle, marquee, CRT (PR 5b-5, ~1,600 lines; split 5b-5a / 5b-5b at 5.52 if over budget)

- [ ] 5.45 RED+GREEN components in `ui/src/components/`: `PixelButton` (bevel 9-slice), `Panel`, `Display`, `FocusRing` (2-art-px `mist`/`ink` box shadow); no IPC imports (lint)
- [ ] 5.46 `App.tsx` becomes the `Device` frame (top bar, scene, display panel); restyle auth, shelf, sleeve, history and turntable views via the atoms and feature `.css`, keeping headings, roles, labels and copy (existing tests stay green); long lists scroll inside panels with pixel scrollbars
- [ ] 5.46a RED+GREEN `SleeveBack` (G1 round 1): the sleeve in the bay is a button (name "Open the back of the sleeve"); pressing it opens an overlay (`role="dialog"`) with the sides grouped by disc and their tracks (the existing `SideChooser` and `GrooveList` content moves here); focus moves inside, Tab stays inside, Escape or Close returns focus to the bay button; choosing a side or track follows today's rules (unconfirmed when cued or at runout, confirmation gesture mid-side with the needle up) and returns the sleeve to the bay; the existing chooser and confirmation tests keep passing against the new location
- [ ] 5.46b RED+GREEN pull-out motion: pure `sleeveSteps(from, to)` (whole-pixel grow steps, then the horizontal turn, then the back; reversed on close) driven by `useMotion` at 12 fps; reduced motion jumps to the final frame; tests: steps are whole pixels and ordered grow, turn, show; close is the reverse; reduced motion renders no intermediate step
- [ ] 5.46c RED+GREEN the display keeps only the title (marquee), time and notices: remove the track lists from the display views; the vocabulary check still passes; tests assert no track list inside the display in Cued, NeedleUp, Playing and Runout
- [ ] 5.47 RED+GREEN "History" key on the shelf in `ui/src/features/shelf/` and `App.tsx`: swaps the collection for the history in the same area, not offered while a record is on the platter, a way back to the shelf; Vitest keyboard tests (spec "Listening history access")
- [ ] 5.47a RED+GREEN `CrateView` (G1 round 1), the shelf when no record is loaded: one large cover at a time, previous and next keys (arrow keys, Home, End), a live region announcing "Album 3 of 24: title, artist", a "Put on the turntable" action on the current album; the flip is a whole-pixel slide, instant under reduced motion; the shelf states (empty, populated, stale, logged out) and the stale notice keep working; keyboard tests
- [ ] 5.48 Screen states from brief section 6 (empty, populated, stale, logged out, faults, runout) in the restyled views; update the vocabulary check to still cover the new copy
- [ ] 5.49 Settings panel (G1 round 2): the settings button opens a panel over the display holding the accessible-font and CRT toggles, wired through `preferencesStore`; Vitest: the panel opens and closes from the button (`aria-expanded`), Escape closes it and focus returns to the button, toggles persist via `preferencesApi`, keyboard operable (spec "Settings panel")
- [ ] 5.50 RED+GREEN integer scaling checks in the UI: `--px` follows `innerWidth` at N = 1..4; layout uses `layout.json` only (no hard-coded sizes)
- [ ] 5.51 Pre-split checkpoint: count authored lines; if above ~1,700, close 5b-5a here (tasks 5.45-5.50) and open 5b-5b for 5.52-5.55 (each commit green alone)
- [ ] 5.52 RED+GREEN `Marquee` atom: scrolls only when injected `measure()` reports overflow, 1 art px per step at 20 steps/s, 1.5 s pause at each pass start, pause button; container name is the full title, moving copies `aria-hidden`; Vitest fake timers (spec "Fits", "Overflow")
- [ ] 5.53 RED+GREEN marquee reduced motion: ellipsis, full title in an `ink`-on-`mist` panel on focus and hover; use `Marquee` for track and album titles on the display
- [ ] 5.54 RED+GREEN CRT layer (V4, G1 round 2): one `ink` scanline on the last device row (y % N == N - 1) of every other art row (row % 2 == 0 within the display) of the display background, one line every four art rows at 1x; static; between the display background and text, with text directly on the lines; on by default; display panel only; tests: on by default, no lines when `data-crt` is off, z-order below text, the period rule at scales 1 to 4 (including 1x), reduced motion stays static
- [ ] 5.55 Update `apply-progress.md` and `design/art/README.md`; run the full CI set (`cargo fmt/clippy/test`, `pnpm -C ui test`, `tokens:check`, `art:check`)
- [ ] 5.56 **USER, BLOCKING (gate G3)**: live check with the user present: 100/125/150% scaling and a monitor change (whole-pixel mapping, four tones outside covers and text), motion with reduced motion on and off, always-on-top, accessible font and CRT survive a restart, transparent and opaque builds, keyboard-only pass, vocabulary check; record the outcome in `apply-progress.md`
- [ ] 5.57 Close slice 5b: tick 5.6, update the forecast with landed line counts per PR, archive readiness note
