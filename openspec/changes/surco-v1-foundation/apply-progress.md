# Apply Progress: surco-v1-foundation

## Slice 1: Scaffold + core (PR 1 of 6) - COMPLETE (9/9)

Mode: Strict TDD ordering followed per task (config switched on by task 1.9, once the scaffold built).
Branch: `feat/m1-scaffold-core`. Chain strategy: stacked-to-main.

### Completed tasks

- [x] 1.1 Workspace, `surco-core`, `src-tauri`, `ui/`
- [x] 1.2 CI workflow
- [x] 1.3 RED packing tests
- [x] 1.4 GREEN model, packing, error
- [x] 1.5 proptests with exhaustive oracle
- [x] 1.6 ports and fakes
- [x] 1.7 window spike
- [x] 1.8 tokens generator
- [x] 1.9 strict TDD config

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 1.3/1.4 packing | 14 example tests written against a stub: 13 failed, 2 passed (empty + determinism passed vacuously) | real DP: 14/14 pass | split `partition.rs` from `mod.rs`; clippy pedantic clean |
| 1.5 properties | oracle written independently (bitmask enumeration of all cuts) | 4 properties x 512 cases pass first run | none needed |
| 1.6 ports/fakes | fake behaviour tests in `testing/tests.rs` | 10/10 pass | `sort_by_key` per clippy |
| 1.7 shell config | 5 config tests (frameless, transparent default, opaque fallback, CSP, capabilities) | pass | none |
| 1.8 tokens | `matches the committed tokens.css` failed (file missing) | `pnpm tokens` generated it, 5/5 vitest pass | `@vitest-environment node` for fs test |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p surco-core`: 28 passed, 0 failed |
| Full command | `cargo test --workspace && pnpm -C ui test`: Rust 28 (core) + 5 (shell config), Vitest 5 passed |
| Runtime harness | Built `surco.exe` and ran it against `pnpm dev`: window opened titled "Surco", responding, frameless (screenshot verified), always-on-top (`WS_EX_TOPMOST` set). Transparency flag accepted; visible transparency not testable until the UI background is transparent |
| Rollback boundary | Whole scaffold: revert the slice-1 commits. `surco-core` can be reverted alone from `crates/surco-core` |

### Deviations from spec/design (decisions needed)

1. **Balanced split objective**: `design.md` says minimise sum of squared side durations; `side-packing/spec.md` says minimise the longest side. Implemented the design (the spec scenarios pass under both). For two sides the objectives coincide; they can differ for 4+ sides. Recommend aligning the spec wording to the design before verify.
2. **`ZeroDuration` error dropped**: design lists `DomainError::ZeroDuration`, but the spec says packing MUST NOT fail on zero-duration tracks. Zero-duration tracks are accepted. `EmptyAlbum` is also not an error (spec: empty list yields no sides).
3. `DomainError` currently holds only `InvalidSideLimit` (zero limit rejected by `PackingPolicy::new`); `InvalidTransition` arrives with the state machine in slice 4a.
4. Blank side is modelled as `Side { blank: true, tracks: n..n }` (design wording).
5. Labels beyond `Z` (more than 13 discs) fall back to the replacement character.
6. Window flag is implemented as a Tauri merge config (`tauri.opaque.conf.json`) instead of a runtime flag.
7. CI excludes the `surco` Tauri package from the generic Rust job and checks it in a separate job (needs webkit libraries and the built UI). CI was not executed (no push, per instructions).
8. `ui/` ships only the idle shell, tokens and lint rule; the `ipc/`, `features/` and `components/` folders are created by later slices.
9. `cargo test --workspace` on a fresh clone needs `pnpm -C ui build` first, because `tauri::generate_context!` embeds `ui/dist` (documented in README).

## Slice 2a: Rate-limited Spotify HTTP client (PR 2a of 9) - COMPLETE (2/2)

Mode: Strict TDD. Branch: `feat/m1-spotify-http-client`. Chain strategy: stacked-to-main.

### Completed tasks

- [x] 2.3 RED: contract tests in `crates/surco-spotify/tests/http.rs` (bucket, `Retry-After`, 401 refresh, quota fixture) plus inline limiter and redaction tests
- [x] 2.4 GREEN: `http/client.rs`, `http/limiter.rs`, `http/redact.rs`, `http/api_error.rs`, `http/error.rs`, `http/token.rs`
- [x] CI (extra scope): Tauri shell job gated by `dorny/paths-filter`, rust-cache with `shared-key` and `save-if` main, apt package cache

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 2.3/2.4 HTTP client | `tests/http.rs` (20 tests) written first against a crate with no `http` module: `error[E0432]: unresolved import surco_spotify::http` (compile-level RED, no stub phase) | 20 integration + 21 unit tests passed on the first run after implementation | `cargo fmt`; replaced `assert!(body.is_empty())` per clippy `assert_is_empty`; no behaviour changes |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p surco-spotify`: 21 unit + 20 integration passed |
| Runtime harness | N/A: no runtime boundary; wiremock stands in for api.spotify.com. CI workflow change not executed (no push) but parsed as valid YAML |
| Rollback boundary | `crates/surco-spotify` (whole crate, nothing depends on it yet) and, separately, the `ci:` commit |

### Design notes and deviations

1. **`AccessTokenProvider` port lives in `surco-spotify`**, not in `surco-core`: tokens are an adapter-internal concept (design: "Token ownership"). Slice 2b implements it. `HttpError` converts into core `PortError`, so ports keep the domain vocabulary.
2. **`QUOTA_EXCEEDED` is provisional.** Detected from `error.reason` (Web API envelope) or `error` (accounts envelope) regardless of status; fixture is `quota_exceeded.provisional.json`. Open question in design.md stays open until a live capture exists.
3. **`max_wait` cap (30 s default)**: a `Retry-After` or limiter wait above it is returned as `RateLimited` instead of blocking the caller; the limiter is still blocked globally for the full delay. Not in the design text, added so a multi-hour `Retry-After` never freezes the UI.
4. **Redirects disabled** and request paths restricted to the API origin so a bearer token cannot travel to another host.
5. **Retry-After** is parsed as integer seconds only (what Spotify sends); HTTP-date values fall back to a 1 s default.
6. **Priority**: `Background` is the default; callers opt in to `Interactive`. 2 of 10 bucket tokens are reserved for interactive calls.
7. New dependencies: reqwest 0.13 (rustls), tokio, serde(_json), tracing, regex, fastrand, url; dev: wiremock, tracing-subscriber. `surco-core` is untouched and HTTP-free.
8. CI: the shell filter covers `src-tauri/**`, `ui/**`, root Cargo/pnpm manifests and the workflow. It must be extended with `crates/...` when `src-tauri` starts depending on workspace crates. Third-party actions added: `dorny/paths-filter@v3`, `awalsh128/cache-apt-pkgs-action@v1`.

### Remaining

Slices 2b to 5 (tasks 2.1, 2.2, 2.5 onward) not started.
