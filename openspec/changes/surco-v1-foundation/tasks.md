# Tasks: Surco v1 Foundation (M1)

## Review Workload Forecast

Re-planned after PR 1. Slice 1 was estimated at ~700 lines and landed at ~2,470 authored lines (about 3.5x), so the remaining estimates below are recalibrated and the budget is counted on **authored lines only**.

| Field | Value |
|-------|-------|
| Review budget | 1,800 authored changed lines per PR (raised from 800 → 1,200 → 1,800 by the maintainer: tests weigh about as much as the code they cover) |
| Excluded from the count | Generated files: `Cargo.lock`, `pnpm-lock.yaml`, recorded JSON API fixtures, generated `tokens.css`, binary assets |
| PR 1 | Merged scope: ~2,470 authored lines, accepted as `size:exception` (cohesive scaffold) |
| Estimated remaining | ~8,500 authored lines across 8 PRs (PR 2a ~800, 2b ~1,100, 3 ~1,100, 4a ~900, 4b ~1,000, 4c ~700, 5a ~1,000, 5b ~1,000) |
| 1,200-line budget risk | Low-Medium (largest slices sit at ~1,100) |
| Chained PRs recommended | Yes |
| Suggested split | PR1 → PR2a → PR2b → PR2c → PR3 → PR4a → PR4b → PR4c → PR5a → PR5b |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No (resolved: 10 chained PRs, stacked-to-main, 1,800 authored-line budget)
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Rollback boundary |
|------|------|-----------|----------------------|-------------------|
| 1 | Scaffold, packing, ports | PR 1 | `cargo test -p surco-core` | whole scaffold |
| 2a | Rate-limited Spotify HTTP client | PR 2a | `cargo test -p surco-spotify http` | `surco-spotify/src/http` |
| 2b | PKCE auth and keyring token store | PR 2b | `cargo test -p surco-spotify auth` | `surco-spotify/src/auth` |
| 2c | Auth IPC and auth UI | PR 2c | `cargo test --workspace && pnpm -C ui test` | auth IPC/UI |
| 3 | Store + shelf | PR 3 | `cargo test -p surco-store` | `crates/surco-store`, shelf UI |
| 4a | Turntable state machine + clock | PR 4a | `cargo test -p surco-core turntable` | `surco-core` turntable modules |
| 4b | Playback adapter, driver, poller | PR 4b | `cargo test --workspace` | playback adapter, runtime |
| 4c | Turntable commands and UI structure | PR 4c | `cargo test --workspace && pnpm -C ui test` | turntable IPC/UI |
| 5a | History logging and heard-in-full | PR 5a | `cargo test --workspace && pnpm -C ui test` | history modules/UI |
| 5b | Retro window from the design brief (gated) | PR 5b | `pnpm -C ui test` + tauri-driver smoke | styling, assets |

Visual work (retro look, pixel art, animation) is gated on the completed `design/brief/` and needs user review. Before the gate: structure only, neutral `--surco-*` styling.

## Slice 1: Scaffold + core

- [x] 1.1 Create root `Cargo.toml` workspace, `crates/surco-core`, `src-tauri`, `ui/` (Vite+React+TS)
- [x] 1.2 Add CI `.github/workflows/ci.yml` (fmt, clippy, test, vitest)
- [x] 1.3 RED: `crates/surco-core/src/packing/tests.rs` for spec scenarios (two sides, even count, blank final side, oversized, balanced 10x4, empty)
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

- [x] 2.1 RED: PKCE, state mismatch, denial, missing client ID, revoked refresh, logout (wiremock) in `crates/surco-spotify/tests/auth.rs`
- [x] 2.2 GREEN: `auth/` (pkce, loopback, token_store), keyring `surco`

## Slice 2c: Auth IPC and UI (PR 2c)

- [ ] 2.5 Auth IPC in `src-tauri/src/commands/auth.rs`; DTO serialization test (no secrets)
- [ ] 2.6 `ui/src/features/auth/` container + view (structure only), Vitest with IPC mocks

## Slice 3: Store + shelf

- [ ] 3.1 RED: migration 001, shelf sync/removal, idempotent plays in `crates/surco-store/tests/`
- [ ] 3.2 GREEN: `migrations/`, `db.rs`, `shelf_repo.rs`
- [ ] 3.3 RED+GREEN: `surco-spotify/src/library.rs` paging and 429 (fixtures)
- [ ] 3.4 `shelf_list`, `album_sides` commands; cached-first and stale state
- [ ] 3.5 `ui/src/features/shelf/` container + view (states: empty, populated, stale, logged out)

## Slice 4a: Turntable core (PR 4a)

- [ ] 4.1 RED: state machine tests (no autoplay, runout, flip, last side, lift, no device) in `turntable/tests.rs`
- [ ] 4.2 GREEN: `turntable/` handle + effects
- [ ] 4.3 RED+GREEN: clock and adaptive polling with fake `Clock`

## Slice 4b: Playback wiring (PR 4b)

- [ ] 4.4 `surco-spotify/src/playback.rs` (exact `uris`, no context), contract fixtures
- [ ] 4.5 `src-tauri/src/runtime/` driver + poller; runout pause test
- [ ] 4.8 Measure autoplay leak past `uris` (open question)

## Slice 4c: Turntable IPC and UI (PR 4c)

- [ ] 4.6 Turntable commands and events
- [ ] 4.7 `ui/src/features/turntable/` containers + views; needle-lift confirm (keyboard accessible), structure only

## Slice 5a: History (PR 5a)

- [ ] 5.1 RED+GREEN: recently-played poller, cursor, 50-cap, dedup in `surco-store/src/play_log.rs`, `listen_log.rs`
- [ ] 5.2 RED+GREEN: heard-in-full (every track of every side, no skips)
- [ ] 5.3 `history_recent`, `history_albums` commands; `ui/src/features/history/`
- [ ] 5.4 Vitest vocabulary check ("playlist"); `tauri-driver` smoke tests (idle launch, shelf)

## Slice 5b: Retro window (PR 5b, gated on the design brief)

- [ ] 5.5 GATE: confirm `design/brief/` complete; ask user to review
- [ ] 5.6 Retro window, pixel art, motion from the brief; user review required
