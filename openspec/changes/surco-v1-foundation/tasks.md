# Tasks: Surco v1 Foundation (M1)

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 4,000-5,000 (S1 ~700, S2 ~900, S3 ~700, S4 ~1,200, S5 ~900) |
| 800-line budget risk | High (S4, S5 may exceed) |
| Chained PRs recommended | Yes |
| Suggested split | PR1 → PR2 → PR3 → PR4a → PR4b → PR5 |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No (resolved: 6 chained PRs, stacked-to-main; `size:exception` allowed for PR2/PR5 if slightly over 800 lines)
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | Scaffold, packing, ports | PR 1 | `cargo test -p surco-core` | window spike: `pnpm tauri dev` | whole scaffold |
| 2 | Auth + HTTP client | PR 2 | `cargo test -p surco-spotify` | wiremock suite | `crates/surco-spotify` |
| 3 | Store + shelf | PR 3 | `cargo test -p surco-store` | in-memory SQLite | `crates/surco-store`, shelf UI |
| 4a | Turntable state machine + clock | PR 4a | `cargo test -p surco-core turntable` | fake-clock tests | `surco-core` turntable modules |
| 4b | Playback adapter, driver, UI | PR 4b | `cargo test --workspace` | fake-clock driver test | playback adapter, runtime, turntable UI |
| 5 | History + window | PR 5 | `cargo test --workspace && pnpm -C ui test` | tauri-driver smoke | history, styling |

Visual work (retro look, pixel art, animation) is gated on the completed `design/brief/` and needs user review. Before the gate: structure only, neutral `--surco-*` styling.

## Slice 1: Scaffold + core

- [ ] 1.1 Create root `Cargo.toml` workspace, `crates/surco-core`, `src-tauri`, `ui/` (Vite+React+TS)
- [ ] 1.2 Add CI `.github/workflows/ci.yml` (fmt, clippy, test, vitest)
- [ ] 1.3 RED: `crates/surco-core/src/packing/tests.rs` for spec scenarios (two sides, even count, blank final side, oversized, balanced 10x4, empty)
- [ ] 1.4 GREEN: `model/`, `packing/` DP per design; `error.rs`
- [ ] 1.5 RED+GREEN: proptests (order, limit, even count, blank rule, DP = brute force n≤10)
- [ ] 1.6 Define `ports/` traits and `testing` fakes (feature `fakes`)
- [ ] 1.7 Spike: transparent + always-on-top flag in `src-tauri/tauri.conf.json`, opaque fallback
- [ ] 1.8 Add `ui/src/styles/tokens.css` generator from `design/tokens/tokens.json` (neutral placeholders)
- [ ] 1.9 Set `strict_tdd: true` and `test_command` in `openspec/config.yaml` once the scaffold builds

## Slice 2: Auth + Spotify client

- [ ] 2.1 RED: PKCE, state mismatch, denial, missing client ID, revoked refresh, logout (wiremock) in `crates/surco-spotify/tests/auth.rs`
- [ ] 2.2 GREEN: `auth/` (pkce, loopback, token_store), keyring `surco`
- [ ] 2.3 RED: limiter tests (bucket, `Retry-After`, 401 refresh, quota fixture) in `tests/http.rs`
- [ ] 2.4 GREEN: `http/client.rs`, `http/limiter.rs`, log redaction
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

## Slice 4b: Turntable wiring (PR 4b)

- [ ] 4.4 `surco-spotify/src/playback.rs` (exact `uris`, no context), contract fixtures
- [ ] 4.5 `src-tauri/src/runtime/` driver + poller; runout pause test
- [ ] 4.6 Turntable commands and events
- [ ] 4.7 `ui/src/features/turntable/` containers + views; needle-lift confirm (keyboard accessible), structure only
- [ ] 4.8 Measure autoplay leak past `uris` (open question)

## Slice 5: History + window

- [ ] 5.1 RED+GREEN: recently-played poller, cursor, 50-cap, dedup in `surco-store/src/play_log.rs`, `listen_log.rs`
- [ ] 5.2 RED+GREEN: heard-in-full (every track of every side, no skips)
- [ ] 5.3 `history_recent`, `history_albums` commands; `ui/src/features/history/`
- [ ] 5.4 Vitest vocabulary check ("playlist"); `tauri-driver` smoke tests (idle launch, shelf)
- [ ] 5.5 GATE: confirm `design/brief/` complete; ask user to review
- [ ] 5.6 Retro window, pixel art, motion from the brief; user review required
