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

## Slice 2b, part 1: PKCE auth in `surco-spotify` (tasks 2.1, 2.2) - COMPLETE (2/4 of slice 2b)

Mode: Strict TDD. Branch: `feat/m1-spotify-auth`. Chain strategy: stacked-to-main.
Stopped after the Rust auth part because it alone is ~1,670 authored lines (over the 1,200 budget); tasks 2.5 (auth IPC) and 2.6 (auth UI) are NOT started and should become their own slice.

### Completed tasks

- [x] 2.1 RED: `crates/surco-spotify/tests/auth.rs` (18 tests: PKCE exchange, fresh verifier/state, state mismatch, denial then retry, missing client ID, timeout, taken port, concurrent login refused, restart refresh, rotation, refresh margin, revoked, transient failure, error-body redaction, logged-out status, logout, plug-in to `SpotifyHttp` 401 path, token Debug redaction)
- [x] 2.2 GREEN: `auth/{mod,pkce,loopback,token_store,error}.rs`; keyring service `surco`, account `spotify-refresh-token`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 2.1/2.2 auth flow | `tests/auth.rs` written first against a compiling stub (`login` always `Timeout`, `status` always `LoggedOut`, `access_token` always `LoggedOut`): 14 failed on assertions, 3 passed vacuously (timeout, empty-store status, Debug redaction) | 18/18 pass after implementation (first run) | `logout` made synchronous (clippy `unused_async`); `assert!(..is_empty())` rewritten per clippy; fmt |
| pkce (unit) | RFC 7636 Appendix B vector, uniqueness, URL shape, constant-time compare written with the module | 4/4 | none |
| loopback (unit) | 404 for other paths keeps waiting, port released after the callback, timeout | 4/4 | none |
| token_store (unit) | one contract (`exercise`) run against memory fake, keyring mock backend and, opt-in, the real Windows Credential Manager | 2 pass + 1 ignored (ran once with `--ignored`: pass) | none |
| config (unit) | env lookup, blank = unset, bad port | 3/3 | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p surco-spotify`: 35 unit (+1 ignored) + 18 auth + 18 http + 2 redaction passed |
| Flakiness | `tests/auth.rs` x12 and `auth` unit tests x12: 0 failures |
| Runtime harness | Real loopback sockets + wiremock accounts service; real OS credential store exercised with `cargo test -p surco-spotify --lib -- --ignored` (Windows Credential Manager round trip passed). Live Spotify login not exercised (needs a client ID) |
| Rollback boundary | `crates/surco-spotify/src/auth`, `tests/auth.rs`, the `pub mod auth` line and the new dependencies in `crates/surco-spotify/Cargo.toml` |

### Design notes and deviations

1. **Loopback port**: default is the fixed port `8898` (`DEFAULT_REDIRECT_PORT`), overridable with `SURCO_SPOTIFY_REDIRECT_PORT`; `0` asks the OS for a port. Fixed is the safe default because Spotify matches redirect URIs exactly and dynamic ports are unverified (design open question stays open until tried live). The user must register `http://127.0.0.1:8898/callback`.
2. **Client ID source**: environment variable only (`SURCO_SPOTIFY_CLIENT_ID`). The `config.toml` fallback in the design is deferred (no TOML dependency for one value).
3. **keyring 3.6.3, not 4.x**: v4 is a modular rewrite with separate store crates; 3.x has a stable, documented API. Features `windows-native`, `apple-native`, `linux-native` (kernel keyutils: no system libs needed in CI, but not persistent across reboots on Linux; the target platform is Windows).
4. **`SessionPort` is not implemented** by `SpotifyAuth`: the port cannot express denial, missing client ID or timeout, which the IPC layer must show. `SpotifyAuth` exposes `login`, `logout`, `status` with typed `AuthError`; the IPC layer maps them.
5. `status()` performs a refresh when a stored token exists and no access token is cached, so a revoked session reads as logged out and a network failure surfaces as an error instead of a false "logged in".
6. CSPRNG via `getrandom` (not `fastrand`), constant-time `state` comparison via `subtle`, S256 via `sha2` + `base64`.
7. Token endpoint calls build the form body by hand (no reqwest `form` feature). Provider errors keep only a sanitised OAuth `error` code; bodies and descriptions are dropped.
8. `BrowserOpener` is a trait in `surco-spotify`; the `tauri-plugin-opener` implementation arrives with the IPC task (2.5).
9. Stopped at the budget: see the note at the top of this section.

### Remaining (superseded by Slice 2c below)

Tasks 2.5 and 2.6 were delivered in slice 2c.

