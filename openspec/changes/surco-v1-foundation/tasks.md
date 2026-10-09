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
| Estimated remaining | ~3,000 authored lines across 2 PRs (5a ~1,800, 5b ~1,200) |
| 1,800-line budget risk | Medium-High (4b and 5a sit at the budget; expect to split at a commit boundary) |
| Chained PRs recommended | Yes |
| Suggested split | PR1 → PR2a → PR2b → PR2c → PR3a → PR3b → PR3c → PR4a → PR4b → PR4c → PR5a → PR5b |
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
| 5a | History logging and heard-in-full | PR 5a | `cargo test --workspace && pnpm -C ui test` | history modules/UI |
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

## Slice 5a: History (PR 5a)

- [ ] 5.1 RED+GREEN: recently-played poller, cursor, 50-cap, dedup in `elepe-store/src/play_log.rs`, `listen_log.rs`
- [ ] 5.2 RED+GREEN: heard-in-full (every track of every side, no skips)
- [ ] 5.3 `history_recent`, `history_albums` commands; `ui/src/features/history/`
- [ ] 5.4 Vitest vocabulary check ("playlist"); `tauri-driver` smoke tests (idle launch, shelf)

## Slice 5b: Retro window (PR 5b, gated on the design brief)

- [ ] 5.5 GATE: confirm `design/brief/` complete; ask user to review
- [ ] 5.6 Retro window, pixel art, motion from the brief; user review required
