# Tasks: Elepé v1 Foundation (M1)

## Review Workload Forecast

Re-planned after slice 4a. Estimates keep running about 2x low (slice 1: ~700 planned, ~2,470 landed; slice 3: ~1,100 planned, ~4,340 landed; slice 4a: ~900 planned, ~3,230 landed, 65% of it tests), so the remaining figures below are recalibrated. The budget is counted on **authored lines only**.

| Field | Value |
|-------|-------|
| Review budget | 1,800 authored changed lines per PR (raised from 800 → 1,200 → 1,800 by the maintainer: tests weigh about as much as the code they cover) |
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
| Estimated remaining | ~1,200 authored lines in 1 PR (5b, gated on the design brief) |
| 1,800-line budget risk | Medium-High (4b, 4e-1 and 5a sit near the budget; expect to split at a commit boundary) |
| Chained PRs recommended | Yes |
| Suggested split | PR1 → PR2a → PR2b → PR2c → PR3a → PR3b → PR3c → PR4a → PR4b → PR4c → PR4e-1 → PR4e-2 → PR5a → PR5b |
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
| 5b | Retro window from the design brief (gated) | PR 5b | `pnpm -C ui test` + tauri-driver smoke | styling, assets |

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
- [ ] 5.6 Retro window, pixel art, motion from the brief; user review required