## Slice 2c: Auth IPC and UI (tasks 2.5, 2.6) - COMPLETE (2/2)

Mode: Strict TDD. Branch: `feat/m1-auth-ipc-ui`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 2,035 authored lines (see the size note below).

### Completed tasks

- [x] 2.5 Auth IPC: `src-tauri/src/commands/{auth,error}.rs` (`auth_status`, `auth_login`, `auth_logout`, `AuthSnapshot`, `IpcError`, `ErrorCode`), `auth_backend.rs` (`AuthBackend` trait, `SpotifyBackend`, `UnavailableBackend`), `browser.rs` (`SystemBrowser` over `tauri-plugin-opener`, http/https only), app-manifest command allowlist in `build.rs` plus capability permissions, ts-rs bindings in `ui/src/ipc/bindings/`
- [x] 2.6 Auth UI: `ui/src/features/auth/` (`authState.ts`, `authStore.ts`, `AuthContainer.tsx`, `AuthView.tsx`, `auth.css`), `ui/src/ipc/{client,errors}.ts`, mounted in `App.tsx`
- [x] Extra scope requested: `crates/surco-spotify/examples/login.rs` smoke tool (+ README section), `SpotifyAuth::session_expires_in`, CI path filter now includes `crates/**`

### Commits

1. `feat(spotify): expose the remaining lifetime of the access token`
2. `feat(spotify): add a real PKCE login smoke example and document the setup`
3. `ci: rebuild the Tauri shell when a workspace crate changes`
4. `feat(shell): add auth IPC commands with typed errors and no secrets in DTOs`
5. `feat(ui): add the Spotify session panel with a store, typed IPC client and states`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `session_expires_in` | stub returning `None`; 2 new tests in `tests/auth.rs` failed on assertions (`"a session after login"` error, `None != Some(0)`) | 20/20 auth tests pass | none |
| 2.5 IPC mapping and commands | tests written against stubs (`From<&AuthError>` always `Unexpected`, commands always `LoggedOut`, backend ctor `Err`): 17 failed on assertions, 11 passed (5 pre-existing config tests, 6 vacuous or stub-compatible) | 28/28 lib tests pass first run after implementation | `cargo fmt`; no behaviour changes |
| 2.5 capability allowlist | test written after the capability edit; negative check: removing `allow-auth-login` made `the_webview_may_call_exactly_the_auth_commands_besides_window_controls` fail (`["allow-auth-logout","allow-auth-status"]`), then restored | 30/30 lib tests pass | none |
| 2.6 pure state, errors, store | stubs (`stateFrom*` always `loading`, store inert, `toIpcError` empty message): 21 of 22 failed on assertions (the 1 pass was the initial-state test) | 27 pass | none |
| 2.6 view | stub view rendering `null`: 19/19 failed | 46 pass (incl. keyboard Tab/Enter/Space, focus move, vocabulary per state) | none |
| 2.6 container and App | stub container fixed on `loading`: 9 of 10 failed; `App.test` 3/3 failed before mounting the container | 57 UI tests pass | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p surco --lib`: 30 passed. `cargo test -p surco-spotify --test auth`: 20 passed. `pnpm -C ui test`: 7 files, 57 passed |
| Full command | `cargo test --workspace` (after `pnpm -C ui build`): core 28, shell 30, spotify 35 unit (+1 ignored) + auth 20 + http 18 + redaction 2, all passed; `pnpm -C ui test`: 57 passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo doc --workspace --exclude surco --no-deps --all-features` (and `-p surco`) with `-D warnings`, `pnpm -C ui lint`, `typecheck`, `tokens:check`: all clean |
| Flakiness | `pnpm -C ui test` x12, `cargo test -p surco --lib` x12, `cargo test -p surco-spotify --test auth` x12: 0 failures |
| Runtime harness | Ran the built `surco.exe` against `pnpm dev` and screenshotted the window: without `SURCO_SPOTIFY_CLIENT_ID` it shows "Spotify client ID needed"; with a client ID it shows "Connect to Spotify" (real IPC round trip through the command allowlist and the real credential store). A live Spotify login was not exercised (needs the user's client ID); the example binary was run only to its missing-client-ID and usage errors |
| Rollback boundary | UI: `ui/src/features/auth`, `ui/src/ipc`, the `AuthContainer` line in `App.tsx`. Shell: `src-tauri/src/{commands,auth_backend.rs,browser.rs}`, the handler/setup in `lib.rs`, the `build.rs` manifest, the capability permissions and the new `src-tauri` dependencies. Spotify: `examples/login.rs`, `session_expires_in`. CI filter commit is independent |

### Design notes and deviations

1. **Error codes are `SCREAMING_SNAKE_CASE`** (`LOGIN_DENIED`, `MISSING_CLIENT_ID`, ...) as in the design's `IpcError`. Auth status uses a `state` tag in snake case (`logged_out`, `logged_in`, `missing_client_id`) so the UI can show the missing client ID from `auth_status` without an error. `auth_login` also fails with `MISSING_CLIENT_ID` (the spec says login does not begin and names the setting).
2. **`IpcError.message` is fixed copy**, never the inner text of `AuthError`: a table test and a leak test (a marker in every string-carrying variant) prove no provider text, code or token can cross IPC.
3. **ts-rs bindings are committed** (`ui/src/ipc/bindings/`) and regenerated by `cargo test -p surco`; the tree stays clean after a run. CI does not yet fail on a stale binding (a `git diff --exit-code` step after the shell tests would).
4. **App-manifest command allowlist** (`build.rs`, `COMMANDS`) with explicit `allow-auth-*` permissions in `capabilities/default.json`. `src-tauri/permissions/autogenerated/` is generated by the build and gitignored. The opener plugin is used from Rust only; a test asserts no `opener:` permission reaches the webview.
5. **Browser opening** restricts to `http`/`https` URLs before calling the opener plugin.
6. **`UnavailableBackend`**: if the auth settings are unusable at start-up (for example a bad redirect port), the app still opens and every auth command reports the typed `INVALID_CONFIG` error instead of panicking.
7. **UI store** is a plain TypeScript store (`createAuthStore`) consumed through `useSyncExternalStore`, injected per container (tests pass a store or mock IPC). A feature-wide singleton or context arrives when a second feature needs the auth state (slice 3).
8. **`auth://changed`** is emitted after login and logout, but no UI listens yet (the shelf will).
9. **Retry copy**: a retryable error re-checks the session (`auth_status`), a denial retries the login. There is no cancel for a login waiting on the browser (the backend times out after 5 minutes); the connecting panel has no button.
10. New dev dependency `@testing-library/user-event` (keyboard tests) and `open` (dev-dependency of `surco-spotify`, only for the example). New shell dependencies: `tauri-plugin-opener`, `ts-rs`, `serde`, `async-trait`, `url`, `tracing` (the app installs no subscriber yet, so the one warn is not visible).
11. **`cargo doc --workspace` without `--all-features`** fails on a feature-gated intra-doc link in `surco-core` (pre-existing since slice 1); CI uses `--all-features` and passes.

### Size note

About 2,035 authored lines (additions + deletions, excluding `Cargo.lock`, `pnpm-lock.yaml` and generated bindings) against the 1,800 budget: roughly 1,050 are tests. The slice is cohesive (auth IPC plus the UI that consumes it plus the requested smoke tool) and was not trimmed to fit. Recommend `size:exception`, or splitting the smoke example + `session_expires_in` + README (about 140 authored lines) into their own PR if the reviewer prefers.

### Remaining

Slices 3 to 5 not started (slice 3 delivered below). The 2c follow-ups were closed in slice 3: the login session was exercised live and CI now fails on stale ts-rs bindings.

## Slice 3: Store + shelf (tasks 3.1 to 3.5) - COMPLETE (5/5)

Mode: Strict TDD. Branch: `feat/m1-store-shelf`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 4,340 authored lines (see the size note).

### Completed tasks

- [x] 3.1 RED: `crates/surco-store/tests/{migrations,shelf}.rs` (13 tests), `surco-core` `shelf::tests` (7)
- [x] 3.2 GREEN: `surco-store/src/{migrations/001_initial.sql,db.rs,shelf_repo.rs}`; `surco_core::shelf::sync_shelf`
- [x] 3.3 RED+GREEN: `surco-spotify/src/library.rs` + `tests/library.rs` (11) + fixtures; `examples/shelf.rs`
- [x] 3.4 `shelf_list`, `shelf_sync`, `album_sides` in `src-tauri/src/commands/shelf.rs`, `storage.rs`, allowlist + capability test, ts-rs bindings, CI step for stale bindings
- [x] 3.5 `ui/src/features/shelf/` (container, shelf view, sleeve view, store, state), `ipc/events.ts`, `auth://changed` wiring

### Commits

1. `feat(core): sync the shelf with the library and carry cover images on albums`
2. `feat(store): add the SQLite store with migration 001 and the shelf repository`
3. `chore: satisfy the clippy lints added in Rust 1.99`
4. `feat(spotify): read the saved albums with paging, 429 handling and defensive parsing`
5. `feat(shell): add shelf_list, shelf_sync and album_sides with a cached-first stale state`
6. `ci: fail when the committed ts-rs bindings are stale`
7. `feat(ui): add the shelf with cached-first states, sleeves and sides`
8. `docs(openspec): record slice 3 store and shelf progress and complete tasks 3.1 to 3.5`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| core `sync_shelf` | stub returning an empty report: 6 of 6 failed on assertions (the duplicate-album test was added with the implementation) | 7/7 | none |
| store migrations + repo | crate with an empty migration list: 13 of 13 failed (`NoMigrationsDefined`) | 13/13 first run | WAL pragma added for files; cascade assertion added to the history test |
| spotify library | stub returning `Unexpected`: 10 of 11 failed (the bad-cursor test passed vacuously) | 11/11 + 2 unit | cover test expectation corrected (500 px, not 640) |
| shell error mapping | stub mapping everything to `Unexpected`: 1 of 2 new tests failed (leak test vacuous until implemented) | 7/7 | none |
| shell shelf service | stub returning `LoggedOut`: 11 of 15 failed (3 logged-out cases vacuous) | 20/20 incl. 5 ts-rs exports | offline-sync test added after |
| shell storage | stub returning the unavailable shelf: 1 of 2 failed | 2/2 | none |
| capability allowlist | expected list extended first: failed | passes after capability + `build.rs` edit | none |
| ui ipc (codes, events) | 6 failed (4 codes, 2 event tests) | all pass | none |
| ui format + state | inert stubs: 16 of 17 failed | pass | none |
| ui store | inert store: 15 of 16 failed | 16/16 | none |
| ui views | views rendering `null`: 15 failed (vacuous: fresh-has-no-notice, 7 vocabulary) | 28/28 | `BodyProps` extracted; `ShelfAlbum` re-exported from `shelfState` (lint forbids IPC imports in views) |
| ui container + App | stub container: 7 of 7 failed; App shelf test failed before mounting | pass | tests unmount before `clearMocks` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p surco-store`: 13 passed. `cargo test -p surco-spotify --test library`: 11 passed. `cargo test -p surco --lib`: 55 passed. `cargo test -p surco-core`: 35 passed. `pnpm -C ui test`: 13 files, 128 passed |
| Full command | `pnpm -C ui build && cargo test --workspace`: all passed; `pnpm -C ui test`: 128 passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo doc` with `-D warnings` (workspace excluding the shell with `--all-features`, and `-p surco`), `pnpm -C ui lint`, `typecheck`, `tokens:check`: clean |
| Flakiness | store, library, shell lib and core suites x12 each, and `pnpm -C ui test` x12: 0 failures |
| Runtime harness | Live, read-only: `cargo run -p surco-spotify --example shelf` read the maintainer's library (30 albums) and printed side layouts (a 17-track, 93-minute album packed into 6 sides; short albums into 2). Then the built `surco.exe` ran against `pnpm dev` with the stored session: the shelf showed real sleeves with covers, and `surco.db` was created in the app data dir (removed afterwards). No personal data was committed |
| Rollback boundary | `crates/surco-store` (whole crate), `surco-spotify/src/library.rs` + `tests/library.rs` + fixtures + `examples/shelf.rs`, `surco-core/src/shelf.rs`, the `src-tauri` shelf commands/`storage.rs`, `ui/src/features/shelf` and `ui/src/ipc/events.ts`. The lint-fix and CI commits are independent |

### Design notes and deviations

1. **`LibraryPort::saved_albums` returns `Page<Album>`** (was `Page<AlbumSummary>`): the live check shows `/me/albums` returns tracks inline (up to 50), so a sync is one request per page instead of one per album. The adapter completes partial or missing track lists with `/albums/{id}/tracks`. `Album` gained `image_url`; `FakeLibrary::with_album` takes an `Album`.
2. **Schema differences from the design**: `albums.artists` is a JSON array (the port exchanges `Vec<String>`); `release_date`, `total_duration_ms` and `album_tracks.artist_display` are omitted (no model field uses them; add with migration 002 when needed). `saved_at` records when the album first reached the local shelf. History tables exist in 001 but are used from slice 5.
3. **Shelf order** is by artist then title (case-insensitive), a stable shelf-like order that needs no extra data.
4. **Stale** means "not confirmed against Spotify in this run": true after start-up, after a failed sync and while offline; false only after a successful sync.
5. **Logged out hides the cached shelf** (spec: login is requested). The cache is kept for the next login; logout does not clear it, and removed albums only leave on a sync.
6. **Offline start**: `status()` failing with a network error is treated as "session unknown": the cache shows stale; `shelf_sync` then reports `NETWORK` without any request.
7. **New IPC codes**: `RATE_LIMITED`, `QUOTA_EXCEEDED`, `NOT_FOUND`, `STORAGE`; `PortError` text never crosses IPC (leak test).
8. **Unusable database** does not stop the app: every shelf call reports `STORAGE`.
9. **Workspace MSRV raised to 1.95** because `rusqlite_migration` 2.6 requires it.
10. **Rust 1.99 lints** (`collapsible_if`, `duration_suboptimal_units`, `manual_is_multiple_of`) failed existing code; fixed in a separate commit with no behaviour change.
11. **CI**: new step after the shell tests: `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings` (intent-to-add so new binding files count). Not executed in CI (no push); drift detection was checked locally.
12. **Fixtures** have synthetic content in the shape of the live API (no real library data).
13. **Sleeve detail** (album sides) goes slightly beyond the listed UI states because it is the only consumer of `album_sides` and proves the slice end to end; turntable controls arrive in slice 4c.
14. `auth://changed` is now consumed: login loads the shelf, logout hides it and closes the sleeve; late answers are dropped by epoch counters in the store.

### Size note

About 4,340 authored lines (additions + deletions excluding `Cargo.lock`, JSON fixtures and generated bindings) against the 1,800 budget; roughly 55% are tests. By area: core 308, store 728, spotify 717, shell 1,094, UI 1,488. The slice was not trimmed. It splits cleanly at the shell boundary if the reviewer prefers: PR 3a (core, store, spotify adapter, about 1,750) and PR 3b (shell commands, CI step, UI, about 2,600); otherwise recommend `size:exception`.

### Remaining

Slice 4a delivered below; slices 4b to 5b not started. `QUOTA_EXCEEDED` fixture is still provisional.

## Slice 4a: Turntable core (tasks 4.1 to 4.3) - COMPLETE (3/3)

Mode: Strict TDD. Branch: `feat/m1-turntable-core`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 3,230 authored lines (see the size note). Everything is in `crates/surco-core` (pure, no I/O, no new dependencies).

### Completed tasks

- [x] 4.1 RED: state machine tests in `turntable/tests/{commands,observation,scenarios,properties}.rs` with a scripted `Device` and an in-memory `Rig` (a miniature driver) in `turntable/tests.rs`
- [x] 4.2 GREEN: `turntable/{machine,types,record}.rs` (`Turntable::handle` / `observe`, `State`, `Command`, `Observation`, `Effect`, `Fault`, `SideListen`, `Position`), new `DomainError` variants
- [x] 4.3 RED+GREEN: `turntable/{clock,layout}.rs` (`SideClock`, `poll_interval`, `read`, `SideLayout`) with the fake `Clock` and proptests

### Commits

1. `feat(core): add the side clock, adaptive polling and runout detection` (pure clock, polling, snapshot reading; CI set green on its own)
2. `feat(core): add the turntable state machine with effects and listen records` (CI set green on its own)
3. `docs(openspec): record slice 4a turntable core progress and complete tasks 4.1 to 4.3`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 4.3 clock, polling, runout reading, layout | 24 tests written against compiling stubs (`position_ms` always 0, `read` always `Paused`, `locate` always `None`): 22 failed on assertions, 2 passed vacuously (blank-side layout, constants) | 24/24 on the first run after implementation | `drift_ms` / `jumped_forward` / `Reading::side_ms` extracted when the machine needed them (31 clock and layout tests green after) |
| 4.3 clock proptests | written after the implementation as invariants (polling bounds and monotonicity, the clock never goes backwards, `correct` lands on the measurement, an off-side item is always a runout, the last track near its end is always a runout, mid-side playing never ends the side) | 6 properties x 256 cases pass | none |
| 4.1/4.2 machine | 47 tests written against a stub machine (`handle` returned `Ok(vec![])`, `observe` returned `[]`): 42 failed on assertions, 5 passed vacuously (fresh turntable is idle, eject from idle or cued is empty, snapshots are ignored when nothing plays, a reload starts clean, the random-ops property) | 78 turntable tests pass (47 machine, 31 clock and layout) after implementation; two scenario tests then forced `completed` to mean "ran to its end" independently of `skipped` | `Reading::side_ms()` helper; clippy pedantic fixes in the test helpers (an unused `absent` flag removed from the scripted device) |
| 4.1/4.2 machine proptests | the two full-listen properties failed against the stub (the RED stage even persisted a regression seed, deleted afterwards); the random-ops invariant property passed vacuously against the stub | 3 properties x 256 cases pass | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p surco-core turntable`: 78 passed, 0 failed (113 in the crate) |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `typecheck`, `cargo doc --workspace --exclude surco --no-deps --all-features` with `-D warnings`, and `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: clean on each of the two code commits |
| Flakiness | `cargo test -p surco-core turntable` x12 and `cargo test -p surco-core` x12: 0 failures |
| Runtime harness | N/A for the shell (no runtime boundary in this slice). The in-test `Rig` plays whole sides against a scripted device and the fake `Clock` (adaptive polls plus the forced check), which is the closest thing to the driver that slice 4b will write |
| Rollback boundary | `crates/surco-core/src/turntable/`, the `pub mod turntable` line in `lib.rs` and the new `DomainError` variants. The clock commit (`turntable/{clock,layout}.rs`) is separable from the state machine commit |

### Design notes and deviations

1. **Commit order**: the clock (task 4.3) landed before the state machine (4.1/4.2) so that each commit is self-consistent: runout can only be reached through snapshot reading.
2. **`Flip` on the last side puts the record back in its sleeve (`Idle`)** instead of the design's `Cued{A}`: the spec says no next side is offered on the last runout, and the request was "back to the sleeve". `has_next_side()` tells the UI whether to offer the flip. A blank final side is never a flip target.
3. **Settle window (not in the design)**: snapshots are ignored for 2 s after a `PlaySide`, because Spotify can keep reporting the previous item right after a play request, which would read as "item not on the side" and trigger a false runout.
4. **Resume is `PlaySide`**: the port has no resume, so resuming sends the side's URIs again at the lifted track and offset. A pause followed by a resume is not a skip.
5. **`completed` and `skipped` are independent facts** on `SideListen`: `completed` means the side ran to its end (within the 3 s drift tolerance), `skipped` means the needle jumped. "Heard in full" needs `completed && !skipped` on every playable side; `LogAlbumComplete` is emitted at the last playable side's runout.
6. **What counts as a skip**: a needle drop at a position other than where the needle was (`DropNeedle(Some(_))`, except cued at the very start), or a snapshot more than 3 s ahead of the local clock. Jumping backward is re-anchored, not flagged (design: "when it moves forward, flags a skip").
7. **Extra transitions the design did not spell out**: a pause made in Spotify before the last track lifts the needle (`NeedleUp`, no effect); a player that starts again during runout is paused again (idempotent `Pause`); a missing device or a fatal poll error (no device, Premium, session lost) lifts the needle and sets a `Fault`; a failed start rewinds to where the attempt began; transient poll errors (network, quota, unexpected) set a `Fault` but keep `Playing` until a good poll clears it.
8. **Rate limiting**: a `RateLimited` poll failure never changes state; `next_poll_delay` is stretched to the `retry_after` (10 s when the provider gives none). The one-hour `QUOTA_EXCEEDED` suspension from the design is left to the driver (4b), which owns timers.
9. **Time is an argument**: `handle(cmd, now)` and `observe(obs, now)` take a monotonic `Duration` (`Clock::monotonic`). For a poll, `now` is the response time minus half the round trip, so RTT correction stays in the driver.
10. **`DomainError` gained** `PlanMismatch`, `EmptyAlbum` (nothing playable on `Load`; packing itself still returns an empty plan), `UnknownSide`, `BlankSide`, `UnknownTrack` and `InvalidTransition { state, command }` (the variant the slice-1 note announced).
11. **`ScheduleTick`** carries the monotonic instant of the forced check (expected side end + 750 ms) and replaces any earlier tick; it is re-emitted on every corrected snapshot.
12. **Known gap for 5a**: `LogSide` has no timestamps (the history adapter stamps them with the `Clock` port), and an eject after a failed first start still logs an unfinished listen for a side that never played.
13. **Open question 4.8** (does Spotify autoplay past the `uris` list) is untouched; runout pauses either way.

### Size note

About 3,230 authored lines (all additions, no generated files) against the 1,800 budget: about 2,100 are tests (65%), about 1,130 are code and docs. By commit: clock + polling + layout about 900, state machine about 2,330. By file: machine 404, types 209, record 89, clock 201, layout 110, module docs 89, errors and lib 25; tests: helpers and scripted device 307, commands 407, observation 302, scenarios 288, machine properties 224, clock tests 298 + properties 136, layout 142. Nothing was trimmed. The two code commits are valid split points (each passes the full CI set); otherwise recommend `size:exception` for the cohesive state machine.

### Remaining (superseded by Slice 4b below)

Slices 4b to 5b not started (4b: `surco-spotify` playback adapter, driver and poller that execute these effects; 4c: turntable IPC and UI; 5a: history logging fed by `LogSide` and `LogAlbumComplete`; 5b: gated retro window).


## Slice 4b: Playback wiring (tasks 4.4, 4.5; 4.8 tooling) - 2 of 3 COMPLETE, 4.8 OPEN until the live run

Mode: Strict TDD. Branch: `feat/m1-playback-wiring`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 2,670 authored lines (see the size note).

### Completed tasks

- [x] 4.4 `surco-spotify/src/playback.rs`: `SpotifyPlayback` implementing `PlaybackPort`; wiremock contract tests in `tests/playback.rs` with synthetic fixtures
- [x] 4.5 `src-tauri/src/runtime/`: `driver()` returning a `DriverHandle` and a `DriverTask`, `RuntimeClock`, `TurntableView`, `Event`, `EventSink`, `observed_at`; tests in `runtime/tests/`
- [ ] 4.8 Autoplay leak measurement: the tool is delivered (`src-tauri/examples/side.rs`, README section "Turntable smoke test"); the measurement itself needs the live run with the maintainer

### Commits

1. `feat(spotify): add the Spotify Connect playback adapter`
2. `feat(shell): add the turntable driver with adaptive polling and runout pause`
3. `feat(shell): add the side example that measures the autoplay leak`
4. `docs(openspec): record slice 4b playback wiring progress and complete tasks 4.4 and 4.5`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 4.4 adapter | `tests/playback.rs` (14) and 4 unit tests written against a compiling stub (`play_side` and `pause` always `Ok`, `state` always `Ok(None)`, helpers returning empty values): 11 integration and 4 unit failed on assertions or on wiremock `expect(1)` verification; 3 integration passed vacuously (no content is no device, already paused is fine, mode-reset failure tolerated) | 14/14 integration and 4/4 unit after implementation. One test failed first on my own test design (one shared client for three calls: a 429 blocks the limiter of the client that saw it, so later calls reported 120.0001 s); fixed with one client per call | `cargo fmt` only |
| 4.5 driver | 22 tests written against a stub driver (`run` answers every request with an idle view, `observed_at` returns the response time): 20 failed on assertions, 2 passed vacuously (stop on last handle drop, a stopped driver answers `Stopped`) | 22/22 after implementation; one test expectation corrected (after the runout the quota is evidently back, so the slow runout polling carries on: 4 polls, not 2) and one stale assertion on the last call removed | the `tokio` `macros` feature was missing for non-test builds (found by the doc step, fixed); clippy `unchecked_time_subtraction` in tests fixed with `saturating_sub`; rustdoc link fixed |
| 4.8 example (pure parts) | 8 tests against stubs (`parse_args` always `Err`, `verdict` always `Inconclusive`): 6 failed, 2 passed vacuously (the inconclusive cases) | 9/9 (one `describe` test added together with the implementation) | `Option::map_or` instead of an `unwrap_or_default` that did not compile |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p surco-spotify --test playback`: 14 passed. `cargo test -p surco-spotify --lib playback`: 4 passed. `cargo test -p surco --lib runtime`: 22 passed. `cargo test -p surco --example side`: 9 passed |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed on each of the three code commits (shell 77 lib + 9 example, core 113, spotify 41 unit (+1 ignored) + 20 auth + 18 http + 11 library + 14 playback + 2 redaction; Vitest 128) |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` (also `--exclude surco --all-features`), `pnpm -C ui lint`, `typecheck`, `cargo doc` with `-D warnings` (workspace excluding the shell with `--all-features`, and `-p surco`), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: clean on each code commit |
| Flakiness | `cargo test -p surco --lib runtime` x12, `cargo test -p surco-spotify --test playback` x12, `--lib playback` x12, `--example side` x12: 0 failures |
| Runtime harness | The driver tests are the harness: a simulated Spotify device (`runtime/tests/sim.rs`) plays queues track by track on Tokio's paused clock, so whole 20-minute sides run in microseconds with exact timestamps (the runout pause lands inside [end - 1.5 s, end + 0.75 s]; polling gaps go from 10 s down to 1 s; the round-trip correction is exact). The example was run read-only against the maintainer's library in dry-run mode (`cargo run -p surco --example side -- 1`: "30 saved albums", the side layout, no sound). **No audio was played**: the live adapter and driver against real Spotify are untested until the 4.8 run |
| Rollback boundary | Adapter: `surco-spotify/src/playback.rs`, `tests/playback.rs`, the new fixtures, the `pub mod playback` line. Driver: `src-tauri/src/runtime/`, the `pub mod runtime` line and the `thiserror` and `tokio` dependencies. Example: `src-tauri/examples/side.rs`, the `[[example]]` entry and the README section. The three commits revert independently in reverse order |

### Design notes and deviations

1. **Device wake-up (not in the design)**: Spotify answers `NO_ACTIVE_DEVICE` even when the desktop app is open but idle. On that refusal the adapter lists `GET /me/player/devices` and retries `play` with `device_id` on the first usable device (not restricted, has an id, a `Computer` preferred). With none, it reports `NoActiveDevice`; a failing device list also reports the original `NoActiveDevice`.
2. **Shuffle and repeat are switched off after a side starts** (best effort, failures ignored). The design did not require it, but a shuffled `uris` list would violate "in order". It changes the user's player settings (the README says so). Whether Spotify restores the order when shuffle is turned off after the start is **unverified** until the live run.
3. **Pause is idempotent**: `403 Restriction violated` (Spotify's answer to a pause on a paused player) maps to success. `pause_restriction_violated.json` is provisional (modelled on community reports), like the quota fixture.
4. **Spotify's `timestamp` is ignored** (design: the anchor is the arrival time minus half the RTT). `PlaybackSnapshot` has no timestamp field.
5. **Driver shape**: `driver(playback, clock, events)` returns `(DriverHandle, DriverTask)`; the caller runs `task.run()` on whatever runtime it likes (4c: `tauri::async_runtime::spawn`). Requests are served one at a time, so a slow HTTP call delays other commands up to the client timeout (15 s).
6. **Events** go to an `EventSink`: `State(TurntableView)` after every command and poll, `SideListened`, `AlbumHeardInFull`, `PauseFailed`. 5a persists `SideListened` and `AlbumHeardInFull`; 4c forwards `State` to the webview. `TurntableView` is not yet serializable or exported by ts-rs: 4c decides the wire shape.
7. **Polling happens only while `Playing` or `Runout`**. Idle, cued and lifted states poll nothing, so opening the app, loading a record or lifting the needle sends no request. A lifted needle that Spotify keeps playing (the pause failed while lifting) is reported through `PauseFailed` but not retried.
8. **Runout pause retry**: when a `Pause` fails, the next poll is one second later and repeats the pause if the player still plays. Without it a failed pause at the runout would let Spotify carry on for up to the 30 s runout poll period.
9. **Quota**: on `QuotaExceeded` from a poll, adaptive polling stays off for one hour (`QUOTA_SUSPENSION`), `TurntableView::polling_suspended` is true and the turntable shows `Fault::QuotaExceeded`. The single forced check at the expected end of the side still runs because it guards the runout; if it also fails, the side is not paused (known limitation: nothing more can be done without a working API). A successful poll lifts the suspension early.
10. **Time is injected** as `Clock`; `RuntimeClock` takes its monotonic time from `tokio::time::Instant`, so `#[tokio::test(start_paused = true)]` moves the clock and the timers together. The tests use a time-following simulated device rather than a purely scripted one because the properties that matter (when the pause lands, poll cadence) depend on virtual time.
11. **Shell dependencies**: `tokio` (`macros`, `rt`, `sync`, `time`; dev: `test-util`) and `thiserror`.
12. **4.8 tool design**: the leak cannot be measured through the driver alone (it pauses at the runout, before Spotify can carry on). The default **probe** mode plays the last 20 s of the side's last track through the adapter and never pauses, sampling once a second; `--driver` plays through the driver and watches 20 s after the pause. Output holds only counts, indices and timings (a unit test covers that URIs are never printed), `--play` is required to make a sound, and the player is paused on exit.

### Size note

About 2,670 authored lines (additions + deletions excluding `Cargo.lock` and the six JSON fixtures, 47 lines) against the 1,800 budget; roughly 55% are tests. By commit: adapter ~630 (code 275, tests 339, docs and wiring ~15), driver ~1,330 (code ~430, tests ~900), example + README ~710 (the example is 697 lines including its 9 tests and the module docs). Nothing was trimmed. The three commits are valid split points (PR 4b-1 adapter, 4b-2 driver, 4b-3 example); adapter + driver together are ~1,960, so any split into two PRs still leaves the driver above budget. Recommend either the three-PR split or `size:exception` for the whole slice.

### Remaining

4.8 (the live run). Then 4c (turntable IPC and UI), 5a, 5b.
