# Apply Progress: surco-v1-foundation

## Slice 1: Scaffold + core (PR 1 of 6) - COMPLETE (9/9)

Mode: Strict TDD ordering followed per task (config switched on by task 1.9, once the scaffold built).
Branch: `feat/m1-scaffold-core`. Chain strategy: stacked-to-main.

### Completed tasks

- [x] 1.1 Workspace, `elepe-core`, `src-tauri`, `ui/`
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
| Focused test command | `cargo test -p elepe-core`: 28 passed, 0 failed |
| Full command | `cargo test --workspace && pnpm -C ui test`: Rust 28 (core) + 5 (shell config), Vitest 5 passed |
| Runtime harness | Built `elepe.exe` and ran it against `pnpm dev`: window opened titled "Elepé", responding, frameless (screenshot verified), always-on-top (`WS_EX_TOPMOST` set). Transparency flag accepted; visible transparency not testable until the UI background is transparent |
| Rollback boundary | Whole scaffold: revert the slice-1 commits. `elepe-core` can be reverted alone from `crates/elepe-core` |

### Deviations from spec/design (decisions needed)

1. **Balanced split objective**: `design.md` says minimise sum of squared side durations; `side-packing/spec.md` says minimise the longest side. Implemented the design (the spec scenarios pass under both). For two sides the objectives coincide; they can differ for 4+ sides. Recommend aligning the spec wording to the design before verify.
2. **`ZeroDuration` error dropped**: design lists `DomainError::ZeroDuration`, but the spec says packing MUST NOT fail on zero-duration tracks. Zero-duration tracks are accepted. `EmptyAlbum` is also not an error (spec: empty list yields no sides).
3. `DomainError` currently holds only `InvalidSideLimit` (zero limit rejected by `PackingPolicy::new`); `InvalidTransition` arrives with the state machine in slice 4a.
4. Blank side is modelled as `Side { blank: true, tracks: n..n }` (design wording).
5. Labels beyond `Z` (more than 13 discs) fall back to the replacement character.
6. Window flag is implemented as a Tauri merge config (`tauri.opaque.conf.json`) instead of a runtime flag.
7. CI excludes the `elepe` Tauri package from the generic Rust job and checks it in a separate job (needs webkit libraries and the built UI). CI was not executed (no push, per instructions).
8. `ui/` ships only the idle shell, tokens and lint rule; the `ipc/`, `features/` and `components/` folders are created by later slices.
9. `cargo test --workspace` on a fresh clone needs `pnpm -C ui build` first, because `tauri::generate_context!` embeds `ui/dist` (documented in README).

## Slice 2a: Rate-limited Spotify HTTP client (PR 2a of 9) - COMPLETE (2/2)

Mode: Strict TDD. Branch: `feat/m1-spotify-http-client`. Chain strategy: stacked-to-main.

### Completed tasks

- [x] 2.3 RED: contract tests in `crates/elepe-spotify/tests/http.rs` (bucket, `Retry-After`, 401 refresh, quota fixture) plus inline limiter and redaction tests
- [x] 2.4 GREEN: `http/client.rs`, `http/limiter.rs`, `http/redact.rs`, `http/api_error.rs`, `http/error.rs`, `http/token.rs`
- [x] CI (extra scope): Tauri shell job gated by `dorny/paths-filter`, rust-cache with `shared-key` and `save-if` main, apt package cache

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 2.3/2.4 HTTP client | `tests/http.rs` (20 tests) written first against a crate with no `http` module: `error[E0432]: unresolved import elepe_spotify::http` (compile-level RED, no stub phase) | 20 integration + 21 unit tests passed on the first run after implementation | `cargo fmt`; replaced `assert!(body.is_empty())` per clippy `assert_is_empty`; no behaviour changes |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p elepe-spotify`: 21 unit + 20 integration passed |
| Runtime harness | N/A: no runtime boundary; wiremock stands in for api.spotify.com. CI workflow change not executed (no push) but parsed as valid YAML |
| Rollback boundary | `crates/elepe-spotify` (whole crate, nothing depends on it yet) and, separately, the `ci:` commit |

### Design notes and deviations

1. **`AccessTokenProvider` port lives in `elepe-spotify`**, not in `elepe-core`: tokens are an adapter-internal concept (design: "Token ownership"). Slice 2b implements it. `HttpError` converts into core `PortError`, so ports keep the domain vocabulary.
2. **`QUOTA_EXCEEDED` is provisional.** Detected from `error.reason` (Web API envelope) or `error` (accounts envelope) regardless of status; fixture is `quota_exceeded.provisional.json`. Open question in design.md stays open until a live capture exists.
3. **`max_wait` cap (30 s default)**: a `Retry-After` or limiter wait above it is returned as `RateLimited` instead of blocking the caller; the limiter is still blocked globally for the full delay. Not in the design text, added so a multi-hour `Retry-After` never freezes the UI.
4. **Redirects disabled** and request paths restricted to the API origin so a bearer token cannot travel to another host.
5. **Retry-After** is parsed as integer seconds only (what Spotify sends); HTTP-date values fall back to a 1 s default.
6. **Priority**: `Background` is the default; callers opt in to `Interactive`. 2 of 10 bucket tokens are reserved for interactive calls.
7. New dependencies: reqwest 0.13 (rustls), tokio, serde(_json), tracing, regex, fastrand, url; dev: wiremock, tracing-subscriber. `elepe-core` is untouched and HTTP-free.
8. CI: the shell filter covers `src-tauri/**`, `ui/**`, root Cargo/pnpm manifests and the workflow. It must be extended with `crates/...` when `src-tauri` starts depending on workspace crates. Third-party actions added: `dorny/paths-filter@v3`, `awalsh128/cache-apt-pkgs-action@v1`.

## Slice 2b, part 1: PKCE auth in `elepe-spotify` (tasks 2.1, 2.2) - COMPLETE (2/4 of slice 2b)

Mode: Strict TDD. Branch: `feat/m1-spotify-auth`. Chain strategy: stacked-to-main.
Stopped after the Rust auth part because it alone is ~1,670 authored lines (over the 1,200 budget); tasks 2.5 (auth IPC) and 2.6 (auth UI) are NOT started and should become their own slice.

### Completed tasks

- [x] 2.1 RED: `crates/elepe-spotify/tests/auth.rs` (18 tests: PKCE exchange, fresh verifier/state, state mismatch, denial then retry, missing client ID, timeout, taken port, concurrent login refused, restart refresh, rotation, refresh margin, revoked, transient failure, error-body redaction, logged-out status, logout, plug-in to `SpotifyHttp` 401 path, token Debug redaction)
- [x] 2.2 GREEN: `auth/{mod,pkce,loopback,token_store,error}.rs`; keyring service `elepe`, account `spotify-refresh-token`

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
| Focused test command | `cargo test -p elepe-spotify`: 35 unit (+1 ignored) + 18 auth + 18 http + 2 redaction passed |
| Flakiness | `tests/auth.rs` x12 and `auth` unit tests x12: 0 failures |
| Runtime harness | Real loopback sockets + wiremock accounts service; real OS credential store exercised with `cargo test -p elepe-spotify --lib -- --ignored` (Windows Credential Manager round trip passed). Live Spotify login not exercised (needs a client ID) |
| Rollback boundary | `crates/elepe-spotify/src/auth`, `tests/auth.rs`, the `pub mod auth` line and the new dependencies in `crates/elepe-spotify/Cargo.toml` |

### Design notes and deviations

1. **Loopback port**: default is the fixed port `8898` (`DEFAULT_REDIRECT_PORT`), overridable with `ELEPE_SPOTIFY_REDIRECT_PORT`; `0` asks the OS for a port. Fixed is the safe default because Spotify matches redirect URIs exactly and dynamic ports are unverified (design open question stays open until tried live). The user must register `http://127.0.0.1:8898/callback`.
2. **Client ID source**: environment variable only (`ELEPE_SPOTIFY_CLIENT_ID`). The `config.toml` fallback in the design is deferred (no TOML dependency for one value).
3. **keyring 3.6.3, not 4.x**: v4 is a modular rewrite with separate store crates; 3.x has a stable, documented API. Features `windows-native`, `apple-native`, `linux-native` (kernel keyutils: no system libs needed in CI, but not persistent across reboots on Linux; the target platform is Windows).
4. **`SessionPort` is not implemented** by `SpotifyAuth`: the port cannot express denial, missing client ID or timeout, which the IPC layer must show. `SpotifyAuth` exposes `login`, `logout`, `status` with typed `AuthError`; the IPC layer maps them.
5. `status()` performs a refresh when a stored token exists and no access token is cached, so a revoked session reads as logged out and a network failure surfaces as an error instead of a false "logged in".
6. CSPRNG via `getrandom` (not `fastrand`), constant-time `state` comparison via `subtle`, S256 via `sha2` + `base64`.
7. Token endpoint calls build the form body by hand (no reqwest `form` feature). Provider errors keep only a sanitised OAuth `error` code; bodies and descriptions are dropped.
8. `BrowserOpener` is a trait in `elepe-spotify`; the `tauri-plugin-opener` implementation arrives with the IPC task (2.5).
9. Stopped at the budget: see the note at the top of this section.

### Remaining (superseded by Slice 2c below)

Tasks 2.5 and 2.6 were delivered in slice 2c.

## Slice 2c: Auth IPC and UI (tasks 2.5, 2.6) - COMPLETE (2/2)

Mode: Strict TDD. Branch: `feat/m1-auth-ipc-ui`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 2,035 authored lines (see the size note below).

### Completed tasks

- [x] 2.5 Auth IPC: `src-tauri/src/commands/{auth,error}.rs` (`auth_status`, `auth_login`, `auth_logout`, `AuthSnapshot`, `IpcError`, `ErrorCode`), `auth_backend.rs` (`AuthBackend` trait, `SpotifyBackend`, `UnavailableBackend`), `browser.rs` (`SystemBrowser` over `tauri-plugin-opener`, http/https only), app-manifest command allowlist in `build.rs` plus capability permissions, ts-rs bindings in `ui/src/ipc/bindings/`
- [x] 2.6 Auth UI: `ui/src/features/auth/` (`authState.ts`, `authStore.ts`, `AuthContainer.tsx`, `AuthView.tsx`, `auth.css`), `ui/src/ipc/{client,errors}.ts`, mounted in `App.tsx`
- [x] Extra scope requested: `crates/elepe-spotify/examples/login.rs` smoke tool (+ README section), `SpotifyAuth::session_expires_in`, CI path filter now includes `crates/**`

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
| Focused test commands | `cargo test -p elepe --lib`: 30 passed. `cargo test -p elepe-spotify --test auth`: 20 passed. `pnpm -C ui test`: 7 files, 57 passed |
| Full command | `cargo test --workspace` (after `pnpm -C ui build`): core 28, shell 30, spotify 35 unit (+1 ignored) + auth 20 + http 18 + redaction 2, all passed; `pnpm -C ui test`: 57 passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo doc --workspace --exclude elepe --no-deps --all-features` (and `-p elepe`) with `-D warnings`, `pnpm -C ui lint`, `typecheck`, `tokens:check`: all clean |
| Flakiness | `pnpm -C ui test` x12, `cargo test -p elepe --lib` x12, `cargo test -p elepe-spotify --test auth` x12: 0 failures |
| Runtime harness | Ran the built `elepe.exe` against `pnpm dev` and screenshotted the window: without `ELEPE_SPOTIFY_CLIENT_ID` it shows "Spotify client ID needed"; with a client ID it shows "Connect to Spotify" (real IPC round trip through the command allowlist and the real credential store). A live Spotify login was not exercised (needs the user's client ID); the example binary was run only to its missing-client-ID and usage errors |
| Rollback boundary | UI: `ui/src/features/auth`, `ui/src/ipc`, the `AuthContainer` line in `App.tsx`. Shell: `src-tauri/src/{commands,auth_backend.rs,browser.rs}`, the handler/setup in `lib.rs`, the `build.rs` manifest, the capability permissions and the new `src-tauri` dependencies. Spotify: `examples/login.rs`, `session_expires_in`. CI filter commit is independent |

### Design notes and deviations

1. **Error codes are `SCREAMING_SNAKE_CASE`** (`LOGIN_DENIED`, `MISSING_CLIENT_ID`, ...) as in the design's `IpcError`. Auth status uses a `state` tag in snake case (`logged_out`, `logged_in`, `missing_client_id`) so the UI can show the missing client ID from `auth_status` without an error. `auth_login` also fails with `MISSING_CLIENT_ID` (the spec says login does not begin and names the setting).
2. **`IpcError.message` is fixed copy**, never the inner text of `AuthError`: a table test and a leak test (a marker in every string-carrying variant) prove no provider text, code or token can cross IPC.
3. **ts-rs bindings are committed** (`ui/src/ipc/bindings/`) and regenerated by `cargo test -p elepe`; the tree stays clean after a run. CI does not yet fail on a stale binding (a `git diff --exit-code` step after the shell tests would).
4. **App-manifest command allowlist** (`build.rs`, `COMMANDS`) with explicit `allow-auth-*` permissions in `capabilities/default.json`. `src-tauri/permissions/autogenerated/` is generated by the build and gitignored. The opener plugin is used from Rust only; a test asserts no `opener:` permission reaches the webview.
5. **Browser opening** restricts to `http`/`https` URLs before calling the opener plugin.
6. **`UnavailableBackend`**: if the auth settings are unusable at start-up (for example a bad redirect port), the app still opens and every auth command reports the typed `INVALID_CONFIG` error instead of panicking.
7. **UI store** is a plain TypeScript store (`createAuthStore`) consumed through `useSyncExternalStore`, injected per container (tests pass a store or mock IPC). A feature-wide singleton or context arrives when a second feature needs the auth state (slice 3).
8. **`auth://changed`** is emitted after login and logout, but no UI listens yet (the shelf will).
9. **Retry copy**: a retryable error re-checks the session (`auth_status`), a denial retries the login. There is no cancel for a login waiting on the browser (the backend times out after 5 minutes); the connecting panel has no button.
10. New dev dependency `@testing-library/user-event` (keyboard tests) and `open` (dev-dependency of `elepe-spotify`, only for the example). New shell dependencies: `tauri-plugin-opener`, `ts-rs`, `serde`, `async-trait`, `url`, `tracing` (the app installs no subscriber yet, so the one warn is not visible).
11. **`cargo doc --workspace` without `--all-features`** fails on a feature-gated intra-doc link in `elepe-core` (pre-existing since slice 1); CI uses `--all-features` and passes.

### Size note

About 2,035 authored lines (additions + deletions, excluding `Cargo.lock`, `pnpm-lock.yaml` and generated bindings) against the 1,800 budget: roughly 1,050 are tests. The slice is cohesive (auth IPC plus the UI that consumes it plus the requested smoke tool) and was not trimmed to fit. Recommend `size:exception`, or splitting the smoke example + `session_expires_in` + README (about 140 authored lines) into their own PR if the reviewer prefers.

### Remaining

Slices 3 to 5 not started (slice 3 delivered below). The 2c follow-ups were closed in slice 3: the login session was exercised live and CI now fails on stale ts-rs bindings.

## Slice 3: Store + shelf (tasks 3.1 to 3.5) - COMPLETE (5/5)

Mode: Strict TDD. Branch: `feat/m1-store-shelf`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 4,340 authored lines (see the size note).

### Completed tasks

- [x] 3.1 RED: `crates/elepe-store/tests/{migrations,shelf}.rs` (13 tests), `elepe-core` `shelf::tests` (7)
- [x] 3.2 GREEN: `elepe-store/src/{migrations/001_initial.sql,db.rs,shelf_repo.rs}`; `elepe_core::shelf::sync_shelf`
- [x] 3.3 RED+GREEN: `elepe-spotify/src/library.rs` + `tests/library.rs` (11) + fixtures; `examples/shelf.rs`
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
| Focused test commands | `cargo test -p elepe-store`: 13 passed. `cargo test -p elepe-spotify --test library`: 11 passed. `cargo test -p elepe --lib`: 55 passed. `cargo test -p elepe-core`: 35 passed. `pnpm -C ui test`: 13 files, 128 passed |
| Full command | `pnpm -C ui build && cargo test --workspace`: all passed; `pnpm -C ui test`: 128 passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo doc` with `-D warnings` (workspace excluding the shell with `--all-features`, and `-p elepe`), `pnpm -C ui lint`, `typecheck`, `tokens:check`: clean |
| Flakiness | store, library, shell lib and core suites x12 each, and `pnpm -C ui test` x12: 0 failures |
| Runtime harness | Live, read-only: `cargo run -p elepe-spotify --example shelf` read the maintainer's library (30 albums) and printed side layouts (a 17-track, 93-minute album packed into 6 sides; short albums into 2). Then the built `elepe.exe` ran against `pnpm dev` with the stored session: the shelf showed real sleeves with covers, and `elepe.db` was created in the app data dir (removed afterwards). No personal data was committed |
| Rollback boundary | `crates/elepe-store` (whole crate), `elepe-spotify/src/library.rs` + `tests/library.rs` + fixtures + `examples/shelf.rs`, `elepe-core/src/shelf.rs`, the `src-tauri` shelf commands/`storage.rs`, `ui/src/features/shelf` and `ui/src/ipc/events.ts`. The lint-fix and CI commits are independent |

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

Mode: Strict TDD. Branch: `feat/m1-turntable-core`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 3,230 authored lines (see the size note). Everything is in `crates/elepe-core` (pure, no I/O, no new dependencies).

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
| Focused test command | `cargo test -p elepe-core turntable`: 78 passed, 0 failed (113 in the crate) |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `typecheck`, `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, and `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: clean on each of the two code commits |
| Flakiness | `cargo test -p elepe-core turntable` x12 and `cargo test -p elepe-core` x12: 0 failures |
| Runtime harness | N/A for the shell (no runtime boundary in this slice). The in-test `Rig` plays whole sides against a scripted device and the fake `Clock` (adaptive polls plus the forced check), which is the closest thing to the driver that slice 4b will write |
| Rollback boundary | `crates/elepe-core/src/turntable/`, the `pub mod turntable` line in `lib.rs` and the new `DomainError` variants. The clock commit (`turntable/{clock,layout}.rs`) is separable from the state machine commit |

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

Slices 4b to 5b not started (4b: `elepe-spotify` playback adapter, driver and poller that execute these effects; 4c: turntable IPC and UI; 5a: history logging fed by `LogSide` and `LogAlbumComplete`; 5b: gated retro window).


## Slice 4b: Playback wiring (tasks 4.4, 4.5; 4.8 tooling) - 2 of 3 COMPLETE, 4.8 OPEN until the live run

Mode: Strict TDD. Branch: `feat/m1-playback-wiring`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at about 2,670 authored lines (see the size note).

### Completed tasks

- [x] 4.4 `elepe-spotify/src/playback.rs`: `SpotifyPlayback` implementing `PlaybackPort`; wiremock contract tests in `tests/playback.rs` with synthetic fixtures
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
| Focused test commands | `cargo test -p elepe-spotify --test playback`: 14 passed. `cargo test -p elepe-spotify --lib playback`: 4 passed. `cargo test -p elepe --lib runtime`: 22 passed. `cargo test -p elepe --example side`: 9 passed |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed on each of the three code commits (shell 77 lib + 9 example, core 113, spotify 41 unit (+1 ignored) + 20 auth + 18 http + 11 library + 14 playback + 2 redaction; Vitest 128) |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` (also `--exclude elepe --all-features`), `pnpm -C ui lint`, `typecheck`, `cargo doc` with `-D warnings` (workspace excluding the shell with `--all-features`, and `-p elepe`), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: clean on each code commit |
| Flakiness | `cargo test -p elepe --lib runtime` x12, `cargo test -p elepe-spotify --test playback` x12, `--lib playback` x12, `--example side` x12: 0 failures |
| Runtime harness | The driver tests are the harness: a simulated Spotify device (`runtime/tests/sim.rs`) plays queues track by track on Tokio's paused clock, so whole 20-minute sides run in microseconds with exact timestamps (the runout pause lands inside [end - 1.5 s, end + 0.75 s]; polling gaps go from 10 s down to 1 s; the round-trip correction is exact). The example was run read-only against the maintainer's library in dry-run mode (`cargo run -p elepe --example side -- 1`: "30 saved albums", the side layout, no sound). **No audio was played**: the live adapter and driver against real Spotify are untested until the 4.8 run |
| Rollback boundary | Adapter: `elepe-spotify/src/playback.rs`, `tests/playback.rs`, the new fixtures, the `pub mod playback` line. Driver: `src-tauri/src/runtime/`, the `pub mod runtime` line and the `thiserror` and `tokio` dependencies. Example: `src-tauri/examples/side.rs`, the `[[example]]` entry and the README section. The three commits revert independently in reverse order |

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

## Slice 4c, part 1: Turntable IPC and shuffle/repeat restore (tasks 4.6, 4.6b) - COMPLETE; task 4.7 (UI) NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-turntable-ui`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the two code commits landed at about 2,000 authored lines (617 + 1,384, plus 59 generated binding lines), so the slice **stopped at the IPC boundary** as instructed. Task 4.7 (the turntable UI, estimated ~1,500 authored lines) is its own PR (4d) and starts from the contract below.

### Completed tasks

- [x] 4.6 Turntable IPC: `src-tauri/src/commands/turntable.rs` (DTOs, `TurntableService`, six commands), `turntable_host.rs` (driver startup, event forwarding), error codes, capability allowlist, ts-rs bindings
- [x] 4.6b Follow-up from PR 4b: the adapter remembers the listener's shuffle and repeat and puts them back when the record goes back in its sleeve and when the app closes
- [ ] 4.7 `ui/src/features/turntable/`: not started (see the size note)

### Commits

1. `feat(spotify): put the listener's shuffle and repeat back when the record is put away` (617 authored lines; CI set green on its own)
2. `feat(shell): add the turntable commands, state event and startup wiring` (1,384 authored + 59 generated; CI set green on its own)
3. `docs(openspec): record slice 4c turntable IPC progress and complete tasks 4.6 and 4.6b`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 4.6b adapter restore | 8 new/updated wiremock tests written against the default `PlaybackPort::release` (a no-op) and the old `play_side`: 8 failed on assertions (sequence of requests, restored modes), 2 passed vacuously (a record that never played sends nothing, an unreadable player does not fail the side) | 23/23 playback integration + 6 unit tests | the 429 test compared `retry_after` exactly and became flaky (119 s / 120 s) once the first request of a call could be the one that saw the 429: compared in rounded seconds; 25 runs green |
| 4.6b driver hand-back | 6 tests against a driver that never called `release` (the sim player gained `Release`): 4 failed on assertions, 2 passed vacuously (turning sides and an eject from idle must not release) | 28/28 runtime tests | clippy `assert_is_empty` fixed with messages |
| 4.6 error mapping | `From<&DomainError>` and `From<&DriverError>` stubs mapping everything to `Unexpected`: 2 failed on assertions, 2 passed vacuously (serialization of the new codes, no-leak check against a stub message) | 11/11 | none |
| 4.6 `FakePlayback::release` | compile-level RED (test and variant written in the same step; not executed before the variant existed) | 10/10 testing tests | none |
| 4.6 turntable service and snapshot | 29 tests against stubs (`state`, `load`, ... returned `Unexpected`; `snapshot_from` returned an idle snapshot): 24 failed on assertions, 2 passed vacuously (an empty platter is idle, closing with nothing on the platter touches nothing), 3 ts-rs exports | 29/29 first run after implementation | none |
| 4.6 host (events, startup) | the implementation was written alongside the tests; RED was produced afterwards by stubbing `forward` to return `None`: 3 failed, 2 passed vacuously (not-forwarded events, nothing plays on start); the stub was then reverted | 5/5 | Tauri's mock runtime cannot be linked into the unit-test binary on Windows (`STATUS_ENTRYPOINT_NOT_FOUND`, it needs an application manifest): the window side is the one-line `Broadcast for AppHandle`, everything else is tested through a recording stand-in |
| 4.6 backend wiring | compile-level RED (`ports()` and `UnavailablePlayback` did not exist) | 5/5 | none |
| 4.6 capability allowlist | expected list extended first: failed with the six turntable permissions missing | passes after `build.rs` and the capability edit | none |
| UI error codes | 4 new `it.each` codes failed (collapsed to `UNEXPECTED`) and `tsc` failed on the exhaustive record | 15/15 and typecheck clean | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe-spotify --test playback`: 23 passed. `cargo test -p elepe-spotify --lib playback`: 6 passed. `cargo test -p elepe --lib runtime`: 28 passed. `cargo test -p elepe --lib turntable`: 37 passed. `cargo test -p elepe --lib`: 123 passed. `cargo test -p elepe-core testing`: 10 passed |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: Rust 376 passed, 0 failed, 1 ignored; Vitest 132 passed (13 files); on each of the two code commits |
| Quality gates | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `typecheck`, `tokens:check`, `cargo doc` with `-D warnings` (workspace excluding the shell with `--all-features`, and `-p elepe`), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings` (run on the committed tree): clean on each code commit |
| Flakiness | `--test playback` x25, `--lib runtime` x12, `--lib turntable` x15 (commands and host): 0 failures |
| Runtime harness | The built `elepe.exe` was started against `pnpm dev` with no record loaded and no needle dropped: the process stayed alive for 8 s with no output or panic (driver started, `.build()` + `RunEvent::Exit` path in place), then it was stopped. Commands were not invoked: no audio, no Spotify playback request. The live check of the commands is for the orchestrator |
| Rollback boundary | Commit 1: `PlaybackPort::release` (core), the adapter's remembered modes, `driver.rs` hand-back, the example and README lines. Commit 2: `src-tauri/src/commands/turntable*`, `turntable_host*`, `SpotifyBackend::ports` / `UnavailablePlayback`, `lib.rs` setup and exit hook, `build.rs`, the capability, `FakePlayback::release`, the four error codes and bindings, `ui/src/ipc/errors*`. The commits revert independently in reverse order |

### Design notes and deviations

1. **IPC names follow the design**: `turntable_state`, `turntable_load { album_id }`, `turntable_lift_needle`, `turntable_flip`, `turntable_eject` (the "put back in the sleeve" action; the design calls it eject). `turntable_drop_needle { side?, track? }` takes the side as in the request: naming a side other than the one facing up turns the record first (`SelectSide`, only possible while cued) and then drops the needle. The two driver commands are not atomic; a refused second step leaves the record turned.
2. **`TurntableSnapshot`** (ts-rs): `phase` (`idle | cued | playing | needle_up | runout`), `album_id`, `side`, `track`, `track_ms`, `side_ms` (indices into the album's sides and tracks, milliseconds, `u32` so TypeScript gets `number`, saturating), `fault`, `has_next_side`, `polling_suspended`. It carries no URI and no title: the UI names the record by asking `album_sides(album_id)` again. Command results and the `turntable://state` event carry the same snapshot. The position is an estimate at the moment of emission; a moving needle interpolates on the UI side between events.
3. **Faults are part of the snapshot, not command errors**: `fault` is `no_device | premium_required | logged_out | rate_limited | quota_exceeded | unreachable | unexpected`. A refused action is an `IpcError`: `NOT_ALLOWED` (wrong state), `NOTHING_TO_PLAY` (no tracks, blank side), `UNKNOWN_TARGET` (no such side or track), `TURNTABLE_STOPPED` (driver gone), plus `NOT_FOUND` for an album that is not on the shelf. Messages are fixed copy; no refusal detail crosses IPC.
4. **Runout and the last side**: at a runout `phase` is `runout` and `has_next_side` says whether to offer "flip the record"; `turntable_flip` on the last side puts the record back (`idle`). The UI offers "put back in the sleeve" through `turntable_eject`.
5. **`PlaybackPort::release`** is a new port method with a default no-op (so fakes and adapters without settings need nothing). The adapter keeps the listener's `shuffle_state` and `repeat_state`, read with `GET /me/player` on the **first side played** (never on load, so loading still sends nothing), switches them off as before, and `release` puts back only what differs from "off" (shuffle on and/or repeat `track`/`context`). Later sides do not read again (they would read the modes already switched off). Without an active device the modes are read after the side has started (still the listener's), before they are switched off. A player that cannot be read means nothing is remembered and nothing is restored. A failed restore returns the error and keeps the settings, so a later release (for example at exit) tries again.
6. **When the player is handed back**: the driver calls `release` after a command leaves the turntable idle with a record previously on it (eject from any state, or a flip past the last side). A cued-but-never-played record also calls it (the adapter has nothing to restore). A failure is only logged.
7. **App exit**: on `RunEvent::Exit` the shell sends `Eject` (bounded to 3 s). This means **closing the app pauses a side that is playing** (needle lifted, record back in its sleeve) in addition to restoring shuffle and repeat; restoring them under a running queue would otherwise reshuffle it. Decision for the maintainer: if closing Elepé should leave Spotify playing, the exit hook must only release and not eject.
8. **Single rate-limited client**: `SpotifyBackend::ports()` replaces `library()` and builds the library and the player from the same `SpotifyHttp`, so one limiter sees every request. When Spotify cannot be set up the player is `UnavailablePlayback` (play, pause and state fail with an unexpected error; release is fine), like the library.
9. **Startup**: `turntable_host::start` spawns the driver on `tauri::async_runtime` around the real `SpotifyPlayback`. The driver does nothing until a command arrives (tested: no request after start). `app://error` from the design is not implemented; `PauseFailed` is logged only (the driver retries the pause, and a persisting problem shows through the state).
10. **`FakePlayback`** (elepe-core `fakes`) records `Release` as a call and never fails it.
11. **Windows manifest limit**: `tauri::test::mock_app` cannot run in the unit-test binary here (see the TDD table). The one line that emits to real windows (`Broadcast for AppHandle`) is verified only by the orchestrator's live check.
12. The 4b example `side.rs` now also puts the settings back at exit (probe and driver modes).

### Contract for the UI slice (4d, task 4.7)

- Types to import from `ui/src/ipc/bindings/`: `TurntableSnapshot`, `Phase`, `FaultCode`, `ErrorCode` (now with `NOT_ALLOWED`, `NOTHING_TO_PLAY`, `UNKNOWN_TARGET`, `TURNTABLE_STOPPED`). `ui/src/ipc/errors.ts` already recognises the new codes. `client.ts` (a `turntableApi`) and `events.ts` (`turntable://state`) still have to be added.
- Commands: `turntable_state`, `turntable_load { albumId }`, `turntable_drop_needle { side, track }` (both optional, indices), `turntable_lift_needle`, `turntable_flip`, `turntable_eject`. Tauri maps camelCase arguments (`albumId`) as `album_sides` already does.
- Opening the app: the UI should call `turntable_state` once (it is idle on a fresh start) and subscribe to the event; nothing plays.

### Size note

About 2,000 authored lines (617 + 1,384) plus 59 generated binding lines against the 1,800 budget; about 55% are tests. By area: adapter 185 code + 262 tests, driver 13 code + 115 sim/tests, shell service 293 + 486 tests, host 91 + 162 tests, error mapping 122, wiring (`lib.rs`, backend, capability, build, config test) ~170, example/README/core ~40, UI error codes 15. The slice is two valid split points: PR 4c-1 (restore, ~620) and PR 4c-2 (IPC, ~1,380); the UI is PR 4d.

### Remaining

4.7 (UI, PR 4d), then 5a and 5b.

## Slice 4d, part 1: Turntable UI store and IPC client (task 4.7a) - COMPLETE; 4.7b (views, container, wiring) NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-turntable-screen`. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the store commit alone landed at 1,310 authored lines (about 800 of them tests), and the views, container and shelf wiring (estimated 1,100 or more) would clearly exceed the budget, so the slice **stopped at the store boundary** as instructed. 4.7b is the next PR (4d-2) and starts from the contract below.

### Completed tasks

- [x] 4.7a `ui/src/features/turntable/{turntableState,turntableStore,testFixtures}.ts`, `turntableApi` in `ui/src/ipc/client.ts`, `onTurntableState` in `ui/src/ipc/events.ts`
- [ ] 4.7b views, container, sleeve "put on the turntable" action, App composition (see the contract)

### Commits

1. `feat(ui): add the turntable store, typed IPC client and state event listener` (1,310 authored lines; the full CI set is green on its own)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| state (pure) | compiling stubs (`stateFromSnapshot` always `loading`, `describeFault` empty, `sideProgress` 0, lookups `null`): 34 of 40 failed on assertions, 6 passed vacuously (the null-expecting cases) | 40/40 | none |
| IPC client and event | stubs (`turntableApi` calling a `noop` command, `onTurntableState` never delivering): 10 of 15 failed on assertions, 5 passed (existing auth events, the rejection case, the "not mixed up" case) | 30/30; one test expectation corrected (the mock reports `{}` for a command without arguments) | none |
| store | inert store (always `loading`, every method a no-op): 20 of 21 failed on assertions, 1 passed vacuously (no notification after a dropped answer) | 21/21 after implementation. The tests caught a real bug on the way: `set(withSides(state, id, await api.sides(id)))` read `state` before the await and overwrote newer snapshots with a stale copy | await first, then read `state`; `--print-width 100` formatting to match the repository |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `npx vitest run src/features/turntable src/ipc`: 5 files, 91 passed |
| Full command | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `typecheck`, `build`, `cargo test --workspace`, `pnpm -C ui test` (16 files, 205 passed), `tokens:check`, `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: all clean on the commit |
| Flakiness | `npx vitest run src/features/turntable src/ipc` x11: 0 failures |
| Runtime harness | N/A: the store is exercised only through its injected API and the Tauri IPC mock (`mockIPC`); nothing is mounted yet, so there is no runtime boundary to run. The window is unchanged |
| Rollback boundary | `ui/src/features/turntable/` and the additions to `ui/src/ipc/{client,events}.ts` and their tests; nothing else imports them yet |

### Design notes and deviations

1. **View state**: `loading | stopped | error | idle {notice} | record {snapshot, at, sides, notice}`. The sides (`album_sides`) are fetched once per record on the first snapshot that names it; a failed fetch leaves `sides: null` and the views must fall back to side letters.
2. **Ordering rule**: the driver pushes `turntable://state` after every command and poll, so a command or read whose answer arrives after a push is older than the push and is dropped (`receive` counts pushes). A dropped answer is followed by the push that carries the same or newer state.
3. **One action at a time**: a second needle action is ignored while one is running (no double drop, no flip during a drop). The views never need a disabled state; they can use `aria-busy` at most.
4. **Notices**: a refused action keeps the record and sets a `notice` (backend fixed copy; `LOGGED_OUT` is rewritten to ask for a new connection). It clears when the next action starts or the phase changes. `NOT_ALLOWED` also reads the turntable again, because the screen offered something the turntable could not do. `TURNTABLE_STOPPED` replaces everything with `stopped` (restart Elepé).
5. **Faults** come from the snapshot (`describeFault`): copy plus what to do, `urgent` for those that should interrupt assistive technology (`role="alert"`) and calm for `rate_limited` and `quota_exceeded` (`role="status"`).
6. **Position**: `estimatePosition(snapshot, at, now, sideDurationMs)` advances the side and track positions only while `playing`, never past the end of the side, never backwards. The container supplies `now` from `performance.now()` (the store stamps `at` with the same clock) on a one-second tick; `sideProgress` is the fraction for the progress element.
7. `NeedleTarget { side?, track? }` lives in `ipc/client.ts`; the client sends `null` for a missing side or track (a track index of 0 stays distinct from none).

### Contract for 4.7b (views, container, wiring)

- Store API (`createTurntableStore(api, now?)`): `getState()`, `subscribe`, `refresh()` (on mount), `receive(snapshot)` (from `onTurntableState`), `load(albumId)`, `dropNeedle({side?, track?})` (no target = resume or start of the side facing up), `liftNeedle()`, `flip()`, `eject()`. `TurntableApi` also needs `sides(albumId)`: build it with `{ ...turntableApi, sides: shelfApi.sides }`.
- Pure helpers for the views: `describeFault`, `currentSide`, `trackAfter`, `estimatePosition`, `sideProgress`; `formatDuration` is in `features/shelf/format.ts`.
- Container: subscribe with `onTurntableState` the way `ShelfContainer` listens for `auth://changed` (cancel-safe `listen`), call `store.refresh()` on mount, tick `performance.now()` once a second only while the phase is `playing`.
- Needle-lift confirm (spec: "Skipping within a side MUST only be possible through a deliberate needle-lift gesture"): planned as lift (pause) then choose a track of the side facing up, which only arms a confirmation; focus moves to the confirmation text (not the confirm button) so Enter twice does not skip; Tab to Confirm, Escape cancels.
- Shelf: `SleeveView` gets an optional `onPutOnTurntable(albumId)` (shown only when the album has a playable side); the App keeps `ShelfContainer` mounted but `hidden` while a record is on the platter, so returning to the shelf does not reload it.

## Slice 4d, part 2: Turntable views, container and window composition (task 4.7b) - COMPLETE; task 4.7 DONE

Mode: Strict TDD. Branch: `feat/m1-turntable-views` (stacked on `feat/m1-turntable-screen`). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the slice landed at 1,632 (additions plus deletions against `feat/m1-turntable-screen`), about 62% of it tests.

### Completed tasks

- [x] 4.7b Views for every state (`TurntableView`, `CuedView`, `PlayingView`, `NeedleUpView`, `RunoutView`, `turntable.css`), `TurntableContainer`, `SleeveView` "Put on the turntable" (`onPutOnTurntable`, threaded through `ShelfView` and `ShelfContainer`), App composition
- [x] 4.7 (both halves are done)

### Commits

1. `feat(ui): add the turntable views for every state with a confirmed needle lift` (1,017 authored lines, counting `sideLabel`; full CI set green on its own)
2. `feat(ui): wire the turntable into the window and put records on it from the sleeve` (615 lines; full CI set green on its own)
3. `docs(openspec): record slice 4d views and container progress and complete task 4.7`

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `sideLabel` | stub returning `null`: 2 of 3 failed on assertions, 1 passed vacuously (no side gives no label) | 3/3 | none |
| `TurntableView` and phase views | view rendering `null`: 53 of 53 failed on assertions (even the negative ones, because each first looks for a heading or a button) | 53/53 on the first run after implementation; the whole turntable folder 117/117, x10 runs stable | prettier at width 100 |
| `SleeveView`/`ShelfView`/`ShelfContainer` put-on | views without the prop: 2 of 5 failed on assertions (the offer and the container pass-through); 3 negative cases (no callback, all sides blank, loading or error) passed vacuously | 5/5 | prettier re-wrapped one unrelated line in `SleeveView`; reverted by hand |
| `TurntableContainer` | stub container rendering `null`: 12 of 13 failed (`findBy` timeouts on the heading); `stops listening when it goes away before the subscription exists` passed vacuously because nothing listened | 13/13 on the first run | none |
| `App` composition | old `App`: 4 new tests failed (hidden shelf, shelf kept and not reloaded, opening on a record, Escape with a hidden sleeve); the 4 older tests were adapted for the turntable mock and the "nothing is playing" copy moved into the idle turntable | 8/8 | none |
| Mutation check (Escape) | removing `stopPropagation` in `NeedleUpView` made the App Escape test fail (the hidden sleeve closed); restored | passes | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `npx vitest run src/features/turntable`: 4 files, 117 passed. `npx vitest run src/App.test.tsx src/features/turntable src/features/shelf`: 206 passed (x10, 0 failures) |
| Full command | per commit: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `typecheck`, `build`, `cargo test --workspace` (376 passed, 0 failed), `pnpm -C ui test` (commit 1: 17 files, 261; commit 2: 18 files, 283), `tokens:check`, `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: all clean |
| Runtime harness | The App-level integration tests run the real containers, stores, `ipc/client` and event listener against `mockIPC` with a stateful fake backend (load, eject, pushed state events): shelf to turntable and back, focus, hidden shelf not reloaded, Escape. The built app was not started and no record was loaded (no audio, per instructions); the live check script is in the report |
| Rollback boundary | Commit 2 reverts the container, the `onPutOnTurntable` prop chain and `App.tsx` and leaves the views unused but green. Commit 1 reverts the views, `turntable.css` and `sideLabel` and leaves the store of 4d-1 |

### Design notes and deviations

1. **App owns the turntable store.** `App` creates it and passes it to `TurntableContainer`, because the App must know whether a record is on the platter to hide the shelf; the shelf container stays ignorant of the turntable and only receives `onPutOnTurntable`. The shelf is wrapped in `<div hidden>` while the state is `record`: it stays mounted (no reload, sleeve still open when the record is put back). The placeholder paragraph "Nothing is playing." moved into the idle turntable view because it would be false while a side plays.
2. **No back button to the shelf.** Vinyl-faithful: the way back is "Put back in the sleeve" (cued, needle up, runout). It is deliberately not offered while a side plays; the listener lifts the needle first. Closing the app puts the record back (decided by the maintainer).
3. **Cued**: a radio group of sides (blank sides are disabled and read "Side B, blank"); the facing-up side is preselected when it can be played, otherwise the first playable one. "Drop the needle" sends `{ side }`. Without the sides (the fetch failed) it sends no target.
4. **Needle-lift confirmation** (needle up only): choosing a track only arms a question ("Jump to the track on side A? ..."); focus moves to the question text (not to Confirm), Tab reaches Confirm, Enter confirms, Escape cancels from anywhere while asking and returns focus to the chosen track. Only tracks of the side facing up are listed. The Escape handler is a capture-phase listener on `document` that stops propagation, because the sleeve's own Escape handler on `document` is still mounted while the shelf is hidden and would close the sleeve silently.
5. **Playing** exposes only "Lift the needle" (no skip, no eject). The now-playing and next-track text sit in a polite live region; the progress bar and the `m:ss of m:ss` text are outside it so the one-second tick is never announced.
6. **Clock**: the container keeps `now` in state and runs a 1 s `setInterval` only while the phase is `playing` (tests check the timer count is 1 while playing and 0 when cued, idle or with the needle up). `now` starts at mount time; a stale value is clamped by `estimatePosition` (never negative), so the first second after a resume shows the snapshot position.
7. **Roles**: urgent faults and refused actions use `role="alert"`; `rate_limited` and `quota_exceeded` use `role="status"`; the runout line uses `role="status"`. Focus moves to the area heading when the phase or side changes, but not when the first read finishes (so it does not fight the auth panel at start-up).
8. **Hidden-shelf focus**: after "Put on the turntable" the turntable heading takes focus (the clicked button is hidden with the shelf).
9. **Copy**: shelf, sleeve, side, needle, runout, flip; the App vocabulary test and a per-state turntable test check that "playlist" never appears.
10. `NeedleTarget` is re-exported (type only) from `turntableState.ts` so views never import the IPC layer (lint rule).
11. Known limits: with a fault on a playing side the progress keeps estimating from the last snapshot; a runout on the last side offers only "Put back in the sleeve"; the sleeve stays open on the hidden shelf (by design).

### Size note

1,632 authored lines against the 1,800 budget (no generated files). Roughly: views 345 plus css 93, views test 464, container 82 plus test 285, shelf wiring 33 plus tests 65, App 25 plus test 104. Not trimmed.

### Remaining

5a (history logging fed by `SideListened` and `AlbumHeardInFull`), 5b (gated retro window, waiting for the design brief).

## Slice 4e, part 1: Choose side and track, core and shell (tasks 4.9 to 4.19) - COMPLETE (11/11); 4e-2 (UI, tasks 4.20 to 4.26) NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-turntable-choose-core` (from `main` at the planning amendment 301d982). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the PR landed at about 1,425 (additions plus deletions against 301d982, excluding the 4 generated binding lines), so it did not need the planned stop between 4.17 and 4.18.

### Completed tasks

- [x] 4.9 to 4.15 Core: `SelectSide` from `Cued`/`NeedleUp`/`Runout`, new `SelectTrack`, abandoned-run log on a choice from `NeedleUp`, drop at the cued track, run rule (`skipped` = a run that starts anywhere but side position 0, or a forward jump), `Record.played_through` and `album_logged`, `placement` on `SideListen` and `LogAlbumComplete`, the choose/run-rule/heard-in-full tests and the proptest
- [x] 4.11, 4.12 `Flip` on the last side is refused (`InvalidTransition` -> `NOT_ALLOWED`), the record stays on
- [x] 4.16 Driver: no release on a refused flip (it follows from the core; there was no separate trigger to remove), tests for the refusal, a silent choice and the abandoned-run log
- [x] 4.17 Shell: `turntable_choose_side{side}`, `turntable_choose_track{track}` (`u32`), `SideView.disc`, `build.rs` allowlist, capability permissions, regenerated binding, `AlbumHeardInFull.placement`
- [x] 4.18 `turntable_drop_needle{side?, track?}` unchanged for the 4d UI; the existing-test adjustments went into commit 1 (see Deviations), the last commit pins the two legacy paths
- [x] 4.19 `drop_needle` argument transition verified against Tauri 2.11.6 (source and a passing integration test, below)

### Commits

1. `feat(core): choose a side or a track with the needle up and count sides in any order` (918 authored lines: core code ~165, core tests ~580, module docs ~70, shell driver, event and test adjustments ~105; full CI set green on its own)
2. `feat(shell): add the choose side and choose track commands and group sides by disc` (262 authored + 4 generated; full CI set green on its own)
3. `test(shell): pin the drop-needle paths the current window relies on` (42 lines; full CI set green on its own)
4. `test(shell): invoke turntable_drop_needle through Tauri to check its optional arguments` (202 lines incl. the Windows manifest; full CI set green on its own)
5. `docs(openspec): record slice 4e-1 progress and complete tasks 4.9 to 4.19` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 4.9, 4.11, 4.13, 4.15 core | compiling stubs (`SelectTrack` and `placement` fields added, `placement` stuck at 0, `SelectSide` still `Cued` only, `Flip` still puts the record away, `heard_in_full` unchanged): 36 of 98 turntable tests failed on assertions. 21 were new (10 in `commands`, 10 in `scenarios`, the extended proptest), 15 were existing tests updated for `placement: 1` or the flip rule. 1 new test passed vacuously (flip at runout to the next side was already right) | 132/132 core tests (turntable 97/97; was 113 total). Two things surfaced only on GREEN and were test mistakes, not code ones: the packing always yields an even side count (at least two sides) so "a single-side album with several tracks" does not exist (tests use a one-track album with a blank side B), and `a_skip_anywhere...` assumed that lifting and dropping on the last track of side A is a skip, which is not when side A has one track: it now skips by a forward jump in the player | `cargo fmt`; a `Script` alias for clippy `type_complexity`; mod docs and state table rewritten |
| 4.10, 4.12, 4.14 core GREEN | as above | `select_side`/`select_track`/`abandon_run`, `drop_cued`, `cue_at`, `flip -> Option`, `claim_heard_in_full`; `skipped` is now set in `drop_on_track` after `start` succeeds (atomic) | none further |
| 4.16 driver | the core GREEN temporarily reverted to the old flip, `SelectSide` and `SelectTrack` behaviour: 3 of the 4 new/rewritten driver tests failed (refused flip keeps the record and the player, silent choice, abandoned-run log); `putting_the_record_back_at_the_last_runout...` passed vacuously (eject always released) | 127/127 shell lib tests with the real core (was 124) | none |
| 4.17 shell commands | stubs (`choose_side`/`choose_track` returned the current state, `disc: 0`): 9 of 136 failed on assertions (7 service tests, `disc`, the capability allowlist test); 2 new tests passed vacuously (flip refusal at service level was already true after commit 1; the DTO key list already had `disc` from the stub) | 136/136 shell lib tests; ts-rs `SideView.ts` regenerated; UI fixtures gained `disc` (typecheck was red without it) | `position / 2 + 1` computed with `u32::try_from` |
| 4.18 legacy pins | approval tests of existing paths (confirmed lift drops on a named track; naming another side with the needle up turns the record): both passed when written | 138/138 shell lib tests | none |
| 4.19 argument test | characterization of Tauri's behaviour: 4 integration tests, all pass on first run. Mutation check: making `side` a required `u32` fails 2 of 4 (no payload, nulls and extras), so the tests exercise the real argument handling | 4/4 | `Result`-returning tests with `?` to satisfy `unwrap_used` outside `#[test]` fns |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe-core --all-features --lib turntable`: 97 passed. `cargo test -p elepe --lib commands`: 85 passed (x8, 0 failures). `cargo test -p elepe --test drop_needle_args`: 4 passed. Proptests x6: 0 failures |
| Full command | per commit: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features` (core 132, spotify 43+20+19+11+23+2, store 4+9), `cargo doc ... -D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (18 files, 283 passed), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (138 lib + 4 `drop_needle_args` + 9 `side` example): all green; `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings` clean on the committed tree |
| Runtime harness | The shell tests run the real driver against `FakePlayback` and a simulated Spotify device (paused tokio time), and `drop_needle_args` runs the real `#[tauri::command]` through Tauri's mock runtime and IPC argument handling. The built app was not started and no audio played; the live check is task 4.26 |
| Rollback boundary | Commit 4 reverts alone (test, manifest, `build.rs`, dev-dependency feature). Commit 3 is tests only. Commit 2 reverts the two commands, `disc` and the binding and leaves the core. Commit 1 reverts the core change together with the shell adjustments it forced (`AlbumHeardInFull.placement`, the driver tests) |

### Task 4.19 result: how Tauri 2.11.6 treats the `turntable_drop_needle` arguments

Verified in `tauri-2.11.6/src/ipc/command.rs` (the version in `Cargo.lock`) and by `src-tauri/tests/drop_needle_args.rs`, which invokes the real command through the mock runtime:

- **Missing key**: an `Option` argument reads as `None` (`deserialize_option`: `v.get(key)` is `None` -> `visit_none`). A required argument would be rejected with "missing required key". Confirmed: no payload, and `{}`, both drop at the first track of the side facing up.
- **No payload at all** is `InvokeBody::Json(Null)`; `Null.get(key)` is `None`, so it behaves like `{}`. A bytes payload is an error (not used).
- **Explicit `null`** also reads as `None`.
- **Extra keys are ignored**: each declared argument is looked up by name and nothing iterates over the payload, so unknown keys never cause a rejection. Confirmed with `{"side": null, "track": 1, "something": "else", "target": {...}}` (plays from track 1, the extras ignored).
- **Legacy `{side, track}`** reaches the service: `{"side": 0, "track": 1}` plays from track 1.
- **Wrong type** (`{"side": "A"}`) is rejected as invalid args before the service runs; the player is not touched.
- Argument names `side` and `track` are single words, so camelCase and snake_case coincide.

Consequence for 4.21 (removing the arguments): an older payload with `side`/`track` keeps working because extra keys are ignored, but the keys are then no longer honoured, so `the_legacy_arguments_still_reach_the_service` and the `plays(1)` expectation in `nulls_and_keys_the_command_does_not_declare_are_ignored` must change to `plays(0)` in that PR (a stale webview then drops at the start of the cued track instead of failing).

### Design notes and deviations

1. **Commit split differs from the task text.** 4.18 says "adjust the ~40 existing tests ... one commit, no behaviour added", but the flip rule, the `skipped` rule and the `placement` field break those tests the moment the core changes, and every commit must pass CI. The adjustments are in commit 1; the 4.18 commit holds only the two pins of the legacy paths. The valid split points are between each pair of commits.
2. **Task 4.16 had nothing to remove in the driver.** `hand_back` fires when a command leaves the turntable idle with a record previously on it; a refused flip never gets there, so the "release trigger" disappears with the core change. Only the driver doc and tests changed.
3. **`Event::AlbumHeardInFull` gained `placement`** (and the driver forwards `LogAlbumComplete.placement`), a consequence of the core effect field that the task text did not list.
4. **Legacy path semantics.** `DropNeedle{track: Some}` from `NeedleUp` (the 4d confirmed lift) still starts a new run without logging the abandoned one, as before; only the choose commands log it. Naming another side in `turntable_drop_needle` while the needle is up now turns the record (and logs the abandoned run) instead of being refused, because `SelectSide` was widened; the 4d UI never sends a side except from `Cued`. Both are pinned by tests and disappear with 4.21.
5. **Skip rule edge**: a drop at the first track of the side after a lift is a fresh clean run (it used to be a skip because it differed from the lifted position). A pause and resume at the same place is unchanged.
6. **`disc` is computed in `commands/shelf.rs`** as `index / 2 + 1`, including for a blank last side (it is on the first disc of a single-track album).
7. **Windows test infrastructure (new, not in the plan).** `tauri::test` needs the common controls v6 manifest; without it the binary dies with `STATUS_ENTRYPOINT_NOT_FOUND` (the limit recorded in the 4c notes, item 11). `build.rs` now embeds `tests/common-controls.manifest` in the integration test binaries on Windows MSVC only (`cargo:rustc-link-arg-tests`), and `tauri` with the `test` feature is a dev-dependency. The app binary and the unit-test binary are unchanged. It could also be used to test the one-line `Broadcast for AppHandle` window side later. Linux CI needs neither.
8. **Docs superseded by this PR**: the 4a deviation 2 and the 4c note 4 ("flip on the last side puts the record back") no longer hold; the UI already offers only "Put back in the sleeve" on the last side, so the 4d views need no change in this PR.

### Contract for 4e-2 (UI, tasks 4.20 to 4.26)

- Commands: `turntable_choose_side { side: number }`, `turntable_choose_track { track: number }` (indices, `u32`), both return `TurntableSnapshot`; refusals are `NOT_ALLOWED` (playing, idle, or a track chosen at runout), `UNKNOWN_TARGET`, `NOTHING_TO_PLAY`. A choice from `NeedleUp` abandons the run (no resume position); the snapshot is then `cued` with `track`/`side_ms` at the cued groove.
- `SideView.disc` (1-based) is in `ui/src/ipc/bindings/SideView.ts`; `AlbumSidesView` fixtures need it.
- `turntable_flip` on the last side is `NOT_ALLOWED` and keeps the record; `has_next_side` already says when to offer it.
- Nothing in the snapshot changed: the cued track is `snapshot.track` while `phase` is `cued`.

### Size note

About 1,425 authored lines (additions plus deletions, 4 generated binding lines excluded) against the 1,800 budget; roughly three quarters are tests. Core ~815 (code ~165, tests ~580, docs ~70), driver, event and shell test adjustments ~105, shell commands + `disc` ~260 (code ~60), pins 42, `drop_needle_args` + manifest + `build.rs` ~200. Not trimmed. The planned ~950 for 4e-1 was low by about 1.5x, in line with the history.

### Remaining

4e-2 (tasks 4.20 to 4.26: UI client and store, `SideChooser`, `GrooveList`, the confirmation, the runout view, then the live check with the user), then 5a and 5b.

## Slice 4e, part 2: Choose side and track in the window (tasks 4.20 to 4.25) - COMPLETE (6/7); 4.26 (live audio check) WAITS FOR THE USER

Mode: Strict TDD. Branch: `feat/m1-turntable-choose-ui` (from `main` at 66f9234, which includes PR #19 = 4e-1). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the three code commits landed at about 1,610 (1,183 additions + 425 deletions against `main`, no generated files, lockfiles or docs), roughly 60% of it tests.

### Completed tasks

- [x] 4.20 `ipc/client.ts` and `turntableStore.ts`: `chooseSide(i)`, `chooseTrack(i)`; `dropNeedle()` takes no target; `NeedleTarget` removed (the removal landed with the views, see Deviations)
- [x] 4.21 `turntable_drop_needle` (command and service) no longer declares `side`/`track`; a legacy payload is tolerated and not read
- [x] 4.22 `SideChooser` (Cued, NeedleUp, Runout): one group per disc, side buttons, `aria-current`, blank sides disabled, arrow keys send nothing
- [x] 4.23 `GrooveList` (Cued, NeedleUp): ordered track buttons, `aria-current` on the cued track; in `Cued` a press sends `chooseTrack`
- [x] 4.24 `NeedleUp` mid-side: a side or track press arms the confirmation (focus on the question, Tab to Confirm, Escape cancels) and Confirm sends the choice, not a drop; at runout and in `Cued` a choice is unconfirmed
- [x] 4.25 Runout view: first action "Turn the record over" / "Put on side C", then the `SideChooser`; last side only the chooser and "Put back in the sleeve"; Playing renders no chooser; the existing view tests for `Cued`, `NeedleUp`, `Runout` were rewritten
- [ ] 4.26 Live check with the user (audio): not run, the app was not launched

### Commits

1. `feat(ui): add choose side and choose track to the turntable client and store` (102 authored lines; additive, full CI set green on its own)
2. `feat(ui): choose sides and tracks on the turntable and flip by disc` (1,323 authored lines: `SideChooser`, `GrooveList`, the three phase views, `flipTarget`, container wiring, CSS, tests, removal of `NeedleTarget`; full CI set green on its own)
3. `feat(shell): stop reading side and track in turntable_drop_needle` (207 authored lines; full CI set green on its own)
4. `docs(openspec): record slice 4e-2 progress and complete tasks 4.20 to 4.25` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 4.20 client and store `chooseSide`/`chooseTrack` | tests written against compiling stubs (client methods calling a `turntable_noop` command, store methods resolving immediately): 5 failed on assertions (2 client, 3 store), 1 passed vacuously (a choice is ignored while another action runs) | 35/35 in the two files; whole UI suite 288 | prettier at width 100 |
| 4.20 `dropNeedle()` without a target | the client test moved into the "without arguments" table: 1 failed (the old payload was `{side: null, track: null}`); the store test change is type-level only | passes after the client and store signatures lose the target | none |
| `flipTarget` (pure) | stub returning `null`: 3 of 4 failed, 1 passed vacuously (the "nothing after the last side" cases) | 4/4 (47 in the file) | `from` narrowed once instead of a non-null assertion |
| 4.22 `SideChooser` | stub rendering `null`: 9 of 9 failed | 9/9 | none |
| 4.23 `GrooveList` | stub rendering `null`: 5 of 5 failed | 5/5 | none |
| 4.24/4.25 views and container | the rewritten `TurntableView` tests and the new container tests run against the 4d views (radio group, drop at a named track, "Flip the record"): 34 failed on assertions (28 view, 6 container); the unchanged tests (idle, error, playing, faults, vocabulary) kept passing | 212/212 in turntable + ipc + App. `App.test` needed its two confirmation-copy regexes updated (the question now reads "Move the needle to ..."); full UI 327 in 20 files | `question()` extracted from the view body; `Choice` union instead of an index; focus returned to the pressing button on confirm and cancel |
| 4.21 shell | `tests/drop_needle_args.rs` rewritten first: 2 of 3 failed (a legacy `{side, track}` still played from track 1); the unit tests were switched to `drop_needle()` first, which does not compile (`E0061`, compile-level RED) | `cargo test -p elepe`: 132 lib + 3 `drop_needle_args` + 9 example | `cargo fmt` only |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `npx vitest run src/features/turntable src/ipc src/App.test.tsx`: 212 passed (x6, 0 failures). `cargo test -p elepe --test drop_needle_args`: 3 passed. `cargo test -p elepe --lib`: 132 passed |
| Full command | per code commit: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features` (core 132, spotify 43+20+19+11+23+2, store 4+9), `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (commit 1: 18 files, 288; commits 2 and 3: 20 files, 327), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (commit 3: 132 lib + 3 + 9), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: all clean |
| Runtime harness | The App-level and container tests run the real containers, store, `ipc/client` and event listener against `mockIPC` with a stateful fake backend, and `drop_needle_args` runs the real `#[tauri::command]` through Tauri's mock runtime. The built app was not started and no audio played; the live check is task 4.26 |
| Rollback boundary | Commit 3 reverts alone only together with the UI (the 4d views are gone), so revert 3 then 2; the shell then accepts the optional arguments again. Commit 2 reverts the choosers, the three views, `flipTarget`, CSS and the target removal, leaving the additive client and store of commit 1. Commit 1 reverts alone |

### Design notes and deviations

1. **`NeedleTarget` removal moved from the client/store step to the views step.** Task 4.20 lists it with the additive calls, but the 4d views still send a target, so removing it first cannot be green. Commit 1 is additive; commit 2 removes the target together with the views that stop using it; commit 3 (4.21) goes last so the webview stops sending the arguments before the shell stops reading them.
2. **"Primary, first-focused" flip.** The flip button is the first focusable control at the runout (a Tab from the heading reaches it), and the existing rule still moves focus to the heading when the phase or side changes. The flip does not take focus by itself; if autofocus on the button is wanted, it is a one-line change in `RunoutView`.
3. **Cued control order**: "Drop the needle", then the side chooser, the groove list, then "Put back in the sleeve" (the same shape as `NeedleUp`: the main action first). The radio group and the `chosen` state of the 4d `CuedView` are gone; the drop always plays the side on the platter.
4. **Cued track**: a freshly loaded record has `track: null` in the snapshot; the groove list marks track 0 as current then, because that is where a drop would start.
5. **Confirmation copy** (needle up only). Track: "Move the needle to “X” on side A? You will lose your place on this side. Nothing plays until you drop the needle." Side: "Put side B on the platter? You will lose your place on side A. Nothing plays until you drop the needle." The copy says what the backend does (the choice abandons the run and cues, it does not drop). Re-choosing the side on the platter asks as well, because it also gives up the place. Pressing another choice replaces the open question.
6. **Focus**: confirm and cancel return focus to the button that was pressed; a successful choice then changes the phase (needle up to cued) and the existing rule moves focus to the heading. In `Cued`, cueing a track keeps focus on that track (same heading key); putting another side on the platter moves focus to the new heading.
7. **`flipTarget(sides, snapshot)`** (pure, in `turntableState.ts`) names the flip: the next playable side, `sameDisc` from the sides' `disc`. Without the sides it reasons from the index (two sides to a disc, as the backend counts). `has_next_side` stays the authority for whether to offer the flip; if the target cannot be worked out the label is "Turn the record over".
8. **Dropped copy**: "No side of this record can be played." is gone with the radio group (a record is only ever cued on a playable side; the backend refuses a blank one).
9. **Shell tests**: seven legacy-path tests in `commands/turntable/tests.rs` went with the behaviour (turn-then-drop, the side-and-track drop, the 4e-1 pins, and the unknown/blank/playing refusals of `drop_needle`, which the `choose_*` tests already cover); one new test covers choose a side, then drop plays only that side's URIs. In `drop_needle_args.rs` the wrong-type case went too: with no declared arguments, any payload is ignored (`{"side": "A"}` now plays instead of being rejected), which is pinned with the 4d payloads. `Command::DropNeedle{track}` stays in the core for its tests, as the design decided.
10. **CSS** (structure only): `.turntable__choose`, `.turntable__disc`, `.turntable__side` (buttons) and `aria-current` rules (bold, accent border, underline for the track) with the existing neutral tokens; the radio styles went. Real styling is 5b.
11. **Vocabulary**: the per-state turntable test now also fails on "queue".

### Size note

About 1,610 authored lines against the 1,800 budget (1,183 added, 425 removed; no generated files). By area: views 345 code + 464 view tests, `SideChooser` 63 + 122 tests, `GrooveList` 37 + 79 tests, container wiring 4 + 104 tests, state/store/client ~75 + 140 tests, shell ~40 + 170 (mostly deleted legacy tests). Not trimmed. Commits 1 and 3 are valid split points.

### Checklist for the live check (task 4.26, needs the user and audio)

Run `pnpm -C ui dev` and the built app with Spotify open on this computer, then:

1. Put a record on the turntable. Expect "Side A on the platter", sides grouped by disc, the track list with track 1 marked, and no sound.
2. Press another side, then a track. Expect the heading and marks to change at once, no confirmation, no sound. "Drop the needle" plays from the marked track of that side only.
3. Lift the needle mid-side, then press a track. Expect a question with focus on it; Escape cancels and keeps the place; Tab, Enter on Confirm cues the track (needle up, no sound), then "Drop the needle" plays from it.
4. Lift again and press "Resume" (not a choice). Expect it to carry on from the lifted place.
5. Let a side run out (or lift near its end and wait). Expect "Turn the record over" (or "Put on side C" on a double album) as the first action, the chooser below it, and no sound until pressed.
6. At the runout press another side. Expect no question and a cued side. On the last side expect no flip, only the chooser and "Put back in the sleeve".
7. Check no screen says "playlist" or looks like a queue.

### Live check outcome (task 4.26, 2026-10-08)

Passed with the user present, on a double album (four sides, two discs), with the Spotify desktop client as the device:

- Cued: choosing side A and its second track changed the marks at once, with no question and no sound; the needle drop played from that track, side A only.
- Needle up mid-side (3:13 into side A): choosing side C asked for confirmation, warning that the place on side A is lost and nothing plays until the drop.
- Resume carried on from the lifted place.
- Runout on side C offered "Turn the record over" first (C and D share a disc), with the chooser below it and no sound.
- Runout on side D (the last side) offered no flip, only the chooser and "Put back in the sleeve", with "That was the last side."
- No screen used "playlist" or looked like a queue. The dev log showed no errors or panics.

### Remaining

5a (history logging fed by `SideListened`, `AlbumHeardInFull` and `placement`) and 5b (gated retro window).

## Slice 5a, part 1: History persistence and the recently-played source (tasks 5.1a and 5.2a) - PARTIAL (the store, core and Spotify halves of 5.1 and 5.2); 5.1b, 5.2b, 5.3 and 5.4 NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-history` (from `main` at 118fe85, which includes slice 4e). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: this part landed at 1,476 (1,461 added, 15 removed, against `main`; fixtures, docs and lockfiles excluded). Stopped on purpose at a commit boundary because the shell recorder, the poller, the commands and the UI would have taken the PR to about 3,400 (the task text forecast ~1,800 for the whole slice; history runs about 2x high). Everything below is green on its own and is valid to merge: nothing in the shell uses it yet.

### Completed tasks

- [x] 5.1a Core use case `history::sync_recent_plays` (read the cursor, fetch after it, store each play once, move the cursor to the newest play even for a full page of 50, never move it when storing failed); `SqlitePlayLog` (idempotent insert on `(track_uri, played_at)`, newest-first `recent`, cursor row `recently_played_after`); migration 002 (play title and artists, additive); `SpotifyRecentPlays` adapter; `UtcMillis::to_rfc3339` and `parse_rfc3339`
- [x] 5.2a `SqliteListenLog` (start a listen, attach sides to the listen they name, finish as complete or abandoned, `heard_in_full` newest first); `ListenLog::heard_in_full` and `HeardAlbum` on the port, with the in-memory fake
- [ ] 5.1b, 5.2b, 5.3, 5.4: not started (see Remaining)

### Commits

1. `feat(store): keep the play history and the log of albums heard in full` (1,243 authored lines: core time helper ~205, core use case ~210, port and fake changes ~85, store code ~330, store tests ~395; full CI set green on its own)
2. `feat(spotify): read recently-played as the RecentPlaysPort` (233 authored lines + 56 of fixtures and README; full CI set green on its own)
3. `docs(openspec): record slice 5a-1 progress and split tasks 5.1 and 5.2` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `UtcMillis` RFC 3339 | compiling stubs (`to_rfc3339` returned `""`, `parse_rfc3339` returned `None`): 5 of 6 failed on assertions (2 format, 1 parse, 2 proptests); the "rejects non-UTC text" test passed vacuously (the stub rejects everything) | 6/6 | `cargo fmt` only |
| `sync_recent_plays` and the `heard_in_full` fake | stub returning an empty report, and a fake returning an empty list: 7 of 7 new tests failed (6 use case, 1 fake) | core 145/145 (was 132) | none |
| 5.1a and 5.2a store | stub `SqlitePlayLog` and `SqliteListenLog` returning empty values, with the migration expectations (`user_version` 2, default columns) written first: 19 failed (9 play log, 7 listen log, 3 migrations: two updated expectations and the new defaults test); 0 vacuous | store 7 + 5 + 9 + 9 | `NotFound` added to `StoreError` and mapped to `PortErrorKind::NotFound`; a clippy `assert_is_empty` hit in a test was rewritten as `assert_eq!(.len(), 0)` against a log that does hold plays |
| 5.1a Spotify adapter | stub returning an empty list: 4 of 5 failed; 1 passed vacuously (the "never return a play at or before the cursor" test, because an empty list satisfies it; the fixture-backed mapping test covers the non-empty side) | `cargo test -p elepe-spotify --test history`: 5/5 | none |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe-core --all-features --lib`: 145 passed. `cargo test -p elepe-store --all-features`: 30 passed (listen_log 7, migrations 5, play_log 9, shelf 9). `cargo test -p elepe-spotify --test history`: 5 passed |
| Full command | per commit: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features`, `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (20 files, 327), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (132 lib + 3 + 9), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: all exit 0 |
| Runtime harness | The store tests run the real SQLite (file databases in a temp directory for the restart cases, in memory otherwise) and the real `sync_recent_plays` use case over it; the adapter runs against `wiremock` with recorded-shape fixtures. The app was not launched and Spotify was not called |
| Rollback boundary | Commit 2 reverts alone (adapter, its tests and fixtures; nothing else depends on it). Commit 1 reverts the core use case, time helper, store adapters and migration 002 together; reverting only the migration would break the play log, so keep them together |

### Design notes and deviations

1. **Tasks 5.1 and 5.2 are split in halves (a and b), following the 4.7a and 4.7b precedent.** The `a` halves are done and merge-safe; the `b` halves are the shell wiring. The top-level boxes stay open until the `b` halves land.
2. **`PlayRecord` gained `title` and `artists`, and `plays` gained `track_title` and `artists` (migration 002).** The design's schema stores only `track_uri`, which cannot name a play in the history view when the album is not on the shelf. The migration is additive, as the spec requires; the columns have empty defaults.
3. **`UtcMillis::to_rfc3339` and `parse_rfc3339` live in the core model** (about 100 lines of civil-date arithmetic, with a round-trip proptest and an ordering proptest) instead of a date-time dependency, to keep the domain free of one. The store writes every instant with it (UTC, always three fractional digits, so the text sorts like the time) and the Spotify adapter parses `played_at` with it.
4. **`ListenLog` gained `heard_in_full(limit) -> Vec<HeardAlbum{album_id, completed_at}>`.** The port had only write methods; `history_albums` needs a read. Album titles are not stored in the listen tables on purpose (they have no foreign key to `albums`, so removing an album never touches history); the shell enriches the entries from the shelf and falls back to an unnamed entry when the album left it.
5. **Grouping by `placement` is not in the store.** `placement` restarts at 1 on every launch (it is a counter of the `Turntable`), so it cannot be a column. The shell recorder (5.2b) keeps the placement to listen-id map in memory for the run and calls `start_album` once per placement. No schema change is needed.
6. **Cursor semantics.** The cursor is the `played_at` of the newest stored play, written as RFC 3339 in `sync_cursors` under `recently_played_after`. The adapter sends it as `after` in Unix milliseconds and also drops any returned play at or before it, so an inclusive `after` could never re-insert a play (the unique key would absorb it anyway).
7. **A 403 from recently-played is `PortErrorKind::Unexpected`** (the HTTP client has no special reason for it), so a refused request is an error and not an empty history. The scope `user-read-recently-played` is already in `DEFAULT_SCOPES`, so existing sessions need no new login.
8. **`proptest-regressions/` is not committed.** The RED run of the time proptests wrote a regression file against the stub; it was deleted because its seeds describe the stub, not the code.

### Task 5.4: `tauri-driver` feasibility (decided now, applied in 5a-2)

Not feasible without large, flaky infrastructure, so 5.4 will be done with the strongest automated tests that exist in this repo instead:

- This machine has no `tauri-driver` and no `msedgedriver`; the installed WebView2 runtime is 154.0.4258.62, so a matching `msedgedriver` would have to be downloaded and kept in step with every WebView2 update.
- The repo has no WebdriverIO or Selenium dependency, and CI is `ubuntu-latest`: an E2E job would need `webkit2gtk-driver`, `xvfb`, `cargo install tauri-driver`, a built debug app, a client library, and a headless keyring (the app reads the OS credential store on start). The existing `tauri-shell` job only compiles and runs unit tests.
- What it would prove (the window opens idle and renders the shelf without playing) is covered more cheaply and deterministically by the Tauri mock runtime test of `drop_needle_args` (4e-1) plus the container tests that run the real store over `mockIPC`. 5a-2 adds a Vitest vocabulary check across the history views and the copy ("playlist", "queue"), and a shell test through the mock runtime that builds the real service and asserts that starting the app issues no play or pause call (idle launch, no autoplay).

This is a recorded deviation from the task text and the design ("E2E: WebdriverIO + `tauri-driver`, 2-3 smoke tests"); `openspec/config.yaml` already lists `e2e: null`.

### Contract for 5a-2 (shell, commands, UI)

- **Recorder** (`src-tauri/src/runtime/history.rs`, new): consumes the driver's events and calls `ListenLog`. State per run: a map from placement to `(ListenId, complete)`, and `run_started: Option<UtcMillis>` stamped on the first `Event::State` whose state is `Playing` (kept across lift and resume, cleared by `SideListened`). On `SideListened(l)`: `start_album(album, started)` if the placement is new, then `record_side` with `started_at = run_started.take().unwrap_or(now)` and `ended_at = now`. On `AlbumHeardInFull{placement}`: `finish_album(Complete, now)` and mark it complete. On a put-back event: `finish_album(Abandoned, now)` unless complete, then forget the placement. Failures are logged with `tracing::warn!` and never block the driver (the sink must not block: forward through an unbounded channel to a task).
- **New driver event** for the put-back: the driver already knows `had_record && state == Idle` (where it calls `hand_back`); it needs the placement, so `Turntable` needs a `placement()` accessor (core, with a test) and `Event::RecordPutBack { album_id, placement }`; `forward` in `turntable_host.rs` ignores it.
- **Order at a runout** is `SideListened` then `AlbumHeardInFull` (the core pushes `LogSide` before `LogAlbumComplete`), so the side row exists before the listen is completed.
- **Fan-out sink** in `turntable_host.rs`: the `ForwardingSink` plus the recorder. `start_with` takes the `ListenLog`.
- **Poller** (shell): `sync_recent_plays` once at startup (after the session is known to be logged in) and then on an interval (15 minutes is far inside the 50-play horizon for an album listener), skipped while logged out and while the quota suspension is on; failures only logged. Build `SpotifyPorts.history` from `SpotifyRecentPlays::new(http.clone())` in `auth_backend.rs`, with an `UnavailableRecentPlays` stand-in like the others.
- **Commands**: `history_recent{limit}` returns plays (title, artists, `played_at` as RFC 3339 text, no URI) newest first; `history_albums` returns the albums heard in full (title and artists from the shelf when present, `completed_at` text). Both need `build.rs` allowlist entries, capability permissions (`allow-history-recent`, `allow-history-albums`) and ts-rs bindings, plus a DTO serialization test (no secrets).
- **UI**: `ui/src/features/history/` container + view (states: empty, populated, logged out or unavailable), structure only with neutral tokens, copy in vinyl vocabulary ("Heard in full", "Recently played"), Vitest with IPC mocks.
- **Open question for the user (not blocking)**: where the history sits in the window (a panel next to the shelf, or its own page) belongs to the design brief gate (5b); 5a-2 renders it below the shelf in the existing single-column layout.

### Size note

1,476 authored lines against the 1,800 budget; about 55% is tests (store 395, core ~290, adapter 125). By area: core time helper 205 (100 of it tests), core use case 211 (150 tests), core port and fake changes ~85, store code 330, store tests 395, Spotify adapter 103 + tests 125. Not trimmed.

### Remaining

5.1b and 5.2b were delivered in slice 5a-2 below. Still open: 5.3 (commands and `ui/src/features/history/`), 5.4 (vocabulary check and the idle-launch shell test), then 5b (gated on the design brief).

## Slice 5a, part 2: Recorder and poller in the shell (tasks 5.1b and 5.2b) - COMPLETE; 5.1 and 5.2 DONE; 5.3 and 5.4 NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-history-recorder` (from `main` at 91fac07, which includes 5a-1). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: this part landed at 1,747 (1,690 added, 57 removed, against `main`; lockfiles, docs and generated bindings excluded; no bindings changed), roughly 60% of it tests. The app was not launched and Spotify was not called.

### Completed tasks

- [x] 5.1b Shell poller: `runtime/poller.rs` (`Poller::run` and `poll_once`), `SpotifyPorts.history` with `UnavailableRecentPlays`, `storage::Storage.plays`, spawned in the `lib.rs` setup
- [x] 5.2b Shell recorder: `runtime/history.rs` (`Recorder`, `RecorderSink`, `RecorderTask`, `recorder`), `Event::RecordPutBack` and `Turntable::placement()`, the `Tee` fan-out, `turntable_host::start_with` takes the `ListenLog`, `storage::Storage.listens`, flush on exit
- [x] 5.1 and 5.2 (both halves are in)
- [ ] 5.3 (`history_recent`, `history_albums`, UI) and 5.4 (vocabulary check, idle-launch shell test): not started, next PR

### Commits

1. `feat(shell): report the placement of a record that goes back in its sleeve` (146 authored lines: `Turntable::placement()`, `Event::RecordPutBack`, driver emission, the example's match arm; full CI set green on its own)
2. `feat(shell): record the listens of a record in the history from the driver's events` (1,083 authored lines: recorder, sink and task, `Tee`, host wiring, `Storage` replacing `open_shelf`, exit flush; full CI set green on its own)
3. `feat(shell): poll recently-played at startup and every 15 minutes` (530 authored lines: poller, `SpotifyPorts.history`, stand-in, `Storage.plays`; full CI set green on its own)
4. `docs(openspec): record slice 5a-2 progress and complete tasks 5.1 and 5.2` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `Turntable::placement()` | compiling stub returning `None`: 1 of 1 new test failed (`None != Some(1)`) | core turntable 98/98 | none |
| `Event::RecordPutBack` in the driver | variant added, driver not emitting: 3 of 4 new tests failed on assertions; 1 passed vacuously (nothing is reported when the record stays on or the platter is empty) | `cargo test -p elepe --lib runtime` 35/35 | the `side` example match arm and the driver docs |
| `Recorder` rules | `record` a no-op: 18 of 21 new tests failed on assertions; 3 passed vacuously (an unplayed record leaves no listen, load and eject records nothing, flush after the task is gone does not hang) | 21/21 plus the 2 below | none |
| `RecorderSink::flush_within` | stub returning `false`: 1 of 2 failed (the written case); the stuck-log case passed vacuously | 2/2 | none |
| host wiring (`start_with`) | recorder built but not in the fan-out: 1 of 1 new test failed (a put-back mid-side reached the windows but not the log); the extended idle-start assertion (no listens) passed vacuously | 6/6 host tests | none |
| `storage::Storage.listens` | `listens` always the unavailable stand-in: 1 of 1 failed (heard-in-full survives a restart) | 4/4 storage | `open_shelf` replaced by `open`, three tests adapted |
| `Poller::poll_once` and `run` | stub returning `INTERVAL` without reading anything: 10 of 10 new tests failed. A first stub returning `Duration::ZERO` made the run-loop test spin forever on Tokio's paused clock (`sleep(0)` never yields), so it was replaced before the RED count | 10/10 first run | clippy `unchecked_time_subtraction` in a test fixed with `saturating_sub` |
| `storage::Storage.plays` | `plays` always unavailable: 1 of 1 failed (history and cursor survive a restart); the unusable-location test already passed because the stand-in is the correct answer there | 4/4 storage | none |
| `UnavailableRecentPlays` | written together with its test (a copy of the existing stand-ins); triangulation skipped: one possible output | 1/1 | none |

Totals: core lib 145 to 146 (turntable 97 to 98); shell lib 132 to 173 (+41: driver put-back 4, recorder 23, host 1, storage 2, auth_backend 1, poller 10). RED against stubs: 1 + 3 + 18 + 1 + 1 + 1 + 10 + 1 = 36 new tests failed, 6 passed vacuously.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe --lib`: 173 passed. `cargo test -p elepe --lib runtime` x8 and `turntable_host` x6: 0 failures. `cargo test -p elepe-core --all-features --lib turntable`: 98 passed |
| Full command | per commit: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features` (core 146, spotify 43+20+19+11+23+5+2, store 7+5+9+9), `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (20 files, 327), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (final: 173 lib + 3 `drop_needle_args` + 9 `side` example), `git add -N ui/src/ipc/bindings && git diff --exit-code ui/src/ipc/bindings`: all exit 0 |
| Runtime harness | The recorder tests run the real driver (simulated Spotify device on Tokio's paused clock) with the recorder behind it over the in-memory listen log: a record played through both sides ends as one complete listen with its two sides and shows in `heard_in_full`; a record put back mid-side B ends abandoned with side A completed and side B not. The host test does the same through the real wiring (`start_with`). The poller tests run `run()` on the paused clock against a scripted session and provider. The SQLite adapters were exercised by 5a-1 and by the storage restart tests. The app was not started, nothing was played, Spotify was not called |
| Rollback boundary | Commit 3 reverts alone (poller, `SpotifyPorts.history`, `Storage.plays`, the setup line). Commit 2 reverts the recorder, `Tee`, the host signature, `Storage` and the exit flush (commit 3 depends on `Storage`, so revert 3 first). Commit 1 reverts the accessor and the event (commit 2 depends on it) |

### Design notes and deviations

1. **The put-back event is emitted by the driver, with the placement read before the command.** `Turntable::placement()` returns `Some` only while a record is on the platter (it is `None` after the put-back, so the driver reads it first). `Event::RecordPutBack` fires at the same place as `hand_back`, after the listen of the side under way. An eject from `Cued` (never played) still fires it; the recorder ignores a placement it never opened.
2. **The recorder is an `EventSink` that never blocks the driver.** `RecorderSink::emit` stamps the event with `Clock::now_utc` at emit time and sends it down an unbounded channel; `RecorderTask` writes at its own pace. Stamping at emit time keeps the timestamps true when the disk is slow. Order is preserved, so a side's row reaches the log before the album's completion.
3. **The "run started" stamp** is set on the first `Event::State` that is `Playing` and kept across lift and resume; `SideListened` and `RecordPutBack` clear it. A side reported with no `Playing` state seen (the known failed-first-start gap from slice 4a) is stamped with the report time for both ends.
4. **Failure handling.** Each write failure is logged with `tracing::warn!` (the kind only, never the message) and never aborts the next write. A lost `start_album` loses that side; the next side of the placement opens the listen. `AlbumHeardInFull` after a lost start opens the listen itself, so the user-visible fact is kept. A `finish_album(Complete)` that failed is retried at the put-back with the original completion instant, and a completed placement is never downgraded to abandoned.
5. **Flush on exit.** `put_back_for_exit` returns once the driver has replied, but the recorder may still hold the put-back in its channel, and the runtime stops with the app. `RecorderSink::flush` (a marker message answered by the task) and `flush_within(grace)` let `lib.rs` wait for it, bounded by the same `EXIT_GRACE` (now `pub`) so a stuck disk never keeps the app open. A crash or a kill leaves the listen `in_progress`; `heard_in_full` reads only complete listens, so it is harmless.
6. **`Storage` replaces `open_shelf`.** `storage::open(dir)` returns `Storage { shelf, listens, plays }` over one shared connection; when the database cannot be opened all three are stand-ins reporting `STORAGE`. `start_with(out, playback, repo, listens)` now builds the fan-out itself and returns `(TurntableService, Arc<RecorderSink>)`; `lib.rs` manages the recorder sink to flush it on exit. The host tests changed to the new signature.
7. **Poller back-off is its own, not a read of the driver's suspension flag.** The task text said "skipped while the quota suspension is on". The quota is app-wide, so the poller's first refused request tells it too (one wasted request at most); reading the driver's flag would have coupled two tasks for no gain. Delays: success 15 minutes; logged out 1 minute (a local credential read, no request, so polling starts within a minute of the login without wiring `auth://changed`); unreadable session, network, unauthorized, storage and unexpected failures 5 minutes; rate limited the longer of `retry_after` and 5 minutes; quota exhausted 1 hour (`QUOTA_SUSPENSION`). One log line per failed poll; the session check logs at `debug`.
8. **Poll priority.** The Spotify reader goes through the shared client at the default `Background` priority, so the two reserved interactive tokens of the bucket stay free for play, pause and state.
9. **No autoplay.** The poller only issues `GET /me/player/recently-played`. Starting the app still plays nothing: the host test asserts that the player gets no call and the log no listen after start-up.
10. **Not done here (as scoped).** No `history_*` commands, bindings, capabilities or UI, and not 5.4. `ListenLog::heard_in_full` and `PlayLog::recent` are read only by tests until 5a-3.

### Size note

1,747 authored lines against the 1,800 budget (1,690 added, 57 removed): about 1,054 are tests (60%). By commit: placement + put-back event 146, recorder + host + storage 1,083 (recorder 215 code and 440 tests, `Storage` 100, host and exit 60, driver and view 40), poller + wiring 530 (poller 94 and 300 tests, storage 65, auth_backend 36). Not trimmed. The three code commits are valid split points.

### Contract and estimate for 5a-3 (commands, UI, 5.4)

- **Commands** (`src-tauri/src/commands/history.rs`, new): `HistoryService` over `PlayLog`, `ListenLog` and `ShelfRepo`, managed in `lib.rs` (`Storage.plays` is consumed by the poller today, so clone it for both). `history_recent{limit}` returns plays newest first (title, artists, `played_at` as RFC 3339 text via `UtcMillis::to_rfc3339`, no URI); `history_albums` returns the albums heard in full (album id, title and artists from the shelf when it still holds the album, an unnamed entry otherwise, `completed_at` text). Both need `build.rs` allowlist entries, `allow-history-recent` and `allow-history-albums` in the capability (plus the capability allowlist test), ts-rs bindings, the existing `STORAGE` error code for failures and a DTO serialization test with no secrets. A logged-out session still shows the local history (it is the user's own data); the spec's logged-out rule applies to the shelf.
- **UI** (`ui/src/features/history/`): container + view + store + state, states empty / populated / unavailable, structure only with the neutral tokens, copy in vinyl vocabulary ("Heard in full", "Recently played"), rendered below the shelf in the single-column layout; refresh on mount and when the turntable returns to idle (the `turntable://state` event) so a finished record appears without a restart. Vitest with IPC mocks.
- **5.4**: the Vitest vocabulary check across the history views and copy ("playlist", "queue"), and a shell test through the mock runtime that builds the real service and asserts that starting issues no play or pause (the `tauri-driver` deviation recorded in 5a-1 stands; the host test already covers the idle start without a window).
- **Estimate**: commands + allowlist + bindings about 600 authored lines, UI about 900, 5.4 about 200: roughly 1,700, and history runs 1.5x to 2x high, so plan for two PRs: 5a-3a (commands, allowlist, bindings, DTO tests, the idle-launch test) and 5a-3b (UI and the vocabulary check).

### Remaining

5.3 (commands and UI), 5.4 (vocabulary check and idle-launch test), then 5b (gated on the design brief). Delivered in part by slice 5a-3a below.

## Slice 5a, part 3a: History commands and the idle-launch test (tasks 5.3a and 5.4a) - COMPLETE; 5.3b and 5.4b NOT STARTED

Mode: Strict TDD. Branch: `feat/m1-history-commands` (from `main` at 940197e, which includes 5a-1 and 5a-2). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: this part landed at about 816 (801 added, 15 removed, against `main`; generated bindings, lockfiles and docs excluded). The app was not launched, nothing was played and Spotify was not called.

### Completed tasks

- [x] 5.3a Backend: `src-tauri/src/commands/history.rs` (`HistoryService`, `PlayedTrack`, `HeardAlbumView`, `history_recent`, `history_albums`), `build.rs` allowlist, `allow-history-recent` and `allow-history-albums` in the default capability, ts-rs bindings (`PlayedTrack.ts`, `HeardAlbumView.ts`), DTO tests; `historyApi` (`recent(limit)`, `albums()`) in `ui/src/ipc/client.ts` with tests
- [x] 5.4a Shell half: `src-tauri/tests/idle_launch.rs` (mock runtime, real listening wiring, recording player)
- [ ] 5.3b (history UI) and 5.4b (Vitest vocabulary check): not started, next PR

### Commits

1. `feat(shell): add history_recent and history_albums over the play and listen logs` (about 600 authored lines; `manage_listening` extracted from the `lib.rs` setup; full CI set green on its own)
2. `test(shell): prove that launching the app issues no play or pause call` (168 lines; full CI set green on its own)
3. `feat(ui): add the typed IPC client for the listening history` (about 57 lines; full CI set green on its own)
4. `docs(openspec): record slice 5a-3a progress and split tasks 5.3 and 5.4` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `HistoryService` and DTOs | tests written against a compiling stub (`recent` and `albums` returned `Ok(vec![])`): 10 of 14 failed on assertions (12 service and DTO tests plus the 2 generated ts-rs export tests, which pass); 2 passed vacuously (an empty history is empty, an abandoned listen is not listed) | 14/14 first run | clippy `similar_names` (`shelf` twice in the album mapping, renamed `on_shelf`) and `cast_possible_wrap` in a test (`i64::try_from`) |
| capability allowlist | expected list extended first (`allow-history-albums`, `allow-history-recent`): 1 of 1 failed | passes after the capability and `build.rs` edit | none |
| idle launch | `manage_listening` was a compiling stub that registered nothing: 2 of 2 failed (`state not managed for field service on command turntable_state`) | 2/2 after the stub registered the history service and the turntable | `manage_listening` extracted from the `lib.rs` setup so the test and the app share one wiring |
| `historyApi` | stub returning empty promises: 3 of 3 failed | 12/12 in `client.test.ts` | none |

Totals: shell lib 173 to 187 (+14 history tests); new integration test file 2; Vitest 327 to 330 (+3). RED against stubs: 10 + 1 + 2 + 3 = 16 new tests failed, 2 passed vacuously.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe --lib commands::history`: 14 passed. `cargo test -p elepe --test idle_launch`: 2 passed. `pnpm -C ui exec vitest run src/ipc/client.test.ts`: 12 passed |
| Full command | the CI set on the tip: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features` (core 146, spotify 43+20+5+19+11+23+2, store 7+5+9+9), `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (330), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (187 lib + 3 `drop_needle_args` + 2 `idle_launch` + 9 `side` example), bindings clean after `cargo test -p elepe`: all exit 0 |
| Runtime harness | The idle-launch test runs Tauri's mock runtime with a real SQLite file (seeded by an earlier "run" and reopened, as a restart does), the real turntable driver and recorder, the real `HistoryService`, and IPC requests built like the webview's. The player is a recording fake: it saw no call in either case. The app was not started and Spotify was not called |
| Rollback boundary | Commit 3 reverts alone (UI client). Commit 2 reverts alone (test only). Commit 1 reverts the commands, the allowlist and capability entries, the bindings and `manage_listening` together |

### Design notes and deviations

1. **`history_recent{limit}`** takes a `u32` and clamps it to `MAX_RECENT` (200); `history_albums` has no argument and returns up to `MAX_ALBUMS` (200). Caps live in the service, not in the UI, so a webview cannot request the whole table.
2. **An unnamed album is `title: null, artists: []`** (the `album_id` is kept). The UI decides the copy for it; the DTO never invents text.
3. **No session check.** The history answers while logged out: it is the listener's own local data (contract from 5a-2). A broken database reports the existing `STORAGE` code with the fixed message; a test proves port text does not cross IPC.
4. **Commands return plain arrays** (`PlayedTrack[]`, `HeardAlbumView[]`), no envelope: the state "unavailable" is a rejected command, "empty" is an empty array.
5. **`manage_listening` (new, `lib.rs`)** registers the history service, the turntable and the recorder, and is shared by `run()` and the idle-launch test. The poller, the auth service and the shelf service stay in the setup because they need the Spotify side.
6. **5.4 deviation stands**: no `tauri-driver`. The idle-launch test covers the "launching issues no play or pause" half; the shelf half of the smoke test is covered by the existing shelf container tests over `mockIPC` (slice 3). The Vitest vocabulary check is 5.4b.
7. A missing `limit` is a Tauri argument error and is not specially handled.

### Size note

About 816 authored lines against the 1,800 budget (801 added, 15 removed): about 570 are tests (service tests 402, idle-launch 168 including its seed helper, client tests 46). Code: the service and DTOs 139, wiring 27, client 10, config 8. Not trimmed. The contract estimated 600 for the commands; the idle-launch test and the client were extra.

### Contract and estimate for 5a-3b (history UI, vocabulary check, live check)

- **UI** (`ui/src/features/history/`): `historyState.ts` (pure: states `loading`, `empty`, `ready`, `unavailable`; formatting of the RFC 3339 text into a readable date and time, copy for an unnamed album such as "An album no longer on the shelf"), `historyStore.ts` (plain store as in auth and shelf; `refresh()` calls `historyApi.recent(50)` and `albums()` together; late answers dropped by an epoch counter), `HistoryContainer.tsx` (refresh on mount and when `turntable://state` reports `idle` after a non-idle phase, through `ipc/events.ts`), `HistoryView.tsx` (two lists: "Heard in full" and "Recently played"; structure only with the neutral tokens), `history.css`; mounted below the shelf in `App.tsx`. Error copy comes from `IpcFailure`; retry re-runs `refresh`.
- **5.4b**: a Vitest vocabulary test across the history views in every state (no "playlist", no "queue"), following the pattern in the shelf and turntable view tests.
- **Live check** (needs the user; Spotify is not required for the history itself): launch the built app, confirm the history renders below the shelf from the local database (empty on a first run), put a record on and back and see it appear without a restart, and confirm nothing plays on launch.
- **Estimate**: about 900 authored lines (state and store ~230 plus ~200 tests, container ~60 plus ~100, view ~110 plus ~150, App wiring and vocabulary ~50). History runs 1.5x to 2x high on tests, so plan for roughly 1,100 to 1,400, inside the 1,800 budget as one PR.

### Remaining

5.3b (history UI), 5.4b (vocabulary check), then 5b (gated on the design brief). Delivered by slice 5a-3b below.

## Slice 5a, part 3b: History UI and the vocabulary check (tasks 5.3b and 5.4b) - COMPLETE; 5.3 and 5.4 DONE; slice 5a DONE except the live check

Mode: Strict TDD. Branch: `feat/m1-history-view` (from `main` at 35a906a, which includes 5a-3a = PR #23). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: this part landed at 1,463 (1,459 added, 4 removed, against `main`; no generated files, lockfiles or docs). The app was not launched, nothing was played and Spotify was not called.

### Completed tasks

- [x] 5.3b `ui/src/features/history/`: `historyState.ts` (pure), `historyStore.ts`, `HistoryContainer.tsx`, `HistoryView.tsx`, `history.css`; mounted below the shelf in `App.tsx`
- [x] 5.4b Vitest vocabulary check across every history view state (`historyVocabulary.test.tsx`)
- [x] 5.3 and 5.4 (all halves are in). Remaining for slice 5a: only the live check below; then 5b (gated on the design brief)

### Commits

1. `feat(ui): add the history state and store` (about 650 authored lines: state 118 + 199 tests, store 63 + 270 tests; additive, full CI set green on its own)
2. `feat(ui): show the listening history below the shelf` (about 813 authored lines: view 121 + 202 tests, container 54 + 196 tests, css 64, vocabulary 98, `App.tsx` and `App.test.tsx` 78; full CI set green on its own)
3. `docs(openspec): record slice 5a-3b progress and complete tasks 5.3 and 5.4` (this file and tasks.md)

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| `historyState` (formats, `stateFromAnswers`, `stateFromFailure`) | compiling stubs (formats returned `""`, answers returned `empty`, failure returned `loading`): 16 of 17 failed on assertions; 1 passed vacuously (an empty answer is empty) | 17/17 first run | `formatInstant` extracted so both formats share the unreadable-text rule; prettier |
| `returnedToIdle` (pure) | stub returning `false`: 5 of 10 failed (the "true" cases); the 5 "false" cases passed vacuously | 10/10 | none |
| `historyStore` | stub store that never reads: 11 of 13 failed; 2 passed vacuously (starts loading, an unsubscribed listener hears nothing) | 13/13 first run | none |
| `HistoryView` | stub rendering `null`: 14 of 15 failed; 1 passed vacuously (no alert when nothing failed) | 15/15 | `Entry` shared by both lists instead of two identical components |
| `HistoryContainer` | stub rendering `null`: 10 of 10 failed (all container tests; 1000 ms timeouts) | 10/10 after one test fix (`[...commands].sort()` mutated the list the payload lookup used) | none |
| App wiring | the four new App tests against an App without the history: 3 of 4 failed; the "hidden while a record is on the platter" test passed vacuously and was then strengthened with a `hidden: true` visibility assertion (not re-run red before wiring) | 12/12 in `App.test.tsx` | `App` doc comment |
| 5.4b vocabulary | written after the view, passes by design (the view copy already existed); non-vacuity is proven inside the file: a play titled "Road trip playlist" and an `aria-label="Up next in the queue"` are both caught by the same helper | 22/22 | none |

Totals: Vitest 330 to 421 (+91: state 27, store 13, view 15, container 10, vocabulary 22, App 4), 25 files. RED against stubs: 16 + 5 + 11 + 14 + 10 + 3 = 59 new tests failed, 10 passed vacuously (1 + 5 + 2 + 1 + 1).

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `pnpm -C ui exec vitest run src/features/history`: 87 passed in 5 files. `pnpm -C ui exec vitest run src/App.test.tsx`: 12 passed |
| Full command | per commit (both code tips): `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features`, `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test` (commit 1: 22 files, 370; commit 2: 25 files, 421), `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe` (187 lib + 3 `drop_needle_args` + 2 `idle_launch` + 9 `side` example), bindings clean: all exit 0. Commit 1 was checked with the commit 2 files moved out of the tree |
| Runtime harness | The container tests run the real store, `ipc/client` and the `turntable://state` listener over `mockIPC` with events; the App tests run the whole window (auth, shelf, turntable, history) with a stateful fake backend, including a record put on and back with the history changing in between. The built app was not started; the live check is below |
| Rollback boundary | Commit 2 reverts alone (views, container, css, App wiring, vocabulary test) and leaves the additive state and store of commit 1. Commit 1 reverts alone once commit 2 is gone |

### Design notes and deviations

1. **States.** `loading`, `empty` (both lists empty), `ready` (at least one list has entries; a list with none says so itself) and `unavailable` (a rejected read with nothing shown). "Empty" and the per-list empty lines were added so a first run does not show two bare headings. A failed refresh over a `ready` history keeps the lists and shows an alert with a retry if the error is retryable (the shelf pattern).
2. **Refresh does not flash.** `refresh()` keeps whatever is on screen while it reads; only an `unavailable` history goes back to `loading` on retry. An epoch counter drops an answer, or a failure, that arrives after a newer read began.
3. **Trigger.** `returnedToIdle(previous, next)` is true when the turntable is idle now and was not idle before; the first state seen counts as not idle, because a record may have been on the platter when the window started and its put-back would otherwise be missed. The cost is at most one extra local read. Repeated idle states read once.
4. **Placement.** The history lives inside the same `hidden` wrapper as the shelf, so it gives the window to the turntable while a record is on the platter (the container stays mounted, so the idle refresh still runs). The contract said "below the shelf"; hiding it with the shelf is a small addition. Whether the history deserves its own panel belongs to the 5b design gate.
5. **Dates.** `Intl.DateTimeFormat("en-US")` in the listener time zone (`Oct 8, 2026` for albums, `Oct 8, 2026, 3:04 PM` for plays); text that cannot be read becomes "At an unknown date" or "At an unknown time" instead of an invented value. The `<time>` element keeps the backend RFC 3339 text in `dateTime`. The time zone is injectable so tests are deterministic. The format is hard-coded to English, like the rest of the copy.
6. **Neutral copy.** "An album no longer on the shelf" (the DTO sends `title: null`) and "An unnamed track" (rows stored before migration 002 have an empty title). The DTO never invents text; the state does.
7. **Logged out.** The history is shown whatever the Spotify session is (local data, contract from 5a-2); it never listens to `auth://changed`.
8. **No new IPC.** The container uses `historyApi` from 5a-3a (`recent(50)`, `albums()`) and `onTurntableState`; nothing here can start sound, and a test asserts the only commands sent are the two history reads.
9. **Vocabulary check (5.4b)** scans text and the `aria-label`, `title` and `alt` attributes of every view state for `/playlist|queue/i`, and also asserts that the lists use "Heard in full" and "Recently played".
10. **Not done here (as scoped).** Tasks 5.5 and 5.6 (design gate and retro window), and the live check.

### Known limits (not defects of this slice)

- "Recently played" changes only when the shell poller stores new plays (at startup and every 15 minutes), so a refresh at put-back usually shows new albums but not new plays until the next poll after it.
- "Heard in full" shows only complete listens; the row is written at the last runout, so it is already stored when the record is put back and the idle refresh finds it.

### Size note

About 1,463 authored lines against the 1,800 budget (1,459 added, 4 removed): about 970 are tests (66%). By area: state 118 + 199 tests, store 63 + 270 tests, view 121 + 202 tests, container 54 + 196 tests, css 64, vocabulary 98, App 78. Not trimmed. Commit 1 is a valid split point.

### Checklist for the live check (needs the user; Spotify is not required for the history itself)

1. Launch the built app. Expect the window to open with nothing playing, the shelf, and below it "Listening history" (on a first run: "Nothing has been played yet...", no lists).
2. Put a record on the turntable. Expect the shelf and the history to disappear while the turntable shows; no sound until the needle is dropped.
3. Play a record through every side to the last runout (or seed the database), then press "Put back in the sleeve". Expect the shelf back and, without restarting, "Heard in full" listing the album with today's date.
4. Put a record on, play part of one side and put it back. Expect no new entry in "Heard in full".
5. With Spotify connected, wait for (or restart to trigger) the poll. Expect "Recently played" to list tracks newest first, each with artists and a date and time.
6. Remove an album that was heard in full from the saved albums in Spotify and sync the shelf. Expect the entry to read "An album no longer on the shelf", with its date.
7. Tab through the window. Expect focus to reach "Try again" only when an error is showing, and no screen to say "playlist" or look like a queue.

### Live check outcome (slice 5a, 2026-10-08)

Passed with the user present and the Spotify desktop client as the device:

- First launch: "Listening history" below the shelf with the first-run message, and nothing played.
- An EP (two sides) played to its last runout, but the user dragged Spotify's seek bar to near the end of every track. It was correctly not logged as heard in full: each drag is a forward jump, the equivalent of lifting the needle and setting it down further along the groove.
- A single (side A with one track, side B blank) played through and put back appeared under "Heard in full" with the date, without a restart. The last-side runout offered no flip, and the blank side showed as "Side B, blank".
- "Recently played" listed the Spotify plays newest first, with artists, date and time.

### Remaining

5b (tasks 5.5 and 5.6, gated on the design brief and needing the user).

## Slice 5b-1, part 1: palette tokens and art tooling (tasks 5.7 to 5.12) - COMPLETE; 5.13 to 5.16 remain for part 2

**Split as merged:** PR #27 (5b-1a, `feat/m1-art-tooling-a`) carried tasks 5.7 to 5.11. Task 5.12 (commit 2ec2373, the first-pass generators and `art:gen`) was committed on `feat/m1-art-tooling` after that split point and lands with 5b-1b (see the next section). The text below is the original record of part 1.

Mode: Strict TDD. Branch: `feat/m1-art-tooling` (from `main` at f91582f, which includes the 5b plan = PR #26). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: part 1 landed at about 1,853 authored lines (1,876 added and 3 deleted against `main`, minus the 23 lines of `layout.json` data; generated PNGs, the lockfile and `tokens.css` are not counted), so the work stopped at the commit boundary below instead of growing to the full 5b-1 scope. The app was not launched and nothing was played.

**Split recommendation.** Part 1 (this branch, tasks 5.7 to 5.12) is a self-contained PR: the palette tokens, the PNG, palette, drawing, layout and quantize modules, the two first-pass generators, `art:gen` and the committed `design/art/generated/` sheets. Part 2 (5.13 to 5.16: `art:build`, `art:approve`, `art:check`, `art:mockup`, the CI step, the README) needs about 900 more authored lines and starts from this branch. The G1 mockup (`art:mockup`, 5.15) therefore belongs to part 2; a scratch preview of the first-pass sheets with a placeholder cover was rendered outside the repository only so the look could be judged early.

### Completed tasks

- [x] 5.7 `build-tokens.test.ts` and the tokens: `color.ink/shade/sage/mist` plus the aliases `outline`, `display`, `device`, `highlight`, `on-dark`, `on-light`; `tokens.css` regenerated
- [x] 5.8 `pngjs` dev dependency; `art/png.mjs` (decode, encode with fixed settings, `pixelHash`), `art/palette.mjs` (tones read from `tokens.json`, violation finder, snap by brightness), fixture PNGs
- [x] 5.9 `art/draw.mjs`: midpoint circle and ellipse, scanline-filled masks, stepped-corner rectangles, edge, erode, bevel (plain and round), raise and sink, Bayer 4x4 dither, orphan and doubled-pixel finders, `toImage`
- [x] 5.10 `design/art/layout.json` and `art/layout.mjs` (reader, validator, `centreOf`)
- [x] 5.11 `art/quantize.mjs` (alpha-weighted box downscale, snap to the four tones)
- [x] 5.12 `art/sheets/chassis.mjs`, `record.mjs`, the sheet registry, `art/gen.mjs` (`art:gen`), and `design/art/generated/{chassis,record}.png`
- [ ] 5.13 to 5.16: part 2 (below). 5.17 (gate G1) is the user's and follows the mockup

### Commits

1. `feat(design): add the four palette tones and their role aliases as tokens` (99c7276; 51 authored lines: 39 of test, 12 of token data)
2. `feat(ui): read and write art PNGs and check them against the palette` (7f5741d; 155 authored lines with tests, four fixture PNGs, `pngjs` and the lockfile)
3. `feat(ui): add the pixel drawing primitives for the art generators` (0918f90; 662 with tests)
4. `feat(design): add the art layout and its validator` (8f35273; 264 with tests, 23 of them data)
5. `feat(ui): add the quantizer that turns a reference into a four-tone draft` (f793a27; 127 with tests)
6. `feat(ui): generate the first-pass chassis and record sheets` (2ec2373; 618: about 220 for the generators, `art:gen` and the draw additions, about 400 of tests; 2 generated PNGs)

Each of the six commits passed the full CI set on its own (all 11 steps exit 0, bindings clean). `art:check` does not exist yet, so it was not part of the set.

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.7 tokens | `build-tokens.test.ts` (11 tests) against the old `tokens.json`: 10 failed, 1 passed vacuously (the guard that the placeholder tokens stay) | `tokens.json` plus `pnpm tokens`: 11/11 | `$description` rewritten |
| 5.8 png and palette | compiling stubs (`""`, `[]`, `0`): 15 of 19 failed; 4 passed vacuously (round trip of an empty image, transparent colour ignored, two clean fixtures) | 19/19; the pinned fixture hash was computed from the implementation (a placeholder value had made the test fail first) | unused variable and a 100-column line fixed for lint |
| 5.9 draw | compiling stubs: 27 of 35 failed; 8 passed vacuously (out-of-bounds writes ignored, empty-list properties) | 33/35 on the first run; the two failures were real: the property test over every radius 2 to 70 found that the midpoint circle of radius 35 emits an L-shaped doubled pixel at the 45 degree seam (fixed in `circlePoints`, which also makes radius 1 a plus), and one expectation of mine had a typo | long lines split; `bevel` neighbour lookups share `opens`; `rectMask` condition simplified |
| 5.9 raise, sink | stubs: 3 of 3 failed | 3/3 | none |
| 5.9 round bevel | stub (no `centre` option): 1 of 3 failed (clean arcs on a radius 31 disc); 2 passed vacuously because the plain rule agrees on small discs | 3/3 | typed `NO_CENTRE` default so the optional option type-checks |
| 5.10 layout | stubs: 14 of 14 failed | 14/14 after one correction of my expectation (a bay moved to y 190 also overlaps the target light) | line widths |
| 5.11 quantize | stubs (identity): 6 of 7 failed; 1 passed vacuously (same size is the identity) | 7/7 | test helpers formatted |
| 5.12 sheets | stubs (blank canvases): 20 of 25 failed; 5 passed vacuously (frame sizes, `findViolations` on an empty canvas, renderSheets reproducibility of an empty map) | 25/25 after three real fixes found by the tests: orphan pixels from the staircase bevel on discs (round bevel), a test point that lay inside the platter, and strobe dots that broke quarter-turn symmetry on exact half-pixel ties (`snap` now rounds ties outward); hashes pinned after eyeballing the render | `bevel`, `raise` and `sink` doc comments |
| 5.12 `art:gen` | no stub (module missing): 3 of 3 failed | 3/3 | none |

Totals: Vitest 421 to 542 (+121 in the new files: tokens 11, png 8, palette 11, draw 41, layout 14, quantize 7, sheets 26, `art:gen` 3). RED against stubs: 10 + 15 + 27 + 3 + 1 + 14 + 6 + 20 + 3 = 99 new tests failed, 22 passed vacuously (draw counts only the three raise/sink and round-bevel tests added after the first 35). No Rust change, so the Rust counts are unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run scripts`: all files under `ui/scripts` passed (`pnpm -C ui test`: 35 files, 542 tests) |
| Full command | per commit, the CI set: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features`, `cargo doc --workspace --exclude elepe --no-deps --all-features` with `-D warnings`, `pnpm -C ui tokens:check`, `lint`, `typecheck`, `test`, `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe`, bindings clean: all exit 0 on each of the six code commits |
| Runtime harness | `pnpm -C ui art:gen` was run for real: it writes `design/art/generated/chassis.png` (200x300) and `record.png` (125x125); the `art:gen` tests run it as a child process twice (byte-identical files) and compare its pixels with the generators and with the committed files. A scratch composite at 3x with a placeholder cover was rendered and inspected. The app was not started |
| Rollback boundary | Commits revert in reverse order. Commit 6 (generators, `art:gen`, generated PNGs) reverts alone; commits 2 to 5 are additive modules nothing imports yet; commit 1 only adds tokens |

### Design notes and deviations

1. **Hashes are over pixels, not file bytes.** `pixelHash` hashes `WxH:` and the RGBA bytes with fully transparent pixels canonicalised, so a different zlib, or an editor that re-encodes a PNG, is not a "change". The design says "regenerating reproduces `generated/` byte for byte"; `art:check` (part 2) will compare pixel hashes, and `art:gen` is also byte-identical on one machine (tested). `review.json` and `base.sha256` (part 2) will use the same hash.
2. **Palette snapping is by brightness (Rec. 601 luma), not RGB distance**, so an AI reference in other hues keeps its light and dark areas. Tones that are exactly in the palette map to themselves.
3. **Circle quality is a tested property.** Every midpoint circle from radius 2 to 70 has no orphan and no doubled (L-shaped) pixel; radius 35 needed a fix. Round shapes are bevelled by direction from their centre (a 120 degree light arc, a 120 degree dark arc, 60 degree mid arcs) because the 4-neighbour rule flickers along a staircase.
4. **Sheet contract.** Each sheet exports `name`, `count`, `frame(layout)`, `anchor(layout)`, `draw(layout)` (an indexed canvas) and `generate(layout, palette)`. `art:build` (part 2) reads frame, count and anchor from it for `manifest.json`.
5. **Stray pixels are tested.** For both sheets, no tone has an orphan pixel, except the 60 strobe dots of the chassis, which are asserted to be exactly the isolated MIST pixels, on the rim band and symmetric under a quarter turn.
6. **The chassis bakes first-pass stand-ins** for parts that later sheets own (static strobe dots, key caps, display glints, the target light slot). They keep the first mockup readable as a device; the `strobe`, `keys` and `display-frame` sheets of 5b-3 overlay them. The record sheet has no sheen (a separate sheet).
7. **No tonearm yet.** The arm base, pivot and rest anchor exist; the arm itself comes from the organic pipeline in 5b-3, so the first mockup shows the arm base only.
8. **Layout values are first guesses** (200x300, display 180x40, platter 137, record 125, label 39, bay 76x76 at the lower right, keys at the lower left). They settle at G1.
9. **Odd diameters only** for round layers: the validator requires odd sizes concentric on the spindle, so each circle has a middle pixel.
10. **`art:gen` takes `--out <dir>`** (used by its tests); with no argument it writes `design/art/generated/`.
11. `design/art/generated/` PNGs are committed as the design says; `assets/sprites/` holds nothing and the UI does not use the sheets.

### Remaining (part 2 of 5b-1, about 900 authored lines)

- 5.13 `art/build.mjs` (`retouched/` wins over `generated/`, copies to `ui/src/assets/sprites/`, writes `manifest.json`, integrates approved sheets only, lists pending ones)
- 5.14 `art/approve.mjs`, `art/check.mjs`, `design/art/review.json` (approval stores the pixel hash and date; check fails on off-palette PNG, regeneration mismatch, stale assembled sprites, integrated sheet without an approval, stale retouch)
- 5.15 `art/mockup.mjs` (`art:mockup`) into a gitignored folder, `art:build|mockup|approve|check` scripts, `.gitignore` entries for `design/art/reference/` and the mockup folder
- 5.16 `art:check` in `.github/workflows/ci.yml`; `design/art/README.md`
- 5.17 gate G1 (the user): review the mockup at 3x

Part 2 was delivered in the section below.

## Slice 5b-1, part 2 (5b-1b): approval gate, mockup, CI (tasks 5.12 to 5.16) - COMPLETE; 5.17 (gate G1) is the user's

Mode: Strict TDD. Branch: `feat/m1-art-tooling`, merged with `main` (3934ec4, which has PR #27 = 5b-1a = 5.7 to 5.11) by `0040b38`, so the diff against `main` holds only 5.12, the docs and this work. Chain strategy: stacked-to-main. Review budget 1,800 authored lines: the branch is at **1,978 authored lines** against `main` (+1,976 and -2, excluding PNGs, markdown, `manifest.json` and `review.json`), of which 5.12 (commit 2ec2373, delivered before this part) is 620 and the new work 5.13 to 5.16 is about 1,360. Stopped at the last clean green commit; nothing was trimmed. The app was not launched, nothing was pushed.

### Completed tasks

- [x] 5.12 (commit 2ec2373, from the previous batch): generators, `art:gen`, `design/art/generated/`
- [x] 5.13 `art/workspace.mjs` (folders, `resolveSheet`, review file, size and palette problems, `isMain`) and `art/build.mjs` (`planBuild`, `buildSprites`, `describePlan`); `ui/src/assets/sprites/manifest.json` committed (empty: nothing is approved yet)
- [x] 5.14 `art/approve.mjs`, `art/check.mjs`, `design/art/review.json` (empty), test fixtures in `art/testbed.ts`
- [x] 5.15 `art/mockup.mjs` (`art:mockup`) and the `art:build|mockup|approve|check` scripts (each script is wired in the commit that adds it, not all in the mockup commit); `.gitignore` entries for `design/art/reference/` and `design/art/mockup/`
- [x] 5.16 `art:check` step in `.github/workflows/ci.yml` (not run: no push); `design/art/README.md`
- [ ] 5.17 gate G1: the user reviews the mockup (paths below)

### Commits

1. `feat(ui): add art:build to integrate approved sheets` (f319cbd; 361 authored lines)
2. `feat(ui): add art:approve and art:check as the gate for the sprites` (6484eaa; 511)
3. `feat(ui): add art:mockup to judge the sheets in context at 3x` (b0b2fcf; 506)
4. `ci: run art:check beside tokens:check and document the art workflow` (747740b; 2 authored lines plus the README)

Each of the four commits passed the full CI set on its own, now including `pnpm -C ui art:check`: `cargo fmt --all --check`, `cargo clippy --workspace --exclude elepe --all-targets --all-features -- -D warnings`, `cargo test --workspace --exclude elepe --all-features`, `cargo doc` with `-D warnings`, `tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo clippy -p elepe --all-targets -- -D warnings`, `cargo test -p elepe`, and the ts-rs bindings stayed clean (all exit 0).

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.13 build | 9 tests written against compiling stubs (`planBuild` empty, `describePlan` `[]`, `resolveSheet` null): 9 of 9 failed on assertions | 9/9 on the first run after implementation | typed the options with JSDoc (`Dirs`, `Sheet`) because fake sheets in the tests did not type-check against the inferred registry type; no behaviour change |
| 5.14 approve and check | 24 tests against stubs (`approveSheet` returns `{}`, `checkArt` returns `[]`): 22 failed; 2 passed vacuously (a consistent workspace and the committed workspace both pass an always-empty check) | 24/24 on the first run | `manifestText` extracted from `build.mjs` for `check`; `sizeProblem`, `paletteProblem`, `baseFile`, `pngFiles` placed in `workspace.mjs` |
| 5.15 mockup | 19 tests against stubs (blank images, empty screen list): 18 failed; 1 passed vacuously (the cover at two sizes agrees when both are all zeros) | 19/19 on the first run; the rendered 3x images were then inspected by eye | long lines wrapped to 100 columns; one test point moved off the record onto bare chassis |
| 5.16 CI and README | no test: one workflow step and documentation (triangulation skipped: structural, a single possible output) | the full CI set including `art:check` passes locally | n/a |

Totals: Vitest 542 to 594 (+52: build 9, approve 10, check 14, mockup 19). RED against stubs: 9 + 22 + 18 = 49 new tests failed, 3 passed vacuously. No Rust change: `cargo test --workspace --exclude elepe --all-features` 299 passed, `cargo test -p elepe` 187 lib plus 3, 2 and 9 in the other targets, all passed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run scripts/art`: 13 files, 162 tests passed. `pnpm -C ui test`: 39 files, 594 passed |
| Runtime harness | `pnpm -C ui art:build` run for real (both sheets pending, empty manifest), `art:check` run for real (`art:check: ok`), `art:approve` without a sheet prints the usage and exits 1, `art:mockup` run for real and the images inspected. The approve and build paths are covered end to end by tests on temporary workspaces; no approval was recorded in the repository (that is the user's) |
| Rollback boundary | The four commits revert independently in reverse order. Commit 2 depends on commit 1 (`check` reuses `planBuild`); the mockup commit only reads the workspace; the CI step reverts alone |

### Mockup output (for gate G1)

`pnpm -C ui art:mockup` writes three 600x900 PNGs (the 200x300 base at 3x, transparent outside the stepped body corners) into the gitignored `design/art/mockup/`:

- `C:\elepe\design\art\mockup\04-sleeve.png`: the record is in its sleeve; the platter is empty, the sleeve cover sits in the bay, the display shows placeholder boxes for title, artist and side list
- `C:\elepe\design\art\mockup\05-cued.png`: the record is on the platter with the placeholder cover through the label hole and the same cover in the bay; no tonearm (only the arm base)
- `C:\elepe\design\art\mockup\06-playing.png`: as cued with the label turned 40 degrees and a progress bar box in the display; the strobe dots and sheen are not animated here

The other brief screens are listed by the command with the reason they wait (lid, shelf design, tonearm).

### Design notes and deviations

1. **Approval file shape**: `review.json` is `{ "sheets": { "<name>": { "sha256", "date" } } }`, and `sha256` is the pixel hash (as in part 1), so it survives a re-encoded PNG. Approvals of changed pixels read as "changed since it was approved" and leave the sheet pending.
2. **`art:approve` writes `retouched/<sheet>.base.sha256`** when a retouched sheet is approved and the file is missing (nothing else creates it, and the design leaves it open). A stale base blocks the approval until `--rebase`. A retouch with no generated sheet (organic parts) needs no base.
3. **`art:check` rules** are those of the design plus three: a PNG of the wrong size, a generated PNG with no generator and a sprite with no sheet. A retouch without a base file is a problem only when a generated sheet exists.
4. **Sheets are rows**: the expected PNG size is `frame.w * count` by `frame.h`; `art:build` leaves a wrong-sized PNG pending and `art:check` names it.
5. **`art:build` removes** sprite PNGs that are no longer integrated, so withdrawing an approval cannot leave a stale sprite behind (the committed manifest is empty today).
6. **Mockup scope**: only screens 04, 05 and 06 can be composed from the chassis and record sheets; 01, 03, 07, 08 and 09 need art that does not exist, and 02, 10, 11 and 12 reuse these images with other display text, so they are skipped with a reason rather than duplicated. The sheets used are the winner of retouched over generated whether or not approved, since the mockup is how the user decides.
7. **Cover rendering**: the cover is drawn at the output resolution (smooth, its own colours) under the record, which cuts it to the label hole; a test checks that every opaque record pixel wins over the cover and that nothing but the cover areas leaves the four tones. It keeps the "own pixels" rule of the brief.
8. **Ignore rules**: the mockup folder is `design/art/mockup/`. The design lists editor sources under `design/art/source/`, but the user's `design/art/chassis.pxo` (Pixelorama) appeared untracked in the working tree during this work. It was left alone and is not part of any commit.
9. **Scripts are wired per commit** (`art:build` with build, `art:approve` and `art:check` with their commit, `art:mockup` with the mockup), not all in task 5.15.
10. The `.mjs` scripts are type-checked only as inferred JS; the shared types (`Dirs`, `Sheet`) are JSDoc typedefs in `workspace.mjs`.

### Size note

1,978 authored lines against `main` (limit 1,800): 5.12 carried over from the previous batch is 620, the new work about 1,360. Roughly 55% are tests (build 125, approve 115, check 135, mockup 253, testbed 70, plus the sheet tests). The four new commits are valid split points, each green alone; a split at commit 2 would give 5b-1b = 5.12 + 5.13 + 5.14 (about 1,490) and 5b-1c = the mockup and CI (about 510). Otherwise recommend `size:exception` for the 178 lines over.

### Remaining

5.17, gate G1 (the user): review the three mockup images at 3x and decide base window size and layout, icon and wordmark, the CRT look and where the accessible-font and CRT toggles live; record the decisions here. 5b-2 starts after that.

## Slice 5b-1, G1 round 1 (scope amendment from the maintainer's review of the first mockups) - ART HALF COMPLETE; UI half planned in 5b-4 and 5b-5; 5.17 stays open

Mode: Strict TDD. Branch: `feat/m1-art-g1-round1` (from main 2c9bd70). Chain strategy: stacked-to-main. Review budget 1,800 authored lines: this batch is **947 authored lines** against `main` (+784 and -163 in `ui/scripts/art/`, excluding PNGs, markdown, `layout.json` data and `.gitignore`). The app was not launched, nothing was pushed, and the maintainer's `design/art/generated/chassis.pxo` was not touched (it is now ignored by the new `.gitignore` rule).

### G1 decisions (round 1), 2026-10-09

1. The track list lives on the back of the sleeve: pressing the sleeve in the bay pulls it out, enlarged over the device, and turns it over to show the sides (A, B, C, D, grouped by disc) with their tracks. Choosing there follows today's rules (unconfirmed when cued or at runout, confirmation mid-side with the needle up), then the sleeve returns to the bay. Fluid, legible motion; instant under reduced motion; keyboard and screen-reader accessible. The display keeps only the title (marquee), time and notices.
2. The shelf (platter empty, no record loaded) is a crate: one large cover at a time, flipped through like a record-store bin, keyboard operable.
3. The centre label is a derivative of the cover: crisp edges, 4 to 5 colours extracted from the cover, style generated deterministically from the album id from generic archetypes (two-tone split, concentric rings, rim band, sunburst rays, offset stripe, solid with a large dot). The sleeve keeps the real cover. Palette wording: covers and cover-derived labels are the only full-colour elements.
4. Spacing: at least 3 to 4 art px of air between any text area and its border, and between top-bar buttons.
5. Record art is minimal: a plain dark disc, a subtle sheen and only the track-gap rings (one per track boundary of the side). No dense groove texture.
6. Strobe dots are 2 x 2 art px, fewer and more spaced.
7. The sleeve bay grows from 76 to 90 art px; the keys shrink and stay readable and well spaced.

Still pending for 5.17: the icon and wordmark, the CRT look, and where the accessible-font and CRT toggles live.

### G1 decisions (round 2), 2026-10-09

How it was judged: a temporary preview page, kept outside the repository, rendered `06-playing.png` with the `layout.json` text areas and live text in the real `GeistPixel-Square.woff2` from `geist` 1.7.2. CRT variants V1 to V5 were compared side by side on the display.

1. Base window size: 200 x 300 art px, confirmed.
2. Text size (T-B): Geist Pixel Square is drawn on a 38-unit grid (1000 upem; about half its outline coordinates fall on half-pixel offsets of the 76-unit font pixel), so one font pixel per art pixel blurs at 3x. Text renders at font-size (1000 / 38) x k device px, k = max(1, floor(9.5N / 19)), the largest k whose 19k cap height fits the text area. Every glyph edge lands on a whole device pixel; the text is crisp and smaller (cap height 19 device px, about 6 art px, at 3x). `layout.json` text areas unchanged. Atkinson Hyperlegible is sized to the same cap height.
3. CRT look (V4): one `ink` scanline on the last device row (y % N == N - 1) of every other art row (row % 2 == 0 within the display); one line every four art rows at 1x. Static. Text sits directly on the lines (no plain background behind the text areas); the CRT layer stays below live text. On by default. Rejected: every other device row, one line per art row, plain `shade` behind text, `sage` lines, an `ink` background.
4. Settings (C): a gear button in the top bar, left of the pin, opens a panel over the display with the accessible-font and CRT toggles; later settings (for example custom designs) go there too. The top bar keeps the pin, minimize and close; no separate font or CRT buttons.
5. Wordmark (W3): live text, all lowercase, "elepé". The product name is lowercase wherever the app shows it to users (wordmark, window title). Recorded as a decision only; nothing renamed in code or existing prose.
6. Icon: the three programmatic concepts (record from above, mini turntable, sleeve with record) were rejected.

Recorded in the app-shell spec ("Settings panel", "Optional CRT effect", "Legibility"), `design/brief/brand.md`, `design.md` and tasks 5.17b, 5.21, 5.24, 5.27, 5.28, 5.49 and 5.54.

Still pending for 5.17: the icon (Higgsfield references, then quantize with `quantize.mjs` and retouch). After 5.17, task 5.18 (the WebView2 zoom spike) needs the maintainer present to change Windows scaling.

### Completed tasks

- [x] 5.12a `layout.json` (bay 90 x 90, keys 34 x 28 and 20 x 20 with 6 px between them and 4 px to the bay, top bar 15 high, `sleeveBack` layer, `text` section) and `layout.mjs` (`MIN_AIR = 3`, text areas inside their container and apart from each other, bay and keys apart)
- [x] 5.12b chassis: 36 strobe dots of 2 x 2 px (ring turned half a step so no dot sits on an axis; symmetric under a quarter turn and a mirror), smaller key wells, bay of 90
- [x] 5.12c record (plain dark disc, lit rim, checkerboard sheen in two opposite wedges, no grooves, no label ring), new `rings` sheet (33 frames), new `dropOrphans` primitive, registry
- [x] 5.15a mockup: text boxes from the layout, label stand-in, four-track example (three rings), screen `04b-sleeve-back`
- [x] 5.17a these decisions recorded here and in `design.md`
- [x] 5.17b the G1 round 2 decisions recorded in the spec, the brief, `design.md` and here; 5.17 stays open for the icon
- [ ] 5.17 gate G1 stays open (see above)

### Commits

1. `docs(openspec): record the G1 round 1 decisions and plan the sleeve back, crate and derived label` (597a935; spec, brief, design, tasks, README palette wording and the `.gitignore` rule for stray `.pxo` and `.aseprite` files)
2. `feat(ui): enforce 3 px of air in the art layout and grow the sleeve bay to 90` (c1c872e)
3. `feat(ui): draw the strobe dots as 36 spaced 2 by 2 blocks` (319c7b3)
4. `feat(ui): make the record a plain disc and add a rings sheet for track gaps` (e31a0b9)
5. `feat(ui): show the label stand-in, track rings and the sleeve back in the mockup` (01fa5d7)

Commits 2 to 5 each passed the full CI set on their own (all 12 commands exit 0, including `art:check`; commit 1 is documentation only and was covered by the run of commit 2).

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.12a layout | 9 of 22 `layout.test.ts` tests failed (missing `MIN_AIR`, `text`, bay and key spacing rules) | 22/22 after `layout.mjs` and `layout.json` | removed the now-unused `overlaps` helper; `gap` and `inset` shared by layers and text |
| 5.12a/b chassis geometry | 2 of 36 failed (key cap inset, pinned hash) after the coordinates in the tests were moved to the new geometry | 36/36 with `KEY_INSET = 3` and the new hash | none needed |
| 5.12b strobe | 4 of 17 chassis tests failed (stray pixels in MIST, 60 dots instead of 36, no 144 pixels, spacing 1.75) | 17/17 on the first run after `strobeDots` (the pinned hash was then filled from the GREEN output) | `pairCentre` extracted; the hard-coded radius became `STROBE_RADIUS` |
| `dropOrphans` | 2 of 43 `draw.test.ts` tests failed (not a function) | 43/43 | none needed (two cases: stray dropped, pair and other tones kept) |
| 5.12c record, rings | 6 failed plus the new `rings.test.ts` unable to load (`rings.mjs` missing): old grooves and ring present, sheen absent, 30% of the body in shade, registry without `rings` | 41/41 after `record.mjs`, `rings.mjs` and the registry (the two pins were then filled from the GREEN output) | wedge mask split into `sheenMask` and `turnBetween` |
| 5.15a mockup | 15 of 27 failed (the label and ring wiring was missing; most fail on the half-renamed `coverDisc`), then 3, then 2 after fixing three mistakes in my own tests (a cream sample off the label, a bay sample under the pulled-out sleeve, a scale mismatch) | 27/27 | the label colours became named constants shared with the cover; `blit` gained a `from` column range |

Vitest 594 to 627 (+33 net). Cargo unchanged: `cargo test --workspace --exclude elepe --all-features` 299 passed; `cargo test -p elepe` 187 lib plus 3, 2 and 9 in the other targets, all passed.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run scripts/art`: 14 files, 195 tests passed. `pnpm -C ui test`: 40 files, 627 passed |
| Runtime harness | `pnpm -C ui art:gen` (writes `chassis`, `record`, `rings`), `art:check` (`art:check: ok`), `art:mockup` run for real and all four images inspected by eye |
| Rollback boundary | Commits 2 to 5 revert independently in reverse order; commit 2 (layout and chassis geometry) is the base of the others. Commit 1 is documentation |

### Decisions made

1. **Track-gap rings: runtime stacking of a pre-drawn `rings` sheet** (33 frames of 125 x 125, one 1 px `sage` midpoint circle each, radius 26 to 58). The UI will compute one radius per track boundary (task 5.42e) and stack one sprite per ring. Rejected: variants per track count (sides have 1 to 20+ tracks and the rings follow real durations), canvas or CSS circles (antialiased, off-palette, not reviewable art), baking rings into the record. Recorded in `design.md`.
2. **Text areas live in `layout.json`** (`text`: wordmark, pin, minimize, close, title, line, progress). Notice and time share one `line` area because the display shows one or the other; `sleeveBack` is a layer so the UI and the mockup share its rectangle.
3. **`MIN_AIR = 3`** is the enforced minimum; the committed layout uses 4 between text areas and 3 to 4 from borders. The top bar is 15 high so the 9 px buttons keep 3 px above and below.
4. **The label stand-in is mockup-only** (a two-tone split with a rim band and a dot, in the cover colours). The real seeded generator is UI work: tasks 5.42a to 5.42d.
5. **The record sheet keeps the lit rim but drops the label ring**; the `label-ring` sheet (5.31) owns the edge of the label.
6. **The sheen is a Bayer level 8 checkerboard in two opposite wedges**; lower levels would produce isolated pixels, so `dropOrphans` guards the wedge edges.
7. **The sleeve back sits below the display** (`sleeveBack` y 64, h 184) so the title, time and notices stay visible while it is open; it covers the platter and part of the bay, which is the "enlarged over the device" look.

### Deviations from the plan

- The task text said the record generator "needs the side's track boundaries"; instead the record has no rings and a separate `rings` sheet carries them (decision 1). `art:check`, `art:build` and the manifest treat it as one more sheet, so no tooling changed.
- The strobe dots are 36 in the chassis (static); the animated `strobe` sheet (5.31) will redraw them.
- Helper functions of the mockup (`ringRadiiFor`, `sleeveBackBoxes`, `labelDisc`) were written in the same step as their tests, and the composition wiring came after the first RED run; the RED run of that unit is therefore partly structural (see the table).

### Risks

- The palette extraction for the derived label reads cover pixels in the webview; it needs the image CDN to send CORS headers (checked in 5.42d, with a Rust fallback).
- A side with more than 17 tracks loses the 2 px ring separation (known, rare).
- 5b-4 and 5b-5 grow by about 600 and 900 lines and will likely split (see the forecast in `tasks.md`).
- The generated sheets `chassis`, `record` and the new `rings` changed, so an approval recorded earlier would drop to pending; `review.json` is still empty, so nothing is lost.

### Mockup output (for gate G1, regenerated)

`pnpm -C ui art:mockup` writes four 600x900 PNGs into the gitignored `design/art/mockup/`:

- `C:\elepe\design\art\mockup\04-sleeve.png`: record in its sleeve, empty platter, the 90 px bay holding the real cover, display boxes for title and line
- `C:\elepe\design\art\mockup\04b-sleeve-back.png`: the sleeve pulled out and turned over, below the display: label stand-in, title, artist and close boxes, sides A to D in two disc columns with four track boxes each
- `C:\elepe\design\art\mockup\05-cued.png`: plain dark record with the sheen, a four-track side (three rings), the two-tone label stand-in, 2 x 2 strobe dots, the real cover in the bay
- `C:\elepe\design\art\mockup\06-playing.png`: as cued with the label turned 40 degrees and a progress bar box in the display

### Remaining

5.17 (the user): the icon and wordmark, the CRT look and the toggle placement. Then 5b-2. The UI half of round 1 (tasks 5.42a to 5.42e, 5.46a to 5.46c, 5.47a) is planned for 5b-4 and 5b-5.

## Slice 5b-1, icon pipeline (tasks 5.17c and 5.17d) - COMPLETE; 5.17 waits for the maintainer's approval of the icon

Mode: Strict TDD. Branch: `feat/m1-icon-pipeline` (from `docs/m1-g1-round2` 3135118). This batch is **802 authored lines** (+788 and -14 in `ui/scripts/art/` and `tauri.conf.json`, excluding the six master PNGs and markdown): about 374 of code and 430 of tests. Nothing was pushed, `art:approve` was not run, and `src-tauri/icons/` was not touched.

### Completed tasks

- [x] 5.17c the v3 icon set: six four-tone masters at 16, 20, 24, 30, 32 and 36 px, drawn by the agent under the maintainer's direction (the glyph moved 1 px left in 30, 32 and 36 for optical centring) and approved by the maintainer as a set on 2026-10-10. Copied byte for byte from the git-ignored `design/art/reference/icon/v3/` into the tracked `design/art/icon/`
- [x] 5.17d the icon in the art pipeline: one approvable `icon` unit, `art:check`, `art:approve icon` and `art:build` know it, a hand-rolled `.ico` encoder, whole-factor upscales only, `bundle.icon` updated
- [ ] 5.17 gate G1 stays open until the maintainer approves and builds the icon (see Remaining)

### Commits

1. `feat(art): add an ICO encoder and whole-factor upscale for the app icon` (ebb7771; `ico.mjs`, `icon.mjs` size plan and outputs, with tests)
2. `feat(art): track the app icon masters and gate them in art:check, art:approve and art:build` (871fdb4; the six masters, `readMasters`, `iconHash`, `iconStatus`, `iconProblems`, `approveIcon`, `buildIcon`, the wiring in the three CLIs, testbed helpers, `tauri.conf.json`)
3. `docs(openspec): record the icon pipeline and close 5.17c and 5.17d` (this record, `tasks.md` and the icon section of `design/art/README.md`)

Commits 1 and 2 each passed the full CI set on their own (13 commands exit 0: `tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo fmt --all --check`, both `cargo clippy` runs with `-D warnings`, `cargo test --workspace`, both `cargo doc` runs with `-D warnings`, and the ts-rs bindings diff). Commit 3 is documentation only.

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.17d ICO encoder, upscale, size plan | `ico.test.ts` and `icon.test.ts` could not load (`ico.mjs` and `icon.mjs` missing): 2 files failed, no tests ran | 21/21 after `ico.mjs` and `icon.mjs`; then typecheck asked for non-null assertions on `Map.get` in the tests | none needed |
| 5.17d check, approve, build of the icon | 17 of 232 art tests failed (`iconHash`, `approveIcon`, `buildIcon` not functions; `art:approve icon` refused as an unknown sheet; the unknown-sheet message without `icon`) | 231/232: the one left was "passes on the committed workspace" (`icon/icon-16.png is missing` and five more), green once the six masters were copied; 232/232 | the icon tests reuse the testbed's `iconMasters` instead of their own helper; a test-only type annotation removed for typecheck |

Vitest 627 to 664 (+37). Cargo unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run scripts/art`: 16 files, 232 tests passed. `pnpm -C ui test`: 42 files, 664 passed |
| Runtime harness | `pnpm -C ui art:check` prints `art:check: pending icon: not approved` then `art:check: ok`; `pnpm -C ui art:build` lists the three sheets and the icon as pending and changes nothing. A trial approval and build in a scratch folder (outside the repository) produced the four files; Windows' WIC decoder read all 13 `.ico` frames (16 to 256) |
| Rollback boundary | Commit 2 reverts on its own (the masters, the gate and `bundle.icon`); commit 1 only adds modules nothing else imports until commit 2 |

### Decisions made

1. **The masters live in `design/art/icon/`** as `icon-<size>.png`, hand-made art edited in Pixelorama like a retouch. The authoring grids and the pre-scaled previews stay in the ignored reference folder.
2. **One approval for the set.** `review.json` records `icon` with a SHA-256 over `<size>:<pixel hash>` of the six masters in size order, so editing any master drops the icon to pending. `art:approve icon` goes through the same command as the sheets.
3. **Pending icon, placeholder icons.** While the icon is pending, `art:build` writes nothing and `art:check` leaves `src-tauri/icons/` alone, because the Tauri build needs some icon. `art:check` fails when an output built from the current masters is present without an approval, when the masters changed after the approval, and, once approved, when an output is missing or out of date. Outputs are compared by pixels (each `.ico` entry decoded), not by bytes.
4. **Entry order in `icon.ico`: 32 first.** `tauri-codegen` 2.6 embeds the first `.ico` entry as the default window icon on Windows (`image.rs`, `entries()[0]`), the same order `tauri icon` uses. Windows picks the best entry by size for each place regardless of order.
5. **PNG entries at every size.** The encoder writes only PNG payloads (Windows Vista and later); the `ico` crate that Tauri uses decodes them and checks their size against the directory.

### Deviations from the plan

- **No `128x128@2x.png`.** It is only read by macOS and Linux high-DPI bundles, it would equal `icon.png` (256), and listing it in `bundle.icon` before the first `art:build` would point Tauri at a file that does not exist yet. `bundle.icon` is `32x32.png`, `128x128.png`, `icon.png`, `icon.ico`: every file exists now (placeholders) and after the build (from the masters). `32x32.png` stays first because Tauri takes the first PNG as the window icon on Linux.
- The task text planned masters at 16, 24, 32, 48 and 64; the approved v3 set draws 16, 20, 24, 30, 32 and 36 and derives the rest (40 to 256) by whole factors.

### Risks

- The placeholder `icon.png` is 512 px; after `art:build` it is 256 px, which is what `tauri icon` would also write.
- `System.Drawing.Icon` (.NET Framework) treats the 256 entry's size byte 0 as 0 and falls back to 96; the shell and WIC read it as 256. Only legacy .NET code is affected.

### Remaining

The maintainer, from the repository root:

1. `pnpm -C ui art:approve icon`
2. `pnpm -C ui art:build` (writes `src-tauri/icons/icon.ico`, `32x32.png`, `128x128.png`, `icon.png`)
3. `pnpm -C ui art:check`, then commit `design/art/review.json` and `src-tauri/icons/`

That closes gate G1 (5.17). Then 5.18, the WebView2 zoom spike, which needs the maintainer present to change Windows scaling.

### Gate G1 closed, 2026-10-10

The maintainer ran the three commands. `review.json` records `icon` (SHA-256 `f70cf9b1…`, 2026-10-10), `art:build` wrote `src-tauri/icons/icon.ico` (13 sizes), `32x32.png`, `128x128.png` and `icon.png`, and `art:check` reports `ok` with nothing pending. Task 5.17 is done; 5b-2 starts with 5.18.

## Slice 5b-2: 5.18 WebView2 zoom spike, 2026-10-10 - DECISION: zoom

Branch: `feat/m1-window-and-preferences` (from `feat/m1-icon-pipeline`). The maintainer was present and changed Windows scaling and moved the window between monitors.

### Setup

A throwaway Tauri binary (kept outside the repository) opened one window with `WebviewWindowBuilder`, served a test page through a custom protocol and called `set_zoom(1 / scale_factor)` at start and on every `ScaleFactorChanged`. The page showed `design/art/mockup/06-playing.png` (the 3x mockup, 600 x 900) at 1:1 CSS size with `image-rendering: pixelated`, a 96 x 96 canvas with a 1 px checkerboard, Geist Pixel text at the T-B size (26.316 px) and a `devicePixelRatio` readout. The binary printed the client rectangle in physical pixels; a DPI-aware PowerShell capture (`CopyFromScreen`) grabbed exactly that rectangle and a script compared it pixel by pixel with the PNG and the expected checkerboard.

Two monitors: DISPLAY1 (1920 x 1080, above, the one whose scaling changed) and DISPLAY2 (1920 x 1080, primary, 100%).

### Results

| Case | Scale | Art pixels exact | Checkerboard exact | Page `devicePixelRatio` |
|---|---|---|---|---|
| Start | 100% | 539,640 / 539,640 | 9,216 / 9,216 | 1 |
| Windows scaling changed live | 125% | 539,640 / 539,640 | 9,216 / 9,216 | 1 |
| Windows scaling changed live | 150% | 539,640 / 539,640 | 9,216 / 9,216 | 1 |
| Moved to the 100% monitor | 100% | 539,640 / 539,640 | 9,216 / 9,216 | 1 |
| Moved back to the 150% monitor | 150% | 539,640 / 539,640 | 9,216 / 9,216 | 1 |

(Transparent mockup corners are excluded from the count.) No seams, no blur: every CSS pixel landed on one device pixel in every case. Geist Pixel text was crisp at every scale and identical between captures.

### Decision

**zoom.** `set_zoom(1 / scale_factor)` is the mechanism for 5b-2 to 5b-5; the fractional `--px` and canvas-scene fallbacks are not needed and later tasks stay as written.

### Findings that change later work

1. **Windows overrides a resize made inside the scale-change handler.** After `ScaleFactorChanged` the binary set the client to 760 x 900, but Windows then applied its suggested rectangle: 952 x 1127 at 125% and 1142 x 1353 at 150% (the old size times the new scale). The pixel mapping stayed exact; only the size was wrong. Moving to a lower-DPI monitor shrank it back. Task 5.20 now re-applies the inner size after Windows' resize and tests that order.
2. **The CSS viewport can be 1 px larger than the client** (953 x 1128 for a 952 x 1127 client at 125%), from rounding the 0.8 zoom. Layout must size from the art (`--px` and `layout.json`), never from `innerWidth` or `innerHeight`.
3. **ClearType colours the edges of the pixel font** (faint red and blue fringes on the glyph edges). The glyphs keep whole-pixel edges and the text is readable; this is the Windows default and is judged again at gate G3.
4. **A Tauri window in a Cargo example crashes on Windows** with `0xC0000139` (entry point not found): `tauri-build` embeds the Common Controls v6 manifest only into `[[bin]]` targets. Any future live harness must be a binary target, not an example.

### Remaining

5.19 onward (config defaults, window sizing, preferences, top bar with the settings button, fonts and palette CSS).

## Slice 5b-2a: window, preferences, fonts (tasks 5.19 to 5.26) - COMPLETE (8/8); 5.27 to 5.29 are 5b-2b

Mode: Strict TDD. Branch: `feat/m1-window-and-preferences` (from `feat/m1-icon-pipeline`, HEAD `0f48d7b` before this batch). Chain strategy: stacked-to-main. Review budget for this batch: 2,000 authored lines. The batch landed at **1,967 authored lines** (1,950 added, 17 removed; excluding `pnpm-lock.yaml`, the ts-rs binding, the vendored Unifont OTF and its licence, and markdown). The maintainer's boundary rule applied: after 5.26 the remaining tasks (5.27 font stack and text size ~200, 5.28 top bar ~500, 5.29 palette CSS ~100) cannot fit in the 33 lines left, so the batch **stopped at the 5.26 boundary**. 5b-2b is 5.27 to 5.29. The app was not launched, nothing was pushed, and no live check was run (gate G3 needs the maintainer).

### Completed tasks

- [x] 5.19 config defaults: `alwaysOnTop: false`, `visible: false`, `transparent: true`, `shadow: false` in `tauri.conf.json`; the opaque config adds `backgroundColor: "#1c211d"`. Both configs now carry the 200 x 300 art size as their nominal window size (the runtime sets the real one)
- [x] 5.20 `src-tauri/src/window.rs`: `pick_scale`, `Fit` (place, scale change, resize), `Surface` and `AlwaysOnTop` traits, `manage`
- [x] 5.21 `src-tauri/src/preferences.rs`: `Preferences` (defaults `false`, `false`, `true`), `PreferencesFile` (load, atomic save)
- [x] 5.22 `src-tauri/src/commands/preferences.rs` (`PreferencesService`, `preferences_get`, `preferences_set`), allowlist, capability permissions, ts-rs `Preferences` binding
- [x] 5.23 startup wiring in `lib.rs` (`manage_preferences`, the saved pin applied before the window is placed and shown); `tests/idle_launch.rs` unchanged and passing
- [x] 5.24 `preferencesApi`, `features/preferences/` (`preferencesStore.ts`, `startPreferences.ts`), `main.tsx` loads before the first render and sets `data-font` and `data-crt`
- [x] 5.25 `features/window/artScale.ts` (`artScale`, `trackArtScale`) and the root `--px`
- [x] 5.26 fonts: `geist` 1.7.2 and `@fontsource/atkinson-hyperlegible` added, GNU Unifont 18.0.01 vendored with its OFL text, `@font-face` and `@import` in `base.css`, CSP check
- [ ] 5.27 to 5.29 not started (5b-2b)

### Commits

1. `feat(shell): size the window to whole art pixels and show it only when it is ready` (833ffbc; 5.19 and 5.20, ~434 authored lines)
2. `feat(shell): keep the display preferences in a file and apply the pin before the window shows` (509eb1d; 5.21 to 5.23, ~868)
3. `feat(ui): load the display preferences before the first render and expose them as root attributes` (e1f2dfd; 5.24, ~440)
4. `feat(ui): derive the art pixel size from the window width and expose it as --px` (14bda07; 5.25, ~113)
5. `feat(ui): load Geist Pixel, Atkinson Hyperlegible and vendored Unifont from the app itself` (ee3b737; 5.26, ~110 plus the vendored font)

Each code commit passed the full CI set on its own (13 commands exit 0: `tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo fmt --all --check`, both `cargo clippy` runs with `-D warnings`, `cargo test --workspace` after the UI build, both `cargo doc` runs with `-D warnings`, and the ts-rs bindings diff). The docs commit is markdown only.

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.19 config | the renamed `default_window_is_transparent_hidden_and_not_always_on_top` and the extended opaque test: 2 of 8 `config_tests` failed (`alwaysOnTop` true; `visible` and `backgroundColor` missing) | 8/8 after editing the two JSON files | none |
| 5.20 `window.rs` | 9 tests against a compiling stub (`pick_scale` always 1, `resized` a no-op): 6 failed on assertions, 3 passed vacuously (small display, no monitor, resize before placement) | 9/9 | the order test (`the_size_is_put_back_after_windows_resizes_for_the_new_scale`) is the 5.18 finding as a test |
| 5.21 `preferences.rs` | 9 tests against a stub (`load` returns the defaults, `save` does nothing, CRT default false): 8 failed, 1 passed (the ts-rs export test) | 9/9 | the `.tmp` write-failure test (a directory in the temporary file's place) proves the previous file survives |
| 5.22 commands | compile-level RED: `PreferencesService` and `AlwaysOnTop` unresolved. The allowlist test extended first: `the_webview_may_call_exactly_the_app_commands_besides_window_controls` failed | 9/9 service tests; 8/8 config tests after `build.rs`, capability and handler edits | `#[allow(clippy::needless_pass_by_value)]` on the two commands (Tauri hands `State` over by value) |
| 5.23 wiring | compile-level RED twice: `window::open` unresolved in the new order tests, `manage_preferences` unresolved in `tests/preferences.rs` | window 11/11, `tests/preferences.rs` 4/4 (defaults, saved, broken file, set then relaunch), `tests/idle_launch.rs` 2/2 | none |
| 5.24 preferences UI | 3 `preferencesApi` tests failed (`undefined.get`), the store and start-up files could not load | 31 pass; one of my own tests corrected (the queued second change is sent a microtask later, so it waits a tick before asserting) | none |
| 5.25 `artScale` | the test file could not load (`artScale.ts` missing) | 7/7 | none |
| 5.26 fonts | 5 of 7 `fonts.test.ts` failed (no `@font-face`, no `@import`, no vendored file, no sources); the Vite-asset test passed because the dependency was added first, as the task orders | 7/7; `pnpm -C ui build` emits the Geist, Atkinson and Unifont assets | none |

Test counts: Vitest 664 to 697 (+33). Shell: 217 lib tests (new: 11 in `window`, 9 in `preferences`, 9 in `commands::preferences`), `tests/preferences.rs` 4 new, `tests/idle_launch.rs` 2 and `tests/drop_needle_args.rs` 3 unchanged. Other crates unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe --lib window`: 11 passed. `cargo test -p elepe --lib preferences`: 18 passed (9 file, 9 commands). `cargo test -p elepe --test preferences --test idle_launch`: 4 and 2 passed. `pnpm -C ui exec vitest run src/features/preferences src/features/window src/styles src/ipc/client.test.ts`: 5 files, 49 passed |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed (Vitest 46 files, 697) |
| Quality gates | the 13 commands listed under Commits, run through one script before each code commit |
| Runtime harness | Mock-runtime IPC: `tests/preferences.rs` invokes `preferences_get` and `preferences_set` with the exact payload the typed client sends (`{ preferences: {...} }`) through `get_ipc_response`, reads saved choices, survives a broken file and a relaunch. Build: `pnpm -C ui build` bundles the three font families. **Not run live**: the real window size, zoom, pin and fonts on screen (the mock runtime tracks neither always-on-top nor visibility nor zoom); that is part of gate G3 (5.56) |
| Rollback boundary | Commit 1 (`window.rs`, the two configs, the `MAIN_WINDOW` constant and the `window::manage` line in `lib.rs`) reverts alone but leaves the window hidden if the configs are not reverted with it. Commit 2 (`preferences.rs`, `commands/preferences.rs`, `tests/preferences.rs`, the allowlist and capability entries, `window::AlwaysOnTop` and `window::open`, `Preferences.ts`) reverts with the UI commits that call it. Commits 3 to 5 are UI only and revert independently in reverse order |

### Decisions made

1. **The scale-change handler only recomputes the zoom and the target.** The size is applied when the resize that follows arrives (`Fit::resized`), because the 5.18 spike showed Windows overwrites a size set in the handler. A flag (`awaiting_resize`) clears when a resize equals the target, so a window that is not resizable never fights a later resize. An empty size (minimised) is ignored.
2. **The scale uses the work area of the monitor the window is on** (`current_monitor`, falling back to the primary monitor, then 1x). The zoom in a scale-change event uses the event's scale factor, not the window's, which may lag.
3. **`Surface` and `AlwaysOnTop` are traits** so the order of the window calls is tested with a fake that records them: pin first, then size, zoom, show. The real window implements both. The tests say what the mock runtime cannot observe.
4. **Preferences errors reuse existing codes**: a failed write is `STORAGE` (retryable, fixed copy "Your display preferences could not be saved."), a window that refuses the pin is `UNEXPECTED` (fixed copy). No new `ErrorCode`, so the TypeScript union and the UI mapping are unchanged.
5. **`preferences_set` applies the pin first.** If the window refuses, nothing changes and nothing is saved. If only the write fails, the choice holds for the session (the window is pinned) and the error is reported.
6. **The UI store adopts what the backend answers**, and after a refusal it asks the backend what it holds (`get`) instead of guessing. Changes are queued so quick toggles apply in order. A failed load keeps the defaults, with the CRT effect on.
7. **Root attributes**: `data-font` is `pixel` or `accessible`, `data-crt` is `on` or `off`. 5.27 and 5.54 select on them.
8. **`artScale` has no upper cap.** It reads the truth of the window (Rust never exceeds 4); the floor and the minimum of 1 are tested, including 601 giving 3.
9. **Fonts**: `geist` does not export `GeistPixel-Square.woff2`, so `base.css` loads it by its `node_modules` path (the task said to adjust the path if it differed). Atkinson comes from `@fontsource/atkinson-hyperlegible` (`400.css` and `700.css`, which cover Latin and Latin Extended; Cyrillic, Greek and CJK fall through to Unifont). Unifont 18.0.01 (the BMP `.otf`, 5.3 MB, OFL 1.1 text from the source package, unmodified) is vendored; the webview downloads it from the app only when a glyph needs it. `.gitattributes` marks `*.otf` binary. The CSP is unchanged: `font-src` falls back to `default-src 'self'`, and a test fails if a `font-src` is ever added.
10. **The window title stays "Elepé"** (the G1 round 2 lowercase decision was recorded as a decision only; no rename is part of 5.19 to 5.26).

### Deviations from the plan

- **Mock-runtime test for 5.23**: the task asked for a mock-runtime test that the saved pin applies before the window shows. Tauri's mock runtime ignores `set_always_on_top`, visibility and zoom, so the order is tested against a fake window (`window::tests`), and the mock-runtime test (`tests/preferences.rs`) covers that the service the commands use starts from the file and that the IPC payload matches the typed client. The real order in `run()` is two adjacent lines (`manage_preferences`, then `window::manage`).
- **`serde_json` moved from a dev-dependency to a dependency** of the shell (the preferences file is JSON).
- **Task 5.26 path** differs from the design text (see decision 9); `design.md` and `tasks.md` were amended.
- **Nominal window size in the configs**: 420 x 640 became 200 x 300 (the art size). The runtime always sets the real size before showing, so this only matters if `window::manage` did not run.

### Issues found

- `cargo clippy` (`needless_pass_by_value`) rejects Tauri commands that take `State` by value; allowed on the two preferences commands with a comment. The other commands are `async` and do not trigger it.
- A listener on `WindowEvent::Resized` fires for our own resize too; the flag makes that a no-op.

### Risks

- **Unverified live**: that Windows delivers its own resize *after* the `ScaleFactorChanged` handler (the 5.18 spike observed the override but not the event order), and that `current_monitor()` already reports the new monitor inside the handler. If either is wrong the size would be wrong after a monitor move; the pure `Fit` makes the fix local. Checked at G3 with the monitor change.
- **Bundle size**: the Unifont OTF is 5.3 MB in the repository and in the app. Acceptable for a fallback face loaded on demand; a subset or woff2 conversion is possible later if it matters.
- **ClearType fringes** on the pixel font (spike finding 3) are judged at G3.
- `data-crt="on"` has no visual effect until 5.54, and `data-font="accessible"` none until 5.27; nothing reads the attributes yet.

### Remaining (5b-2b, estimated ~900 authored lines)

- [ ] 5.27 font stack, accessible-font attribute, `textSize(N, areaHeight)` (rule T-B)
- [ ] 5.28 `TopBarContainer` and `TopBarView` (settings, pin, minimize, close), `App.tsx` mounts it; `App` takes the preferences store from `main.tsx`
- [ ] 5.29 palette base CSS and the contrast check

## Slice 5b-2b: font stack, top bar, palette CSS (tasks 5.27 to 5.29) - COMPLETE (3/3)

Mode: Strict TDD. Branch: `feat/m1-top-bar-and-fonts` (from `feat/m1-window-and-preferences`, HEAD `ce78a77` before this batch). Chain strategy: stacked-to-main. Review budget for this batch: 2,000 authored lines. The batch landed at **about 1,115 authored lines** (1,090 added, 38 removed, minus 14 generated `tokens.css` lines; markdown excluded). UI only: no Rust, no dependency, no ts-rs change. Nothing was pushed and no live check was run (gate G3 needs the maintainer).

### Completed tasks

- [x] 5.27 `features/window/textSize.ts` (`textSize`, `trackTextSize`), font stacks and the accessible switch in `styles/base.css`, tracker called from `main.tsx`
- [x] 5.28 `features/window/{TopBarView,TopBarContainer}.tsx` and `topBar.css`, `windowApi` in `ipc/client.ts`, `App.tsx` mounts the bar and the drag region moves off `<main>`
- [x] 5.29 palette base in `styles/base.css`, placeholder semantic tokens pointed at palette tones, `styles/palette.test.ts`

### Commits

1. `feat(ui): set the text on whole device pixels with a Unifont fallback and an accessible face` (9d837f2; 5.27, ~302 authored lines)
2. `feat(ui): add the top bar with settings, pin, minimize and close and make it the drag region` (0aa9d5d; 5.28, ~678)
3. `feat(ui): paint the base with the palette and check every text pair against the contrast scenario` (89ddfaf; 5.29, ~134 plus 14 generated)
4. `docs(openspec): record slice 5b-2b progress and complete tasks 5.27 to 5.29` (markdown only)

Each code commit passed the full CI set on its own (12 commands exit 0: `tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo fmt --all --check`, both `cargo clippy` runs with `-D warnings`, `cargo test --workspace` after the UI build, both `cargo doc` runs with `-D warnings`, and the ts-rs bindings diff).

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.27 `textSize` | tests written against a compiling stub (`k` 0, every size 0, tracker a no-op): 9 of 10 failed on assertions, 1 passed vacuously (stop following, expecting an unset property) | 10/10 | none |
| 5.27 font stack and size in `base.css` | `typography.test.ts` run before the style sheet changed: 6 of 10 failed (computed `font-family` was "depends on user agent", no `font-size` rule). The first harness could not read the sheet (Vitest returns style sheets empty, even with `?raw`), so the file is read from disk and injected into jsdom | 10/10 after the `:root` and `:root[data-font="accessible"]` rules | the accessible size regex allows the fallback argument of `var()` |
| 5.28 `windowApi` | 2 `client.test.ts` tests failed (`windowApi` undefined) | 2/2 with `mockWindows("main")`: `plugin:window\|minimize` and `plugin:window\|close` with `{ label: "main" }` | none |
| 5.28 view and container | compile-level RED: `TopBarView` and `TopBarContainer` unresolved (2 files, no tests ran) | 44 pass in the window folder on the first implementation (with the CSS test added after) | none |
| 5.28 `App` | 3 new `App` tests failed (no banner, `main` still the drag region, no `preferences` prop); the 12 existing `App` tests passed throughout and are unchanged | 15/15 | none |
| 5.28 `topBar.css` | `topBar.css.test.ts` failed with ENOENT (no sheet) | 4/4 (palette-only colours, art-pixel sizes from `layout.json`, wordmark `pointer-events: none`, pressed and expanded fill) | none |
| 5.29 palette | `palette.test.ts`: 3 of 12 failed (body not ink and mist, plain focus ring, placeholder tokens not palette tones); the 9 passing are the contrast ratios themselves, which the committed tones already met, plus the helper | 12/12 | the stale placeholder test in `build-tokens.test.ts` (text `#1a1a1a`) was updated to the new token |

Test counts: Vitest 697 to 761 (+64, 52 files). Rust unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `pnpm -C ui exec vitest run src/features/window src/styles src/App.test.tsx src/ipc/client.test.ts`: all passed. `pnpm -C ui test`: 52 files, 761 passed |
| Full command | the 12-command CI set above, run through one script before each code commit: all exit 0 |
| Runtime harness | jsdom with `mockIPC` and `mockWindows`: the container sends the exact `preferences_set` payload and the two `plugin:window` commands the capability already allows (`core:window:allow-minimize`, `allow-close`; no new permission). The cascade for the font stacks is resolved by jsdom against the real `base.css`. **Not run live**: the bar on screen, dragging, the real minimize and close, the pin on the real window, Geist Pixel crispness at each scale, Atkinson cap height and Unifont fallback glyphs; all of that is gate G3 (5.56) |
| Rollback boundary | Commit 1 (`textSize.ts`, `typography.test.ts`, the `:root` rules in `base.css`, the two lines in `main.tsx`) reverts alone. Commit 2 (the top bar files, `windowApi`, `App.tsx`, the `main.tsx` preferences hand-off) reverts alone. Commit 3 (`tokens.json` and `tokens.css`, `palette.test.ts`, the body and focus rules) reverts alone |

### Decisions made

1. **Text size is set on the root, not per component.** `trackTextSize` writes `--text-k`, `--text-cap` and `--text-size` next to `--px` and follows resizes. `textSize(N, areaHeight)` caps `k` so `19 k` fits the area; the root passes the tallest text area (title, 10 art px), where the cap never binds at scales 1 to 4 because `floor(9.5 N / 19)` already fits a 9.5-art-pixel area. A component with a smaller area can call `textSize` itself.
2. **Cap ratios come from the fonts**: Geist Pixel Square 722/1000 (so `1000/38 px x 0.722 = 19 px` per `k`), Atkinson Hyperlegible 668/1000 (same in regular and bold), read with fontTools from the OS/2 tables and recorded as constants. No test reads the font files (fontTools is not part of CI); the arithmetic is tested against the constants. Atkinson is `--text-cap / 0.668` (about 28.4 px per `k`), so it is not on the pixel grid; only its cap height matches.
3. **`aria-expanded` with no panel yet.** The settings button toggles an open state in the container, and Escape closes it and returns focus to the button, because 5.28 and the spec ask for `aria-expanded`. The panel is mounted by 5.49, which will hang the toggles on this state. Nothing renders when it is open.
4. **Buttons have `aria-label`s and no text**: "Settings", "Always on top", "Minimize", "Close". The glyphs are CSS boxes in the palette (a block, a block, a line, an X from two gradients); the X is anti-aliased and goes away with the sprites in a later slice.
5. **The wordmark is a `span` with `pointer-events: none`**, so a press on it reaches the bar, the only element with `data-tauri-drag-region` (Tauri only drags when the pressed element carries the attribute). The `h1 "Elepé"` stays in `<main>` for the existing tests; the lowercase wordmark is the visible product name.
6. **`App` takes an optional `preferences` store.** `main.tsx` passes the one loaded before the first render; without it `App` makes a store from the defaults and loads nothing, so the existing `App` tests are unchanged.
7. **`windowApi` looks the window up on use** (`getCurrentWindow()` inside each call), so importing the client needs no window. A failing minimize or close is swallowed: there is nothing to tell the user, the window is still there.
8. **Placeholder semantic tokens now point at palette tones**: background `ink`, surface `shade`, text and text-muted `mist`, border and accent `sage`, focus `mist`. Without this, the existing auth, shelf, turntable and history panels (white surfaces) would have inherited mist text from the new body and been unreadable. This edits `design/tokens/tokens.json` (the source) and regenerates `tokens.css`; every text pair left is one of the four allowed pairs. These screens are replaced from 5b-4 on.
9. **Focus ring** is `2px solid mist` with a 2 px `ink` shadow inside the offset (brand brief: a two-pixel mist and ink outline, visible on every surface). The top bar keeps a single mist ring with an art-pixel width, so it scales with the window.
10. **The contrast check** computes WCAG 2.x ratios from the committed `tokens.css` and asserts the four pairs at least 4.5 and equal to the brief (12.4, 5.8, 5.5, 12.4, to one decimal), the three never-for-text pairs below 4.5, and that the semantic tokens resolve to palette tones and keep `text` and `text-muted` at least 4.5 on `background` and `surface`.

### Deviations from the plan

- `ui/scripts/build-tokens.test.ts` (a task 1.8 test) changed: it pinned `--elepe-color-text: #1a1a1a`; it now pins `#dde3cf` (decision 8).
- The settings panel itself is not mounted (5.49), as instructed; only its open state exists (decision 3).

### Issues found

- Vitest returns style sheets empty, including with `?raw`, so style sheet tests read the file from disk (`fonts.test.ts` already did); the cascade test does so inside the jsdom environment through `import.meta.dirname`.
- jsdom does not resolve `var()` in computed values, so the font rules carry literal family names in `base.css` rather than a token.

### Risks

- **At scale 1** the pixel face has a 19 px cap height and the top bar is 15 px tall, so the wordmark overflows the bar slightly at 200 x 300; scale 1 only occurs on very small work areas, and 5b-4 lays out the real device. Judged at G3.
- **Unifont at the root size** is not size-matched to the main faces; non-Latin text may look larger or softer than Latin text (design risk already noted in `design.md`).
- **Legacy screens** are re-coloured by the token change but not restyled; their layout is untouched.
- **Unverified live**: the drag region on the bar, the focus ring over the ink bar, and the CSS stand-ins at 100, 125 and 150 percent scaling (G3).

### Remaining

5b-3 (generators, rotsprite, cover URL: tasks 5.30 to 5.32 and the rest of that PR), then 5b-4 onward. 5.49 mounts the settings panel on the top bar's open state.

## Slice 5b-3, part 1: cover URL, generators, rotsprite, build status (tasks 5.30 to 5.33 and 5.35) - COMPLETE (5/5); 5.34 SKIPPED on purpose; 5.36 is the maintainer's

Mode: Strict TDD. Branch: `feat/m1-art-generators` (from `feat/m1-top-bar-and-fonts`, HEAD `b4eed13` before this batch). Chain strategy: stacked-to-main. Review budget for this batch: 2,000 authored lines. The batch landed at **about 1,940 authored lines** (1,887 added, 53 removed; excluding the generated PNGs, `design/art/layout.json` and markdown; the 4-line ts-rs binding change is included). Nothing was pushed, `art:approve` was never run, and the app was not launched.

### Completed tasks

- [x] 5.30 `AlbumSidesView.image_url: Option<String>` filled from the `albums` row; ts-rs binding regenerated; the four UI fixtures that build an `AlbumSidesView` updated
- [x] 5.31 generators `sheets/{lid,strobe,sheen,label-ring,flip}.mjs`
- [x] 5.32 generators `sheets/{keys,titlebar,icons,display-frame,bevel}.mjs`, glyph bitmaps in `sheets/glyphs.mjs`, and the `settings` text area in `layout.json`
- [x] 5.33 `ui/scripts/art/rotsprite.mjs`
- [ ] 5.34 NOT STARTED by instruction: it needs the AI tonearm reference the orchestrator will hand over
- [x] 5.35 `art:build` reports per-sheet status and `art:check` stays green with every sheet unapproved
- [ ] 5.36 the maintainer's (gate G2)

### Commits

1. `feat(shell): carry the cover URL on the album sides so the record label can be derived from it` (7d61885; 5.30, ~64 authored lines)
2. `feat(ui): generate the lid, strobe, sheen, label-ring and flip sheets` (0ebff45; 5.31, ~794, including the shared `parts.mjs` and `testkit.ts`)
3. `feat(ui): generate the keys, titlebar, icons, display-frame and bevel sheets and the settings button area` (74417af; 5.32, ~704)
4. `feat(ui): add rotsprite to turn pixel art master frames without breaking the palette` (0a32eca; 5.33, ~262)
5. `feat(ui): report approved, pending and stale for every sheet when building the sprites` (fe47d82; 5.35, ~115)
6. `docs(openspec): record slice 5b-3 part 1 progress and complete tasks 5.30 to 5.33 and 5.35` (markdown only)

Each code commit passed the full CI set on its own (13 commands exit 0: `tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo fmt --all --check`, both `cargo clippy` runs with `-D warnings`, `cargo test --workspace` after the UI build, both `cargo doc` runs with `-D warnings`, and the ts-rs bindings diff).

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.30 cover URL | the field added with a stub (`image_url: None`), two tests written first: the present-cover test failed (`None` vs `Some("https://i.scdn.co/image/a")`), the absent-cover test passed vacuously | 24/24 `commands::shelf` after mapping `album.image_url`; binding regenerated; `pnpm -C ui typecheck` found the four fixtures, and 2 client tests pin the passthrough | none |
| 5.31 sheets | stub generators registered (right size, empty canvas) and 5 test files written first: 35 failed, 54 passed (vacuous: shape checks, the registry) | 89/89 after implementing; the lid hinge test was corrected once (a 4 px knuckle has only bevel rows, no fill row) | the strobe dots, glints and `strip` moved to `sheets/parts.mjs` so the overlays and the chassis share them; the unchanged chassis hash proved the refactor |
| 5.32 sheets, glyphs, layout | the `settings` text area: 1 layout test failed. `glyphs`, `titlebar` and `icons` tests could not load (`glyphs.mjs` missing, compile-level); `keys`, `display-frame` and `bevel` against stubs: 23 failed, 12 passed (vacuous) | all pass after implementing; the 5 pinned hashes were recorded last | none |
| 5.33 rotsprite | 13 tests against a stub (every function returned its input): 10 failed, 3 passed vacuously (0 degrees, reproducibility, size) | 13/13; two expectations of mine were corrected from running the real EPX rule (a rectangle's corners are cut by one subpixel; a lone pixel after 3 passes is a blob, not a square) | the 8x scale-up is done once per strip instead of once per frame (the 14-frame tests went from timing out under load to under 1 s) |
| 5.35 status | 4 tests failed (`statuses` undefined, new `describePlan` shape); the `art:check` "unapproved sheets stay out of sprites" test passed because the behaviour already existed (it pins it) | 38/38 build and check tests | `CHANGED` constant shared between `workspace.mjs` and `build.mjs` |

Test counts: Vitest 761 to 913 (+152, 64 files). Rust shell lib 217 to 219 (+2). Other crates unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `cargo test -p elepe --lib commands::shelf`: 24 passed. `pnpm -C ui exec vitest run scripts/art`: all passed (every sheet, layout, glyphs, rotsprite, build, check) |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed (Vitest 64 files, 913) |
| Quality gates | the 13 commands above, run through one script before each code commit |
| Runtime harness | `pnpm -C ui art:gen` writes the 13 sheets; `art:check` regenerates and compares pixels; `art:build` printed `0 approved, 13 pending, 0 stale` and left `ui/src/assets/sprites/` untouched. Five of the new sheets (lid, label-ring, keys, titlebar, icons) were looked at as PNGs scaled up to judge them. **Not run live**: the shell changed only by one DTO field, and the app was not launched |
| Rollback boundary | Commit 1 (`shelf.rs`, its tests, the binding, the four fixtures) reverts alone. Commit 2 (five sheets, `parts.mjs`, `testkit.ts`, the chassis refactor, `gen.test.ts`) reverts alone. Commit 3 (five sheets, `glyphs.mjs`, the `settings` text area) reverts with its `layout.json` line. Commits 4 (`rotsprite.mjs`) and 5 (`build.mjs`, `workspace.mjs`) revert alone |

### Decisions made

1. **`titlebar` holds the top bar buttons, `icons` holds the panel symbols.** The G1 round 2 note asked for the gear in `icons` "alongside pin, minimize and close". The sprite inventory puts pin, minimize and close in `titlebar` (9x9) and play, pause, back, history in `icons` (7x7). `titlebar` now has 9 frames (settings idle and pressed added, in the order of `TITLEBAR_FRAMES`) and `icons` has 5 (a 7x7 gear added). The gear exists in both; pin, minimize and close are not duplicated in `icons`. The inventory in `design.md` is updated.
2. **`layout.json` gained `text.settings`** (x 148, y 4, 9 x 9): the top bar already had the settings button in CSS but the layout had no rectangle for it. The validator requires it, 4 px left of the pin, under the same 3 px air rules.
3. **`lid` is 180 x 137.** The inventory said "platter area"; the lid covers the platter well and the arm base (from the platter's top left to the right edge of the arm base, as tall as the platter). The size is derived from the `platter` and `armBase` layers, so no layout field was added.
4. **`strobe` redraws the rim band and the dots** (137 x 137, the platter size, anchored on the spindle) so it hides the static dots of the chassis exactly: lit dots mist, dim dots sage, 12 of 36 lit, the pattern one dot further per frame, a loop of 6.
5. **`sheen` frames sit on the record's own checker** (Bayer level 8, `x + y` even), so the overlay lands on the record's sheen pixels; frames differ by a few degrees of turn and by wedge width, with a sage core.
6. **`flip` frames are ellipses** (half widths 53, 34, 12, then the mirror), lit rim on the left before the turn and on the right after it. There is no label hole: the UI hides the label layer during the flip (5b-4 decides).
7. **`keys` frame is 34 x 28**; the 20 x 20 keys sit in its top left corner and the rest is clear. Legends: a play triangle and a stop square on start/stop, 3 by 5 numerals for 33 and 45 (symbols, not live text; the keys are `aria-hidden` art). The idle frames repeat the chassis caps plus the legend.
8. **`bevel` frames are 9 x 9 with stepped corners and a uniform 5 x 5 inside**, so `border-image-slice: 4 fill` stretches seamlessly (a test checks the middle pixel of every edge and the inside).
9. **Shared test kit** (`sheets/testkit.ts`): shape, palette and pinned-hash tests are one helper per sheet, so each sheet test file holds only what is specific to it.
10. **`rotsprite`** follows the task: Scale2x three times (EPX, which cuts convex corners by one subpixel per pass), nearest rotation clockwise on screen about a continuous pivot, box average back down and snap (reusing `quantize`). Provisional arm angles: groove 0 to 22 degrees in 12 steps of 2, runout 26, rest -14. The master and the pivot come with 5.34.
11. **Build status**: `planBuild` returns `statuses` in sheet order: `approved` (integrated), `pending` (no PNG, wrong size, not approved) and `stale` (approved then changed, or an approved retouch whose base is older than the generated sheet). A stale retouch is still integrated as before; `art:check` is what fails on it. `describePlan` prints one line per sheet and a count.

### Deviations from the plan

- `titlebar` has 9 frames and `icons` 5, instead of 7 and 4 (decision 1).
- `layout.json` and its validator gained `settings` (decision 2).
- `design.md` sprite inventory updated with the real frame sizes (lid, strobe, sheen, label-ring, flip, keys, display-frame) and the new frame counts.
- The `chassis` sheet's glint and strobe code moved to `sheets/parts.mjs`; its pinned hash is unchanged.

### Issues found

- A pinned hash cannot be known before the generator exists, so those tests carry a placeholder in the RED stage and the hash is pinned in the GREEN stage, after the structural assertions pass.
- `rotsprite` on a 64 x 128 master took about 0.4 s per frame when each frame scaled the master again; scaling once per strip fixed a timeout under parallel test load.

### Risks

- **All 13 sheets are first-pass drafts for the maintainer's retouch (gate G2)**: the gear, the key legends, the lid and the label ring in particular are judged by eye at 3x. Structure is tested; the look is not.
- **`rotsprite` angles and pivot are provisional** until the tonearm master exists (5.34).
- **`art:mockup` was not extended** to use the new sheets; it still composes only what it composed before (the `01-connect` skip reason in `mockup.mjs` still says the lid is not drawn).
- The 5b-4 scene needs `strobe`, `sheen`, `flip` and `label-ring` approved before integration; `art:build` integrates nothing until then.

### Sheets now pending the maintainer's approval (13)

`chassis`, `lid`, `record`, `rings`, `strobe`, `sheen`, `label-ring`, `flip`, `keys`, `titlebar`, `icons`, `display-frame`, `bevel` (the three older ones were already pending; the ten new ones are generated and committed in `design/art/generated/`). `arm-down`, `arm-up` and `target-light` do not exist yet (5.34).

### Remaining

5.34 (tonearm and target-light pipeline, waits for the AI reference), 5.36 (gate G2, the maintainer), then 5b-4 and 5b-5.

## Slice 5b-3b: tonearm and target-light pipeline (task 5.34) - COMPLETE (1/1)

Mode: Strict TDD. Branch: `feat/m1-tonearm` (from `feat/m1-art-generators` at `9b0968c`). Chain strategy: stacked-to-main. About 1,317 authored lines (1,267 added, 50 removed; PNGs and markdown excluded) against 2,000. Nothing pushed; `art:approve` never run.

### Completed tasks

- [x] 5.34 masters committed unchanged (`design/art/retouched/arm-master.png`, `target-light-off.png`, `target-light-on.png`, approved by the maintainer as the master); derived angles; `arm-down` (13) and `arm-up` (14) and `target-light` (2) drafts; half-tone pass; mockups 05 to 08 show the arm and the lamp. Feeds G2 tasks 5.36h, 5.36i, 5.36j.

### Commits

1. `feat(ui): add a half-tone pass that turns wide sage and shade boundaries into the project checker` (a4994c7)
2. `feat(ui): derive the tonearm angles from the layout geometry instead of provisional values` (1182089)
3. `feat(ui): generate the arm-down, arm-up and target-light drafts from the approved masters` (c495f93)
4. `feat(ui): show the tonearm and the target light in the cued, playing, needle-up and runout mockups` (24bcae9)

Each code commit passed the full CI set (14 commands exit 0).

### Angle math

Master pivot (15.5, 23) and stylus (11, 118) in pixel-centre coordinates; master pixel (16, 23) on `armPivot`, so the real pivot is (168.5, 84); spindle (78, 132); L about 95.1, D about 102.4. For stylus radius r: phi = acos((D^2 + L^2 - r^2) / (2 D L)), theta = a(S - P) - phi - a(stylus - P). Grooves: 12 equal radius steps from 58 to 26 (the rings band); runout at 22 (label radius 19.5 + 2.5); rest 0. Result: 25.46, 27.23, 29.00, 30.77, 32.53, 34.29, 36.04, 37.79, 39.55, 41.30, 43.06, 44.83; runout 47.29. Frame 105 x 127, anchor (83, 24), parity matched to `armPivot`.

### Half-tone rule

After rotation, on every frame: sage/shade 4-neighbour pairs become the (x+y)-even checker when both pixels sit on a 5x5 opaque surface, have runs of at least 3 across the boundary and thickness of at least 2 along it. Ink, mist, clear never change.

### TDD cycle evidence

| Unit | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| half-tone + `fromImage` | stub: 12 failed, 52 passed (vacuous) | all pass; hash pinned last | rule reworked after the real master showed a stepped tube being dithered (new RED: stepped-tube test failed, 2 failed); three rules, each shown RED by mutation |
| angles | module missing (compile RED) | 18/18, angles pinned | provisional `ARM_ANGLES` removed from rotsprite |
| sheets | modules missing; 12 failed | all pass; hashes pinned last | rotsprite 0 degrees: RED on a staircase, now returns the master; `armFrame` memoised after the mockup test hung (RED: identity test) |
| mockup | 14 failed | 38/38 | typedef for `Screen` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: all pass (Vitest 68 files) |
| Runtime harness | `art:gen`, `art:check` ok, `art:build` 0 approved, 16 pending, 0 stale; `art:mockup` 05 to 08 and a 4x contact sheet looked at |
| Rollback | each commit reverts alone (2 depends on 1 only by import in 3) |

### Deviations

1. Masters live in `retouched/` as asked, but drafts are NOT duplicated there with `base.sha256`: `art:approve` writes the base on the first real retouch, and a copy would turn stale (CI failure) on every generator change.
2. No `dropOrphans` guard in the half-tone pass: with the thickness rule it never fires (0 hits in 500k random fields and the 14 real frames); an invariant test covers it instead.
3. `arm-up` poses equal `arm-down`; no lifted cue (design.md fixes none), left to the retouch.
4. A turn of 0 degrees in rotsprite returns the master untouched; timeouts of the `gen` and `check` repository tests raised to 30 s.
5. Mockup assumptions: cued = rest with lamp on, playing = groove 5 of 12, lamp off; 09 stays skipped.

### Sheets pending G2

All 16: chassis, lid, record, rings, strobe, sheen, label-ring, flip, arm-down, arm-up, target-light, keys, titlebar, icons, display-frame, bevel.

## Slice 5b-3c-1: tonearm geometry renderer, poses, layout, chassis (tasks 5.34a to 5.34e) - COMPLETE (5/5)

Mode: Strict TDD. Branch: `feat/m1-tonearm-geometry` (from `feat/m1-tonearm` at `a93e232`). Chain strategy: stacked-to-main. About 1,137 authored lines (1,114 added, 23 removed; PNGs, `layout.json` and markdown excluded) against 2,000, so 5.34d and 5.34e stayed in this PR. Nothing pushed; `art:approve` never run; `arm-down` and `arm-up` stay registered until 5.34k.

### Completed tasks

- [x] 5.34a parts and `sample(s, n)` with cylinder shading from the fixed light
- [x] 5.34b per-pose renderer (`armCells`, `armCanvas`, `renderArm`): outline, anchor, half-tone
- [x] 5.34c poses (`stylusAngle`, `armPoses`) and the shared frame (`poseFrame`)
- [x] 5.34d `cueLever` and the moved `targetLight` in `layout.json`, clearance rules in `layout.mjs`
- [x] 5.34e `chassis` without the arm base, target-light well at the new rectangle, hash and PNG updated

### Commits

1. `feat(ui): draw the tonearm from geometry with shaded parts, a continuous outline and the half-tone pass` (9ab56a3; 5.34a and 5.34b, 650 authored lines)
2. `feat(ui): find the tonearm poses from the layout geometry and size one frame for all of them` (08fa5c7; 5.34c, 293)
3. `feat(ui): add the cue lever and move the target light beside the headshell, with clearance rules, and leave the arm base off the chassis` (d212d29; 5.34d and 5.34e together as tasks.md asks, 194)

Each commit passed the UI half of the CI set (`tokens:check`, `art:check`, `lint`, `typecheck`, `test`, `build`, `cargo fmt --check`). No Rust file changed; the Rust half (both clippy runs, `cargo test --workspace` after the UI build, both `cargo doc` runs with `-D warnings`, ts-rs diff) was run before the first commit and again on the final HEAD: 536 tests, 0 failed, bindings diff clean.

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.34a parts | 23 tests written first against a module with no `sample`, `LIGHT`, `cylinderTone`: 23 of 23 failed (`sample is not a function`) | 23/23 | `LIGHT` and `COLLAR` typed as tuples for `tsc` |
| 5.34b renderer | 55 tests (nine poses x five properties, tone and lattice tests, hash): the suite failed to collect (`armCells is not a function`), 0 ran | 75 pass, 3 skipped on purpose (the light grazes the tube at 135, 180 and -45 degrees); the hash was pinned last after the structural tests passed; two expectations of mine were corrected against the real output (cell counts; the darker knurl tone on a shade pixel is the same shade) | none |
| 5.34c poses | 19 tests against no `stylusAngle`, `armPoses`, `poseFrame`: suite failed to collect | all pass; the swing-count expectation was corrected (m = 4, see below) and the pinned angles and frame recorded last | the duplicate `DEGREES` and `hundredth` helpers reuse the existing ones |
| 5.34d layout rules | 7 of 31 failed (missing layer, the two clearances by sliding each rectangle pixel by pixel against an independent distance, chassis, platter and bay air, unreachable poses) | all pass; two existing tests adjusted (bay at y 185 overlaps the new light position; an out-of-range anchor no longer produces a second message) | none |
| 5.34e chassis | the plain-base test and the pinned hash: 2 failed (the well test passed at once because the well already follows the layout) | 18/18 | unused arm base constants removed |

Test counts: Vitest 913 (5b-3 part 1) to 1,097 passed, 3 skipped (69 files). Rust unchanged.

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test commands | `pnpm -C ui exec vitest run scripts/art/tonearm`: 117 passed, 3 skipped. `scripts/art/layout.test`: 31 passed. `scripts/art/sheets/chassis`: 18 passed |
| Full command | `pnpm -C ui build && cargo test --workspace && pnpm -C ui test`: all passed |
| Runtime harness | `art:gen` rewrote only `chassis.png`; `art:check` ok; `art:mockup` still runs with the old arm sheets. Looked at (git-ignored, `design/art/mockup/`): `tonearm-geometry-{sage,ink}-k{1,3}.png` (18 poses at 4x) and `tonearm-geometry-composite.png` (3x: rest, groove 5 playing, groove 5 needle up, runout, on the new chassis and the record, without an arm base until 5.34h) |
| Rollback boundary | Commit 3 (layout, chassis, `layout.mjs`) reverts alone. Commit 2 (poses) and commit 1 (parts and renderer) revert in reverse order; `tonearm.mjs` keeps the old master functions untouched, so the rotsprite arm still works after any revert |

### Tuned values and pinned results

- Light L = (-0.55, -0.60, 0.58) normalised; tones mist above 0.66, sage above 0.30, else shade. Tube centre `0.05 (s - 6)` below s = 52, then `2.3 - 0.034 (s - 52)^2`. Collar 70 to 75, headshell 24 degrees, half-length 12, half-width 4.2, holes at -6.5, -1.5, 3.5 along its axis. Stylus at s 94.2, n -24.3 (distance 97.3 from the pivot). None of the design numbers needed tuning.
- Pinned angles (degrees): grooves 14.22, 15.97, 17.71, 19.44, 21.17, 22.89, 24.61, 26.32, 28.04, 29.75, 31.47, 33.19; runout 35.56; rest -9; swing -4.36, 0.29, 4.93, 9.58 (so 18 poses). Frame 101 x 125, anchor (82, 23), parity matched to `armPivot` (169, 84).
- `layout.json`: `cueLever` {179, 90, 11, 16} and `targetLight` {178, 178, 8, 12}, the design's starting rectangles, passed every rule unchanged.
- Pinned hashes: the arm at 37.5 degrees in a 260 x 260 frame (`40ddfe0f...`), `chassis` (`aeefab61...`).

### Deviations and decisions

1. **P and S are the layout pixel centres**, so the spindle offset from the pivot is (-91, 48), not the design's P (168.5, 84) and S (78.5, 132.5), which mixed pixel-centre and pixel-edge coordinates (it put the pivot half a pixel up and left of the `armPivot` pixel). With the pivot pixel as the origin the frame anchor is exactly the pivot and the stylus radius is exact on the device. The result moves the rest from the design's "about -9.5" to -9 and the lead-in from 13.57 to 14.22 degrees.
2. **m = 4 swing poses, not about 7**: the span from rest to the lead-in is 23.2 degrees (the prototype's is 23.1), so the 5 degree limit needs four. The estimate in design.md was loose; the sheet is 18 frames, not about 21. 5.34f and the 5b-4 swing (at most 8 frames) are unaffected.
3. **The pivot cap lies over the yoke** (the prototype drew the yoke over it), so the ink screw of 5.34a shows. **Through-holes are filled `ink`** instead of left empty and outlined, so a hole never shows the platter through its middle.
4. **The rest rule counts the headshell's body pixels** (head, holes, screws, wire), as written; its outline reaches one pixel closer, so there are 3 clear columns between the body and the platter and 2 between the outline and the platter.
5. `tonearm.mjs` keeps the master readers and the old `angleForRadius`, `armAngles` and `MASTER` for `arm-down` and `arm-up` until 5.34k; the new functions have new names (`stylusAngle`, `armPoses`). New tests live in `tonearm.geometry.test.ts` so 5.34k can delete the old test file whole.
6. `validateLayout` now imports `tonearm.mjs` (no cycle: the tonearm module does not read the layout). It skips the arm rules when a prerequisite layer or anchor is invalid, and reports a layout whose poses cannot be found as one message.
7. A cue lever that lies over the `armBase` rectangle is allowed on purpose (it sticks out of the rim); only the platter, the bay, the chassis edge and the arm at rest constrain it.

### Comparison with the proc-v2 prototype

Better: the poses follow the layout instead of hard-coded numbers; every part is a tested pure function; the outline is a tested invariant at nine angles; the pivot screw shows; holes are solid; the frame is exact, one size, one anchor and on the device lattice; the half-tone pass is real; the rest rule and the clearances are validated; every pixel is reproducible (pinned hashes). Worse or equal: the look is the prototype's shape, so the yoke is still small and reads as a clip, the finger-lift wire is a thin 1 px diagonal that looks stray at rest, the half-tone pass touches only about a dozen pixels per pose (the tube stays solid by rule), and the base, lever and shadow are not drawn yet (5.34f to 5.34i). G2 judges the look.

### Remaining

5.34f to 5.34l (PR 5b-3c-2): `arm`, `arm-shadow`, `arm-base`, `cue-lever` sheets, mockups 05 to 08, retire `arm-down` and `arm-up`, docs. `sheets/arm.mjs` already exists as the helper of the rotsprite sheets: 5.34f must replace it (or rename the helper) when it registers the real `arm` sheet.

## Slice 5b-3c-2: arm sheets, base, lever, mockups, retired rotsprite arm, G2 round 2 look fixes (tasks 5.34f to 5.34l) - COMPLETE (7/7)

Mode: Strict TDD. Branch: `feat/m1-tonearm-sheets` (from `feat/m1-tonearm-geometry` at `9b04dab`). Chain strategy: stacked-to-main. Nothing pushed; `art:approve` never run. Authored lines (PNGs, markdown and `layout.json` excluded): 1,398 added and 698 removed, 2,096 net against the 2,000 budget (595 of the removals are the retired rotsprite arm). Recommend `size:exception` for 96 lines: the overage is tests that pin the new look; nothing was compressed to fit.

### Completed tasks

- [x] 5.34f `arm` sheet (17 frames, 97 x 124, anchor (79, 22)); the rotsprite helper `sheets/arm.mjs` was renamed `rotsprite-arm.mjs` first so the name was free
- [x] 5.34g `arm-shadow` (34 frames), derived from the winning `arm` (retouched wins); a generator now receives the workspace (`generate(layout, palette, dirs)`, `check.mjs` passes it)
- [x] 5.34h `arm-base` (42 x 42)
- [x] 5.34i `cue-lever` (2 frames, 11 x 16)
- [x] 5.34j mockups 05 to 08 from the arm tuple (cued: rest, shadow 3, lever up, light on; playing: groove 5, shadow 1, lever down, light off; needle up: groove 5, shadow 3, lever up, light on; runout: pose 12, shadow 1, lever down, light off)
- [x] 5.34k `arm-down`, `arm-up`, `rotsprite-arm.mjs`, `tonearm.test.ts`, the arm master and the master angle code removed; `art:check` ok, `art:build` reports 0 approved, 18 pending, 0 stale
- [x] 5.34l README, design.md ("Look corrections (G2 round 2)" and the updated part numbers), this section

### Commits

1. `fix(ui): move the finger lift to the outer side of the headshell and redraw the yoke, pivot cap and counterweight after the real arm` (999195d; 293 added, 71 removed)
2. `feat(ui): add the arm sheet with every pose drawn from geometry and rename the rotsprite helper` (fb1d2a6; the rename shows as 253 added and later deleted lines that cancel in the net)
3. `feat(ui): derive the arm-shadow sheet from the winning arm, solid and checker, and let a generator see the workspace it is checked in` (799c6b9; 232)
4. `feat(ui): draw the arm base with a light plate, the arm lock, a knurled dial, the lift platform and an arm rest` (1f16188; 339)
5. `feat(ui): add the cue-lever sheet, a dark stick with a light knob that lies along the rim down and stands clear of it up` (3ccb139; 180)
6. `feat(ui): compose mockups 05 to 08 from the arm tuple with the base, lever, shadow and target light` (1851ee8; 195)
7. `fix(ui): close the orphan pixels that broke the one pixel shading band of the tube` (b260803; 67)
8. `refactor(ui): retire the rotsprite arm sheets and the arm master now that the arm is drawn from geometry` (e524a5f; 72 added, 595 removed)
9. `docs(art): document the arm sheets, the retouch rule for arm-shadow and the G2 round 2 look corrections`

Full CI set on the final HEAD (a script mirroring `.github/workflows/ci.yml`, with pipefail): `cargo fmt --check`, both clippy runs, `cargo test` (both sets), both `cargo doc` runs with `-D warnings`, `tokens:check`, `art:check`, `lint`, `typecheck`, `pnpm -C ui test` (71 files, 1,211 passed, 3 skipped on purpose), `pnpm -C ui build`: all exit 0; no bindings diff. Note: the per-commit UI script used for commits 1 to 7 piped the vitest step through `tail`, which hides a failing exit code, so those commits were checked with `vitest run scripts/art` separately; the final HEAD run uses pipefail and passes.

### Look fixes from the maintainer's G2 round 2 (and what I found myself)

1. Finger lift on the wrong side: moved to the outer side, a 2.1 px capsule about 6.5 px long angled forward; tests at the rest, lead-in, groove 5 and the runout (it is opposite the spindle) and a body of at least 12 pixels with a 2 px part at every pose.
2. Yoke and cap read as an X: bright silver capsule at 62 degrees to the arm, 11 px behind the pivot and 4 in front, 3.6 px wide, shaded across its own axis; the cap is an ink screw, a mist ring and a shade rim. One 4-connected mechanism at every pose.
3. Counterweight: polished cylinder, rounded ends, dark bands set off by ink grooves, a fixed-width mist stripe that follows the light.
4. Base: dark disc with a shade ring, light plate lit upper left, silver L lock, knurled dial on the rim, lift platform, arm rest post touching the tube at rest.
5. Lever: 2 px stick, mist knob, sage hinge; down lies along the rim, up stands clear (knob 25.4 px from the pivot against 19.8).
6. Found by me: (a) the polished highlight vanished at the rest pose with fixed L.N thresholds (peak 0.73 below the 0.76 threshold), so the stripe now follows the peak; (b) the old yoke shaded its offset with the arm's across vector, not its own axis (a cylinder offset now carries an axis); (c) single sage specks in the one pixel shading band of the tube (up to 9 per pose) closed by `closeOrphans`; (d) the rest moved to -5.5 degrees and the swing is 3 poses (17 frames) because the wire left the record side; (e) the base is drawn on the sleeve screens too (the chassis no longer draws it).

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| look fixes (parts) | 52 failed, 93 passed, 3 skipped on the new tests | 144 pass, then the pinned values (rest, swing, frame, hash) re-pinned last: 148 pass | thresholds replaced by `glossTone` after the rest pose showed no highlight |
| 5.34f arm | suite failed to collect (module missing) | 11/11; hash pinned last | none |
| 5.34g arm-shadow | module missing | 13/13; hash last | JSDoc types for `dirs` after `tsc` |
| `check` passes `dirs` | the new test failed with the old call (shown by reverting the one line) | passes with it | none |
| 5.34h arm-base | module missing | 16/16 after a plate probe and the wing box were corrected against the real art | lock moved 2 px right, plate mostly mist |
| 5.34i cue-lever | module missing | 16/16 | geometry reworked to fit the 11 x 16 frame |
| 5.34j mockup | 24 failed | 53/53 | none |
| orphans | 18 failed | all pass | half-tone test split in two |
| 5.34k retire | 4 failed (index names, module exports, master gone) | 679 pass | comments in `rotsprite.mjs` |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: 35 files, 679 passed, 3 skipped |
| Runtime harness | `art:gen`, `art:check` ok, `art:build` 0 approved, 18 pending, 0 stale; `art:mockup` 05 to 08 and the contact sheets looked at (see below) |
| Rollback | each commit reverts alone except 8, which needs 2 to 6 in place (it removes what they replaced); commit 1 touches only `tonearm.mjs` and its test |

### Renders (git-ignored, `design/art/mockup/`)

`05-cued.png` to `08-runout.png` (3x), `tonearm-geometry-composite.png` (the four screens side by side), `tonearm-geometry-{sage,ink}-k{1,3}.png` (all 17 poses at 4x), `tonearm-rest-vs-reference.png` (our rest pose with its base at 3x next to the manual figure).

### Deviations

1. The rotsprite helper `sheets/arm.mjs` was renamed `rotsprite-arm.mjs` in commit 2 and deleted in commit 8, so the history stays reviewable.
2. `sheet.generate` has an optional third argument (the workspace), needed so a derived sheet follows a retouch in the workspace being checked.
3. The base is drawn on the sleeve screens too. The lever and the light only appear with the arm.
4. The authored budget is 2,096 net (see above).
5. `tonearm.test.ts` was deleted whole as planned; the groove radii and target-light master tests moved into `tonearm.geometry.test.ts`.

### Sheets pending G2

All 18: chassis, lid, record, rings, strobe, sheen, label-ring, flip, arm, arm-shadow, arm-base, cue-lever, target-light, keys, titlebar, icons, display-frame, bevel.

### Self-critique against the reference

Better than the 5b-3c-1 arm: the lift wire is on the right side, the bracket and cap read as one mechanism, the weight is a cylinder, there is a real base with a lock, dial, platform and rest, and the lever differs clearly between its two frames. Still worse than the figure: the tube is 5 px wide where the real one is proportionally thicker and glossier, the base disc is smaller and busier (the lock and the dial are small and the counterweight covers the upper part at the rest), the headshell is a flat dark plate with spade-shaped holes at this size, the finger lift reads as a stub or a foot rather than a thin wire, and the arm rest post is only 4 x 5 px. The 1 px solid shadow merges with the outline as the design warned. G2 judges all of it.

## Slice 5b-3c-2 follow-up: tube curve (maintainer feedback on `tonearm-rest-vs-reference.png`) - COMPLETE

Mode: Strict TDD. Runtime attempt: request-id `apply-5b3c2-curve-20261016`, work unit "5b-3c-2 follow-up: gentler tube curve matching the reference", max 400 changed lines (not settled by the executor). The maintainer accepted `size:exception` for PR 5b-3c-2 (2,096 net lines); this follow-up adds 75 and removes 30 authored lines (PNGs and markdown excluded), so the PR is about 2,141 net.

Feedback: "the arm's curve is a bit too exaggerated; make it a little more natural, like the reference" (a little, not much).

### What changed
- Tube centre line: `n(s) = 0.05 (s - 6)` for s < 44, then `1.9 + 0.05 (s - 44) - 0.015 (s - 44)^2` (same value and slope at 44). Before: bend from 70% of the tube, 15.7 px off the axis at the collar, 57 degrees. Now: bend from 59%, 10.97 px off, 41.3 degrees at the collar end (s = 75).
- Headshell angle `phi` is derived from the tube's end direction at `COLLAR[1]` (41.3 degrees) plus a fixed 3 degree offset angle: 44.3 degrees (was a fixed 24, an elbow of about 33 degrees). The stylus is at (90.0, -25.6), 93.6 px from the pivot (was 97.3).
- Derived and recomputed: groove poses 12.37 to 32.07, runout 34.62, rest -7 (was -5.5), swing -2.16, 2.68, 7.53 (still 3 poses, 17 frames), frame 95 x 121, anchor (77, 22).
- Two clearance fixes in geometry, not rules: the finger lift tip moved from (7.2, 9.2) to (7.4, 9.4) because the lift had 11 body pixels at the -9.5 degree test pose (rule: at least 12); the arm rest post moved from (27, 35) to (28, 34) because the tube at the new rest pose lies 1 px closer (rule: post 1 to 2 px from the tube outline, inside the disc radius).

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| gentler curve and headshell continuity | 3 new tests failed against the old curve (formula, bend start 55-62% / end offset -10 to -12 / end angle 35-42 degrees, headshell within 2 to 4 degrees of the tube's end angle) | 3 pass; then 26 failures remained in pins and generated sheets, all from the intended change (and two from the clearances above); `art:gen`, then the pins (poses, frame, four hashes) were updated last | none |

My first monotonic test started at s = 46, but the centre line peaks at 1.94 near s = 45.7; the test now starts at 48 (a test bug, not a geometry one).

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: 35 files, 682 passed, 3 skipped |
| Runtime harness | `art:gen`, `art:check` ok, `art:mockup` 05 to 08; renders looked at |
| Rollback | revert the one code commit (`tonearm.mjs`, arm-base post, the three regenerated sheets and their tests) |

Full UI set (tokens:check, art:check, lint, typecheck, test with pipefail: 71 files, 1,213 passed, 3 skipped, build): exit 0.

### Renders (git-ignored)
`design/art/mockup/`: 05 to 08, `tonearm-geometry-composite.png`, `tonearm-geometry-{sage,ink}-k{1,3}.png`, `tonearm-rest-vs-reference.png`, and the new `tonearm-curve-before-after.png` (old and new at the rest and at groove 5, 4x, next to the reference crop).

## Slice 5b-3d-1: tonearm round 2 (tasks 5.34m to 5.34q) - COMPLETE

Mode: Strict TDD. Branch `feat/m1-g2-round2`, five commits (no AI attribution), nothing pushed.

### Commits
| Task | Commit | Subject |
|---|---|---|
| 5.34m | fadc31f | feat(art): lengthen the tonearm, thicken the tube and draw the headshell end in five sections with a 1 px needle |
| 5.34n | 981ddf4 | feat(art): half-tone the counterweight only and keep the needle through orphan closing |
| 5.34o | 6aa2e30 | feat(art): lift the tonearm shadow clear of the arm and draw none while the needle is down |
| 5.34p | d24784e | feat(art): simplify the arm base into a few separated solid shapes placed from the rest pose |
| 5.34q | cdac214 | feat(art): keep the target light level with the stylus at rest |

### Tuned values and pins
- Geometry as designed: tube radius 3.0 from s 4 to 74, `BEND` {47, 0.05, 0.0145} (centre line ends -11.2 off the axis, 41.3 degrees at the collar), plain collar s 74 to 79 radius 3.8 (`band: "collar"`), `HEADSHELL` {phi 44.28 degrees, s0 79, n0 -11.2} with neck u 0-3 (2.5), plate 3-15 (4.4), cartridge 15-19.5 (3.4), guard 19.5-22 (1.9), lift wire (11, 3.5) to (14.4, 9.4), needle pixels at u 23 and 24; stylus 100.16 px from the pivot.
- Needle: `needlePixels(degrees)` = the pixel the tip rounds to plus its 4-neighbour nearest the point at u 23: a 4-connected domino, 1 px wide at any angle. Because it is 4-connected the two mist pixels are never orphans, so `closeOrphans(canvas, keep)` skipping them is a safeguard; the needle survival test passed already in 5.34n and the RED tests of that task were the `only` mask tests.
- Pinned poses (all angles differ from the design's "about" values, which were not stated): grooves 12.82, 14.53, 16.24, 17.94, 19.63, 21.31, 23, 24.67, 26.35, 28.02, 29.68, 31.35; runout 33.64; rest -5; swing -0.54, 3.91, 8.37 (m = 3, 17 frames). Frame 97 x 122, anchor (79, 22), parity of `armPivot`. These pins moved in the 5.34m commit (forced by the geometry), not in 5.34q.
- Hashes: `arm` sheet 46de777d... (after the half-tone mask), `arm-shadow` c79f37c2..., `arm-base` 5ecd620c..., full-pose test hash at 37.5 degrees ec8afbb2.... `arm.png`, `arm-shadow.png`, `arm-base.png` regenerated.
- `arm-shadow`: frames are k = 2 then k = 3 (`LIFTS`), each the silhouette minus the pixels that, shifted by (k, k), land on or 4-adjacent to the arm; mockup tuples cued 3, playing 0, needle up 3, runout 0 (no shadow drawn for 0).
- `arm-base` (42 x 42, anchor (21, 21)): as decision 7. One value moved: the platform is at s 14 to 17 (design 13 to 16) so its outline keeps 1 px of field from the ring. Reading of the test list: the platform lies under the tube, so "clear of the rest arm" is tested as at least 6 px of it visible beside the tube; the post (17 px) is clear by construction (its pixels under the arm are not drawn); the post and the platform are apart by the arm itself, so that pair is only tested for no shared pixel. The "no 2 x 2 checker" test ignores a diagonal 1 px ink edge.
- Layout: new rule `LIGHT_CENTRE_REACH` 3 (stylus y at rest 182.25, light centre 183.5); rects unchanged and valid: `targetLight` {178, 178, 8, 12}, `cueLever` {179, 90, 11, 16}, so `layout.json`, `chassis.mjs` and `chassis.png` did not change and `art:build` still reports 0 approved, 18 pending, 0 stale.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.34m | 78 failures in `tonearm.geometry.test.ts` (new tube, collar, five sections, needle, length) | 7 left, all pins; then `art:gen` and pins (poses, frame, two sheet hashes) | none |
| 5.34n | 5 failures (`only` mask x3, counterweight-only half-tone, one more) | all pass; pins re-set | test for the half-tone pass in `tonearm.geometry.test.ts` rewritten to use the mask |
| 5.34o | 6 failures in `arm-shadow.test.ts`, 6 in `mockup.test.ts` | pass after `fromArm` and the mockup tuple | none |
| 5.34p | 12 failures in `arm-base.test.ts` | 8 left, then 0 after the platform moved to s 14 and three test thresholds were set to what the design numbers give (platform 30 px, visible 6, post 15) | none |
| 5.34q | 1 failure (light centre rule) | pass | none |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: 35 files, 765 passed, 3 skipped; `art:check` ok; lint and typecheck clean |
| Runtime harness | `art:gen`, `art:check`, `art:build` (0 approved, 18 pending, 0 stale), `art:mockup` 05, 06, 07 looked at, with 4x to 10x crops in the scratchpad; full `pnpm -C ui test`: 1296 passed, 3 skipped |
| Rollback | each commit reverts alone except that 5.34n to 5.34p need 5.34m (the hash pins and the needle); 5.34q is independent |

### Visual verdict
Looked at 05-cued, 06-playing, 07-needle-up and crops of the head and the base. The tube and the head are clean (no checker noise, solid bands), the arm is longer, the head steps in width plate, cartridge, guard and a 2 px mist needle. The base is a flat disc with the housing, the ring (mostly under the arm and the counterweight at rest), the dial, a small platform stub and the post. Observations left for G2: the lifted shadow is a thin separated line; the needle is two mist pixels that show best over the chassis; the post lies close to the cue lever (the lever draws over it).


## Slice 5b-3d-1 follow-up: the head reads as separate sections (G2 round 2 review) - COMPLETE

Orchestrator review of 05-cued and 06-playing: plate and cartridge merged, the finger lift read as a leg, the head vanished over the record. Fixed in `ui/scripts/art/tonearm.mjs` within the design (see design.md, "Follow-up (G2 round 2 review)").

- Sections (u, half-width): neck 0 to 3 (2.5, bright), plate 3 to 12 (4.2, shade, sage lit edge), ink seam 12 to 13 (4.2), cartridge 13 to 18.5 (2.8, sage, mist lit edge), ink seam 18.5 to 19.5 (2.8), guard 19.5 to 22.5 (1.5, shade), needle mist at u 23 and 24 (1 px wide, tip unchanged). Finger lift: mist lever, half-width 0.62, from (10, 3.6) to (13.3, 7.3), outer side, about 48 degrees forward-out. `seam` added to `HEADSHELL_PARTS`.
- RED first (`tonearm.geometry.test.ts`): 51 failures (new section ranges and widths, seams, light cartridge vs dark plate, seam separation at 10 poses, lever angle and shortness in headshell and screen coordinates, lever core and ink outline). GREEN after the geometry; lever half-width tuned 0.6, 0.7, 0.62 (thinner left fragments of 3 to 4 px, thicker made 2 x 2 blocks; the 2 x 2 test allows one corner). Forced re-pins: the 37.5 degree full-pose hash (821182c2...), `arm` sheet hash (7ad312d1...) and `arm-shadow` (b8c37e7c...), and the regenerated `design/art/generated/arm.png` and `arm-shadow.png`. Poses, frame and layout did not move.
- Evidence: `pnpm -C ui exec vitest run scripts/art`: 35 files, 789 passed, 3 skipped; `art:check` ok; full `pnpm -C ui test`: 1320 passed, 3 skipped; `art:mockup` run; crops 8x heads sheet, 05, 06, 07 (4x of the mockup, box x 100, y 50, 100 x 160) and a 14x crop of the head over the record looked at: plate, ink seam, cartridge, seam, guard, needle and lever are each distinguishable, and the neck, cartridge, lever and needle read over the ink record. `art:approve` was not run.
- Rollback: revert the follow-up commit (tonearm.mjs, its tests, the two sheet pins and PNGs); nothing else depends on it.


## Slice 5b-3d-1 follow-up 2: the maintainer's slim-arm prototype and the shade shadow (G2 round 2 review) - COMPLETE

The maintainer rejected the arm as too thick and not reading as an arm (reference: Technics SL-1200MK2 figure) and approved an orchestrator prototype. This batch turns it into tested code (design.md, "Follow-up 2").

- Geometry (`ui/scripts/art/tonearm.mjs`): tube 1.3, collar 2.1, yoke {9, 4, 1.4}, cap {3.0, 2.2, 1.0}, stem 1.6, counterweight half-width 7, neck 0-2 (1.6), plate 2-15 (3.2) with three 1 px ink holes at u 5, 8, 11 (new part `hole`, constant `HOLES`, also in `HEADSHELL_PARTS`), seams 15-16 and 19-20, cartridge 16-19 (2.1), guard 20-21.5 (1.1), needle at u 22 and 23, lift (9, 3.2) to (12.5, 9).
- Re-pinned (forced): stylus 99.28 px from the pivot; grooves 12.97, 14.69, 16.41, 18.11, 19.82, 21.51, 23.2, 24.89, 26.58, 28.26, 29.94, 31.62; runout 33.93; rest -5; swing -0.51, 3.98, 8.48 (m = 3, 17 frames); frame 94 x 121, anchor (77, 22); stylus y at rest 181.48 (light centre 183.5, within 3, so the `targetLight` and `cueLever` rects and `layout.json`/`chassis.png` are unchanged); hashes `arm` 9f788bdd..., `arm-shadow` f490cfa0..., full pose at 37.5 degrees ac3812b8....
- Shadow: `sheets/arm-shadow.mjs` draws `shade` instead of `ink`. `mockup.mjs` replaces the prototype hack in `blitFrame` with the exported helpers `platterCircle(layout)` (centre and radius from the `platter` rect: (78.5, 132.5), 68.5) and `onPlatter(circle, x, y)`; `blit` takes an optional `skip(artX, artY)`. The scene (5.42) must clip the shadow layer the same way (design note and 5.42 wording).
- Pivot centre: tried the yoke as one flat tone instead of a shaded bar; at 1x and 3x it was not clearly cleaner (the busy look comes mostly from the `arm-base` rings), so it was reverted and the approved look kept.
- Deviation from design: the arm is 99.3 px long instead of 100.2 (the needle tip moved from u 24 to 23 in the approved prototype); the "tube body at least 6 px" rule is retired (slab test, 2 to 4 px); the vertical pose is skipped in the light-on-the-tube check (a 2.6 px tube gives no signal there).

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.34m (follow-up 2) | with the prototype in the tree, 107 failures in `scripts/art` (old dimensions in 5 files); new tests first: three holes (on the axis, 3 groups, inside the plate), slim widths, new section ranges, cap/yoke/stem/weight/tube/collar numbers, stylus 99.3 | 5 pin failures left (2 sheet sizes, 3 hashes) after the test rewrite; zero after `art:gen` and the pins | prototype inline hole test replaced by the `HOLES` constant |
| 5.34o (follow-up 2) | `arm-shadow.test.ts` (shade, never ink) 6 failures; `mockup.test.ts` helper and clip tests failed on the missing exports | pass after `sheets/arm-shadow.mjs` and `platterCircle`/`onPlatter`/`skip` | hack in `blitFrame` removed |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: 35 files, 806 passed, 4 skipped; `art:check` ok |
| Runtime harness | `art:gen`, `art:check`, `art:mockup`, `proto.sh final` and `zoom.py final` looked at: they match the approved prototype (bottom row of antes-ahora.png); full `pnpm -C ui test`: 1337 passed, 4 skipped; `pnpm -C ui lint` and `typecheck` clean |
| Rollback | revert the code commit `feat(art): slim the tonearm ...` (tonearm.mjs, sheets/arm-shadow.mjs, mockup.mjs, their tests, `layout.test.ts` pin, `arm.png`, `arm-shadow.png`) and the docs commit |


## Slice 5b-3d-2: the agent-retouch wording, the volume layout, the chassis fader and the `fader-cap` sheet (G2 round 2) - COMPLETE (5.34s is the maintainer review)

Branch `feat/m1-volume-fader` (from `feat/m1-g2-round2`), stacked PR 5b-3d-2. Tasks 5.34r, 5.34t, 5.34u, 5.34v, 5.34w are done; 5.34s (G2 round 3 with the maintainer) stays open on purpose. `art:approve` was not run.

- Layout (5.34t): `volume` {10, 238, 86, 15}, `volumeSlot` {19, 244, 63, 3}, `keyStartStop` y 256, `key33` and `key45` y 260. `layout.mjs` exports `CAP`, `capCentre`, `capRect`, `speakerSpots`; the cap rule is `validateLayout` with the messages "the fader cap at 0|100 leaves volume" and "... is closer than 1 px to a speaker glyph". The two bay tests in `layout.test.ts` gained "layer bay overlaps|is closer than 3 px to volume".
- Chassis (5.34u): rim, channel, lip, 11 ticks and both speakers as designed; `SPEAKER_QUIET` and `SPEAKER_LOUD` in `glyphs.mjs`. `chassis` hash a1790b07...; `keys` unchanged.
- `fader-cap` (5.34v): 9 x 13, anchor (4, 6), 2 frames, hash a3beae5b...; registered after `target-light`; `art:build` reports 0 approved, 19 pending, 0 stale.
- Mockups (5.34w): screens 05 to 08 carry `volume: 40`; cap spans x 40 to 48, y 239 to 251 with the centre column 44.
- Docs (5.34r): README, design.md pointers and the comments in `approve.mjs` and `build.mjs` (see the task's Done note).
- Deviations from design: (1) the cap's `mist` line is horizontal (row 6, columns 1 to 7) and the `sage` ribs are on rows 2, 4, 8, 10, as in the maintainer-approved sketch `volume-v5` (the design text said a vertical centre column and ribs on 2, 4, 6, 8, 10); the held frame moves the ribs to rows 3, 5, 9, 11. (2) Against the sketch the channel is 63 px (x 19 to 81) and the rim 65 px (x 18 to 82) where the sketch drew 65 and 67: the design's numbers keep the cap 1 px from the speakers at both ends (the sketch's cap would touch the glyph at 0). Ticks follow the design (19 + round(6.2 i)) instead of the sketch's 18 + round(6.4 i). (3) The tasks list `faderCap` as a layer; there is no such layout layer: the size and anchor are the `CAP` constant that the layout rule and the sheet share.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.34t | `layout.test.ts`: 11 failures (new rects, missing layers, key and bay spacing, slot inside, cap rule, `capCentre`/`capRect`/`speakerSpots`) and `glyphs.test.ts` 4 failures (speakers) | 0 failures after `layout.mjs`, `layout.json`, `glyphs.mjs`; 3 pins failed until 5.34u | none |
| 5.34u | `chassis.test.ts`: 7 failures (slot, lip, ticks, glyphs, travel, layout-driven) | 1 left (hash) after `chassis.mjs`; the tick bottom row was one too high at first (y 240) and was fixed to y 241 | none |
| 5.34v | `fader-cap.test.ts` could not load the sheet; `index.test.ts` 2 failures (19 sheets) | 1 left (hash), then 0 | `draw()` takes no layout argument (the cap does not depend on it) |
| 5.34w | `mockup.test.ts`: 5 failures (verified by restoring the old `mockup.mjs`) | 68 pass | none |
| 5.34r | docs only, no test | `art:check` and `check.test.ts` stay green | none |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run scripts/art`: 36 files, 849 passed, 4 skipped; `art:check` ok; `pnpm -C ui lint` and `typecheck` clean |
| Runtime harness | `art:gen`, `art:check`, `art:build` (0 approved, 19 pending, 0 stale), `art:mockup`: 05-cued and 06-playing looked at in full and in crops (the lower-left block at 2x of the mockup, and the fader row at 9x like the sketch) against `volume-v5-zoom.png`; full `pnpm -C ui test`: 72 files, 1380 passed, 4 skipped |
| Rollback | revert the commits in reverse order: mockups (`mockup.mjs`, its tests), `fader-cap` (sheet, test, `index.mjs`, PNG), then layout and chassis together (`layout.json`, `layout.mjs`, `chassis.mjs`, `glyphs.mjs`, `chassis.png`: `art:check` regenerates the chassis from the layout); the docs commit reverts alone |

### Visual verdict
The fader row matches the approved sketch: engraved slot straight on the chassis, no panel, label or number, 11 ticks (longer at 0, 50, 100), the quiet speaker left and the compact loud speaker (two close arcs) right, a ribbed cap with a mist centre line. Differences: the slot is 1 px shorter on each end (by design, for the cap clearance) and the ticks sit on 6.2 px steps.


## Slice 5b-4a: the pure motion and centre-label logic (tasks 5.37 to 5.42c, 5.42e) - COMPLETE

Branch `feat/m1-scene-motion` (from `feat/m1-volume-fader`). Tasks 5.37, 5.38, 5.39, 5.40, 5.41, 5.42a, 5.42b, 5.42c and 5.42e are done; 5.42, 5.42d, 5.43, 5.43a-c and 5.44 stay for later slices. `art:approve` was not run. About 2,080 authored lines in `ui/src` (tests included), over the 1,800 guide: every task ends in its own green commit, so the PR can be read commit by commit (`size:exception` recommended).

- Modules (`ui/src/features/turntable/`): `motion/{spin,frames,transitions,motionEngine,useMotion,rings}.ts` and `label/{palette,seed,archetypes}.ts`, each with a co-located test; `motion/sprites.test.ts` is the 5.37 guard.
- 5.37: all 19 sheets are integrated with `manifest.json` and `art:check` is green; the guard test passes on first run because it checks a precondition (arm 17 frames, arm-shadow 34, rings 33).
- Deviations from the design: (1) `transitionFor` has a sixth result, `swing` (needle up or runout back to cued on the same record and side), because the five named kinds leave that change without an arm sequence. (2) `phase` is in revolutions and `stepSpin` adds the integral of the ramp rather than the literal `speed * dt`, so the result does not depend on the frame rate. (3) A monochrome `Palette` holds the dominant colour and a darker tone, so the mono label's fine line still uses a colour of the palette. (4) The design text still says "shadow 1"; the tuple uses the round 2 values 0, 2, 3 (design decision 6 of "Tonearm round 2"). (5) `RingsLayer` moves to 5.42 with the other scene layers; 5.42e covers the radii and `ringFrame`. (6) `useMotion` returns `{frame, subscribe}`: one `MotionFrame` object mutated in place (the "refs") and a listener hook for the scene's imperative DOM writes.
- Strobe runs 12 steps a turn (6.7 fps at full speed) and the sheen 4 a turn; both under the 10 fps cap.
- Open for 5.42d: the CORS check of the Spotify image CDN is still to do (task text).

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.37 | n/a (precondition guard, passes on first run by design) | 2 pass | none |
| 5.38 | `spin.test.ts`: suite fails to load (`./spin` missing) | 10 pass after `spin.ts` | clamp wrote as `delta === gap ? target : ...` to avoid float overshoot |
| 5.39 | `frames.test.ts`: suite fails to load; second run fails in jsdom (`readLayout` needs node), fixed with `@vitest-environment node` | 19 pass | none |
| 5.40 | `transitions.test.ts`: suite fails to load; one weak "same poses in reverse" assertion replaced by a monotone-angle check | 31 pass | none |
| 5.41 | tests were written after the engine; two mutations (loop never requested: 9 fail; transitions disabled: the drop test fails) | 14 pass | none |
| 5.42a | `palette.test.ts`: suite fails to load | 9 pass | none |
| 5.42b | `seed.test.ts`: suite fails to load | 7 pass, FNV-1a vectors and the mulberry32 reference value match | none |
| 5.42c | tests were written after the builders; mutation (mono rule off) fails 2 | 17 pass | none |
| 5.42e | `rings.test.ts` written first; run once with the implementation | 10 pass | comment of the real-durations test corrected |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run src/features/turntable/motion src/features/turntable/label`: 9 test files plus the sprite guard, all green; `pnpm -C ui test`: 81 files, 1497 passed, 4 skipped; `pnpm -C ui lint`, `typecheck` and `art:check` clean |
| Runtime harness | N/A: pure modules and a hook driven by a fake scheduler; nothing is rendered or wired until 5.42 and 5.43 |
| Rollback | revert the commits in reverse order; every commit adds new files only, apart from the `tasks.md` and `apply-progress.md` notes |

## Slice 5b-4b: the scene, the centre label, the turntable screen and the titlebar sprites (tasks 5.42, 5.42d, 5.43, 5.44) - COMPLETE

Branch `feat/m1-scene` (from `feat/m1-scene-motion`). Tasks 5.42, 5.42d, 5.43 and 5.44 are done; 5.43a-c (volume backend) stay for the next slice. `art:approve` was not run. About 1,545 authored lines in `ui/src` (1,494 added, 51 deleted, tests included), under the 1,800 guide. Four green commits, one per task (5.42d first, because the scene needs the label).

- New: `turntable/scene/` (`SceneView`, `Layer`, `RingsLayer`, `CenterLabel`, `layout.ts`, `sprites.ts`, `shadowClip.ts`, `scene.css`) and `turntable/label/coverPalette.ts`. Changed: `TurntableContainer` (calls `useMotion`, renders `SceneView` above the unchanged `TurntableView`), `window/topBar.css` and a comment in `TopBarView.tsx`, `test-setup.ts`.
- Layers are `div`s placed by unitless art-pixel custom properties times `--px` (always whole device pixels), sprites pixelated. Motion is written onto the layers from `motion.frame` by a layout-effect subscription, only when a value changes (no render per frame; the target light is untouched between state changes).
- Arm shadow clip: an SVG `clipPath` (`objectBoundingBox`, even-odd) whose cut follows the art pixel grid row by row, pinned by a test to the mockup's `platterCircle`/`onPlatter` for every pixel. A smooth CSS circle would blend off-palette tones on the edge pixels.
- 5.42d CORS check (`curl -sI -H "Origin: http://tauri.localhost"`): real `i.scdn.co/image/...` covers answer 200 with `Access-Control-Allow-Origin: *` (also `Access-Control-Allow-Methods: GET`, `Timing-Allow-Origin: *`), so the offscreen canvas is not tainted and the palette read stays in the UI. The plain `shade` label stays as the fallback for an unreadable cover (a test throws a `SecurityError` from `getImageData`). Confirmed in a real browser: the label took the colours of the cover through the canvas.
- Deviations: (1) 5.42d was built before 5.42 because the scene slots the label in. (2) `test-setup.ts` makes jsdom's `requestAnimationFrame` inert: jsdom drives it with a 60 Hz interval, which the unchanged clock tests (`vi.getTimerCount`) count as a timer; the scene tests install a timer-based loop themselves. (3) The bay cover is inset 4 art px inside the chassis frame (no spec value; checked by eye). (4) The scene sits above the views for now; the display, CRT, text, settings panel and the removal of the chassis top-bar strip's duplicate with the DOM top bar belong to the Device frame (5.46). (5) `keys` are drawn as static idle layers (frames 0, 2, 4); the live keys are later tasks.
- Visual check: Vite dev server plus headless Chrome (killed afterwards, preview harness deleted) at 600 x 1000 (3x) with `mockIPC` data and a real cover, `--force-prefers-reduced-motion` for the final frames. Seen: playing (arm on its groove, no shadow, light off, three rings for four tracks, strobe dots, sheen, label in the cover's colours, cover in the bay), needle up (lever up, light on), idle (record gone, arm at rest with its shadow on the chassis only, light on), titlebar sprites, the pin solid when pinned. Not seen: the record sliding in and the arm swing (headless virtual time does not advance `requestAnimationFrame`; one capture caught the record mid-slide), the flip, rotation of the label at speed, runout (not opened), the real Tauri window and its scaling.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.42d | `coverPalette.test.ts` and `CenterLabel.test.tsx`: suites fail to load (modules missing) | 11 pass (one failure on a wrapped `DOMException`, fixed by rejecting with the original error) | none |
| 5.42 | `SceneView`, `RingsLayer`, `shadowClip` and `scene.css` tests: suites fail to load | 28 pass after two test-side fixes (the CSS regex for the `--ox` offset, quote normalisation of `clipPath`) and one lint fix (`useMemo` of a module function became a constant) | none |
| 5.43 | `TurntableContainer.scene.test.tsx`: 6 fail (no scene in the container) | 6 pass; two existing clock tests broke on jsdom's rAF timer and were fixed in `test-setup.ts`, not edited | indentation of the JSX |
| 5.44 | `topBarSprites.css.test.ts`: 5 fail | 5 pass (one test regex allowed no quotes in `url()`) | comments in `topBar.css` and `TopBarView.tsx` |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run src/features/turntable src/features/window`: green; `pnpm -C ui test`: 89 files, 1547 passed, 4 skipped (1497 before the slice); `pnpm -C ui lint`, `typecheck`, `art:check` clean; `vite build` succeeds |
| Runtime harness | Headless Chrome against the Vite dev server with a mocked IPC (see the visual check above); no Tauri window |
| Rollback | revert the four commits in reverse order; 5.44 touches only `topBar.css` and a comment, 5.43 only `TurntableContainer.tsx` and `test-setup.ts`, 5.42 and 5.42d add new files |

### Open for the next slice
- 5.43a-c (volume backend), then 5.45 and 5.46 (the Device frame lays the scene, display and views out and removes the top-bar duplicate).

## Slice 5b-4c: the volume backend (tasks 5.43a, 5.43b, 5.43c) - COMPLETE

Branch `feat/m1-volume` (from `feat/m1-scene`, PR #42). Not pushed. Three green commits, one per task, strict TDD (RED confirmed by a failed compile or failing assertions before each GREEN). The fader UI (5.48a) is not in this slice.

- 5.43a (core): `PlaybackPort::set_volume`, `DeviceVolume`, `PortErrorKind::Unsupported`, `Fault::VolumeUnsupported`, `FakePlayback` `SetVolume` plus its own `fail_volume_with`, `TurntableView.volume`, driver copy from the last poll, `SimPlayer`, `examples/side.rs`, `UnavailablePlayback`. Every `PlaybackSnapshot` and `TurntableView` literal gained the field. The Spotify adapter had a placeholder `set_volume` in this commit only, so the workspace stayed green.
- 5.43b (adapter): `PUT me/player/volume?volume_percent=N` (`Interactive`, clamped to 100), `HttpError::Unsupported` from a 403 with reason `VOLUME_CONTROL_DISALLOW` in `classify`, `snapshot_from` reads `device.supports_volume` / `device.volume_percent`. Three new fixtures, `player_state_playing.json` gained `supports_volume`.
- 5.43c (shell): `VolumeService`, `volume_get`, `volume_set`, `VolumeView`, `TurntableSnapshot.volume`, `ErrorCode` `NO_DEVICE` / `PREMIUM_REQUIRED` / `VOLUME_UNSUPPORTED`, capability, the `build.rs` command list and the allowlist test, TS bindings and `KNOWN_CODES`.
- **Fixture assumption to confirm at G3**: the 403 answer with `reason: VOLUME_CONTROL_DISALLOW` for a fixed-volume device is NOT recorded from a live device. `volume_control_disallow.json` (and the fixtures README) say so. If the real status or reason differs, only `classify` and that fixture change. Also unverified: `supports_volume` is always present in `GET /me/player`'s `device` (a missing one is read as supported when a percent is given).
- Deviations: (1) `volume_set` takes `percent: u32` instead of `u8` so that 256 and above clamp to 100 instead of failing deserialization. (2) Failures reach the UI as `IpcError` with new `ErrorCode`s, not as a `FaultCode`: commands only have `IpcError` to fail with, and `FaultCode` is the snake_case field of the turntable snapshot. `Fault::VolumeUnsupported` maps to `FaultCode::Unexpected` there (it cannot occur: play and poll never answer `Unsupported`). 5.48a must map the error code to `describeFault` copy (or add copy for the three codes). (3) `VolumeView` uses the house `{"state": ...}` snake_case tagging (`no_device`), not camelCase. (4) `volume_set` answers the clamped level that was sent instead of re-reading the player (Spotify's state lags the change and a read costs a token); `volume_get` reads. (5) `HttpError::Unsupported` is a new variant of a `non_exhaustive` enum, so no match elsewhere broke.
- Not done on purpose: no `volumeApi` in `ui/src/ipc/client.ts`, no `volume_get` on window focus (both 5.48a), no throttle (UI, 5.48a), no rate-limiter change: 250 ms spacing is the UI's, the limiter keeps its Interactive bucket.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.43a | `cargo test -p elepe-core` fails to compile (no `Unsupported`, `VolumeUnsupported`, `set_volume`, `SetVolume`, `fail_volume_with`); `runtime/tests/volume.rs` written first | core 148 and shell 222 pass after the literals were updated | `side.rs` import moved into its test module (clippy) |
| 5.43b | `tests/playback.rs`: 6 fail (volume PUT absent, snapshot volume placeholder); `classify` and error-mapping unit tests fail to compile | playback 29 pass, lib 44 pass | none |
| 5.43c | `elepe` lib tests fail to compile (module `volume`, field `volume`); `errors.test.ts`: 3 fail | lib 234, `idle_launch` 3, UI 1550 pass | clippy `match_wildcard_for_single_variants` fixed in `for_volume` |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `cargo test --workspace`: 561 passed, 0 failed (elepe 234 lib + 3 + 3 + 4 + 9 examples, core 148, spotify 44 lib + 20 + 5 + 19 + 11 + 29 + 2, store 7 + 5 + 9 + 9); `cargo clippy --workspace --all-targets -- -D warnings` and `cargo fmt --check` clean; `pnpm -C ui test`: 89 files, 1550 passed, 4 skipped; `pnpm -C ui lint` and `typecheck` clean |
| Runtime harness | `tests/idle_launch.rs` drives `volume_get` / `volume_set` through Tauri's mock IPC over the real `manage_listening` wiring with a recording player; no live Spotify device (the 403 shape is the G3 check) |
| Rollback | revert the three commits in reverse order; 5.43a is the only one that touches existing literals, 5.43b is confined to `crates/elepe-spotify`, 5.43c to `src-tauri` and the TS bindings |

### Open for the next slice
- 5.45 and 5.46 (Device frame), then 5.48a (`FaderView`, `volumeApi`, throttle, store) on top of these commands.

## Slice 5b-5a (part 1): the atoms, the device frame and the back of the sleeve (tasks 5.45, 5.46, 5.46a) - PARTIAL

Branch `feat/m1-device` (from `feat/m1-volume`, PR #43). Not pushed. Tasks 5.45, 5.46 and 5.46a are done, in that order, strict TDD, one green commit per task plus two small fixes (the top bar painted under the scene, and a focus box round code-focused headings). Stopped at the budget: 1,267 added and 510 deleted lines in `ui/src` (about 1,780 authored, tests included, counted as in 5b-4b). Remaining for the next slice, in order: 5.46b, 5.46c, 5.47, 5.47a, 5.48a, 5.48, 5.49, 5.50, then the 5.51 checkpoint.

- Commits: `feat(ui): add the pixel atoms: button, panel, display and focus ring`, `feat(ui): make App the device frame with the text in the display and one top bar`, `fix(ui): paint the top bar above the scene and fit the action strip`, `feat(ui): move the sides and tracks to the back of the sleeve in the bay`, `fix(ui): draw no focus box round the headings that take focus from code`.
- The two-top-bars issue is fixed: the DOM bar is placed on the `topBar` rect of `layout.json`, has no fill and sits above the scene (`z-index: 1`), so the chassis strip is the one bar and the wordmark and buttons are live text over it.
- The text is inside the display: `TurntableView` renders its heading, record, fault, notice and status in `Display`; its buttons go through an `Actions` portal into a strip under the platter (`actionsRect` in `scene/layout.ts`: x and width of the fader, from the platter's bottom plus 3 air to the fader's top minus 3 air; derived from `layout.json`, no new layout entry). The actions strip is first in the DOM, so the primary action is the first Tab stop.
- The session, shelf and history live in one `Panel` on the `sleeveBack` rect, hidden (not unmounted) while a record is on the platter; the session block (Log out) is therefore not reachable while a record is loaded.
- Deviations: (1) bevel drawn with flat borders in the `bevel` frame-0 tones, not `border-image` (CSS cannot crop one frame of the 3-frame strip). (2) `SleeveBack` is not animated yet (5.46b); it appears at once. (3) Tab-order tests for the runout moved (actions strip first); chooser and confirmation tests now open the sleeve first (`setupOpen`, `openSleeve`). (4) 5.46c needs only its tests: with the lists in the dialog, the display already holds no track list in Cued, NeedleUp, Playing and Runout; the test (written, held back for that task) is in the section "5.46c test" of this entry.
- Open design questions for the maintainer: (a) the action strip is 86 x 31 art px, so "Put back in the sleeve" wraps to two lines and two buttons just fit; the real keys (start/stop, 33, 45) are still static sprites and are the natural home for these actions later. (b) The panel rect (`sleeveBack`, y 64 to 248) overlaps the top of the fader row and the bay frame while idle. (c) Playing shows "Now playing: ..." and "Next: ..." (existing copy and tests) in the display, plus the progress bar and time below, which a 40 px display clips into a scroll; the marquee (5.52) and the screen states (5.48) should settle what the three text rows hold.

### 5.46c test (held back, passes today)
`describe("the display")` over cued, needle up, playing and runout: no `list`, no `group` named Disc, and no track title inside `.display`.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.45 | `atoms.test.tsx` and `atoms.css.test.ts`: both suites fail to load (modules missing) | 15 pass after the five atoms; one typecheck error in a test (ref callback return) fixed | none |
| 5.46 | `App.test.tsx` "App device frame": 4 fail; `device.css.test.ts`: suite fails to load | all pass after `device.css`, the App layout, `Display`/`Actions` in `TurntableView` and the CSS rewrite; the top bar test (`z-index`) was added after a screenshot showed the scene painting over the bar | button JSX moved to `PixelButton`; `.app` removed from `base.css` |
| 5.46a | `SleeveBack.test.tsx`: 12 fail | 13 pass; 30 existing tests failed once the chooser moved and were moved to open the sleeve (6 turntable-container and App tests too) | `NeedleUpView`, `CuedView`, `RunoutView` lost the chooser props |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 93 files, 1587 passed, 4 skipped (1550 before the slice); `pnpm -C ui lint`, `typecheck`, `art:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server plus headless Chrome (600 x 900, 3x, `--force-prefers-reduced-motion`) with a mocked IPC and generated gradient covers; screenshots `dev-loggedout.png`, `dev-shelf.png`, `dev-playing.png`, `dev-needleup.png`, `dev-sleeveback.png` in the session scratchpad `g2/`; server killed and the preview harness deleted. Not seen: crate shelf, fader and cap, History key (not built yet), the real Tauri window, motion |
| Rollback | revert the five commits in reverse order; 5.45 only adds `components/`, 5.46 touches `App.tsx`, the CSS and `TurntableView`, 5.46a touches the three phase views and moves tests |

## Slice 5b-5b (part 1): the volume fader, the crate, the History key and the scaling guards (tasks 5.48a, 5.46c, 5.47a, 5.47, 5.50) - PARTIAL

Branch `feat/m1-device-2` (from `feat/m1-device`, PR #44). Not pushed. Strict TDD, one green commit per task. Stopped at the budget: 1,653 added and 71 deleted lines in `ui/src` (about 1,725 authored, tests included, counted as in 5b-5a). Remaining, in order: 5.48 (screen states), 5.49 (settings panel), 5.46b (sleeve pull-out motion), then 5.51 and the 5.52-5.57 tail.

- Commits: `feat(ui): add the volume fader with a throttled store and a slider on the deck` (5.48a), `test(ui): pin that the display holds no track list in any phase` (5.46c), `feat(ui): flip through the shelf as a crate, one cover at a time` (5.47a), `feat(ui): swap the shelf for the history with a History key` (5.47), `test(ui): pin integer scaling: layout-only boxes and no fixed pixel sizes in the styles` (5.50), `fix(ui): fit the crate cover and its keys in the panel`.
- 5.48a (`turntable/volume/`): `fader.ts` (cx, cap position from the sheet anchor, pointer inverse, key steps), `sender.ts` (latest wins, one in flight, 250 ms apart, final value always sent), `volumeStore.ts` (`confirmed`, `pending`, `shownOf`, failure clears `pending`, polls update `confirmed` only), `FaderView.tsx` (`role="slider"`, `FocusRing` round `volume`, pointer capture, `fader-cap` layer idle and held, disabled states with accessible text), `FaderContainer.tsx` (`volume_get` on mount and window focus, polls from the snapshot), `volumeApi`. `TurntableView` takes a `fader` node inside the actions slot so its `role="status"` notice (describeFault copy) lands in the strip.
- Error mapping: `NO_DEVICE` turns the fader off and shows the no-device notice, `VOLUME_UNSUPPORTED` turns it off with its accessible text and no notice, `PREMIUM_REQUIRED`, `LOGGED_OUT`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `NETWORK` map to the same-named faults, anything else to `unexpected`.
- Deviations: (1) 63 columns carry 101 values, so a pointer press lands the cap on the pressed column and the value is the nearest one (it is not always the round number under the pointer). (2) Before the first read the fader is off with "Checking the volume" (no value is made up). (3) `TurntableContainer.test.tsx`'s mock answers `volume_*` quietly and does not record them (the new `TurntableContainer.volume.test.tsx` covers them). (4) The crate's previous/next keys use `aria-disabled`, not `disabled`, because a disabled button drops keyboard focus at either end; `atoms.css` styles `[aria-disabled="true"]` like `:disabled`. (5) The crate's own "Put on the turntable" is offered only while no sleeve is open, so the name is never doubled; the open sleeve keeps its own action (it knows about blank sides). (6) 5.46c and 5.50 are test-only: the lists already left the display in 5.46a and `artScale` already pinned `--px`. (7) Tests for the volume wiring were written with or just after the code (RED confirmed by mutation: removing the poll merge and the focus listener failed 2 of 7); `fader`, `sender` and `volumeStore` tests were written first and failed to load.
- Open design questions for the maintainer: (a) the sleeve-back panel (y 64 to 248) is short for session, History key, crate announcement, cover and three keys; "Put on the turntable" scrolls into view (seen in the shots). Moving the session block into the settings panel (5.49) would free about 45 art px. (b) The fader notice shares the 86 x 31 actions strip and scrolls; a long message plus todo is cramped. (c) The fader row is overlapped by the panel while idle (the 5b-5a point (b)): the cap is hidden behind the panel then.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.48a | `fader.test.ts`, `sender.test.ts`, `volumeStore.test.ts`, `FaderView.test.tsx`: suites fail to load (modules missing); `volumeApi` test added with the client | 22, 19, 20 pass; one wrong test (a pointer column is not invertible to every value) corrected; container suite 7 pass after fixing the mock to carry the volume in the poll | `sender.test.ts` lost a vacuous case |
| 5.46c | test-only characterisation (passes on first run by design, as noted in 5b-5a) | 4 pass | none |
| 5.47a | `CrateView.test.tsx`: suite fails to load; after wiring, 16 shelf and app tests failed on the old grid and were moved to the crate | all pass; the flip key lost focus when the page was keyed (fixed: the inner page is keyed, the button stays) | unused import and CSS removed |
| 5.47 | `App.history.test.tsx`: 3 of 4 fail (no key) | 4 pass; three older history tests in `App.test.tsx` now press the key first | none |
| 5.50 | test-only guards over existing behaviour | 20 pass | the sr-only rule exempted from the pixel scan |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 104 files, 1709 passed, 4 skipped (1587 passed at the start of 5b-5a, 1651 before this slice's container tests were added); `pnpm -C ui lint`, `typecheck` and `art:check` clean; no Rust change |
| Runtime harness | Vite dev server plus headless Chrome (600 x 900, 3x, `--force-prefers-reduced-motion`) with a mocked IPC and gradient covers; shots `dev2-playing.png`, `dev2-nodevice.png`, `dev2-shelf.png`, `dev2-history.png` in the session scratchpad `g2/`; server killed and the preview harness deleted. Seen: the cap at 60 on the chassis scale, the crate with one cover, the History swap with the key's focus ring. Not seen: the settings panel (5.49 is not built), a drag in a real browser, the held cap frame, the fader notice, a flip animation, the real Tauri window. The no-device shot was taken but the cap-less state was not inspected closely |
| Rollback | revert the commits in reverse order; 5.48a adds `turntable/volume/` and touches `TurntableView`, `TurntableContainer`, `ipc/client.ts`; 5.47a touches `ShelfView`, `shelf.css`, `atoms.css`; 5.47 touches only `App.tsx` and tests |

## Slice 5b-5c (part 1): Marquee, FitLine, text metrics and the paging primitives (tasks 5.52, 5.53, 5.52a, 5.52b) - PARTIAL (4/6); 5.52c and 5.54 NOT STARTED

Branch `feat/m1-device-3` (from `feat/m1-device-2`, PR 5b-5b). Not pushed. Strict TDD, one green commit per task. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted for PR 5b-5c with a hard ceiling of 2,000 changed lines. **Stopped on purpose after 5.52b at 1,676 authored lines** (1,670 added and 6 deleted, lockfile excluded; 1,576 of them in `ui/src`, the rest is `ui/scripts/text-metrics.mjs` and `ui/package.json`; the generated advance tables are about 36 of the lines). The four tasks ran about 1.4x their plan (1,200 planned for 5.52 to 5.52b). 5.52c is planned at about 350 and, at that ratio, about 490: it would end near 2,170, over the ceiling, and it cannot be split (one task). Remaining, in order: 5.52c, then 5.54 (independent of it).

- Commits: `feat(ui): add the Marquee atom and FitLine, one-row text that moves only when it overflows` (5.52, 510 lines), `feat(ui): show an ellipsis, never movement, under reduced motion and with clip` (5.53, 198), `feat(ui): add text metrics and a whole-pixel line height, with advance tables from the shipped fonts` (5.52a, 513), `feat(ui): add the paging primitives: paginate, Pager and the text metrics context` (5.52b, 465).
- 5.52 and 5.53 (`components/`): `marqueeSteps.ts` (pure: 50 ms per step, 1.5 s pause at each pass start, at least 8 art px between the text and its repeat, `marqueeOffset(elapsed, steps)`), `Marquee.tsx` and `FitLine.tsx`, `marquee.css`. Widths are measured in art pixels through an injected `measure({ box, copy })` (default `measureDom`: `getBoundingClientRect().width` and `clientWidth` over `--px`), again on text change, window resize and `document.fonts.ready`. A track of two copies exists only while the text moves, keyed by the text, with its own interval and an offset in whole art pixels (`--marquee-offset`, `data-offset`); the gap between the copies is `steps - content`, so the repeat lands exactly where the text started. `FitLine` is `Marquee` with a required `mode` and the `fit-line` row class; focus mode makes the line a tab stop only while it overflows. Reduced motion (`reducedMotion` prop, default the system setting) and `clip` show the ellipsis and never move; under reduced motion the full text shows in an `ink`-on-`mist` panel on focus and hover, `clip` shows no panel. States for tests and styling: `data-state` is `fits`, `moving`, `paused`, `ellipsis` or `revealed`.
- 5.52a: `textSize.ts` gains `lineHeight()` and `linePixel`/`lineAccessible` (14/9/14 and 15/10/15 at 2x/3x/4x, 27 and 29 at 1x); `trackTextSize` sets `--text-line-pixel` and `--text-line-accessible`; `base.css` sets `line-height: calc(var(--text-line-...) * var(--px))` per face. `textMetrics.ts` (`textMetrics`, `wrapLines`, `KEY_CHROME`, `ENTRY_CHROME`, `GAP`) with advance tables for U+0020 to U+00FF generated by `ui/scripts/text-metrics.mjs` (dev dependency `fontkit` 3.0.0, `pnpm -C ui metrics` and `metrics:check`).
- 5.52b: `paging.ts` (`paginate`), `Pager.tsx` and `pager.css`, `TextMetricsContext.tsx`.
- Deviations from the design and tasks: (1) `App` does not provide `TextMetricsContext` yet: the wiring is one wrapper and lands with 5.52c, whose App test is the first consumer that can observe it (the provider itself is tested with a fake window and a real preferences store). (2) `Pager` wraps the paged content as a region (children) instead of being a bare row, so that Page Up and Page Down work anywhere inside it and the row stays at the bottom; keys are `<` and `>` with `aria-label`. (3) The marquee pause key is a transparent button over the whole line, named "Pause the title" and "Resume the title" (a 10 art px display row has no room for a visible key). (4) A character the font lacks is stored in the table as one em (U+007F to U+009F). (5) The regeneration test sits in `textMetrics.test.ts` with `// @vitest-environment node`; CI needs no new step (the unit test regenerates), but `metrics:check` exists for the same job as `tokens:check`. (6) Every pixel face advance in the table is a multiple of 38 font units (checked on all 224 entries, one em aside), so widths at k = 1 are whole device pixels.
- Open design questions for the maintainer: (a) re-slice: 5.52c plus 5.54 (about 400 to 500 and 200 to 250 lines) cannot join this PR; 5.54 alone would fit (about 1,930) if the maintainer prefers CRT in 5b-5c and history paging with 5b-5d. (b) The marquee has no visible pause key; the whole line is the key. Check the feel at G3. (c) `clip` shows no full-text panel, as the task says; at 1x a truncated title has no way to be read in full: add the panel for `clip` too if that is wanted (one condition in `Marquee.tsx`).
- Risks: `FitLine` is not mounted anywhere yet, so the real display and history have never shown it (the harness below did, in headless Chrome only); `base.css` now sets a global line height that makes every text row a whole number of art pixels, which makes the current panels taller (no scroll rule is removed yet, 5.52g does that); `line` falls back to 9 and 10 (3x) before `trackTextSize` runs.

### TDD cycle evidence
| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 5.52 | `marqueeSteps.test.ts`, `Marquee.test.tsx`, `FitLine.test.tsx`: three suites fail to load (modules missing) | 16 pass; first run 4 failed only because fake timers also faked the `setTimeout` user-event and the testing library wait on: fixed by faking `setInterval` and `clearInterval` only (the pattern of `TurntableContainer.test.tsx`) | none; lint and typecheck clean with no change |
| 5.53 | 9 new tests, 8 fail (5 in `Marquee.test.tsx`, 3 in `FitLine.test.tsx`); the ninth passes by design, as it pins what must not change (a fitting text under reduced motion stays as it is) | 73 pass in `components` and `scaling.css.test.ts` | none |
| 5.52a | `textMetrics.test.ts` fails to load (module and script missing), 5 `textSize.test.ts` tests fail (`lineHeight` missing, line variables missing), 1 CSS pin fails in `atoms.css.test.ts` | `textMetrics.test.ts` (19), `textSize.test.ts` and `atoms.css.test.ts` pass; one mutation check: changing one advance in `textMetrics.ts` fails 3 tests and `metrics:check` | `wrapLines` rewritten from a first version with two duplicated branches to one `paragraphLines` loop (tests unchanged and green) |
| 5.52b | `paging.test.ts`, `Pager.test.tsx`, `TextMetricsContext.test.tsx`: three suites fail to load | 20 pass; one test of mine had to load the preferences store before reading it | none |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 111 files, 1783 passed, 4 skipped (104 files, 1709 passed at the start of the slice, +74 tests); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server plus headless Chrome (600 wide, so 3x), a temporary page with `Marquee`, `FitLine` in both modes, a short line and a three-page `Pager`, and the real `App` with a mocked IPC for the line-height change. Seen: a long title moving by whole pixels (`data-offset` 49 after 4 s of virtual time, 1.5 s pause then 20 steps a second), the focus-mode line at rest with an ellipsis, a short line static, the pager row `<`, "Page 1 of 3", `>` at the key height, both faces (pixel and `data-font="accessible"`), reduced motion through the prop and through `--force-prefers-reduced-motion` (all three lines `ellipsis`, no `data-offset`), `clip`, and the shelf at 3x with whole-pixel text rows. Screenshots `h-t0.png`, `h-t4.png`, `h-reduced.png`, `h-clip.png`, `h-accessible.png`, `h-system-reduced.png`, `app-shelf.png` in the session scratchpad `5b-5c/`; the server was killed and the harness files deleted (nothing of them is in the tree). Not seen: the history page (5.52c is not built), the CRT (5.54 is not built), hover and focus panels in a real browser, the real Tauri window |
| Rollback | revert the four commits in reverse order; 5.52 and 5.53 only add `components/{Marquee,FitLine,marquee*}`; 5.52a touches `textSize.ts`, `base.css`, `ui/package.json` and the lockfile (`fontkit`) and adds `textMetrics.ts` and `scripts/text-metrics.mjs`; 5.52b only adds files (`paging.ts`, `Pager.tsx`, `pager.css`, `TextMetricsContext.tsx`) |

### Size note
1,676 authored lines (added plus deleted, lockfile excluded) for four of six tasks, against a 1,750 plan for six: `size:exception` as accepted, within the 2,000 ceiling. Per commit: 510, 198, 513, 465. The tests are about 55% of it.

### Remaining
5.52c (history paging, with the `App` wrapper that provides `TextMetricsProvider` and its App test), then 5.54 (CRT layer). Both are untouched. Next slice: either a new PR from this branch, or the maintainer's re-slice.

## Slice 5b-5c (part 2): the CRT layer (task 5.54) - COMPLETE; PR 5b-5c is complete (5.52, 5.53, 5.52a, 5.52b, 5.54)

Branch `feat/m1-device-3` (from HEAD 0903730). Not pushed. Strict TDD, one green commit. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted for PR 5b-5c, hard ceiling 2,000. 5.52c was moved to PR 5b-5d by the maintainer on 2026-12-11 and is not touched here.

- Commit: `feat(ui): add the CRT layer: static ink scanlines between the display glass and its text` (5.54, 296 authored lines: `crt.css` 32, `crt.test.tsx` 257, `Display.tsx` 4 added and 2 deleted, `atoms.css` 1). PR 5b-5c total: 1,676 + 296 = **1,972 authored lines** (lockfile excluded), 28 under the ceiling.
- Shape: `Display` renders `<div class="display__crt" aria-hidden="true" />` before `.display__body`. `crt.css` (new, imported by `Display.tsx`) paints it with one `repeat-y` gradient tile: `background-size: 100% max(2 * --px, 4px)` and, inside the tile, `transparent` up to `--px - 1px`, `ink` for one device row, `transparent` after. So the line is the last device row of every other art row from 2x (period 2 art rows) and one line every four art rows at 1x (period 4 device rows). The layer is `position: absolute; inset: 0; z-index: 0; pointer-events: none`; `.display__body` gets `z-index: 1` (`atoms.css`); `.display` gets `isolation: isolate` so the two z-indexes stay inside the display and cannot reorder it against the settings panel of 5.49 or other device layers. Counted from the top of the display box.
- Preference: nothing new. `preferencesStore` already holds `crt` (default `true`) and `applyToRoot` already writes `data-crt="on|off"` on the root (5.24); the CSS is `:root[data-crt="off"] .display__crt { display: none }`, so with no choice made it is on. No JS reads the preference and the layer follows `--px`, not the text-metrics scale (which `App` does not provide until 5.52c), so it is right at the real window scale today. The toggle UI stays in 5.49.
- Why a separate style sheet: `atoms.css.test.ts` forbids `gradient(` in `atoms.css` (flat bevels), so the CRT rules live in `crt.css`; `scaling.css.test.ts` picks it up by itself (no fixed px on a box property).
- Test design: jsdom has no layout, so `crt.test.tsx` loads `atoms.css` and `crt.css` as text into a `<style>` (jsdom then resolves `getComputedStyle` for `display`, `position`, `z-index`, `pointer-events`) and evaluates the lengths of the rule itself: a small `calc()`/`max()` evaluator with `--px` set to N px, and the gradient stops read from the rule, give the ink rows of a display `layers.display.h` art rows tall. They are compared with the design rule (`designRows`, written from G1 round 2 with the 1x exception) and with hard-coded first rows (1x 0, 4, 8; 2x 1, 5, 9; 3x 2, 8, 14; 4x 3, 11, 19).
- Deviations from the design and tasks: (1) The 1x period follows the design's stated outcome ("one line every four art rows at 1x"), not the literal formula. Read literally, "every other art row" with `y % N == N - 1` gives a line every second art row at 1x (every other device row, which G1 rejected as too heavy: "every other device row" is in the rejected column of the CRT decision). The stylesheet has `max(2 * --px, 4px)`, which is the only place the rule differs between 1x and the rest. (2) The test of the two display rows of 5.52d runs against the current display text (the `h2` and the record line in `TurntableView`), because the rows do not exist yet; the structure it pins (layer before the body, text in the body, no background on the body) is what 5.52d's rows will sit in. (3) `.display { isolation: isolate }` and `.display__body { z-index: 1 }` are small additions beyond "a layer".
- Open design question for the maintainer: is the 1x rule above what G1 meant? One line (4 device rows apart) at 1x was kept because the design says so twice (decision 3 and the CRT row of the decisions table); if the literal rule was meant, change `4px` to `2px` in `crt.css` and the 1x cases in `crt.test.tsx`. Also for G3: the CRT is seen only with the real Tauri window and a real monitor at 125% and 150% (where `--px` is a whole number of CSS pixels but the zoom is the shell's); the harness below has no zoom.

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.54 | `atoms.test.tsx`, `atoms.css.test.ts`, `scaling.css.test.ts`: 32 pass before the change | `crt.test.tsx` written first: with `crt.css` missing the suite failed to load (ENOENT); with an empty `crt.css`, 15 of 16 failed on assertions (no layer, no rule, no rows) and only the evaluator check passed | 16 pass in `crt.test.tsx`; one test needed a fix of mine (jsdom reports an unpainted `background-color` as `rgba(0, 0, 0, 0)`, and the shorthand `background` with a `var()` leaves the longhands empty, so the test also asserts `background` is empty) | four scales with known rows and with the rule, on and off and on again, a second display consumer (`TurntableView`), a panel that must have no layer; four mutations of the style sheet all fail the suite (1x period 2 instead of 4: 2 tests; line on the first device row: 7; layer `z-index: 2`: 1; a painted `.display__body`: 1) | none needed; lint and typecheck clean |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui exec vitest run src/components/crt.test.tsx`: 16 passed. Full: `pnpm -C ui test`: 112 files, 1800 passed, 4 skipped (111 files and 1783 passed at the start of the part, +17: 16 new and one `scaling.css.test.ts` case for `crt.css`); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server (port 1420) plus headless Chrome (`--headless=new`, device scale factor 1) on a temporary page that mocks the IPC (`mockIPC`: logged in, one album, the playing turntable of the test fixtures, preferences with `crt` from the query) and renders the real `App`, in pairs (`crt=on` and `crt=off`) at 600 wide (3x), 400 (2x), 800 (4x) and, with `--px` forced to 1px on the same page, 1x. A script diffed the two screenshots over the display rectangle: the changed rows were exactly the design rule's rows (3x: 20 rows, 2, 8, 14 ... 116; 2x: 1, 5, 9 ...; 4x: 3, 11, 19 ...; 1x: 10 rows, 0, 4, 8 ...), the pixels that became `ink` came only from `shade` (9,410 pixels at 3x, no intermediate tones), and every fully painted text pixel (`mist`) was still `mist` with the CRT on (1,241 of 1,241 at 3x, 594 of 594 at 2x, 4,644 of 4,644 at 4x, 388 of 388 at 1x). The text edge pixels that mix with the background change colour on a line row, as any antialiased text would over a different background (headless Chrome antialiases the text with colour fringes). Screenshots `on-1x.png` to `on-4x.png` and `off-1x.png` to `off-4x.png` in the session scratchpad `5b-5c/crt/`; the server was killed and the temporary page, its script and the diff script were deleted (nothing of them is in the tree). Not seen: the real Tauri window, the transparent build, 125% and 150% scaling, the 5.52d display rows (not built), the settings toggle (5.49) |
| Rollback | revert the commit: it adds `crt.css` and `crt.test.tsx` and touches `Display.tsx` (one import and one element) and `atoms.css` (one line, `z-index: 1`); nothing else depends on them |

### Size note
296 authored lines for 5.54 (about 150 over its ~200 plan, mostly the style-sheet evaluator in the tests, about 90 lines), PR 5b-5c total 1,972 of 2,000: `size:exception` as accepted. The code is 38 lines (`crt.css` 32, `Display.tsx` 4, `atoms.css` 1, one blank).

### Remaining
PR 5b-5c has no task left. Next: PR 5b-5d starting with 5.52c (history paging, with the `App` wrapper that provides `TextMetricsProvider`), then 5.52d, 5.48, 5.52e, 5.46b, 5.51 and the rest.

## Slice 5b-5d (part 1): history paging, the two display rows with the icon strip, and the screen states (tasks 5.52c, 5.52d, 5.48) - PARTIAL (3 of 5 before the checkpoint); 5.52e and 5.46b NOT STARTED, 5.51 NOT TICKED

Branch `feat/m1-device-4` (from `feat/m1-device-3`, PR #46). Not pushed. Strict TDD, one green commit per task. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted for PR 5b-5d with a hard ceiling of 2,000 changed lines. **Stopped on purpose after 5.48 at 1,700 authored lines** (1,682 as one net diff against the base: 1,431 added and 251 deleted; lockfile excluded, none touched). The three tasks ran about 1.8x their plan (about 950 planned: 5.52c ~350 to 490, 5.52d plus 5.48 ~450). The next task, 5.52e, is planned at ~450 and would be about 800 at this ratio, so the PR would end near 2,500; 5.46b adds ~250 more. Neither was started, because starting either would cross the ceiling.

- Commits: `feat(ui): page the listening history by the text metrics instead of scrolling it` (5.52c, 623), `feat(ui): put two rows on the display and one row of icon keys in the strip` (5.52d, 919), `fix(ui): keep the brief's exact name for the flip key under its short label` (5.52d follow-up, 13), `feat(ui): place every screen state in the two display rows, the panel or the status line` (5.48, 145).
- 5.52c: `historyPaging.ts` (pure: `historyCapacity` = 176 - K - L - K - 3G, less L + G for a problem line and K + G more when retryable; `historyGroups`, `firstRowKey`, `pageHolding`), `HistoryView` (`Ready` pages through `paginate` and wraps the page in `Pager`; an entry is a focus-mode `FitLine` of "title - artists" and the time beside it, `flex: none`), `history.css`, and `App` wraps everything in `TextMetricsProvider`. A group with no entries is one row (its heading and the "none yet" line), so the existing copy and tests keep working and the capacity counts it. The page is remembered as the first entry shown (`place.anchor`): new entry keys go to page 1, a new capacity (scale or face) shows the page that holds that entry and re-anchors on that page's first entry, and a refresh that changes nothing (same keys, a problem line added) keeps the page. The ready state always shows the pager, even with one page ("Page 1 of 1"). Existing tests that matched an entry's title by text now match the start of "title - artists", and one test that expected no button at all now expects no Try again key.
- 5.52d: `displayLine.ts` (`displayLine`: fault, then volume failure, then notice, then phase line; `titleLine`), `TurntableView` (two `.display__row`s; the `h2` is row 2 with the clock beside it while nothing outranks it, else `sr-only` and a hidden live region plus a `FitLine` carry the message; stopped and error states are urgent notices; idle and loading are the phase copy; `clip` when the metrics scale is 1), `IconKey` and `iconKey.css` in `components/`, `Cued/NeedleUp/Playing/RunoutView` (Drop, Resume, Lift and Put back are icon keys named with the brief's exact words; the runout flip is a text key "Flip", or "Side C" for another disc), `FaderContainer.onFault`, `TurntableContainer` (`volumeFault`), `FaderView` and `fader.css` (the notice is gone). "Now playing: title" stays as a hidden polite line, "Next" and "Last track on this side" are gone, the runout statements stay as hidden lines, the progress bar stays under the two rows at 4 art px.
- 5.48: the states table and the paragraph rule in `TurntableView.display.test.tsx`, the three App-level cases in `App.test.tsx`, the vocabulary check now includes accessible names (the icon keys have no text) and pins the brief's words, the idle copy is "Nothing is playing. Put a record on.". The `App.test.tsx` mocks now answer `volume_get`, because a failed volume read now shows in display row 2 (see the risks).
- Deviations from the design and tasks: (1) The flip key shows "Flip" (or "Side C") while its accessible name stays the brief's "Turn the record over" (or "Put on side C"): the "Turn the record over" text cannot fit 84 px at 2x, and the brief's vocabulary table fixes the name. WCAG 2.5.3 (label in name) is therefore met for "Side C" but not for "Flip" (see the open questions). I first renamed it to "Flip the record over" and reverted in the follow-up commit. (2) The announcements of display messages are hidden `p` elements with `role` `alert` or `status` placed beside the `FitLine`, not the `FitLine` itself inside the live region, because the moving copies are `aria-hidden` and a live region may not announce an `aria-label` reliably; the cost is that the message exists twice in the tree (once hidden, once as the line's name). (3) The history entry text is "title - artists" in one line, and the artists are dropped when empty. (4) `1lh` sets the icon key height (`calc(1lh + 4 * --px)`), the only use of that unit. (5) 5.52d shipped the two rows and 5.48 only adds checks and one copy change: the placement of each state was complete in 5.52d. (6) `Next` was dropped together with "Last track on this side", as one line of the old live region.
- Open design questions for the maintainer: (a) History entry time is long ("Oct 8, 2026, 9:57 AM") and never shrinks, so at 2x the title keeps about four letters ("Trac..."; seen in the harness). A shorter form (a time for today, "Oct 8" for older) or a two-line entry would fix it; this is the design's rule, so it needs a decision. (b) The "Flip" key: keep the label-in-name mismatch, or give the key a name that contains "Flip" (for example "Flip the record over", against the brief's exact text)? (c) The connected session block still sits above the history and the shelf until 5.49: with it the pager row is below the fold at every scale (the panel still scrolls), and with it hidden the pages fit exactly (seen both ways in the harness). 5.52e's `sessionRows` term only covers the crate. Do 5.52e and 5.49 land together, or should history get the same transitional term? (d) Where do 5.52e, 5.46b, 5.52f, 5.49 and 5.52g go: this PR cannot take 5.52e (about 800) or 5.46b (about 350). (e) The row 2 messages (faults, volume failure) move as a marquee at 2x and 3x: an urgent fault is not legible at a glance. A shorter fault copy (message only, the todo on the sleeve or a tooltip) is a copy decision.
- Gate G3 note (5.56): the two marquee decisions are unchanged and no behavior changed. 5.52d wires `clip` at scale 1, so decision (b) (a clipped title at 1x has no full text anywhere) now applies to both display rows on a real display, not only to the unit tests; decision (a) (the transparent pause key) now also covers display row 2 (the "Pause the title" key is on a message, which makes the name less apt). I could not see 1x: headless Chrome never reports a viewport narrower than 400 CSS px, so the 1x case is covered only by the unit test.
- Risks: (1) the session block makes the history pager unreachable without scrolling until 5.49 (question c). (2) A failed `volume_get` (for example when logged out) now shows its fault in display row 2, which is more prominent than the old strip notice; with no session the fader asks for the volume and the display can say "Your Spotify session ended" next to the connect gate. Not changed here. (3) The native `progress` element is still the browser's blue, outside the four tones (from 5.46c; the first row of tasks that restyle it is not in this PR). (4) `lh` unit support (Chrome 109, Safari 16.4) is assumed for WebView2 and WebKitGTK.

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.52c | `src/features/history` and `App.history.test.tsx`: 91 pass before the change | `HistoryView.paging.test.tsx` written first: 13 of 14 fail (no pager, no paging); the 14th (no pager for empty, loading, unavailable) passes by design. `App.history.test.tsx`: the 2x case fails (the app does not provide metrics yet); the 3x case passes from the default 3x, as a triangulation partner | 111 pass; the existing `HistoryContainer` and `HistoryView` cases needed three matcher changes because the entry text is now one line (a retry test counted every button, now the Try again key) | 2x, 3x, accessible 2x and 1x capacities, a problem with and without Try again (4, 3, 2 plays), new data, same data, a scale change in both directions | none needed; lint and typecheck clean |
| 5.52d | `src/features/turntable` and `src/components`: 449 pass before the change | `displayLine.test.ts` (suite failed to resolve the module; written before the module, RED shown by moving the module away), 15 of 20 new display tests fail, 4 new strip tests fail, `IconKey` suites fail to load, the volume container test fails | 452 then 456 pass; 21 older tests changed on purpose (text matchers for the one-line title, the flip name, "Next" gone, the strip and fader notice moved) and one wrong expectation of mine fixed ("A one" is the track, not the album) | four phases for the strip, three icons, both flip labels, 1x and 3x clip against move, a fault over a volume failure | the `FaderView` notice and its CSS removed |
| 5.48 | the same suites, 449 plus the new 5.52d cases pass | one idle-copy case fails; the rest of the table passes by design (the placement was complete in 5.52d), and the paragraph rule is a pin | 1879 pass in the full run | nine states in the table, a logged-out panel against a faulty display, stale in the panel, needle up | none needed |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 116 files, 1879 passed, 4 skipped (112 files, 1800 passed at the start of the part, +79 tests, +4 files: `HistoryView.paging.test.tsx`, `displayLine.test.ts`, `IconKey.test.tsx`, `iconKey.css.test.ts`); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server (port 1420) plus headless Chrome (`--headless=new`) on a temporary page that mocks the IPC and renders the real `App`: 400 (2x), 600 (3x) and 800 (4x) wide, both faces, with and without `--force-prefers-reduced-motion`. Seen: history page 1 at 2x, 3x and 4x with the session block hidden by an injected style (the pages fit the panel exactly and the pager row sits at the bottom: 4 plays at 2x pixel, 7 at 3x pixel, with three albums above), the same with the session block shown (the pager is below the fold, as in question c), page 2, the accessible face at 2x, the playing, cued, needle-up and runout displays (two rows, the clock beside row 2, the progress strip), the icon keys in the strip (pause, play and back, and "Flip" next to the back key, all one key tall), a fault and a volume failure in row 2 as a moving marquee, and the logged-out display. Not seen: 1x (headless Chrome never goes below a 400 px viewport), a real pointer hover or focus panel, the Tauri window, motion in real time. Screenshots in the session scratchpad `5b-5d/`; the server was killed by its process id, the temporary page and script were deleted (nothing of them is in the tree). No screen scrolls where this PR guarantees it: the display rows and the strip never overflowed; the panel still scrolls (5.52g) |
| Record on the platter | The record is centred on the platter in the final frame: with reduced motion (which shows each state's final frame) the spindle and the platter ring share a centre in the playing shot. In the shots without reduced motion the record sits at the start of its slide (cued: partway from the bay, off-centre; playing and runout: a plain dark disc), because headless Chrome in virtual time does not advance `requestAnimationFrame`. So the off-centre 5b-5c shot was a mid-motion frame, not a placement defect. No task covers it, nothing changed |
| Rollback | revert the four commits in reverse order; 5.48 touches tests and one string; 5.52d adds `displayLine.ts`, `components/IconKey*` and `iconKey.css*` and touches the four phase views, `TurntableView`, `TurntableContainer`, `FaderContainer`, `FaderView`, `fader.css` and `turntable.css`; 5.52c adds `historyPaging.ts` and touches `HistoryView`, `history.css` and `App.tsx` (the provider wrapper) |

### Size note
1,700 authored lines (added plus deleted per commit, lockfile excluded) for three of five tasks, with 5.51 not reached: 623, 919, 13 and 145. The tests are about 60% of it. `size:exception` as accepted, within the 2,000 ceiling by 300.

### Remaining
5.52e (crate, sleeve and sleeve back layout), 5.46b (pull-out motion), then 5.51 (the checkpoint, to tick once its count is the full one or the maintainer re-slices), 5.52f, 5.49, 5.52g and the 5.55 to 5.57 tail. Next slice: a new PR from this branch, or the maintainer's re-slice (question d).

## Slice 5b-5e (part 1): the crate, the sleeve and the back of the sleeve in counted rows (task 5.52e) - COMPLETE; 5.46b NOT STARTED, stopped on purpose at the ceiling

Branch `feat/m1-device-5` (from `feat/m1-device-4`, PR #47). Not pushed. Strict TDD, one green commit. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted for PR 5b-5e with a hard ceiling of 2,000 changed lines. **5.52e is 1,764 authored lines** (1,503 added and 261 deleted, lockfile excluded, none touched; counted as in 5b-5c and 5b-5d), about 3.9x its ~450 plan, where the re-slice assumed 1.8x. 5.46b (~250 planned, 350 or more at the observed ratio) would end the PR near 2,100, so it was not started, as instructed; 5.52f, 5.49, 5.52g and 5.55 to 5.57 are untouched.

- Commit: `feat(ui): lay out the crate, the sleeve and the back of the sleeve in counted rows, with the auth states as a gate` (5.52e, 1,764).
- Pure modules. `shelf/crateLayout.ts`: `crateLayout(metrics, sessionRows)` (the cover is `min(172, 176 - sessionRows - 2L - 2K - 4G)`: 104 / 124 / 104 pixel and 100 / 120 / 100 accessible at 2x / 3x / 4x), `sessionBlockRows(metrics)` (heading, wrapped body, Log out key and the 1, 2 and 3 px of air: 66 at 2x pixel, 37 at 3x; the transitional term, deleted with 5.49), `sleeveCapacity` (176 less title, artists, pager row, two key rows and four gaps). `turntable/sleeveBackLayout.ts`: `sideKeyPages` (a disc is a row of side keys, more rows when a disc has more sides than a row holds; a page holds whole discs up to two rows; the rows of the tallest page are reserved so the tracks never move), `trackCapacity` (176 less side keys, their pager row when paged, the track heading, the bottom region `L + G + K` and three gaps), `sleeveBackLayout`.
- Views. `CrateView`: announce line (`FitLine`, with the live region as a hidden `p` beside it), a square cover sized by `--crate-cover`, key row 1 (`<` and `>` named "Previous album" and "Next album", the `keys` node, "Try again" when `onRetry` is given), key row 2 ("Put on the turntable"), a status line reserved even when empty. `ShelfView`: "Your shelf" is `sr-only`, the body is in a `hidden` wrapper while a sleeve is open (the crate stays mounted), refreshing, stale and the problem go to the crate's status line, the `keys` node sits on its own row under the message when there is no crate (empty, loading, error). `ShelfContainer` passes `keys` and `sessionShown` through. `SleeveView` (shelf): title and artists as `FitLine`s, sides as `paginate` groups (a blank side is one row) inside `Pager`, two key rows. `SleeveBack`: "Choose a side" is `sr-only`; side keys show the letter (`aria-label` "Side A 21:34" or "Side B, blank"); track heading `L`; tracks paged (a track is a button with a clipped `FitLine` and its time); the bottom region is `Pager stacked` with Close as its `extra`, or, while a question is asked, the `footer` confirm group (prompt line, then Confirm and Cancel), so the list is the same DOM node before and during the question; the side page and the track page open on the ones that hold the current side and track. `Pager` gained `noun`, `stacked`, `extra` and `footer`. `GrooveList` and `SideChooser` take a `range` and `show`.
- Auth. `AuthView.panelFor` is exported, its body is a plain string (the `code` element is gone), every non-connected state has `data-gate="true"`, `auth.css` lets a long word break. `App` creates the `AuthStore` now (5.49 would have) and passes it to `AuthContainer`; the shelf and history wrappers are `hidden` until the state is `connected` (both stay mounted), the "Back to the shelf" key shows only when connected, and the History key moved into the crate (`keys`).
- Deviations from the design and tasks: (1) The missing-client-ID copy was not shortened: as a string it wraps to 7 lines at 2x accessible, 123 of the 176 art px the gate has, so it already fits (a test pins the 7). (2) The side keys are laid out one disc to a row, not packed across discs, so the row count is exact with the disc groups the existing tests and roles require; a double album shows two rows (A B / C D), a six-disc box shows them two discs at a time. (3) A track in the sleeve back is a button holding a `clip` `FitLine` (ellipsis, no marquee, no tab stop inside a button), so a long track title cannot be read in full there; the history entry uses the focus-mode marquee. (4) The bottom region is a position line then a key row (`Pager stacked`), not the usual pager row, because the design's `L + G + K` and the six and eleven tracks per page only agree with that shape. (5) The live regions of the crate and the sleeve are hidden `p` elements beside the `FitLine`, as in 5.52d, so the text exists twice in the tree (the existing `findByText` calls in `ShelfContainer.test.tsx` now find the line by its group name). (6) With an album open in the sleeve, the History key is not reachable (it is in the crate, which is hidden): the old key was above everything. (7) Tests that changed on purpose: the logged-out App test (the gate, not "Log in to Spotify to see your shelf"), three focus tests (the question is a `p` holding a `FitLine`, so they take `closest("p")`), the side length test (the letter shows, the name carries the length), and the history-after-eject test (closes the sleeve first).
- Open design questions for the maintainer: (a) 5.46b: the PR is at 1,764 of 2,000, so 5.46b (~250 to 350) cannot join it; move it to PR 5b-5f (then about 1,950 expected) or a PR of its own. (b) With the session block above the shelf (until 5.49), the open sleeve overflows its panel at 2x and 4x by 9 (pixel) and 20 (accessible) art px, because the capacity left (20 at 2x pixel) cannot hold a heading and one entry; "Close sleeve" is then below the fold, reachable with Escape (the panel still scrolls until 5.52g). At 3x it fits. The crate and the sleeve back fit everywhere. Should 5.49 come before 5.52g in one PR with this, or should the session block hide while a sleeve is open? (c) The History key is in the crate, so with a sleeve open it is hidden (deviation 6). (d) Clipped track titles in the sleeve back (deviation 3). (e) "Try again" and "History" share key row 1 with the flip keys: they fit 172 px at every scale and face in the harness, but 5.52g's `bounds.test.ts` will have to prove the widest case.
- Gate G3 (5.56): none of decisions (a) to (g) was resolved or changed. (b) (clip at 1x) and (a) (the whole-line pause key) are now also seen on the crate's announce line and status line, which are `always`-mode `FitLine`s; (d), (e) and (g) are unaffected.
- Risks: (1) the whole document still scrolls in the harness window (the browser's own scrollbar showed at the right; `html, body, #root` are 5.52g). (2) 5.46b is the only task that animates the sleeve, so the pull-out is still instant. (3) `App` creates the auth store now; if 5.49 also creates one, there would be two: 5.49 must reuse this one.

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.52e | 116 files, 1879 passed, 4 skipped (full suite before the change) | `crateLayout.test.ts` and `sleeveBackLayout.test.ts` fail to load (modules missing), 3 new `Pager.test.tsx` cases fail; then 16 failing cases across `CrateView`, `ShelfView` and the new `SleeveView.test.tsx`; 7 in `SleeveBack.test.tsx`; 9 in `AuthView.test.tsx`; 4 in the App tests; one CSS pin (`auth.css.test.ts`) | 28 pass after the pure modules and `Pager`; shelf folder 109 pass; turntable and components 583 pass with 4 older tests changed on purpose; auth 54 pass; App 31 pass; one of my predictions was wrong and fixed in the test (the 3x sleeve has a second page for the blank side) | cover and rows at six scale and face pairs, a sleeve at 2x (4 tracks per page, three pages) and 3x (one page of tracks) and with the session block (one track), 2 and 6 and 12 sides (one row, two rows, three pages), 24 tracks at 3x (three pages) and a needle-up open on page 2, the question with the list as the same node, gates for seven states at six scales | `SleeveView` import of the IPC type replaced by one taken from the state (lint rule); `.turntable__time` rule deduplicated |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 120 files, 1939 passed, 4 skipped (116 files and 1879 passed at the start, +4 files, +60 tests); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server (port 1420, started as a plain background process and stopped by its own Windows PID, 27152) plus headless Chrome on a temporary page (`ui/h5b5e.html` and `ui/src/h5b5e.tsx`, deleted) that mocks the IPC and renders the real `App` with 200 albums and a 12-side album (side A with 24 tracks). The page measured, after the scenario ran, each panel's `scrollHeight` against `clientHeight`, `scrollWidth` against `clientWidth`, and every key, line and entry against the panel's inner box. Windows 500, 620 and 820 wide (2x, 3x, 4x: headless Chrome's smallest viewport is 500 and its window frame takes 16 px) in both faces, with the real fonts: the crate with the session block (cover 38, 87 and 38 art px), a failed refresh (status line and Try again), the open sleeve, the back of the sleeve with 24 tracks and 12 sides (the sides pager, "Sides 2 of 3"), a question on the back (needle up), and the gate states (logged out, missing client ID, error, loading). Result: every screen but the open sleeve fits its box with no offender (scroll height equals client height); the open sleeve overflows at 2x and 4x as in question (b); the missing client ID at 2x and 4x accessible overflowed by 3.5 px sideways until `overflow-wrap: anywhere` and then fitted. Screenshots in the session scratchpad `5b-5e/` (`crate-2x`, `crate-3x`, `sleeve-2x`, `sleeveback-2x`, `ask-3x`, `problem-2x-acc`, `missing-2x-acc`). Not seen: reduced motion runs (the crate flip and the marquees are the only motion here; the flip is `animation: none` by the existing CSS test), 1x, a real pointer, the Tauri window, the transparent build |
| Rollback | revert the commit: it adds `crateLayout.ts`, `sleeveBackLayout.ts`, `SleeveView.test.tsx` and `auth.css.test.ts`, rewrites `CrateView`, `ShelfView`, `SleeveView` (shelf), `shelf.css`, touches `SleeveBack`, `SideChooser`, `GrooveList`, `Pager`, `AuthView`, `auth.css`, `ShelfContainer`, `turntable.css` and `App.tsx` (the auth store and the gate), and their tests |

### Size note
1,764 authored lines for 5.52e alone (the tests are about 55% of it), `size:exception` as accepted, 236 under the 2,000 ceiling. 5.46b was not started because it could not fit.

### Process note
The first attempt to start the Vite server used `cmd //c start /B`, and Git Bash turned `/B` into the path `B:/`, which raised a "The system cannot find the drive specified" dialog on the desktop. The server was then started as a plain Git Bash background process and stopped by its own PID with `taskkill //PID 27152 //T //F` (double slashes, so no path conversion). No blanket kill was used.

### Remaining
5.46b (pull-out motion, pure `sleeveSteps` driven by `useMotion` at 12 fps), then 5.51 (still not ticked), 5.52f, 5.49, 5.52g and 5.55 to 5.57. The maintainer decides where 5.46b goes (question a).

## Slice 5b-5f: the sleeve pull-out and the G3 decisions (tasks 5.46b and 5.52h) - COMPLETE (2/2); PR 5b-5f is complete

Branch `feat/m1-device-6` (from `feat/m1-device-5`, PR #48). Not pushed. Strict TDD, one green commit per task. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted with a hard ceiling of 2,000 authored lines. **The PR is 1,400 authored lines** (counted as in 5b-5c to 5b-5e: added plus deleted per commit, lockfile excluded, none touched): 5.46b is 692 (675 added, 17 deleted; planned ~250, so 2.8x) and 5.52h is 708 (638 added, 70 deleted). 5.52f, 5.49, 5.52g (PR 5b-5g) and 5.55 to 5.57 are untouched.

- Commits: `feat(ui): pull the sleeve out of the bay in whole-pixel steps and turn it to its back` (5.46b, ede4ec6, 692) and `feat(ui): apply the G3 decisions on history times, the flip key, fault copy, the progress bar and a logged-out volume` (5.52h, 461a53e, 708).
- 5.46b. `motion/sleeveSteps.ts` (pure): `sleeveSteps(from, to)` is four grow steps (a smoothstep from the cover in the bay to the overlay, front face), four turn steps (the overlay squeezed to 50% then 10% of its width, centred, front; then 10% then 50%, back; never under 2 art px) and the back; every number is an integer; `closingSteps` is the same list reversed. `motion/useSleevePull.ts` plays the list at 12 fps (`FRAME_MS`) on the scene's `Scheduler` (injectable, `browserScheduler` by default) and returns the step to draw, or null at rest; the last step of the opening is the back itself, so it is not a step. A change of `open` starts the sequence in the same render (the React "adjust state while rendering" pattern, so nothing flashes at rest and `set-state-in-effect` stays quiet). Reduced motion (`usePrefersReducedMotion` or `options.reducedMotion`) never starts a sequence; turning it on halfway snaps to rest. `SleeveFlap.tsx` draws one step: the real cover on the front, a bare panel frame on the back, `aria-hidden`, no pointer. `TurntableView` mounts `SleeveBack` only while the hook is at rest, so focus moves into the dialog when the sleeve arrives; closing puts focus on the bay at once and plays the steps backwards over it. `scene/layout.ts` now exports `BAY_INSET` and `bayCover` (moved from `SceneView`), the rectangle the pull-out starts from and ends at.
- 5.52h (c). `historyState.ts`: `shortPlayedAt` ("Oct 8 9:57") and `shortHeardOn` ("Oct 8"), both with the year only when it is not the current year in the listener's time zone ("Oct 8, 2025 9:57"), a 24-hour clock, and an injectable `now`; `stateFromAnswers` takes `now` and each entry carries `short` beside `when`. `HistoryView` renders `<time><span aria-hidden>short</span><span class="sr-only">full</span></time>`.
- (d). The runout flip key keeps "Flip" and its name is "Flip: turn the record over"; "Side C" keys are named "Put on side C" (contain their label).
- (e). `describeFault` copy shortened (list below). `displayLine` returns `{ kind: "fault" | "volume", title, text, urgent }` (title is what happened, text what to do) and `spoken(line)` joins them for the hidden live region; `TurntableView` puts `title` in row 1 for a fault or a volume failure and `titleLine(...)` otherwise, so the record's title returns when it clears. Notices (a refused action, a stopped turntable, an error) are unchanged and stay in row 2.
- (f). `.turntable progress` is `appearance: none`, no border, no radius, `ink` track, `mist` fill, four art px tall; the WebKit and Gecko parts have one rule each because a selector list with an unknown part is dropped whole.
- (g). `Shown` gained `logged_out`; `FaderContainer` and `TurntableContainer` take `loggedIn` (default true); `App` passes its auth state (`connected`). Logged out: no `volume_get` on mount, focus or poll, `onFault(null)`, and the slider is `aria-disabled` with `aria-valuetext` "Log in to control the volume". On connecting, the volume is read and a failure then follows (e).

### Fault copy, old -> new (for the maintainer's review at G3)

Every new string was measured with `textMetrics`: the widest is 146 of 172 art px (a margin of 26, over 2x, 3x and 4x and both faces), and every one was seen static (`fits`, never moving) in headless Chrome at 2x, 3x and 4x in both faces.

| Fault | Old message | New message | Old todo | New todo |
|---|---|---|---|---|
| `no_device` | Spotify is not open on this computer, so there is nothing to play on. | Spotify is not open. | Open the Spotify app, then drop the needle again. | Open it, then retry. |
| `premium_required` | Spotify Premium is required to play records from Elepé. | Premium is required. | Spotify only lets Premium accounts be controlled this way. Upgrade your account, then drop the needle again. | Upgrade, then retry. |
| `logged_out` | Your Spotify session ended. | Your session ended. | Connect to Spotify again, then drop the needle. | Log in again. |
| `rate_limited` | Spotify asked Elepé to slow down. | Too many requests. | Wait a moment before the next action. The record is not affected. | Wait a moment. |
| `quota_exceeded` | Elepé has used up its Spotify request quota for now. | Request limit reached. | Wait for about an hour. The side keeps playing and the runout is still watched, but the position may be less exact. | Wait about an hour. |
| `unreachable` | Spotify could not be reached. | Spotify is unreachable. | Check your internet connection, then drop the needle again. | Check your connection. |
| `unexpected` | Something went wrong with the player. | Something went wrong. | Drop the needle again. If it keeps happening, put the record back in its sleeve and restart Elepé. | Drop the needle again. |

Other strings that changed: the flip key's accessible name "Turn the record over" -> "Flip: turn the record over"; the history time on screen "Oct 8, 2026, 3:04 PM" -> "Oct 8 15:04" and the album date "Oct 8, 2026" -> "Oct 8" (the full strings stay in the accessible name); an unreadable time on screen "At an unknown time" / "At an unknown date" -> "Unknown time" / "Unknown date" (the old strings stay in the accessible name); new, the fader's accessible reason "Log in to control the volume". Information the short copy drops: that the record is not affected (rate limit), that the side keeps playing (quota), why Premium is needed, and the restart advice for an unexpected fault. The "Log in again." todo uses "Log in" as the maintainer's (g) wording does, while the gate's key still reads "Connect to Spotify".

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.46b | `pnpm -C ui test`: 120 files, 1939 passed, 4 skipped | `sleeveSteps.test.ts` and `useSleevePull.test.tsx` fail to load (modules missing); 4 of 5 `TurntableView.pullout.test.tsx` cases fail (the fifth, reduced motion, passes by design: it pins what the old code already did) | 14 + 8 + 5 pass; the view test then caught a real defect (`browserScheduler` was imported from `useMotion`, which does not export it; the hook tests injected a scheduler and did not see it); the hook then failed the closing case once (a frame landing on an exact multiple of 1/12 s read as the step before: an epsilon in the index); `set-state-in-effect` lint made the hook start its sequence while rendering instead; 47 older tests failed because the browser's frame loop is inert in jsdom (they open the sleeve), so they ask for reduced motion (`reduceMotion` in `testFixtures.ts`) | two overlay sizes (even and odd, so a half pixel would show), open then close, a half-step loop turn that must not change the picture, reduced motion on from the start and turned on halfway, unmount | `bayCover` moved out of `SceneView` into `layout.ts`; the hook lost its `mounted` flag when the step alone was enough |
| 5.52h | 123 files, 1966 passed, 4 skipped (after 5.46b) | (d) 7 renamed or new flip-name cases fail; (c) 10 fail across `historyState.test.ts`, `HistoryView.test.tsx` and the paging test; (e) 9 copy and fit cases fail, then (stashing the two source files) 6 placement cases fail; (f) 3 of 4 CSS cases fail (the palette-only case passes by design: it is the guard); (g) 4 of 5 container cases and the App case fail (the logged-in cases pass by design) | 126 files, 2008 passed; 2 older volume tests and 1 App test changed on purpose for the new copy and the two rows | (c) 09:57, 15:04, 00:04, a year apart, a time zone that changes the day and the year, an unreadable time; (e) all seven faults x 2x, 3x, 4x x both faces, a fault and a volume failure that each clear; (g) logged out, logging in, logging out again, and a failure while logged in | the two rows' text is one helper (`faultLines`); `spoken` shared by the view and its test |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 126 files, 2008 passed, 4 skipped (120 files and 1939 passed at the start, so +6 files and +69 tests: 5.46b 123 files and 1966, +27; 5.52h 126 files and 2008, +42); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean after each commit; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server (port 1420, started as a plain Git Bash background process, stopped by its own Windows PID 20120 with `taskkill //PID 20120 //T //F`) plus headless Chrome (`--headless=new`) on a temporary page (`ui/h5b5f.html` and `ui/src/h5b5f.tsx`, deleted) that mocks the IPC and renders the real `App`. Windows 500, 620 and 820 wide (2x, 3x, 4x), pixel and accessible faces, with `--force-prefers-reduced-motion`. Measured: all 7 faults x 3 scales x 2 faces = 42 runs, every row `data-state="fits"` (static), row 1 the message and row 2 the todo; a volume failure while logged in (rows 1 and 2, `volume_get` called once); logged out (`calls: []`, slider text "Log in to control the volume", no alert); history with 12 plays and 4 albums (short times, "Oct 11, 2024" for another year, the full time in the `sr-only` span); the flip key ("Flip", name "Flip: turn the record over"); the progress bar (4 art px tall, `appearance: none`, `ink` track and `mist` fill, confirmed in the screenshot; `getComputedStyle` on the `::-webkit-progress-value` part reports the track colour in this Chrome, so the screenshot is the evidence for the fill); the sleeve at 2x: reduced motion shows the dialog at once, and without it the first frame (the cover grown from 82 to 97 art px wide over the platter) is drawn. Screenshots in the session scratchpad `5b-5f/`. Not seen: the sleeve's later steps and the closing (headless Chrome in virtual time does not advance `requestAnimationFrame`; they are covered by the pure `sleeveSteps` tests and the fake-clock hook and view tests), 1x, a real pointer, the Tauri window, a real `GET /me` or Spotify session |
| Rollback | 5.52h: revert 461a53e (touches `historyState.ts`, `HistoryView.tsx`, `RunoutView.tsx`, `displayLine.ts`, `turntableState.ts`, `TurntableView.tsx`, `TurntableContainer.tsx`, `FaderContainer.tsx`, `FaderView.tsx`, `volumeStore.ts`, `turntable.css`, `App.tsx` and tests; adds `turntable.css.test.ts`, `TurntableContainer.loggedOut.test.tsx` and `App.volume.test.tsx`). 5.46b: revert ede4ec6 (adds `sleeveSteps.ts`, `useSleevePull.ts`, `SleeveFlap.tsx` and their tests; touches `TurntableView.tsx`, `SceneView.tsx`, `layout.ts`, `turntable.css` and the `reduceMotion` helper in four test files). Revert 5.52h first |

### Deviations from the design and tasks
1. The pull-out is driven by `useSleevePull`, a sibling of `useMotion`, not by the `MotionEngine` inside it. The design says "driven by the same `useMotion` loop" and the task "driven by `useMotion` at 12 fps". The engine is built around the turntable state and writes a frame in place with no render; whether the sleeve is open is local view state of `TurntableView` and the sleeve is a mounted box, so it needs a render per step. The hook shares the engine's `Scheduler`, `browserScheduler`, `FRAME_MS` and `usePrefersReducedMotion`, so it keeps the same clock, 12 fps and the same reduced-motion rule.
2. The final step of the opening is the real `SleeveBack` rather than a drawn frame, and the dialog is not mounted while the sleeve moves: focus goes in when it arrives, and Escape and Close act only once it is at rest (about 0.7 s after the press). Closing hands focus to the bay at once and plays over it.
3. (c) the time is a 24-hour clock ("Oct 8 15:04"): the maintainer's example "Oct 8 9:57" has no AM or PM, so a 12-hour clock would be ambiguous, and 24 hours is also the shorter. With a different year the form is "Oct 8, 2025 9:57" (a comma after the day), which the decision does not spell out.
4. (e) covers faults and volume failures, as written. Notices (a refused action, the stopped turntable, a first-read error) use messages that Rust sends or `turntableState` words, are not in the fault table and may still be long enough to move in row 2.
5. (g) between starting the app and the first `auth_status` answer, `App` is not yet connected, so the fader's accessible text reads "Log in to control the volume" for a moment even for a listener who is logged in. Nothing visible changes (the fader has no text) and it clears when the session is known. A "checking" state in the auth store would remove it.

### Gate G3 (5.56), the points still open
- (a) The whole-line pause key: unchanged. Faults no longer move at all (they fit), so the question now concerns only titles and the notices of deviation 4.
- (b) A `clip` title at 1x: unchanged. The new fault copy is also too wide for 1x (the 27 px line), where it clips with an ellipsis as before.
- (h) Clipped track titles in the sleeve back and (i) the History key hidden while a sleeve is open: unchanged. The pull-out only adds the motion in front of the same dialog.

### Open design questions for the maintainer
- (a) Should the pull-out be folded into `MotionEngine` (deviation 1) so that a single `useMotion` owns every moving thing, at the cost of a view subscription per step? As built it is a second, small hook.
- (b) 24-hour or 12-hour clock for the short time, and "Oct 8, 2025 9:57" for another year (deviation 3).
- (c) Is the lost detail acceptable in the fault copy (a rate limit no longer says the record is unaffected, a quota no longer says the side keeps playing)? A longer text could live on the sleeve or in a tooltip instead.
- (d) Should the fault todo say "Log in again." (the wording of decision (g)) or "Connect again.", to match the key "Connect to Spotify" in the gate?
- (e) Should Escape and Close be available during the pull-out (deviation 2), for example by mounting the dialog at the first step, with the sleeve drawn inside the moving box?

### Risks
(1) The sleeve's later steps and its closing were not seen in a real browser (virtual time), only through fake-clock tests and the first frame. (2) The history page capacity is unchanged, so the shorter time frees width for titles but the pages hold the same number of entries. (3) `lh`, `appearance: none` on `progress` and the `-moz-` part are assumed for WebKitGTK and WebView2; seen only in Chrome. (4) Four existing test files now ask for reduced motion at start (`reduceMotion` in `testFixtures.ts`), because the browser's frame loop is inert under jsdom: a new test that opens the sleeve must do the same.

### Size note
1,400 authored lines for the PR (692 + 708; the tests are about 60%), `size:exception` as accepted, 600 under the 2,000 ceiling. 5.46b ran 2.8x its ~250 plan; 5.52h had no separate plan.

### Process note
Vite was started as a plain Git Bash background process and stopped by its own Windows PID (20120) with `taskkill //PID 20120 //T //F`; no blanket kill and no slash flag through Git Bash. The temporary harness page and script were deleted (nothing of them is in the tree); the Windows shortcut `design/art/elepe.lnk` was never staged. One stray `scene/turntable.css` created by a shell `cd` was caught by the CSS test count (one test too many) and moved into place before the 5.46b commit.

### Remaining
5.52f (account name), 5.49 (settings panel), 5.52g (scroll removal and bounds tests) in PR 5b-5g, then 5.55 to 5.57. 5.51 is still not ticked (its checkpoint concerned 5b-5d). 5.52g's `bounds.test.ts` should include every fault copy and the short history times.

## Slice 5b-5f (part 2): the maintainer's decisions of 2026-12-11 on the pull-out and the G3 copy (task 5.52i) - COMPLETE (1/1); PR 5b-5f is complete with three tasks

Branch `feat/m1-device-6`, not pushed. Strict TDD, one green commit for the task (`feat(ui): follow up the pull-out and the G3 copy with the maintainer's decisions`, 945aad1, 420 authored lines: 361 added, 59 deleted, lockfile excluded). Delivery `exception-ok`, `stacked-to-main`, `size:exception` with the 2,000 ceiling. **The PR is now 1,820 authored lines** (part 1 was 1,400: 5.46b 692, 5.52h 708; this part 420), 180 under the ceiling. 5.52f, 5.49, 5.52g (PR 5b-5g) and 5.55 to 5.57 are untouched, and the G3 points (a), (b) and (h) are not resolved.

- (1) The 24-hour clock was already what `shortPlayedAt` does (`hourCycle: "h23"`, 5.52h). It is now pinned by 'the short time uses the 24-hour clock': every hour from 0 to 23 as `Oct 8 H:07`, "Oct 8, 2025 21:05" for another year, and no AM or PM.
- (2) The `logged_out` todo is "Connect again." (was "Log in again.") and the fader's accessible reason is "Connect to Spotify to control the volume" (was "Log in to control the volume"), as the gate's key reads "Connect to Spotify".
- (3) `FaultCopy` gained `explanation`: the pre-5.52h message and todo joined by a space (the old strings are in the part 1 table; the `logged_out` explanation keeps its old todo, "Connect to Spotify again, then drop the needle."). `displayLine` carries it on a fault or a volume failure and `spoken()` returns it, so the hidden `role="alert"` (urgent) or `role="status"` paragraph announces the full text while row 1 keeps the short message and row 2 the short todo. Notices (refused actions, a stopped turntable, a first-read error) are unchanged.
- (4) `useSleevePull` now keeps the position on the way out (`-1` the bay, the number of steps the back at rest) instead of a step list per direction: a change of `open` halfway starts a run from the step on screen, one step per 1/12 s from that moment, so Escape or Close reverses from where the sleeve is (closing on the first step is at rest at once; opening again halfway of a close continues forward). `TurntableView` mounts `SleeveBack` whenever the sleeve is open, from the first step, and passes `moving` while the box moves: the dialog gets `data-moving="true"`, and `.sleeve-back[data-moving="true"]` is `opacity: 0` with `pointer-events: none`, so the moving box is what is seen while the dialog stays reachable by keyboard and assistive technology (no `display: none` or `visibility: hidden`). Focus moves into the dialog at the first step (as it did at rest before) and Escape or Close hand it back to the bay at once. `SleeveFlap` still draws the picture.
- (5) Docs only, already recorded in `design.md` (row "Pull-out motion").

### Strings that changed in this part (everything else is as in the part 1 table)
| Where | Old | New |
|---|---|---|
| `logged_out` todo (display row 2) | Log in again. | Connect again. |
| Fader accessible reason when logged out | Log in to control the volume | Connect to Spotify to control the volume |
| Hidden alert or status text of every fault and volume failure | the short message and todo ("Spotify is not open. Open it, then retry.") | the full original explanation (for example "Spotify is not open on this computer, so there is nothing to play on. Open the Spotify app, then drop the needle again.") |

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.52i | `pnpm -C ui test`: 126 files, 2008 passed, 4 skipped | Focused run of `src/features/turntable`, `src/features/history` and `App.volume.test.tsx` with the new and changed tests and no production change: 43 failed (7 `explanation` rows plus the todo and `spoken` cases, 3 display cases for the alert, the 7 vocabulary rows, 7 fault-role rows and 3 older volume or logged-out cases that now expect the full text, 2 fader-reason cases, 4 view cases for the dialog from the first step, Close and Escape, 4 hook reversal cases, 2 CSS cases); the 24-hour case passed by design (it pins what 5.52h built) | 126 files, 2028 passed, 4 skipped after the copy change (`turntableState.ts`, `displayLine.ts`, `FaderView.tsx`); the 4 hook cases passed after the rewrite of `useSleevePull` (a first run failed 4 of 12 because React runs a render again after a render-phase `setState`, so the test harness saw one step twice: the harness now collapses a repeated step, the hook returns the up-to-date step on the first pass); the view and CSS cases passed after `SleeveBack`'s `moving`, the mount condition and the rule; 2 container tests changed on purpose (they asserted the short alert text) | the 24-hour clock for all 24 hours and another year; seven faults each with its own full text; an urgent fault (alert) and a polite volume failure (status); Close on the first step (straight to rest) and during the turn (front face, then the four grow steps, never a back face); Escape during the grow; hook: close at step 5, at step 3 with half-step timing, at step 0, and reopen halfway of a close | `closingSteps` no longer imported by the hook (still exported and tested); one `Pull` state in place of a step list per direction; `SleeveFlap`'s doc comment says the dialog is under it from the first step |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 126 files, 2028 passed, 4 skipped (126 files and 2008 passed at the start, so +20 tests, no new file); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean; no Rust change, so no `cargo test` |
| Runtime harness | N/A. No real-browser run: the part 1 harness showed that headless Chrome in virtual time does not advance `requestAnimationFrame`, so a pull-out cannot be played there, and the change is covered by the fake-clock hook tests and the view tests with a hand-turned frame loop. Not seen: the real motion, a reversal under a real pointer, the first frame with the dialog mounted under the box in Chrome, the Tauri window |
| Rollback | revert 945aad1 (touches `turntableState.ts`, `displayLine.ts`, `volume/FaderView.tsx`, `motion/useSleevePull.ts`, `TurntableView.tsx`, `SleeveBack.tsx`, `SleeveFlap.tsx` (a comment), `turntable.css` and the tests beside them); it removes none of 5.46b or 5.52h that does not depend on it, and the revert restores the short alert text, the "Log in" wording and the dialog mounted only at rest |

### Deviations from the design and tasks
1. Part 1 deviation 2 (the dialog is not mounted while the sleeve moves, so Escape and Close act only at rest) is withdrawn by this task, as decided: the design row "Pull-out motion" already says the dialog is mounted from the first step.
2. The dialog is mounted under the moving box and not drawn (`opacity: 0`, no pointer) rather than drawn inside the box: the box is the picture and the dialog's layout is fixed to the overlay rectangle, so laying the back out in a shrinking rectangle would squeeze its keys. The cost: while the box moves a pointer cannot reach Close (it is not drawn), only the keyboard and assistive technology can; at rest it works as before. If "Close acts at once" should include the pointer, the moving box could take a click to close it (one handler on `SleeveFlap`).
3. The explanation is the old message and todo joined by one space, with the original wording kept whole (including "Spotify Premium" and "drop the needle again"); the `logged_out` explanation keeps "Connect to Spotify again", which already matches decision (2).

### Gate G3 (5.56), the points still open
(a) the whole-line pause key, (b) a `clip` title at 1x, (h) clipped track titles in the sleeve back and (i) the History key hidden while a sleeve is open: unchanged. The part 1 questions (b), (c), (d) and (e) are answered by this task (24-hour clock, the full text for assistive technology, "Connect again.", the dialog from the first step); question (a), whether the pull-out folds into `MotionEngine`, is still open.

### Risks
(1) The reversal and the unseen dialog are tested only in jsdom with a fake clock; the real browser has not drawn them. (2) `opacity: 0` on a focused element hides the focus ring while the sleeve moves (about 0.7 s); the focus itself is in the dialog. (3) The announcement is now long (up to about 170 characters for the quota fault) and is read in full on every change, which is what the decision asks for. (4) Part 1 risk 4 still holds: a new test that opens the sleeve and does not stub reduced motion must supply its own frame loop.

### Size note
420 authored lines (361 added, 59 deleted; the tests are about 60%), against about 600 allowed; the PR is at 1,820 of 2,000 and `size:exception` as accepted.

### Process note
No harness and no background process were started. `design/art/elepe.lnk` was never staged. Scripted edits kept the CRLF of `TurntableView.display.test.tsx`, `TurntableContainer.volume.test.tsx` and `tasks.md`.

### Remaining
5.52f (account name), 5.49 (settings panel), 5.52g (scroll removal and bounds tests) in PR 5b-5g, then 5.55 to 5.57. 5.51 is still not ticked. 5.52g's `bounds.test.ts` should include every fault copy (the short message and todo, now with "Connect again.") and the short history times; the full `explanation` is not drawn on the display and needs no bounds entry.

## Slice 5b-5g: the account name and the settings panel (tasks 5.52f and 5.49) - PARTIAL (2/3); 5.52g NOT STARTED, stopped on purpose at the ceiling

Branch `feat/m1-device-7` (from `feat/m1-device-6`, PR #49). Not pushed. Strict TDD, one green commit per task. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted for PR 5b-5g with a hard ceiling of 2,000 authored lines. **The PR is 1,559 authored lines** (counted as in 5b-5c to 5b-5f: added plus deleted per commit, lockfile excluded and none touched; the regenerated ts-rs binding, 7 lines, is left out): 5.52f is 616 (560 added, 63 deleted, less the 7 of binding; planned ~300, so 2x) and 5.49 is 943 (763 added, 180 deleted; planned ~300, so 3.1x). 441 lines are left under the ceiling. **5.52g (scroll removal and enforcement) was not started**: planned ~300, it would be 600 to 900 at the observed 2x to 3.1x, and the harness below found fit defects that it must fix first, so starting it would cross 2,000. 5.55, 5.56 and 5.57 are untouched; the G3 points (a), (b), (h) and (j) are not resolved.

- Commits: `feat(spotify): read the account name from /me and carry it in the logged-in snapshot` (5.52f, 751d203, 616) and `feat(ui): move the session block into a settings panel with the display toggles` (5.49, 93b8308, 943).
- 5.52f, Rust. `elepe-spotify/src/profile.rs`: `SpotifyProfile::account()` is `GET /me` through the shared client and returns the display name, else the id, else `None` (a blank string counts as none); it reads only those two fields, so no e-mail, country or product. Fixtures `me.json` and `me_no_display_name.json` (synthetic, recorded shape) and a README paragraph; **the scope need is UNVERIFIED** (expected none: `display_name` and `id` are public profile fields) and the test pins that the request carries only the bearer token and no query. `src-tauri`: `AccountReader` (new trait in `auth_backend.rs`, implemented for `SpotifyProfile`, with `UnavailableAccount` for the two fallback wirings in `lib.rs`; `SpotifyPorts` gained `profile`, built from the same client so one limiter sees every request) is injected into `AuthService`, now a struct (`new`, `status`, `login`, `logout`) holding a `tokio` mutex over `Option<String>`. `AuthSnapshot::LoggedIn { account: Option<String> }` (no longer `Copy`; `announce` takes a reference). The cache is filled on the first signed-in status or on login, emptied on logout, on a new login (a different account must be read again) and on any status that finds no session, and a failed `/me` caches nothing, so the next status asks again and a transient failure does not stick. The free functions `current`, `login` and `logout` keep returning `LoggedIn { account: None }`: the shelf command matches `LoggedIn { .. }` and makes no `/me` request. Wire shape pinned both ways (`account` is a string or `null`).
- 5.52f, UI. `AuthViewState.connected` carries `account: string | null`; test literals carry `account` (`App.test`, `App.history.test`, `ShelfContainer.test`, `AuthContainer.test`, `authStore.test`, `ipc/events.test`).
- 5.49. `design/art/layout.json` has `layers.settings` {10, 20, 180, 228}; `layout.mjs` requires it and reports "layer settings is short of the top of display" and "...short of the bottom of sleeveBack" (a taller rect on the device passes). `SettingsView` + `settings.css` + `settingsLayout.ts` (`settingsInner` 172 x 220, `settingsRows(m, session)`: 90 art px at 2x pixel, so most of the panel is free for later settings). `TopBarContainer` takes the one `AuthStore` (`App` passes the same one to `AuthContainer`), owns the open state, wires the two switches to `preferencesStore.update`, and renders the panel after the top bar; the settings button gets `aria-controls` while the panel is open. Focus: the heading takes it on opening, Escape returns it to the button, and Log out closes the panel without returning it, so the gate that replaces the session takes focus (the `AuthView` heading effect). `AuthView` draws nothing for `connected` (so the session block exists only in the panel), `onLogout`, `CONNECTED_BODY`, `sessionBlockRows`, `sessionRows` and every `sessionShown` prop are deleted. The panel is mounted outside `main.device`, so `settings.css` sets its own heading and text rules (found in the harness: the heading was the browser's bold 1.5em with a focus box).
- Deviations from the design and tasks: (1) The poller needed no change (it matches `SessionStatus`, not `AuthSnapshot`), and `auth_backend.rs` got a new trait instead of an `account()` on `AuthBackend`, because the profile reader needs the shared HTTP client that only `SpotifyBackend::ports()` builds; the task said "cached in `AuthService` memory", which holds. (2) The toggles are `role="switch"` keys with the state in words ("On"/"Off") and the light tone for On, not `aria-pressed` buttons like the pin: they are settings, not a pressed tool, and colour alone is not the state. (3) Log out closes the panel (the task does not say): leaving it open would cover the gate that the logout reveals. (4) A connected `AuthView` is `null`, so after a login focus is not moved anywhere (the old connected heading took it); the connect gate it leaves is where the user was. (5) The account line is a `FitLine` (always mode), so a long display name moves as a marquee, or ends in an ellipsis under reduced motion; its accessible name is the whole name.
- Open design questions for the maintainer: (a) While the settings panel is open the controls under it (shelf, history, turntable keys) stay in the tab order and are not `inert`, because the panel's open state lives in `TopBarContainer`, outside `main.device`; making them inert needs that state lifted into `App` (about 30 lines). (b) 5.52g does not fit in this PR (see the size note); it should be PR 5b-5h on its own, with the findings below as its first RED tests. (c) The settings panel has no explicit Close key (the settings button toggles it and Escape closes it); is that enough for a pointer-only user? (d) The accessible name of the account line is only the name ("Fixture Listener"), with no "Signed in as"; the spec asks for the name and nothing more.
- Gate G3 (5.56): points (a), (b), (h) and (j) are unchanged; the 5b-5f note "the session block makes the open sleeve overflow by 9 and 20 art px and puts Close sleeve below the fold" is cleared (see the harness). New for G3: the account name comes from a real `GET /me` and its scope need is UNVERIFIED (already listed).
- Risks: (1) `GET /me` may need a scope after all; the failure leaves "Spotify account" and the status logged in, so the worst case is a missing name. (2) The first status after login makes one extra request; a failing `/me` repeats it on every status until it works (one per app start or login in practice). (3) The settings button's `aria-controls` points at an element that exists only while open, so it is set only then.

### Findings of the real-browser harness for 5.52g (not fixed here; each needs its RED test first)
Measured at 500, 604 and 804 px (2x, 3x, 4x) in both faces, with 200 albums, 50 plays, 12 heard albums, a 12-side album with 24 tracks on every side, under reduced motion, as `scrollHeight` against `clientHeight` (and width) on every visible box, every visible element against its panel or display, and the document:
1. History entries are `L + 3` tall in `history.css` (`padding: 1px 0` plus the 1 px rule); the design, `ENTRY_CHROME` and `paginate` say `L + 2`. A full page overflows the panel by 2 art px at 3x pixel, 2x accessible and 4x accessible, and by 4 at 3x accessible; at 2x and 4x pixel it fits only through the slack of the capacity division. `bounds.test.ts` cannot see this (it is a CSS value), so the fix needs a CSS pin beside it. Overflow of up to 3 art px lands in the panel's own padding and stays visible under `overflow: hidden`, so only the 3x accessible case (4 px) would lose part of the pager row.
2. The open sleeve overflows by 2 art px at 3x accessible (it fits at 2x and 4x in both faces and at 3x pixel: the 9 and 20 px overflow of 5b-5e is gone).
3. Display row 2 while playing ("Playing side A" and a clock like "12:00 of 80:00", 14 characters once both times reach 10 minutes) is 6 art px too wide at 2x and 4x pixel and 13 at 2x accessible; the accessible display body is 2 art px too tall at 2x and 4x in the playing and the seven fault states (cause not yet found). Row 2 is not a `FitLine` while the phase line shows, so nothing clips it; 5.52g's bounds test must include the clock text for a long side.
4. Everything else measured clean at all six scale and face pairs: logged out, shelf, open sleeve (2x and 4x), settings (with a name and without), runout, error, and the back of the sleeve.

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.52f | `cargo test --workspace`: 561 passed, 0 failed; `pnpm -C ui test`: 126 files, 2028 passed, 4 skipped | `tests/profile.rs` and the two fixtures written first: the crate did not compile (`elepe_spotify::profile` missing); `commands/auth/tests.rs` rewritten against `AuthService`, `AccountReader` and `LoggedIn { account }`: `elepe` lib tests did not compile; `authState.test.ts` 'LoggedIn carries the account...' failed (1 of 6) | 4 profile tests pass; `elepe` lib auth tests 28 pass (a first run failed one of mine: `Scripted` answers logged out by default, so the status after a login read the cache as ended; the test now scripts logged in); `pnpm -C ui` auth suites 56 pass; full `cargo test --workspace` 573 passed (+12), full UI 126 files, 2029 passed (+1) | display name, null name (id), blank name and no id (3 bodies), 401, 403, 404, a body with a wrong type that must not echo the secret; first status and a second (one request), login, logout then login (two requests, a new name), a status with no session forgets it, a failed `/me` then a recovery, and no request for logged out or no client ID; wire shape with and without a name; store with a name from a refresh and from a login | `AuthService` tuple struct became a struct with methods; one helper (`named`) holds the cache rule |
| 5.49 | the same UI suite after 5.52f (2029 passed); `art:check` clean | `layout.test.ts` (3 cases fail: settings rect, missing layer, bad rects); `AuthView`, `AuthContainer` (7 fail: connected draws nothing, the gate after a logout, no connected heading), `App.test` (the cover is 124 at 3x: failed against 87), `SettingsView.test.tsx` (the module is missing), `TopBarContainer.test.tsx` and `App.settings.test.tsx` (10 fail); `settingsLayout.test.ts` was written with its module, and RED was shown afterwards by moving the module away; `settings.css.test.ts` was written after the sheet, as a pin of what the harness showed (no RED) | 130 files, 2055 passed, 4 skipped; the cover and the sleeve's capacity are the whole panel (`crateLayout(m)` and `sleeveCapacity(m)` take only the metrics) | 2x, 3x and 4x in both faces for the row budget and the key widths; a name and `null` for the account line; no session (toggles only); toggles by click, Enter and Space; Log out by one Enter; a logout from outside the panel while it is open; the account and Log out once in the panel and nowhere when it is closed; focus on the heading, on the button after Escape, on the gate after Log out | `sessionShown` removed from six components and their tests; `CONNECTED_BODY` and `sessionBlockRows` deleted |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `cargo test --workspace`: 573 passed, 0 failed, 1 ignored (561 before; +4 `profile.rs`, +8 in `auth/tests.rs` and `auth_backend.rs`); `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean; `pnpm -C ui test`: 130 files, 2055 passed, 4 skipped (126 files and 2028 passed at the start; +4 files: `App.settings`, `SettingsView`, `settings.css`, `settingsLayout`; the removed session-row cases are in the net); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean after each commit; the regenerated `AuthSnapshot.ts` is committed and a second `cargo test` leaves it unchanged |
| Runtime harness | Vite dev server (port 1420, started as a plain background process from `node node_modules/vite/bin/vite.js`, Windows PID 14392 read from `netstat`, stopped with `taskkill //PID 14392 //T //F`; port confirmed free) plus headless Chrome (`--headless=new --force-prefers-reduced-motion`) on a temporary page (`ui/h5b5g.html`, `ui/src/h5b5g.tsx`, deleted) that mocks the IPC and renders the real `App`, once per screen. Windows 500, 620 and 820 wide (inner 500, 604 and 804: 2x, 3x, 4x) in both faces. Screens: logged out, shelf (200 albums), open sleeve, settings with a long name, settings without a name, playing, runout, error, back of the sleeve, the seven faults, history on every page (50 plays and 12 heard albums), and a scripted settings run. The scripted run saw: focus on the heading on opening, `aria-expanded` true, Log out visible, the name once, `data-font` becoming `accessible` and `data-crt` becoming `off` through the real preferences store, Escape removing the panel and returning focus to the settings button, no Log out outside the panel, and Log out showing the connect gate with focus and closing the panel (all passed). Measurements and the screens that still overflow are in the findings above. Screenshots in the session scratchpad `5b-5g/`: `settings-2x`, `settings-3x-accessible`, `settings-no-account-4x`, `logged-out-2x`, `sleeve-2x`, `playing-2x`. Not seen: the Tauri window, a real pointer, motion (reduced motion was forced), 1x (headless Chrome's smallest viewport is 500), a real `GET /me`, and the "every screen has `scrollHeight == clientHeight`" check of 5.52g, which is red for the findings above by design |
| Rollback | 5.49: revert 93b8308 (adds `SettingsView`, `settings.css`, `settingsLayout.ts`, `App.settings.test.tsx` and their tests; touches `layout.json`, `layout.mjs`, `App.tsx`, `TopBarContainer`, `TopBarView`, `AuthView`, `AuthContainer`, the shelf views and `crateLayout`). 5.52f: revert 751d203 after 5.49 (adds `profile.rs`, `tests/profile.rs` and two fixtures; touches `auth_backend.rs`, `commands/auth.rs`, `commands/shelf.rs`, `lib.rs`, the binding and the UI auth state); reverting 5.52f alone would break `TopBarContainer`'s account line, so revert 5.49 first |

### Size note
1,559 authored lines for two of three tasks (616 and 943; the tests are about 60%), `size:exception` as accepted, 441 under the 2,000 ceiling. 5.52g (planned ~300) is estimated at 600 to 900 with its findings, so it was not started; it needs its own PR (5b-5h).

### Process note
Vite was started as a plain background process and stopped by its own Windows PID (14392) with a double-slash flag; no blanket kill and no slash flag through Git Bash. The first `--open false` argument I gave Vite did not open a browser. The harness page and script were deleted before the final commit (nothing of them is in the tree); `design/art/elepe.lnk` was never staged. Scripted edits kept the CRLF of `auth_backend.rs`, `shelf.rs`, `lib.rs` and `tasks.md`; there is no `sd`, `python` or `sed` on this machine, so edits went through a small Node replace helper kept in the scratchpad.

### Remaining
5.52g (scroll removal and enforcement, with the three findings above as its first RED tests: entry chrome `L + 3`, the 3x accessible sleeve, the playing phase line and the accessible display body), then 5.55 to 5.57 and 5.51 (still not ticked).

## Slice 5b-5h: the settings panel's accessibility and the scroll removal (tasks 5.52j and 5.52g) - COMPLETE (2/2); PR 5b-5h is complete

Branch `feat/m1-device-8` (from `feat/m1-device-7`, PR #50). Not pushed. Strict TDD, one green commit per task and a short green series for 5.52g. Delivery: `exception-ok`, `stacked-to-main`, `size:exception` accepted with a hard ceiling of 2,000 authored lines. **The PR is 1,025 authored lines** (counted as in 5b-5c to 5b-5g: added plus deleted per commit, lockfile excluded, none touched; the docs commit is not counted): 5.52j is 240 (211 added, 29 deleted) and 5.52g is 785 in three commits (235, 49 and 501), 975 under the ceiling. 5.52g was planned at ~300, so it ran 2.6x. No Rust change. 5.55, 5.56 and 5.57 are untouched, and the G3 points (a), (b), (h) and (j) are not resolved.

- Commits: `feat(ui): make the device inert while settings is open and add a visible Close key` (5.52j, 17d306a, 240); `fix(ui): fix the four fit defects the real browser measured before the scroll rules go` (ab3c57c, 235); `fix(ui): show a failed history refresh as the one fitted line the page budget reserves` (2e6ac67, 49); `feat(ui): remove every scroll rule and enforce no scrolling with style and bounds tests` (a7f684a, 501). Each was green alone (lint, typecheck, the whole UI suite, `art:check`, `tokens:check`, `metrics:check`).
- 5.52j. `App` holds `settingsOpen` and puts `inert` on `main.device` while it is true (the shelf, the turntable, the strip and the fader; the top bar and the panel are outside it). `TopBarContainer` takes `settingsOpen` and `onSettingsOpenChange` (Escape, the Close key and Log out call it; Escape and Close hand focus back to the settings button, Log out does not, so the gate that appears takes it, and it lifts `inert` first). `SettingsView` has a last row, a "Close" key (`margin-top: auto`, so it rests on the bottom edge of the `settings` rect) and `settingsRows` counts it (still at most 116 of the 220 art px, at 4x accessible with a session). Its accessible name is "Close settings" (it contains the label, WCAG 2.5.3) because the window's own Close key is on screen and two buttons named Close would be ambiguous.
- 5.52g, defects (each with its RED test first, measured before and after in the real browser, see the table below). (1) `history.css`: `.history__item` padding is the top only, so an entry is L + 2; `rowChrome.css.test.ts` pins the chrome (padding above and below plus the rule) of the history entry, the sleeve track and the sleeve-back track to `ENTRY_CHROME`. (2) `shelf.css`: the 2 px margin under `.sleeve__page` is gone, so the open sleeve has the four gaps `sleeveCapacity` counts (the same test pins the `gap` and the absence of the margin). (3) `turntable.css`: `.display__row h2` is `flex: 1 1 0; min-width: 0`, so while a record plays the heading in row 2 gives way to the clock (a marquee, or an ellipsis under reduced motion) and the row never grows. (4) new pure `turntable/displayLayout.ts` (`displayInner` 172 x 32, `displayRows`: two lines and a progress bar of 4 art px, or what two accessible lines leave, 2, at 2x and 4x, never under 2); `TurntableView` sets it as `--progress-height` on the display and `.turntable progress` reads it. The cause the 5b-5g note called "not yet found" is plain arithmetic: 15 + 15 + 4 is 34 of the 32 art px the display holds.
- 5.52g, a fifth fit defect found while writing `bounds.test.ts`: the problem line over a ready history (a failed refresh) was a wrapping `p`, but `historyCapacity` reserves one line and a gap for it, so a long backend message (such as "There is no valid Spotify session. Log in again.", three lines at 2x accessible) took more and only the slack of the capacity division kept it in the panel. It is now a `FitLine` with the hidden alert beside it (the same pattern as the crate's status line); with nothing else on the panel (`unavailable`) the message stays block text. RED: 'a failed refresh over the lists is one fitted line'.
- 5.52g, removal and enforcement. `atoms.css`: `.panel` and `.display__body` are `overflow: hidden`, the pixel scrollbar rules are deleted; `base.css`: `html, body, #root` get `overflow: hidden; overscroll-behavior: none`; the `Panel` doc comment and the `atoms.css.test.ts` scroll case are inverted. `noScroll.css.test.ts` (node) walks every style sheet under `ui/src` for an `overflow`, `overflow-x` or `overflow-y` of `auto`, `scroll` or `overlay` (also the two-value shorthand), for `::-webkit-scrollbar` and `scrollbar-` declarations, checks `html, body, #root` and the panel and display body, scans component sources for inline scrolling overflows, and tests its own matchers. `bounds.test.ts` (node, pure) runs N = 2..4 in both faces: the display rows, the crate with 200 albums (always one cover), the open sleeve with 12 sides of 24 tracks (paged, every track once, no page past `sleeveCapacity`), the back of the sleeve (side keys at most two rows, 24 tracks paged), the history with 50 plays and 12 heard albums with no problem, a plain one and a retryable one, the settings rows with and without a session, every auth gate through the real `panelFor` (including the two longest backend messages), the worst shelf, history and sleeve block copy by `wrapLines`, every fault message and todo through the real `describeFault` (at most one row), the longest clock, every key row (panel 172, strip 84: the icon keys are 15 art px), and the 1x case (two lines do not fit, a fault is wider than a row, `.fit-line` ends in an ellipsis, every box is `overflow: hidden`, and the history still pages one entry at a time). `KEY_SIDE_CHROME` (6) moved from `sleeveBackLayout.ts` to `textMetrics.ts` and `atoms.css.test.ts` pins it to `.pixel-button`.

### Real-browser harness, defects before and after
Headless Chrome 158 driven over the DevTools protocol (details below), art px past the box, at 200 albums, 50 plays, 12 heard albums, 12 sides of 24 tracks:

| Defect | Before | After |
|---|---|---|
| (1) history entry L + 3 | the pager past the panel's content box by 2 (3x pixel, page 1), 1 (3x pixel, page 2), 3 and 4 (3x accessible), 2 (2x and 4x accessible) | 0 at every scale, face and page |
| (2) open sleeve | "Close sleeve" past the box by 2 at 3x accessible | 0 |
| (3) playing row 2 | the clock past the row by 5.5 (2x pixel), 2.75 (4x pixel), 8.5 (2x accessible), 4.25 (4x accessible); the display body 7 to 13 wide | 0; the heading moves or ends in an ellipsis |
| (4) display body height | the progress bar past the body by 2 at 2x and 4x accessible, in the playing state and the seven faults | 0 |

### Real-browser harness, overflow table after 5.52g
312 runs: 52 screens x 3 scales (400, 600 and 800 px wide: `--px` 2, 3, 4) x 2 faces, reduced motion forced, the real fonts, the real `App` on a mocked IPC. Per run, every visible element was checked three ways: (a) scrollable overflow, `scrollWidth > clientWidth` or `scrollHeight > clientHeight`; (b) every child box inside its parent's padding box, and every element inside the content box of its panel, display body or strip; (c) overflow `auto` or `scroll`, or a vertical bar. Then wheel (vertical and horizontal, three points over the device) and PageDown, End, ArrowDown and Space were sent and every `scrollTop`, `scrollLeft` and the window offset compared.

| Screen (scenes) | Runs | (a) scroll | (b) past parent or box | (c) scrollbars | Wheel and keys moved |
|---|---|---|---|---|---|
| logged out, missing client ID, auth error, loading (4) | 24 | 0 | 0 | 0 | 0 |
| shelf with 200 albums (1) | 6 | 0 | 0 | 0 | 0 |
| shelf empty, shelf error (2) | 12 | 0 | 0 | 0 | 0 |
| open sleeve (12 sides, 24 tracks), sleeve error (2) | 12 | 0 | 0 | 0 | 0 |
| history pages 1 to 11, empty, error, failed refresh over the lists (14) | 84 | 0 | 0 | 0 | 0 |
| settings with a name, settings without (2) | 12 | 0 | 0 | 0 | 0 |
| record cued, needle up (2) | 12 | 0 | 0 | 0 | 0 |
| back of the sleeve, side pages 1 to 3 of tracks, with the question asked (5) | 30 | 0 | 0 | 0 | 0 |
| playing (12:00 of 80:00 and 79:50 of 80:00), runout (3) | 18 | 0 | 0 | 0 | 0 |
| each fault, playing and cued (14), volume failure (1) | 90 | 0 | 0 | 0 | 0 |
| turntable error, turntable stopped (2) | 12 | 0 | 0 | 0 | 0 |
| **Total** | **312** | **0** | **0** | **0** | **0** |

What `scrollHeight == clientHeight` and `scrollWidth == clientWidth` mean here, exactly. Two kinds of element do not literally satisfy it and are counted apart, not as overflow: (i) the marquee and ellipsis lines (`.fit-line` and what is inside), whose text is wider than its box by design (1,346 element readings over the 312 runs); (ii) text whose font content area is taller than its line box (the pixel face at 26 px on a 28 px line), which reports a few device px of `scrollHeight` that no ink reaches (2,801 readings; the check tolerates up to 1.25 x the font size less the line height). With those two set apart, no element in any run has scrollable overflow, none lies outside its parent, panel, display body or strip, none has a scrollbar, and the document itself (`html`, `body`, `#root`) has none. Positive control: with the document made scrollable and 3,000 px tall, the same wheel event moved `scrollY` to 400; as built it stays 0, and so does every panel's `scrollTop`. Screenshots (60, at 2x, 3x and 4x in both faces: logged out, shelf, sleeve, back of the sleeve, history page 1, settings, playing, runout, a fault, the volume failure, and the history with a failed refresh) are in the session scratchpad `5b-5h/shots/`.

### TDD cycle evidence
| Task | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|------|------------|-----|-------|-------------|----------|
| 5.52j | `pnpm -C ui test`: 130 files, 2055 passed, 4 skipped | 10 failures in 5 files (`settings.css.test` 1, `settingsLayout.test` 3, `SettingsView.test` 2, `TopBarContainer.test` 1, `App.settings.test` 3); two cases pass by design (Log out lifts `inert`, the window's own Close key keeps working) | 14 files, 142 passed in the focused run, then 130 files, 2064 passed | `inert` set and removed by Escape, by the settings button and by Close; with and without a session; rows at 2x to 4x in both faces; the Close key by click and by Enter; every focusable element outside the panel and the top bar sits under an `inert` ancestor | the Escape listener keeps its dependencies (`settingsOpen`, `onSettingsOpenChange`); no ref indirection kept |
| 5.52g (1) and (2) | 130 files, 2064 passed | `rowChrome.css.test.ts`: the history entry is 3 against 2, the sleeve page keeps its margin (the sleeve track and the sleeve-back track pass by design: the guards) | 53 files, 801 passed in the turntable, history and shelf folders | three entry rules and a shorthand reader tested on one, two, three and four lengths | none needed |
| 5.52g (3) and (4) | the same | `turntable.css.test.ts` (the heading flex, the progress height), `TurntableView.display.test.tsx` (6 cases, `--progress-height`), `displayLayout.test.ts` (module missing) | the same 53 files green, then 132 files, 2082 passed | 6 scale and face pairs for the progress height (4 at 2x, 3x, 4x pixel and 3x accessible, 2 at 2x and 4x accessible), the 1x floor of 2, the two rows | `displayRows` is the one place the 4 and the 2 come from |
| 5.52g (history line) | 132 files, 2082 passed | `HistoryView.test.tsx`: the failed refresh is a hidden alert plus one `fit-line` group (the unavailable block text passes by design) | 7 files, 122 passed | the message as `FitLine` over the lists and as block text when alone | none needed |
| 5.52g (removal) | 132 files, 2082 passed | `noScroll.css.test.ts`: 4 real expectations fail (`atoms.css` scrolling overflow, its scrollbar rules, `html, body, #root`, the panel and display body); `atoms.css.test.ts` scroll case inverted, fails; the KEY_SIDE_CHROME pin fails | 15 files, 170 passed in the focused run; then 134 files, 2212 passed | each matcher tested with scrolling and non-scrolling samples (a two-value shorthand, a commented-out rule, `overscroll-behavior`) | `KEY_SIDE_CHROME` moved next to `KEY_CHROME` |
| 5.52g (`bounds.test.ts`) | the same | not red: it was written against models that already hold, so it passes on its first run; to show it is not vacuous, setting `KEY_SIDE_CHROME` to 30 made 12 key-row cases fail, and the checker has its own cases (a page past its capacity, a narrower box wraps more) | 88 cases pass | six scale and face pairs per view, three history problem shapes, seven gates and long messages | one case per toggle spelling instead of a map |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused tests | `pnpm -C ui test`: 134 files, 2212 passed, 4 skipped (130 files and 2055 passed at the start, so +4 files: `displayLayout.test`, `rowChrome.css.test`, `noScroll.css.test`, `bounds.test`, and +157 tests); `pnpm -C ui lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` clean after each commit; no Rust change, so no `cargo test` |
| Runtime harness | Vite dev server (port 1420, started as a plain Git Bash background process, Windows PID 3836 read from `netstat`, stopped with `taskkill //PID 3836 //T //F`; port confirmed free) and one headless Chrome 158 spawned by a Node script over the DevTools protocol (`Emulation.setDeviceMetricsOverride` at 400, 600 and 800 px wide, 1.5 times as tall, so `--px` is exactly 2, 3 and 4 and the document is 200 N by 300 N as the shell makes it; `Emulation.setEmulatedMedia` for reduced motion; `Input.dispatchMouseEvent` wheel and `Input.dispatchKeyEvent` for the scroll inputs), killed by its own PID tree at the end of the script (no headless Chrome or Node left; the user's Chrome was not touched). A temporary page (`ui/h5b5h.html`, `ui/src/h5b5h.tsx`, deleted) mocked the IPC and rendered the real `App` once per screen. Results and the before and after of the four defects are in the two tables above |
| Rollback | the removal and enforcement: revert a7f684a (restores the scroll rules; `noScroll.css.test`, `bounds.test` and the `KEY_SIDE_CHROME` move go with it); the history line: revert 2e6ac67; the four defects: revert ab3c57c (adds `displayLayout.ts`; touches `history.css`, `shelf.css`, `turntable.css`, `TurntableView.tsx`); 5.52j: revert 17d306a (touches `App.tsx`, `TopBarContainer`, `SettingsView`, `settingsLayout.ts`, `settings.css` and their tests). Revert a7f684a first: with scroll restored the other three are still correct |

### Deviations from the design and tasks
1. The visible Close key's accessible name is "Close settings", not "Close" (it contains its label); the task says only a visible "Close" key.
2. `TopBarContainer` no longer owns the panel's open state: it takes `settingsOpen` and `onSettingsOpenChange` from `App` (the task's own "lifted into `App`"), and its tests render it through a small stateful harness.
3. A fifth fit defect (the history problem line) is fixed in this task; the task listed four.
4. In the playing phase the heading in row 2 is what gives way to the clock, so at 2x and 4x, in both faces, "Playing side A" moves (or ends in an ellipsis under reduced motion) beside a whole clock. The design says row 2 shows the heading text and the time; it does not say which one yields.
5. The progress bar is 2 art px tall at 2x and 4x in the accessible face (the design and `layout.json` say 4); two accessible lines leave only 2.
6. `bounds.test.ts` takes the labels of the shelf, history and sleeve blocks and of the key rows as literals (they are inline strings in the views); the auth copy comes from the real `panelFor` and the faults from the real `describeFault`. If a label changes, the test does not follow it. It also reads the 1x clip from the style sheets, not from a render (the render is in `TurntableView.display.test.tsx`).
7. The harness used emulated widths of exactly 400, 600 and 800 px, not windows of 500, 620 and 820: same N, and the document is exactly the size the shell gives it. 1x was not run in a browser.

### Gate G3 (5.56), the points still open
(a) the whole-line pause key, (b) a `clip` title at 1x, (h) clipped track titles in the sleeve back and (j) closing the sleeve by click during the pull-out: unchanged. Two things G3 can now also look at: the heading in row 2 of the playing display moves at 2x and 4x (deviation 4), and the history's failed-refresh line moves or ends in an ellipsis like any other `FitLine`, so its full text is on the hidden alert only.

### Open questions for the maintainer
- (a) Row 2 while playing: should the heading give way to the clock (as built), or should the copy get shorter ("Side A" and the clock) so nothing moves at 2x? The width is 178 art px against 172 at 2x pixel.
- (b) While the settings panel is open the top bar (pin, minimize, close) stays operable, because it is outside the device. Is that wanted, or should the top bar also be inert except the settings button?
- (c) The progress bar thins to 2 art px at 2x and 4x in the accessible face. Acceptable, or should the accessible face drop the bar there?
- (d) Should the 1x layout be seen once in a real window (the harness could emulate 200 px wide; it was not run), or is the style and bounds test enough until G3?

### Risks
(1) The shelf, history and sleeve block copy in `bounds.test.ts` is a literal copy of the views' strings (deviation 6): a longer new string is caught only when someone adds it to the test. (2) The history page arithmetic counts 3 gaps (6 art px) while the sheet uses a 1 px heading margin and a 2 px group margin (3 art px), so the model is the tighter one and a full page keeps at least 3 art px of slack; the harness agrees on the data above, and a different mix of groups was not tried. (3) The scroll inputs were sent through the DevTools protocol, not from a real wheel or touch device, and not in WebView2 or WebKitGTK. (4) The `inert` attribute is not implemented by jsdom: the test proves that every focusable element outside the panel and the top bar sits under an `inert` ancestor, not that a browser skips them (the harness did not tab through it).

### Size note
1,025 authored lines for the PR (240 + 235 + 49 + 501; the tests are about 65%), `size:exception` as accepted, 975 under the 2,000 ceiling. 5.52g ran 2.6x its ~300 plan, 5.52j had no separate plan.

### Process note
Vite was started as a plain Git Bash background process and stopped by its own Windows PID (3836) with a double-slash flag; no blanket kill and no slash flag through Git Bash. The headless Chrome was started and killed by PID from a Node script, never by image name. The harness page and script were deleted before the docs commit (nothing of them is in the tree); the Windows shortcut `design/art/elepe.lnk` was never staged. Scripted edits kept the CRLF of `TurntableView.display.test.tsx`, `base.css` and `tasks.md`. No commit carries an attribution line.

### Remaining
5.55 (docs and the full CI set), 5.56 (G3, the user's live check) and 5.57, and 5.51 (still not ticked). 5.55 should record the no-scrolling fit model, the 1x ellipsis rule, `displayRows` and the `settings` rect in `design/art/README.md`.

## Task 5.55: CI and docs before gate G3 - COMPLETE (1/1)

Branch `feat/m1-device-9` (from `feat/m1-device-8`, PR #51). Not pushed. Docs and a CI run only: no production code changed, and no check failed, so Strict TDD had no RED step.

### What the docs now say
- `design/art/README.md` has four new sections before "The app icon". "No scrolling: how text is made to fit" covers the style rule (`noScroll.css.test.ts`, `overflow: hidden` on `html`, `body`, `#root`, `.panel` and `.display__body`), `textMetrics` and `wrapLines` (pure arithmetic over advance tables, never a DOM measurement), `FitLine` and `Marquee` (20 steps a second, 1.5 s rest, `always` and `focus` modes, reduced motion, the pause key), `paginate` and `Pager`, the counted rows (`crateLayout`, `sleeveCapacity`, `sleeveBackLayout`, `historyCapacity`, `displayRows`, `settingsRows`), the guarantee at 2x to 4x in both faces (`bounds.test.ts` and the 312-case browser run) and the 1x rule (`clip`: an ellipsis, never moving, no full-text panel, no tab stop; the panels still page and every box clips). A sub-section says how to regenerate the advance tables (`pnpm -C ui metrics`, `metrics:check`, `ui/scripts/text-metrics.mjs`, and the regeneration test). "The icon transport keys" covers `IconKey` (play, pause, back and their accessible names). "The settings panel" covers the `settings` rect {10, 20, 180, 228}, its rows, the Close key, the `inert` device while it is open and the top bar staying operable. "The account name" covers `GET /me`, the in-memory cache, "Spotify account" as the fallback and the scope need, UNVERIFIED until G3.
- `tasks.md`: 5.55 is ticked with a progress note; 5.56 gains the 2026-12-11 observations from 5b-5h, and its two "Transitional and expected to clear with 5.49" sentences are replaced by the finding of the 5b-5h harness (0 overflow). The 5.56 and 5.57 checkboxes are untouched.

### CI results (local, Windows, the task's commands)
| Check | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0, no warnings |
| `cargo test --workspace` | exit 0: 24 result lines, 573 passed, 0 failed, 1 ignored (includes the Tauri shell `elepe`, which CI runs in its own job) |
| `pnpm -C ui test` | 134 files, 2212 passed, 4 skipped, 0 failed |
| `noScroll.css.test.ts`, `bounds.test.ts`, `textMetrics.test.ts` (run on their own) | 3 files, 146 passed; the case "equal a regeneration from the shipped fonts" is in `textMetrics.test.ts` |
| `pnpm -C ui lint`, `typecheck` | exit 0 |
| `tokens:check`, `metrics:check` | exit 0 |
| `art:check` | `art:check: ok` |
| ts-rs bindings up to date | `git diff --exit-code ui/src/ipc/bindings` after `cargo test --workspace` (the shell tests regenerate them, as the CI step does): no diff and no new file |

Not reproduced: the workflow runs the Rust crates with `--all-features` and `--exclude elepe`, and `cargo doc` with `-D warnings`; this run used the workspace with default features and did not run `cargo doc`. The CI runs on Linux; this was Windows.

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and exact result | the full set above; no production change |
| Runtime harness | N/A: documentation only, no runtime boundary changed |
| Rollback | revert the `docs(art)` commit (the README only) and the `docs(openspec)` commit (this file and `tasks.md`) |

### Remaining
5.56 (G3, the user's live check) and 5.57, and 5.6, which 5.57 ticks. 5.56 now lists the observations to check live.

## Slice 5i-1: panels and display (task 5.58: 5.58a, 5.58b, 5.58c, 5.58d) - COMPLETE (4/4); PR 5i-1 is complete

Branch `feat/m1-device-10` (from `feat/m1-device-9`). Not pushed. Strict TDD, one green commit per sub-task. Delivery: `exception-ok`, `stacked-to-main`; hard ceiling of 2,000 authored lines. Rust and the ts-rs bindings were not touched.

- Commits: `feat(ui): end every panel above the fader row` (5.58a, 3953247, 348 authored lines); `feat(ui): place each panel on its own rect and keep focus on a visible key` (5.58b, b404f4e, 449); `feat(ui): lay the display out as glass, CRT, frame glints and text` (5.58c, 01974fc, 395). Total for those three 1,192 authored lines (1,053 added, 139 deleted; lockfile none), planned ~1,300; with 5.58d (b811497, 508) the slice is 1,700 (1,668 net over 53a2184..HEAD), 300 under the ceiling.
- 5.58a (F1). `layout.json`: `sleeveBack` {10, 64, 180, 170} and `settings` {10, 20, 180, 214}. `layout.mjs` gains `PANEL_BOTTOM` (234) and `panelProblems`: every panel rect (`sleeveBack`, which the shelf, history, shelf sleeve and sleeve back share, and `settings`) must end at art y 234 at the latest and keep at least 3 px above `volume`. `PANEL_EDGE` (4) moved into `textMetrics.ts`; `PANEL_INNER_HEIGHT` and `PANEL_INNER_WIDTH` are now derived from the `sleeveBack` rect (162 and 172) and `settingsInner` from `settings` (172 x 206), so no capacity function holds a literal. Recounted: the crate cover is 146 - 4L (90 / 110 / 90 pixel, 86 / 106 / 86 accessible), history capacity 162 - K - L - K - 3G (5 entries a page at 2x, 10 at 3x, in the plays-only case), the open sleeve 3 tracks of side A on page 1 at 2x and 7 tracks (side A and the first of B) at 3x (was 4 and 8), the back of the sleeve 5 tracks at 2x and 10 at 3x with one row of side keys (was 6 and 11). `mockup.mjs`: the sleeve-back stand-in gap is 3, so four sides of four tracks still fit 170 px (the mockup PNGs are gitignored; none was regenerated).
- 5.58b (F1, F16, F13). `scene/layout.ts` exports `panelRects` (`shelf`, `history`, `sleeve` and `sleeveBack` on the `sleeveBack` rect, `settings` on its own); `App`, `SleeveBack`, `SettingsView` and the pull-out read it, so no panel names `layers.sleeveBack` directly. `TurntableView` puts `inert` on the actions strip and on a wrapper (`display: contents`) round the fader while the sleeve is out; the settings panel already made the whole device inert (5.52j); the shelf and history panels leave both operable (maintainer decision 2026-12-11), pinned by tests. New `features/window/screenFocus.ts`: `firstOperable(root)` (not hidden, inert, disabled, aria-disabled or `sr-only`) and `useScreenFocus(device, onPlatter)`: at launch a `MutationObserver` focuses the first operable key of the screen shown (the panel, or the strip when a record is already on the platter) once it has one, unless the listener has already moved focus; when the record goes back (`onPlatter` true to false) focus moves to the first operable key of the panel. `App` owns the device ref and calls it.
- 5.58c (F8, P5, G3 f, F25). Display rows: `displayPlacement(m)` gives each row its y from the display's top: the `layout.json` area of its own (`title` 24, `line` 38, `progress` 51), never above the end of the row over it (at 3x both faces exactly 24, 38, 51; at 2x and 4x the lines are taller than their areas, so 24, 38, 52 in the pixel face and 24, 39, 54 in the accessible one). `TurntableView` sets `--row-x`, `--row-w`, `--title-y`, `--line-y`, `--progress-y` and `--progress-height` on the display; the two rows and the `<progress>` are absolutely placed from them and the display body has no padding. Glass: `.display` keeps its shade background and is clipped with `clip-path: inset(1 2 2 1)` art px, so the chassis bezel shows round it and the CRT stops at the glass. Layers inside the display, back to front: glass, CRT (z 0), `display-frame` glints (z 1, a `Layer` rendered by `Display`, removed from `SceneView`), text (z 2). The text columns moved one art px right (`layout.json` title, line and progress x 15, w 171) so the first column is 1 px clear of the top left glint; `displayInner()` is 171 x 32. Progress: the palette rules of 5.52h already held and are pinned by a test that also reads the placement. Fader focus ring: `FaderView` wraps the slider in a ring box 1 art px wider on each side (`.fader-ring`, padding 1 px; the slider keeps the `volume` rect), so the ring's mist pixel is 1 px from each speaker glyph.

- 5.58d (live-check follow-ups, `feat(ui): hide the strip and the arm under a panel and move Try again into the shelf panel`, b811497, 508 authored lines: 418 added, 90 deleted; slice total 1,700 by commit sum, 1,668 net over 53a2184..HEAD). What a panel covers is hidden (`visibility: hidden`) while the panel is fully shown. The actions strip: `TurntableView` hides it and makes it `inert` while no record is on the platter (the shelf and history panels) and while the back of the sleeve is at rest (from the last step of the pull-out until the close motion starts); the fader keeps the 5.58b rule (inert only while the sleeve or settings is out). The arm layers: `TurntableView` reports the rest through the new `onSleeveRest` prop in a layout effect (so the arm is drawn again before the first closing step is painted, and with reduced motion at once), `TurntableContainer` holds it and gives `SceneView` `covered` (no record, or the back at rest), and `SceneView` hides `arm`, `arm-shadow` and `arm-base` by an inline `visibility`, which leaves the custom properties the motion loop writes alone. The turntable's Try again: it was the only key `TurntableView` put in the strip for a state without a record, and that strip is now hidden, so the key is gone from the view (`onRetry` removed from `TurntableViewProps` and its callers). `App` follows the turntable state for a retryable error and gives `ShelfContainer` `onRetryOther`; `ShelfView` keeps one Try again key in the panel (crate row 1, the empty shelf and the failed shelf): the shelf's own while it has a problem, the turntable's after (a shelf and a turntable that fail together, as when offline, would otherwise put five keys in the first crate row, which does not fit 172 art px at 2x and 4x: 220 and 212). Existing tests changed: `App.test` closes the back of the sleeve before pressing Put back in the sleeve (the strip is under it), five `TurntableView.test` cases use `setup` instead of `setupOpen` for the same reason, the container test no longer presses Try again (the App test does), the strip row left `bounds.test`.

### TDD cycle evidence
| Task | Test files | Layer | Safety net | RED | GREEN | Triangulation | Refactor |
|---|---|---|---|---|---|---|---|
| 5.58a | `scripts/art/layout.test.ts`, `src/bounds.test.ts` (new `the panel inner box`), the capacity tests | Unit, pure | baseline 2212 passed (5.55) | 6 layout tests and 40 bounds tests failed first | 47 layout, 104 bounds, then the 32 literal tests updated to the recounted numbers (each by hand first; all 32 matched the code), full suite 2232 | 2x and 3x, both faces, plus the ceiling and the air rules from both sides | `PANEL_EDGE` shared |
| 5.58b | `src/App.panels.test.tsx` (new), `features/window/screenFocus.test.ts` (new) | Integration (App on a mocked IPC), unit | 2232 | 12 of 15 failed first (`panelRects` missing, sleeve not inert, focus on the heading or BODY); 3 are pins (strip and fader under shelf and history, settings inert, focus left alone) | 15 and 3 pass, suite 2247 | shelf, history, sleeve, sleeve back, settings; 400, 600 and 800 px; gate, shelf, strip at launch | lint `react-hooks/refs` fixed (ref written in an effect) |
| 5.58c | `displayLayout.test.ts`, `TurntableView.display.test.tsx`, `crt.test.tsx`, `atoms.css.test.ts`, `turntable.css.test.ts`, `display-frame.test.ts`, `FaderView.test.tsx`, `fader.css.test.ts` (new) | Unit, CSS-reading, component | 2247 | 21 failed first (rows, glass inset, order, glint column, progress placement, ring air) | all pass, suite 2275 | 3x and 2x and 4x, both faces; every scale for the no-overlap rule | `displayInner` reads the layout |
| 5.58d | `App.panels.test.tsx`, `TurntableView.test.tsx`, `TurntableView.pullout.test.tsx`, `SceneView.test.tsx`, `ShelfView.test.tsx` | Integration (App on a mocked IPC), component | 2275 (suite), 717 for the touched files | 20 failed first (strip not hidden or inert, arm layers drawn, `covered` and `onSleeveRest` missing, Try again under the strip, `onRetryOther` missing); the double-failure and final-failure App tests and one SceneView test passed on first run and pin the rules | all pass, suite 2300 (+25) | idle, error, history, back at rest, close, reduced motion, shelf and turntable failing together, final failure | `Body` lost its error case; `setupOpen` to `setup` in five tests |

Totals: 2,300 passed and 4 skipped in 137 files (before 5.58a: 2,212 and 4 in 134), 88 more tests and 3 new files (5.58d adds 25 tests and no file).

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and exact result | 5.58a `vitest run scripts/art/layout.test.ts src/bounds.test.ts`: 47 + 104 passed; 5.58b `vitest run src/App.panels.test.tsx src/features/window/screenFocus.test.ts`: 18 passed; 5.58c `vitest run src/features/turntable src/components scripts`: all passed |
| Full set (local, Windows) | after 5.58d: `pnpm -C ui test` 137 files, 2300 passed, 4 skipped (5.58c: 2275); `lint`, `typecheck`, `tokens:check`, `metrics:check` exit 0; `art:check: ok`. No Rust or bindings change, so the cargo set and the bindings diff were not run |
| Runtime harness | N/A in this apply: the real-browser sweep (no element under the fader row, no scene fragment at a panel edge, the display rows at y 24, 38, 51, the glints and the ring in pixels) is for the maintainer's live check over CDP; jsdom has no layout, so every geometry claim here is arithmetic or a style-sheet read |
| Rollback | revert 01974fc (display, glass, ring, text columns in `layout.json`), b404f4e (panel rects, inert, focus) and 3953247 (rects and capacities) in that order; the three are independent of the Rust side |

### Deviations from the design and tasks
1. The text areas moved: `layout.json` `title`, `line` and `progress` are x 15, w 171 (were x 14, w 172). The task asks that "a glint never touches the first letter"; the approved `display-frame` sprite has a glint pixel at (3, 4) next to the area's first column (x 4 from the display's left), and the sprite may not be edited in this slice. One art px of air is the least that clears it. One diagonal contact remains, the glint pixel at (4, 3) and the area's corner cell (5, 4): no glyph ink reaches that cell, but design.md line 181 ("no glint pixel within 1 art px of a text area") is stricter than what the sprite allows. The proper fix is a retouch of `display-frame` (and the chassis glints) in the art slice, which the maintainer re-approves; it also makes the sheet carry the 1 px bezel that the design table lists for it (today the chassis draws the bezel, and the glass inset lets it show).
2. "Each panel is placed on its own layout rect": only two rects exist in `layout.json` (`sleeveBack`, `settings`), as 5.58a lists them, so `panelRects` maps shelf, history, shelf sleeve and sleeve back to `sleeveBack` and settings to `settings`. No `shelf` or `history` layer was added.
3. The fader and the strip under the shelf and history panels are a pin, not a change: nothing made them inert before. One thing the pin cannot show: in the turntable error state the "Try again" key sits in the strip rect (art y 204 to 235) under the shelf panel (to 234), so it is operable by keyboard but covered for the pointer. design.md line 616 still says the fader is `inert` "while a panel is open (G3 F1)"; that sentence predates the maintainer's decision and should read "while a modal is open".
4. F16 is only partly addressed: the panels no longer expose anything at the bottom edge, but the top edge is unchanged (y 64, as the task's rects say) and the arm base (layer y 63) still shows one row above it. A fix needs the arm base art or the panel top, not a capacity.
5. At launch with nobody connected, focus is on the gate's own heading (`AuthView` focuses it on arrival, a deliberate announcement), which is visible and not BODY; the launch hook leaves it, because the listener's focus is already placed. The gate's "Connect to Spotify" key is the next Tab.
6. The accessible face at 2x and 4x keeps its 2 art px progress bar (two 15 px lines leave 2), as before.
7. `mockup.mjs` (a gitignored-output generator) changed one constant, so its own test keeps four sides of four tracks inside the 170 px rect.
8. Deviations 3 and 4 are closed by 5.58d (the "Try again" key is in the shelf panel; the arm layers are not drawn under a panel). design.md line 616 still says the fader is `inert` "while a panel is open (G3 F1)"; it should read "while a modal is open".
9. 5.58d, Try again: the task suggests joining the shelf panel's first key row; a second Try again there would not fit next to the shelf's own (see the 5.58d paragraph), so there is one Try again key, the shelf's first. A turntable error that happens while the history is shown is retried from the shelf (Back to the shelf), and one that happens while nobody is connected after Connect (the gate covers the shelf).
10. 5.58d, the strip's hidden state lives in `TurntableView` and the arm's in `SceneView` (`covered`), joined in `TurntableContainer` through `onSleeveRest`: the sleeve state is the view's, the scene is its sibling. No design.md change.

### To check live (CDP)
- No element under the fader row at 2x, 3x, 4x in both faces, with the shelf, the history, a shelf sleeve, the back of the sleeve and settings open; the fader focus ring (Tab to it) 1 art px from both speaker glyphs, and its pointer math unchanged (the slider is still 63 columns of the `volume` rect).
- The display: rows at art y 24, 38, 51 at 3x (and 24, 38, 52 / 24, 39, 54 at 2x and 4x); the ink bezel visible round the glass (1 px top and left, 2 px bottom and right); the CRT lines stop at the glass; the glints are visible over the CRT and under the text; no glint pixel next to a first letter; the progress bar is `ink` and `mist` only.
- Focus: after "Put back in the sleeve" it lands on a key of the shelf; at launch it is not on BODY (shelf key, gate heading, or a strip key with a record on the platter).
- The fader and the strip are not clickable or tabbable while the sleeve is out, and are again after Close.
- (5.58d) At 2x to 4x with the shelf, the history and the back of the sleeve shown: no scene pixel above the panel top (art y 64) or left of its left edge (the arm rows at y 62 and 63, the strip's key outline at x 9); the arm, shadow and base are drawn again at the first closing step; with the turntable error (disconnect the network) Try again is in the shelf panel, visible and pressable.

### Size note
1,700 authored lines for the PR (348 + 449 + 395 + 508 for 5.58d; the tests are about 65%; 1,668 net over 53a2184..HEAD), 300 under the 2,000 ceiling; no `size:exception` needed for 5.58 itself (the stack is `exception-ok`).

### Process note
Scripted edits preserved the endings of each file (`FaderView.test.tsx` and `tasks.md` are CRLF in the working tree, the rest LF). `design/art/elepe.lnk` was never staged. No commit carries an attribution line.

### Remaining
5.59 to 5.63, then the 5.56 re-run and 5.57.

## Slice 5i-2: sleeve and motion (task 5.59: 5.59a, 5.59b, 5.59c) - COMPLETE (3/3); PR 5i-2 is complete

Branch `feat/m1-device-11` (from `feat/m1-device-10` at 2ab0d8f). Not pushed. Strict TDD, one green commit per sub-task. Delivery: `exception-ok`, `stacked-to-main`; hard ceiling of 2,000 authored lines. Rust and the ts-rs bindings were not touched. Attempt `apply-5i-2-20261211-a`.

- Commits: `feat(ui): lay the sleeve back out as a paper card with a header, one side at a time and a static confirmation` (5.59a, c72c21f, 703 added, 148 deleted); `feat(ui): make the device inert while the sleeve is out, let the moving box take the click and close on Escape from anywhere` (5.59b, 28f08b3, 190 added, 8 deleted); `feat(ui): run a side change in order, play a disc change as eject then load, wait for the load's data, show the shelf after the eject slide and flip the crate at 12 fps` (5.59c, 5acebd2, 731 added, 42 deleted). Slice total 1,623 added and 197 deleted (1,820 by sum, 1,623 net additions) over 2ab0d8f..HEAD, with no openspec or lockfile line; planned ~1,700, 180 under the ceiling.
- 5.59a (P4, D7, D4, F12). `scene/layout.ts` gains `sleeveCard` (the `sleeveBack` rect less 2 rows: 180 x 168 at (10, 64), so the card plus its 2 px shadow end at y 234); `panelRects` is unchanged for every other panel. `SleeveBack` is now the paper card: `mist` background, 1 px `ink` border, 2 px hard `ink` shadow, a 3 px band (`sleeve-back__band`, one `<i>` per label colour from `useCoverPalette`, `ink`/`shade`/`sage` while the palette is unknown), a header with the 28 px label disc (`CenterLabel` in a 1 px `ink` rim), then title and artist as `clip` lines (ellipsis, no marquee, no pause key), `ink` text and `shade` artist and times (12.43:1 and 5.80:1, pinned from `tokens.css`). The pull-out ends on `sleeveCard`. `sleeveBackLayout.ts`: `CARD_INNER_HEIGHT` 157 (168 less border 2, band 3, air 3, padding 3), `HEADER_HEIGHT` 30, `bottomRegion(m)` = 2L + 2G + K, `trackCapacity(m, sideRows)` = 157 - 30 - sides - L - bottom - 3G. Tracks per page at 2x / 3x / 4x: 2 / 5 / 2 pixel, 2 / 4 / 2 accessible, one row of side keys (pinned). The bottom region is held at `--bottom-height` by `min-height` on the pager and on the confirm group. The confirmation is two `clip` rows in one `<p>` (focus lands on it, Tab reaches Confirm next): "Put side B on the platter?" / "You lose your place on side A."; a track choice asks "Move the needle to "T"?" / the same second row. The bay is empty while the sleeve is out: `TurntableView` reports `onSleeveOut` (from the first step of the pull-out until the put-back has reached the bay), `TurntableContainer` gives `SceneView` `bayEmpty`, which drops the cover `<img>`.
- 5.59b (F5). `SleeveFlap` takes the pointer (`pointer-events: auto`, `cursor: pointer`) and a click closes the sleeve or reverses the pull-out from the current step (nothing while it is already going back). `Display`, the bay button, the strip and the fader wrapper are `inert` while the sleeve is wanted out (`openFor !== null`, the pull-out included); the dialog and the top bar are not. Escape is a document listener (bubble phase) while the sleeve is wanted out, so it works from BODY; inside the dialog the dialog's own handler runs first and stops the event, and an open question's capture-phase Escape still cancels first. Focus goes back to the bay in a layout effect after the commit (an `inert` bay cannot take focus in the click that closes), for Close, the flap click and Escape alike.
- 5.59c (F6, F7, D3, F17, F20). `transitions.ts`: `transitionFor(prev, next, discOf)` returns `changeDisc` for a side on another disc (a flip for the same disc, or when a disc is unknown); `sequenceFor` runs a flip as arm back to rest, then the six flip frames with the arm parked at rest, then the arm onward (none for the cued state), then the ready frame as a frame of its own; `changeDisc` is arm back, slide out, slide in, no flip. `MotionEngine.update(state, reduced, ready)`: a load, flip, changeDisc or swing is held until `ready` (the arm shown meanwhile is the one it started from, and a held load keeps the record out); a held load that is ejected never shows the record. `Motion.busy` (get and subscribe) tells when a sequence plays or waits; `useMotion` takes `ready` and now updates the engine in a layout effect so an eject is known before paint. New `motion/useRecordReady.ts`: ready once the sides are known, the cover palette has been read and the cover is in the browser's cache, at the latest 1.5 s after the record arrived. `TurntableContainer` gives `useMotion` `ready = data ready and the sleeve back in the bay`, and tells `onEjecting` (busy with no record); `App` hides the shelf panel while it is true and moves focus when it ends. `CrateView`: covers either side of the one on show are requested and decoded ahead (`Image`, kept in a module map), the page cover is `decoding="sync"` and no longer `loading="lazy"`, and the page slides in 333 ms in 4 steps (12 fps; was 160 ms, 25 fps).

### TDD cycle evidence
| Task | Test files | Layer | Safety net | RED | GREEN | Triangulation | Refactor |
|---|---|---|---|---|---|---|---|
| 5.59a | `SleeveBack.card.test.tsx` (new), `sleeveBackLayout.test.ts`, `turntable.css.test.ts`, `SleeveBack.test.tsx`, `TurntableView.test.tsx`, `bounds.test.ts`, `Pager.test.tsx`, `SceneView.test.tsx`, `TurntableContainer.scene.test.tsx`, `App.panels.test.tsx` | Unit (pure layout), CSS-reading, component | 2300 | 10 of 16 layout and card tests failed first, then 4 CSS tests; the capacity pins and the 12-side bounds cases failed again after the header was added and drove the side-key flow | all pass, suite 2319 then 2323 | pixel and accessible, 2x to 4x, 1 to 24 sides, crowded disc, asking and not asking | `useCoverPalette` moved out of `CenterLabel` |
| 5.59b | `TurntableView.pullout.test.tsx`, `App.panels.test.tsx`, `turntable.css.test.ts` | Component, integration | 2323 | 6 failed first (box click, inert display and bay, Escape from BODY at rest and mid-motion, pointer rule); the rest pin (no reopen on a click while going back, Escape idle, inert removed on close, the App test) | all pass, suite 2333 | at rest, mid pull-out, going back, reduced motion | `closeSleeve` refocuses after commit |
| 5.59c | `transitions.test.ts`, `useMotion.test.tsx`, `useRecordReady.test.tsx` (new), `TurntableContainer.load.test.tsx` (new), `App.motion.test.tsx` (new), `CrateView.test.tsx`, `crate.css.test.ts` | Unit (pure over the step list), hook, integration | 2333 | 7 transition tests and 3 crate tests failed first; the engine tests were written before the engine change but run only after it (no separate red); the App eject test and the container load test were each shown red by taking the fix out | all pass, suite 2352 | flip and changeDisc from playing, needle up, runout and cued; held load ejected; known and unknown sides; timeout | `Motion.busy` joined the fake in `SceneView.test` |

Totals: 2,352 passed and 4 skipped in 141 files (before 5.59a: 2,300 and 4 in 137), 52 more tests and 4 new test files plus one source file (`useRecordReady.ts`, `useCoverPalette.ts`).

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and exact result | 5.59a `vitest run src/features/turntable src/bounds.test.ts src/components/Pager.test.tsx`: all passed; 5.59b `vitest run src/features/turntable/TurntableView.pullout.test.tsx src/App.panels.test.tsx src/features/turntable/turntable.css.test.ts`: all passed; 5.59c `vitest run src/features/turntable src/features/shelf src/App.motion.test.tsx`: all passed |
| Full set (local, Windows) | `pnpm -C ui test` 141 files, 2352 passed, 4 skipped; `lint`, `typecheck`, `tokens:check`, `metrics:check` exit 0; `art:check: ok`. No Rust or bindings change, so the cargo set and the bindings diff were not run |
| Runtime harness | Review images in `elepe-work/g3/5i-3/` for the maintainer's chat review (titlebar, keys and plate, arm contact sheets, shadow, mockups 05 to 08 before and after), regenerated for the final look (`04-armshadow-after-4x.png`, `06-mockup-06-playing-after.png`). Still to look at in the real app: the ink shadow through the CSS mask (mask-image with pixelated scaling) and the Drop/Lift key pressed frame at 2x to 4x, since jsdom does not paint |
| Rollback | revert 5acebd2 (motion order, load wait, eject then shelf, crate), 28f08b3 (inert, click, Escape) and c72c21f (card) in that order; the three are independent of the Rust side |

### Deviations from the design and tasks
1. The card is its own rect, `sleeveCard` (180 x 168), not the 170-high `sleeveBack`: the 2 px shadow takes the last two rows, as the task says, and the pull-out ends on the same rect so nothing jumps 2 px when the box becomes the dialog. `App.panels.test` pinned the old rect for the dialog and now pins `sleeveCard`.
2. Side keys: row-per-disc plus a pager row left less than one track entry at the accessible face at 2x and 4x for a double album (13 of 17 art px), so discs now flow into rows (a disc stays together, 4 art px between discs), two rows show while they leave room for a track and one row otherwise, and paged sides carry their `<` and `>` keys inside that one row (`Pager inline`, the position spoken only). A double album's A B C D is therefore one row, not the prototype's two. The paged case costs no row of its own. The 24-side box and the 30-side disc are pinned.
3. The pinned tracks per page are mine (the task asks for pins, not values): 2 / 5 / 2 pixel and 2 / 4 / 2 accessible. They follow from the 157 px inner height, the 30 px header and the 2L + 2G + K bottom region.
4. The question lost "Nothing plays until you drop the needle." (two rows only, per D4/F12). Two existing tests that asserted it now assert the two rows.
5. The accessible face's two header rows are 30 px against the 28 px disc; they spill 1 px into the air above and below (`align-items: center`), not into any row. Taller headers would cost a track per page at 2x and 4x.
6. The device is `inert` while the sleeve is wanted out (`openFor !== null`), not through the closing motion: 5.58d pins the strip as not inert at the first closing step, and the bay has to take focus in that step. The moving box takes the click during the closing motion and does nothing then.
7. The shelf panel waits for the eject slide through `onEjecting` (container to App), and `useScreenFocus` now gets `onPlatter || ejecting`, so the F13 focus move happens when the panel appears. `useMotion` updates the engine in a layout effect for that (an eject is known before paint).
8. A held load, flip, disc change or swing waits for the data and for the sleeve: the sleeve being back is the only signal, so a choice made without the sleeve (the Flip key) is not held. The wait has a 1.5 s cap so a cover that never loads does not keep the record out.
9. Known gap, for the live check and a follow-up: in a disc change the state is already the new side's, so the scene draws the new rings and label on the record while it slides out (the old record is not kept until the swap). The flip hides the record under the `flip` frames, so it is not affected.
10. The crate warms the covers of the two neighbours only; Home and End to a far album still meet a cover that has not been asked for. The slide is 333 ms in 4 steps (12 fps): the same 8 px, slower than before.
11. RED was not seen on its own for four small pieces (`onSleeveOut`, `Pager inline`, `useRecordReady`, the engine hold tests): the tests and the code were written together and pass; the two integration tests (App eject, container load) were shown red by taking their fix out. Everything else failed first.
12. design.md was not edited: its G3 text already describes all of this; two sentences to add at the next doc pass: `useMotion` takes `ready` and returns `busy`, and the side keys flow by disc.

### To check live (CDP)
- Card at 3x: `mist` card at (10, 64), 180 x 168, border, shadow ending at y 233, band of the three label colours, label disc with its rim, title and artist in one line each (ellipsis, no moving text), tracks in `ink` with `shade` times; a double album's side keys (one row) and a 12-side box (paged in one row with `<` and `>` at its ends); at 2x and 4x in the accessible face no row is cut and Close is reachable.
- Asking: choose side B at needle-up: two static rows, no pause key, Tab from the question lands on Confirm, the list and the bottom region do not move; Escape cancels, a second Escape closes.
- Motion timings at 12 fps: pull-out about 9 steps (0.75 s), put-back the same from the step reached; a click on the moving box at several steps closes or reverses it and nothing behind reacts; Escape with focus on BODY (click the top bar's empty area first) closes it; focus returns to the bay; the bay shows no cover from the first step until the put-back lands.
- Eject: the strip's eject key, then the record slides out over the empty bay and only then the shelf panel appears, with focus on a shelf key. Load from the shelf: the record does not appear until rings, label colours and cover are there, then slides in whole (watch for any pop mid-slide, on a slow network too).
- Side change from the sleeve back (A to B on the same disc): the sleeve returns first, then the arm goes back to rest, then the flip with the arm clear of the record, then the cued state. A to C (other disc): eject then load, no flip. Both ways (A to C and C to A), and the Flip key at the runout for the same disc and for the next disc. Look for the new rings or label showing on the record while it slides out in a disc change (deviation 9).
- Crate: flipping with the arrow keys shows the cover on every frame, 12 steps a second; Home and End.

### Size note
1,623 authored lines added and 197 deleted (703 + 148, 190 + 8, 731 + 42; the tests are about 60%), 177 under the 2,000 ceiling by the sum; no `size:exception` needed. The ~1,800 mark was passed by the deleted-plus-added sum only after 5.59c, which was started when the running total was 1,050; 5.59c stayed in this PR.

### Process note
Scripted edits preserved the ending of each file (a handful are CRLF in the working tree, the rest LF; the new files are LF). `design/art/elepe.lnk` was never staged. No commit carries an attribution line.

### Remaining
5.60 to 5.63, then the 5.56 re-run and 5.57.

## Slice 5i-2b: live-check follow-ups (task 5.59d)

Branch `feat/m1-device-11b`, stacked on `feat/m1-device-11`. Split from PR 5i-2 because the fix (+242 / -18, about 60% tests) would have taken that PR past 2,000 authored lines.

### What changed
- Outgoing rings: a side change or a disc change no longer switches the platter to the new side's rings at once. `MotionFrame.outgoing` is true while the transition is held and before the step where the incoming side first shows; `incomingAt` in `transitions.ts` names that step (the first flip frame for a flip, the first load step for a disc change). `SceneView` keeps the previous side's rings as a second `ring-outgoing` layer, and `.scene[data-outgoing]` swaps the two sets. The label is per album, so it does not change.
- Focus: `entryKey` in `screenFocus.ts` picks the crate's cover key first and falls back to the first operable key, after Put back in the sleeve and at launch, so a long album title's marquee pause key no longer takes focus.

### Tests
7 new tests went red before the change (transitions, motion hook, scene view, scene CSS); the focus fallback test pins existing behaviour. `pnpm -C ui test`: 142 files, 2,360 passed, 4 skipped. `lint`, `typecheck`, `art:check`, `tokens:check` and `metrics:check` green. No Rust change.

### Live check (CDP, 3x, 2026-12-12)
- Disc change A to C on a four-side album: side A's 3 ring boundaries stay through the 6-step eject slide; side C's 4 boundaries are drawn from the first load step.
- Flip C to D: side C's rings stay while the sleeve closes; side D's rings appear when the flip frames end.
- After Put back in the sleeve with a long title, focus is on "Open the sleeve of DeBÍ TiRAR MáS FOToS".
- Not checked live: the needle-up path (arm back to rest before the flip), because it needs real playback; it is covered by the 5.59c transition-order tests and goes to the 5.56 re-run.

## Slice 5i-3: art retouches (task 5.60: 5.60a to 5.60e) - done, committed on `feat/m1-device-12`

Branch `feat/m1-device-12` (base `feat/m1-device-11b`; tasks.md now says so). The first apply run left 5.60a to 5.60d in the working tree for the maintainer's review (5.60e); the section below is the cumulative record, with the maintainer's decisions of 2026-12-12 applied. Mode: Strict TDD.

### What changed
- 5.60a: `MINIMIZE` is the 5 px line on the centre row. The gear and the display glint were kept as before by maintainer decision at 5.60e: `GEAR_SMALL` is the original glyph (the redrawn 5 x 5 gear, a diamond and two slider icons were rejected) and `display-frame` (sprite, generator, `glint()`) is back to the committed 4 px glint (the text areas stay at x 15, w 171: about 2.5 art px of air to the first glyph on a real 3x capture; the test that the first text column keeps at least 1 art px of air from every glint pixel is the committed one).
- 5.60b: `speedPlate` {50, 262, 46, 16} replaces `key33` and `key45` in `layout.json`, `layout.mjs` (required layers, bay clearance, key spacing). `chassis` draws the plate (ink outline, shade face, mist lip on the lower and right inner edges, mist 3 x 5 digits and a 5 x 5 diagonal slash, centred in the face); `keys` is 2 frames (idle, pressed). New `DropLiftKey` (button at `keyStartStop`, `keys` frames 0 and 1, named by the transport copy), the strip loses its play and pause keys, `SceneView` no longer draws key layers.
- 5.60c: `GROOVE_COUNT` 33 (groove i on ring radius 58 - i, solved by the existing bisection), 38 poses; `frames.ts` has 33 grooves, runout 33, rest 34, swing 35 to 37, `groovePose = RING_MAX - round(RING_MAX - f x 32)` (the rounding of `ringRadii`).
- 5.60d: `arm-shadow` is one B2 frame per pose (the arm swept from offset (1, 1) to (2, 2), minus the arm, `shade`), 96 x 123 on the arm anchor; `ArmTuple` is `{pose, lever, light}`, `shadowFrame` is the pose, the scene draws it with no offset in every state; `settleFrames` holds two lifted frames then the lever down, `liftFrames` is lifted for three frames; `mockup.mjs` draws the B2 shadow in all four arm screens (groove pose 14, rest 34, runout 33); `layout.mjs` measures the light against a 2 px shadow.
- 5.60e (maintainer review, 2026-12-12, see below): the shadow is also drawn in `ink` inside the platter circle.

### TDD cycle evidence
| Task | RED (written first, observed failing) | GREEN | REFACTOR |
|---|---|---|---|
| 5.60a | titlebar centre-row test and the `MINIMIZE` row-2 glyph test (the first run also wrote gear and display-glint tests, reverted at 5.60e) | `glyphs.mjs` (`MINIMIZE`); the `titlebar` hash re-pinned from the generator | none needed |
| 5.60b | chassis plate tests, keys 2-frame tests, glyph `DIGITS`/`SLASH` tests (crashed on the missing `key33` once `layout.json` moved), UI Drop/Lift key tests (10 failures) | `layout.json`/`layout.mjs`, `chassis.mjs`, `keys.mjs`, `glyphs.mjs`, `DropLiftKey.tsx`, `TurntableView.tsx`, views and CSS; the 3 old tests that asserted the strip order and handler arguments were fixed by `transport.run()` and by putting the key first in DOM order | removed the dead `DIGITS` 4 and 5, `key-*` scene layers and the `data-shadow` rule; sized only the button in CSS after a CSS test caught `width: 100%` on the drawn-only span. Note: the `layout.test` speedPlate cases were edited together with `layout.json` in one step, so their RED was by construction, not observed |
| 5.60c | geometry tests (33 grooves, one ring per pose, 38 poses), `arm.test` count 38, `frames.test` (33/33/34/35-37, `groovePose`, ring radius per pose, track change on the new ring): 7 + failures | `GROOVE_COUNT = 33`, `frames.ts`, pinned angle list and `arm` hash | none |
| 5.60d | `arm-shadow.test` rewritten for B2 (7 failures), `frames`/`transitions`/`useMotion`/`SceneView`/`TurntableContainer.scene`/`mockup`/`shadowClip`/`layout` tests (the light-air test failed with `ARM_SHADOW = 3`) | `arm-shadow.mjs`, `frames.ts`, `transitions.ts`, `SceneView.tsx`, `shadowClip.ts`, `mockup.mjs`, `layout.mjs` | the shadow offset props (`--ox`, `--oy`) and `ArmShadow` type are gone |

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui exec vitest run scripts/art src/features/turntable src/App.panels.test.tsx`: 78 files, 1,583 passed, 4 skipped (run on the state before the ink shadow was committed; the ink tests are in the same run of the full suite) |
| Whole suite | `pnpm -C ui test`: 142 files, 2,409 passed, 4 skipped, 0 failed (final tree) |
| Other checks | `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` all green; `art:build`: 19 approved, 0 pending, 0 stale |
| Runtime harness | No live app run in this unit: the review images in `elepe-work/g3/5i-3/` (titlebar, chassis and keys, arm contact sheets, stylus-on-ring overlays, arm shadow, display corner, mockups 05 to 08 before and after) are the harness for 5.60e. The Drop/Lift key CSS and pressed frame still need a look in the real app at 2x to 4x (jsdom does not paint) |
| Rollback boundary | One revert per commit: `fix(art)` titlebar, `feat(art)` plate and Drop/Lift key, `feat(art)` 33 poses and B2 shadow, `feat(ui)` ink shadow (independent: removing it leaves the shade shadow only), the docs commit and the approvals commit |

### State of the art files
After 5.60e: `design/art/generated/` and `ui/src/assets/sprites/` hold the regenerated `titlebar`, `keys`, `chassis`, `arm` and `arm-shadow`, approved in `design/art/review.json` (2026-12-12) and built with `art:build` (19 approved, 0 pending, 0 stale). `display-frame` is unchanged.

### Deviations from the design and tasks
1. The gear and the display glint were not changed (tasks.md 5.60a asked for both): maintainer decision at 5.60e, see below. `glint()` is back to a fixed `GLINT` size and `display-frame` is byte-identical to HEAD.
2. The text areas stay at x 15, w 171 (decided at 5.60e).
3. The slash of "33 1/3" is a 5 x 5 true diagonal (the prototype's 3 x 5 slash had stubs); the plate text is 24 px wide, centred in the face.
4. `liftFrames` is three lifted frames (lever up and light on at once), not the reverse of `settleFrames` (which would start with a repeat of the down frame): this follows "Arm motion" in the design.
5. The Drop/Lift key is a button only while a transport action exists (cued, playing, needle up). With no record, while loading or erroring, and at the runout it is drawn art (`aria-hidden` span), so no dead control sits in the tab order. It is first in DOM order, before the strip.
6. `validateLayout` now measures the target light against the 2 px B2 shadow (was 3 px): a rule that matches the new art, no layout value moved.
7. The mockup groove pose is 14 (radius 44, about the middle of the record, the old pose 5 of 12).
8. `IconKey` still accepts the play and pause icons (and the `icons` sheet still holds them); nothing in the strip uses them.

### Maintainer review 5.60e (chat, 2026-12-12)
1. Approved as built: the `keys` sheet and the `chassis` speed plate ("33 1/3", `speedPlate` {50, 262, 46, 16}) with the real Drop/Lift key; the `arm` sheet with 33 groove poses (38 frames); the B2 contiguous shadow off the platter; the centred minimize glyph.
2. The settings glyph stays the ORIGINAL `GEAR_SMALL` (the new 5 x 5 diamond and two slider icons were rejected). The titlebar sheet keeps only the centred minimize; the gear test pins the original glyph and its air in the 9 x 9 key.
3. `display-frame` is reverted to the committed sprite and generator (the larger 4 px glint, preferred by the maintainer); the text areas stay at x 15, w 171. The committed test that the first text column keeps at least 1 art px of air from every glint pixel stays.
4. New: the arm shadow over the platter. A shadow is one tone darker than what it falls on: `shade` off the platter as before, `ink` inside the platter circle, so over the rim it reads as a darker band and over the vinyl it hides the rings, sheen and strobe where it falls.

### How the ink shadow is built (simplest route, no ink sheet)
- The `arm-shadow` sheet is unchanged (shade pixels only), so the sheet count stays 19 and `art:check` is untouched.
- `SceneView` has a second shadow layer (`data-layer="arm-shadow-ink"`) right after the first and below the arm, both above the rings, sheen, strobe and label. The first keeps `shadowClipPath()` (everything except the platter circle). The second is clipped by `inkShadowClipPath()`, the same pixel-row path without the outer rectangle, so the two clips are complementary and every pixel of the shadow box is drawn by exactly one of them.
- The ink layer's sprite is a `Layer` with `mask`: it sets `mask-image` to the `arm-shadow` sheet instead of `background-image`, and `.scene__ink` gives it `background-color: var(--elepe-color-ink)` with `mask-size` and `mask-position` written with the same expressions as the sprite's background, so frame k of the mask is frame k of the sheet. `applyFrame` writes the same `--frame` (`shadowFrame(arm)`) on both sprites.
- `mockup.mjs` draws the frame twice (the shade pass skips platter pixels; the ink pass draws only platter pixels, tinted with the palette's ink), so mockups 05 to 08 match the app.
- Tests (RED first): 'inside the platter the shadow is drawn in ink and outside in shade' (SceneView, scene CSS and mockup pixels), 'the two shadow clips are complementary and cover the shadow box exactly once', 'the ink shadow uses the same frame as the arm pose', 'moves the ink shadow with the shade one as the frame is written', the sheet-count test, and the covered-by-a-panel lists now include `arm-shadow-ink`.

### Approvals and build
`art:approve` for `titlebar`, `keys`, `chassis`, `arm` and `arm-shadow` (note: approved by the maintainer in chat, gate G3 5.60e, 2026-12-12; the CLI stores only the pixel hash and the date, so the note is in the commit message and here). `display-frame` was not re-approved: its bytes equal HEAD's. Then `art:build`.

### Commits (feat/m1-device-12, on 5a3a074)
1. `fix(art): centre the minimize glyph in its title bar key`
2. `feat(art): engrave the 33 1/3 speed plate and make the chassis key the Drop/Lift key`
3. `feat(art): draw the arm at 33 groove poses with a contiguous B2 shadow` (poses and B2 are entangled in `frames.ts`, `mockup.mjs` and the tonearm tests, so one commit)
4. `feat(ui): draw the arm shadow in ink over the platter`
5. `docs(art): describe the 5i-3 sheets and the one-tone-darker arm shadow`
6. `chore(art): record the 5.60e approvals and rebuild the sprite manifest`
7. `docs(openspec): record slice 5i-3 progress, task 5.60`
Only the tip is verified green: the first commits were split from one working tree, so an intermediate commit may fail `art:check` or the sprite tests until the manifest and approvals commit.

### Size note
About +1,271 / -624 authored lines excluding PNGs and generated JSON (1,895 changed, about 60% tests), under 2,000.

### Remaining
Live look in the real app (ink shadow through the CSS mask at 2x to 4x, Drop/Lift key pressed frame), then PR 5i-3 (base `feat/m1-device-11b`).

## Slice 5i-4: text and states (task 5.61: 5.61a to 5.61f) - done, committed on `feat/m1-device-13`

Branch `feat/m1-device-13` (base `feat/m1-device-12`, tip `ef4c0d4` at the start). Mode: Strict TDD. All six subtasks fit in this PR; nothing moves to 5i-4b.

### What changed
- 5.61a: `labelClip.ts` draws the clip of the vector centre label from the `label-ring` generator (the clear pixels the ring encloses, one run per art pixel row, as `objectBoundingBox` rects). The label layer holds the clip and only slides; the `center-label` svg turns inside it (`.scene__label .center-label`), so the clip never turns. `.marquee__full` has `white-space: normal`. A `clip` or reduced-motion line shows the ink-on-mist panel on hover and focus and is a tab stop while truncated; the new `tabStop` prop opts a line out (track titles inside keys, the two question rows, so Confirm stays the first stop). A paused line shows `.marquee__pause` (two 1 px bars, 4 px tall, `currentColor`).
- 5.61b: `Marquee` takes a `Scheduler` (default `browserScheduler`); the offset is `marqueeOffset(elapsed)` read on each frame, held time not counted, no `setInterval`. `ManualScheduler` (`components/testScheduler.ts`) drives it in tests. The history time column is `--when`: the widest short time on the page from the advance table, rounded up, right-aligned.
- 5.61c: new `unavailable` fader state after a failed first `volume_get` (accessible reason "The volume could not be read"); a read that works clears the failure before it, so the display fault ends at the retry on focus; the logged-out reason is "Log in to control the volume".
- 5.61d: `SceneView` has `ejecting`; it keeps the last record (label, rings, cover) while the state is already empty. `covered` is now `(no record and not ejecting) or sleeve at rest`, so the arm, both shadow layers and the arm base stay drawn through the slide and go once the shelf panel shows.
- 5.61e: `GrooveList` has a `preview` mode (plain rows, heading "Tracks on side B"); `SleeveBack` lists the first page of the side asked for while the change-side question is open.
- 5.61f: `sideKeyWidth` (widest of A to D and the album's letters, rounded up, plus the 6 px chrome) is `--side-key`; `.turntable__side` is `border-box` with that width and no side padding.
- Specs amended: `app-shell` (centre label clip, title marquee, eject keeps the record whole, change-side preview and the cued side key, side key width) and `turntable-playback` ("Choose a side" allows the preview).

### TDD cycle evidence
| Task | RED (written first, observed failing) | GREEN | REFACTOR |
|---|---|---|---|
| 5.61a | `labelClip.test` (module missing, 13 tests), SceneView clip test, scene.css rotate test, `marquee.css.test` (2), Marquee pause glyph, reveal panel on hover and focus, tab stop only when truncated | `labelClip.ts`, `SceneView`, `scene.css`, `Marquee`, `marquee.css` | the `.scene__spin` rule is gone (the svg turns, not the layer) |
| 5.61b | 5 scheduler tests in `Marquee.test` (steps follow the scheduler, no `setInterval`, within one frame, rests, pause and resume), 3 history column tests | `Marquee` Track effect, `HistoryView` `timeColumn`, `history.css` | `FitLine.test` moved to `ManualScheduler` (its 3 moving tests failed with the interval gone) |
| 5.61c | 2 store tests, 1 container test (failed first read, retry on focus), 3 logged-out reason tests | `volumeStore.ts`, `FaderView.tsx` | none |
| 5.61d | SceneView `ejecting` test; the App-level eject test failed at frame 0 (`label: false`) with the two source changes stashed | `SceneView`, `TurntableContainer` | none |
| 5.61e | 5 new SleeveBack card tests + the amended list test, the Marquee `tabStop` test | `GrooveList`, `SleeveBack`, `Marquee`, `turntable.css` | none |
| 5.61f | 3 SideChooser tests and 1 CSS test (the other two SideChooser tests would have passed on an empty value; they now also assert the key is not empty) | `sleeveBackLayout.ts` `sideKeyWidth`, `SideChooser.tsx`, `turntable.css` | the layout's own `keyWidth` now calls `sideKeyWidth` |

### Pins (a test that already passed, recorded as the tasks ask)
- 5.61a: 'no pause key renders inside a question' (5.59a, `SleeveBack.card.test`).
- 5.61c: fault rows put what happened in row 1 and what to do in row 2 and the title returns (`TurntableView.display.test`), every fault copy fits one row without moving at 2x to 4x in both faces (`bounds.test`), the vocabulary check on each fault, logged out makes no `volume_get` and shows no display message (`TurntableContainer.loggedOut.test`), the flip key name starts with its visible label (`TurntableView.test`). Only the failed-first-read behaviour and the logged-out wording were wrong.
- 5.61d: a disc change keeps the outgoing rings (5.59d: `useMotion`, `transitions`, `SceneView` tests).
- 5.61e: a side key with the record cued puts the side on with no question (the test was added as a pin).

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui exec vitest run src/features/turntable src/components src/features/history src/App` after each commit: green (last: 819 tests in `src/features/turntable` and `src/bounds.test.ts`) |
| Whole suite | `pnpm -C ui test`: 144 files, 2,453 passed, 4 skipped, 0 failed (baseline 142 files, 2,409 passed) |
| Other checks | `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` green; no Rust change, so no cargo gates and no bindings diff |
| Runtime harness | No real-browser run (the repo has no browser harness). The eject is sampled frame by frame in `App.motion.test` with a hand-turned frame loop; the label pixel scan is a node raster of every archetype (4 x 4 samples per art pixel) against the built `label-ring.png`. jsdom does not paint, so the clip, the pause glyph, the panel wrap, the time column and the key widths need the live check |
| Rollback boundary | One revert per commit (a to f); 5.61e builds on the `tabStop` prop of its own commit; 5.61b's `testScheduler.ts` is used by `Marquee.test` and `FitLine.test` only |

### Deviations from the design and tasks
1. The "real-browser pixel scan of every album label" is a node raster, not a browser run (see the harness row).
2. The outgoing record of a plain eject is kept by `SceneView` (the `ejecting` prop and the last record), not by a new `outgoing` flag in `MotionFrame` and `transitions.ts`: the data is what is missing at an eject, not the step the swap happens at, so `transitions.ts` is unchanged.
3. The time column is the widest short time of the page, not of the whole data set, so a page of dates only gives the room back to the titles. It can change from one page to the next.
4. The side preview shows the first page of the side asked for only (the bottom region is the question's, so there is no paging row). A longer side lists the rest after the choice.
5. While a side is asked the track list is the previewed side's and is not pressable; a track of the current side is asked after Cancel (the `TurntableView` test that pressed one under a side question was changed).
6. `clip` lines are now tab stops while truncated: the sleeve back's title and artist, and the display rows at 1x. Lines inside keys and the question rows opt out (`tabStop={false}`).
7. Files in the working tree are LF here, not CRLF as the prompt said; edits kept each file's own ending.

### To check live (CDP, 3x, then 2x and 4x)
- Centre label at every album: no off-palette pixel past the ring while it turns; the ring looks as before.
- A long title on the display at 1x (if a 1x launch can be forced) and on the sleeve back: hover and Tab show the full text, wrapped, over the row; a paused marquee shows the glyph at its right end without hiding the text badly (it has no backing), at 2x to 4x.
- Marquee steps look even; the history time column lines up on a page with dates and times, and the titles keep enough room at 2x in both faces.
- Eject at 3x: the record slides out with its label and rings and the arm stays until the panel shows; look for a flash when the panel appears.
- A failed first volume read (Spotify closed at launch, then opened): the fader is off with the display fault, and at the next window focus it comes on.
- Sleeve back at needle-up: press side C, the list changes to C's tracks under the question; Cancel and Escape restore A's; the side keys are all one width and the A/B and C/D groups match at 2x, 3x and 4x, accessible face included.

### Size note
996 added and 93 deleted authored lines (1,089 changed; a 336, b 272, c 83, d 79, e 212, f 115) excluding PNGs, openspec, `review.json`, the sprite manifest and the lockfile; under 2,000 and under the ~1,800 mark, so nothing moves to PR 5i-4b. Planned ~1,400; the tests are about 60%.

### Process note
`design/art/elepe.lnk` was never staged; no commit carries an attribution line.

### Remaining
5.62 and 5.63, then the 5.56 re-run and 5.57.

## Slice 5i-5: zoom (task 5.62: 5.62a and 5.62b) - done, committed on `feat/m1-device-14`

Branch `feat/m1-device-14` (base `feat/m1-device-13`, tip `2569a2f` at the start). Mode: Strict TDD. Both subtasks fit in this PR.

### What changed
- 5.62a (`src-tauri/src/window.rs`, 2fcd8c2): `zoom_for(scale_factor)` is `1 / scale_factor`, and 1 for a factor that is zero, negative or not finite. `Fit` keeps one `State` (the target, the zoom applied last, a `minimised` flag) behind its mutex. `resized` re-applies the zoom on every non-zero size (before the owed size, if any) and never skips it: WebView2 loses the zoom without saying so, so "same value as last time" proves nothing. A zero-size `Resized` sets `minimised` and touches nothing. `moved` (new, wired to `WindowEvent::Moved`) re-applies the zoom but skips the webview call when the value is the one applied last, and does nothing before placement or while minimised. `place` and `scale_factor_changed` record the zoom they apply.
- 5.62b (`ui/src/features/window/`, 975f6bb): `artScale(innerWidth, ratio?)` is unchanged at ratio 1 (within 0.01, the float noise of 1.25 x 0.8) and otherwise rounds `innerWidth * ratio / 200` (the CSS width is a whole pixel, so a floor would lose an art pixel). `artPixel(scale, ratio)` is `scale / ratio`, so `--px` is `2.4px` at 3x and 125%, which is 3 device px. `trackTextSize` divides `--text-cap` and `--text-size` by the ratio too, or the text would be off the device grid while the art is on it. `watchScale` (new) listens to `resize` and to a `(resolution: Xdppx)` media query re-armed at each change, so a ratio change with no resize is heard; `trackArtScale`, `trackTextSize` and `TextMetricsProvider` share it. `ScaleSource` gained optional `devicePixelRatio` and `matchMedia`, so the old fakes still fit.
- Spec `app-shell` "Integer scaling": new scenario "Zoom lost after a restore or a monitor change". (The task text calls the requirement "Window scale"; the spec has no requirement of that name, "Integer scaling" is the one it belongs to.)

### TDD cycle evidence
| Task | RED (written first, observed failing) | GREEN | REFACTOR |
|---|---|---|---|
| 5.62a | 10 new tests in `window/tests.rs` plus 4 existing ones changed for the new calls; the build failed on `zoom_for` and `Fit::moved` | `window.rs` (`State`, `zoom_for`, `apply_zoom`, `moved`, the `Moved` arm) | `place` and `scale_factor_changed` use `apply_zoom`; clippy `doc_markdown` fixes |
| 5.62b | 7 failing in `artScale.test.ts` (the zoom-lost widths, the ratio change with no resize, listener cleanup), 3 in `textSize.test.ts`, 1 in `TextMetricsContext.test.tsx` | `artScale.ts`, `textSize.ts`, `TextMetricsContext.tsx` | `satisfies` removed from the test fake (readonly `this`); a long guard split in two |

### Pins (a test that already passed, recorded as the tasks ask)
- 5.62a: a zero-size `Resized` leaves the zoom alone (the old 'minimised window is left alone' passed before; it now also asserts the restore applies the zoom).
- 5.62b: the dpr 1 cases (100%, 125%, 150% with the zoom applied) and a source with no ratio passed before the change; they are pinned so the guard cannot move them.

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe --lib window`: 32 passed (baseline 22, 10 new); `pnpm -C ui exec vitest run src/features/window`: 14 files, 133 passed before and 43 passed in the three changed test files after |
| Whole suite | `cargo test --workspace` green (elepe lib 252); `pnpm -C ui test`: 144 files, 2,469 passed, 4 skipped, 0 failed (baseline 2,453 passed, +16) |
| Other checks | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `git diff --exit-code ui/src/ipc/bindings` (no change), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` all green |
| Runtime harness | None here: no live app (the dev server is stopped) and jsdom has no WebView2. The Rust side is tested against a fake window that records the calls, the UI side against fake windows with a ratio and a media query. The real behaviour needs the user-assisted live check below |
| Rollback boundary | One revert per commit: 2fcd8c2 (Rust only, no UI dependency) and 975f6bb (UI and the spec scenario) |

### Deviations from the design and tasks
1. The design says the UI guard "logs a warning until Rust re-applies the zoom". No warning is logged: it would repeat on every resize while the zoom is lost, and the lint rules and the test output would carry the noise. Say if you want it.
2. The design says N = round(innerWidth x ratio / 200). That is used only while the ratio is not 1; at ratio 1 the existing floor stays, because the 5.18 spike (a 953 px viewport over a 952 px client) and the test 'floors a width that is not a whole multiple' pin it.
3. The text sizes (`--text-cap`, `--text-size`) follow the ratio too; the task names `--px` and `artScale` only.
4. `moved` also stays silent while the window is minimised (Windows parks it far off screen and fires `Moved` with a factor that is not to be trusted); the tasks only name the zero-size `Resized`.
5. Existing tests in `window/tests.rs` that listed exact calls were changed, because `resized` now adds a zoom call (`the_size_is_put_back...`, `a_new_monitor...`, `a_resize_that_already_matches...`, `a_minimised_window...`); the last one is renamed `...needs_no_size_call`.

### To check live (user-assisted, folded into the 5.56 re-run)
- At 125% and 150%: minimize, then restore. `window.devicePixelRatio` is 1 again and `--px` is a whole number of CSS px (`3px` at 3x); edges are crisp.
- Drag the window to the TV display (other scale) and back: same, with no frame at a fractional `--px` that stays.
- Look for a flash of blurred art at the restore or the monitor change (the zoom is put back on the first `Resized`, the UI guard covers the gap).
- If a move to a monitor with the same scale still loses the zoom with no `Resized`, `Moved` would not catch it when the value equals the last one; say so and the dedupe goes.

### Size note
563 added and 47 deleted authored lines (610 changed; a 292, b 318) excluding openspec; planned about 600, under 2,000.

### Process note
`design/art/elepe.lnk` was never staged; no commit carries an attribution line. Working-tree line endings kept per file (`tasks.md` is CRLF in the working tree, the rest LF).

### Remaining
5.63, then the 5.56 re-run and 5.57.

## Slice 5i-6: polish (task 5.63: 5.63a and 5.63b) - code done and committed on `feat/m1-device-15`; one art sheet awaits the maintainer

Branch `feat/m1-device-15` (base `feat/m1-device-14`, tip `9a4c401` at the start). Mode: Strict TDD. Both subtasks fit in this PR. 5.63 itself is NOT ticked: the F22 back icon is a new glyph on the `icons` sheet, left uncommitted for the maintainer (see "Sheet awaiting approval").

### What changed
- 5.63a (18211d5, F15, F18, F22, F23, F24):
  - `keyWidth(text, metrics)` (`textMetrics.ts`) is the word rounded up plus the key chrome (6). `PixelButton` sets `--key-w` when its child is one plain string; `.pixel-button` has `min-width: calc(var(--key-w, 0) * var(--px))`, so the Flip key (22.667 at 3x pixel) is 23 art px and every word key lands on the grid. Icon keys (15 wide) and keys with other content are left alone.
  - `Pager`: `count <= 1` renders no `<` or `>` (the position stays: "Page 1 of 1"; the `extra` key stays). `.pager-region` is `flex: 1 1 auto` with a 2 px gap and `.pager` has `margin-top: auto`, so the row rests on the bottom of its region with at least 2 px of air above it.
  - The region needs a height to rest in: `HistoryView` and the open `SleeveView` are one column of the panel inner height (`--panel-h`, from the views: history is 162 less the Back key and its gap, the sleeve 162), and `.panel.sleeve-back` is a flex column with `margin-top: auto` on its bottom region and on a lone Close. The Back key has `history__back` (2 px under it). `sleeveCapacity` counts five gaps now (the fifth between the page and its pager): 2 px less capacity (70 at 2x pixel, was 72).
  - `CloseKey` (new): visible "Close", `close-key`, last key of its panel. The settings panel keeps its name "Close settings" and the shelf sleeve "Close sleeve" (both coexist with the window's own Close on screen); the back of the sleeve is a modal dialog, so "Close".
  - Strip keys: `.turntable__actions .pixel-button` is mist on shade, the icon keys' own tone. Card keys (`.panel.sleeve-back .pixel-button`): ink on mist, the side in use sage, a key that is off flat in shade. Display row 2: `.turntable__heading` lost its sage; `.turntable__line` is mist (the clock stays the sage time, as times are everywhere).
- 5.63b (9bd400a, F14, F26):
  - F14: `#root` has `-webkit-font-smoothing: antialiased` and `will-change: transform` (base.css). Method chosen at RED time by measurement: headless Edge 159 (the same Chromium family as WebView2) draws ClearType on the control page (2,899 fringe pixels in the text crops) and none with the rule (0). `-webkit-font-smoothing` alone does nothing on Windows; the compositing layer without an opaque background is what turns LCD text off.
  - F26 hover: `.pixel-button:hover:not(:disabled):not([aria-disabled="true"]):not(:active)` is mist on ink, a face no other state uses (sage idle, shade strip idle, mist in use, shade off), over every family. Card tracks hover sage; crate tiles' edge goes ink to mist.
  - F26 pending cue: `Transport` gained `pending` and `run` may return a promise. `TurntableView` sets the cue in the click, before the command resolves: row 2 says "Lowering the needle…" (Drop, Resume) or "Lifting the needle…" (Lift), plus a polite `role="status"`; it goes when the promise settles (also when it rejects). A command that returns no promise shows nothing. `TurntableContainer` returns the store's promise.
- Spec `app-shell`: scenarios "Keys on the art grid", "Pager and rows at rest", "Close keys", "Key families", "Hover", "No colour fringes", "A command in flight".

### TDD cycle evidence
| Task | RED (written first, observed failing) | GREEN | REFACTOR |
|---|---|---|---|
| 5.63a keys | `PixelButton.key.test` (8 failing: widths at 2x to 4x in both faces, Flip, style merge); the atoms CSS `min-width` test was written with its rule and not seen failing alone | `keyWidth`, `PixelButton`, `atoms.css` | none |
| 5.63a pager | `Pager.test` (3 failing: single page, no pages, stacked), `pager.css.test` (2) | `Pager.tsx`, `pager.css` | none |
| 5.63a rows | `HistoryView.pin`, `SleeveView.pin`, `history.css.test`, `crateLayout.test`/`bounds.test`/`rowChrome` (five gaps) | `HistoryView`, `SleeveView`, `history.css`, `shelf.css`, `crateLayout.ts`, `App.tsx` (Back class) | the sleeve back's own `.pager-region` gap rule removed |
| 5.63a Close | `closeKeys.test` (7 failing), `CloseKey.test` (module missing) | `CloseKey`, the three panels | none |
| 5.63a families, row 2 | `keys.css.test` (9 failing) | `turntable.css` | none |
| 5.63b fringe | `fringe.test`: rule test failing, real-browser scan failing (2,899 coloured pixels) | `base.css` `#root` | none |
| 5.63b hover | `atoms.css.test` (2), `crate.css.test` (1), `keys.css.test` track hover (1) | `atoms.css`, `shelf.css`, `turntable.css` | none |
| 5.63b pending | `TurntableView.pending.test` (3 failing; the settle tests passed vacuously until the cue existed) | `TurntableView`, `DropLiftKey`, `TurntableContainer` | none |
| F22 glyph (pending sheet) | `glyphs.test` (2 failing), `icons.test` hash | `glyphs.mjs` `BACK`, `design/art/generated/icons.png` (uncommitted) | none |

### Pins (a test that already passed, recorded as the tasks ask)
- `TurntableView.strip.test`: both strip keys are bevel keys of the strip and "Flip" keeps its visible word and name.
- `Pager.test`: Page Up and Page Down on a single page change nothing.

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui exec vitest run src/components src/features/history src/features/shelf src/features/turntable src/closeKeys.test.tsx src/styles` green after each commit |
| Whole suite | `pnpm -C ui test`: 155 files, 2,530 passed, 4 skipped, 0 failed (baseline 144 files, 2,469 passed; +61 tests, 11 new files). Run with the pending sheet stashed: with it in the tree the "passes on the committed workspace" art check test fails by design |
| Other checks | `lint`, `typecheck`, `art:check` (ok at HEAD), `tokens:check`, `metrics:check` green; no Rust change, so no cargo gates and no bindings diff |
| Runtime harness | One real-browser run: `fringe.test.ts` paints a page with the app's tokens and `base.css` in headless Edge and scans the text crops (on the page and on an opaque panel); it skips itself when no Edge or Chrome is found or when the control page shows no fringe (Linux). jsdom does not lay out or paint: key widths, the pager y, the gaps and the pinned rows are style-rule and arithmetic tests, so they need the live check |
| Rollback boundary | One revert per commit: 18211d5 (a) and 9bd400a (b; its hover rule reaches the keys a restyled); the sheet change is four files and not committed |

### Sheet awaiting approval (ART GATE)
- Uncommitted: `design/art/generated/icons.png` (frame 2, "back"), `ui/scripts/art/sheets/glyphs.mjs` (`BACK`), `glyphs.test.ts`, `icons.test.ts` (new pinned hash). `art:approve` was NOT run and `art:build` was NOT run, so `review.json` and `ui/src/assets/sprites/` are untouched; with the change in the tree `art:check` reports "sprites/icons.png is integrated without a matching approval".
- The new glyph is an eject: a triangle pointing up over a 2 px bar, instead of the left arrow that reads as "previous". The frame keeps the name `back` (code, CSS and `IconName` are untouched, so approving needs no code change); renaming it to `eject` is a follow-up if wanted.
- Review images (before and after, 4x and 8x): `C:\Users\Arnia\.claude\projects\C--elepe\elepe-work\g3\5i-6\f22-*.png`.

### Deviations from the design and tasks
1. The "real-browser pixel scan" is headless Edge on a fixture page that carries the real `base.css` and tokens, not the running WebView2 window (transparent); the live check confirms it there. If WebView2 still shows fringes, the compositing hint did not carry over and the fallback is `filter: grayscale(1)` on `#root`, a heavier change.
2. The Drop/Lift key is a sprite key (two frames); it has no hover tone because a third frame would be an art change. The pending cue is its feedback.
3. `sleeveCapacity` lost 2 px (five gaps): the shelf sleeve may page one entry earlier at some scales.
4. The visible Close word is the same everywhere; accessible names differ for settings ("Close settings") and the shelf sleeve ("Close sleeve"), which the window's own Close key would otherwise make ambiguous.
5. The hover face is ink for every family (one rule); a lighter hover was rejected because mist is already the "in use" and "on" face.

### To check live (CDP or by eye, 2x, 3x, 4x, both faces)
- Text edges on the pixel face at the 125% display and a 100% one: zoom a text crop; no red or blue fringe (F14). If any remains, say so and the filter fallback goes in.
- Flip key and every word key: edges on whole device pixels (no soft edge on the right side).
- History with many pages and a short last page: the pager row does not move; gap under Back and above the pager; page 1 of 1 shows no keys. Same on the open sleeve (shelf) and on the sleeve back (a list of 30 tracks, then 2).
- Close keys: same word on settings, the shelf sleeve and the sleeve back, at the bottom.
- Strip with Flip and the eject key (runout): one tone; the sleeve back card: keys ink on mist, the side in use sage, hover ink.
- Hover on a strip key, a panel key, a card key, a card track and a crate tile; the press still looks pressed.
- Drop: the key press shows "Lowering the needle…" in row 2 at once and it clears when the arm starts.

### Size note
1,074 added and 59 deleted authored lines from `9a4c401` to HEAD (excluding PNGs, openspec, `review.json`, the sprite manifest and the lockfile): a 661 / 47, b 413 / 12; plus 11 / 6 uncommitted in the pending sheet. Under 2,000; about 70% tests. Planned about 1,000.

### Process note
`design/art/elepe.lnk` was never staged; no commit carries an attribution line. Line endings kept per file (`base.css`, `DropLiftKey.tsx` and `tasks.md` are CRLF in the working tree, the rest LF).

### Remaining
The maintainer approves or changes the `back` glyph (then `art:approve icons`, `art:build`, commit, tick 5.63), then the 5.56 re-run and 5.57.

### 5.63 closed (2026-12-12)
The maintainer approved the eject glyph for the strip back key (variant B, 2 px bar) in chat. They also accepted the hover, clock-tone and Drop cue choices. `art:approve icons` and `art:build` were run (19 approved, 0 pending, 0 stale) and the icon is committed. Gates on the tip: 155 files, 2,531 tests passed, 4 skipped; lint, typecheck, art, tokens and metrics are green. 5.63 is ticked. Next: the round 2 maintainer findings (see design amendment), then the 5.56 re-run and 5.57.

## Slice 5j-1: five decided G3 round 2 items (task 5.64: 5.64a to 5.64e) - code done and committed on `feat/m1-device-16`

Branch `feat/m1-device-16` (base `feat/m1-device-15`, start tip `e927195`). Mode: Strict TDD. Attempt token `sha256:131fc4f0549e0c4b3f1ca45e94f99f1b646ce9499e8d62948b7f1ef3ec45f934`, work unit "slice 5j-1 (tasks 5.64b-5.64e)"; 5.64a was added by the coordinator mid-task once its root cause was proven. 5.64 and 5.64a to 5.64e are ticked. The live check at 2x and 3x with the maintainer is still owed (folded into the 5.56 re-run).

### What changed
- 5.64b (R2-8), two commits:
  - 6779ca9: `PlayerVolume { NotSeen, NoDevice, Device(DeviceVolume) }` in `runtime/view.rs` replaces `TurntableView.volume: Option<DeviceVolume>`. The driver keeps a private `seen` flag beside `volume`, set by any poll that answered (a 204 answer is "seen, no player"). `TurntableSnapshot.volume` is `Option<VolumeView>`: `None` (JSON `null`) until a poll has answered. `view_of` is unchanged and still serves `volume_get`, where no player is `no_device`. The binding `TurntableSnapshot.ts` is regenerated by `cargo test` (ts-rs) and committed with the Rust change. `VolumeStore.receive` takes `VolumeView | null` and ignores `null`. The idle fixtures that stand for a fresh launch now carry `volume: null`.
  - 0fe2744: `FaderContainer` takes `albumId` (an id, `null` for none, `undefined` while unknown) and calls `store.refresh()` when it changes between two known values, while logged in; the first known value is read by the mount effect, so there is no double read. `TurntableContainer` derives it with `platterOf(state)`.
- 5.64c (R2-5), d81f99a: `Fit::refit(surface)` and a call from `Fit::moved` and from `WindowEvent::Focused(true)` in `manage`. It acts only when placed, not minimised, not awaiting the resize of a scale change, and only when `target_for` differs from the stored target; then it stores the target, sets the size and re-applies the zoom. `moved` calls it first, so a drag costs one monitor query per event.
- 5.64d (R2-4, the decided half), e15eaa8: `timeColumn(group, width)` is per group; each `Group` computes its own `--when`. The shorter date waits in 5.65.
- 5.64e (R2-7), fc06764: `IDLE_TEXT = "Put a record on."` and `LOADING_TEXT` are exported from `displayLine.ts` and used by `phaseFor`; the bounds matrix measures both at 2x to 4x in both faces. Four more assertions than the two the task named read the old copy (`App.test` twice, `App.volume.test`, `TurntableView.test`) and were updated.
- 5.64a (R2-1), 25ca6e7: root cause proven by the coordinator, not the SVG-clip rewrite the design proposed. The `label-ring` sprite has isolated clear pixels between its outline and its lit line on each diagonal: rows 4-8 and 30-34, one per row per side (for example row 30 `...kosoo...`), 5 per corner and 20 in all, each walled in by opaque pixels on four sides. `labelClipPath()` (5.61a) took "clear and not 4-connected to the sprite border" as the hole, so these pixels were hole and the cover-coloured label showed through them past the ring line. The orchestrator's own probe made the same assumption (its "0 pixels" was measured against the same hole definition). Fix: the hole is the clear region 4-connected to the first clear pixel right of the spindle, opaque pixels as walls. No art change, no sheet approval, and the CSS clip mechanism is kept (no test showed it unapplied).

### R2-5 display-change hook (confirmed at RED)
Tauri 2.11.6 (`tauri/src/app.rs`, `WindowEvent`, `#[non_exhaustive]`) has these variants: `Resized`, `Moved`, `CloseRequested`, `Destroyed`, `Focused`, `ScaleFactorChanged`, `DragDrop`, `ThemeChanged` (and `Suspended` and `Resumed` on mobile only). `ScaleFactorChanged` documents a resolution change as a cause, but it fires only when the factor changes. A search of `tauri`, `tauri-runtime` and `tauri-runtime-wry` for a display-change event found none. So no hook exists and the design's focus-and-move re-fit stands; nothing was added.

### TDD cycle evidence
| Task | RED (written first, observed failing) | GREEN | REFACTOR |
|------|---------------------------------------|-------|----------|
| 5.64b Rust | compile errors on the missing `PlayerVolume` in the driver, shell and history test modules (the new tests `a_load_before_any_poll_carries_no_volume_not_no_device`, `the_snapshot_volume_is_null_until_a_poll_sees_the_player`, the wire-shape `"volume": null`) | `view.rs`, `driver.rs`, `commands/turntable.rs`; 256 lib tests pass | none |
| 5.64b UI re-read | `FaderContainer.test.tsx`: 3 of 5 failing (load and eject, disc change, cap back after one read) | `FaderContainer.tsx`, `TurntableContainer.tsx` | the platter ref skips the first known value |
| 5.64c | compile error on the missing `Fit::refit` (6 new window tests); `moved` shrink test | `Fit::refit`, `moved`, `manage` | none |
| 5.64d | 2 of 3 new `HistoryView.paging` tests failing (own widest date, own widest play time) | `timeColumn` per group | none |
| 5.64e | bounds matrix (6 cases), `App.test` and the display idle case failing | `displayLine.ts`, `TurntableView.tsx` | the copy lives in one exported constant |
| 5.64a | `labelClip.test`: 3 failing (the rewritten every-row equality, 'the hole excludes clear pixels that are not 4-connected to the centre', 'the four diagonal gap runs (5 px each) are outside the clip') | `labelClip.ts` flood from the spindle | none |

### Pins (a test that already passed, recorded as the tasks ask)
- 5.64b: 'a poll that finds no player still reports no device' (shell, driver) and 'a load snapshot without a volume keeps the level read at mount' passed on the first run (the store already ignored a falsy `polled`); `volumeStore` 'keeps the level it has when a snapshot carries no volume'; 'does not read again while the record stays' and 'logged out: a platter change issues no volume read' (spec "Logged out").
- 5.64d: 'a page with a single group reserves the width of that group only' passed before the change (a single group already had one column).
- The existing time-column tests were rewritten from "one width for the page" to "one width per group".

### Work unit evidence
| Evidence | Value |
|---|---|
| Focused test command and result | per commit: `cargo test --lib` (256 passed) and `pnpm -C ui exec vitest run` on the touched folders, green before each commit |
| Whole suite | `cargo test --workspace`: 594 passed, 0 failed. `pnpm -C ui test`: 156 files, 2,550 passed, 4 skipped (baseline 155 files, 2,531 passed; +1 file, +19 tests). `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `git diff --exit-code ui/src/ipc/bindings`, `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` all green |
| Runtime harness | None run: the dev app was not launched in this phase. jsdom does not lay out or paint, and the window tests use a fake surface; the live check is owed (below) |
| Rollback boundary | One revert per commit: 6779ca9 (Rust, binding, store type, fixtures; it needs 0fe2744 reverted first only if the re-read is to go too), 0fe2744, d81f99a, e15eaa8, fc06764, 25ca6e7 |

### Deviations from the design and tasks
1. 5.64a uses the 4-connected-to-centre hole instead of the design's SVG-clip rewrite (`labelHoleRows`, `useId`, an inner `<g>`); that was the coordinator's instruction once the cause was proven. The design's rewrite is not needed for this cause and was not done.
2. `TurntableView.volume` is a three-valued `PlayerVolume`, not `Option<DeviceVolume>` plus a flag in the view. The driver still keeps the `seen` flag the task names; the enum is how the view carries it without an illegal pair.
3. A poll that answered 204 sets `seen`, so a later load after it carries `no_device` until the re-read (the UI) restores the level. The design's cause list names that case; the fix for it is the re-read, not the `null`.
4. `Fit::moved` calls `refit` itself, so the move case is covered by `moved` and needs no second handler call.
5. Four copy assertions beyond the two named in 5.64e were updated.

### To check live (user-assisted, with the maintainer, 2x and 3x; folded into the 5.56 re-run)
- Load a record, then eject it: the fader cap never disappears and "No device available" never shows (it was missing for about 14 s).
- Change the display resolution at one scale factor and back, then focus or move the window: it takes the largest multiple that fits.
- History with a "Heard in full" page and a "Recently played" page: each group has its own time column and the heard-in-full titles gain the room.
- Idle: row 1 "The platter is empty" and row 2 "Put a record on." with no marquee at 2x. The maintainer may veto the copy; only the string and its assertions change.
- A record playing at 2x and 3x, still and turning: no label pixel past the ring line on the four diagonals (the 20 gap pixels now show the vinyl). If the maintainer still sees pixels, the evidence is the CDP scan, and the fallback is the raster label of R2-D5 variant C (5.68).
- R2-6 is explained to the maintainer: the rings are track boundaries placed by cumulative duration, A and C are the fronts of different discs, and the arm moves about 1 art px every 28 s.

### Size note
607 added and 88 deleted authored lines from `e927195` to the last code commit (excluding PNGs, openspec, the lockfile and the generated bindings): 5.64b 156 / 39 and 129 / 4, 5.64c 152 / 3, 5.64d 55 / 19, 5.64e 35 / 10, 5.64a 80 / 13. Under 2,000 (planned about 800); about 65% tests.

### Risks and out of scope
- Recorded risk (design R2-8): with no active player but an available device the fader still says "No device available" until something plays; showing that device's level needs `volume_set` by `device_id` (deferred).
- `refit` runs on every `Moved` event, one monitor query each (the design accepted the cost); on a monitor change that fires `Moved` before `ScaleFactorChanged` it can size once for the new work area and the scale-change path then agrees on the same multiple.
- The label fix was proven on the sprite pixels and with the node raster scan; as with 5.61a, WebView2 itself is checked live.

### Process note
`design/art/elepe.lnk` was never staged; no commit carries an attribution line. Line endings kept per file (`tasks.md`, `driver.rs`, `view.rs` and `commands/turntable.rs` are CRLF in the working tree, the rest LF).

### Remaining
The live check with the maintainer, then slice 5j-2 (5.65, MAINTAINER DECISION PENDING on R2-2 and the date), and the 5.56 re-run and 5.57.


## Slice 5j-2: the paged side question and short play times (task 5.65: 5.65a to 5.65d) - code done and committed on `feat/m1-device-17`

Branch `feat/m1-device-17` (base `feat/m1-device-16`, start tip `eb55d15`). Mode: Strict TDD. Attempt token `sha256:723de53be18806c13cdbf0eef1bd146f79b2d9f03feece972f4f28b2b0092f24`, work unit "5j-2 paged side question and short play times (5.65)". 5.65a to 5.65d are ticked; the 5.65 parent and 5.65e stay open: the gates are green, the live check with the maintainer at 2x and 3x is owed (folded into the 5.56 re-run).

### Maintainer decisions on the open questions (2026-12-12, all defaults accepted)
1. Tab order follows the visual order: `<` and `>` come before Confirm.
2. A track question on a long current side also gets `<` and `>`; both questions use the same keys. The keys page the side on the platter for a track question (`trackPage`, so Cancel leaves the list on the page reached) and the side asked for, from its first page, for a side question (`previewPage`, reset on every question and on Cancel).
3. Page Up and Page Down are active while the question has pager keys (a footer function keeps them on; a footer node still turns them off).
4. Row 1 "Put side W on the platter?" at 2x in the accessible face: decided by the RED bounds test. It fits: 167.0 art px at 2x and 4x pixel, 162.7 at 2x and 4x accessible, 111.3 and 108.4 at 3x, of 172. No copy was changed.

### Commits
| Task | Commit | What |
|---|---|---|
| 5.65a | 234bbe8 | `shortInstant` returns the 24-hour clock alone for the listener's today, else the date (year only when not the current year); `shortHeardOn` unchanged; fixtures moved to the new forms |
| 5.65b | e667515 | `Pager` `footer` may be a function receiving `{ previous, next, status }` (`PagerParts`); `status` is the `sr-only` one; Page Up and Page Down stay on for it |
| 5.65c | fd39a9a | `QUESTION_CONSEQUENCE` ("You lose your place.") and `sideQuestion(label)` exported from `SleeveBack`; `question()` lost its `label` parameter; the bounds test measures the real strings |
| 5.65d | 6fd2cb7 | `trackPagesOf`, `previewPage`, the footer function with the key row `<`, `>`, Confirm, Cancel and the spoken position; the first-page-only `previewTracks` is gone |

### TDD cycle evidence
| Task | RED seen (reason) | GREEN | Triangulation | Refactor |
|---|---|---|---|---|
| 5.65a | `historyState.test.ts` 9 failed ("expected 'Dec 12 12:27' to be '12:27'"); `HistoryView.paging.test.tsx` 3 failed (column 83 vs 35); `bounds.test.ts` 6 failed (forms still carried a clock) | history and bounds 248 passed; full ui 2578 passed | today, earlier day, other year, time zone, midnight, later than now, a 3 x 12 x 3 x 3 grid | doc comments only |
| 5.65b | `Pager.test.tsx` 6 failed (a function footer was never called) | components 20 passed | one page, two pages, noun, Page Up and Down, focus kept | none needed |
| 5.65c | `bounds.test.ts` 12 failed (the exports did not exist yet), `SleeveBack.card.test.tsx`, `TurntableView.test.tsx` 4 failed (old copy). The old row 2 measured 188.5 art px at 2x pixel against 172 (probe) | bounds, turntable, App 909 passed | side and track question, side letters A to X, 6 metrics cases | `label` removed from `question()` |
| 5.65d | `SleeveBack.card.test.tsx` 12 failed and `SleeveBack.test.tsx` 5 failed (no paging keys while asking) | turntable, bounds, App 934 passed; full ui 2624 passed | 2x pixel, 3x pixel, 3x accessible; side and track question; one-page side | `trackPagesOf` shared by the platter and the preview |

Pins, green from the start and said so in the tests: 'the question's key row fits 172' (a row "question keys" in the bounds list), 'the paged question keeps the room reserved' (2L + K + 2G equals `bottomRegion`), 'a heard-in-full date is unchanged', 'a side that fits one page asks with Confirm and Cancel only', 'Shift+Tab from the first key wraps to Cancel', 'the question text takes the focus when it opens and Enter there never chooses'.

### Measurements (art px, of 172)
| Metrics | Row 1 widest ("Put side W on the platter?") | Row 2 "You lose your place." (was "...on side A.") | Key row `<` `>` Confirm Cancel + 3 gaps |
|---|---|---|---|
| 2x and 4x pixel | 167.0 | 125.0 (188.5) | 136.5 |
| 2x and 4x accessible | 162.7 | 124.5 (187.3) | 138.6 |
| 3x pixel | 111.3 | 83.3 (125.7) | 101.0 |
| 3x accessible | 108.4 | 83.0 (124.9) | 102.4 |

### Deviations from the design and tasks
1. The key row needed no CSS: `.turntable__keys` already lays out the row, so `turntable.css` and its test are untouched.
2. `previewPage` resets in the `choose` and `cancel` handlers (the only two places `pending` changes) instead of an effect, so the first page shows at once with no frame on the old page.
3. Several existing assertions were loosened or moved because the copy changed: `/lose your place on side a/i` became `/lose your place/i` in `TurntableView.test.tsx` (the new test pins the exact row), and the history fixtures in `HistoryView.test.tsx` and `HistoryView.pin.test.tsx` moved to "15:04" with a date from today.

### Risks and out of scope
- Recorded in 5.65a, not fixed: `short` is computed when the history is fetched, so "12:27" left on screen across midnight reads as yesterday's until the next refresh.
- The question and its key row are pure arithmetic over the text metrics; WebView2 is checked live (5.65e).
- Size: 12 files, 876 added and 103 deleted lines (about 65% tests), against a plan of 450 to 700; far under 2,000.

### Gates (after the last code commit)
`pnpm -C ui test` 156 files, 2624 passed, 4 skipped; lint, typecheck, `art:check`, `tokens:check`, `metrics:check` ok; `cargo fmt --all --check` ok; `git diff --exit-code ui/src/ipc/bindings design/art` empty. No Rust, no bindings and no art changed.

### Process note
`design/art/elepe.lnk` was never staged; no commit carries an attribution line.

### To check live (5.65e, user-assisted, 2x and 3x)
Asking for a side B of more than one page: both rows whole with no ellipsis and no marquee in both faces; `<`, `>`, Confirm and Cancel fit the card, `<` dimmed on page 1 and `>` on the last, each press turns the list without moving the question; Tab reaches the paging keys before Confirm and the position is announced; Cancel and Escape put side A back and Confirm puts B on; a question about a track on a long side; the history with plays from today ("12:27"), an earlier day ("Dec 12") and an earlier year ("Dec 12, 2025") and with heard-in-full dates. The maintainer may veto "You lose your place." or a short form.

### Remaining
The live check (5.65e), then slice 5j-3 (5.66 placeholder, blocked on prototypes).

## Slice 5j-3: two-disc cap, plate counter and lift-first hint (task 5.66) - first batch: 5.66a to 5.66e committed, 5.66f stopped at the art gate, on `feat/m1-device-18`

Branch `feat/m1-device-18` (base `feat/m1-device-17`, start tip `ab60fea`). Mode: Strict TDD. Attempt token `sha256:062f3c4c7b96b02ac36ebf7e9d6ff2306dd9cbb48c4e76b80aa11d251954f10e`, work unit "5j-3 two-disc cap, plate counter and lift-first hint (5.66)". 5.66a to 5.66e are ticked. 5.66f has its code and tests written, `art:gen` and `art:build` run, and is UNCOMMITTED and waiting for the maintainer's verdict on the generated pixels: `art:approve` has not been run (apply never approves a sheet).

### Commits
| Task | Commit | What |
|---|---|---|
| 5.66a | caf01a7 | `MAX_SIDES = 4` and `LABELS` in `packing`; past four sides at the limit the album is pressed on exactly four with the limit lifted (`u64::MAX`); docs of `Side.label`, `SidePlan`, `SideView.label` and the regenerated `SideView.ts` doc comment |
| 5.66b | 1a383e8 | bounds pin: a four-side record lays its side keys on one row and one page at 2x to 4x in both faces (green from the start) |
| 5.66c | 0f9bce4 | `PLATE_GLYPHS` (0 to 9, ":" and "/") in `glyphs.mjs`, `1` and `3` spread from `DIGITS` for now |
| 5.66d | 3305c77 | `plate-font.mjs` (build, `--check`), `plate-digits.otf` (3,120 bytes), README, `@font-face` "Plate Digits", `font` and `font:check`, CI step, `opentype.js` 2.0.1 dev dependency, `fonts.test.ts` cases, a minimal `fontkit.d.ts` for the tests |
| 5.66e | 06cfa1b | `plateCounter.ts`: `sideClock`, `plateText`, `spokenClock` (nothing wired yet) |

### 5.66d step 0 (Context7 unavailable: read from the package itself)
`opentype.js` 2.0.1, MIT (`LICENSE` in the package), `dist` 3.5 MB (a dev dependency, not shipped). Write API from its README and `dist/opentype.mjs`: `new opentype.Font({ familyName, styleName, unitsPerEm, ascender, descender, createdTimestamp, glyphs })`, `new opentype.Glyph({ name, unicode, advanceWidth, path })`, `new opentype.Path()` with `moveTo`, `lineTo`, `close`, and `font.toArrayBuffer()`. No typings ship, so the build is `.mjs` and the test types come from `scripts/art/fontkit.d.ts`. Determinism: `makeHeadTable` stamps `created` from the option `createdTimestamp` (unix seconds, ignored when 0) but `modified` from `new Date()`, the only use of the clock in the whole writer (`rg "new Date|Date.now|Math.random"` finds that one line). The build holds `Date` at 2026-01-01T00:00:00Z (a `Date` subclass swapped in around the synchronous `toArrayBuffer()` and restored in `finally`) and sets `createdTimestamp` to the same instant, so both header dates are fixed and the checksums the library computes stay consistent. Proven by: two builds under `vi.setSystemTime` at 2020 and 2031 give equal bytes; two `pnpm font` runs two seconds apart give identical files; the header dates read back with fontkit as 2026-01-01; `globalThis.Date` is the same object after a build. Path winding: clockwise squares in y-up font units, as the CFF writer expects. Metrics read back: unitsPerEm 500, ascent 500, descent 0, OS/2 win ascent 500 and descent 0.

### TDD cycle evidence
| Task | RED seen (reason) | GREEN | Triangulation | Refactor |
|---|---|---|---|---|
| 5.66a | `tests.rs`: 3 failed (labels "ABCDEF", not "ABCD"); `properties.rs`: 4 failed (6 sides where at most 4; oracle expected 4, got 6; "never a side after D" failed on a 5-track input). The 5 pins passed from the start. A first run failed to compile (`MAX_SIDES` missing) and was not counted as RED: the constant was added unused, then the runtime failures above were seen | `cargo test -p elepe-core packing` 24 passed; workspace all ok | 93-minute 17-track album, five equal oversized tracks, eight 11-minute plus one 1-minute, the pins at the boundary, oracle with the lifted limit | `label` reads `LABELS`; rustfmt wrapped one assertion |
| 5.66b | pin, green from the start (6 cases) | `bounds.test.ts` | six `CASES` | none |
| 5.66c | `glyphs.test.ts` suite failed (`PLATE_GLYPHS` undefined) | 44 passed | table row by row, widths, ten digits different, slash leaning right | none |
| 5.66d | `plate-font.test.ts` suite failed (module `plate-font.mjs` missing); `fonts.test.ts` 3 failed (no face, no directory) | 56 passed; then the two read-back details of fontkit (a descent of -0, the header dates as [high, low] words) corrected in the tests, not in the build | twelve glyphs each for advance, contours and raster read-back | none |
| 5.66e | `plateCounter.test.ts` failed to load (module missing) | 20 passed | no clock (4 states, blank side, unknown sides, no side up), cued, playing and moving, cap at the end, needle up frozen, runout, 9:05, 100 minutes and 99:59, spoken wording | none |

Pins, green from the start and said so: the five packing pins ('eight 11-minute tracks fill four sides and keep the limit of 22 minutes', 'a single overlong track still leaves side B blank', and the existing three-oversized-tracks, one-track and double-LP cases), 'a four-side record lays its side keys on one row and one page', and the three 'only the plate's lip changed' lips of the chassis.

### Measurements
- Share of the small property cases that reach the four-side overflow (limits 1 to 60 and up to 10 tracks, 10,000 samples, deterministic runner): 4,296 of 10,000 (43%). Over the 5% bar, so `small_case` was not widened.
- `design/art/mockup/plate-2x.png`, `plate-3x.png`, `plate-4x.png` (gitignored) are the agent's preview of the plate: 4 panels each (CRT on with "0:17/15:08", CRT on with the worst case "15:08/15:08", CRT off, the bare `chassis` plate with no text and no frame).
- Hashes after GREEN, not yet approved: `chassis` 375ed30818f2bf62973f6d743700b206536ba6b087f2c559b97c99881f825249, `plate-frame` 16bfc33a658ecacbcf3d3d51d3c491dafac4ff13a5f8973c0ce8b2651ddb718a.

### Deviations from the design and tasks
1. `layout.test.ts` 'rejects a sleeve bay with less than 3 px of air to a neighbour' used the bay at x 98, which was 2 px from the plate at x 50. With the plate at x 49 to 94 it is 3 px (allowed), so the case moved to x 97 (2 px from the plate, 1 px from the fader block), and still expects the same two messages. The task's list of layout cases did not name it.
2. The font build holds the system clock fixed around the write (see step 0) because `opentype.js` stamps `modified` from `new Date()` with no option. The alternative, patching the bytes and recomputing two checksums, was rejected as more fragile.
3. `fontkit` ships no typings, so a 25-line `ui/scripts/art/fontkit.d.ts` types only what the font tests read (no new dev dependency such as `@types/fontkit`).
4. `mockup.test.ts` counted 19 sheets in two places; they say 20 now. The stale mentions of the "33 1/3" plate in the comments of `keys.mjs` and `SceneView.tsx` and the sheet count and plate rows of `design/art/README.md` were brought up to date.
5. `art:build` removes the stale `ui/src/assets/sprites/chassis.png` and drops `chassis` from `manifest.json` until the sheet is approved, so until 5.66f is approved the UI suite is red where it imports the chassis sprite (`SceneView.tsx` fails `tsc` and many scene and App suites fail to load). `art:check` itself is green. This is the red window the task describes.

### Gates at the stop
Rust (after 5.66a, nothing Rust changed since): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` ok; `cargo test --workspace` ok (elepe-core 264 passed); `git diff --exit-code ui/src/ipc/bindings` empty after the `SideView.ts` doc comment was committed. UI after 5.66d: `pnpm -C ui test` 157 files, 2696 passed, 4 skipped; after 5.66e plus the 20 new cases. `lint`, `tokens:check`, `metrics:check`, `font:check`, `art:check` ok; `typecheck` and the scene suites are red only because of the missing `chassis` sprite (item 5 above).

### Remaining
5.66f: the verdict on the `chassis` and `plate-frame` pixels; then `pnpm -C ui art:approve chassis`, `pnpm -C ui art:approve plate-frame`, `art:build`, `art:check`, the full UI gates, and the one 5.66f commit (message says approved in chat and the date). Then 5.66g to 5.66m (5.66i decides R2-D7 with the authored-line count; 5.66n only if it moves out).

## Slice 5j-3, second batch: 5.66f to 5.66i and 5.66n done, R2-D7 moved to slice 5j-3b (5.66j to 5.66l not started), on `feat/m1-device-18`

Mode: Strict TDD. Same attempt token as the first batch. 5.66a to 5.66i and 5.66n are ticked; 5.66m (gates and live check) keeps its live-check items for the orchestrator and the maintainer; 5.66j to 5.66l are now slice 5j-3b.

### Commits (this batch)
| Task | Commit | What |
|---|---|---|
| 5.66f | 65f20cf | `chassis` without "33 1/3", sage plate lip, `speedPlate` x 49, new `plate-frame` sheet (20 sheets), `glint()` takes a size, `DIGITS` and `SLASH` removed; the maintainer's chat approval of both sheets on 2026-12-13 is in the message and `art:approve` was run after it (`review.json` dated 2026-12-13, no date fix was needed) |
| 5.66g | 423dcef | `PlateGlass`, the plate CRT lines sharing `crt.css` with the display, the plate rules in `turntable.css`, the plate beside the display in `TurntableView`, the bounds of the counter |
| 5.66h | 61d7f3c | row 2 holds the heading alone, the spoken clock follows it as `sr-only` text, `PhaseLine.time` and `phaseTime` removed, `headingFor` exported, every phase line fits row 2 |
| 5.66n | 97eb050 | docs only: R2-D7 moved to PR 5j-3b (feat/m1-device-19), 5j-4 to 5j-7 shifted to feat/m1-device-20 to -23 |

### 5.66f: hashes
Approved: `chassis` 375ed30818f2bf62973f6d743700b206536ba6b087f2c559b97c99881f825249 and `plate-frame` 16bfc33a658ecacbcf3d3d51d3c491dafac4ff13a5f8973c0ce8b2651ddb718a, equal to the ones recorded at the stop. `art:build` 20 approved, 0 pending, 0 stale; `art:check` ok.

### TDD cycle evidence
| Task | RED seen (reason) | GREEN | Triangulation | Refactor |
|---|---|---|---|---|
| 5.66f | seen in the first batch (art tests written first); the working tree was re-verified: `vitest run scripts/art` 39 files, 965 passed, 4 skipped | the same, then the full UI suite 160 files, 2729 passed after approval | layout cases, glints, the plate face, the sheet and its hash | none |
| 5.66g | 26 failed on three suites plus a load error in `bounds.test.ts` (the `.plate__text` rule missing, `PlateGlass` undefined, `.plate__crt` missing from the shared rule); the first run resolved `./PlateCounter` to `plateCounter.ts` on this file system (see deviation 1), the component was renamed before GREEN | 229 passed in the five touched suites, then `crt.test` 26 after `aria-hidden` was added to `.plate__crt`; full UI 161 files, 2765 passed | 4 states of the text, 100-minute elapsed alone, 7 CRT rows at 2x to 4x and 4 at 1x, data-crt off and on, tick under reduced motion, no role or live region in the plate, the worst counter and four fit cases, the text and glint rows | none |
| 5.66h | 14 failed: 6 `bounds.test.ts` cases (`headingFor` not exported) and 8 `TurntableView.test.tsx` cases (a `.turntable__time` span in row 2, no `sr-only` clock) | 973 passed in `src/features/turntable` and `bounds`; one case of my own corrected (the idle row ends in a `span`, not a `p`); full UI 161 files, 2773 passed | needle up, cued, runout, tick, 100-minute side, empty platter and blank side, all four sides A to D in four phases and the four non-record headings at six scale and face cases | none |

Pins, green from the start and said so: 'a phase line carries only its text' (`displayLine.test.ts`, a type-level removal that `vitest` cannot make red), the `.turntable__time` keeps its own width (still used by the track list) and the one that forbids a clock rule in row 2.

### 5.66i measurement and decision
`git diff --shortstat feat/m1-device-17...HEAD -- . ':!*.png' ':!*.otf' ':!design/art/layout.json' ':!design/art/review.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` at 61d7f3c: 45 files changed, 1,719 insertions, 189 deletions = 1,908 authored lines. Projected = 1,908 + 300 = 2,208, over 1,700 (and over 2,000, the PR ceiling). Decision: R2-D7 moves to PR 5j-3b (5.66n, done). PR 5j-3 closes after 5.66m with R2-D11, R2-D4 and R2-3 only, at about 1,908 authored lines (under 2,000 with 92 to spare; the docs commit and the progress notes are in `openspec`, which the measure excludes).

### Gates at the end of the batch (tip after the docs commits)
Rust: `cargo fmt --all --check` ok, `cargo clippy --workspace --all-targets -- -D warnings` ok, `cargo test --workspace` 611 passed, 0 failed, 1 ignored (24 suites), `git diff --exit-code ui/src/ipc/bindings` clean. UI: `pnpm -C ui test` 161 files, 2773 passed, 4 skipped; `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check` ok. The gate part of 5.66m is green; its live-check items (1) to (6) and (9) stay with the orchestrator and the maintainer, and (7) and (8) go to the live check of PR 5j-3b (the reduced-motion half of (7) for the counter stays here).

### Deviations from the design and tasks
1. The component is `PlateGlass` (`PlateGlass.tsx`, `PlateGlass.test.tsx`), not `PlateCounter` as 5.66g names it: on this case-insensitive file system `import "./PlateCounter"` resolves to the pure module `plateCounter.ts` (extension order `.ts` before `.tsx`), so a component file with that name cannot be imported. `tasks.md` 5.66g and the 5j-3 work-unit row say so.
2. `crt.test.tsx` 'is static' learned the selector list through a `declarationsOf(selector)` helper instead of a single-selector regex, as the task asked.
3. The spoken clock is also rendered for a cued record (it was never spoken before: the old clock was drawn only while playing or with the needle up), because 5.66e's `spokenClock` and the task say it keeps both numbers "in every state"; the spoken wording of the playing and needle-up states is unchanged.
4. `.plate__text` falls back to `"Geist Pixel", "Unifont", monospace` (the pixel face), as the task's default says.

### Risks
- The maintainer's live check of the plate (item 1 of 5.66m) is still to do: the CRT line phase (the plate's lines start on glass row 0 and the display's visible lines on glass row 1) is what the approved prototype showed, but it is only judged beside each other on the live app.
- PR 5j-3 is 1,908 authored lines by the measure; the size is under the 2,000 ceiling but within a few commits of it, so any live-check fix there should be small.

## Slice 5j-3, third batch: 5.66o done (the plate counter in a centred box), on `feat/m1-device-18`

Mode: Strict TDD. Work unit "5j-3 plate counter centred box (5.66o)", attempt token `sha256:d47ffcf3552302b1b11891705a7f7eb992c978d89c473d66fd704c1ddb8bcfbd`. The live check of 2026-12-13 compared the real plate with the approved prototype (`41-plate-counter-variants.png`, `42-...`, `50-plate-lip.png`), where the text was centred in the 43 px glass; the right-aligned implementation put a short side far right with a big empty left. The maintainer decided the centred-box rule the same day (`design.md` R2-D4 "Text placement inside the glass", `tasks.md` 5.66o, spec `app-shell` "Side counter on the plate").

| Task | Commit | What |
|---|---|---|
| 5.66o code and tests | b0d4bda | `inkWidth`, `PLATE_GLASS_WIDTH` and `plateLayout` in `plateCounter.ts`; `PlateGlass` sets `--text-x`; `.plate__text` places itself with `left` instead of `right` |
| 5.66o docs | the docs commit after b0d4bda | `tasks.md` 5.66o (and 5.66m item 1, the Done-when line), `design.md` R2-D4 placement, spec `app-shell` scenario, this section |

### TDD cycle evidence
- RED: 24 failures in 4 files, for the stated reasons: `inkWidth is not a function` (2) and `plateLayout is not a function` (13) in `plateCounter.test.ts` and `bounds.test.ts`, `--text-x` empty in `PlateGlass.test.tsx` (4), and no `left: calc((1 + var(--text-x, 0)) * ...)` in `turntable.css.test.ts` (1); the pins (nothing when idle, no centre without a clock for the CSS) were green from the start.
- GREEN: the four files 223 passed; `pnpm -C ui test` 161 files, 2,792 passed, 4 skipped; `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check`, `font:check` and `cargo fmt --all --check` ok.
- REFACTOR: none needed; `bounds.test.ts` no longer reads `right` from the CSS and measures through `plateLayout`, and a new test holds `inkWidth` to the committed font's advances.

### The numbers
"4:48/4:48" is 31 px: box x 6 (6 px of air each side). "15:08/15:08" is 39 px: box x 2 (2 px each side, last lit column 40). "100:00" alone is 21 px: box x 11. "0:00/15:08" is 35 px and starts at column 6; it reaches column 2 at 10:00.

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `npx vitest run` on `plateCounter.test.ts`, `PlateGlass.test.tsx`, `turntable.css.test.ts`, `bounds.test.ts`: 4 files, 223 passed |
| Runtime harness | N/A for the app (a `pnpm dev` is running for the maintainer and was not touched); the rendered position is covered by the `--text-x` component tests and the CSS rule test; the pixel check is the maintainer's live check item 1 of 5.66m |
| Rollback boundary | revert b0d4bda (code and tests only); the docs commit follows it independently |

### Deviations and risks
1. The odd-spare rule never fires on the real plate: every glyph advance and the 43 px glass give an odd ink width and so an even spare. The rule is implemented and tested with a 42 px glass, and a test says the real spare is always even.
2. The spec scenario of `app-shell` was amended too (it said "right-aligned"), beyond the two files the task named.
3. Size: the PR measures 1,950 insertions + 189 deletions = 2,139 authored lines against feat/m1-device-17 (was 1,908 at the checkpoint 5.66i, +231 for this fix, most of it tests), over the 2,000 ceiling, so PR 5j-3 now needs the maintainer's `size:exception` or a decision on how to trim.

## Slice 5j-3b: 5.66p, 5.66j, 5.66k and 5.66l done (R2-8c volume memory and the R2-D7 lift-first hint), on `feat/m1-device-19`

Mode: Strict TDD. Work unit "5j-3b lift-first hint and volume memory (5.66j-l, 5.66p)", attempt token `sha256:609415959780026e3fed90253b99158c81cf6b1ae733819a1699234fb6bb4a90`. Governing rule: the approved prototype is the floor (`elepe-work/g3/round2/48-hint-mock.png`: row 2 reads "Lift the needle first." in the display's own row 2 face, no marquee, 3 s, the key shown pressed for 2 frames; none under reduced motion). The acceptance capture of the real app against that mock is the orchestrator's.

| Task | Commit | What |
|---|---|---|
| 5.66p | 1600031 | `SpotifyPlayback.levels` in `crates/elepe-spotify/src/playback.rs`; 7 new adapter cases; spec scenario in `turntable-playback` |
| 5.66j | 99b5f53 | `LIFT_FIRST_TEXT`, `LIFT_FIRST_DESCRIPTION`, the hint source of `displayLine`, `useTimedHint` |
| 5.66k | 062f4b3 | the bay stays a button while a side plays (`aria-disabled`, described), a press shows the hint |
| 5.66l | b9848de | `useKeyPulse`, `DropLiftKey` `pulsing`, `TurntableView` pulses with the hint |

### TDD cycle evidence
- 5.66p RED: 6 failures in `tests/playback.rs` for the stated reasons (the list's 34 and 40 where 61 and 20 were expected, 5 where 70, the unclamped lift of the active level, a state read not remembered); the never-seen case was green from the start (the R2-8b pin). GREEN: 44 passed.
- 5.66j RED: 10 failures in `displayLine.test.ts`, `useTimedHint.test.tsx` and `bounds.test.ts` (missing exports and module). GREEN: 180 passed in the three files.
- 5.66k RED: 12 failures (the bay was not rendered while playing). GREEN: `TurntableView.hint.test.tsx` and `SleeveBack.test.tsx` 41 passed; the one existing test that counted a single button while playing was updated.
- 5.66l RED: `useKeyPulse` missing (the file failed to import), `DropLiftKey` pulsing frame 0 not 1, the view's key frame 0 not 1. GREEN: 32 passed in the three files; a later lint error (`set-state-in-effect`) was fixed by ending the pulse during render when reduced motion turns on, with its own test.
- REFACTOR: none beyond the lint fix.

### Gates (all on the tip of 5.66l)
`cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (618 passed, 1 ignored), `git diff --exit-code ui/src/ipc/bindings`, `pnpm -C ui test` (165 files, 2,841 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check` all green.

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe-spotify --test playback`: 44 passed. `vitest run` on `displayLine.test.ts`, `useTimedHint.test.tsx`, `bounds.test.ts`, `TurntableView.hint.test.tsx`, `SleeveBack.test.tsx`, `DropLiftKey.test.tsx`, `useKeyPulse.test.tsx`: all green |
| Runtime harness | N/A for the app (it was not launched); the adapter runs over the wiremock HTTP layer, the view over jsdom with a hand-turned frame loop; the visual capture against `48-hint-mock.png` and live items (7), (8) and (10) of 5.66m are the orchestrator's and the maintainer's |
| Rollback boundary | each commit reverts alone: 1600031 (Rust only), 99b5f53 (plumbing, nothing triggers it), 062f4b3 (the bay), b9848de (the pulse) |

### Deviations and risks
1. Size: `git diff --shortstat af6e38c..HEAD -- . ':!openspec'` is 1,187 insertions and 42 deletions in 15 files, against a forecast of about 380 to 420 (520 to 680 at history rates). About 930 of the added lines are tests (the hint, bay, key and hook suites, plus the adapter cases with their JSON helpers); the production code is about 290 lines. Still under the 2,000 ceiling. A `size:exception` is not needed on the 2,000 rule, but the 400-line review budget is exceeded.
2. An existing test, `TurntableView.test.tsx` "offers only to lift the needle", counted a single button while playing and now lists the bay as the second button; `SleeveBack.test.tsx` "is not offered while a side plays" was rewritten as the task said.
3. `app-shell` already carried the R2-D7 requirement text and the scenario "Lift the needle first"; no change there. `turntable-playback` gained the R2-8c scenario and one sentence in "Volume control".
4. A device with an id but no level (unsupported volume) is not recorded as active, so a successful `PUT` while nothing is recorded stores nothing; the design's "a device without an id or a percent stores nothing" read this way.
5. The pulse and the hint also end with the phase: the hint clears on the heading key (phase and side), and no pulse is started when the needle is up.
6. Remaining: 5.66m live items (7), (8) and (10) and the capture comparison with `48-hint-mock.png`, which are the orchestrator's.

## Slice 5j-3b addendum: 5.66q (R2-8d) and 5.66r (R2-D7 double pulse), 2026-12-13

| Task | Commit | RED (seen failing) | GREEN |
|---|---|---|---|
| 5.66q fader ignores a repeated stale polled level | 4acaa8f | 3 of 6 new `FaderContainer` cases failed on the old code (repeat on lift and play, a new level after a set, a repeat after a new record's read); the first poll, a no_device poll, and the logged-out login read were pins, green from the start | `FaderContainer` keeps the last non-null polled view and passes `store.receive` only a different one; `pnpm -C ui test` 2847 passed, 4 skipped |
| 5.66r double pulse | 8dc8f7a | 5 `useKeyPulse` cases and 2 `TurntableView.hint` cases failed (single 2-frame pulse); the flash-limit sweep passed on the old code too, a guard | `useKeyPulse`: pressed 2, released 2, pressed 2 frames; a press restarts on the one loop; a press that would start a fourth flash within a second is ignored; `pnpm -C ui test` 2850 passed, 4 skipped |

Gates: `pnpm -C ui lint`, `typecheck`, `tokens:check`, `metrics:check`, `art:check` and `cargo fmt --all --check` clean. Rollback: each commit reverts alone. The docs commit b46af15 adds the scenario "A stale polled level does not move the fader" to `turntable-playback`.

Decisions: the edge lives in `FaderContainer` (a ref beside the platter and needle refs), not in the store, because a stale poll is a property of the prop stream and `store.receive` stays a plain "take this confirmed value". The memory is not reset on a platter change or a login: every load answer repeats the driver's cache, and the direct read those events trigger is the authority at that moment; resetting would bring the jump back on each load. `null` polls leave it alone, and a `no_device` poll is a value like any other.

## Slice 5j-4: 5.67a to 5.67f and 5.67h (R2-D9 window size), 2026-12-13

Branch `feat/m1-device-20` (base `feat/m1-device-19`). Strict TDD. 5.67g (the live check and the capture against `54-size-proto.png`) is the orchestrator's and the maintainer's and is not ticked.

Maintainer answers recorded (2026-12-13, all three Recommended): Q1 the row stays, shows the multiple the window has and is `aria-disabled` when only one size fits; Q2 yes, a bigger size moves the window back inside (task 5.67h, written into `tasks.md` and `design.md` R2-D9 first, commit 52e38a8, with the scenario "A larger size stays on screen" in `app-shell`); Q3 choosing the largest stores null.

| Task | Commit | RED (seen failing) | GREEN |
|---|---|---|---|
| docs | 52e38a8 | n/a | tasks.md (Q1 to Q3 answers, 5.67h, done-when, 5.67g item 7), design.md R2-D9 DECIDED, spec scenario |
| 5.67a `Preferences.windowScale` | 26e7909 | with the field and a stub `normalised`: 2 Rust failures (`a_window_size_outside_2_to_4_reads_as_automatic`, `normalising_keeps_a_window_size_of_2_to_4_and_drops_the_rest`); UI `preferencesStore.test.ts` 2 failures (defaults hold `undefined`, not null; update sends the four choices) | `normalised` (2 to 4 kept, the rest none) applied by `PreferencesFile::load`; `MIN_CHOICE`; the binding regenerated; `windowScale: null` in the UI fixtures; `cargo test --workspace` 626 passed; `pnpm -C ui test` 2852 passed |
| 5.67b `Fit` honours the choice | 8d0fc1e | with stubs: 11 failures in `window::tests` (multiples, scale_for, saved choice, choose after placing, smaller monitor and back, before placement, minimised, awaiting resize, scale change) | `scale_for`, `multiples_that_fit`, `Fit::new/choice/choose/multiples`, `target_for` as a method; 60 passed in `window`; the lock-free test fails the fake whenever a window call is made with the fit's lock held |
| 5.67c service and `window_sizes` | 824601d | 6 failures in `commands::preferences::tests` on a stub that did not apply or normalise (set hands the size, automatic, outside 2 to 4, failed save keeps the size, `sizes` answers, the DTO shape) | `WindowSizing`, `FitWindow`, `PreferencesService::new(.., sizing)`, `sizes()`, `WindowSizes` DTO and binding, `window_sizes` command, `build.rs`, capability `allow-window-sizes`, `lib.rs` shares one `Arc<Fit>` between the service and `window::manage`; `cargo test --workspace` 655 passed |
| 5.67d client and cycle rule | ad20c7c | `windowSize.ts` missing (8 cases); `windowApi.sizes` not a function (2) | `nextWindowScale`, `windowApi.sizes`; 33 passed in the two files |
| 5.67e Window size row | ba627ee | 9 `SettingsView` failures (no key, not a button, not built like the toggles, no description, no status, tab order), 3 `settingsLayout` failures (one more key) | `WindowSizeKey`, props, `settingsRows` with one more key row, the `settings.css` comments; 189 passed in the four files |
| 5.67f container | 10c2fc8 | 8 failures in `TopBarContainer.test.tsx` and 1 in `App.panels.test.tsx` (the key could never change size) | sizes asked on open, on a scale change and after each press, `nextWindowScale` through `preferences.update`; 57 passed; the whole UI suite then showed 7 `App.settings.test.tsx` failures (the test backend answers every unknown command with an idle turntable, which has no `multiples`), fixed by treating an answer that is not a list as no sizes, with its own test |
| 5.67h stay on screen | 7a2865f | with a stub rule: 10 failures (the pure rule's cases and the `Fit` order Position, Size, Zoom) | `Rect`, `Surface::position/work_rect/set_position`, `position_inside`, `keep_inside` called by `refit` (so by `choose`, the focus and the move) before `set_inner_size`; 80 passed in `window` |

Pins that were green at RED (characterisation, not new behaviour): the file from before the window size, a saved size comes back, the file writes null, and a size the field cannot hold (2.5, -1, "big") is a broken file; `preferences set sends the window size`; the settings.css test that only the On switch is lit; the checks that a refit that changes nothing moves nothing.

### Gates (all on the tip of 5.67h, before this docs commit)
`cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (671 passed), `git diff --exit-code ui/src/ipc/bindings`, `pnpm -C ui test` (166 files, 2,884 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check`.

### Size
Checkpoint after 5.67c: `git diff --shortstat feat/m1-device-19...HEAD -- . ':!*.png' ':!*.otf' ':!design/art/layout.json' ':!design/art/review.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` was 1,023 insertions and 58 deletions = 1,081; plus about 380 and about 120 = 1,581, under 1,700, so the slice continued as asked. The final measure is 1,895 insertions and 89 deletions = 1,984 authored lines (Rust 1,357, UI and other 627), 16 under the 2,000 ceiling. The history factor (1.5 to 2x over the plan) applied: 5.67a to 5.67c alone took 1,081 against a planned 620 to 665. The slice cannot take another code change without a `size:exception` or a split.

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `cargo test -p elepe --lib window`: 80 passed; `cargo test -p elepe --test preferences`: 10 passed; `vitest run` on `windowSize`, `client`, `SettingsView`, `settingsLayout`, `settings.css`, `TopBarContainer`, `App.panels` and `App.settings`: all green |
| Runtime harness | N/A for the app (it was not launched). The mock runtime has no monitor, so `window_sizes` is checked for shape only; the real `set_position`, `outer_position` and `Monitor::work_area` calls compile against tauri 2.11.6 and are exercised by the live check (5.67g, items 1 to 7) |
| Rollback boundary | each commit reverts alone in reverse order: 7a2865f (the move, Rust only), 10c2fc8 (the container), ba627ee (the row, with the container's placeholder props), ad20c7c (client and rule), 824601d (service and command, with the binding), 8d0fc1e (`Fit`, no caller yet), 26e7909 (the field) |

### Deviations and risks
1. 5.67e's commit touches `TopBarContainer.tsx` with placeholder props (`windowSizeCanChange` false, a no-op press) so typecheck and the existing container tests stay green between 5.67e and 5.67f; 5.67f replaces them.
2. The Window size key's text is "Window size", a space and the value span; the explicit space gives the accessible name "Window size 3x" (a flex row drops it from the layout).
3. `PreferencesService::set` hands the size to the sizing on every set, not only when it changed; `Fit::choose` ends in `refit`, which makes no call when the target is the one already shown.
4. 5.67h moves only when the new target differs from the stored one: a focus or move re-fit that finds the same multiple leaves the window where the listener put it. `place` (the hidden first show) and `scale_factor_changed` (Windows' own resize rectangle) do not move it. The move comes before `set_inner_size`, so the window grows in place; to confirm live (5.67g item 7).
5. An extra scenario "A larger size stays on screen" was added to `app-shell`, which the task did not list.
6. The mixed line endings of the repository (most files LF, `tasks.md`, `design.md`, `lib.rs`, `build.rs`, `config_tests.rs`, `capabilities/default.json` and a few UI files CRLF) were preserved per file; `grep -c $'\r'` is not a reliable test in this shell, a byte count is.
7. Remaining: 5.67g (live check items 1 to 7 and the capture `54b-size-real.png` against `54-size-proto.png`), which are the orchestrator's and the maintainer's.

## Slice 5j-5, first batch: 5.68a done (R2-D5, the label in step), 2026-12-13

Branch `feat/m1-device-21` (base `feat/m1-device-20`). Strict TDD. Only 5.68a was assigned; 5.68b onwards is not started and the checkpoint 5.68g and the live check 5.68q are not reached. Code commit: `a622ca7` (`feat(motion): the centre label turns in 15 degree steps on the disc step clock (R2-D5)`).

### Measured from the prototype (`55-label-step.gif`, panel B: 24 pasos, the floor)
- The GIF is 1380 x 360, four panels of 345 (now, A, B, C), 54 frames, every frame 30 ms (1,620 ms in all). The label's pixels change on 23 of the 53 frame pairs (the pairs 3, 5, 7, 9, 12, 14, 16, 18, 21, 23, 25, 27, 30, ... of a 27-pair period, a half turn because the label repeats every 180 degrees); the other frames change only a few thousand pixels (palette dither and the strobe).
- Label steps in a turn: 54 frames are one turn at the intended 33.3 ms frame (1,800 ms = one turn at 33 1/3 rpm) and hold 24 label steps, spaced 2, 2, 2, 3 frames (2.25 frames, 75 ms at 33.3 ms). So 24 steps a turn, 15 degrees a step, 13.3 steps a second at full speed: the design numbers hold, nothing to STOP on. The GIF itself plays 11% fast (30 ms frames); the wall-clock speed is not matched, the step structure is (maintainer, 2026-12-13).
- The label is still between steps (a frame pair either changes the whole label or leaves it alone); panel A shows 12 steps (peaks every 4 or 5 frames, 4.5 on average), panel B 24.
- The strobe parity (one strobe change for every two label steps) could not be isolated from the GIF pixels (the strobe dots share the record with the label and the dither); it follows the design (strobe 12 a turn, label 24) and is a RED test on the code (`every strobe change falls on a label step`).

### TDD cycle evidence
| Task | Test files | Layer | Safety net | RED (seen failing, for the stated reason) | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| 5.68a | `frames.test.ts`, `useMotion.test.tsx`, `SceneView.test.tsx`, `scene.css.test.ts`, `TurntableContainer.scene.test.tsx` | Unit, hook, component, container | 83 passed in the five files | 8 in `frames.test.ts` (`DISC_STEPS_PER_TURN` and `discStep` undefined; `labelAngle(0.999)` was 359.64, not 345); `useMotion` 113 distinct angles in a turn, not 24; `SceneView` 270 writes in a turn, not 24; container angle 3.52 and 138.52 degrees, not a multiple of 15 | `DISC_STEPS_PER_TURN = 24`, `discStep`, `labelAngle` from the step; 52 files and 902 tests green in `features/turntable` | the step rows (0, 0.0416, 0.0417, 0.25, 0.999), 1,000 phases, 24,000 samples per turn, 5 turns of the rate, 5 bad phases | `strobeIndex` and `sheenIndex` read `discStep` too, so the three share one clock literally; the strobe and sheen constants are exported for the multiple pin |

Pins that were green from the start (characterisation, not new behaviour): `the rings never change` (`ringRadii` takes only the durations), `the disc rate is one constant` (a source scan with comments stripped: only `spin.ts` names `REVOLUTIONS_PER_SECOND`, twice, and no other file in `motion/` or `scene/` carries an rpm or turns-per-second literal), `scene.css.test.ts` `no transition or animation`, and the existing 'shows the final frame of a playing record with no loop and a still label' (reduced motion, angle 0). The existing `useMotion` row 'the label angle follows the phase' changed from `phase * 360` to `labelAngle(phase)` because its meaning changed.

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui vitest run src/features/turntable`: 52 files, 902 passed; the five touched files: 83 before, now 96 |
| Runtime harness | N/A: the app was not launched (the orchestrator runs the live check, 5.68q item 1, with A (S = 12) next to B (S = 24); they differ by one constant). The real engine path is covered by the `useMotion` test (fake scheduler, 16 ms frames) and the container test (the real `requestAnimationFrame` loop, as timers) |
| Rollback boundary | `a622ca7` reverts alone: `frames.ts` plus its tests; nothing else reads `DISC_STEPS_PER_TURN` yet (5.68e will read `discStep`) |

### Gates (on the tip `a622ca7`)
`pnpm -C ui test` (166 files, 2,897 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check`: all pass. No Rust changed, so no cargo gate.

### Size
`a622ca7`: 232 insertions and 9 deletions in six files (production code about 16 lines, the rest tests), against the planned ~130.

### Deviations and risks
1. The task text says 'a phase out of range or not a number reads as step 0, angle 0'. A phase that is not finite reads as step 0; a finite phase out of [0, 1) wraps like the strobe's existing `wrap` (1 gives step 0, -0.25 gives step 18, 270 degrees), so the label and the strobe never disagree about the step. Both are tested.
2. `STROBE_STEPS_PER_TURN` and `SHEEN_STEPS_PER_TURN` are now exported (the multiple pin needs them), and `strobeIndex` and `sheenIndex` read `discStep`: the values are the same for every phase (the strobe and sheen tests pass untouched), only the source of the step is shared.
3. Not in the task's file list: nothing. `motionEngine.ts` and `SceneView.tsx` are unchanged, as the task said.
4. The label step rate is a lower bound as the timing slack says (13.3 steps a second at full speed on the real rate; the GIF's own 14.8 a second at 30 ms frames is not matched).

## Slice 5j-5, second batch: 5.68b measured (the R2-D6 prototype, panel B2), 2026-12-13

Harness only, no code. Read-only references: `elepe-work/g3/round2/57-arm-lift.gif`, `57-frame.png`, `shadowproto.js`. The GIF was decoded with PIL; the numbers below are pixel measurements, not the design text.

### Measured from `57-arm-lift.gif` (1600 x 480, four panels of 380 at x = 16 + 396 k: today, B1, B2 = the floor, B3)
- 10 GIF frames, two identical cycles of 5; delays 920, 850, 920, 460, 390 ms (3,540 ms a cycle, which is the design's 'about 3.6 s' and two turns of 1,800 ms less capture jitter). The delays are the capture's own (a whole GIF frame is shared by the four panels, so a frame is split wherever any panel changes): the half-turn segments are 920 and 850 ms, and the last 850 ms segment is split 460 + 390 by panel B3.
- Panel `today` never changes; only the shadow differs between frames in B1, B2 and B3 (the arm and the platter are still, the capture has no spin).
- Panel B2 over one cycle: seated on frames 0 and 1 (920 + 850 = 1,770 ms), lifted on frames 2, 3 and 4 (920 + 460 + 390 = 1,770 ms), then seated again on frame 5. So the lift is NOT a blip: B2 holds the lifted shadow for one whole turn (1,770 of 1,800 ms) and sits seated for the other turn, in a 2-turn cycle. It rises in one frame (frame 1 to 2) and settles in one frame (frame 4 to 5): there is no intermediate offset.
- B1 (not the floor) alternates every half turn (S L S L L, 920 / 850 / 920 / 460 + 390 ms); B3 lifts for the last 390 ms only (a quarter of a turn).

### Disc step clock conversion (24 steps a turn, 75 ms a step at 33 1/3 rpm; 48 steps in the two-turn cycle)
- Cycle 0 to 47; B2 is seated on steps 0 to 23 and lifted on steps 24 to 47 (1,770 ms is 23.6 steps; a turn is exactly 24).
- `LIFT_STEPS` for 5.68g (the floor): the 24 contiguous steps 24 to 47 (a lift of at least one whole turn), starting on step 24, which is a label step boundary (the start of the second turn of the cycle); the settle is at the cycle wrap, step 0 (one step, no ramp). By the timing slack rule the lift may be a little longer (up to about 31 steps) and never shorter; at 24 of 48 steps it already fills half the cycle, so it cannot stretch much without the seated half shrinking below the prototype's 23 to 24.
- Not as the design text reads ('lifts 1 px, then settles'): that wording suggests a short lift; the GIF governs and shows a whole-turn lift. Reported to the orchestrator as a finding; design.md is not edited here.

### Direction and extent
- The prototype's lifted B2 frame is the shadow TRANSLATED by (1, 1) (the design's shortcut (b)), not stretched: against the sprite sheet at pose 16 the lifted frame differs from the seated one by 98 art pixels (863 screen pixels at 3x), 45 of them pixels where the shadow is GONE (the gap between the arm and its shadow) and 43 where it is added beyond offset 2 (the other 10 match neither, they fall where the ink clone and the page's own shade meet). Geometrically: the seated pose-16 shadow has 353 px (offsets 1 and 2); translated by (1, 1) it removes 177 and adds 173.
- The real frame therefore stretches outward: offsets (1, 1) to (3, 3), keeping the offset-1 band; at pose 16 the lifted shadow has 526 px, 173 more than B2 (no pixel removed); the offsets (1, 1) and (2, 2) of B2 become (1, 1), (2, 2) and (3, 3), as the design says.
- Pose of the capture: `__pose` 16 (the `shadowproto.js` default `F = window.__pose ?? 16`); the generator draws only the ink clone of the shadow inside the platter, the lift itself was set on the page (no script of its own).
- No STOP: the lift is a 1 px shadow shift along the cast direction and it repeats every two turns.

## Slice 5j-5, second batch: 5.68c measured (the R2-D12 prototype, panel A3), 2026-12-13

Harness only, no code. Read-only references: `elepe-work/g3/round2/70-needle-arm.gif`, `70-frame-up.png`, `69-needle-lift.gif`, `70-zoom-cut.png` and the generators `elepe-work/tools/needle-arm-proto.py` and `needle-lift-proto.py`. The generator's `frame()` was re-run on the repository's current `arm.png` and `arm-shadow.png` without writing any output, and its three panels match the GIF pixel for pixel (0 mismatching pixels at ticks 0 and 20), so every number below is the GIF's.

### Timeline (the generator's 83 ms tick; PIL stores 80 ms and merges equal frames, so the GIF's 53 frames expand to 62 ticks, 4,960 ms)
- Panels A, A2 and A3 change on exactly two ticks, 15 and 47 (checked by pixel difference between consecutive ticks, tolerance 60 on the summed channels, because every GIF frame has its own palette).
- Ticks 0 to 14: playing (seated). The Lift falls at t = 1.2 s, inside tick 14 (t = 1.167 s); tick 15 (t = 1.25 s) is the first one in the lifted look, ONE tick after the Lift. The arm and the 1 px shadow reach change together on that tick.
- Ticks 15 to 46: lifted (32 ticks, about 2.67 s): the spin-down's 0.9 s (ticks 15 to 25) with the look already up, then the 1.8 s hold (ticks 26 to 46).
- The Drop falls at t = 3.9 s, inside tick 46 (t = 3.833 s); tick 47 (t = 3.917 s) is the first seated one, ONE tick after the Drop. Ticks 47 to 61 (about 1.25 s) are playing again.
- Rise and settle are each ONE step for the 1 px lift, so the settle is NOT faster than the rise in A3: there is no intermediate state to be faster about. (In the rejected 2 px panel of `69-needle-lift.gif`, the rise is two steps on ticks 15 and 20, five ticks apart, and the settle two steps on ticks 47 and 50, three ticks apart: that is where 'faster than the rise' comes from; it does not apply to 1 px.) Floors for 5.68i, in ticks of 83 ms: the lifted look is up no later than one tick after the Lift starts and stays up for the whole spin-down and the hold, and it is seated no later than one tick after the Drop; both are single steps.
- Pose of the capture: `g = 16`, as in B2.

### The lifted arm of A3 (the shortcut) at pose 16
- The prototype cuts the sprite at 0.55 of its length: `far` = 100.42 px (the farthest arm pixel from the pivot (77, 22) of the sprite), cut at 55.23 px. The 294 of the 838 arm pixels beyond the cut move by exactly (-1, -1); the 544 before it do not move. The displacement is a STEP from 0 to 1 at 55.2 px from the pivot, at about sprite pixel (56, 73) on the tube (7 cells lie within 1 px of the cut): that is the jog and the broken outline of `70-zoom-cut.png`. The real displacement must grow smoothly from 0 to 1 instead (5.68d).
- 75 pixels the moved part vacates show bare background (the prototype draws the shadow from the UNMOVED silhouette, so a vacated pixel is arm-coloured nowhere and shadow nowhere): a second gap in the prototype, along the lower right of the moved part. The real shared shadow rule (the lifted frame subtracts only pixels both arms cover) puts shadow there.

### The shadow of A3 (a finding for the maintainer, the design is not edited here)
- In the generator, `sreach = reach if mode == 'shadow' else 2`: in panels A2 and A3 the shadow stays at reach 2, the SEATED B2 shadow (the arm moves and the shadow does not); only panel A (mode `shadow`) lifts the shadow to reach 3. So the GIF's A3 shows a lifted headshell over a seated shadow, with the 75-pixel gap above, not 'the R2-D6 lifted shadow plus the headshell end', which is what `design.md`, `tasks.md` and the spec say. The design text asks for the lifted shadow as well (`design.md` R2-D12, 'Shadow: ... the 1 px lifted frame ... reaching offset 3'; 'A, the shadow only' was rejected because the maintainer 'wants it plus a subtle arm movement'). The design and spec are at least the prototype (the floor): they add the lifted shadow and remove the gap, so implementing the design is not worse than A3. Reported to the orchestrator in case the maintainer meant the A3 panel literally (the lifted shadow would then be the maintainer's to confirm at the art gate).
- Extent of the lifted shadow at pose 16 (panel A, reach 3 = the design's frame, the same as R2-D6's): 526 px against 353 seated (173 added at offset 3, none removed), contiguous with the seated arm by construction.

### Against `70-frame-up.png`
Panel A3 at tick 20 (2.6 s, 'aguja arriba'): the headshell end is 1 px up and left of panel A's, the tube before the cut is where it was, and the shadow is the seated one. Panel A2 moves the whole arm and the pivot (rejected). No STOP condition: the displacement is 1 px toward the light at the headshell, no 2 px lift and no gradual rise of more than one step.

## Slice 5j-5, second batch: 5.68d done (the `lift` parameter of the tonearm geometry, R2-D12), 2026-12-13

Branch `feat/m1-device-21`. Strict TDD. Code commit: `5b7ea82` (`feat(art): the tonearm geometry draws the lifted arm from a lift parameter (R2-D12)`): `ui/scripts/art/tonearm.mjs` and `tonearm.geometry.test.ts` only. The `arm` sheet is not touched, so the commit is green without an art gate.

### What was built
- `armCells(degrees, lift = 0)`, `armCanvas(degrees, frame, lift = 0)` and `renderArm(degrees, frame, lift = 0)`; `lift` is 0 (seated) or 1 (lifted) and anything else throws a `RangeError` (the needle is two whole pixels, so there is no half lift). The cell cache keys on `degrees:lift`.
- `liftOffset(s)`: 0 up to `LIFT_FROM` = 5, then linear in `s`, and exactly 1 from `LIFT_TO` = the smallest `s` of the headshell (the back corner of the neck, `s` = 77.9) to the needle. In `armCells` a pixel P is looked up at `P + liftOffset(s(P + (1, 1))) * (1, 1)` before `sample`, so the outline rule, the shading and the half-tone run unchanged on the lifted shape; the needle's two pixels move by exactly (-1, -1).
- `poseFrame` also measures the 33 lifted groove frames. The frame does not grow: it is still `{ w: 94, h: 121, anchor: { x: 77, y: 22 } }` (the lifted headshell moves up and left inside the seated envelope).

### Deviations from the task text (for `design.md`, which is not edited here)
1. The ramp is `0` up to `s` = 5 and reaches 1 at `s` = 77.9, not 0 from `s` = 0 and 1 from `COLLAR[1]` = 79. Two facts force it: (a) the headshell is angled about 44 degrees to the arm's axis (`tubeAngle(79)` is 41.3 degrees plus the 3 degree offset), so its back corner lies at `s` = 77.9, 1.1 px before the collar's end; a ramp that reached 1 at 79 would lift the neck by 0.986 and break 'every headshell cell is the seated cell moved by exactly (-1, -1)'; (b) the pivot cap and the front of the yoke reach `s` = 3.3 and a pixel is moved by up to 1.42 along `s`, so a ramp that started at 0 would nudge them by 0.05 px and could flip a cell; starting at 5 keeps the pivot, the yoke, the stem and the counterweight exactly as drawn.
2. The displacement is evaluated at the pixel's lifted position, one pixel down and right (`s(P + (1, 1))`), not at the pixel itself: a pixel moved by `d` looks up the arm at `P + d (1, 1)`, and `d` is read where it will land so that every headshell pixel gets exactly 1.
3. `lift` accepts only 0 or 1 (the task said 0 seated, 1 lifted).

### TDD cycle evidence
| Task | Test file | Layer | Safety net | RED (seen failing, for the stated reason) | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| 5.68d | `ui/scripts/art/tonearm.geometry.test.ts` | Unit (pure geometry) | 504 passed before | 138 failed: `liftOffset` undefined and `armCells(d, 1)` the seated cells (the `lift` argument was ignored): the headshell offset, the needle, the tube drift, the `RangeError`, the cache and the 'differs at every groove pose' tests; then 105 after the pins that cannot be red | 609 passed; all gates green | every one of the 33 groove poses, `liftOffset` over s from -30 to 110, the shortcut at all 33 poses | JSDoc `@param degrees` added so that `tsc` reads the destructured frame |

Pins that were green from the start (they protect the lifted cells and say so): 'lift 0 is the seated arm, cell for cell, at every pose', the outline and the tube-and-collar-within-1-px tests (the lifted cells equalled the seated ones until `lift` existed), the tones and orphans and the frame-holds-it test. The two tests that prove the pins have teeth: the prototype's cut-and-shift at 55% (`cutAndShift`, a test helper) is REJECTED at all 33 groove poses by the outline rule (open edges, strays, pieces) AND by the tube test, and a mutation of `liftOffset` into a step at s = 55 failed 35 tests (the tube test at all 33 poses and the two `liftOffset` tests), which was reverted.

### Measurements of the tube test (why the thresholds are what they are)
The tube's offset from the seated tube is read across the tube in 13 raised-cosine windows (every 4 px of s from 16 to 64, 12 px either side) and must stay within `MISFIT_LIMIT` = 0.33 px of a straight line: the lifted tube stays within 0.22 px at every groove pose, the cut-and-shift leaves 0.46 px or more. Plain 8 px bins were tried first and rejected: their hard edges let cells enter and leave a bin, which made the smooth lift as noisy as the step.

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui exec vitest run scripts/art/tonearm.geometry.test.ts`: 609 passed, 4 skipped (613) |
| Runtime harness | N/A: pure geometry, no process or UI boundary; the sheets are not changed in this commit |
| Rollback boundary | `5b7ea82` reverts alone: `tonearm.mjs` and its test; nothing reads `lift` yet (5.68e does) |

### Gates (on the tip `5b7ea82`)
`pnpm -C ui test` (3,203 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check`: all pass. No Rust changed.

### Size
`5b7ea82`: 339 insertions and 15 deletions in two files (production code about 60 lines, the rest tests), against the planned ~250.

## Slice 5j-5, second batch: 5.68e at the ART GATE (the lifted `arm` and `arm-shadow` frames), 2026-12-13

RED+GREEN done on the generators and their tests; `art:gen` run; previews written; STOPPED for the maintainer's approval. Nothing of 5.68e is committed: no sheet PNG, no `review.json`, no manifest or sprite, and `art:approve` and `art:build` were NOT run (`art:build` would delete the stale `arm` and `arm-shadow` sprites and turn typecheck and the UI tests red for nothing; the task's own order puts it after the approval). 5.68e stays unticked.

### What was built (uncommitted)
- `arm.mjs`: 71 frames, the 38 poses and then frame 38 + k = `renderArm(groove pose k, frame, 1)` for k = 0 to 32; exports `POSE_FRAMES` (38) and `LIFTED_FRAMES` (33). The frame and the anchor are the pose frame's, unchanged: 94 x 121, anchor (77, 22).
- `arm-shadow.mjs`: 71 frames in a 97 x 124 cell (`OVERHANG` 3); frames 0 to 37 are the B2 frames (offsets 1 and 2), pixel for pixel as before; frame 38 + k is the seated silhouette of groove pose k swept by `LIFT_OFFSETS` [1, 2, 3] minus ONLY the pixels that the seated arm and the lifted arm both cover. `fromArm` reads the 71-frame arm image.
- ONE shared lifted frame passes BOTH contiguity tests at all 33 groove poses (against the seated arm for R2-D6 and against the lifted arm for R2-D12), so the second 33-frame set (71 to 103) of the design is NOT needed and the sheet stays at 71 frames. The test: every arm pixel's offset 1, 2 and 3 neighbours are arm or shadow, the arm and its shadow are as connected as the arm alone, and every shadow pixel touches the arm or a shadow pixel that does.
- Tests: `arm.test.ts` (71 frames, the 38-frame prefix pinned to the approved SHA-256, frame 38 + k is the geometry's lifted render, the base pixels and the pivot unchanged, the headshell and the needle exactly (-1, -1), no body pixel touches a clear one, the same piece count, differs from the seated frame), `arm-shadow.test.ts` (the cell is the arm's plus 3 and the anchor is the arm's, the 96 x 123 prefix pinned to the approved SHA-256 with column 96 and row 123 clear, 71 frames, the shared rule, 'never a translated copy of its B2 frame' (it holds every B2 pixel and adds only offset-3 pixels and vacated pixels), no background between the arm and the shadow for each of the two arms, shade only and none under both arms, solid, the corner clear, derived from the arm). `frames.test.ts` (71 frames in both sheets), `sprites.test.ts` and `shadowClip.test.ts` (97 x 124, 71 frames, every pixel of every frame of the sheet, the lifted ones too, drawn by exactly one of the two clips) and `design/art/README.md`.
- `mockup.mjs` and `mockup.test.ts` needed no change: they read the sheet's own frame and anchor, and pass once `art:gen` has run.

### New hashes (pinned only after the approval, as the task says)
| Sheet | Frames | Cell | Pixel hash (SHA-256) |
|---|---|---|---|
| `arm` | 71 | 94 x 121 | `e074ae951853e4b6fc0827f22721946bf36e99d5b0a0bda9476b0bb09fc48573` |
| `arm-shadow` | 71 | 97 x 124 | `8fb9514f4def8ac8b05034af616ceda280290b8ae199216639ed3b8cb9474c1d` |

The old pins (`54a4bb92...` and `94e23be3...`) stay in `itIsASheet` until then; the two `is reproducible ... (pinned SHA-256)` tests are RED on purpose. The old pins are also the pins of the 38-frame prefixes, which are green: the 38 approved poses and their B2 shadows did not change by a pixel.

### Previews (under `C:\Users\Arnia\.claude\projects\C--elepe\elepe-work\g3\round2\`, groove pose 16 unless said, the prototypes' clean base `46-now.png`)
- `71-lift-strip.png`: groove poses 0, 8, 16, 24 and 32 at 3x, four rows: seated arm + B2 shadow, seated arm + lifted shadow (R2-D6 float), lifted arm + lifted shadow (R2-D12 needle up), and the arm alone with the pixels only the seated arm has in red and only the lifted arm has in blue.
- `71-zoom-tube-headshell.png`: three columns (seated, the prototype's A3 cut-and-shift rebuilt by its own generator, the real lifted arm), the tube at the prototype's cut at 12x and the headshell at 9x, in the style of `70-zoom-cut.png`.
- `71-in-context.png`: four panels at 3x like `70-frame-up.png`: the A3 prototype panel (rebuilt from `needle-arm-proto.py`, 0 differing pixels against `70-frame-up.png` panel 3), the real needle-up look (lifted arm + lifted shadow), the real R2-D6 float (seated arm + lifted shadow) and the seated playing look. The shadow tone switch is at r = 62.5 as in the prototypes, not the scene's 68.5, so that only the frames differ.
- Honest differences against A3: the real shadow is lifted (offsets 1 to 3) and A3's is not (see the 5.68c finding), and the real tube bends smoothly with no jog at 55% of its length.

### Files pending the approval (all uncommitted)
`design/art/generated/arm.png`, `design/art/generated/arm-shadow.png`, `ui/scripts/art/sheets/arm.mjs`, `arm.test.ts`, `arm-shadow.mjs`, `arm-shadow.test.ts`, `ui/src/features/turntable/motion/frames.test.ts`, `sprites.test.ts`, `ui/src/features/turntable/scene/shadowClip.test.ts` and `design/art/README.md`; after the approval also `design/art/review.json`, `ui/src/assets/sprites/arm.png`, `arm-shadow.png` and `manifest.json` (from `art:approve arm`, `art:approve arm-shadow` and `art:build`), and the two hash pins.

### State of the tree (expected red until the approval)
`pnpm -C ui test`: 6 failures, all because the approval is pending: `check.test.ts` (art:check), the two `is reproducible (pinned SHA-256)` pins, `sprites.test.ts` (the manifest still says 38 frames) and the two new `shadowClip.test.ts` tests (the manifest cell is still 96 x 123). With the manifest edited by hand to 71 frames and 97 x 124 (and then restored) the `sprites` and `shadowClip` tests passed, so they go green by `art:build` alone. `lint` and `typecheck` pass; `art:check` fails with 'sprites/arm.png is integrated without a matching approval' and 'manifest.json is out of date', as it must.

### Size
About 444 authored changed lines (369 insertions and 75 deletions, PNGs excluded), about 80% tests, against the planned ~430.

## Slice 5j-5, 5.68e addendum: the maintainer's decision at the art gate, "A3 faithful" (2026-12-13)

Decided at the gate after the first previews (`72-gate-compare.png` and `72-gate-zoom.png`, panel 3, generator `elepe-work/tools/needle-gate-compare.py`, its `faith` set): the needle-up look keeps the shadow ON THE GROUND, as the approved A3 prototype does. This SUPERSEDES the 5.68e text above wherever it says that one shared lifted shadow frame serves both looks, that `arm-shadow` has 71 frames and the hash table of that section. It also amends `design.md` R2-D12 ("Shadow: ... the 1 px lifted frame ... reaching offset 3" and "Shadow frame rule"), which is NOT edited here; `design.md` must absorb it.

### The rules
- Needle up (R2-D12): the LIFTED arm over a GROUND shadow, which is the SEATED arm's silhouette swept by offsets 0, 1 and 2 minus the LIFTED arm's pixels. No gap between the arm and its shadow; near the pivot it equals today's B2; at the headshell the only separation is the arm's own 1 px rise (offset 0 fills the pixels the headshell leaves). It never extends beyond offset 2 (the 2 px look was rejected as too thick); a test guards it.
- Playing float (R2-D6), unchanged: the SEATED arm over the stretched shadow, the seated silhouette swept by 1 to 3 minus the seated arm's pixels.
- The two shadows are separate sets (the design's planned fallback of a second set of 33 frames).

### Frame layout (for 5.68g to address)
| Sheet | Frames | Layout |
|---|---|---|
| `arm` | 71 | 0 to 37 the poses; 38 + k the LIFTED arm of groove pose k (k = 0 to 32) |
| `arm-shadow` | 104 | 0 to 37 the B2 shadow of each pose (under the seated arm); 38 + k the FLOAT of groove pose k (under the seated arm, R2-D6); 71 + k the NEEDLE-UP ground shadow of groove pose k (under the lifted arm, R2-D12) |

Addressing rule: the arm frame is `pose`, or `38 + pose` when lifted; the shadow frame is `pose`, or `38 + pose` for the float, or `71 + pose` when the arm is lifted (needle up); any non-groove pose has only its own frame. The arm and arm-shadow counts therefore DIFFER (71 and 104): the pin 'arm-shadow has as many frames as arm' is gone, `LIFTED_FIRST` (38) stays shared and 5.68g needs a second constant, `UP_FIRST` (71, in `arm-shadow.mjs` as `UP_FIRST`, with `FLOAT_FIRST` 38 and `FRAME_COUNT` 104). The cell stays 97 x 124 on the arm's anchor: only the float reaches offset 3; the other frames never reach the third extra column or row (tested).

### What changed in the generators and tests (uncommitted)
`arm-shadow.mjs` (`FLOAT_OFFSETS` [1, 2, 3], `UP_OFFSETS` [0, 1, 2], `FLOAT_FIRST`, `UP_FIRST`, `FRAME_COUNT`; `fromArm` builds the three kinds), `arm-shadow.test.ts` (the float equals its rule and is never a translated copy of B2; the needle-up frame equals its rule, fills every pixel the lifted arm vacates and holds none under it; the contiguity test against the LIFTED arm, offsets 1 and 2, with connectivity and 'every shadow pixel touches the arm'; the anti-thickness guard: every needle-up pixel is 0, 1 or 2 px down and right of a seated pixel and none lies in the third extra column or row; shade only; solid; derived from the arm), `frames.test.ts` and `sprites.test.ts` (104), `design/art/README.md`. `arm.mjs` and `arm.test.ts` did not change.

### New hashes (pinned only after the approval)
| Sheet | Frames | Cell | Pixel hash (SHA-256) |
|---|---|---|---|
| `arm` | 71 | 94 x 121 | `e074ae951853e4b6fc0827f22721946bf36e99d5b0a0bda9476b0bb09fc48573` (unchanged) |
| `arm-shadow` | 104 | 97 x 124 | `267640fe1085200d0a046dd0feaf37b1efaf7e7550c6932e5b83778f52abeae1` |

### Previews (round2, groove pose 16, same clean base as the prototypes; `71-*` are superseded)
`73-in-context.png` (A3 prototype | real needle up: lifted arm + ground shadow | R2-D6 float | seated), `73-zoom-tube-headshell.png` (seated | A3 cut | real needle up; the tube at the cut and the headshell, both 12x) and `73-lift-strip.png` (poses 0, 8, 16, 24 and 32 at 3x, four rows including the arm-only diff).

State of the tree: as before, 6 expected failures until the approval (`check.test.ts`, the two hash pins, `sprites.test.ts` and the two new `shadowClip.test.ts` tests); `lint` and `typecheck` pass. `art:approve` and `art:build` were not run and 5.68e is not committed or ticked.

## Slice 5j-5, 5.68e done (approved and committed), 2026-12-13

The maintainer approved the regenerated `arm` (71 frames) and `arm-shadow` (104 frames) on 2026-12-13 after `73-in-context.png`, `73-zoom-tube-headshell.png` and `73-lift-strip.png`. `art:approve arm` (`e074ae951853`), `art:approve arm-shadow` (`267640fe1085`) and `art:build` (20 approved, 0 pending, 0 stale) were run; the two `itIsASheet` hash pins were updated (the 38-frame prefix pins stay on the old approved hashes). Frame layout and addressing are those of the addendum above.

Besides the files listed there, `SceneView.test.tsx` pinned the old shadow cell (96 x 123); it now says 97 x 124 (the scene reads the manifest, so no production code changed).

### Gates (on the code commit)
`pnpm -C ui test` (166 files, 3,220 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check`: all pass. No Rust changed.

### Size
5.68e code commit: 430 insertions and 86 deletions authored (PNGs, `review.json` and `manifest.json` excluded), about 80% tests, against the planned ~430.

## Slice 5j-5b: 5.68f to 5.68i done (the behaviour of R2-D6 and R2-D12), 2026-12-13

Branch `feat/m1-device-22` (base `feat/m1-device-21`). Strict TDD, UI only, no Rust, no art (the approved `arm` 71 frames and `arm-shadow` 104 frames are read, never regenerated). Commits, in order:

| Task | Commit | Subject |
|---|---|---|
| 5.68f | `bea1b9f` | `feat(motion): the platter counts the parity of its whole turns (R2-D6)` |
| 5.68g | `4a008ab` | `feat(motion): the lift rule and the frame addressing of the lifted sheets (R2-D6, R2-D12)` |
| 5.68h | `33d2635` | `feat(motion): the engine floats the arm's shadow and the scene draws it (R2-D6)` |
| 5.68i | `6887390` | `feat(motion): the needle up shows the lifted arm over its ground shadow (R2-D12)` |
| 5.68h follow-up | `f066975` | `fix(motion): a shadow lift that a sequence cut short is not rejoined part-way (R2-D6)` |

### What was built
- `spin.ts`: `Spin.turn` (0 or 1), the parity of the whole turns; `stepSpin` keeps the unwrapped total, `phase = total % 1`, `turn = (turn + floor(total)) % 2` (a long frame counts every turn). The engine's start and reduced-motion reset are `{ speed: 0, phase: 0, turn: 0 }`.
- `frames.ts`: `LIFTED_FIRST` (38), `UP_FIRST` (71), `SHADOW_CYCLE_STEPS` (48), `LIFT_STEPS` (24 to 47, the 5.68b table), `shadowLifted(turn, step)`, `shadowLiftStarts(turn, step)` (the first step of a lift only), `hasLiftedFrame(pose)` (grooves 0 to 32), `armFrame(arm)` and `shadowFrame(arm, floatLift = false)`; `ArmTuple.lifted`; `armTuple("needle_up")` is lifted at every groove pose (always, since `groovePose` is 0 to 32).
- Frame rule, as built (A3 faithful): arm frame is `pose`, or `38 + pose` when lifted at a groove pose; shadow frame is `pose`, or `71 + pose` when the arm is lifted (needle up), or `38 + pose` for the float over the seated arm; a pose with no lifted frame (33 to 37) answers its own frame whatever is asked. A lifted arm with the float asked gives the needle-up frame (71 + pose), never 38 + pose: they never stack.
- `motionEngine.ts`: `MotionFrame.shadowLift`, true only while `phase === "playing"`, no sequence, nothing held, not reduced, `spin.speed > 0`, on a lifted step of the cycle; a lift begins only on its first step and runs to the end of its turn (`floating`, `lastStep`), so a lift that a sequence cut short (a load, a drop, a lift and drop in the same turn) is skipped and the next one starts whole.
- `SceneView.tsx`: the arm layer writes `armFrame(arm)`, the shade and ink shadow layers write `shadowFrame(arm, frame.shadowLift)`; only `--frame` changes, nothing is translated.
- `transitions.ts`: `NEEDLE_LOOK_TICKS = 1`, `liftFrames(pose, rise = true)` (lever and light on step 0, the look on step 1 and after), `settleFrames(pose, fromLifted = false)` (a Drop from the needle up: look still up on step 0, seated on step 1, lever down on step 2; an arrival by a swing starts seated), and `armPath`: a lifted arm that has to travel gets one seated lever-up step on its own pose before the first swing pose, then swings seated. Reduced motion needs no code: `sequenceFor(..., true)` and the engine's reduced path already give the final frame, which is now lifted for `needle_up`.

### Measured floors used (from 5.68b and 5.68c, the GIFs govern)
- Float: lifted on steps 24 to 47 of 48 (one whole turn every two turns), one step to rise and one to settle.
- Needle up: the look is up one tick (83 ms) after the Lift and seated one tick after the Drop, in one step each way; the step is the sequence tick (`FRAME_MS`, 12 a second), so each step is held at least a tick. The rise lands at 83 ms, well inside the 0.9 s spin-down.

### TDD cycle evidence
| Task | Test files | RED (seen failing, for the stated reason) | GREEN | Pins (green from the start, say so) | REFACTOR |
|---|---|---|---|---|---|
| 5.68f | `spin.test.ts` | 8 failed: `turn` was `undefined` (parity, long frame, frame-rate independence, ramp, stopped keeps turn, slowing counts, range) | 18 passed | the ten existing spin tests, now with `turn: 0` in their inputs | none needed |
| 5.68g | `frames.test.ts` | 21 failed: `LIFT_STEPS`, `shadowLifted`, `armFrame`, `LIFTED_FIRST`, `UP_FIRST` undefined and `armTuple` had no `lifted` | 47 passed; typecheck then needed `lifted: false` in the literals of `transitions` and its tests | the sheet-layout tests | none needed |
| 5.68h | `useMotion.test.tsx`, `SceneView.test.tsx`, `TurntableContainer.scene.test.tsx` | engine: 9 failed (`shadowLift` undefined); scene: 2 failed (the lifted frame was not written; the lift wrote nothing); container: red with the GREEN reverted, `Set{16}` against `Set{16, 54}` | 32 + 31 + 9 passed | the arm layer never takes a lifted index, a pose with no float frame draws its own, no translation of the shadow (all green from the start: the scene only added a frame argument) | the engine's guard is one expression with a comment |
| 5.68i | `frames.test.ts`, `transitions.test.ts`, `useMotion.test.tsx`, `SceneView.test.tsx`, `TurntableContainer.scene.test.tsx` | transitions: 13 failed (no look in a lift or a drop, no settle before the swing, `NEEDLE_LOOK_TICKS` undefined, `armTuple("needle_up")` seated); frames: 3 failed; scene and container: 4 failed on the old needle-up expectations | all 976 turntable tests passed | the engine tests of the look (the engine reads the sequences, so they were green once `transitions.ts` was); proven to have teeth by two mutations (the look on step 0 failed 6, no settle before the swing failed 7) | `leverUpAt` replaced the old `liftedAt` name, which meant the lever and not the look |
| 5.68h follow-up | `useMotion.test.tsx`, `frames.test.ts` | 1 failed: the float came back at the step the sequences ended (31 of 48), part-way into its lift, `31 > 31` | 976 passed | `shadowLiftStarts` pin | none |

Mutation checks of the engine guard (5.68h): without `phase === "playing"`, `sequence === null`, `held === null` or `speed > 0` exactly the matching test fails; without `!this.reduced` nothing fails, because the engine already resets the spin to 0 under reduced motion and the `speed > 0` guard covers it (kept as the explicit rule, no test can reach it).

### Work Unit Evidence
| Evidence | Value |
|---|---|
| Focused test command and result | `pnpm -C ui exec vitest run src/features/turntable`: 52 files, 976 passed |
| Runtime harness | N/A for the OS: no process boundary; the scene tests run the real `TurntableContainer`, `SceneView` and `MotionEngine` with a hand-driven clock (`performance.now` and `requestAnimationFrame` replaced), through two turns of the platter and a Lift and a Drop. The live check (5.68t items 2 and 4) is the orchestrator's |
| Rollback boundary | the four code commits revert in reverse order: `f066975`, `6887390`, `33d2635`, `4a008ab`, `bea1b9f`; each is green alone. Nothing outside `ui/src/features/turntable` changed |

### Gates (on the tip `f066975`)
`pnpm -C ui test` (166 files, 3,292 passed, 4 skipped), `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check`: all pass. `git diff --stat feat/m1-device-21..HEAD -- src-tauri crates` is empty, so no Rust gate.

### Size
Net 1,289 insertions and 88 deletions in 11 files against `77a05f4` (1,377 authored lines; 1,461 summed over the five commits), against the planned ~720 by subtask and the 1,080 to 1,440 at history rates; about 90% tests, about 150 lines of production code. No PNGs, `review.json` or manifest touched.

### Deviations from the task text and the design (for `design.md` and `tasks.md`, which are not edited here)
1. 5.68g's text predates the A3 faithful amendment: it says a lifted arm or the float give shadow frame `38 + pose` and that they "give one lifted shadow frame". As built, per the approved sheets: lifted arm is `71 + pose`, the float over the seated arm is `38 + pose`, and both asked together answer `71 + pose` (the float is ignored under a lifted arm). `UP_FIRST` (71) is the second constant the addendum asked for.
2. `liftFrames(pose, rise = true)` and `settleFrames(pose, fromLifted = false)` take the look as a parameter, so an in-place lift or settle shows the look only where the arm is lifted there; after a swing the settle starts seated. The tasks named the functions without parameters.
3. A shadow lift is never joined part-way (`f066975`): the engine starts one only on its first step. It follows from "never shorter than the prototype" and "starts on a step boundary", which a lift that reappears at the end of a load or a drop would break (found while writing the container test: 4 frames after the load ended, a lift that had begun inside the load appeared with 66 of its 112 frames left). It is a floor-keeping rule, not a product choice.
4. A lifted arm that is asked to swing, change side or eject gets one extra tick (the seated lever-up step on its own pose) before its first swing pose, so those sequences are one step longer than before.
5. `design.md` 5.68g/R2-D12 words "the look is false everywhere until 5.68i sets it" are now historical: `armTuple("needle_up")` is lifted at every groove pose.

### What the orchestrator should look at in the live check (5.68t items 2 and 4; not run here)
- Float (item 2): with a side playing the shadow lifts for one whole turn (about 1.8 s) every two turns (about 3.6 s), rises and settles in one step, and the arm never moves; no lift on a still platter, cued, in runout, with the needle up, during a load, flip or disc change, or under reduced motion; compare `57-arm-lift.gif` panel B2. The first lift after a load or a drop comes at the next lift turn, not part-way into one.
- Needle up (item 4): on Lift the lever and light change first and the headshell end and the ground shadow change one tick (83 ms) later, during the spin-down, with no step in the tube; on Drop the look settles one tick later and the lever last; a Lift followed by an eject, a side change or a swing settles the arm first, then swings it seated; the arm and shadow are seated in runout and when cued; compare `70-needle-arm.gif` panel A3, `73-in-context.png` and `73-zoom-tube-headshell.png`.
- Timings are floors; the build sits exactly on them (one tick, one turn), so nothing is longer than +30%.

## 5j-5b live check (5.68t items (2) and (4)), 2026-12-13

- Maintainer, in the running app (`pnpm dev`, 3x): the R2-D6 float while playing and the R2-D12 needle-up look on Lift and Drop, compared with `57-arm-lift.gif` (B2) and `70-needle-arm.gif` (A3). Verdict: approved ("Todo bien, perfecto, apruebo").
- Orchestrator, second review over CDP, sampling the layer `--frame` values every 150 ms while playing at groove pose 1: the shadow showed B2 frame 1 for about 1.8 s, then float frame 39 (38 + 1) for about 1.7 s, then frame 1 again; the arm stayed on frame 1 throughout. On Lift, the arm showed lifted frame 39 over the ground shadow 72 (71 + 1); the float frame never appeared under the lifted arm.
- Items (2) and (4) pass. 5.68t stays open until item (3) (R2-D8, PR 5j-5c) passes.

## 5j-5d R2-D13 label palette, tasks 5.71a to 5.71f (apply), 2026-12-13

Branch `feat/m1-device-23` (base `feat/m1-device-22`), strict TDD. 5.71g (live check) and 5.71h (docs) are not done here. Three code commits: `f32b3df` (5.71a), `f6430c3` (5.71b and 5.71c), `392d83f` (5.71d and 5.71e).

- 5.71a pins (green from the start): today's palette of a uniform chromatic cover (`RED` `[200, 40, 30]`, 100 x 100) is `{ colors: ["#c8281e", "#7c0000"], monochrome: true }` and of a uniform grey cover (`[128, 128, 128]`) is `{ colors: ["#808080", "#3d3d3d"], monochrome: true }` (a uniform cover has nothing to contrast with, so both are mono); both stay green after the change. The pin 'every real-cover fixture is 64 x 64 RGBA: 16,384 bytes' (green from the start); `git check-attr binary` says `binary: set` and `git cat-file -s` of the staged blob is 16,384; the six fixtures are byte for byte (`cmp`) the prototype's `labels/raw/<id>.rgba`. `*.rgba binary` added to `.gitattributes`; `// @vitest-environment node` and the `cover(id)` reader added to `palette.test.ts`.
- 5.71b RED, seen against the median cut (`palette.ts` only exported `toLab` and `distance`, no behaviour change): FAIL 'a vivid accent of about 15 % over a neutral grey field is colour 1' (today `#969696 #c8281e`: the grey field leads, the dominant is picked by the tie-break of `heaviest`, not by salience) and FAIL 'at most three colours, and every pair at least 0.12 apart in OKLab' (today `#ded8bc #1e3cbe #c8281e`: `merge` blends the yellow and the light grey into one cream, so the shown colour is not any of the five areas). PINS (already green against the median cut, kept and marked): 'colour 2 is the candidate with the largest lightness contrast, not the second most salient' (uniform areas give the right order even with equal-weight boxes), 'the larger area leads when two colours have the same chroma' (uniform areas again), 'palette.ts uses no Math.random, no Date and no performance.now', 'a contrast that covers 4 % of the points is kept and a contrast that covers 2 % is not' (today's 2 % floor already drops the 1.95 % patch and keeps the 3.9 % one; the 3 % floor keeps the same two outcomes), and the updated 'picks up a small accent against a large field'. Preconditions of the colour 2 test are asserted with `toLab` and `distance`. The accent test's patch is `x >= 72 && y >= 72` on 100 x 100 (aligned with the 4 x 4 sampling blocks): 7.84 % of the points, asserted at least 5 % from the test's own pixels; its two assertions are unchanged. No other test needed an update: 'returns the dominant colour first...', 'weights colours by the area they cover', 'keeps at most three colours...', 'returns colours as lowercase #rrggbb' and 'handles images that are not square...' pass as they are.
- 5.71c GREEN: `medianCut`, `merge`, `heaviest`, `range`, `Swatch`, `BOXES` and `MERGE_DISTANCE` replaced by `CLUSTERS = 10`, `INIT_STOP = 0.02`, `ITERATIONS = 15`, `MIN_SHARE = 0.03`, `SALIENCE_BASE = 0.25`, `SALIENCE_CHROMA = 0.08`, `seedCentres`, `cluster`, `salience` and the selection in `extractPalette`; a cluster was shown by its centre through the `shown` seam. `pnpm -C ui exec vitest run src/features/turntable/label`: 4 files, 48 tests green. Lint and typecheck green.
- 5.71d RED, after 5.71c: the six real covers gave the prototype's selection and order but the centres instead of the faces: BALLIN `#a44a5a #d0cdc2 #ac9e92` (expected `#aa485b ...`), 1000mg `#3ab3e6 #232d8b #4279d8`, LOS FLAVORZ `#e75f59 #553b3c #994035`, Underwater `#081c1d #69a39e #1f4b49` and the named BALLIN shortcut test FAIL (5 failed). PINS already green at that point: TRES CREUS `#f2f3ee #020d15` and Please Behave Radio Vol.1 `#ffffff #000000` (near-grey clusters are shown by their centre, as the design says).
- 5.71e GREEN: `shown(cluster)` is item 4 (`FACE_CHROMA = 0.04`, `FACE_MEMBERS = 4`, `FACE_LIGHTNESS = 0.5`; the sort comparator keeps the prototype's order of terms, `chroma(p) + p[0] * W - chroma(q) - q[0] * W`, so ties break identically). The six exact results (no tolerance, `toEqual` on `{ colors, monochrome: false }`): BALLIN DE VERDAD `#aa485b #d0cdc2 #ac9e92`; 1000mg `#2ab9ed #2c2d9e #4378e5`; LOS FLAVORZ `#f3605a #553b3c #a94036`; Underwater `#081c1d #71aba5 #20514f`; TRES CREUS `#f2f3ee #020d15`; Please Behave Radio Vol.1 `#ffffff #000000`. Extra check outside the suite: all 30 shelf covers of `labels/raw` give exactly the hexes of `compare3-0.5.json` (0 differ).
- 5.71f gates: `pnpm -C ui test` 166 files, 3,308 passed and 4 skipped; `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check` and `font:check` green; `git diff --stat -- src-tauri crates` empty (no Rust gates). Authored lines (`git diff --shortstat feat/m1-device-22..HEAD -- . ':!openspec' ':!*.rgba'`, before this docs commit): 3 files changed, 276 insertions and 80 deletions, 356 in all (plan about 300 to 350; the PR limit is 2,000).
- Note for 5.71g: `extractPalette` takes about 10 ms warm per cover in Node on this machine (about 26 ms per cover on a cold run, file read included), over the 5 ms guide of the design; it is not a CI gate, and the webview time is measured at the live check. The exactness rule (`Math.hypot` distances, point-order sums) leaves little room to speed it up without risking the hexes.
- Deviations: none from the design. The accent patch of 'picks up a small accent against a large field' is `x >= 72` (block aligned) instead of the `x > 72` of the example, to make its share exact.
- 5.71i Bit-exact Pillow BILINEAR input (commit `471544e`, strict TDD, RED then GREEN in one commit). RED: `resample.test.ts` failed because `resample.ts` did not exist. GREEN: `ui/src/features/turntable/label/resample.ts` is a port of Pillow's `Resample.c` (`precompute_coeffs`, `normalize_coeffs_8bpc`, the 8 bits per channel horizontal then vertical passes): scale = in / out, filterscale = max(scale, 1), support = filterscale, `ss = 1 / filterscale` multiplied (not divided), weights divided by their sum, coefficient = `trunc(0.5 + k * 2^22)` (`trunc(-0.5 + k * 2^22)` for k < 0), accumulator from `1 << 21`, `floor(sum / 2^22)` clamped to uint8, a pass with equal sizes skipped (a 64 x 64 input comes back as a copy). It matched the Pillow fixtures on the first run, so none of the documented alternatives (divide instead of multiply by `ss`, floor instead of trunc) was needed. RGBA channels are resampled independently with the same coefficients; for an opaque cover Pillow's RGBa premultiply is the identity (a translucent image is not alpha-weighted, a fully transparent one stays transparent). `coverPalette.ts`: `CoverDom.createContext(width, height)`; `loadCoverPixels` draws the image whole at its `naturalWidth` x `naturalHeight` (rejects a zero size), reads it with `getImageData` and resamples to `READ_SIZE` 64; the tests' fake DOM now draws at natural size and returns a read of that size (none deleted; two added: natural-size read with the 64 x 64 result, and the zero-size rejection). Fixtures: `label/fixtures/resample-300-to-64.rgba` and `resample-300x200-to-64.rgba` (16,384 bytes each), made with Pillow 12.3.0 by `label/fixtures/make_resample_fixture.py` (committed next to them, not imported, so never in the bundle; the pattern, an LCG with gradients, alpha 255, is defined there and identically in the test). Offline check outside the suite (not committed): the 30 covers of `labels/covers/*.jpg` decoded by PIL to RGBA at 300 x 300 and run through `resample.ts` equal `labels/raw/<albumId>.rgba` byte for byte, 30 of 30 (0 differ). Gates: `pnpm -C ui test` 167 files, 3,315 passed and 4 skipped; `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check`, `font:check` green; `git diff --stat -- src-tauri crates` empty. Authored lines (`git diff --shortstat HEAD~1..HEAD -- . ':!openspec' ':!*.rgba'`): 314 insertions and 26 deletions, 340 in all (plan about 80 in the task and 150 to 200 in the design): `resample.ts` 112 (with its doc comments), `resample.test.ts` 86, the generator 51, `coverPalette.ts` +17 -11, `coverPalette.test.ts` +48 -15. Deviations: none from the design except the fixture names (`resample-300-to-64.rgba` as the task says, plus a non-square `resample-300x200-to-64.rgba`) and the size over the estimate (comments and the second fixture case).

### 5.71g and 5.71h, the R2-D13 live check and docs (2026-12-13)

- 5.71g first live run (before 5.71i): 16 of the 30 shelf covers gave live palettes different from `compare3-0.5.json` (good kid's colour 1 grey-green instead of blue, BALLIN's rose `#a13e51` for `#aa485b`, Porque Puedo and Only Built 4 Cuban Linx third colours near black or maroon); sheet `elepe-work/g3/round2/79-label-colors-live.png`. Cause: the canvas `drawImage` 300 to 64 downscale (mean 3.6/255 per channel off Pillow's on 1000mg); the WebView2 natural-size decode equals Pillow's byte for byte (3 covers, max 0). The maintainer chose the Pillow-exact resample, task 5.71i.
- 5.71g second live run (after 5.71i, `pnpm dev` with CDP, `loadCoverPixels` plus `extractPalette` run in the webview over `shelf_list`): 0 of 30 covers differ from `compare3-0.5.json` (exact hexes). Cover read at most 13.9 ms; extraction median 11.1 ms, max 21.7 ms per cover (once per album, cached).
- Maintainer verdict on the real labels in the app (2026-12-13): "Todo bien, aprobado."
- 5.71h: this entry; 5.71g, 5.71h and 5.71 ticked in `tasks.md`.

## Slice 5j-5c (PR 5j-5c, `feat/m1-device-24`), 5.68k measured (the R2-D8 prototype), 2026-12-13

Maintainer answers to the questions of 5.68, given 2026-12-13 and recorded as ANSWERED, not defaulted:

- Q1 (where the shadow under the lifted record comes from): the shadow is pre-drawn in the regenerated `flip` sheet (one solid `ink` ellipse per body width 100 %, 70 %, 35 % and the edge) and moved down by whole art pixels at run time (the Recommended option; 5.68l as written).
- Q2 (does the squashed record carry the `sheen` overlay): NO overlay; only the `record` canvas squashes, its baked wedges with it. Condition from the task: if the pixel comparison of 5.68k with `58-frame.png` shows a visible difference, apply STOPs and reports it with images. IT DOES (see "Q2 comparison"), so 5.68l is NOT started; the maintainer confirms or changes Q2 first.

Read: `58-flip.gif`, `58-frame0.png`, `58-frame.png`, `46-now.png` (the base screenshot the generator squashes) and `flip-proto.py` (all read-only).

### The GIF against the generator

- The GIF has 13 frames of 1220 x 480 (the left panel, "today", is not part of R2-D8): delays 830, 80 x 6, 160 x 4, 80, 830 ms. Pillow merged identical neighbours and the GIF stores centiseconds, so the 83 ms tick plays as 80 ms. Read on the right panel's own timeline the GIF IS the generator's 35-tick timeline (35 x 83 ms = 2.9 s): the GIF and the generator agree, no step is missing or extra, and the order is the design's.
- The flip itself is 15 ticks: lift 1 (shadow 1) 1 tick, lift 2 (shadow 2) 1 tick, 70 % 2, 35 % 2, edge 2, other side 35 % 2, 70 % 2, 100 % lifted 2 for 2 ticks, lift 1 for 1 tick; then the rest. 15 x 83 ms = 1.245 s as generated (the design says about 1.3 s), 15 x 80 ms = 1.2 s as the GIF plays. The floor for apply is 15 ticks of 83 ms (the 12 fps clock of the design), which is at or above both. The lead rest (10 ticks) and the trail rest (10 ticks) belong to the GIF, not to the sequence.
- Widths: the generator resizes the 125 px record with `resize((w, 125), NEAREST)`, w = round(125 x 0.7) = 88 and round(125 x 0.35) = 44 (Pillow's nearest column is floor((i + 0.5) x 125 / w): 88 columns read source columns 0, 2, 3, 4, 6, 7, ... 124; 44 read 1, 4, 7, 9, ... 123), pasted at (125 - w) // 2: 88 at columns 18 to 105 and 44 at columns 40 to 83.
- The edge: an `ink` rectangle on columns 61 to 64 (4 px), rows 1 to 123, and a `mist` line down column 63, rows 3 to 121. The generator centres nothing here: the band's centre is column 62.5, the 88 and 44 bodies' is 61.5, and the record's is column 62 (a 125 px canvas has an odd width, an even width cannot be centred on it). The three differ by half a pixel in the prototype; see "Decisions needed".
- The shadow: `ImageDraw.ellipse((62 - ww // 2, 0, 62 + ww // 2, 124), fill=ink)` with ww the width of the sprite's bounding box (125, 88, 44, and 4 for the edge, which draws 5 columns), pasted `shadow` px below the seated position while the sprite is `lift` px above it, so the crescent that shows under a raised record is `lift + shadow` px thick (2 px at lift 1, 4 px at lift 2). The generator draws no shadow on the lift 0 frames.
- Shortcuts of the prototype that are NOT reproduced (design 5.68 (b)): side B is the mirrored and rotated side A (`recB = rec.transpose(FLIP_LEFT_RIGHT).rotate(90)`), so the real second half uses the same lit-left bodies and the new side's own rings; the label is squashed as pixels inside the screenshot, the real one stays vector; the arm drawn onto the screenshot (`erase`, `add_arm`) and the rotated-copy patch under it are scene hacks, not art.

### Q2 comparison (`46-now.png` record against the real sprites)

- The prototype squashes a SCREENSHOT, `rec` = the 125 px record crop of `46-now.png` at 3x, so it carries everything the scene draws on the record, `sheen` included. Pixel comparison against `ui/src/assets/sprites/sheen.png`: every pixel of sheen frame 1 matches the screenshot (588 of 588 outside the arm's area; frames 0, 2 and 3 match 488 of 672, 452 of 676 and 670 of 766), 154 of them the `sage` cores of the two wedges. The `record` sprite alone has only the baked `shade` dither.
- So the prototype DOES show the `sheen` overlay, squashed with the body, and the answer to "does the prototype show the sheen overlay" is yes. Rendered both ways at 100 %, 70 % (88 columns) and 35 % (44 columns) the images differ in 154, 106 and 54 pixels (the `sage` glint in the middle of each wedge); at 35 % the two wedges read as a lighter haze in the prototype and as a flat dark one without the overlay. Image: `elepe-work/g3/round2/80-flip-q2-sheen.png` (row 1 the prototype, row 2 without the overlay, row 3 the differing pixels in red). The difference is visible, so by the condition of Q2 apply stops here.
- Rings and label: the screenshot squashes the rings (the side's own, no mirroring involved) and the label; they come from `rings-squash` (5.68m) and `label-ring` plus the vector label (5.68n and 5.68s) in the real version, so they are not part of the `flip` body frames.

### The frame plan the later tasks implement (floors; the tick counts are minimums, never equalities)

- `flip` (5.68l), 125 x 125 per frame, anchor (62, 62), as today (the shadow ellipse is 125 rows tall and is moved down at run time as a layer transform, so no row is added and the frame size does NOT change): the bodies at 70 % (88 columns) and 35 % (44 columns), the edge, and the four shadow ellipses (100 %, 70 %, 35 %, edge). That is 7 frames today (3 bodies, 4 shadows) against 6 now, so the sheet goes from 750 to 875 px wide. With the Q2 alternative (the sheen frame in effect squashed into the flip) 8 sheen frames more (4 sheen frames at 2 widths): 15 frames.
- `rings-squash` (5.68m): 66 record-sized frames, as the task says (2 widths x radii 26 to 58, frame = widthIndex x 33 + (radius - 26)).
- `label-ring` (5.68n): 3 frames (100 %, 70 %, 35 % of the label's width, no edge frame).
- Sequence (5.68o): 9 steps, 15 ticks: lift 1 (1 tick), lift 2 (1), 70 % lifted 2 (`SQUASH_HOLD_TICKS` 2), 35 % (2), edge (2), 35 % after (2), 70 % after (2), 100 % lifted 2 (2), lift 1 (`DROP_TICKS` 1); `LIFT_TICKS` 1 for each of the two raise steps. Half before: every step up to and including the edge (it draws no rings); half after: from the first step after the edge, which is where `incomingAt('flip')` points.

### Decisions needed (not blocking 5.68k)

1. Q2 as above: keep "no overlay" (a flatter wedge than the prototype, which is worse than the floor, and then the sheen must also be hidden on the raised 100 % frames so the glint does not pop off between 100 % and 70 %), or squash the sheen frame in effect into the flip (8 more frames in the sheet, the prototype's look kept). Recommended: the second.
2. Half-pixel centring: the 125 px record is centred on column 62, so the 88 and 44 column bodies (and a 4 px edge) cannot be centred on it. The prototype puts the bodies on 61.5 and the edge on 62.5. Recommended: reproduce the prototype's numbers (88 and 44 columns placed at (125 - w) // 2, the edge on columns 61 to 64) so the gate compares like for like, and treat odd widths (87, 43 and a 3 or 5 px edge, symmetric about column 62) as an improvement the maintainer may ask for at the gate, because it also changes the rings of 5.68m ("symmetric about both axes") and the label ring of 5.68n.

### Q2 answered by the maintainer, "with sheen" (2026-12-13, supersedes "no overlay" above)

- The stop condition of Q2 fired (5.68k: sheen frame 1 matched 588 of 588 pixels, bodies differ by 154, 106 and 54 pixels without the overlay) and the maintainer answered (B): squash the sheen frame in effect into the `flip` sheet, so the squashed bodies carry the `sage` glint cores exactly as `58-flip.gif`, and make the raised 100 % frames consistent so nothing pops between 100 % and 70 %. The earlier "no overlay" answer is superseded, not defaulted. Centring: reproduce the prototype exactly (88 and 44 column bodies on 61.5, the 4 px edge on columns 61 to 64); no odd-width change.
- The `flip` sheet therefore has 15 frames of 125 x 125 (the sheet went from 750 x 125 to 1,875 x 125): 0 and 1 the `record` canvas squashed to 70 % and 35 % (Pillow's nearest column, left margin (125 - w) // 2), 2 the edge, 3 to 6 the solid ink shadows (100 %, 70 %, 35 %, edge), 7 to 14 the sheen overlay (the four `sheen` frames at 70 %, then at 35 %; frame 7 + 4 x widthIndex + k). `FLIP_FRAMES` and `SQUASH_WIDTHS` are exported by `flip.mjs`.
- For 5.68r (also noted in `tasks.md`): at 70 % and 35 % the scene draws the flip sheet's sheen overlay for the sheen frame in effect, over the rings; the `sheen` layer stays hidden during the flip except on the raised 100 % steps, where it is drawn lifted with the record (the real `sheen` sheet is the 100 % glint, so no 100 % overlay frames are added to `flip`).

### 5.68l, GREEN and `art:gen` done, waiting for the ART GATE (2026-12-13)

- RED: `flip.test.ts` rewritten (25 tests, fails at import because `SQUASH_WIDTHS` and `FLIP_FRAMES` do not exist); GREEN: `flip.mjs` (24 of 25 passing, the last the hash pin, then pinned `0a621f38...ae9ed5`). The tests compare against an independent writing of Pillow's `resize(NEAREST)` and pin the glint counts counted with Pillow (sage cores of the squashed sheen frames 0 to 3: 98, 106, 98, 106 at 70 % and 50, 54, 52, 54 at 35 %).
- Independent check with Pillow on `design/art/generated/flip.png`: the bodies and the 8 sheen overlays equal `Image.resize((w, 125), NEAREST)` of the `record` and `sheen` sheets pasted at (125 - w) // 2 with 0 differing pixels, and the composite body + sheen frame 1 equals Pillow's squash of record + sheen frame 1 with 0 differing pixels (88 and 44 columns).
- Against the prototype (frames of `58-flip.gif`, same scene code, the pre-5.68e arm sprites so the arm is the prototype's; rings and label stand in from the prototype's own pixels until 5.68m and 5.68n): the raised 100 % frames (lift 1, lift 2) differ by 0 pixels; the squashed frames differ by 87 art pixels at 70 % and at 35 % and 80 at the edge, all of it the lift shadow (see below). The second half of the prototype is not comparable: it squashes `recB`, the mirrored and rotated side A (the shortcut that is not reproduced), so the real second half is compared with the prototype's first half, which is what it must equal.
- Deviation (improvement, vetoable at the gate): the prototype's shadow is `ImageDraw.ellipse((62 - ww // 2, 0, 62 + ww // 2, 124))`, which is ww + 1 columns wide for an even width (89 at 70 %, 45 at 35 %, 5 at the edge) and shows as a stray 1 px line to the right of the body with a gap in it; the real shadow is exactly as wide as its body (the silhouette of the body for 100 %, 70 % and 35 %, a 4 px lens for the edge), as the task says.
- Not done, on purpose: `art:approve`, `art:build` (so `src/assets/sprites/flip.png`, `manifest.json` and `review.json` keep the six frame sheet), the `sprites.test.ts` count pin (15) and the commit of the generator, test and `design/art/generated/flip.png`: they wait for the approval, because a commit before it would leave `art:check` red. The working tree holds `flip.mjs`, `flip.test.ts`, `design/art/README.md` and the regenerated `design/art/generated/flip.png`.
- Previews in `elepe-work/g3/round2/`: `80-flip-sheet.png` (the 15 frames, 3x nearest), `80-flip-context-a.png` and `80-flip-context-b.png` (prototype above, real sheet below, 3x, steps 1 to 9), `80-flip-zoom-edge.png` (edge top and bottom, 35 % bottom, 70 % right side, 8x) and `80-flip-diff.png` (per-step pixel diff in red).
- Note for the approval: after `art:build` the old scene still draws `flip` frames 0 to 5 until 5.68o to 5.68r replace them, so those frames show the new art in between; the flip is not wired yet.

### 5.68l approved and closed (2026-12-13)

- The maintainer approved the `flip` sheet (15 frames) on 2026-12-13, including the body-wide lift shadow (exactly as wide as its body, no stray 1 px line to the right with a gap in it) as an improvement over the prototype's `ww + 1` wide ellipse.
- Done after the approval: `art:approve flip` (pixel hash `0a621f3836a6...`, 20 approved, 0 pending, 0 stale), `art:build` (`ui/src/assets/sprites/flip.png` and `manifest.json`, 15 frames), the count pin `count("flip") === 15` in `sprites.test.ts`, then one commit with the generator, its test, `design/art/README.md`, `design/art/generated/flip.png`, `design/art/review.json`, the sprite and the manifest. 5.68l is ticked in `tasks.md`.
- The old scene still draws `flip` frames 0 to 5 until 5.68o to 5.68r replace the sequence and the scene; those frames now show the new art.

### 5.68m, GREEN and `art:gen` done, waiting for the ART GATE (2026-12-13)

- New sheet `rings-squash` (66 frames, 125 x 125, anchor (62, 62)): `ui/scripts/art/sheets/rings-squash.mjs` and `rings-squash.test.ts` (17 tests), registered after `rings` in `index.mjs` and `index.test.ts` (21 sheets), `ringSquashFrame(radius, widthIndex)` in `motion/rings.ts` with its test (RED seen: `ringSquashFrame is not a function`), `design/art/README.md`. Sheet hash `359a5ea057866b16f3a0236a04c0b805ea26190341d08af534e29005e35ef948`, pinned in the test; not approved, not built.
- Design: each ring is DRAWN, not resampled: the pixels whose centres lie inside the ellipse of `ringColumns(r, columns)` = 2 x round((2r + 1) x columns / 250) columns (an even number, 38 to 82 at 70 %, 18 to 42 at 35 %) and 2r + 1 rows, with a side on the outside. Centred on 61.5 like the approved `flip` bodies (88 and 44 columns at columns 18 to 105 and 40 to 83), which needs an even width; so `draw.mjs`'s `ellipsePoints` (centred on a pixel, an odd width) is not used and nothing is added to `draw.mjs` (the task's `ellipsePoints` already exists there).
- Tests: closed (a flood from the corner never reaches the middle), no orphan, no doubled pixel, six pinned widths (radius 26, 42, 58 at both widths), width within one column of the body factor for all 66, symmetric about x = 61.5 and y = 62, every ring pixel on an opaque pixel of the `flip` body of its width, 66 distinct frames and none a full-width ring. Mutation checks: an odd width and a shifted centre are both caught.
- Against the prototype (the 1 px circles of radii 32, 38, 45 and 51 read from `46-now.png`, squashed with Pillow's nearest column like `flip-proto.py`): at 70 %, 650 prototype ring pixels against 816 here, 558 in common; at 35 %, 326 against 704, 290 in common. The prototype's rings are broken into dashes (the nearest column skips the columns of a steep side), which the real rings do not copy: they are whole, so they have more pixels. At 35 % neighbouring rings, 2 px apart at full width, are under one column apart and share the columns of their sides near the middle row, so they merge there into one line; the prototype shows dashes in the same places.
- Second half: the rings after the edge are the radii of the side that comes up (the sheet only holds a ring per radius; the scene picks the radii), never side A's mirrored; the preview shows side B radii 30, 41 and 53.
- Previews in `elepe-work/g3/round2/`: `81-rings-squash-sheet.png`, `81-rings-squash-context-a.png` and `-context-b.png`, `81-rings-squash-zoom.png`, `81-rings-squash-diff.png`.
- Waiting for the approval: `art:approve rings-squash`, `art:build`, the `sprites.test.ts` pins (21 sheets, `rings-squash` 66) and the one commit; nothing of 5.68m is committed or ticked yet.

### 5.68m approved and closed (2026-12-13)

- The maintainer approved `rings-squash` (66 frames) on 2026-12-13, including the whole, closed rings in place of the prototype's dashed nearest-column rings (an improvement over the prototype) and the rings merging near the middle row at 35 % (neighbouring rings are under one column apart there; accepted).
- Done after the approval: `art:approve rings-squash` (pixel hash `359a5ea05786...`, 21 approved, 0 pending, 0 stale), `art:build` (`ui/src/assets/sprites/rings-squash.png` and `manifest.json`), the pins in `sprites.test.ts` (21 sheets, `rings-squash` 66 frames), then one commit with the generator, its test, the registry, `ringSquashFrame`, the README row, `design/art/generated/rings-squash.png`, `review.json`, the sprite and the manifest. 5.68m is ticked in `tasks.md`. Nothing draws the sheet yet (5.68r).

### 5.68n, GREEN and `art:gen` done, waiting for the ART GATE (2026-12-13)

- `label-ring` goes from 1 to 3 frames (39 x 39 each, 117 x 39 in all, anchor (19, 19)): frame 0 is today's ring, pixel for pixel (a pin on the old pixel hash `c5cdc418...3779b`, green from the start and kept green); frames 1 and 2 are the same ring squashed to 70 % and 35 % of the label's width, as tall as the label, with no frame for the edge. Sheet hash `2f9b8d2ee82364196aa03c752de453b1005e30fca734d2b6daa957f0d43c5d08`, pinned in the test; not approved, not built.
- Files: `ui/scripts/art/sheets/label-ring.mjs` and `label-ring.test.ts` (32 tests), `ui/src/features/turntable/scene/labelClip.ts` and `labelClip.test.ts` (48 tests), `ui/scripts/art/draw.mjs` and `draw.test.ts` (a `squash` option of `bevel` and `raise`, see below), `design/art/README.md`, and the regenerated `design/art/generated/label-ring.png`. Authored lines about 634 (543 added, 91 removed; the task said about 200): the tests are the bulk (the clip tests now run per frame and per archetype, the sheet tests pin every ring against an independent writing of the ellipse). No Rust touched.
- Geometry: the rings are 28 and 14 columns wide (cell columns 5 to 32 and 12 to 25), the widths the prototype's nearest column gives the label's 39 columns (28 and 14 output columns) and the same `ringColumns` rule as `rings-squash`, so each ring sits exactly in the label hole of the approved squashed `flip` body (columns 48 to 75 and 55 to 68 of the record; a test reads the hole from the `flip` sheet). Even widths cannot be centred on the cell's middle column, so, as the squashed bodies and rings do (61.5 on the record), they sit on the middle of columns 18 and 19. The spindle cap is 4 and 2 columns (`ringColumns(2, body)`), 5 rows. The hole (the clear region the label sits in) is 660 clear pixels at 70 % and 264 at 35 %; the clip hole is 24 columns wide at 70 % (columns 7 to 30) and 10 at 35 % (columns 14 to 23).
- Design points that go beyond the task text, none a change of look from the prototype (every one of them is the prototype's look or better):
  1. The recipe lights each pixel by the angle it had before the squash. The plain `bevel` lights a narrow ellipse from above on both of its sides (its direction from the centre is measured in the squashed space), which is not the prototype's look (lit on the left, shaded on the right, as the full ring). So `bevel` and `raise` in `draw.mjs` gain an optional `squash` (default 1, so the other 20 sheets are unchanged: `art:gen` rewrote only `label-ring.png`); the across part of the direction is divided by it. Three tests in `draw.test.ts` (two RED, one pin).
  2. `ellipseMask` and `ellipsePoints` are centred on a pixel and so odd; the squashed rings need an even width. As in 5.68m, a local `ellipse` mask (the pixels whose centres lie inside it) is used instead. Frame 0 keeps today's `discMask` code (the inner bevel mask of radius 18 is not a pixel-centre disc, so one function for all three frames would move 20 pixels of frame 0); the squashed lit ring is the bevel of the eroded outline, which is `raise`'s own construction, so it is always one pixel inside the ink and never overwrites it.
  3. The cap at 35 %: the recipe taken literally gives a solid ink 2 x 5 bar (two columns have no room for an outline beside a lit face). The prototype's nearest column of the cap is `ink ink / m s / m o / s o / ink ink` (lit and shaded faces, ink only on the top and bottom rows), which reads as a cap, so a cap of two columns keeps its outline on its top and bottom rows only and its faces take the same angle rule. RED seen: the solid bar failed 'draws the spindle as the prototype's squashed label does'. The 70 % cap (4 columns) is the literal recipe and equals the prototype's cap pixel for pixel.
- RED, each seen failing for the stated reason: `draw.test.ts` 2 of 3 (the squash option ignored; the third, 'a squash of 1 is the plain rule and raise passes it on', is a pin that is green from the start); `label-ring.test.ts` 18 of 30 on the first run (frames 1 and 2 did not exist, the sheet had 1 frame, the hash pin was a placeholder); after the first GREEN, 6 failed (frame 0 differed from today's by 20 pixels when the inner mask was an ellipse, which is why frame 0 keeps `discMask`; the lit-ring and cap tests, mine, corrected to the recipe) and after the cap change the 35 % cap tests failed (the solid bar) until the cap fix; `labelClip.test.ts` 42 failed before `labelClipPath(frame)` and `labelClipPaths` existed (it read the whole 117 px strip as one frame). Mutation checks on the sheet tests, all caught: a plain bevel (3 tests fail), the ring shifted one column (9), an unsquashed spindle (10), an odd ring width (11).
- GREEN: `labelClipPath(frame = 0)` reads the frame's own 39 px cell of the sheet (the flood fill from beside the spindle, one rectangle per art pixel row, fractions of the label box), and `labelClipPaths` is one path per frame; the clip of frame 0 is unchanged (a pin on the SHA-256 of the 1,600 character path, `73624516...e655`, taken from the code at HEAD). The tests read the BUILT sprite as before, so the tests that read frames 1 and 2 (28) and the one that says it holds three frames (29 in all) stay red until `art:build` after the approval: that is the pending art, and nothing else. With the generated sheet written over `src/assets/sprites/label-ring.png` for one run (restored with `git checkout`, `art:build` was not run) all 48 `labelClip.test.ts` tests pass.
- Against the prototype (the squashed label ring of `58-flip.gif`: `46-now.png`'s record crop squashed with Pillow's nearest column, the ring pixels taken where the real full ring is opaque; all prototype pixels checked to be the ring's own tones): 
  - 70 % (88 columns): the prototype's ring has 168 pixels, the real one 200; 164 in common, 156 of them the same tone and 8 a different tone; 4 only in the prototype (one lit-ring stair pixel at each of the four diagonals, (11, 5), (26, 5), (11, 33), (26, 33): mist, sage, sage, shade) and 36 only in the real ring (12 ink, 12 sage, 6 mist, 6 shade). Why: the nearest column drops the columns the steep sides stand on, so the prototype's outline is in dashes (the leftmost pixel of a row is ink in 33 of 39 rows against 39 of 39 for the real ring), and its stair at the diagonals sits one pixel differently. Spindle: 0 pixels different. The prototype's ring is closed at 70 %.
  - 35 % (44 columns): the prototype has 96 pixels, the real one 170; all 96 are in the real ring (62 the same tone, 34 a different one: the prototype shows the lit-ring tone (13 mist, 8 sage, 13 shade) where the real ring has the ink outline, because its nearest column skipped the ink column), 0 only in the prototype and 74 only in the real ring (8 ink, 22 mist, 22 sage, 22 shade). The prototype's outline is broken enough here that a flood from outside the ring reaches the hole (a leak, which the real clip would have to hide); the real ring is closed. The leftmost pixel of a row is ink in 18 of 39 rows against 39 of 39. Spindle: 0 pixels different.
  - So the real rings are at least the prototype's everywhere (the same extent, the same light, the same cap), with the outline whole instead of in dashes, the same improvement the maintainer approved for `rings-squash`; the only pixels the prototype has that the real ring does not are 4 single stair pixels at 70 %.
- Not done, on purpose: `art:approve`, `art:build` (so `src/assets/sprites/label-ring.png`, `manifest.json` and `review.json` keep the 1 frame sheet and `art:check` reports `sprites/label-ring.png is integrated without a matching approval` and `sprites/manifest.json is out of date: run art:build`), the `sprites.test.ts` count pin for `label-ring` (3, still 1) and the commit of the generator, tests, clip, `draw.mjs`, README and `design/art/generated/label-ring.png`: they wait for the approval, because a commit before it would leave `art:check` red. The working tree holds all of it, uncommitted. 5.68n is not ticked.
- Gates run on the working tree (UI only, `git diff --stat -- src-tauri crates` is empty): `pnpm -C ui lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` pass; `pnpm -C ui test` 3375 passed, 30 failed, 4 skipped: the 29 `labelClip.test.ts` tests (28 that read frames 1 and 2 of the built sprite, and the one that says it holds three frames), and `art:check.test.ts` 'passes on the committed workspace of the repository' (the same two `art:check` messages), all of them the pending art; `pnpm -C ui art:check` exits 1 with `sprites/label-ring.png is integrated without a matching approval` and `sprites/manifest.json is out of date: run art:build`.
- Previews in `elepe-work/g3/round2/`: `82-label-ring-sheet.png` (the 3 frames, 8x nearest), `82-label-ring-vs-proto.png` (rows 70 % and 35 %: the prototype's ring, the real ring, and the difference: white same, red different tone, blue only the prototype, green only the real ring) and `82-label-ring-clip.png` (each frame with its clip hole tinted magenta: it stays inside the ring at every frame, the spindle excepted). Sheet strip: `design/art/generated/label-ring.png`.
- For 5.68s: the squashed hole is centred on the middle of columns 18 and 19 of the cell (edge coordinate 19.0), half a pixel left of the cell's own middle (19.5), so the vector label's `scaleX` origin should be the same 19.0, or the label sits half a pixel right of the hole; the clip hides what falls outside either way.

### 5.68n approved and closed (2026-12-13)

- The maintainer approved `label-ring` (3 frames) on 2026-12-13, including the whole, closed outline in place of the prototype's dashed one (an improvement over the prototype, as for `rings-squash`), the 35 % cap with ink on its top and bottom rows only (the prototype's lit and shaded pair), and the optional `squash` of `bevel` and `raise` in `draw.mjs`.
- Done after the approval: `art:approve label-ring` (pixel hash `2f9b8d2ee823...`, 21 approved, 0 pending, 0 stale), `art:build` (`ui/src/assets/sprites/label-ring.png` and `manifest.json`, 3 frames), the pin `count("label-ring") === 3` in `sprites.test.ts`, then one commit with the generator, its test, `draw.mjs` and `draw.test.ts`, `labelClip.ts` and its test, the README row, `design/art/generated/label-ring.png`, `review.json`, the sprite and the manifest. 5.68n is ticked in `tasks.md`.
- Gates after the build (UI only; no Rust touched): `pnpm -C ui test` 3405 passed, 4 skipped, 0 failed (168 files; the 29 `labelClip.test.ts` tests that waited for the sprite and the `art:check.test.ts` test are green now); `lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` pass; `art:check` prints `art:check: ok`. One earlier full run had a single timeout (5,000 ms) in `TurntableContainer.scene.test.tsx` 'Lift then Drop' under the load of the whole suite; that file passes alone (10 of 10) and the full suite then passed, so it is load, not the art.
- Nothing draws the new frames yet: the scene still draws `label-ring` frame 0 and `labelClipPath()` is the frame 0 clip (5.68r and 5.68s).

### 5.68o done: the flip sequence (R2-D8), 2026-12-13

- Done in one commit: `ui/src/features/turntable/motion/transitions.ts` and `transitions.test.ts`, plus two tests of `useMotion.test.tsx` (see Deviations). `MotionStep` gains `squash: Squash | null` (`Squash` is `{ width: 100 | 70 | 35 | "edge"; half: "before" | "after"; lift: 0 | 1 | 2 }`), `flip: number | null` stays on the type and is always null (5.68r removes it), `FLIP_FRAMES` (the old 6) is gone, and case `flip` is `armBack`, the nine looks of the plan, `armOnward`. `incomingAt('flip')` is the first step of half `after`.
- The plan is 5.68k's, checked again against `flip-proto.py` (`new` list and `timeline`, `round(ms / 83)`): lift 1 (1 tick), lift 2 (1), 70 % at lift 2 (2), 35 % (2), edge (2), 35 % after (2), 70 % after (2), 100 % lifted 2 (2), lift 1 (1): 9 looks, 15 ticks, one step a tick. The constants `LIFT_TICKS = 1`, `SQUASH_HOLD_TICKS = 2` and `DROP_TICKS = 1` hold the measured floors; the 100 % lifted 2 look of the new side is held `SQUASH_HOLD_TICKS` like the squash steps (the prototype's `T`). The two squash widths are not repeated as numbers in the sequence code: a test reads `SQUASH_WIDTHS` of `flip.mjs` and pins 70 and 35 against it.
- RED, each seen failing for the stated reason (22 of 68 failed on the first run, all because `squash` did not exist or the flip still ran the six `flip` frames, and the three new constants were undefined): 'a side change on the same disc runs arm back, raise, squash, edge, widen, lower and arm onward in that order', 'the widths go 100, 70, 35, edge, 35, 70, 100 (seven widths, in that order) and each squash step is held for at least the measured ticks (2)', 'the raise opens 0 to 2 and the lowering closes 2 to 0, each in at least two steps', 'the steps before the edge are half before and the ones after are half after, so the first half shows the rings of seen.before', 'the new side shows from the first step after the edge: incomingAt is the first half-after step', 'the flip lasts at least the measured total, about 1.3 s, plus the arm: no step is shorter than the measured one, so the whole is never shorter', 'the arm tuple is the rest tuple on every step between the arm back and the arm onward: pose and lever do not change during the flip', 'a flip has no slide, and `flip` stays null on every step', 'the last step is the resting frame of the new state', 'reduced motion is the final frame alone, with no squash and no lift', 'only a flip squashes the record: no other sequence carries a squash step', the rewritten 'the flip does not start while the arm is over the record (from ...)' (4) and 'tells the step the incoming side shows from: the first step after the edge, the first load step', and the existing step literals of 'ends on the arm of the new state', 'eject lifts the arm clear, then slides the record out', 'a disc change plays eject then load and no flip', 'gives the final step at once with reduced motion', 'always has at least one step' and the R2-D12 reduced-motion test, which now carry `squash: null`. Pin, green from the start and kept green: 'a change to another disc still slides the record to the bay and back' (the other half of 'a disc change plays eject then load and no flip', which was only edited to carry `squash: null`).
- The old 'a side change runs arm back, flip, ready in order' is rewritten as the first RED test above, not deleted. Mutation check: `SQUASH_HOLD_TICKS = 1` fails 2 tests (the held-for-2 test and the measured-total test), restored.
- Deviations from the task text: (1) two tests of `ui/src/features/turntable/motion/useMotion.test.tsx` were edited, outside the two files the task names, because they read `frame.flip` of the engine for the old six frames ('a side change waits for the sleeve to be back, then runs from the arm where it was' and 'during a flip the outgoing rings stay until the edge has passed', the second renamed from 'until the flip frames start'). The engine does not carry `squash` until 5.68q, so they now observe the flip as time: the engine stays busy for at least 15 ticks, and `outgoing` goes true then false once, no sooner than 8 ticks in (lift 1, lift 2, 70 %, 35 %, edge). 5.68q should re-pin both against `frame.squash`. (2) Between this commit and 5.68r the scene draws the seated record during the flip (the cost the task names): `frame.flip` is always null, so `data-flip` is never set.
- Work Unit Evidence: focused `pnpm -C ui exec vitest run src/features/turntable/motion/transitions.test.ts src/features/turntable/motion/useMotion.test.tsx` exit 0, 2 files, 108 tests passed (68 in `transitions.test.ts`); runtime harness N/A beyond that (the engine plays these steps through `useMotion.test.tsx`, which is in the focused run; the scene draws nothing of the squash until 5.68r); rollback boundary: the one commit (`transitions.ts`, `transitions.test.ts`, `useMotion.test.tsx`, `tasks.md`, `apply-progress.md`).
- Gates (UI only, `git diff --stat -- src-tauri crates` empty): `pnpm -C ui test` 168 files, 3416 passed, 4 skipped, 0 failed (no flake on this run); `lint`, `typecheck`, `art:check` (`art:check: ok`), `tokens:check`, `metrics:check` and `font:check` all exit 0. `typecheck` failed once on the first draft (`findLastIndex` is not in the project's `lib`), fixed in the test before the commit.

### 5.68p checkpoint inside R2-D8 (measured after 5.68o, 2026-12-13): the projection passes 1,700, recommend a split

- Measured at `9f29012` (the 5.68o commit, five commits after the docs ones of 5.68k to 5.68n; base `feat/m1-device-23` at `a3c31aa`, which is the merge base): `git diff --shortstat feat/m1-device-23...HEAD -- . ':!*.png' ':!design/art/layout.json' ':!design/art/review.json' ':!ui/src/assets/sprites/manifest.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` is 20 files changed, 1,343 insertions and 218 deletions = 1,561 authored lines (insertions plus deletions, the exclusions of 5.68j, so `openspec` and the art PNGs are out).
- Projection by the rule of 5.68p: 1,561 + 1,000 (the engine and scene half, 5.68q to 5.68s, 640 by subtask, 960 to 1,280 at history rates) = 2,561, past 1,700 and past the 2,000 ceiling. By subtask alone (1,561 + 640 = 2,201) it is also over 2,000.
- Recommendation (the maintainer decides; nothing moved and 5.68p is NOT ticked): split at 5.68o / 5.68q as 5.67c / 5.67d proposed. PR 5j-5c (`feat/m1-device-24`, base -23) = the sheets and the sequence, 5.68k to 5.68o (1,561 authored lines measured, under 1,700 and under 2,000); the next PR = the engine and the scene, 5.68q to 5.68s (about 640 by subtask, 960 to 1,280 at history rates), on a new branch stacked on `feat/m1-device-24`. That shifts 5j-6 and 5j-7 by one more branch each (`feat/m1-device-25` to `-26` and `-26` to `-27`), the docs-only move being a task of its own as 5.66n and 5.68u were. One cost to state to the maintainer: between 5.68o and 5.68r the scene still draws the seated record during a flip (5.68o's note), so PR 5j-5c on its own ships the new sheets and the sequence with no visible flip look until the next PR lands; if that is not acceptable the alternative is to keep one PR and ask for `size:exception` at about 2,500 authored lines.

### 5.68q done: the engine carries the squash (R2-D8, slice 5j-5e, branch `feat/m1-device-25`), 2026-12-13

- Done in one commit: `ui/src/features/turntable/motion/motionEngine.ts` (`MotionFrame.squash: Squash | null`, null in the constructor, written in `render` as `step?.squash ?? null` beside `flip`, which stays on the frame and is always null until 5.68r), `useMotion.test.tsx`, and one line of `ui/src/features/turntable/scene/SceneView.test.tsx` (`fakeMotion` builds a whole `MotionFrame`, so it gains `squash: null` or typecheck fails; outside the two files the task names, no behaviour).
- RED (the new tests seen failing before the engine change; 9 failed, 38 passed, all because `frame.squash` did not exist, `undefined`): 'a side change waits for the sleeve to be back, then runs from the arm where it was' (re-pinned against `frame.squash`, the second of the two tests 5.68o made time-based), 'the outgoing rings stay until the edge and the incoming ones show from the first tick after it' (the rewrite of 'during a flip the outgoing rings stay until the edge has passed', the first of the two; it reads `outgoing` against `squash.half` on every frame, the arm steps before the edge included), 'during a flip the frame carries the squash step of the sequence on every tick: widths 100, 70, 35, edge, 35, 70, 100 and the lift' (the nine looks in order with their half and lift, the seven widths in order, each look held for at least its measured ticks as a floor, a frame of 16 ms either side), 'the arm of the frame is the rest tuple on every flip tick and the platter does not turn' (speed 0, phase, label angle and shadow lift unchanged, from a stopped platter), 'the outgoing rings stay until the edge and the incoming ones show from the first tick after it (every look)', 'a flip waits for the record's data like a load: it starts only once ready' (the held half is a pin in intent; it failed first only because the field was `undefined`, the ready half is real RED), 'a flip replaced by an eject or a disc change leaves no squash behind' (started from the edge, both replacements), 'reduced motion: the new side at once, no squash, no lift, outgoing false', 'a disc change and a load carry no squash' (a pin in intent, same remark). GREEN: the engine change above, 47 of 47. Mutation check: dropping the clear (`if (step !== null) frame.squash = ...`) is an equivalent mutant (a step is never null with a stale squash: the last step of every sequence has `squash: null`), so it is not a test gap.
- Finding for 5.68s (not a deviation): a flip that starts from a PLAYING side (arm back first) can begin its first raise ticks while the platter is still spinning down (about 2 ticks of lift 1 and lift 2 at speed 0.16 then 0.06, measured on a scratch run, deleted), so `--angle` can still step during the first 100 % raise on that path; from a stopped platter (needle up, cued) the label, phase and strobe do not change at all through the flip. 5.68s pins `--angle` unchanged through the flip from the stopped platter, which is the case the task and the design describe ("the angle the platter stopped on").
- Work Unit Evidence: focused `pnpm -C ui exec vitest run src/features/turntable/motion/useMotion.test.tsx` exit 0, 1 file, 47 tests passed; runtime harness N/A beyond that (the engine is driven through `useMotion` with the fake scheduler in the same run; the scene draws nothing of the squash until 5.68r); rollback boundary: the one commit (`motionEngine.ts`, `useMotion.test.tsx`, `SceneView.test.tsx`, `tasks.md`, `apply-progress.md`).
- Gates (UI only, `git diff --stat -- src-tauri crates` empty): `pnpm -C ui test` 168 files, 3423 passed, 4 skipped, 0 failed (no flake); `lint`, `typecheck`, `art:check` (`art:check: ok`), `tokens:check`, `metrics:check` and `font:check` exit 0.

### 5.68r done: the scene draws the squashed record, its rings and the lift (R2-D8, slice 5j-5e), 2026-12-13

- Done in one commit. New: `ui/src/features/turntable/motion/flipFrames.ts` and `flipFrames.test.ts` (where each frame of the `flip` sheet is: `flipBodyFrame`, `flipShadowFrame`, `flipSheenFrame`, `squashIndex`, `SQUASH_STEPS`; a test reads the generator's own `FLIP_FRAMES`, `SQUASH_WIDTHS` and `SHEEN_FRAMES` and the built manifest's 15 frames, so the table cannot drift, and the app does not import the generator). Changed: `SceneView.tsx`, `RingsLayer.tsx`, `scene.css` (and their tests: `SceneView.test.tsx`, `RingsLayer.test.tsx`, `scene.css.test.ts`), `motionEngine.ts` and `transitions.ts` (`flip` leaves `MotionFrame` and `MotionStep`), and the literals of `transitions.test.ts` and `useMotion.test.tsx` that carried `flip: null`.
- What is drawn, by `data-squash` on the root ("100", "70", "35", "edge", absent outside a flip; `data-flip` is gone) and the root's `--lift` and `--shadow` (the look's lift, whole art px, next to `--dx` and `--dy`): the disc layers (`.scene__disc`: record, rings, sheen, label, label ring and the new squash layers) translate by `(--dy - --lift)`, the new `flip-shadow` layer (the `flip` sheet's shadow frame of the width, class `scene__flip-shadow`, not a disc layer) sits at the seated rect and translates down by `--shadow`. At 70 % and 35 % the `flip` layer shows the sheet's body (frame 0 or 1), the `record`, full-width rings and `sheen` layers are hidden (`.scene__flat`) and the `flip-sheen` layer shows frame 7 + 4 x widthIndex + k (Q2, "with sheen"), over the rings; `RingsLayer` gained `squash` (0 for 70 %, 1 for 35 %) and draws `rings-squash` frames (`ringSquashFrame`) in layers named `ring-squash` and `ring-squash-outgoing`; SceneView renders both widths for the new side's radii and for `seen.before`, and the existing `data-outgoing` rule picks the half (the before half and the edge are outgoing, so side A's squashed rings show; from the first step after the edge the new side's). At 100 % raised the real record, rings and sheen are drawn, lifted, with no rule of their own, so the glint never pops. On the edge only `flip` (frame 2) and `flip-shadow` (frame 6) are drawn. The label and its ring stay `scene__flat`, so they are hidden at 70 %, 35 % and the edge here; 5.68s shows them.
- RED, each seen failing for the stated reason (before the GREEN: `flipFrames.test.ts` failed at the import, the module did not exist; `RingsLayer.test.tsx` 3 of 3 new failed, no squashed layers; `scene.css.test.ts` 5 failed, the rules did not exist; `SceneView.test.tsx` 11 failed: the layer list, no `data-squash`, no `--lift` or `--shadow`, no squashed ring or `flip-shadow` layers): 'the root carries data-squash in place of data-flip: 100, 70, 35 or edge, and none outside a flip' (this replaces 'stands the flip frame in for the record while it flips'), '--lift and --shadow are the look's whole art pixels beside --dx and --dy, and zero outside a flip', (c) 'two sides of different radii: each half draws its own ring set' (A [53, 42] and B [50, 45, 37] from track lists of different lengths, disjoint radii; in the before half only A's squashed frames are drawn, in the after half only B's, at both widths, never a full-width ring), (b) 'the rings after the edge are ringRadii of side B's own track durations, never side A's rings mirrored or reused' (the after-edge frame set equals B's and differs from A's, 3 rings against 2, and the lowering to 100 % draws B's real rings), (c) 'the record, its rings and the label ring are whole art pixels on every frame' (every `--x --y --w --h` and every `--frame` an integer inside its sheet's count, and `--lift --shadow --dx --dy` integers, on the nine looks and at rest), 'the lift raises the record, the rings and the label together by the same whole number of art pixels, and the shadow stays seated and moves down by its own offset', 'at 70 and 35 percent the body is the flip sheet's frame in place of the record, with its sheen overlay over the rings and the sheen layer hidden' (the four sheen frames at both widths: 7 to 14), 'the edge frame draws only the edge and its shadow: no rings, no label, no sheen', 'before the edge at 100 percent the real record and the real rings are drawn, so a raised record is the seated record raised', 'the label and its ring are not drawn at 70, 35 and the edge until the vector label squashes (5.68s)' (a temporary pin, 5.68s rewrites it), (c) 'the arm, its shadow, the arm base, the lever and the light keep the same frame and position on every flip tick' (pin, green from the start: the arm layers' whole style and class are the same string on the nine looks), (b) 'no run-time scale on a sprite: no transform, scale or zoom on any layer, and every sprite size is a whole number of art pixels' (pin, green from the start) and `scene.css.test.ts` 'no sprite is scaled at run time: scale, scaleX and zoom appear only on the vector label' (pin, green from the start), 'hides the full-width art at 70 %, 35 % and the edge, and never at 100 %', 'shows the squashed art only at its own width', 'raises the disc layers by --lift and moves the shadow down by --shadow, both in whole art pixels', 'draws the raised record and its shadow above the strobe band, as the prototype's are, and the arm above them'; `RingsLayer.test.tsx` 'draws each ring from the rings-squash sheet at width index 0 and 1' and 'an outgoing squashed set is the side that is leaving'; `flipFrames.test.ts` 5 tests. 'keeps the side that is leaving on the platter, drawn from the first frame it is not outgoing' is extended for `data-squash`, not deleted. Mutation checks, all caught: dropping the edge rule from the stylesheet (3 tests fail), every squashed ring drawn at width 0 (4 fail).
- Because jsdom does not load `scene.css`, the scene tests apply the stylesheet's own `display: none` rules to the real DOM by selector (`el.matches`), so "which layers are drawn at this look" is read from the committed CSS and not restated in the test.
- Deviation 1 (a prototype-parity fix, not a new look): the `strobe` layer is drawn above the record, and its opaque rim band lies just outside the record's disc. A raised record rises 2 px into that band and its shadow falls 2 px onto it; with the strobe above, the band would cut the record's top two rows and the shadow's bottom, which `flip-proto.py` does not do (it pastes the shadow and the raised sprite over the whole base, the band included, and the arm last). So, while a flip is on (`data-squash`), the disc layers and the shadow take `z-index: 1`, and the arm, its shadows, the arm base, the lever and the light (the layers after the record) take a permanent `z-index: 2` through a new class `scene__over`, which paints them as before. At rest, while playing and during a slide nothing changes (the disc layers keep `z-index: auto`). Hiding the strobe instead would have shown the chassis' static dots and popped the pattern, and moving the strobe below the record would have changed the approved slide look, so neither was done. The 5.68t live check should look at the top and bottom of the raised record at 3x against `58-flip.gif`.
- Deviation 2: `--shadow` equals `--lift` (the task says "its own offset"; `Squash` carries only `lift`, as 5.68o says: "the shadow offset equals it, as in the prototype"), so the visible crescent under a raised record is `lift + shadow` px, as the prototype's.
- Deviation 3: the `flip` layer of the old design (`data-flip`, `.scene__flip`) is now the body layer `flip` (class `scene__sqe`); the two removed CSS rules (`[data-flip]` and `:not([data-flip])`) are replaced. `transitions.test.ts` and `useMotion.test.tsx` carried `flip: null` and `frame.flip` assertions and were edited (the files are outside the list of the task, which says only that `flip` leaves `MotionFrame` and `MotionStep`).
- Work Unit Evidence: focused `pnpm -C ui exec vitest run src/features/turntable/scene src/features/turntable/motion/flipFrames.test.ts` exit 0, 7 files, 131 tests passed; runtime harness N/A beyond that (no webview in the harness: the live check of 5.68t item (3) is the runtime path; the stylesheet is exercised by selector in the scene tests); rollback boundary: the one commit.
- Gates (UI only, `git diff --stat -- src-tauri crates` empty): `pnpm -C ui test` 169 files, 3447 passed, 4 skipped, 0 failed (no flake); `lint`, `typecheck`, `art:check` (`art:check: ok`), `tokens:check`, `metrics:check` and `font:check` exit 0.

### 5.68s done: the squashed vector label (R2-D8, slice 5j-5e), 2026-12-13

- Done in one commit: `SceneView.tsx`, `scene.css`, `labelClip.ts` (`LABEL_CLIP_IDS`), `flipFrames.ts` (`labelRingFrame`, `labelFactor`, `labelShift`), and the tests `SceneView.test.tsx`, `scene.css.test.ts`, `labelClip.test.ts`, `flipFrames.test.ts`, `CenterLabel.test.tsx`. The `CenterLabel` component is not touched: it stays the vector svg, and the stylesheet turns and squashes it.
- What is drawn: the `.scene__label .center-label` rule is `transform: scaleX(var(--squash, 1)) rotate(var(--angle, 0deg))` (the squash after the turn, so a label stopped at any step angle squashes about the record's vertical axis) and `translate: calc(var(--squash-shift, 0) * var(--px, 1px)) 0`. `applyFrame` writes, on the label layer, `--squash` (`labelFactor(width)`: 1, 0.7 or 0.35, the body's own factors from `SQUASH_WIDTHS`, pinned against `flip.mjs`) and `--squash-shift`, the label-ring layer's `--frame` (0, 1 or 2) and the label layer's `clip-path` (`url(#id)` of the matching one of three `<clipPath>` ids, `LABEL_CLIP_IDS`, the paths of 5.68n, all in the defs), all without rendering again and only when the value changes. On the edge frame nothing is written and the label and its ring are hidden (`.scene__no-edge`, replacing `scene__flat` on those two layers, so at 70 % and 35 % they are drawn and at the edge not). `--angle` is never written by the squash.
- Deviation (the one decision of this task; it makes the look equal to the prototype, it does not change it): the task text and the 5.68n note say the `scaleX` origin should be the squashed hole's centre, edge coordinate 19.0. Scaling the label about 19.0 would leave its middle at 19.0 + 0.5 x factor (19.35 at 70 %, 19.175 at 35 %), not on the hole's centre. What the prototype does (it squashes the whole record raster about its own middle, 62.5, and centres the even width at 62.0) is x' = 19.0 + factor x (x - 19.5) in label coordinates: scale about the label's own middle and move the middle to the hole's centre, half an art pixel left. So the scale keeps the default origin (the label's middle) and `translate` moves it by `labelShift`: 0 at 100 %, -0.5 at 70 % and 35 %. `labelClip.test.ts` derives it: 'the shift is the hole's middle less the label's own middle' reads the hole of each clip (19.5, 19.0, 19.0) and compares it with `labelShift`, so the half pixel cannot drift from the art. The pixel scan of 5.68n (`covered`) now squashes by the factor and applies the shift, and every archetype at every width still leaves no label pixel outside the ring (R2-1). `translate` is the individual transform property (WebView2 and WebKit both support it); it is set apart from `transform` so the `transform` the task names is exactly `scaleX(var(--squash, 1)) rotate(var(--angle))`.
- RED, each seen failing for the stated reason: `flipFrames.test.ts` 2 ('the label squashes by the body's factor and takes the frame of the same width in the label-ring sheet', 'the label stays where it is at 100 % and sits half an art pixel left at 70 % and 35 %': the three helpers did not exist), `labelClip.test.ts` (the whole file failed at collection, `labelShift` did not exist; then 'the shift is the hole's middle less the label's own middle...' and 'the clip has one id per frame, the first being the clip of today'), `scene.css.test.ts` 2 ('the vector label is the one layer scaled at run time: a scaleX of --squash after the turn, moved by --squash-shift, and only a transform differs', 'hides the label and its ring on the edge frame and nowhere else'), `SceneView.test.tsx` 4 (the three label tests: `--squash` and the clip and the ring frame were not written, the label hidden at 70 % and 35 %, 'at rest and while playing the label is as it was: --squash 1, clip frame 0, the stepped angle unchanged', and (c) 'reduced motion: no squash is ever written', through the real engine on a side change with `reducedMotion: true`): 'the label and its ring are drawn at 100, 70 and 35 percent and hidden on the edge frame' (it replaces the temporary 5.68r pin), 'the label is never rasterised or downscaled: on every squash frame it is still the svg.center-label with the same shapes as at rest, and only its transform differs' (a pin in intent: the label layer's markup is identical on the nine looks, no canvas, img, image or foreignObject, no background image, no style or transform on the svg; green from the start), 'the label's squash is a scaleX of its width equal to the body's, clipped by the squashed hole of the matching label-ring frame: the clip id and the ring's frame agree at 100, 70 and 35 percent', 'the label keeps the angle the platter stopped on while it squashes: --angle is unchanged through the flip' (pin, green from the start; from a stopped platter, see the 5.68q finding), and `CenterLabel.test.tsx` 'is only an svg of vector shapes, with no raster and no transform of its own' (pin, green from the start). 'no label pixel is drawn past the squashed ring' is `labelClip.test.ts`'s existing per-frame clip tests and pixel scans of 5.68n, kept green and now squashing the label by the real factor and shift (pins). Mutation checks, all caught: the clip id fixed on frame 0 (1 test fails), a stray `--angle` write in the squash (5 fail), `labelShift` 100 -> -0.5 and the factor.
- Work Unit Evidence: focused `pnpm -C ui exec vitest run src/features/turntable` exit 0, 54 files, 1,087 tests passed; runtime harness N/A beyond that (the live check of 5.68t item (3) is the runtime path, with the plan below); rollback boundary: the one commit (the files above, `tasks.md`, `apply-progress.md`).
- Gates (UI only, `git diff --stat -- src-tauri crates` empty): `pnpm -C ui test` 169 files, 3,459 passed, 4 skipped, 0 failed (no flake in the three full runs of this slice); `lint`, `typecheck`, `art:check` (`art:check: ok`), `tokens:check`, `metrics:check` and `font:check` exit 0. No art changed (no `art:gen`, no `art:approve`).

### Slice 5j-5e measured (5.68q to 5.68s, before the live check), 2026-12-13

- Against `feat/m1-device-24`, with the 5.68j exclusions (`git diff --shortstat feat/m1-device-24 -- . ':!*.png' ':!design/art/layout.json' ':!design/art/review.json' ':!ui/src/assets/sprites/manifest.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'`): 15 files changed, 1,103 insertions, 119 deletions = 1,222 authored lines: 5.68q 240 (3 files, 219 added and 21 removed), 5.68r 697 (12 files, 617 and 80) and 5.68s 285 (267 and 18). Planned about 640 by subtask and 960 to 1,280 at history rates: inside the history range, and well under 1,700 and 2,000 (the task estimates of 120, 300 and 220 were low for 5.68r, which also carries the new `flipFrames` module and its tests, the CSS test rules and the rewrites of two files that carried `flip: null`). Roughly 70 % of it is tests.

### 5.68t item (3) capture plan for the orchestrator (R2-D8, PR 5j-5e; prepared, not run), 2026-12-13

What to capture through CDP (`elepe-work/tools/cdp.mjs`, the method of 5.67g), `pnpm tauri dev`, logged in, the window at 3x (the prototype's scale), an album of two sides on ONE disc whose sides have different track counts (the rings of the two sides must differ: for example a side of 3 tracks and a side of 4 tracks, so ring radii differ), plus a second disc of the same album (side C) for the disc change. Outputs under `C:\Users\Arnia\.claude\projects\C--elepe\elepe-work\g3\round2\`.

1. Frame source. Capture each tick, 12 fps (one sample every 83 ms, taken by a loop of `Page.captureScreenshot` at 3x; if the loop cannot hold 12 fps, capture at 60 fps and keep the first sample of each 83 ms), from 10 ticks before the flip is pressed to 10 ticks after the record is seated again (about 35 ticks, 2.9 s, the prototype's own timeline). Crop each screenshot like the prototype: x 0 to 600, y 170 to 620 of the 3x screenshot.
2. In the SAME CDP evaluate as each screenshot (so the pixels and the state share one instant), record: `data-squash`, `data-outgoing` and `data-slide` of `.scene`, `--lift`, `--shadow`, `--dx`, `--dy` of `.scene`; on `[data-layer="label"]` `--squash`, `--squash-shift`, `--angle` and `style.clipPath`; on `[data-layer="label-ring"]` `--frame`; on `[data-layer="flip"]`, `[data-layer="flip-shadow"]` and `[data-layer="flip-sheen"]` `--frame`; the list of `[data-layer^="ring"]` layers whose computed `display` is not `none`, each with its layer name and `--frame` (the squashed ring frames show which side's rings are drawn); the arm layer's `--frame` and the strobe's `--frame`; and `performance.now()`.
3. Runs, each its own burst: (a) A to B from the cued record (the arm at rest) and from a record at rest after Drop; (b) B to A; (c) A to B from a PLAYING side, once, to see the arm go back first and the platter spin down (a finding of 5.68q: the first raise ticks can overlap the last of the spin-down on that path, with the label angle still stepping; report what is seen, do not fail it); (d) A to C (another disc), which must still slide the record to the bay and back with no squash: `data-squash` never set; (e) reduced motion on (`prefers-reduced-motion`), A to B: the new side at once, `data-squash` never set, `--squash` stays 1, no lift.
4. Saved files: `58b-flip-real.png` (a strip of the cropped ticks of run (a), A to B, plus the stills at the prototype's frames 0 and 14: frame 0 is the rest and frame 14 of the prototype's 35 tick timeline is the first tick of the 35 % squash with lift 2 and shadow 2; the real stills are the rest and the first tick whose `data-squash` is "35" with `--lift` 2), `58b-flip-real-BA.png` (the same strip for run (b), B to A), and the raw per-tick JSON of both runs, set beside `elepe-work/g3/round2/58-flip.gif`, `58-frame0.png` and `58-frame.png` (all read-only).
5. What to compare, tick against tick with the GIF (nothing worse than the prototype; longer is allowed and reported above about 30 %, shorter fails):
   - Order and count of looks from the samples: `data-squash` and `--lift` go 100/1, 100/2, 70/2, 35/2, edge/2, 35/2, 70/2, 100/2, 100/1 (nine looks, seven widths), then null. Hold of each look in ms from the first sample of the look to the first of the next: at least 83 ms for the two raise looks and the last lowering look, at least 167 ms for each of the other six; report any look above 1.3 times its floor and the total (floor 15 ticks, 1.25 s, plus the arm going back and onward).
   - The lift: 2 px, the shadow 2 px below, a crescent of `lift + shadow` px under the raised record at the sides and the bottom; the shadow as wide as its body (no stray 1 px line to the right); at 100 % raised the top two rows of the record are the record, not the strobe band (deviation 1 of 5.68r: scan the top 2 px of the raised disc at the middle column and at 45 degrees for strobe-band pixels over it; scan the shadow's bottom 2 px for the same).
   - The squash: the body and the lit rim at 70 % and 35 % against the prototype's frames (the body is the flip sheet's frame 0 or 1, `--frame` 0 or 1), the `sage` glint of the sheen overlay present at 70 % and 35 % and moving with the sheen frame, the `ink` edge with its `mist` line at the edge (4 px wide, columns 61 to 64, rows 1 to 123), no rings, no label, no sheen layer, no ring on the edge.
   - The rings: before the edge the squashed rings are side A's radii (`ring-squash-outgoing`, `--frame` = 33 x widthIndex + radius - 26), from the first tick after the edge they are side B's (`ring-squash`), and the radii after the edge equal `ringRadii` of side B's track durations; compare the per-tick list of drawn ring frames with the two sides' radii and with the real A-to-B and B-to-A directions (the sets swap). At 100 % lowered the real rings of the new side are drawn.
   - The label: still the `svg.center-label` (a DOM check at every tick), crisp at every width, `--squash` 1, 0.7, 0.35 in that order and back, the label ring frame 0, 1, 2 and the clip id matching it at every tick, the label hidden on the edge ticks, `--angle` unchanged through the flip (run (a) and (b) from a stopped platter). Pixel scan of the label crop at 100, 70 and 35 % at 2x and 3x (rerun at 2x for the scan only): no label pixel past the ring; and the label sits centred in the squashed hole (the half pixel of `--squash-shift`: compare the left and right margins of the label inside the hole at 70 % and 35 %, equal within one device pixel).
   - The arm: pixel-identical on every flip tick (a diff of the arm region, the pivot, the base, the lever and the light is zero), the arm tuple at rest.
   - The drop and the new side: the record lands on the new side's rings; the ring radii at the end are side B's; the strobe and the platter are as at rest.
6. Record in `apply-progress.md`: the per-look durations, the total, the largest overshoot over the floors, the verdict on each bullet above, the paths of `58b-flip-real.png` and `58b-flip-real-BA.png`, and the maintainer's verdict; a visible regression blocks the slice. Open for the maintainer, if the look reads differently from the GIF: the half pixel shift of the label (5.68s), the strobe parity (5.68r deviation 1) and the label angle when a flip starts from a playing side.

### 5.68r fix after the first live check: the platter mat under the flipping record (R2-D8, slice 5j-5e), 2026-12-13

- Live finding (5.68t item (3), capture `elepe-work/g3/round2/83-flip-live-v1-BA.png`): in the real app the squashed record was invisible. The chassis' platter inside the dotted rim is solid `ink`, so the `ink` flip body at 70 % and 35 %, its lift shadow and the `ink` edge all sat on `ink`: a full black disc with squashed rings and label floating on it. The prototype does not have this: `flip-proto.py` paints the record's circle with `shade` (the platter mat) under every look of the flip (`scene=base.copy(); ellipse(..., fill=shade)`), and the raised 100 % frames, the squashed bodies, the shadows and the edge are all placed over it. My 5.68r missed it because the tests read layers and frames, not the pixels under them.
- Fix, no art change (no art gate): a new layer `flip-mat` (the `flip` sheet's frame 3, the 100 % shadow, as a mask over `background-color: var(--elepe-color-shade)`, the record's rect, seated), class `scene__mat`, drawn only while `data-squash` is set (`.scene:not([data-squash]) .scene__mat { display: none }`), so on all nine looks including the lifted 100 % ones, and never at rest, during a slide or under reduced motion. Order: chassis, bay, `flip-mat`, `flip-shadow`, record, flip body, rings, sheen, flip sheen, strobe, label and the rest as before; the mat has no z-index, so the shadow and the disc layers (z-index 1 while squashed) stay above it, and it is not a disc layer, so it does not rise with the record. It shares the mask rule of the ink shadow (`.scene__ink`) and only overrides the colour, so it is placed after it.
- Pixel exactness checked, not assumed: `flipMat.test.ts` (a pin, green from the start) reads the built `flip.png` frame 3 and `record.png` frame 0 and proves that on every one of the 125 rows the mat's first and last opaque column equal the record's, it is solid between them (the label hole is filled, as the prototype's disc is), and no mat pixel lies farther than 62.5 from the middle, so it is the record's own pixel circle and never reaches the strobe band.
- RED, each seen failing for the stated reason: `SceneView.test.tsx` 'stacks the layers back to front…' (no `flip-mat` layer), 'the platter mat is drawn under the record on every look of a flip, and at no other time' (none drawn on any look), 'the platter mat is shade through the silhouette of the record: the flip sheet's 100 % frame as a mask, over the record's rectangle, seated', 'the platter mat sits above the chassis and the bay and under the shadow, the body, the rings and the label, and the strobe and the arm stay above' (no layer), and `scene.css.test.ts` 'paints the platter mat in shade through the record's silhouette…'; 'no mat under reduced motion, where no flip is ever drawn' and the slide half of the first test are pins, green from the start. Mutation check: renaming the hiding rule fails 2 tests.
- Gates (UI only, `git diff --stat -- src-tauri crates` empty): `pnpm -C ui test` 170 files, 3,467 passed, 4 skipped, 0 failed; `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` exit 0, `art:check: ok`. The orchestrator re-runs the live check.

## 5j-5e live check (5.68t item (3)), 2026-12-13

- Harness: `pnpm dev` with the WebView2 debug port, window at 3x, album 16 (good kid, m.A.A.d city: A 5 tracks, B 4, C 3, D 5), captures through CDP with a DOM probe per screenshot and an in-page MutationObserver for the look timings.
- First run (before `62fea10`): the order and timings were right but the squashed record was invisible, the `ink` flip body and shadow sitting on the chassis' `ink` platter (`83-flip-live-v1-BA.png`). The prototype paints the record circle `shade` under every flip look (`flip-proto.py` line 30); fixed by the `flip-mat` layer (`62fea10`).
- After the fix: A to B and B to A run 100/1, 100/2, 70, 35, edge, 35, 70, 100/2, 100/1, then rest; measured holds 89, 80, 173, 160, 173, 161, 173, 160, 94 ms, total 1,263 ms against the 1,245 ms floor (per-look differences of a few ms are tick jitter; the order and the tick counts are exact). Side A's rings (4) until the edge, side B's (3) after it, and back on B to A. Label: svg, `--squash` 1, 0.7, 0.35, clip ids `elepe-label-clip`, `-70`, `-35`, shift -0.5 when squashed, hidden on the edge, `--angle` constant. Arm frame 34 on every tick.
- Disc change A to C slides (`data-slide` moving), never sets `data-squash`, lands on C's rings. Reduced motion (CDP `prefers-reduced-motion: reduce`) C to D: no squash, no lift, the new side at once.
- Not run: a side change from a playing side (it would start playback on the maintainer's device); the maintainer looked at the live flip directly.
- Captures: `elepe-work/g3/round2/84-flip-live-AB.png`, `84-flip-live-BA.png`, `84-flip-live-zoom.png` beside `58-flip.gif`.
- Verdict: APPROVED by the maintainer, 2026-12-13. 5.68t ticked: all four PRs have passed.

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69a measured (the R2-D2 and R2-D3 prototype), 2026-12-13

Harness only, no product code. Read, all read-only: `elepe-work/tools/load-proto.py` (the generator; it execs the head of `flip-proto.py` and starts from `g3/round2/40-5j1b-start.png`), `59-load-eject.gif`, `59-strip.png` and the key frames `59-k12.png`, `59-k22.png`, `59-k30.png`, `59-k38.png`. The measuring scripts are `elepe-work/tools/measure-proto.py` to `measure-proto5.py` and `measure-proto-sheet.py` (they re-run the generator in memory and never write over its outputs). The contact sheet of the 31 load ticks at 3x with the measured tick numbers is `elepe-work/g3/round2/85-proto-plan.png`.

### The GIF against the generator

- The GIF is 400 x 600, 59 frames, 128 colours, loop forever. Pillow merged pixel-identical neighbours and stored the sum of the 83 ms ticks in centiseconds, so every tick plays as 80 ms: the stored delays are 660 (8 ticks), 80 (1), 330 (4) and 1160 (14), 7,960 ms in all, against 98 ticks x 83 ms = 8,134 ms generated.
- Re-running the generator gives 53 load frames and 98 in all, as the task expected. The generator's ticks, merged where pixel-identical, are exactly the GIF's 59 frames with the same run lengths (8, 1 x 9, 4, 1 x 18, 14, 1 x 18, 4, 1 x 9, 14), and every GIF frame matches its generator tick (mean absolute difference 0.6 to 1.5 grey levels, the 128-colour quantisation and the 2/3 nearest downscale). So the GIF and the generator agree, and the GIF is the reference for order and counts.
- The 98 ticks: 0-7 the crate (8), 8-38 the load (31), 39-52 the rest (14), then the eject 38 down to 0 (39: the 31 trip ticks 38 to 8 and the crate ticks 7 to 0), then 6 more crate ticks. The GIF's last frame is the crate for 14 ticks (the 8 of the reverse and the 6 added).
- `59-strip.png` is four half-scale panels of ticks 12, 22, 30 and 38 (matched by pixels), the same ticks as the four key frames.
- The key frames are the generator's own ticks: `59-k12` is tick 12 (cover 3/8), `59-k22` tick 22 (out 2/8), `59-k30` tick 30 (grow 2/6, the 93 px disc) and `59-k38` tick 38 (the second dim-out tick, 25 %).

### The load plan, tick by tick (the numbers are floors; the tick counts become minimums in the tests)

12 fps step clock (83.3 ms). 31 ticks = 2.58 s at 83 ms (2.48 s as the GIF plays it at 80 ms). Cover and disc boxes are in art pixels (x, y, size) as the prototype computes them, then the whole-pixel reading `round()` that 5.69f must produce (the prototype uses thirds of a pixel). Dither 25 % = `ink` where B < 4 (x and y both even), 50 % = B < 8 (x + y even), anchored on art pixel (0, 0).

| Tick | Step | Dither | Cover (x, y, size) | Disc | Draw order |
|---|---|---|---|---|---|
| 8 | dim in 1 (25 %) | 25 % | (46, 80, 108) | none | cover above the dither |
| 9 | dim in 2 (50 %) | 50 % | (46, 80, 108) | none | |
| 10 | cover 1/8 | 50 % | (48.49, 85.54, 106.88) -> (48, 86, 107) | none | |
| 11 | cover 2/8 | 50 % | (55.06, 100.16, 103.94) -> (55, 100, 104) | none | |
| 12 | cover 3/8 | 50 % | (64.35, 120.82, 99.77) -> (64, 121, 100) | none | |
| 13 | cover 4/8 | 50 % | (75, 145, 95) | none | |
| 14 | cover 5/8 | 50 % | (85.65, 168.18, 90.23) -> (86, 168, 90) | none | |
| 15 | cover 6/8 | 50 % | (94.94, 188.84, 86.06) -> (95, 189, 86) | none | |
| 16 | cover 7/8 | 50 % | (101.51, 203.46, 83.12) -> (102, 203, 83) | none | |
| 17 | cover 8/8 | 50 % | (104, 209, 82) = `bayCover` | none | |
| 18-20 | hold 1/3 to 3/3 | 50 % | (104, 209, 82) | none | the wait for the data extends this |
| 21-28 | out 1/8 to 8/8 | 50 % | (104, 209, 82) | d 82, centre x 134.75, 124.5, 114.25, 104, 93.75, 83.5, 73.25, 63 (y 250), box left 94, 84, 73, 63, 53, 43, 32, 22, top 209, shadow 0 | the disc, then the cover over it |
| 29 | grow 1/6 | 50 % | (104, 209, 82) | d 85 (85.19), centre (64.15, 241.30), box (22, 199), shadow 2 | the cover, then the disc over it |
| 30 | grow 2/6 | 50 % | same | d 93 (93.15), centre (67.02, 219.54), box (21, 173), shadow 2 | |
| 31 | grow 3/6 | 50 % | same | d 104 (103.5), centre (70.75, 191.25), box (19, 139), shadow 2 | |
| 32 | grow 4/6 | 50 % | same | d 114 (113.85), centre (74.48, 162.96), box (17, 106), shadow 2 | |
| 33 | grow 5/6 | 50 % | same | d 122 (121.81), centre (77.35, 141.20), box (16, 80), shadow 2 | |
| 34 | grow 6/6 | 50 % | same | d 125, centre (78.5, 132.5), box (16, 70), shadow 2 | |
| 35 | drop 1/2 | 50 % | same | d 125 at the seat, shadow 1 | |
| 36 | drop 2/2 | 50 % | same | d 125 at the seat, shadow 0 | |
| 37 | dim out 1 (50 %) | 50 % | (104, 209, 82), UNDER the dither | the seated record with rings, label and the arm, under the dither | one picture |
| 38 | dim out 2 (25 %) | 25 % | same | same | |
| 39-52 | rest (14) | none | (104, 209, 82) with its 1 px `ink` border | seated record, rings, label, arm | |

- Out of the sleeve: 8 ticks, linear, the disc at sleeve size 82 from centre x 145 (fully under the cover, which spans x 104 to 185) to x 63 (box x 22 to 104, just clear of the cover's left edge, the cover's 1 px border overlapping its last column). The disc is drawn BEFORE the cover, so the sleeve's left edge clips it by draw order, and no shadow.
- Grow and travel: smoothstep(i / 6) from (63, 250) at 82 to (78.5, 132.5) at 125, so the 6th grow tick is already the 125 disc at the seat with shadow 2; the two drop ticks only close the shadow, 2 to 1 to 0 (the 125 disc is the existing `record` sprite, so `record-size` carries no 125 frame). The disc sizes are `82 + 43 x smoothstep(i / 6)`, rounded: 85.19, 93.15, 103.5, 113.85, 121.81, 125 give 85, 93, 104 (103.5 rounds to even), 114, 122, 125. So the generated discs are 82 (the out phase), 85, 93, 104, 114 and 122: six, one more than the design's "5 between sleeve size and 125" because the sleeve-size disc is the sixth. Hole of the label at the same proportion (39 / 125): 25.6, 26.5, 29.0, 32.5, 35.6, 38.1 px, none a whole number (Q1 below).
- The picture changes wholesale twice: at tick 8 (the crate screenshot, tick 7, is replaced by an empty scene: the shelf panel and the record are gone and the display text changes) and at tick 37 (the plain disc becomes the record with rings, label and arm).

### The eject, tick for tick

The eject is `load + load[::-1][14:] + [crate] x 6`, so it IS the load reversed by construction, and the GIF agrees: every eject frame is the mirror frame of the load, the same pixels, with the same delay (the 4-tick run of the cover on the bay shows as the 330 delay again). The plan in ticks, from the rest (the arm needs no swing in the prototype: it is at rest in every picture, so the "arm's existing swing to rest" is not in the GIF and happens before tick 38):

| Eject tick | Load tick | Step |
|---|---|---|
| e0, e1 | 38, 37 | dim in 25 %, then 50 %, over the seated record with rings, label and arm and the bay cover under the dither |
| e2 | 36 | lift 1: the plain 125 disc, shadow 0; the rings and the label are gone (the arm stays, under the dither), the dither stays at 50 %, the cover above it |
| e3 | 35 | lift 2: shadow 1 |
| e4 to e9 | 34 to 29 | shrink 6: d 125 at shadow 2, then 122, 114, 104, 93, 85 |
| e10 to e17 | 28 to 21 | into the sleeve 8: d 82 moving right under the cover |
| e18 to e21 | 20 to 17 | the cover on the bay for 4 ticks (the hold, 3, and the cover's last position) |
| e22 to e28 | 16 to 10 | cover back, positions 7/8 down to 1/8 |
| e29, e30 | 9, 8 | dim out 50 %, then 25 %, the cover at the crate rect (46, 80, 108) with its `ink` border, the shelf panel NOT yet drawn |
| e31 onwards | 7 to 0, then 6 more | the crate (shelf panel, record gone, the real display text): 14 ticks in the GIF |

Where it is not an exact mirror: the eject starts from the rest picture, so tick 38 is the first eject tick (the 14 rest ticks are not mirrored); in the load the cover under the dither only appears on dim-out ticks (37, 38) and in the eject the same two ticks come first, so the bay cover is dithered at the START of an eject and not at its end; and the crate shown at the end is the screenshot of the shelf with its real display text, so the shelf panel returns on the first UNdimmed tick (tick 7), not under the cover on "the last frame" as the design text says.

### Where the GIF differs from the design text (the GIF governs; the design is not changed here)

1. Hold: 3 ticks (the cover is on the bay for 4 identical ticks: its 8th position and the 3 of the hold) against the table's 1. The load is 31 ticks (2 + 8 + 3 + 8 + 6 + 2 + 2), not about 29.
2. The shelf panel is gone from the first DIM tick (tick 8), not from the first cover frame; the crate screenshot is replaced as a whole at tick 8.
3. The rings (and label and arm) of the seated record show on the first dim-out tick (tick 37), not on the last drop frame (tick 36): the two drop ticks have the plain disc.
4. The disc in flight has no label and no rings, and its label hole is see-through (tick 28 shows the dithered chassis through the hole, ticks 29 to 35 the `ink` shadow, tick 36 the dithered platter). The amendment (the vector label visible for the whole trip) replaces this: it is a decided departure, not a GIF floor.
5. The dither covers rows 0 to 299 in the GIF; the decision is below `topBar` only (a shortcut, listed below).
6. In the eject the shelf panel appears on the first undimmed tick, after the dim-out, not "under the cover on the last frame" of the cover's climb.
7. The bay cover is under the dither on the two dim-out ticks of the load (and the two dim-in ticks of the eject) and above it on every tick between; the design text says the moving cover is above the dither and says nothing of the bay cover at the ends.
8. The prototype's rest frames (39 to 52) draw the bay cover with its 1 px `ink` border; the real bay draws none (5.69b below). A real finding for the maintainer, not decided here.

### The prototype's shortcuts, confirmed in the pixels (each one is not to be reproduced, and 5.69's decisions already name it)

- The dimmed top bar: at tick 9 the 50 % cells of rows 0, 1, 8, 15, 16, 17 and 299 are all `ink` (100 %), against 5 to 7 % at the undimmed tick 7. All 300 rows are dithered.
- The NEAREST discs: `recBody.resize((dd, dd), NEAREST)` of `record.png` (generator line 32), then x3; the crude look is in `59-k30.png`.
- Sub-art-pixel placement: the cover's left edge at 3x is 145, 165, 193, 225, 257, 285, 305 on cover ticks 10 to 16 (4 of 7 not on a multiple of 3), its size at 3x is 321, 312, 299, 285, 271, 258, 249 (299 and 271 are not multiples of 3), and the disc box at 3x is (65, 596), (61, 519), (57, 418), (53, 318), (49, 241), (48, 210), with 5 of those 6 boxes having an edge off the art grid; the cover is `LANCZOS` resized to those sizes.
- The stale display text: across the 31 trip ticks 0 of 3,496 never-dithered display cells differ (tick 8 equals tick 38), and 363 differ between the crate (tick 7) and tick 8: every picture carries "LYKE MIIKE - Myke Towers", "Needle up on side B" and "0:15 of 17:25" of one screenshot.
- The scene hacks: `d.ellipse((16*S, 70*S, 141*S-1, 195*S-1), fill=shade)` (the record's 125 circle) and `d.rectangle((101*S, 206*S, 188*S-1, 292*S-1), fill=shade)` (art x 101 to 187, y 206 to 291), the arm drawn into the picture with `add_arm(scene)` (pose 34) before the cover and the disc, and the base picture is a screenshot of an earlier tip (`46-now.png`).

### The shapes the prototype uses and that ARE reproduced

- Bayer matrix `B = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]`, indexed `B[y % 4][x % 4]` on art pixels from (0, 0): threshold 4 gives `ink` where x and y are both even (25 %), threshold 8 where x + y is even (50 %); the 4x4 matrix reduces to the 2 x 2 tiles of decision (4).
- The moving cover's border: an `ink` rectangle one art pixel (3 px at 3x) outside the cover on every side, the cover pasted over it. The border box is therefore (45, 79, 110) at the start and (103, 208, 84) on the bay.
- The shadow: a full `ink` ellipse as large as the disc, `shadow` art pixels below it, drawn before the disc, and it fills the disc's label hole (the disc is `record.png` with a transparent 39 px hole), so the hole shows `ink` while the shadow is 1 or 2.
- Draw order: the dither, then the cover over the disc while it comes out (ticks 21 to 28), then the disc over the cover while it grows and drops (29 to 36).

### The frame plan 5.69d to 5.69n implement

- Constants: `DIM_TICKS` 2, `COVER_TICKS` 8, `HOLD_TICKS` 3 (a minimum; the load waits here for the data), `OUT_TICKS` 8, `GROW_TICKS` 6, `LAND_TICKS` 2. A load is `2 + 8 + 3 + 8 + 6 + 2 + 2` = 31 ticks at least, an eject the same 31 reversed, a disc change `2 + 6 + 8 + 8 + 6 + 2` = 32 ticks (the eject's lift, shrink and into-the-sleeve, then the load's out, grow and drop, with no hold, no cover trip and no dim: the same 32 as the design text, derived from it because the prototype has no disc change).
- `record-size`: 6 discs at 82, 85, 93, 104, 114 and 122, and (Q1, Recommended) the 6 matching label rings, 12 frames of one sheet. The 125 disc is the existing `record` and its ring the existing `label-ring` frame 0.
- Timing slack: every count above is a floor, the tests are lower bounds (`>= 3` hold ticks, never `== 80 ms`) and the structural counts stay exact (2 dither levels in order, 8 cover positions, 6 grow sizes, 2 landing ticks, 32 ticks in a disc change, 12 frames in `record-size`).

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69b measured from source and the built sprites (the real app under the trip), 2026-12-13

No dev server and no Tauri app were launched (the machine is low on memory; the orchestrator runs the live checks). Everything below comes from the app's own source evaluated by Node (`elepe-work/tools/real-geometry.mts` with the loader hook `ts-register.mjs`, which imports `textMetrics.ts`, `crateLayout.ts` and `layout.ts` as they are), from `ui/src/assets/sprites/*.png`, `manifest.json`, `design/art/layout.json`, the scene and shelf CSS, and from real 3x captures already on disk (`62-5j3-cued.png`, `63-5j3-centred.png`, `46-now.png`, `40-5j1b-start.png`, `83-flip-live-v1-BA.png`). Items (1) and (3) name a DOM box and `elementFromPoint`, which only a live DOM can confirm; the source answer is below and a ready probe is `elepe-work/tools/probe-5-69b.js` (the live remainder is listed at the end), so 5.69b stays OPEN.

### (1) The crate cover rect, in art pixels (from the source)

The crate is the first thing in the shelf panel (`sleeveBack` rect x 10, y 64, w 180, h 170, `.panel` border 1 + padding 3 = `PANEL_EDGE` 4, so the inner box is (14, 68, 172 x 162)). Rows, top to bottom with a 2 px gap: the announce line (`line`), the cover (a `--crate-cover` square, `align-self: center`, `box-sizing: border-box`), the two key rows, the status line. So the button box is `x = 14 + (172 - cover) / 2`, `y = 68 + line + 2`, and it holds a 1 px `ink` border (`.sleeve-button`, padding 0 in `.crate__cover`) around the picture. The text metrics come from `textMetrics(scale, face)`:

| Scale | Face | line | key | cover | Button box (x, y, w, h) | Picture inside the border (x, y, size) |
|---|---|---|---|---|---|---|
| 2x | pixel | 14 | 18 | 90 | (55, 84, 90, 90) | (56, 85, 88) |
| 2x | accessible | 15 | 19 | 86 | (57, 85, 86, 86) | (58, 86, 84) |
| 3x | pixel | 9 | 13 | 110 | (45, 79, 110, 110) | (46, 80, 108) |
| 3x | accessible | 10 | 14 | 106 | (47, 80, 106, 106) | (48, 81, 104) |
| 4x | pixel | 14 | 18 | 90 | (55, 84, 90, 90) | (56, 85, 88) |
| 4x | accessible | 15 | 19 | 86 | (57, 85, 86, 86) | (58, 86, 84) |

- The doc comment of `crateLayout` (90 / 110 / 90 and 86 / 106 / 86) is right. All four covers are even, so the box is on whole art pixels at every scale (172 - cover is even).
- The prototype's crate cover (46, 80, 108) at 3x IS the picture inside the real button's border at 3x pixel face, and its moving cover's 1 px `ink` border outside it makes the box (45, 79, 110) = the real button box. The two readings differ by the 1 px border: the origin of the trip for 5.69c is either the button box (the border included, as the prototype's border sits on it) or the picture. Not decided here.
- An album with no cover image: the button keeps its box (`--crate-cover` square, `shade` face, `ink` border); the title, artists and tracks inside it are `display: none`, so the box is a bordered `shade` square, as decision (3) says. An album with a cover: the image fills the picture rect (`height: 100%`, `object-fit: cover`).
- With the History panel showing: the crate is `hidden` (`display: none`, App keeps both mounted), so its button has no box; the rect is arithmetic only. The put-on keys exist only in the crate and in an open sleeve (`ShelfContainer` and `SleeveView`, App line 114): the History panel has none. But the eject returns to whichever panel `showHistory` selects, and App keeps that state while the panel is hidden, so after an eject with History selected the History panel appears at the end, not the crate, while the cover would have climbed to the crate rect. And a put-on from an OPEN sleeve starts a trip whose cover sits over the open sleeve, not on the crate button. Both are facts for 5.69c and 5.69o and for the maintainer; not decided here.
- Scale 1x (not a window size of the app, for completeness): pixel line 27, cover 38, button (81, 97, 38, 38); accessible line 29, cover 30, button (85, 99, 30, 30).

### (2) The real pixels under the trip (the idle empty scene)

`elepe-work/g3/round2/85-real-idle-3x.png` is the real idle scene at 3x, composed from the shipped sprites in `SceneView`'s own layer order (chassis, strobe frame 5, arm base, lever frame 1, the arm's shadow frame 34 as `shade` off the platter and `ink` on it, the arm frame 34, the target light frame 1; no record, no cover, no DOM controls, no panel). It is cross-checked against the real 3x capture of a cued record (`62-5j3-cued.png`): the arm area (x 140 to 198, y 60 to 199) differs in 19 of 8,260 pixels, all at x 140 to 141, the edge of the record. Per-region colours (art pixels):

| Region | Pixels | Colours |
|---|---|---|
| The record's 125 px circle (the prototype's `shade` ellipse; the platter inside the strobe band) | 12,257 | `ink` 100 % |
| of which the label hole (x 59 to 97, y 113 to 151) | 1,201 | `ink` 100 % |
| The strobe band (62.5 < r <= 68.5 from the spindle (78.5, 132.5)) | 2,464 | `shade` 64.7 %, `ink` 23.5 %, `sage` 9.8 %, `mist` 1.9 % |
| The platter rect (10, 64, 137 x 137) | 18,769 | `ink` 68.4 %, `sage` 22.7 %, `shade` 8.6 %, `mist` 0.3 % |
| The bay recess interior (x 101 to 187, y 206 to 292; the prototype's `shade` rectangle is x 101 to 187, y 206 to 291) | 7,569 | `shade` 100 % |
| The bay cover area (104, 209, 82 x 82) | 6,724 | `shade` 100 % |
| The recess margin round the cover | 845 | `shade` 100 % |
| The route of the out phase (x 22 to 104, y 209 to 290; the keys, fader and plate are DOM over it) | 6,724 | `sage` 74.2 %, `shade` 15.4 %, `ink` 8.3 %, `mist` 2.0 % |

- The real recess is `shade` all the way: the real capture `62-5j3-cued.png` shows `ink` at x 100, `shade` at 101 to 103, the cover from 104, `shade` at 186 and 187, `mist` at 188 and `ink` at 189. The chassis' bay outline is `ink` at x 100 and y 205, the lip `mist` at x 188 and y 293, the closing `ink` line at x 189 and y 294.
- So the prototype's empty-bay rectangle is what the real chassis already draws; only the platter differs (the prototype's `shade` ellipse against the real `ink` circle, 12,257 px).
- Against the real `ink` platter the 125 disc is `ink` 10,028 of its 11,056 opaque pixels (90.7 %), the rest being 907 `shade` and 121 `sage` glint pixels, and its shadow is `ink`: only those 1,028 glint pixels (9.3 %) are visible on it. Over the chassis face (the route) and the strobe band the `ink` disc is visible.

### (3) What the cover and the disc pass over, and the stacking (from the CSS)

Everything in the device is placed absolutely in one root stacking context: `.device` (relative), `.scene` (absolute) and `.turntable` (absolute) have no `z-index` and none creates a context, so every layer below competes in the page's one context, in this order back to front:

1. `z-index: auto`, in document order: the scene's layers (chassis, bay cover, flip mat and shadow, record, flip, rings, sheen, strobe, label, label ring), then the turntable's DOM controls (the Drop/Lift key, the strip, the display, the plate, the fader, the bay's `.sleeve-bay` button), then the shelf panel (`.device__panel`, hidden during a trip).
2. `z-index: 1`: `header.top-bar` (earlier in the document than `main`), then `.scene[data-squash] .scene__disc` and `.scene__flip-shadow` (the flip's raised record).
3. `z-index: 2`: `.scene__over` (arm base, cue lever, the two arm shadows, the arm, the target light), `.sleeve-back` and `.sleeve-flap`.
4. `z-index: 3`: `.settings` (rendered by `TopBarContainer`, earlier than `main`).

What the trip crosses (bounding-box intersection of the prototype's boxes with the layout rects, by tick; the cover includes its 1 px border and the disc its shadow):

| Control (rect) | Cover | Disc |
|---|---|---|
| top bar (1, 1, 198 x 15) and display (10, 20, 180 x 40) | never | never |
| the shelf panel (10, 64, 180 x 170, hidden during a trip) | 8 to 37 | 21 to 36 |
| the strip (`actionsRect` 10, 204, 86 x 31) | 11 to 15 | 21 to 33 |
| the fader (10, 238, 86 x 15) | 13 to 15 | 21 to 31 |
| the Drop/Lift key (10, 256, 34 x 28) | never | 26 to 30 |
| the plate (49, 262, 46 x 16) | 15 | 21 to 30 |
| the bay button (100, 205, 90 x 90) | 11 to 37 | 21 to 32 |
| the arm base (148, 63, 42 x 42), pixels | 8 to 11 | never |
| the target light (178, 178, 8 x 12), pixels | 15 | never |

- The overlay must be above every DOM control (all `z-index: auto`), so at least 1. The cover also covers pixels of the arm (42 px), its shadow (10 px) and the arm base (91 px) at ticks 8 and 9 and the arm and its shadow up to tick 14 (up to 233 and 85 px), and 2 pixels of the target light at tick 15, all `z-index: 2` layers; the prototype draws the cover above them. The prototype also dithers the arm (it is part of the picture), and the arm layers are `z-index: 2`. So the overlay needs `z-index` 3 or more (or 2 with a later place in the document) to be above `.scene__over`, and then it is level with `.settings` (3, earlier in the document, so the overlay would paint over an open settings panel while a trip is running) and above the top bar (1) wherever they overlap, which is why the dither's rect has to exclude the top bar by its own clip, not by stacking.
- The arm layers are hidden (`covered`) whenever the state is not a record and not ejecting, so on a load the arm is not drawn at all until the record state arrives; the prototype shows the arm at rest through the whole trip (5.69o).
- Not measurable without a live DOM: `elementFromPoint` along the route (listed in the probe).

### (4) The parked arm (pose 34), its shadow and the arm base against the disc

No overlap with the disc or its shadow on any tick: the nearest arm pixel is 84.6 px from the spindle, the shadow's 89.1, the base's 82.7 (the 125 disc has radius 62.5, its shadow 64.5); the lever (106.6) and the target light (110.9) are farther. The union of every disc and shadow of the trip against the five parts is 0 pixels. The only overlap is the cover with the arm (item 3), so nothing STOPs.
- Arm frame 34 pixels: x 149 to 177, y 62 to 182 (846 px); its shadow x 151 to 179, y 67 to 184 (294 px); the base x 149 to 189, y 64 to 104 (1,318 px).

### (5) The device body and the title bar

- The title bar is the DOM `header.top-bar.placed` of `TopBarView`, rendered by `TopBarContainer` as a sibling BEFORE `<main className="device">` (outside the device's main element), at the `topBar` rect (x 1, y 1, w 198, h 15), `z-index: 1`, `data-tauri-drag-region`; the chassis draws the bar's strip itself (`shade`, rows 2 to 15, with the `ink` outline at row 0, the `mist` highlight at row 1 and an `ink` separator at row 16, then a `mist` highlight at row 17).
- The device body below the top bar is rows 16 to 299 (the `topBar` rect ends at y 16), x 0 to 199. The chassis outline is `ink` at x 0 and 199 (with the `mist` lit edge at x 1) and y 0 and 299.
- The window is transparent and undecorated (`tauri.conf.json`: `transparent: true`, `decorations: false`, `shadow: false`) and the chassis has 40 clear pixels, the four rounded corners (10 each: row 0 x 0 to 3 and 196 to 199, row 1 x 0 to 2 and 197 to 199, row 2 x 0 and 1 and 198 and 199, row 3 x 0 and 199, and the mirror rows 296 to 299). The prototype's dither covers them (it is painted on a screenshot); a full-canvas dither would draw `ink` dots on the transparent corners, so the dither's rect has to stop at the chassis' opaque pixels (5.69j).

### (6) The cover in the bay

`bayCover` = (104, 209, 82 x 82) (`BAY_INSET` 4 inside the 90 px bay at (100, 205)). The bay draws no border round the cover: the recess is `shade` all round it (3 px at the left and top, 2 at the right and bottom), `.scene__cover` has no border, and the real captures show `shade` at x 101 to 103 and 186 to 187. The prototype's bay cover has a 1 px `ink` border (its rest frames 39 to 52 too), so the load's last frames and the eject's first show a border that the real rest state does not have (Q4 below).

### (7) The `record` sprite and the label

- `record.png` is 125 x 125 with 11,056 opaque pixels (`ink` 10,028, `shade` 907, `sage` 121), a transparent 39 x 39 label hole (1,201 px, x 43 to 81 and y 43 to 81 in the sprite), and clear corners. In the scene the hole is x 59 to 97, y 113 to 151, exactly the label rect (59, 113, 39 x 39).
- `label-ring.png`: 3 frames of 39 x 39 (full 229 px, 70 % 200 px, 35 % 170 px), the four tones.
- At the six sizes the hole at the record's proportion is 25.6, 26.5, 29.0, 32.5, 35.6 and 38.1 px, never a whole number, and the full ring's recipe (`ink` outline, lit ring, spindle cap) has to be redrawn at each, which is Q1.

### Evidence for the three questions (no answer is given here)

- Q1 (the label ring on a travelling disc): the ring exists only at 39 px (`label-ring` frame 0); the six discs need holes of 26, 27, 29, 32, 36 and 38 px if rounded (25.58, 26.52, 29.02, 32.45, 35.57 and 38.06), and the clip derives from the ring's interior (`labelClip.ts`), so without a ring at a size there is no art to derive the clip from. In the prototype the disc in flight has a see-through hole (shadow `ink` or what lies under), so there is nothing to match there. The scene's label is clipped by `labelClipPath(frame)`, one rectangle per art pixel row.
- Q2 (the empty platter and bay): the real idle platter inside the strobe band is `ink` 100 % (12,257 px, composed from the sprites and consistent with the live finding of 5.68t); the real bay recess is already `shade` 100 % (7,569 px), the same as the prototype's rectangle, which is one row shorter (y 206 to 291 against the real 206 to 292); so the prototype's bay look needs no mat, only the platter does. The `ink` disc and `ink` shadow are 90.7 % and 100 % invisible on the `ink` platter (item 2).
- Q3 (the disc change has no prototype): every tick of it exists in the prototype at the same geometry (the lift, shrink and into-the-sleeve are the eject's, the out, grow and drop the load's), 32 ticks as the design says. What the prototype does not show is the disc change over the REAL bay cover, which has no 1 px border while the prototype's moving cover has one on every tick (item 6): a disc change that keeps the sleeve in the bay shows the borderless bay cover while the disc comes out from under it, and a cover trip that returns to the border shows the border.

### New for the maintainer (not among Q1 to Q3, not decided here)

- Q4 (the border of the bay cover at rest): the prototype's rest frames draw the bay cover with a 1 px `ink` border; the real bay draws none. The approved prototype is the floor, so the border would be new chassis-side art at rest (a decision of the bay, not of the trip), or it appears only while a trip runs, or the rest keeps today's borderless cover and the border is only on the moving cover. Recommended: keep today's rest state and the prototype's border on the moving cover, so the trip hands over a borderless cover at the bay on the first dim-out tick and takes it back on the first dim-in tick of an eject; report it at the live check.
- The History and open-sleeve cases of item (1).

### Left open in 5.69b, for the orchestrator (one CDP session, about ten minutes)

With the app logged in and at least one album with a cover and one without (the shelf's crate showing): at 2x, 3x and 4x, in the pixel face and in the accessible face, run `CDP_PORT=9222 node cdp.mjs eval "$(cat probe-5-69b.js)"` from `elepe-work/tools` and compare `crateCover.rect` and `crateCover.picture` with the table of item (1) (the expected numbers are there; any difference of a pixel is the finding); once more with the History panel showing (`hiddenByHistory` true, no box); and read `stack` and `hits` (the computed `z-index` of every layer and the element under the route's points) against item (3). Then 5.69b can be ticked and `crateCoverRect` (5.69c) is checked against the numbers.

### Work unit evidence (5.69a and 5.69b)

| Evidence | Value |
|---|---|
| Focused test command and exact result | N/A: measurement tasks, no product code and no test. The scripts ran to exit 0 (`python tools/measure-proto4.py`: 53 load ticks and 53 events; `python tools/measure-proto3.py`: 59 pixel-identical runs = the GIF's 59 frames, 98 ticks; `node --import ts-register.mjs real-geometry.mts`: the table of item (1)). `git diff --stat -- ui src-tauri crates` is empty. |
| Runtime harness command/scenario and exact result | The generator re-run in memory against the GIF (above); the real app by source and sprites, with the live remainder of 5.69b written down for the orchestrator. |
| Rollback boundary | `openspec/changes/surco-v1-foundation/apply-progress.md` (this section) and the two checkboxes in `tasks.md`; the scripts and the 85- images are outside the repository. |

### Status

5.69a ticked. 5.69b NOT ticked: every item has its number, but items (1) and (3) name a DOM box and `elementFromPoint` that need the live probe above. Nothing blocks 5.69c (it can use the arithmetic of item (1) and is checked live by 5.69q), 5.69d (sizes 82, 85, 93, 104, 114, 122) or 5.69e. Nothing in the GIF contradicts the design's order, so no STOP.

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69c the crate cover rect, 2026-12-13

`crateCoverRect(m: TextMetrics): Rect` in `ui/src/features/shelf/crateLayout.ts`, pure arithmetic over `crateLayout`, `panelRects.shelf` and `PANEL_EDGE`: `x = panel.x + PANEL_EDGE + (PANEL_INNER_WIDTH - cover) / 2`, `y = panel.y + PANEL_EDGE + m.line + m.gap`, `w = h = crateLayout(m).cover`. It derives at every scale and face, so the STOP condition did not fire.

- The rect is the BUTTON box (the 1 px `ink` border of `.sleeve-button` included), the square `--crate-cover` sizes, not the picture inside it. The picture is the rect inset by 1 on every side, which is the prototype's cover (46, 80, 108) at 3x pixel face; the prototype's moving cover border (45, 79, 110) is the button box. The six numbers pinned are those of 5.69b item (1): 2x pixel (55, 84, 90), 3x pixel (45, 79, 110), 4x pixel (55, 84, 90), 2x accessible (57, 85, 86), 3x accessible (47, 80, 106), 4x accessible (57, 85, 86). The live probe of 5.69b still has to confirm them against the DOM (5.69q does, with a pixel comparison).
- Evenness: `crateLayout(m).cover = min(172, 162 - (4 line + 16))` is even whenever the clamp does not bite, and 172 is even, so `(172 - cover) / 2` is whole at 1x to 4x in both faces (a test runs 1x to 4x).
- Facts for 5.69f and 5.69o, not decided here: with the History panel selected an eject ends on the History panel while the cover would have climbed to the crate rect, and a put-on from an open sleeve starts the cover over the sleeve, not on the crate button (5.69b item 1).

RED (seen failing with "crateCoverRect is not a function", 18 tests across two files): `crateLayout.test.ts` "is the cover's square at the measured numbers" (six, one per scale and face), "has the side crateLayout gives the cover, square", "lies inside the shelf panel's inner box and clear of the key rows", "is centred on the panel's inner width", "is made of whole art pixels at every scale and face, 1x to 4x", "follows the metrics: the accessible face moves it as it moves the cover", "is pure"; `CrateView.test.tsx` "draws the cover on the side of crateCoverRect" (six, the pin `--crate-cover` equals the rect's side; it could only fail because the function did not exist, and it holds the moment the function does). GREEN: the same 18 pass, `src/features/shelf` 137 of 137.

### Work unit evidence (5.69c)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/shelf`: 10 files, 137 tests passed (RED run: 18 failed, 26 passed). |
| Runtime harness command/scenario and exact result | N/A: a pure function, and jsdom has no layout; the position is proved by the live check 5.69q. Gates: `pnpm test` 170 files, 3,485 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Rollback boundary | `ui/src/features/shelf/crateLayout.ts`, `crateLayout.test.ts`, `CrateView.test.tsx`, this section and the 5.69c checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69d at its ART GATE, 2026-12-13

Generator and tests written RED then GREEN, `pnpm -C ui art:gen` run, then STOPPED: `art:approve`, `art:build`, the manifest, the sprite pins (`sprites.test.ts` at 22 sheets) and the commit wait for the maintainer's approval. 5.69d is NOT ticked and nothing of it is committed.

### What was built

- `ui/scripts/art/draw.mjs`: `roundMask(canvas, cx, cy, diameter)`, a round shape of any diameter. Odd is the existing midpoint `discMask`; even is centred on the middle of two columns and rows (the pixels whose centres lie within half the diameter, the rule `rings-squash` uses for even ellipses), with the L-shaped seam corner dropped as `circlePoints` does (only diameters 10 and 58 have one up to 126). No outline orphan or doubled corner at any diameter 3 to 126.
- `record.mjs`: the recipe is `drawDisc(cell, size, hole)`; the sheen radii scale by size / 125; `draw` is `drawDisc(125, 125, 39)` and its pinned hash is unchanged (`9dc83e0d...`).
- `label-ring.mjs`: the full ring is `drawRing(size)` and `spindleDiameter(size)` (the cap's 5 / 39 share at the ring's parity: 4, 3, 3, 4, 4, 4 at 26, 27, 29, 32, 36, 38; 5 at 39); frame 0 of `label-ring` is unchanged (`2f9b8d2e...`).
- `record-size.mjs` (new, registered after `rings-squash`; the registry is 22): `DISC_SIZES` [82, 85, 93, 104, 114, 122], `RECORD_SIZE_FRAMES` {disc 0, ring 6}, `labelSize(size)` (39 x size / 125 at the size's parity: 26, 27, 29, 32, 36, 38; 39 for 125). 12 frames of 125 x 125 anchored on (62, 62): frames 0 to 5 the discs, 6 to 11 their rings. Even sizes sit on 61.5 as the `flip` bodies do.
- `design/art/README.md` gains the `record-size` row. The other 21 generated PNGs are byte for byte as before (`git status` shows only `record-size.png` new).

Sheet pixel hash (pinned in `record-size.test.ts`): `9a41b13600c079dcbfa024c4cda886ed9b3a6a2919ce3f13065f6d30004ba8a4`. File: `design/art/generated/record-size.png` (1,500 x 125).

### RED then GREEN

RED (seen failing for the missing function or module): `draw.test.ts` "round shapes of any diameter" (5), `record-size.test.ts` (the whole file, module missing), `record.test.ts` (2 pins on `drawDisc`), `label-ring.test.ts` (2 on `drawRing` and `spindleDiameter`), `index.test.ts` and `mockup.test.ts` (22 sheets). GREEN: the same, plus a mutation check (the sheen's radii left unscaled fails 5 record-size tests). The preview numbers the tests do not pin are below.

### The prototype comparison (the prototype's disc is `record.png` resized NEAREST to the size, as `load-proto.py` `disc()`; previews 85-record-size-vs-proto.png)

| Size | Pixels, generated / proto | Rim pieces, generated / proto | Orphans (ink, shade, sage), generated / proto | Sheen pixels (isolated), generated / proto | Hole px, generated / proto | Differ: only generated / only proto / tone differs |
|---|---|---|---|---|---|---|
| 82 | 4,744 / 4,736 | 1 / 1 | 0,0,0 / 0,0,0 | 278 (0) / 296 (2) | 540 / 524 | 40 / 32 / 354 |
| 85 | 5,084 / 5,112 | 1 / 1 | 0,0,0 / 0,3,1 | 308 (0) / 316 (0) | 569 / 561 | 16 / 44 / 414 |
| 93 | 6,112 / 6,124 | 1 / 1 | 0,0,0 / 0,3,1 | 376 (0) / 400 (2) | 665 / 673 | 24 / 36 / 468 |
| 104 | 7,680 / 7,672 | 1 / 1 | 0,0,0 / 0,0,0 | 456 (0) / 488 (2) | 812 / 828 | 40 / 32 / 520 |
| 114 | 9,196 / 9,172 | 1 / 1 | 0,0,0 / 0,3,1 | 558 (0) / 558 (0) | 1,020 / 1,000 | 72 / 48 / 668 |
| 122 | 10,560 / 10,520 | 1 / 1 | 0,0,0 / 0,0,0 | 640 (0) / 650 (0) | 1,124 / 1,124 | 40 / 0 / 1,150 |

Reading: silhouettes differ by 40 to 120 rim pixels (the generated rim is the midpoint circle, the prototype's the resampled steps); the lit rim (sage) is 79, 80, 88, 99, 110, 118 pixels against 52, 55, 63, 83, 105, 117 (the generated lit arc is complete, the prototype's is thinned at the small sizes); the sheen is a clean checkerboard (no isolated pixel; the prototype has 2 isolated at 82, 93 and 104 and stray shade and sage orphans at 85, 93 and 114); the label hole is a true circle of the label's size (26 to 38 across) while the prototype's is whatever the resample gives (524 against 540 px at 82). The tone differences of 354 to 1,150 are the sheen's checkerboard phase and the wedges' own bevel, not a defect. No size is worse than the prototype's by these measures.

### Label rings (preview 85-record-size-rings.png)

Revision 2 (maintainer feedback at the gate): the first sheet (hash `37fe062b...`) left single clear pixels at the rings' diagonal stair steps, which the clip (every clear pixel the ring encloses) covered, 20, 8, 16, 8, 8 and 0 pixels beyond the 4-connected interior for rings 26, 27, 29, 32, 36 and 38, so the label showed through the ring's diagonals next to the disc's ink body; on the 39 px ring they stay out of the clip (5.68n). `record-size.mjs` now paints those pixels `ink` in frames 6 to 11 (`fillGaps`: every clear pixel a ring encloses that a flood from beside the spindle does not reach by a side). Gap pixels inked per ring: 20, 8, 16, 8, 8, 0. Frames 0 to 5, `record` and `label-ring` are unchanged. New sheet hash `9a41b13600c079dcbfa024c4cda886ed9b3a6a2919ce3f13065f6d30004ba8a4`. RED first: 'a clip that is its 4-connected interior and no disc-hole pixel left uncovered' and 'every pixel a ring adds to fill a diagonal gap is ink, and there are as many as the plain ring leaves' (10 failed, 122 passing as it has no gap), then GREEN.

At every size the disc's clear hole still equals the ring plus the ring's clip hole exactly, now with the clip the 4-connected interior (540 = 168 + 372, 569 = 153 + 416, 665 = 173 + 492, 812 = 192 + 620, 1,020 = 216 + 804, 1,124 = 216 + 908); the ring and its clip lie wholly inside the disc's hole (0 pixels on the disc body); a solid test label the size of the ring's box, clipped by the clip, shows 0 pixels past the ring.

### Gates at the gate

`pnpm -C ui test` 3,536 passed, 4 skipped, 2 failed under load (`arm.test.ts` lifted-frames and `TurntableContainer.scene.test.tsx` "Playing: the shadow lifts", both green alone, 31 of 31); `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` clean; `art:check` "ok" (a generated sheet with no approval is only pending: `art:build` reports 21 approved, 1 pending, 0 stale and wrote nothing). No test is red only because of the pending sprite: `sprites.test.ts` stays at 21 until the sheet is approved and built.

### Deviations and notes

- `art:build` was run once by mistake as `pnpm art:build --help` and once as `node scripts/art/build.mjs` to read the status; with the sheet unapproved both only reported (21 approved, 1 pending) and changed no file.
- The preview named in the task text `85-record-size-context.png` (the discs set into `59-k22` and `59-k30`) is not made: the task for this attempt asked for `85-record-size-rings.png` instead.
- Spindle caps are in the label's proportion and smaller than 5 px on the small rings (3 px at 27 and 29, 4 px at 26, 32, 36, 38); a visible look the maintainer may veto.

### Work unit evidence (5.69d at its gate)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run scripts/art`: all pass except the pending-hash step now pinned (RED run: 10 failed; GREEN run after the pin: green). |
| Runtime harness command/scenario and exact result | `pnpm -C ui art:gen` writes `design/art/generated/record-size.png`; the three previews under `elepe-work/g3/round2/` (`85-record-size-sheet.png`, `85-record-size-vs-proto.png`, `85-record-size-rings.png`) from `scratchpad` script, numbers above. |
| Rollback boundary | `ui/scripts/art/draw.mjs`, `record.mjs`, `label-ring.mjs`, `record-size.mjs` and their tests, `index.mjs` and its test, `mockup.test.ts`, `design/art/README.md`, `design/art/generated/record-size.png`, this section. |

### 5.69d approved and closed (2026-12-13)

The maintainer approved the corrected `record-size` sheet (hash `9a41b13600c079dcbfa024c4cda886ed9b3a6a2919ce3f13065f6d30004ba8a4`, revision 2 with the ring gaps inked) on 2026-12-13. Done in this order: `pnpm -C ui art:approve record-size` (the machine clock had rolled past midnight and wrote 2026-12-14; `design/art/review.json` was set to 2026-12-13, the approval day), `pnpm -C ui art:build` ("22 approved, 0 pending, 0 stale"; wrote `ui/src/assets/sprites/record-size.png` and `manifest.json`), the pins in `sprites.test.ts` (22 sheets, `record-size` 12 frames) and the earlier count pins (`index.test.ts`, `mockup.test.ts`, already 22), then one commit.

Gates: `pnpm -C ui test` 171 files, 3,550 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. 5.69d is ticked in `tasks.md`. The tests that read the built sprite (5.69e) are the next commit.

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69e the size table and the label clip of every size, 2026-12-13

`ui/src/features/turntable/motion/recordSizes.ts` is where each frame of `record-size` is, as `flipFrames.ts` is for `flip`: `DISC_SIZES` (82, 85, 93, 104, 114, 122), `RECORD_SIZE` (125, the `record` sprite, not in the sheet), `labelSize(size)` (26, 27, 29, 32, 36, 38; 39 for 125), `discSizeFrame(size)` (0 to 5) and `ringSizeFrame(size)` (6 to 11), both `null` for a size outside the six (the record included), `discBox(size, centre)` and `cellOffset(n)`. The app does not import the generator: the test reads `DISC_SIZES`, `labelSize` and `RECORD_SIZE_FRAMES` from `record-size.mjs` and the built manifest and sprite.

- `discBox(size, centre)` is `size` square with `x = round(centre.x - size / 2)` (a half pixel goes to the next pixel, right or down), which reproduces the box left and top of every tick of the 5.69a plan (22/199, 21/173, 19/139, 17/106, 16/80 for the grow sizes, 94 and 22 for the first and last out tick) and gives the record's rect at its seat (78.5, 132.5). `cellOffset(n) = floor((125 - n) / 2)` is where a shape `n` across starts in the sheet's 125 px cell, so the cell of a frame is placed at `box - cellOffset(size)` and the drawn disc lands on the box exactly (a test reads the built sprite's opaque extent of every disc and ring frame). An even size sits half a pixel left of and above the cell's middle, as the flip bodies do; this helper is an addition to the five names of the task (5.69m needs it to place the cell), and it is pure arithmetic.
- `labelClip.ts` gains `sizeClipPath(size)`, `sizeClipPaths` and `SIZE_CLIP_IDS` (`elepe-label-clip-size-82` and so on, in the order of `DISC_SIZES`, none of the three `LABEL_CLIP_IDS`). The clip of a size is the 4-connected interior of that size's ring frame, one rectangle per art pixel row in fractions of the ring's own box (`labelSize(size)` square), derived from the generator's own drawing as `labelClipPath` is. `holeRows` was split into `holeRowsOf(side, clear)` (the flood, now starting from the row and column `floor((side - 1) / 2)`, which is the same pixel for the odd 39 and is the one `fillGaps` uses for the even rings) and `pathOf(rows)`; the paths of frames 0, 1 and 2 are byte for byte as before (the SHA-256 pins of frame 0 and, new, of frames 1 and 2). `sizeClipPath` throws a `RangeError` for a size with no ring, so the record's clip stays `labelClipPath(0)`.

RED (seen failing for the stated reason): `recordSizes.test.ts` "Cannot find module './recordSizes'" (the whole file), `labelClip.test.ts` "TypeError: sizeClipPath is not a function" (the whole file; the refactor of its helpers over a `Ring` and the new `covered(shapes, factor, shift, side, turn, among)` were written first and the 5.68n tests ran green again at GREEN). Tests: 'has the generator's six sizes', 'the first size is the bay cover's width and the record is the sixth step', 'gives the label of each size the generator's', 'puts the discs in frames 0 to 5 and the rings in frames 6 to 11', 'names every frame of the built sheet once', 'is null for the record' and for 12 other sizes, 'the frame of each size is a disc/ring of that size in the built sprite' (12), the four disc-box tests, 'has one id per size', 'is a clip of its own for each of the six sizes, narrower than the one before', 'has none for a size that is not one of the six', and for each of the six sizes 'equals the interior of that size's ring frame at every row', 'is exactly the 4-connected interior', 'covers no opaque pixel of its ring but the spindle's, and reaches no corner' and 'is in fractions of the ring's own box'; the R2-1 scan 'leaves no <archetype> label pixel outside the ring' for the six archetypes at the six sizes, every 15 degrees of a full turn (24 angles), seeds 1 and 2, only over the clip's pixels, with a companion 'would show the unclipped label past the ring at the corners' per size so the scan can fail. Pins green from the start: 'the flip's two squashed clips are unchanged' (frames 1 and 2, SHA-256 `08eeb7cc...` and `40271c26...`), the existing frame-0 pin, the generator-equality tests (they hold the moment the module exists). GREEN: `src/features/turntable/motion/recordSizes.test.ts` 35 tests and `src/features/turntable/scene/labelClip.test.ts` 145 tests pass (180).

### Work unit evidence (5.69e)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/scene/labelClip.test.ts src/features/turntable/motion/recordSizes.test.ts`: 2 files, 180 tests passed (RED: both files failed to load). Gates: `pnpm test` 172 files, 3,680 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Runtime harness command/scenario and exact result | N/A: pure functions over the built sprite; nothing draws a flight disc yet (5.69m to 5.69o). The sprite is read as the browser draws it, so a clip that drifted from the approved art would fail here. |
| Rollback boundary | `ui/src/features/turntable/motion/recordSizes.ts` and `recordSizes.test.ts`, `ui/src/features/turntable/scene/labelClip.ts` and `labelClip.test.ts`, this section and the 5.69e checkbox in `tasks.md`. `sprites.test.ts` needed no change. |

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69f the trip geometry, pure, 2026-12-13

`ui/src/features/turntable/motion/trip.ts`: the model of one tick, `Trip` (`dim` 0, 1 or 2; `cover` the moving cover's box or null; `disc` null or `TripDisc` (`size`, `box`, `shadow` 0, 1 or 2, `above`); `rings`; `away`), the pure `loadTrip(origin)` (31 ticks), `ejectTrip(origin)` (`loadTrip(origin).reverse()`) and `changeDiscTrip()` (32 ticks), and the floors `DIM_TICKS` 2, `COVER_TICKS` 8, `HOLD_TICKS` 3, `OUT_TICKS` 8, `GROW_TICKS` 6, `LAND_TICKS` 2, with `LOAD_TICKS` 31 and `CHANGE_DISC_TICKS` 32 derived from them. Nothing in it reads the shelf, the engine or the clock; every call builds fresh objects.

- Load, by tick index: 0 to 1 dim in (dim 1, 2; cover on the origin), 2 to 9 cover (smoothstep of i over 8 on x, y, w and h of the origin to `bayCover`, `Math.round`, the 8th exactly the bay), 10 to 12 hold (cover on the bay), 13 to 20 out (disc 82, centre x = bay middle less 82 x i / 8, y the bay middle's, box left 94, 84, 73, 63, 53, 43, 32, 22 as the 5.69a plan, shadow 0, behind the cover), 21 to 26 grow (the sizes of the sheet, 85, 93, 104, 114, 122 then 125, centre by smoothstep of i over 6 from (63, 250) to the record's middle (78.5, 132.5), boxes (22, 199), (21, 173), (19, 139), (17, 106), (16, 80), (16, 70) as the plan, shadow 2, over the cover), 27 to 28 landing (125 on the record's rect, shadow 1 then 0), 29 to 30 dim out (dim 2 then 1, no moving cover, the rings on, no longer away). Dim is 1 on tick 0, 2 on ticks 1 to 29 and 1 on tick 30. The rings are off on ticks 0 to 28 and on from 29; `away` is true on ticks 0 to 28. The sizes come from the sheet's table (`DISC_SIZES` and 125), not from the formula, and a test pins them to `82 + 43 x smoothstep(i / 6)`; 103.5 rounds to 104 by `Math.round`, as the sheet's 104.
- Eject: the load reversed, so it starts with the two dim-in ticks (dim 1 then 2) of the seated record with its rings on, no disc and no moving cover, lifts for 2 ticks (shadow 0 then 1, the rings off from the first one), shrinks 125 (shadow 2), 122, 114, 104, 93, 85, goes into the sleeve 8 (82, behind the cover, box left 22 up to 94), holds the cover on the bay, brings it back over 8 ticks and ends with the cover on `origin` under dim 2 then 1.
- Disc change: the eject's lift 2, shrink 6 and into the sleeve 8, then the load's out 8, grow 6 and landing 2, every tick with `dim` 0, the cover on `bayCover`, the disc present and `away` true; the rings are off on all 32 ticks.

RED (seen failing for the stated reason, the module `./trip` missing: "Failed to resolve import"): the 34 tests of `trip.test.ts`, among them 'a load is 31 ticks: dim in 2, cover 8, hold 3, out 8, grow 6, landing 2 and dim out 2, in that order', 'the dither is 25 % on the first tick, 50 % from the second through the first dim-out tick and 25 % on the second dim-out tick', 'the cover is on the origin on the dim-in ticks, reaches the bay on the 8th cover tick and stays on it through the hold', 'is not drawn by the trip on the dim-out ticks', '(b) puts the cover and the disc on whole art pixels on every tick, each square' (four origins), 'the cover's path never overshoots' (four origins), 'brings the disc out at size 82 through the sleeve's left edge, its right edge under the cover but on the last tick', 'draws the disc behind the cover on the out ticks and above it from the first grow tick', 'grows through 85, 93, 104, 114, 122 and 125, the 6th box being the record's rect', 'has the shadow 0 while the disc comes out, 2 on the 6 grow ticks, then 1, then 0', 'shows the rings on no tick until the landing and on from the first dim-out tick', 'is away from the platter from the first dim-in tick to the last landing tick', 'is the load's 31 ticks in reverse, tick for tick', 'brings the cover back ... and reaches the origin on the last eject tick', the disc-change tests (32 ticks as 2, 6, 8, 8, 6, 2; dither 0 and the cover on the bay; no hold; away from the first tick), '(c) keeps every box inside the device's art rect and the disc off the top bar' and 'is pure'. GREEN: 34 of 34. Mutation checks (each killed): landing shadows 1, 0 swapped (4 failing), `Math.floor` for the cover's x (1), the out shadow 0 changed to 1 (1).

### Notes for the later subtasks and the maintainer (nothing here changes the look or the timing the task fixes)

- The cover's box is the box of the whole moving cover, as the task text says: it starts ON `origin` (the crate button's box with its own 1 px `ink` border, 5.69c) and ends ON `bayCover` (82). The prototype's picture ends on the bay at 82 with its border OUTSIDE it (84), and starts at 108 with the border outside (110 = the button box). So with this model the picture inside a 1 px border is 2 px smaller than the prototype's at the bay (80 against 82) and the same at the crate; if 5.69k draws the border INSIDE the box the pickup at the crate is seamless and the bay end is one pixel tighter per edge, and if it draws the border OUTSIDE the box the bay end equals the prototype and the crate start grows by one pixel per edge. That is a one-line change of `coverTicks` (the end box grown by 1) or of the drawing, no count or timing; it is for 5.69k and the live check (5.69q) to settle, and is reported here and not decided.
- A disc change repeats one position at its turn at the sleeve: the eject's last `into the sleeve` tick (box left 94) and the load's first `out` tick (94) are the same tick, because the two parts are the approved ones and the count is 32. The disc is therefore still for one tick at the turn (a 2-tick dwell). Reported for the live check, since there is no prototype of it (Q3); removing it would make a 31-tick change or a different path.
- Decision (9) says the new side's rings show from the landing; the model follows decision (6) (the rings show from the first tick after the landing, as the prototype's first dim-out tick does) and has the rings off on the two landing ticks of a disc change too, so the rings appear on the first tick the scene takes over. Two ticks of a transition with no prototype; `incomingAt('changeDisc')` (5.69h) is the engine's own business.
- The dither's rect, the cover's border, the platter mat and the label are not in the model: `Trip` carries only the layers' state and the boxes; the overlay and the scene draw them (5.69j, 5.69k, 5.69m, 5.69n).

### Work unit evidence (5.69f)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/motion/trip.test.ts`: 1 file, 34 tests passed (RED: the file failed to load). Gates: `pnpm test` 173 files, 3,713 passed, 1 failed, 4 skipped, the one failure being the known flake `scripts/art/sheets/arm.test.ts` (the lifted frames, a 5 s timeout under load), which passes alone (21 of 21); `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | N/A: pure functions no code calls yet; the scene and the overlay that draw them are 5.69k to 5.69o. |
| Rollback boundary | `ui/src/features/turntable/motion/trip.ts` and `trip.test.ts`, this section and the 5.69f checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6a, `feat/m1-device-26`), 5.69g checkpoint after the art and the pure model (measured after 5.69f, 2026-12-13): the projection passes 1,700, recommend a split

- Measured at `aad4337` (the 5.69f commit; base `feat/m1-device-25` at `2b9783f`, which is the merge base): `git diff --shortstat feat/m1-device-25...HEAD -- . ':!*.png' ':!design/art/layout.json' ':!design/art/review.json' ':!ui/src/assets/sprites/manifest.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` is 22 files changed, 1,757 insertions and 78 deletions = 1,835 authored lines (insertions plus deletions, the exclusions of 5.68j and 5.68p, so `openspec` and the art PNGs are out). By commit, with the same exclusions: 5.69c (`875f15f`) 127 (3 files, 124 and 3), 5.69d (`47b63c4`) 700 (13 files, 669 and 31), 5.69e (`6455bef`) 497 (4 files, 453 and 44), 5.69f (`aad4337`) 511 (2 files, 511 and 0). Planned about 760 by subtask (5.69c ~80, 5.69d ~300, 5.69e ~180, 5.69f ~200) and 1,040 to 1,500 at history rates: the measured 1,835 is 2.4 times the subtask plan and about 20 % over the top of the history range (5.69d carries the draw primitives, two recipe refactors, the sheet, the gap fix of the maintainer's feedback and 336 lines of its own tests; 5.69e and 5.69f are 70 % tests). It is already above 1,700 and below the 2,000 ceiling.
- Projection by the rule of 5.69g: 1,835 + 2,500 (5.69h to 5.69p at history rates; 1,690 by subtask) = 4,335, past 1,700 and far past 2,000. By subtask alone (1,835 + 1,690 = 3,525) it is also past 2,000.
- Recommendation (from the text of 5.69g; the maintainer decides; nothing moved and 5.69g is NOT ticked): PR 5j-6a closes here, 5.69a to 5.69f (the measurements, the cover rect, the new sheet, the size table with its label clips and the pure trip geometry), 1,835 authored lines on `feat/m1-device-26`; the rest becomes the next PR on `feat/m1-device-27` (base `feat/m1-device-26`), and the parent entry 5.69 already proposes the cut 5j-6b = 5.69h to 5.69k (the sequences, the engine, the dither and the cover; about 850 by subtask) on `feat/m1-device-27` and 5j-6c = 5.69m to 5.69q (the disc, the label and the rings, the wiring, reduced motion and the live check; about 840) on `feat/m1-device-28` (base -27), with 5j-7 (5.70) moving to `feat/m1-device-29`. The move is a docs-only task of its own, as 5.66n, 5.68u and 5.68v were. The cost to state to the maintainer: PR 5j-6a changes nothing the user sees (a new sheet and pure functions no code calls yet), and 5j-6b on its own would show the dither and the cover moving with no disc until 5j-6c lands, as 5j-5c shipped the flip's art with no look until 5j-5e. The alternatives are a different cut (the disc layer, 5.69m, moved ahead of the cover, 5.69k, so that 5j-6b shows a disc) or one PR with the maintainer's `size:exception` at about 4,300 authored lines. If the maintainer keeps more in this PR, 5.69h onward follow here and 5.69l measures again.

## 5.69b live remainder (orchestrator, CDP), 2026-12-13

- Harness: `pnpm dev` with the WebView2 debug port, logged in, empty platter, shelf showing; `elepe-work/tools/probe-5-69b.js` run through `cdp.mjs eval` after each Settings change (sizes and faces switched by clicking the Settings controls).
- Crate cover, button box / picture inside the border, art px: 2x pixel (55, 84, 90) / (56, 85, 88); 2x accessible (57, 85, 86) / (58, 86, 84); 3x pixel (45, 79, 110) / (46, 80, 108); 3x accessible (47, 80, 106) / (48, 81, 104). All equal the 5.69b table and `crateCoverRect` (5.69c). 4x is not offered on this monitor (the Window size row cycles 2x and 3x), so 4x stays proven by arithmetic only.
- History showing: the crate cover is inside `[hidden]` (rect 0 x 0), confirming the 5.69b History case (an eject with History selected returns the cover to a hidden crate rect).
- Stacking at 3x: `.top-bar` z 1, `.scene__over` z 2, every other device layer and control z auto (`.display`, `.device__panel`, `.turntable__actions`, the fader, `.plate`, `.drop-lift`), `.settings` absent while closed. `elementFromPoint` along the trip's route hits the crate cover image, the crate keys, the fader ring, the scene and the display marquee, and the top bar at (100, 8): the trip overlay must sit above all of them (z 3 or more) and be clipped off the top bar, as 5.69b found.
- 5.69b is ticked.

## Trip storyboard and the three open flags (orchestrator, maintainer decision), 2026-12-13

- The real geometry of `trip.ts` (`loadTrip(crateCoverRect(3x pixel))` and `changeDiscTrip()`) was rendered on the real chassis with the built sprites (`record-size`, `record`, `flip` frame 3 as the `shade` mat, Bayer dither below row 17) beside the prototype's ticks 8 to 38: `elepe-work/g3/round2/86-trip-load-real-vs-proto.png` and `86-trip-change-real.png`. The cover path, the disc out, the grow and the landing match the prototype tick for tick; the vector label shows in flight (a stand-in pink disc in the storyboard).
- Decided by the maintainer on 2026-12-13, all three as built: (1) the cover starts on the crate button's border box (seamless pickup; 1 px from the prototype's picture box); (2) the disc change keeps its two identical ticks at the sleeve turn (reads as the swap inside the sleeve); (3) no rings on any disc-change tick, as on the load, the seated record's rings show from the tick after the landing.

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`, one PR with `size:exception`), 5.69h the load, eject and disc-change sequences, 2026-12-13

Preceded by its own small commit (`020ff4e`, `test(art)`): the lifted-frames test of `scripts/art/sheets/arm.test.ts` now has a 20 s timeout (it took 9 s alone against the 5 s limit under full-suite load), so later full runs stop flaking on it.

`ui/src/features/turntable/motion/transitions.ts`: `MotionStep` gains `trip: Trip | null` (null on every arm step, on a flip and on the resting frame). `sequenceFor(kind, from, to, reducedMotion, origin)` takes the crate cover rect for a load and an eject; `SLIDE_FRAMES` and `slideSteps` are gone. The cases:

- `load`: `armBack(1)` (the arm back to rest with the platter empty, empty for the usual idle to cued), then the 31 ticks of `loadTrip(origin)`, then `armOnward` (empty for the cued state), then the resting frame.
- `eject`: the arm's existing swing to rest (`armPath(from, to)`, the record still seated, slide 0), then the 31 ticks of `ejectTrip(origin)`, then the resting frame (slide 1).
- `changeDisc`: `armBack`, the 32 ticks of `changeDiscTrip()`, `armOnward`, then the resting frame.
- Every trip tick carries the rest tuple for the arm and `slide` 1 exactly while its `away` is true. The resting frame is pushed after the last trip tick (the old rule replaced the last step), so a load is 32 steps: 31 trip ticks and the rest.
- `incomingAt('changeDisc')` is the index of the first of the trip's last two ticks (the first landing tick); `load` and `eject` stay 0; the flip is untouched.

RED (seen failing for the stated reason, 24 of 81 tests of `transitions.test.ts`, each because the steps carried no `trip`, a load was 6 steps and an eject slid): 'a load runs dim in, cover, hold, out, grow, landing and dim out in that order, 31 ticks, then the resting frame', 'the hold is at least HOLD_TICKS ticks: the cover waits on the bay after it has arrived, with nothing else moving', 'an eject runs the arm to rest first and then the load in exact reverse, tick for tick', 'the rings are off on every trip tick from the first lift tick and on the two dim-in ticks of an eject', 'a disc change runs the arm back, 32 trip ticks and the arm onward, with no dim and the cover on bayCover throughout', 'a disc change onto the rest arm ends with the resting frame after the last trip tick', 'a disc change keeps the side that leaves drawn until the lift and shows the new side's from the landing', 'the arm tuple is the rest tuple on every trip tick: pose and lever do not change' (3 kinds x 25 pairs of tuples), 'the arm goes back to rest before a load that follows another record, with the platter empty, and onward after it', 'the last step is the resting frame of the new state: trip null, the dither 0', 'the record is off the platter exactly while the trip's disc is away' and 'reduced motion is the final frame alone: no dim, no cover, no disc'. The existing tests rewritten, not deleted: 'eject lifts the arm clear, then runs the trip out', 'a change to another disc runs the disc change, lift to landing, with no squash' (was 'still slides the record to the bay and back' and 'plays eject then load and no flip'), 'tells the step the incoming side shows from', the reduced-motion and final-step pins (each `toEqual` gained `trip: null`), 'a flip has no slide and no step of the old flip sheet: a step is the arm, the slide, the squash and a trip it never has' (the key set is `arm,slide,squash,trip`). Pins green from the start, as named in the task: 'only a load, an eject and a disc change carry a trip; a flip carries a squash and never a trip' (written `step.trip ?? null` so the pin holds before and after) and 'the flip is unchanged: 15 ticks, nine looks'. GREEN: `transitions.test.ts` 81 of 81.

Tests outside the file that the longer sequences broke and that were adjusted, with the reason (the behaviour they check is unchanged):

- `useMotion.test.tsx` (4): the eject, the eject's busy count and the held load advance 5 to 6 s now (an eject is the arm's swing and 31 ticks, 3.5 s; it was 3 s); 'load waits for its data' now reads the record out for the whole trip and seated at the end (it read "slides in from the bay"); 'during a disc change the outgoing rings stay until the new record lands and the incoming rings are drawn from the first landing tick' (it read the old slide).
- `TurntableContainer.load.test.tsx` (1): the scene stays `out` through the trip and the record seats on the first frame that draws it, with the rings, the label and the cover already there (the old test read `moving`).
- `TurntableContainer.scene.test.tsx` (2): the two hand-driven tests (the shadow float, the lift and drop) run on a load that is now 31 ticks (2.6 s) longer, so the arm crossed from pose 16 to 17 and the runs took 5.4 s of the 5 s limit. The shared fixture starts a side at 48.9 % (`side_ms` 440,000, was 450,000: pose 16 holds from 48.4 % to 51.6 %, so 24 s) and the two tests carry a 20 s timeout.

### Deviations and notes

- `origin` has a default, `bayCover`: until the wiring (5.69o) gives the motion the crate cover rect, a load and an eject have no cover to move from, so the cover stays on the bay. The engine does not pass an origin yet (5.69i adds the option).
- The load's arm: the task text says `armSteps` then the trip. A load whose target arm is not at rest (the record is already playing when it is first seen, or a different album takes a playing platter) would swing the arm to the groove and then draw it at rest on every trip tick, against 'the arm tuple is the rest tuple on every trip tick'. So the arm goes back first (slide 1, the platter already empty, as `armSteps(1)` did) and goes onward after the trip, the same as the flip and the disc change. For the usual idle to cued load both are empty, so nothing differs.
- A load is 32 steps (31 trip ticks and the resting frame) where the old rule would have replaced the last trip tick by the resting frame; the same rule gives an eject 31 ticks and then the resting frame (slide 1).
- `scripts/art/sheets/index.test.ts` ('renders every registered sheet by name, in the palette') took 5.5 s on one loaded full run (the 5 s limit, 3.6 s alone) and failed once; it passed alone and on the next full run. Not touched here; reported as a second timeout flake of the art scripts.

### Work unit evidence (5.69h)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/motion/transitions.test.ts`: 81 passed (RED: 24 failed, 57 passed). `pnpm exec vitest run src/features/turntable`: 57 files, 1,272 tests passed. Gates: `pnpm test` 173 files, 3,727 passed, 4 skipped (the earlier full run's one failure was the `index.test.ts` timeout above); `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Runtime harness command/scenario and exact result | N/A: pure sequences and the engine that plays them. Between this commit and 5.69o the old scene shows no trip: the record is out of the platter while a trip runs and seated after it. The live check is 5.69q. |
| Rollback boundary | `ui/src/features/turntable/motion/transitions.ts` and `transitions.test.ts`, the adjusted `useMotion.test.tsx`, `TurntableContainer.load.test.tsx` and `TurntableContainer.scene.test.tsx`, this section and the 5.69h checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69i the engine carries the trip and waits at the sleeve, 2026-12-13

`motionEngine.ts`: `MotionFrame` gains `trip: Trip | null` (null at the start and outside a trip, copied from the step in `render`, the step shared and never changed). `update(state, reducedMotion, ready, origin)` takes the crate cover rect with the state and hands it to `sequenceFor`; `useMotion` takes it as the `origin` option (read by its four numbers, so a new object with the same rect does not run the effect again). `HELD` is now flip, change of disc and swing: a load starts at once. `MotionStep` gains `wait`, set by `sequenceFor` on a load's last hold tick (`transitions.ts`, `transitions.test.ts` 'a load marks its last hold tick ...'). A load that is not `ready` stands still on that tick (the sequence clock is held on it, `stepAt`) and goes on from the first frame after `ready`; one that is ready (or becomes ready before the tick ends) runs the hold at its floor.

- An eject that arrives before the record has landed (the load sequence is running and its step is before the first trip tick whose disc is no longer `away`, the first dim-out tick) has nothing to show: the sequence is dropped, the frame is the empty platter (slide 1, trip null) and `busy` is false at once, as an eject of a held load always did. Once it has landed the eject runs whole from the arm where it is. The held-load branch in `update` went with `HELD`.
- A load now starts before the record's sides are known, so where its arm ends (the groove of the progress, for a load that lands on a record that is already playing, as at start-up) was unknown when it was planned: the sequence kept `to` pose 0 and the arm settled on the outer groove, then jumped to the right one when the sequence ended. The tail of the sequence (the arm onward and the resting frame) is planned again once, as the load leaves its hold (`replan`); the ticks up to the trip do not depend on it. The scene test that loads a playing record found it (the arm showed poses 0 and 16).

RED (seen failing for the stated reason, `frame.trip` undefined, the load held, the eject sliding, 12 tests): 'the load starts at once: the dither and the cover run before the record data is ready', 'at the hold the load waits for the data: not ready, it stays on the last hold tick for as long as it takes, and the ticks after it resume on the first tick the data is ready and never before', 'with the data already ready the hold lasts exactly its floor, 3 ticks, and the load goes on' (the cover is on the bay for its arrival tick and the 3 hold ticks, 4 ticks, within one 16 ms frame), 'during a trip the frame carries the trip step of the sequence on every tick: a load, an eject and a disc change' (the distinct ticks equal `loadTrip`, `ejectTrip` and `changeDiscTrip`), 'the arm of the frame is the rest tuple on every trip tick and the platter does not start turning' (speed, phase, label angle and shadow lift unchanged, from a stopped platter, for a load and an eject), 'a trip replaced by an eject, a flip or a disc change leaves no dither, cover or disc behind', 'an eject that arrives before the record has landed has nothing to show: the shelf is back at once', 'an eject that arrives while the load still waits for its data has nothing to show either', 'an eject that arrives once the record has landed runs the whole eject', 'a load into a playing record goes to the groove of the progress when the data arrives, not to the one it had before the sides were known' (mutation check: with the `replan` call removed it fails), 'reduced motion: the final frame at once, no trip, no wait, outgoing false' and 'a load marks its last hold tick as the one where it waits for the data, and no other step of any sequence waits'. Pins green from the start: 'is ready by LOAD_WAIT_MS at the latest, so the hold of a load never waits for ever' (`useRecordReady.test.tsx`, the default limit), 'a flip and a disc change still wait for their data and for the sleeve to be back' and the 5.68a pin that `REVOLUTIONS_PER_SECOND` is read only by `stepSpin` (`frames.test.ts`, still green). GREEN: `useMotion.test.tsx`, `useRecordReady.test.tsx` and `transitions.test.ts` all pass.

Tests outside the new ones that the earlier start of the load changed, adjusted with the reason:

- `useMotion.test.tsx` 'load waits for its data at the hold: ...' (the 5.69h rewrite): the loop now runs while the record waits, so it no longer reads "no loop".
- `App.motion.test.tsx` (G3 F6) 'eject shows the shelf panel only after the trip': the test ejected a record whose load had not run a frame yet, which is now an eject before the landing (the shelf is back at once, by this task). It lets the load land first, then ejects and checks the trip frame by frame as before.
- `SceneView.test.tsx`: the fake frame carries `trip: null`.

### Deviations and notes

- The load is not held while it waits for its sides and its cover any more, so a record that is already playing when the app starts plays the whole load (31 ticks and the arm onward) from the first snapshot; its tail is planned at the hold (above). A load straight into `playing` also lets the platter spin up while the trip runs (the engine's spin follows the phase, as before; this slice does not start the platter for a cued load and did not touch the rate). Reported for the live check, not decided.
- A drop, a lift or a swing that arrives during a load (a state change while the trip runs) replaces the trip, as any sequence replaces another (the old slide was replaced the same way); only an eject has the unlanded rule. The Drop key is not disabled while a load runs (the container uses `busy` only for the shelf), so the record would pop onto the platter if the maintainer drops the needle mid-trip: reported for the wiring (5.69o) and the live check, not decided.
- `origin` has no caller yet (5.69o wires it): a load and an eject run with the cover on the bay until then.

### Work unit evidence (5.69i)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/motion`: all pass (RED: 12 failed). Gates: `pnpm test` 173 files, 3,741 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Runtime harness command/scenario and exact result | The engine on a hand-driven clock through the real hook (`useMotion.test.tsx`) and through the container and the app (`TurntableContainer.load.test.tsx`, `TurntableContainer.scene.test.tsx`, `App.motion.test.tsx`). The live check is 5.69q. |
| Rollback boundary | `ui/src/features/turntable/motion/motionEngine.ts`, `useMotion.ts`, `transitions.ts` (the `wait` mark) and their tests, `useRecordReady.test.tsx`, `ui/src/App.motion.test.tsx`, `ui/src/features/turntable/scene/SceneView.test.tsx`, this section and the 5.69i checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69j the dither below the top bar, 2026-12-13

New `ui/src/features/turntable/scene/TripOverlay.tsx`, `tripOverlay.css` and their tests; `TurntableContainer.tsx` mounts the overlay after the view (it is the last thing the container draws, so it is above the scene and every control).

- The overlay is a box the size of the device art (`--art-w` by `--art-h` times `--px`), `position: absolute` at the stage's origin, `z-index: 3`, `pointer-events: none`, `aria-hidden`, no text, nothing focusable. Like `SceneView` it subscribes to `motion` and writes `data-dim` (1 or 2, absent for none) on its root only when the value changes; it never renders again. Its one layer for now is `.trip__dither`; the cover (5.69k) and the disc (5.69m) are the next layers.
- Decision (4) holds, no new sheet: the dither is a CSS mask over solid `ink`. The mask is a 2 x 2 SVG tile (`viewBox 0 0 2 2`, `shape-rendering: crispEdges`, opaque rects only, no colour in it): level 1 is one rect at (0, 0) (ink where x and y are both even, the Bayer matrix below 4), level 2 adds (1, 1) (ink where x + y is even, below 8). `mask-size: calc(2 * var(--px, 1px))`, `mask-repeat: repeat`, `image-rendering: pixelated`, `mask-position` shifted up by `--dither-top` so the tile stays anchored on art pixel (0, 0) and not on the box. So a tile pixel is `--px` device pixels at every scale and the styles carry no opacity, filter, blur or gradient and no colour but the `ink` token.
- The box of the dither starts at art row 16 (`DITHER_TOP`, `topBar` y + h from `layout.json`, set as `--dither-top` on the root) and runs to the bottom. A `clip-path: polygon(...)` in whole art pixels steps the two bottom corners, so the dither covers exactly the chassis' opaque pixels below the title bar and none of the 20 clear pixels of the rounded corners (5.69b item 5; the prototype dithered them). The test rasterises the polygon at the middle of every pixel from row 16 down and compares it with the built `chassis.png` alpha, pixel for pixel (200 x 284 pixels: 20 clear).
- The overlay is above every control: its `z-index` 3 is greater than every other z-index of the device's own style sheets (the largest is 2: `turntable.css`, `scene.css`, `atoms.css`, `marquee.css`; the title bar is 1).

RED (seen failing for the stated reason: the module and the style sheet did not exist, then the container had no `.trip`; 20 tests in 3 files): `tripOverlay.css.test.ts` '(c) the dither covers only the device body below the top bar: its box starts at the row under the title bar', '(c) level 1 is the prototype's 25 % pattern and level 2 its 50 % pattern: the tile, decoded, equals the Bayer rule below 4 and below 8 over an 8 x 8 art-pixel window anchored on (0, 0)', '(c) the pattern is ink in whole art pixels, opaque or clear: no opacity, no filter, no blur and no gradient smoothing in the overlay's styles', 'a tile pixel is --px device pixels wide at every scale from 1x to 4x, and the tile is two of them', 'anchors the pattern on art pixel (0, 0), not on the box', 'level 0 draws nothing: the dither is not displayed unless the root carries a level', 'is above the keys, the display, the fader and the plate: its z-index is greater than every control's, and it takes no pointer event' and '(b) stops at the chassis' opaque pixels' (eight, each killed by a mutation: the level-2 rect moved, a polygon point moved, `opacity` added, `z-index` 2, `top: 0`); `TripOverlay.test.tsx` (nine: the box and `aria-hidden`, the dither's top, level 0, the levels 1, 2 and 0 of a load, the eject's 25 % at both ends, 'writes the level without rendering again' with a Profiler, 'writes an attribute only when the level changes', unsubscribes, and '(c) under reduced motion no dither is ever drawn, through the real engine'); `TurntableContainer.load.test.tsx` 'is drawn after the scene and the view, and the display tells the real phase line on every dither tick' (the 5.69a shortcut: on each of the 31 dithered ticks of a real load the display heading is "Side A on the platter", the text of the stale screenshot is absent and the overlay holds no text). GREEN: 20 of 20, then the rest of the suite.

### Notes for the live check (5.69q) and the maintainer (nothing here changes the look or the timing the task fixes)

- jsdom paints nothing, so the crispness of the mask (an SVG tile scaled to `2 * --px` device pixels, `crispEdges`) at 2x and 3x, the alignment of the tile with the chassis' pixels and the corner clip are the live check's: read the pixels of a dim tick at 3x and compare with the prototype's 25 % and 50 % cells (the cells at art (0, 0) are ink in both).
- `.settings` has `z-index: 3` and sits before `main` in the document, so the overlay (also 3, later in the document) paints over an open Settings panel while a trip runs, and its dither would dim that panel. `settings.css.test.ts` only requires the panel to be above 2, so raising the panel to 4 is a one-line change; it is another feature's file and no decision of this task, so it is reported and not made. The title bar and the settings panel are never covered by the dither's own box (it starts at row 16), but the settings panel opens over the device body.

### Work unit evidence (5.69j)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/scene/TripOverlay.test.tsx src/features/turntable/scene/tripOverlay.css.test.ts src/features/turntable/TurntableContainer.load.test.tsx`: 3 files, 19 passed (RED: the two new files failed to load and the container test failed). Gates: `pnpm test` 175 files, 3,762 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the container (the display and the overlay on each of the 31 dithered ticks), and the built chassis sprite for the corner clip. The pixels at 3x are the live check (5.69q). |
| Rollback boundary | `ui/src/features/turntable/scene/TripOverlay.tsx`, `TripOverlay.test.tsx`, `tripOverlay.css` and `tripOverlay.css.test.ts`, the one import and element in `TurntableContainer.tsx`, the added test in `TurntableContainer.load.test.tsx`, this section and the 5.69j checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69k the cover travels and the shelf hands over, 2026-12-13

- `TripOverlay` gains its second layer, `.trip__cover` (`data-layer="cover"`), after the dither in the document so above it. It is placed from the tick's box (`--x --y --w --h`, whole art pixels, written only on change) with `data-cover` on the root while the trip has a cover, and holds the album's cover `img` (`object-fit: cover`, width and height 100 %, no `image-rendering`, no transform, no canvas, no background image: the bay's own cover drawn the same way). An album with no cover has no `img` and the layer is the `shade` box with the same border. The overlay now takes `state` and keeps the cover of the record that has left (an eject's state is empty from its first frame), with the same set-state-in-render pattern as `SceneView`; the container passes it.
- The 1 px `ink` border is a `box-shadow: 0 0 0 var(--px) ink`, drawn OUTSIDE the box and never changing it (the task text: "a 1 px `ink` border outside it"). See the flag below.
- `SceneView` writes `data-trip-cover` on its root (only on change) while the trip has a cover, and `scene.css` hides the bay layer (`.scene__bay`, `visibility: hidden`) then: the bay and the overlay never both draw the cover. At the hand-off the last landing tick (cover in the overlay) is followed by the first dim-out tick (the trip's cover is null): the bay's own, borderless cover shows again with the real image, the same picture box. An eject takes it back from the first lift tick; a disc change has the overlay draw it on all 32 ticks and the bay's from the resting frame.
- The shelf panel needed no change in `App.tsx`: it already is hidden from the load's first tick (the state is a record at once) and shows when the eject's sequence ends (`busy`), after the resting frame. The two App tests below pin it.

RED (seen failing for the stated reason: no cover layer, no `data-trip-cover`; 16 tests in 5 files): `TripOverlay.test.tsx` 'the cover is the album's cover image at the tick's box, whole art pixels in position and size, hidden when the trip draws none', '(c) the cover starts on the crate cover rect on the dim-in ticks and arrives on bayCover, and an eject's last trip tick is on the crate cover rect again', 'an album with no cover image travels as an empty box on the same rect ...', 'keeps the cover of the record that leaves ...', 'a disc change draws the cover on bayCover from the overlay on all 32 ticks, and none on the resting frame', 'the cover is a picture: no canvas, no pointer event, no text'; `tripOverlay.css.test.ts` '(b) draws the cover at its real resolution, crisp, never pixelated or recoloured: an img with object-fit: cover as the bay's own, no canvas, no transform scale and no background image' and '(c) the cover sits at the tick's box in whole art pixels, above the dither, with a 1 px ink border outside it, and an album with no image has the shade face' (and the palette test now allows `shade` for the cover's face only); `SceneView.test.tsx` 'the bay layer draws no cover while the overlay draws it, and draws it again from the first tick after the cover leaves the overlay: the last landing tick and the first dim-out tick of a load', 'the reverse for an eject', 'a disc change has the overlay draw the cover on all 32 ticks, and the bay's own cover shows again from the resting frame'; `scene.css.test.ts` 'hides the bay's cover while the trip overlay draws it, and nothing else of the bay'; `TurntableContainer.load.test.tsx` 'the cover is drawn by the overlay on every tick the trip has one and by the bay on every other: never both and never neither, with the real image in both' (29 ticks in the overlay, then the bay). Pins green from the start: `App.motion.test.tsx` 'a load hides the shelf panel from its first dither tick and never shows it during the trip' and 'an eject shows the shelf panel only with the resting frame: the last trip tick, the cover back on the crate, still has it hidden' (G3 F6), and `SceneView.test.tsx` 'the sleeve in the bay is the real cover on the dim-out ticks, not the label'. GREEN: `pnpm exec vitest run src/features/turntable src/App.motion.test.tsx` 60 files pass.

### Flags for the maintainer and the live check (5.69q); none decided here beyond the task text

- Border side (the 5.69f note): the trip's cover box is the crate button's border box at the start (110) and `bayCover` (82) at the bay; the border is drawn outside it, so at the bay the picture is the 82 px of the prototype (the hand-off to the borderless bay cover changes only the 1 px ring, nothing else pops) and at the crate the moving picture is 110 inside a ring at 112, one pixel per edge larger than the crate button's 108 picture inside its own 1 px border. The inside alternative makes the pickup exact and the bay end 80 inside an 82 ring (a 2 px grow at the hand-off). One CSS rule either way (`box-shadow` against an inset border); no count or timing. Read both ends at 3x at the live check.
- Until 5.69o gives the motion the crate cover rect (`origin`), the container's load and eject start the cover ON the bay, so the cover does not travel in the app yet (the overlay and the tests already draw the travelling box).
- A load starts before the sides are known, so on a slow `album_sides` the first ticks draw the shade box and the image appears when the sides arrive (the data wait is at the hold, tick 10 onward). On a fast one nothing shows. Look for it at the live check.

### Work unit evidence (5.69k)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable src/App.motion.test.tsx`: 60 files, 1,322 tests passed (RED: 13 failed in the scene folder plus the container test). Gates: `pnpm test` 175 files, 3,779 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the container and the whole app: the overlay's and the bay's cover on each of 31 ticks, the shelf panel through a load and an eject. Pixels at 3x are the live check. |
| Rollback boundary | `ui/src/features/turntable/scene/TripOverlay.tsx`, `tripOverlay.css` and their tests, the `data-trip-cover` mark and `scene__bay` class in `SceneView.tsx`, the rule in `scene.css`, the added tests in `SceneView.test.tsx`, `scene.css.test.ts`, `TurntableContainer.load.test.tsx` and `App.motion.test.tsx`, the `state` prop in `TurntableContainer.tsx`, this section and the 5.69k checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69l checkpoint inside the PR (measured after 5.69k, 2026-12-13): measurement only

- Measured at `ea980df` (the 5.69k commit; base `feat/m1-device-25`, merge base `2b9783f`), with the command of 5.69g: `git diff --shortstat feat/m1-device-25...HEAD -- . ':!*.png' ':!design/art/layout.json' ':!design/art/review.json' ':!ui/src/assets/sprites/manifest.json' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` is 41 files changed, 3,396 insertions and 212 deletions = 3,608 authored lines. At 5.69g it was 1,835 at `aad4337`, so 5.69h to 5.69k and the timeout commit added 1,773.
- By commit with the same exclusions: the arm test timeout (`020ff4e`) 2, 5.69h (`f5deb35`) 452 (5 files, 345 and 107), 5.69i (`9b2fd73`) 450 (8 files, 421 and 29), 5.69j (`5569220`) 500 (6 files, 499 and 1), 5.69k (`ea980df`) 425 (11 files, 401 and 24). Planned about 850 by subtask for 5.69h to 5.69k (280, 200, 150, 220) and 1,275 to 1,700 at history rates (1.5 to 2 times): the measured 1,429 for the four is 1.7 times the subtask plan, inside the history range; the long pole is tests (the 5.69h to 5.69k tests are about three quarters of the added lines).
- Projection by the rule of 5.69l: 3,608 + 1,250 (5.69m to 5.69p at history rates; 840 by subtask) = 4,858 authored lines. With the 5.69g projection at 4,335 the work now projects about 520 higher; by subtask alone (3,608 + 840) it is 4,448. Both are far past 2,000 and 400.
- The maintainer's decision at 5.69g stands (one PR for all of 5j-6, `size:exception`; 5j-7 stays on `feat/m1-device-27`), so this checkpoint only records the number: no cut is recommended, nothing moved, and apply does not stop here. No Rust was touched (`git diff --stat -- src-tauri crates` is empty).

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69m the disc, its shadow and the mat, 2026-12-15

`TripOverlay.tsx` gains its third layer, the disc, in one group (`.trip__disc`, `data-layer="disc"`) that sits after the dither and before the cover in the document, so the disc is behind the cover while it comes out of the sleeve (the sleeve's left edge, the cover, clips it) and is lifted over it with `data-disc-above` (the one rule `.trip[data-disc-above] .trip__disc { z-index: 1 }`, from the first grow tick). The overlay writes `data-disc` (the tick's size, absent without a disc) and `data-disc-above` on its root, and the layers' variables, only when they change and without rendering again.

- The layers are the scene's own (`Layer`, so `scene__layer`, `scene__sprite` and `scene__ink` from `scene.css`, which the overlay now imports): a disc of one of the six sizes is a frame of `record-size` on a record-sized cell whose own pixels start `cellOffset(size)` in, so the layer sits that far before the tick's box (`--x`, `--y`, `--frame` written); the record at 125 is the `record` sprite on the record layer's own rect, which never moves. The shadow is the same sheet and frame as an alpha mask over `ink` (`scene__ink`) with `--oy` the tick's offset (0 on the out ticks, 2 on the grow ticks, then 1 and 0), so no shadow art is added. Which set shows is the style sheet's (`.trip__sized` hidden at `data-disc="125"`, `.trip__seated` hidden at any other size); the group is hidden without `data-disc`.
- `SceneView` writes `data-trip-away` (only when it changes) while the trip's disc is off the platter, and `scene.css` shows the existing `flip-mat` layer (the platter's `shade` mat of 62fea10, the record's silhouette) for it as it does for a flip, so the `ink` disc and its `ink` shadow stay visible over the chassis' `ink` platter. At rest and on an empty platter the mat is not drawn and the platter stays `ink` (Q2). The seated record, its rings, its sheen and its label are hidden by the slide as before (the engine writes `slide` 1 exactly while the disc is away); `data-slide` is retired by 5.69o.

RED (seen failing for the stated reason: no disc layers, no `data-disc`, no `data-trip-away`, the mat hidden outside a flip; 10 tests in 4 files): `TripOverlay.test.tsx` '(b) the disc is the record-size frame of its size, or the record sprite at 125: every sprite is a frame of a sheet, every position and size a whole art pixel, and no sprite carries a transform scale' (52 sized ticks and 12 of the record over a load, an eject and a disc change), '(c) the disc leaves the sleeve behind the cover on every out tick and is above it from the first grow tick', 'the shadow is the disc's own frame as an ink mask: 0 on the out ticks, 2 px below on the grow ticks, then 1 and 0 on the landing', 'draws nothing before a disc is in flight and nothing after it, and writes the disc without rendering again' and 'on the last landing tick the disc is the record sprite at the record layer's rect: the same frame and box as the seated record layer, so the hand-off adds only the rings and the sheen' (a pin on the pixels' source: every variable and the sheet equal the seated `record` layer's); `tripOverlay.css.test.ts` 'the disc group draws only while a disc is in flight, the sprites of its size or the record's own, and nothing else of it' and '(c) the disc is behind the cover while it comes out and above it from the first grow tick: the group lifts over the cover only with the mark, and the cover has no z-index of its own'; `SceneView.test.tsx` 'the platter mat is drawn exactly while the disc is away and at no other time' (29 + 29 + 32 away ticks drawn, the 4 seated ticks of a load and an eject not) and 'writes the mark only when it changes, so a still frame touches nothing'; `scene.css.test.ts` 'paints the platter mat in shade ... only while the record flips or the trip's disc is away'. Pins green from the start (the earlier tasks already make them hold, and the tests say so): `SceneView.test.tsx` 'the mat is never drawn at rest on an empty platter, which stays ink', 'the mat is the record's silhouette in shade, seated, under the disc and its shadow' (the flip's own layer, unchanged), 'the seated record, its rings, its sheen and its label are hidden while the disc is away and drawn from the first tick after the landing' (through the slide the engine writes, until 5.69o), 'the arm, its shadow, the arm base, the lever and the light keep the same frame and position on every tick of a load, an eject and a disc change' and 'the strobe band stays drawn on every tick of a trip'. GREEN: `src/features/turntable/scene` 9 files, 285 tests.

### Deviations and notes

- The bay mat is not built. The task text lists a `shade` bay mat for the empty bay (Q2 Recommended), but the 5.69b measurement found the real recess `shade` 100 % all the way (7,569 px, the prototype's rectangle is what the chassis already draws), and the maintainer's recorded answer to Q2 is the platter mat only. A `shade` layer over a `shade` recess would paint no pixel and a layer that covers the bay outline would be a regression, so it would be a no-op or a defect. The test 'the bay mat is drawn while the disc is away and the bay has no cover' is therefore not written. For the maintainer to veto at the live check (item 4 of 5.69q reads the empty bay's pixels against the prototype's).
- The overlay now imports `scene.css` (the layer classes it reuses); the dependency is explicit and harmless, the sheet is global and loaded once.
- The label and its ring are not in the group yet (5.69n adds them to it: `data-layer^="disc"` already names them). On the out and grow ticks the disc therefore shows its clear 26 to 38 px hole until then; the seated record's label is hidden while the disc is away, so between this commit and 5.69n the flying disc has a hole where the label will be, as the 5.69h to 5.69k commits showed no disc at all.
- Flag for the live check: the shadow on the out ticks is offset 0 (the prototype's), so it is invisible beneath the disc; the grow ticks' 2 px shadow falls on the cover and on the `shade` mat. Read it at 3x on the cover and on the mat.

### Work unit evidence (5.69m)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable/scene`: 9 files, 285 passed (RED: 10 failed). Gates: `pnpm -C ui test` 175 files, 3,794 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The overlay and the scene written by hand-driven frames over every tick of the real `loadTrip`, `ejectTrip` and `changeDiscTrip`, with the built sprite sheets' urls and the real style sheets applied by selector. The pixels at 3x are the live check (5.69q). |
| Rollback boundary | `ui/src/features/turntable/scene/TripOverlay.tsx` and `TripOverlay.test.tsx`, `tripOverlay.css` and `tripOverlay.css.test.ts`, the `data-trip-away` mark in `SceneView.tsx`, the mat rule in `scene.css` and `scene.css.test.ts`, the added tests in `SceneView.test.tsx`, this section and the 5.69m checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69n the vector label and the rings on the trip, 2026-12-15

The disc's group in `TripOverlay` gains the label and its ring, so the label is drawn on every tick the disc is, and clipped by the sleeve edge with it (the group is behind the cover on the out ticks).

- The label is the same `CenterLabel` of the album (the overlay keeps the album id with the cover, as it kept the cover, so an eject's empty state still draws the record that leaves; it takes the container's palette `source`, the one the scene uses, so the two labels have the same colours). It is one layer (`disc-label`, the scene's `scene__label` class, so the stylesheet turns it by `--angle` inside its clip) written per tick: `--x --y` so that its middle is the disc's middle (the six sizes share the parity of their label, so there is no half pixel), `--w --h` = `labelSize(size)`, and the clip. A vector, so the layer's size does the scaling: no `transform` or scale of the overlay's own and no raster. `--angle` is the platter's (`frame.labelAngle`, the scene's own rounding), written when it changes.
- The ring covers it: a disc of the sheet has its ring frame (`ringSizeFrame`) on the same cell as the body (`disc-size-ring`), the record at 125 the `label-ring` sprite frame 0 on the label's own rect (`disc-record-ring`). The group's order is shadow, body, label, ring.
- The clips are the scene's: `SceneView`'s `<defs>` gains the six `SIZE_CLIP_IDS` clip paths (`sizeClipPaths`, the interior of each size's ring frame, in fractions of the ring's box) beside the flip's three, and the label takes the id of its size (the record's own `LABEL_CLIP_IDS[0]` at 125). The label's clip is written only when the id changes.
- The seated record's rings are untouched: they are `scene__disc` layers, hidden while the disc is away (the slide until 5.69o, then `data-away`), shown from the first tick after the landing with the side's own `ringRadii`.

RED (seen failing for the stated reason: no label layer, no clip in the document; 8 tests in 2 files): `TripOverlay.test.tsx` '(b) the label is never rasterised or downscaled: on every tick of a trip it is the svg.center-label with the same shapes as at rest, with no canvas, no img and no background image, and only its layer's size differs' (against the scene's own label, with a resolved palette, on the 48 disc ticks of a load and a disc change), '(c) the label is drawn on every tick from the first tick the disc shows to the landing, at each of the six sizes and at 125' (64 disc ticks over a load, an eject and a disc change, the seven sizes), 'the label layer is labelSize(size) square on the disc's centre, and its clip and the ring's frame agree at every size' (centre, size, clip id, ring sheet and frame, and the ring's own box starting `cellOffset(n)` in at the label), '(c) every clip the label uses is defined in the document beside the flip's, as the interior of its size's ring' (7 ids, each path `sizeClipPath(size)` or `labelClipPath(0)`), 'the label is clipped by the sleeve edge with the disc: it is in the disc's group, over the body and under the ring, so it is behind the cover on every out tick', '(c) the label keeps the angle the platter stopped on: --angle is the platter's on every tick, the scene's own, and follows it when the platter turns' and 'an overlay with no album draws no label, and keeps the label of the record that leaves'; `SceneView.test.tsx` 'defines the clip of each flight size beside the flip's three, one id per size, each the interior of its size's ring, in fractions of the ring's box'. Pins green from the start (the earlier tasks already make them hold, and the tests say so): `SceneView.test.tsx` 'the rings are the seated record's: the leaving side's until the lift, none on any tick from the lift to the landing, and the new side's own ringRadii after it, never side A's reused' (side A to side C of a double LP through the scene: A's rings out on the arm's swing back, none on any of the 32 ticks, C's four-track rings on the resting frame) and 'at rest and while playing the scene's label is as it was ... before and after a trip'; `CenterLabel.test.tsx` 'draws the same shapes whatever size its layer is'. The pixel scan of every archetype at the six sizes and every 15 degrees (R2-1 at every size) is the 5.69e one in `labelClip.test.ts`; here the overlay's placement is tied to it (the label's box is the ring's own box in the cell, the clip id is the size's). GREEN: `src/features/turntable` 59 files, 1,345 tests.

### Deviations and notes

- No change to `RingsLayer.tsx`, `RingsLayer.test.tsx`, `labelClip.ts` or `labelClip.test.ts`: the rings need nothing the hiding of 5.69m does not already do (the task listed them for the tests it expected), and the size clips and their scan exist since 5.69e.
- The label is always mounted in the overlay (a hidden `svg` of a few shapes, like the cover's `img`), because the overlay does not render per frame; the cost is one more label in the document and no extra palette read (the source caches by album).
- Flag for the live check: the first ticks of a load draw a plain `shade` label if the palette has not been read yet (the scene's own label does the same until the palette is known); a cover already read shows its design from the first tick. Look for a plain-to-designed pop on a cover read for the first time, which would be the same pop the seated label has on loading today.

### Work unit evidence (5.69n)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable`: 59 files, 1,345 passed (RED: 8 failed). Gates: `pnpm -C ui test` 175 files, 3,805 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The overlay and the scene written by hand-driven frames over every tick of the real `loadTrip`, `ejectTrip` and `changeDiscTrip`, with a resolved palette source and the real clip paths of the built ring frames. Pixels (no label pixel past the ring at 2x and 3x) are the live check (5.69q). |
| Rollback boundary | `ui/src/features/turntable/scene/TripOverlay.tsx` and `TripOverlay.test.tsx`, the six clip paths in `SceneView.tsx`'s defs and their test in `SceneView.test.tsx`, the pins in `SceneView.test.tsx` and `CenterLabel.test.tsx`, the `source` prop in `TurntableContainer.tsx`, the comment in `tripOverlay.css`, this section and the 5.69n checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69o the wiring: the old slide retired, the origin given to the motion, the scene end to end, 2026-12-15

- `slide` leaves `MotionStep` and `MotionFrame` for `away: boolean` (the record is off the platter): true exactly while the trip's disc is away, while an arm goes back to rest with the platter empty before another record's load, on an eject's resting frame, and (frame only) on an idle platter with no step. The scene root drops `data-slide`, `--dx`, `--dy` and `SLIDE`, writes `data-away` (only on change), and `scene.css` hides the seated record's layers by `.scene[data-away] .scene__disc`. The disc layers' transform keeps only the flip's lift (`translate(0, calc(var(--lift) * var(--px) * -1))`). `data-trip-away` stays and is the mat's alone (Q2: the mat shows while a trip's disc is away, never on the idle platter, which has `data-away` but no trip).
- `TurntableContainer` gives `useMotion` the origin `crateCoverRect(metrics)` from `useTextMetrics()`, so a load's cover starts and an eject's ends on the crate's cover at the window's scale and face (the container was already inside the metrics provider).

RED, observed as a first run after the tests were rewritten and before any code changed (61 failures, all because the code had no `away` and no `data-away`): the 33 `transitions.test.ts` and 28 `useMotion.test.tsx` expectations rewritten from `slide` 0/1 to `away` false/true (the existing tests rewritten, not deleted: 'a flip has no slide ...' now pins the key set `arm,away,squash,trip`); `SceneView.test.tsx` 'marks the root while the disc is off the platter, and writes nothing of the old slide' (was 'slides the record to the bay in whole pixels'), 'writes data-away only when it changes', 'no layer carries --dx, --dy or data-slide at rest, on any tick of a trip or on any look of a flip, and the flip's lift still reaches the root', 'the seated record's layers are hidden by data-away alone', and the 5.69m tests that drive the scene by `away` (the seated layers hidden while away, the rings of a disc change); `scene.css.test.ts` 'hides the record layers while the disc is off the platter, and nothing of the old slide is left' and 'raises the disc layers by --lift alone'; the container, App and scene tests that read `data-slide` now read `data-away` (`App.motion.test.tsx` 'eject shows the shelf panel only after the trip', `TurntableContainer.load.test.tsx`, `TurntableContainer.scene.test.tsx`). The new end-to-end tests of `TurntableContainer.load.test.tsx` failed in that first run at their first step (waiting for `data-away`), so their own reasons were observed only after GREEN, except one, killed by a mutation: with the origin wiring removed the six 'the load takes its origin from the text metrics: its cover starts on the crate cover rect at 2x, 3x, 4x in the pixel and the accessible face' tests fail with the cover's first box on `bayCover` (104, 209, 82, 82) against (55, 84, 90), (45, 79, 110), (57, 85, 86) and (47, 80, 106), and the eject test fails the same way at its last tick. GREEN: `src/features/turntable` and `App.motion.test.tsx` 60 files, 1,361 tests, then the whole suite.
New tests: 'a load through the real engine and the real scene runs the 31 dithered ticks, the record away on 29, and ends on the seated record with its rings, label and sheen and the bay's real cover'; 'a change to another disc runs the 32 ticks with no dither and the cover on bayCover throughout, and ends on the new side's rings (side A to side C through the container)' (the leaving side's rings never show on a trip tick, side C's three rings at the end); 'a change of side on the same disc is still the in-place flip, with no trip' (a pin: green once the container tests could run, the flip was unchanged); the six origin tests; 'an eject keeps the record and its label until the lift, then the overlay's disc takes over, and its last tick has the cover back on the crate cover rect' (container) and, in `App.motion.test.tsx`, 'an eject keeps the record, its label and the arm drawn until the lift, then the overlay's disc takes over' (a pin: the record is seated and the arm drawn on every tick before the lift, the disc appears on the first away tick and the arm stays drawn on all of them; 16 disc ticks).

### What happens if Drop is pressed in the middle of a load (the open item, found with a test)

`TurntableContainer.load.test.tsx` 'Drop in the middle of a load': at tick 6 of 31 (the cover on its way, dither at 50 %) the Drop key ("Drop the needle") is enabled (not `disabled`, not `aria-disabled`). When the backend answers with the playing state, the engine treats it as a `drop` transition, which replaces the running load: on the very next frame the dither, the cover and the disc are gone (no `data-dim`, `data-cover`, `data-disc`, `data-trip-away`), `data-away` is off, and the record is seated with its rings, while the arm goes to the groove. That is what the task text and decision (7) of 5.69 already say of any trip replaced by another transition (5.69p: 'a trip replaced by another transition leaves nothing behind'), so nothing is changed or invented here. It is a visible pop (the record appears on the platter at once and the shelf stays hidden), reported for the live check and the maintainer; closing it would be a product choice (disable Drop while a load runs, or let the load land first), not made.

### Deviations and notes

- `TurntableContainer.load.test.tsx`: the hand-driven clock steps `FRAME_MS + 0.001`. With exactly `FRAME_MS` a tick boundary can fall just short of itself in floating point once the sequence starts at a time that is not a whole tick (an eject after a load), so one tick showed twice; the test clock, not the engine, was at fault (the engine floors elapsed over `FRAME_MS`, as always).
- `.settings` has `z-index: 3`, the same as the overlay, which is later in the document, so the dither can paint over an open Settings panel (reported in 5.69j, not changed).
- The border side of the moving cover (outside the box, as built) is left for the maintainer's live judgement.

### Work unit evidence (5.69o)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/features/turntable src/App.motion.test.tsx`: 60 files, 1,361 passed (RED: 61 failed). Gates: `pnpm -C ui test` 175 files, 3,820 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the container and the whole app: a load of 31 ticks, a disc change A to C of 32, an eject of 31, the flip, the six metrics, and Drop at tick 6 of a load. Pixels at 3x are the live check (5.69q). |
| Rollback boundary | `ui/src/features/turntable/motion/motionEngine.ts`, `transitions.ts` and their tests, `scene/SceneView.tsx`, `scene.css` and their tests, `TurntableContainer.tsx`, `TurntableContainer.load.test.tsx`, `TurntableContainer.scene.test.tsx`, `App.motion.test.tsx`, `TripOverlay.test.tsx`, this section and the 5.69o checkbox in `tasks.md`. |

## Slice 5j-6 (PR 5j-6, `feat/m1-device-26`), 5.69p reduced motion, replaced trips and what assistive technology sees, 2026-12-15

Tests only: no production file changed. Every earlier task already makes these hold, so every test is a pin, green on its first run (no RED was observed for this task; none is claimed). To show that they are not vacuous, two mutations of `motionEngine.ts` were run and reverted: copying the stale trip (`frame.trip = step?.trip ?? frame.trip`) made the four replaced-trip and reduced-motion-mid-trip tests fail (the old 5.69i one and the new ones), and not clearing the sequence when reduced motion is switched on made the two new reduced-motion-mid-trip tests and the older 'stops a running loop when reduced motion is switched on' fail.

Pins:
- `App.motion.test.tsx` '(c) reduced motion: a load puts the record on the platter at once with the shelf hidden, an eject empties the platter and shows the shelf at once, and no dither, cover or disc is ever drawn' (a mutation observer on the overlay sees no `data-dim`, `data-cover`, `data-disc` write, and the frame loop never starts); 'the overlay is aria-hidden and takes no focus, and a trip never makes the device inert, on any tick of a load or an eject' (the device has no `inert`, the overlay has no focusable child and holds no focus, on at least 60 ticks); 'the live regions and the display's announcements are untouched by a trip' (a playing side: the same regions with the same words on all 31 ticks of the load, none inside the overlay); '(G3 F13) focus lands on a visible control when the shelf hides at the start of a load and when it returns at the end of an eject' (a key of the shelf is focused, the load starts: focus is on a visible control outside the shelf; after the eject: on a visible key of the shelf, never `body`).
- `TurntableContainer.scene.test.tsx` '(c) a change of disc shows the new side at once' (reduced motion, side A to side C of a double LP: the new side's own rings, no `data-away`, no `data-outgoing`, nothing drawn by the overlay, no frame loop).
- `TripOverlay.test.tsx` '(c) a trip replaced by another transition leaves nothing behind' (through the real engine on a hand-driven clock: a load replaced by a Drop, a load still out of the sleeve replaced by an eject, a disc change replaced by a flip; on the first frame of the replacement the overlay has no `data-dim`, `data-cover`, `data-disc`, nothing of the disc group (label included) is shown, and `frame.trip` is null) and 'turning reduced motion on during a trip clears the overlay at once'.
- `useMotion.test.tsx` 'turning reduced motion on during a trip ends it at once on the resting frame: a load, an eject and a disc change, with nothing left to play' (trip null, `away` as the resting frame says, not busy, no frame request, still so after 5 s).

### Deviations and notes

- Nothing was changed in `useScreenFocus` or anywhere else: the focus test found that focus already moves off the hidden shelf at the start of a load and returns to it at the end of an eject (the shelf's keys hide with the panel, and App's `useScreenFocus` and the strip take it), so G3 F13 held as the task expected.
- The live regions only exist while a side is playing, so the live-region test loads a playing side; in a cued state the page has none to compare.

### Work unit evidence (5.69p)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm exec vitest run src/App.motion.test.tsx src/features/turntable`: all pass; the eight new tests are pins (no RED observed). Gates: `pnpm -C ui test` 175 files, 3,828 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the whole app and the container: a load, an eject, a disc change and replaced trips, with and without reduced motion. The live check is 5.69q (item 5, reduced motion through CDP). |
| Rollback boundary | The added tests in `ui/src/App.motion.test.tsx`, `ui/src/features/turntable/TurntableContainer.scene.test.tsx`, `ui/src/features/turntable/scene/TripOverlay.test.tsx` and `ui/src/features/turntable/motion/useMotion.test.tsx`, this section and the 5.69p checkbox in `tasks.md`; no production code. |

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72a the four sheets of round 3 and the ART GATE, 2026-12-16

### Recorded before any sheet was edited (from today's `label-ring` sheet, `labelRing.draw(layout)`)

The cap is the 5 x 5 box centred on the label (columns 17 to 21, rows 17 to 21 of frame 0). `#` ink, `o` shade, `s` sage, `m` mist, `.` clear.

Frame 0 cap (21 pixels: 12 ink, 3 shade, 3 sage, 3 mist, with the 4 corners clear):

```
.###.
#mms#
#mso#
#soo#
.###.
```

Frame 1 cap (squashed to 4 columns, columns 17 to 20; 16 pixels: 10 ink, 2 shade, 2 sage, 2 mist):

```
.##.
#ms#
#mo#
#so#
.##.
```

Frame 2 cap (squashed to 2 columns, columns 18 and 19; 10 pixels: 4 ink, 2 shade, 2 sage, 2 mist):

```
##
ms
mo
so
##
```

Tone counts of each frame OUTSIDE the cap's box (what the outline, the lit ring and the corners hold today; the cap box becomes clear):

| Frame | ink | shade | sage | mist | clear (outside the box) |
|---|---|---|---|---|---|
| 0 | 108 | 34 | 32 | 34 | 1,288 |
| 1 | 94 | 30 | 30 | 30 | 1,317 |
| 2 | 82 | 27 | 24 | 27 | 1,351 |

Baseline of `pnpm -C ui exec vitest run scripts/art` before any edit: 1,402 passed and 5 failed, all five by the 5 s test timeout under the parallel load (`mockup.test` 'are composed at the base size times the scale', `tonearm.geometry.test` 'lift 0 is the seated arm', `index.test` 'renders every registered sheet' and 'is reproducible', `rings-squash.test` 'draws each frame as one closed one-pixel ellipse'); an earlier identical run failed 3 of them. They are timeouts, not assertions, and are unrelated to this task.

### What was built (5.72a, not committed, not approved)

Strict TDD, RED then GREEN, nothing committed, `art:approve` and `art:build` not run, 5.72a not ticked (the maintainer approves the four sheets first; the files go into the commit of 5.72b).

- `label-ring.mjs`: `drawRing` and `drawSquashed` leave the interior clear; `drawCap` and the `raise` import are gone; `spindleDiameter` stays exported (the hole size). Frames 0 to 2 hold 228, 184 and 160 opaque pixels: the recorded counts outside the cap, plus the 20 gap pixels of frame 0 (see 'Correction' below).
- `record-size.mjs`: `DISC_SIZES` = 82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123; `RECORD_SIZE_FRAMES` = `{ disc: 0, ring: 12 }`; 24 frames; label sizes 26, 26, 27, 29, 29, 31, 32, 34, 34, 36, 38, 39; `fillGaps` moved to `label-ring.mjs` (see 'Correction' below); the sheet draws `drawRing(labelSize(size))` directly and its pixels are unchanged (gaps inked per disc: 20, 20, 8, 16, 16, 0, 8, 4, 4, 8, 0, 20).
- `rings-size.mjs` (new): 82 frames of 125 x 125, 10,250 px wide, frame = diameter - 34, odd = `circlePoints`, even = the edge of `roundMask`; exports `RINGS_SIZE_FIRST` 34, `RINGS_SIZE_LAST` 115 and `ringsSizeFrame`.
- `spindle.mjs` (new): one 5 x 5 frame, anchor (2, 2), today's cap pixel for pixel (21 opaque: 12 ink, 3 shade, 3 sage, 3 mist, 4 clear corners).
- `index.mjs`: 24 sheets, `rings-size` then `spindle` right after `record-size`.
- Pinned hashes (taken after the structural tests passed): `label-ring` c7ea878c9c09... (after the correction; 58118a81f6ee... before it), `record-size` 31771b070d00..., `rings-size` afa1ac7659dc..., `spindle` b99799cd5830... (full values in the tests).
- `design/art/generated/` regenerated by `pnpm -C ui art:gen`: `label-ring.png` and `record-size.png` changed, `rings-size.png` and `spindle.png` new, every other sheet byte-identical in pixels.

### TDD Cycle Evidence (5.72a)

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| 5.72a label-ring | `label-ring.test.ts` | Unit | 5 timeouts in the area at baseline, none in this file | Seen failing: 'no ring has a cap' (cap box not clear), 'draws a smaller ring ... middle clear' (26: got 3, a cap pixel), 'has nothing in the middle' (got 2, 0, 0, 0, 0), both squashed 'outlines the ellipse' and 'has no cap', both squashed hole sizes; 'outside the cap ... counts recorded' is a PIN, green from the start by design | 33/33 | 3 frames x 2 tests, 9 sizes of `drawRing` | Header and recipe comments rewritten, unused imports removed |
| 5.72a record-size | `record-size.test.ts` | Unit | 57/57 | Seen failing (15): sheet count 12 not 24, 'has 24 frames', 'the twelve sizes are DISC_SIZES' (six sizes), six ring tests ('one closed circle' fails: cap inside), 'no ring has a cap' (cap in the middle), the gap pins, 'gives each disc more pixels' | 99/99 | 12 sizes by `it.each`; formula check at i = 2 to 12 | n/a |
| 5.72a rings-size | `rings-size.test.ts` | Unit | N/A (new) | Whole file failing: `Cannot find module './rings-size.mjs'` | 7/7 | 82 diameters, even and odd, `rings` equality at 32 odd diameters | n/a |
| 5.72a spindle | `spindle.test.ts` | Unit | N/A (new) | Whole file failing: `Cannot find module './spindle.mjs'` | 6/6 | pixel rows + tone counts + layout position | n/a |
| 5.72a index | `index.test.ts` | Unit | 4 (2 timeouts at baseline) | Seen failing: 'registers 24 sheets' (got 22) and 'renders every registered sheet by name' (22 names) | 4/4 | n/a | n/a |

### Work unit evidence (5.72a)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm -C ui exec vitest run scripts/art/sheets/rings-size.test.ts scripts/art/sheets/spindle.test.ts scripts/art/sheets/index.test.ts scripts/art/sheets/label-ring.test.ts scripts/art/sheets/record-size.test.ts`: 5 files, 153 passed. `pnpm -C ui exec vitest run scripts/art`: 43 files, 1,465 passed, 1 failed (`check.test` 'passes on the committed workspace': the three pending approvals), 4 skipped. `pnpm -C ui lint` and `typecheck` clean. `pnpm -C ui art:check` fails with exactly: `sprites/label-ring.png is integrated without a matching approval`, `sprites/record-size.png is integrated without a matching approval`, `sprites/manifest.json is out of date: run art:build`. |
| Runtime harness command/scenario and exact result | N/A for the sheets (no runtime boundary). Contact sheets built by a script outside the repository from the generated PNGs and the round-2 references, in `C:\Users\Arnia\.claude\projects\C--elepe\elepe-work\g3\round3\`: `95-record-size-sheet.png`, `95-rings-size-sheet.png`, `95-hole-at-sizes.png`, `95-discs-vs-plan.png`. |
| Rollback boundary | `ui/scripts/art/sheets/label-ring.mjs`, `label-ring.test.ts`, `record-size.mjs`, `record-size.test.ts`, `design.md` (one line in R3-2), `rings-size.mjs`, `rings-size.test.ts`, `spindle.mjs`, `spindle.test.ts`, `index.mjs`, `index.test.ts`, `ui/scripts/art/mockup.test.ts` (two sheet counts), `design/art/generated/` (4 PNGs) and this section. |

### Deviations and notes (5.72a)

- `mockup.test.ts` pins the number of sheets twice (22): changed to 24 (3 lines, a comment and two counts). Not in the task's file list; `mockup.mjs` itself is untouched.
- `art:gen` does not list pending sheets (only `art:check` and `art:build` do); the pending list above comes from `art:check`.
- The frames of `record-size` repeat where two discs share a label size: rings 13, 17 and 21 equal rings 12, 16 and 20 pixel for pixel (labels 26, 29 and 34). The sheet keeps 24 frames as designed; the 'no frame is a copy of another' test now says that only rings of equal label size repeat.
- The flight ring of disc 123 had 20 diagonal-gap pixels inked while label-ring frame 0 left them clear. Closed by the 'Correction' below.
- Test failures outside this task, `pnpm -C ui test` (177 files, 3,804 passed, 83 failed, 4 skipped): `scripts/art/check.test.ts` (1, the pending approvals), `src/features/turntable/motion/recordSizes.test.ts` (3: it reads the generator, six sizes and 12 frames; fixed by 5.72b), `src/features/turntable/scene/labelClip.test.ts` (78: it builds clips from the six old sizes and from a spindle cap inside the ring; fixed by 5.72b) and `src/styles/fringe.test.ts` (1: the real-browser capture fails on a temporary page file (ENOENT and ENOTEMPTY on two runs), environmental and unrelated to sheets, not compared with a baseline).

### Correction before the art gate (orchestrator decision, 2026-12-16): the full ring inks its diagonal gaps

Decision: `label-ring` frame 0 paints its 20 diagonal-gap pixels `ink`, as the flight rings do. On the seat the platter behind is ink, so nothing visible changes; on grow ticks 13 and 14 and while landing the 125 disc is off its seat over a dithered deck, and the clear gaps would glint for a tick. Recorded in `design.md` R3-2.

- RED, seen failing for the stated reason: the pin of frame 0 became ink 128 with shade, sage and mist unchanged (and the 'no ring has a cap' total 228) and failed on today's 108; new `describe` 'the full ring has no clear pixel between its outline and its lit ring' failed at the seven label sizes that have gaps (26, 27, 29, 32, 34, 36, 39: the recipe strands 20, 8, 16, 8, 4, 8 and 20 pixels) and for frame 0 (20 stranded, 108 ink); the 'ring is the full ring of its label size' test of `record-size` failed at the ten discs whose label has gaps (the sheet inked them, `drawRing` did not yet). Passing from the start: the sizes with no gap (31 and 38), and the squashed frames 1 and 2 (no gap: checked, no change needed).
- GREEN: `fillGaps` (with its `flood`) moved from `record-size.mjs` to `label-ring.mjs` and `drawRing` calls it for every size, so there is one code path; `record-size.mjs` loses `fillGaps`, `flood`, `flightRing` and the `INK` import and draws `drawRing(labelSize(size))`. `label-ring` frame 0 now has 128 ink pixels (108 + 20); frames 1 and 2 are unchanged. The `record-size` pixel hash is unchanged (`31771b070d00...`), so that sheet is byte-identical. The gap-count pins (20, 8, 16, 0, 8, 4, 8, 0, 20 by label size) moved from `record-size.test.ts` to `label-ring.test.ts`, where they compare `drawRing` with the recipe without the fill.
- Header comments of `label-ring.mjs` and `record-size.mjs` corrected. `art:gen` regenerated `label-ring.png` (only it changed); `95-hole-at-sizes.png` regenerated (the blue gap specks at 125 are gone). `labelClip.test.ts` still says 'the sheet's `fillGaps`' in a comment: 5.72b rewrites that file.

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72b the approved art lands with everything that reads it, 2026-12-16

### Art approval (recorded here, as the task asks)

On 2026-12-16 the maintainer explicitly delegated the review of the four round 3 sheets to the orchestrator ("Aproba si las ves bien"), who reviewed and approved `label-ring`, `record-size`, `rings-size` and `spindle` as they stood in `design/art/generated`. Apply then ran `pnpm -C ui art:approve` for exactly those four (hashes `c7ea878c9c09`, `31771b070d00`, `afa1ac7659dc`, `b99799cd5830`, dated 2026-12-16), and `pnpm -C ui art:build` (24 approved, 0 pending, 0 stale). Before approving, `art:gen` was re-run and the four generated PNGs were byte-identical (md5), so no pixel changed. No other sheet was approved. `art:check` is ok. This closes 5.72a, whose files are in the same commit.

### What was built

- `recordSizes.ts`: twelve `DISC_SIZES` (82 to 123), disc frames 0 to 11 and ring frames 12 to 23, new `ringsSizeFrame(diameter)` (diameter - 34, null outside 34 to 115) and `holeSize(size)` (4, 4, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5 and 5 at 125; the generator's `spindleDiameter` rule on the label size, compared by a test).
- `trip.ts`: `GROW_TICKS` 14; `growTicks()` is the R3-4 line, `x = 63 + 15.5 h - 62 (t^3 - 2 t^2 + t)`, `y = 250 - 117.5 h`, sizes `[...DISC_SIZES, 125, 125]`, boxes through `discBox`; they equal the design's 14-box table exactly. A load is 39 ticks and a disc change 48 (until 5.72d changes the dither ticks). The largest middle step is 12.83 px.
- `label-ring.mjs` gained two exports (no pixel changed): `drawSquashed` and `holeMask(size, body)`, the spindle's silhouette (the round mask of `spindleDiameter`, or the squashed cap's ellipse of 4 and 2 columns).
- `labelClip.ts`: each path is built from `drawRing(n)` or `drawSquashed(39, body)` (no whole sheet is drawn at module load) and holds the interior's rows then the hole's rows as extra rectangles. The `<path>` is drawn with `clipRule="evenodd"` in `SceneView` for the three label clips and the twelve size clips. `sizeClipPath` throws for anything but the twelve sizes. Clip pins: lengths 1830, 1826, 1836 and SHA-256 per frame (taken after the structural tests passed).
- `SceneView.tsx`: the fixed `spindle` layer at (76, 130), 5 x 5 (`anchors.spindle` less the sheet's anchor), between the flip shadow and the record, with no `scene__disc`, no `--lift`, no frame to write.
- `TripOverlay.tsx`: the 125 layers (body, shadow, label, record ring) take their position from the disc's box (`seated.body`, `seated.ring` added), so on grow tick 13 (box 15, 72) they are one pixel up and left of the seat.
- Tests rewritten, not deleted: `recordSizes.test`, `trip.test` (the table, the formula, the 13.5 px step, no shrink, only sizes with a frame, the 48-tick reverse-and-forward), `labelClip.test` (the hole at the 13 sizes and the 2 squashes, the R2-1 scan extended to every 15 degrees at the 3 frames and the 12 sizes, with a control that the scan fails under the non-zero rule), `SceneView.test`, `scene.css.test`, `TripOverlay.test`, `sprites.test` (24 sheets), `transitions.test` (39 and 48), `useMotion.test` (39, 48, the eject and the landing times), `TurntableContainer.load.test` and `App.motion.test` (counts). `design/art/README.md` documents the 24 sheets.

### TDD Cycle Evidence (5.72b)

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| sizes | `recordSizes.test.ts` | Unit | 3 failing at baseline (it read the generator: six sizes) | Seen failing (23 of 42): twelve sizes, labels, hole sizes (no `holeSize`), frames 0 to 11 and 12 to 23, `ringsSizeFrame` (no export), the built frames | 54/54 | 12 sizes by `it.each`, 16 sizes with no frame, 82 diameters | Constant named, parity formula shared with `labelSize` |
| trip | `trip.test.ts` | Unit | 15/15 before | Seen failing (22 of 37): six ticks instead of 14, 31 and 32 instead of 39 and 48, no table | 37/37 | The table, the formula, the step bound, monotone sizes, reversal at 48 | `X_DIP` constant, comment rewritten |
| clips | `labelClip.test.ts` | Unit (pixel scans) | 73 failing at baseline (it built clips from the old sizes and a cap in the ring) | Seen failing (183 of 242): no hole in any clip, `labelClipPath(1)` and `(2)` holes, the scan `shown` in the hole at every size and turn | 242/242 | 13 sizes, 3 frames, 10 archetypes x 2 seeds x 24 turns, the non-zero control | The two loaders folded into `pathOf` |
| scene | `SceneView.test.tsx`, `scene.css.test.ts` | Component | 72/72 | Seen failing (14): no spindle layer, no `clip-rule`, order, placement | 78/78 | Flip, load, eject, disc change, playing; with and without a record | None needed |
| overlay | `TripOverlay.test.tsx` | Component | 29/29 | Seen failing (3 new or changed): the 125 disc stays on the seat; the frame names | 32/32 | Tick 13 off the seat, tick 14 and the landing on it | None needed |
| counts | `sprites`, `transitions`, `useMotion`, `TurntableContainer.load`, `App.motion` | Unit, integration | green at 31 and 32 | Seen failing on the new counts (22 sheets, 31, 32, six sizes) | all pass | n/a | n/a |

The `sprites.test` sheet counts (24 sheets, `record-size` 24, `rings-size` 82, `spindle` 1) failed at the end of 5.72a (manifest out of date) and pass after `art:build`; they are the approved art's own pins.

### Work unit evidence (5.72b)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm -C ui exec vitest run src/features/turntable/motion/recordSizes.test.ts src/features/turntable/motion/trip.test.ts src/features/turntable/scene/labelClip.test.ts src/features/turntable/scene/SceneView.test.tsx src/features/turntable/scene/TripOverlay.test.tsx`: all pass (54, 37, 242, 78, 32). Full: `ELEPE_BROWSER=... pnpm -C ui test`: 177 files, 4,026 passed, 4 skipped. `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the container and the whole app: a load of 39 ticks, an eject of 39 and a disc change of 48 (`TurntableContainer.load.test`, `App.motion.test`, `useMotion.test`). Not run: the real app (the maintainer's live check is 5.70f). |
| Rollback boundary | The commit of 5.72b: the four approved sheets and their outputs, `recordSizes`, `trip`, `labelClip`, `SceneView`, `TripOverlay` and their tests. |

### Deviations and notes (5.72b)

- Size: about 1,090 authored lines for 5.72b alone (1,883 added plus deleted across source and tests, less the 796 of 5.72a's scripts), against ~330 forecast, about 75% tests. The rewrite of `labelClip.test` (332) and the table, formula and scan pins explain it; `size:exception` is already accepted for PR 5j-6b.
- `App.motion.test`: the hand-driven clock steps `FRAME_MS + 1e-3`. With 39 ticks the float error of repeated additions made one tick last two steps (the engine does `floor((now - start) / FRAME_MS)`), which counted one extra sample. A fixture fix; the engine is untouched and a real `requestAnimationFrame` clock never lands on a tick boundary exactly.
- A flight disc's record-sized cell now starts left of the device on the first grow ticks (`--x` of -3 at tick 1: the box left is 18 and the cell offset 21); its own pixels are inside. `TripOverlay.test` accepts a negative whole `--x` and says so.
- `scene.css.test` has one pin (green from the start): no rule of `scene.css` names the spindle.
- `mockup.mjs` needed no change (`mockup.test` passes).

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72c the rings travel with the record, 2026-12-16

### What was built

- `rings.ts`: the method of `ringRadii` is now two shared helpers, `fitting` (merge the inner one of the closest pair until the count fits) and `nudge` (outside in to the gap, then inside out back into the band), with `ringRadii`'s output unchanged (its 10 tests are untouched and green). New pure `flightRings(radii, size)`: each ring is (2 r + 1) x size / 125 made the parity of the size, never smaller than the same ring (by index) at the previous flight size (the sizes below it in `DISC_SIZES` are worked out first, in order), kept 4 apart in diameter inside the band of the size (26 px and 58 px rings scaled, in the parity of the size), merged only when `floor((max - min) / 4) + 1` rings do not fit. At 125 the diameters are 2 r + 1, the radii of `ringRadii`. A side of 17 rings has 11 at 82 and all 17 at 125.
- `useSideRings.ts` (new): the `seen` / `before` logic of `SceneView` as one hook (`radii` and `before`), used by `SceneView` and by `TripOverlay`. `SceneView` behaves as before.
- `TripOverlay.tsx`: keeps the record that leaves (not just its album and cover), so an eject still carries its rings; two sets of ring layers, arriving and leaving, chosen by `frame.outgoing` (`data-outgoing` on the overlay root, written each draw): `rings` frames at 125 (via `RingsLayer` with the new `flight` prop) moved with the disc's box, `rings-size` frames below it on the disc's own cell (`box - cellOffset(size)`), one layer per ring and `data-off` for a ring a small disc has no room for. They sit in the disc's group after the body and before the label, so the sleeve's edge cuts them with the disc. The draw effect depends on the two radii sets, so rings that arrive late (the sides were unknown when the wait ended) show on that very render.
- `trip.ts`: `Trip.rings` is removed. `transitions.ts`: `incomingAt("changeDisc")` is the first tick of the arriving disc's way out (lift 2, shrink 14 and into the sleeve 8 after the first trip tick: trip tick 25 of 48).
- `tripOverlay.css`: the outgoing and incoming rules for the two sets and the off rule.

### TDD Cycle Evidence (5.72c)

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| `flightRings` | `rings.test.ts` | Unit | 11/11 (`ringRadii`, frames) | Seen failing (9 of 20): `flightRings` is not exported | 20/20 | 13 sizes, 4 sides (3, 8, 9 and 17 rings), diameters by hand at 82, 123 and 125 | `fitting` and `nudge` extracted; `ringRadii` tests green throughout |
| trip model | `trip.test.ts`, `transitions.test.ts`, `useMotion.test.tsx` | Unit | 119/119 | Seen failing (3): a tick still has `rings`; `incomingAt` is the landing; the transition keys | all pass | load, eject, change disc | None needed |
| `useSideRings` | `useSideRings.test.tsx` | Hook | N/A (new) | Whole file failing: cannot resolve the module | 4/4 | Side change, late sides, new album, no record | Extracted from `SceneView` with its 78 tests unchanged |
| overlay rings | `TripOverlay.test.tsx` | Component | 32/32 | Seen failing (7 of 40): no ring layers at any tick, no leaving or arriving set, no `data-outgoing`, none after late sides | 40/40 | A 17-ring side (11 to 17 drawn), a 3-ring side at every size, a disc change 1 ring to 3 rings, an eject, late sides | None needed |
| overlay css | `tripOverlay.css.test.ts` | Unit | 12/12 | A pin, green from the start (the rules were written with the GREEN) | 13/13 | n/a | n/a |

### Work unit evidence (5.72c)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm -C ui exec vitest run src/features/turntable/scene src/features/turntable/motion`: all pass. Full: `ELEPE_BROWSER=... pnpm -C ui test`: 178 files, 4,048 passed, 4 skipped. `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The overlay on the real `sequenceFor("changeDisc")` and `incomingAt`, tick by tick for 48 ticks, with the state already on side C: the leaving side's rings on ticks 1 to 24 and the arriving side's own on 25 to 48 (`TripOverlay.test`). The real app is not run. |
| Rollback boundary | `rings.ts`, `useSideRings.ts`, `RingsLayer.tsx`, `SceneView.tsx`, `TripOverlay.tsx`, `tripOverlay.css`, `trip.ts`, `transitions.ts` and their tests. |

### Deviations and notes (5.72c)

- Size: about 800 authored lines (712 added, 94 deleted), against ~220 forecast, about 70% tests (the 4-side by 13-size property tests, the 48-tick disc change and the hook's four cases).
- The design's "(only a side with about 17 rings ever loses one)" is not what the numbers give: the band at 82 is 34 to 76 across, so 11 rings fit at a gap of 4, and a side of 12 or more rings loses some on the smallest discs. The spec says a side so crowded that its rings cannot keep a clear pixel MAY show fewer; the test pins the exact count from the band (`min(rings, floor((max - min) / 4) + 1)`) and the two ends survive. A side of nine rings (a 10-track side) keeps all of them at every size.
- On the way up, a ring's own parity-rounded diameter is always at least the previous size's, so the "never smaller" floor never changes a value for any radius from 26 to 58 (checked by a throwaway script); it is kept (with the parity step) as the guard the design asks for.
- The overlay's ring layers are named `disc-ring`, `disc-ring-outgoing`, `disc-ring-size` and `disc-ring-size-outgoing`, so the scene's own `ring` layers (which the container tests count) are never mistaken for them.

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72d the trip model of round 3, the engine and the dither it draws, 2026-12-16

### What was built

- `bayer.ts` (new): `bayerTile(level)` returns the 4 x 4 SVG data URI of a level (a cell lit when its entry is below the level; level 0 empty, 16 full; every level adds one cell; `RangeError` outside 0 to 16). The matrix is in `bayer.ts` itself (`BAYER_MATRIX`) and `bayer.test.ts` compares it with the generators' `BAYER4`, so the app does not import the generator (orchestrator correction, 2026-12-16).
- `trip.ts`: `Trip` = `dim` 0 to 16, `shelf` 0 to 16, `cover` (box and `ring`) or null, `disc`, `away`. `DIM_TICKS` 6; a load is 47 ticks: dim 1, 3, 4, 5, 7, 8 and shelf 13, 11, 8, 5, 3, 0 on ticks 1 to 6, the cover box on `origin` with its ring, dim 8 and shelf 0 through tick 41 (cover to the bay, hold, out, grow, landing), then dim 7, 5, 4, 3, 1, 0 on ticks 42 to 47 with the record on its seat (shadow 0, `away` false) and the bay's cover without its ring. The cover is drawn on every tick. An eject is the exact reverse (it starts at level 0, so its first tick looks like rest, as approved) and a disc change is the reverse of ticks 18 to 41 then ticks 18 to 41 with `dim` and `shelf` 0 (48 ticks). Checked tick by tick against `93-plan.json`: the 47 dither levels, the shelf levels and the nine cover boxes of the dim in and cover phases are identical.
- `transitions.ts`: `MotionStep.shelf`; the `final` step has `shelf` 16 after an eject and 0 otherwise; arm steps are 0; a trip's steps carry the trip's shelf except for a load that replaces another record (new parameter `shelfShown`, false then), which has 0 on every step. `landedAt` stays "the first step with `away` false", now trip tick 42 (tested).
- `motionEngine.ts`: `MotionFrame.shelf` is the step's, and outside a sequence 16 with no record and 0 with one (so the tick on which `trip` becomes null already has 16 after an eject, an eject before the landing ends at once with 16, and reduced motion goes between 16 and 0 at once). The engine passes `wasEmpty` (the previous snapshot was idle) as `shelfShown`, also when it plans a load's tail again.
- `TripOverlay.tsx` and `tripOverlay.css`: `data-dim` is the level (1 to 16, none at 0) and the overlay writes the mask of `bayerTile(level)` as `--tile` on the dither, in the same draw; the mask is 4 art px wide and anchored on art pixel (0, 0) (the box starts on row 16, a multiple of 4). The old 2 x 2 tiles are gone. The cover's ink ring is drawn only with `data-cover-ring`. The disc group and the cover stay after the dither in the document, so neither is ever dithered; the strobe band and what shows through a flight disc's hole are under the dither.

### TDD Cycle Evidence (5.72d)

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| `bayerTile` | `bayer.test.ts` | Unit | N/A (new) | Whole file failing: cannot resolve `./bayer` | 6/6 | 17 levels, the matrix against `BAYER4`, the cell added per level, out-of-range levels | None needed |
| trip model | `trip.test.ts` | Unit | 37/37 | Seen failing (13 of 40): `DIM_TICKS` 2, 39 ticks, dim 1 and 2, no shelf, no ring, no disc on the dim-out ticks | 45/45 with `bayer.test` | Table, three trips, the reverse, 4 origins | Constants and one `covering` helper |
| steps and engine | `transitions.test.ts`, `useMotion.test.tsx` | Unit, hook | 88/88 and 60/60 | Seen failing (22 of 88 on the step literals and the new shelf describe; 8 of 65 for the frame's shelf, the 47 ticks, the eject before landing) | 88/88 and 65/65 | Load from empty, replaced load, eject, five other kinds, reduced motion, tick 42 | None needed |
| overlay | `TripOverlay.test.tsx` | Component | 43/43 | Seen failing (11 of 43: the mask, the ring marks, and the indexes the new table moves) | 43/43 | 47 ticks of a load, an eject, 16 levels | None needed |
| overlay css | `tripOverlay.css.test.ts` | Unit | 14/14 | Seen failing (4): the 2 x 2 tile, two levels, the ring on the cover rule | 14/14 | All 16 levels decoded over an 8 x 8 window, 1x to 4x | None needed |
| counts | `SceneView`, `TurntableContainer.load`, `App.motion` tests | Integration | green at 39 and 48 | Seen failing on the new counts (16 of the area) | all pass | n/a | n/a |

### Work unit evidence (5.72d)

| Evidence | Value |
|---|---|
| Focused test command and exact result | `pnpm -C ui exec vitest run src/features/turntable src/App.motion.test.tsx`: 1,545 passed. Full: `ELEPE_BROWSER=C:\Program Files\Google\Chrome\Application\chrome.exe pnpm -C ui test`: 179 files, 4,072 passed, 4 skipped. `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates` empty. |
| Runtime harness command/scenario and exact result | The real engine on a hand-driven clock through the container and the whole app (`TurntableContainer.load.test`, `App.motion.test`, `useMotion.test`): a load of 47 ticks, an eject of 47, a disc change of 48, an eject before the landing, a load replacing a load, reduced motion. The real app was not run, and the dither at 4x is not measured. |
| Rollback boundary | `bayer.ts`, `trip.ts`, `transitions.ts`, `motionEngine.ts`, `TripOverlay.tsx`, `tripOverlay.css` and their tests. |

### Deviations and notes (5.72d)

- Size: about 800 authored lines (587 added, 219 deleted) against ~330 forecast, mostly tests that moved from 2 to 6 dim levels and from 31 and 39 to 47 ticks.
- `App` still hides the panel while the engine is busy: the stage that dissolves it from `frame.shelf` is 5.72e. `frame.shelf` and `trip.shelf` are written and tested but nothing draws them yet.
- `App.motion.test` and `TurntableContainer.load.test` count ticks with `data-dim` present, and tick 47 of a load (and tick 1 of an eject) is level 0, so they see 46 dithered ticks of 47.
- The `useMotion.test` fixture times moved (an eject needs about 4 s). No engine timing changed.

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72e to 5.72h the panel stage, the kept deck, trips on the shelf and the sleeve as one object, 2026-12-16

Mode: Strict TDD (runner `pnpm -C ui test`). One commit each: 5.72e `0975803`, 5.72f `4dfde2b`, 5.72g `9e09fe3`, 5.72h (this commit).

### 5.72e the panel stage, the hand-offs and what is never dithered

- `PanelStage.tsx` and `panelStage.css` (new): a box the size of the device art (z 3, no pointer event of its own; the panel in it takes them again) that holds the shelf panel and, in the same motion draw as the overlay, writes `hidden` at level 0, the mask of `bayerTile(level)` as `--tile` (with `data-shelf`) at 1 to 15 and nothing at 16, from `frame.shelf`, never from React state. React owns only `inert`. The mask is 4 art px wide, anchored on art pixel (0, 0) of the device (the box is the whole device, so no offset exists). A strip of the `chassis` sprite on art rows 62 and 63, x 10 to 189, rides in the same mask (it covers the arm's two top rows at 16 and uncovers them cell by cell). `TurntableContainer` renders the stage between the view and the overlay (`panel` prop); `App` passes the panel and no longer owns its `hidden`. The stage is `inert` from the React state while a record is on or an eject runs.
- `TripOverlay`: z 4; a `disc-sheen` layer (the scene's own `frame.sheen`, placed by the disc's box, 125 only) and a crisp `disc-spindle` copy at (76, 130), shown while the 125 disc is on its seat (16, 70) whatever its shadow (`data-disc-seat`, the 2026-12-16 decision); on grow tick 13 the disc is one pixel off and has no copy, so the hole shows the dithered deck. Order in the group: shadow, body, rings, sheen, label, label ring, spindle. `settings.css`: z 5.
- Tests: `PanelStage.test` (9: per tick of a load 13, 11, 8, 5, 3, 0 and an eject's reverse, `inert` only from the prop, no re-render, nothing touched on a still tick, agreement with the overlay after one notification), `panelStage.css.test` (geometry, mask, z 3 under 4 under 5, and the pin that the arm and its shadow at rest do not meet the record's circle: green from the start), `tripOverlay.css.test`, `TripOverlay.test` (sheen, label angle, spindle on exactly 9, 9 and 6 ticks of a load, an eject and a disc change, group order), `settings.css.test` (z 5), `App.motion.test` (the two cases that expected the panel hidden during dim in and dim out rewritten as the 13, 11, 8, 5, 3, 0 dissolve and the 0, 3, 5, 8, 11, 13, 16 return with a cover on every tick; stage and overlay agree; a re-render mid-trip resets neither; the stage is inert for the whole load and eject; settings is operable on every tick). `App.history.test`: the History key is out of reach in the inert stage on the first tick of a load.
- RED seen: no `.panel-stage`, no `PanelStage` module, no sheen or spindle layer in the overlay, no z 4 and z 5.
- Gates at the commit: `pnpm -C ui test` 181 files, 4,098 passed; lint, typecheck, `art:check`, `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` empty. Authored lines: about 825 against ~330 (about 62% tests).
- Not verified without the real app: the mask at 4x (the plan keeps the levels and narrows the box first if a tick drops), and the look of the strip against the chassis.

### 5.72f the deck stays drawn through an eject, and Drop during a trip

- `useShownRecord(state, motion.busy)`: the record state while there is one and, once it goes, the last one until the engine is no longer busy. It lets go in a layout effect that runs after `useMotion` has seen the new state, reading `busy.get()` from the engine itself (the value of the render is one state behind); an eject with no trip lets go at once. The kept record sits in a small keeper (written in an effect, read in render) so the lint rule against state set in an effect is respected.
- `TurntableView` gets `shown` and `tripping`. The strip's keys (`RecordKeys`), the plate's counter and the Drop key's transport come from `shown`; the display, the heading, the spoken clock, the live regions, the bay's button and every `inert` come from `state`. `RunoutView` is split into `RunoutSpoken` and `RunoutActions`. While `shown` is only kept the strip is inert and its keys send nothing. The heading effect leaves focus on the Drop key during an eject.
- `DropLiftKey` `disabled`: `aria-disabled`, still focusable, no command, no pressed frame. `trippingState` (engine and `useMotion`): true while a load, an eject or a disc change runs or a disc change is held, not derived from `busy`.
- `SceneView` and `TripOverlay` take `shown` (their `kept` copies are gone). `turntableStore.load` asks for the sides with the load: an answer that comes first is in the first record state, a later one is set when it arrives, a failed one leaves the record playable; the load never waits.
- Tests: `useShownRecord.test` (5), `TurntableView.test` (cued, needle up and run out kept; the kept view feeds no display or live region; the Drop key), `DropLiftKey.test`, `useMotion.test` (tripping), `turntableStore.test` (5), `App.motion.test` (every eject tick keeps the strip's key element and the counter's text and focus on the heading; the Drop key is aria-disabled and keeps focus on every tick of an eject; aria-disabled from tick 1 of a load), `TurntableContainer.load.test` (a disc change; the sides with a store load). `TurntableContainer.load.test` "Drop in the middle of a load" was rewritten: the key is now aria-disabled and a press changes nothing.
- RED seen on each unit; for the App-level cases by taking the `shown` and `tripping` wiring out of the container for a run. The rewritten "Drop in the middle of a load" case was not run against the old code.
- Gates: 182 files, 4,132 passed; the other gates clean. About 1,010 authored lines against ~300 (about 60% tests).

### 5.72g trips start and end on the shelf

- `shelfStore`: `shown: { id, index } | null`, `flipTo(index)` (clamped), `returnToCrate(id)` (closes the open sleeve and shows `id`; the list loaded with no such album keeps what the crate had; the list not loaded keeps the id and resolves it when the list arrives), a new list keeps the id and clamps the index if it is gone, a logout clears `shown` and the kept id. `CrateView` is controlled (`index`, `onFlipTo`); `ShelfView` and `ShelfContainer` pass them down.
- `App` creates the shelf store, calls `returnToCrate` on "Put on the turntable" before `turntable.load` and, while the platter holds album X, whenever X or the list changes (a restart, an outside load, an album flipped away from). The history shows only while `showHistory && !onPlatter`, and the flag is cleared when a record arrives by adjusting state during render, not through `swap`, so the focus effect (now guarded) moves no focus.
- Tests: `shelfStore.test` (9), `CrateView.test` (controlled: 5), `ShelfView.test` (an owner for the crate), `App.panels.test` (the four starts, an album not on the shelf, an empty shelf, a shelf that arrives late, a failed load, focus on the crate's cover key), `App.motion.test` (no tick of a load from the open sleeve shows it; the eject ends on the crate with the platter's album), `App.test` (three cases that pinned the open sleeve coming back were rewritten: the eject now ends on the crate).
- Gates: 182 files, 4,158 passed; the other gates clean. About 660 authored lines against ~250 (about 65% tests).
- `screenFocus.ts` needed no change: the existing effect already moves focus to the crate's cover key when the eject ends, and the heading effect in `TurntableView` carries the first move.

### 5.72h the sleeve is one object

- `crateCoverRect(m)` is the picture: the cover button's box less 1 px per side (`{x + 1, y + 1, w - 2, h - 2}`), so the 3x pixel face is (46, 80, 108 x 108) and the overlay's ring is on the button's own border. `shelf.css`: `crate-in` plays only under `data-flip` (reduced motion: none). `CrateView` sets `data-flip` on the page it flips to (`flipTo`, arrows, Home, End); the mark goes at `animationend`, at `animationcancel` (the browser cancels the slide when the panel is hidden), after 400 ms if the browser says nothing, and at once when the album changes from outside (the mark is only valid while the index is the one the flip went to), so a trip's return never slides. `shelfStore.coverOf(id)`; `SceneView` and `TripOverlay` draw `sides?.image_url ?? coverOf(id)` and the overlay keeps the first url of the album for the whole trip.
- Tests: `crateLayout.test` (the six pictures, the button less 1 px, the ring on the button's border), `shelf.css.test` (new) and `crate.css.test`, `CrateView.test` (the flip mark: shown, direction, arrows, end, cancel, timer, outside change), `shelfStore.test` (coverOf), `TripOverlay.test` and `SceneView.test` (the shelf's cover with the sides unknown, first url kept), `App.motion.test` (a load from the crate draws the shelf's cover on all 47 ticks at the crate's picture with its ring and the same box on ticks 1 to 6; an eject holds the cover at the same box with its ring for its last 6 ticks, the tick after it has the crate's own cover whole, no flip mark on any tick; an album off the shelf).
- The empty tick of R3-5 was closed in 5.72d (`final` has `shelf` 16) and 5.72e (the stage writes from the same frame); the App-level tests of 5.72e and 5.72h pin it.
- Gates: 183 files, 4,182 passed; the other gates clean. About 550 authored lines against ~150.
- Not verified without the real app: that `animationcancel` fires in WebView2 when the panel hides (the 400 ms timer is the fallback, and a trip is 3.9 s), and the pixels of the cover at hand-off.

## Slice 5j-6b (PR 5j-6b, `feat/m1-device-27`), 5.72i gates and the orchestrator's capture, 2026-12-16

Captured in the real app (`pnpm dev`, CDP, 3x, the state sampled on every animation frame and a screencast). Files: `elepe-work/g3/round3/97-*`.

| Check | Result |
|---|---|
| Load | 47 ticks in 3,919 ms; dither 1, 3, 4, 5, 7, 8 and 7, 5, 4, 3, 1, 0; shelf 13, 11, 8, 5, 3, 0; cover and disc sizes as `93-plan.json` |
| Eject | 47 ticks in 3,920 ms, the reverse; strip, counter and Drop key drawn on every tick; Drop `aria-disabled`; no `data-flip` |
| Disc change (C to A) | 48 ticks in 4,013 ms; 4 rings of side C for 24 ticks, then 3 of side A |
| Cover at the shelf | 0 pixels differ from rest on load ticks 1 to 6 and from arrival to the end of an eject; the whole window after the eject equals the one before the load |
| Hole and spindle | 0 pixels differ from the seated record from grow tick 14 |
| Hand-off | 0 pixels differ between tick 47 and the seated record |
| Settings during an eject | above the dither and the dissolving shelf, its keys reachable |
| Reduced motion | the final state at once, shelf whole after the eject |

**Bug found and fixed (one commit):** on the first load of a session the record was missing for one display frame (about 14 ms) as it reached 125 px. A browser fetches the picture of a layer only when it is first laid out, and the layers of the seated disc start as `display: none`, so `record`, `rings`, `sheen` and `label-ring` were fetched at that moment. One `Image` per sheet, decoded, did not fix it; one laid-out, invisible element that holds every sheet as picture and as mask does (`SheetsReady`). Four loads, each after a page reload: no frame missing.

RED: `SheetsReady.test` (the module did not exist). The container test was written with the component already mounted and is a pin. Only the real app shows the missing frame; jsdom paints nothing.

Notes: while the window is minimised Windows can report another scale (1.25) to the web view; restoring it gives 600 x 900 at 3x again, so it is no bug. Not checked: the first flip of a session, which uses the same mechanism (its sheets are now held as well).

Authored lines against `feat/m1-device-26`: 5,421 added and 986 deleted before this fix (the plan was about 2,250), most of them tests.

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70a the one full-height panel and the deck under it, 2026-12-16

Mode: Strict TDD (runner `pnpm -C ui test`). One commit per task: 5.70a (this commit), 5.70b, 5.70c, 5.70d.

### What was built (5.70a)

- `design/art/layout.json`: new layer `shelf` {10, 64, 180, 231}, ending at row 295 with the bay. `ui/scripts/art/layout.mjs` requires it and leaves it out of `PANELS`, so only `shelf` is exempt from the end at row 234 and from the air and overlap checks against the deck; the same rect under the name `sleeveBack` or `settings` is still refused. `sleeveBack` and `settings` did not change.
- `panelRects.shelf`, `.history` and `.sleeve` are `layers.shelf`; `sleeveBack` and `sleeveCard` stay on `layers.sleeveBack`, so the sleeve back, its pull-out and `CARD_INNER_HEIGHT` (157) are as they were. `PANEL_INNER_HEIGHT` is `layers.shelf.h - 8` = 223 and `PANEL_INNER_WIDTH` reads the same layer (172).
- `crateLayout` keeps the cover's size as its own formula, `146 - 4L` (`COVER_BASE`), for the moment: it was what was left of a 162 px panel, and on the 223 px panel it would have grown to the panel's width. 5.70b replaces the function with the full layout.
- `TurntableView`: the fader is `inert` while there is no record (`record === null`), and still while the sleeve back is out. The Drop key is not in that box, so the key that 5.72f keeps during an eject stays operable (pinned).
- Capacities, as the table of R3-7: open sleeve 131, 156, 131 (accessible 126, 151, 126); history 167, 182, 167 (164, 179, 164); entries on a page with one heading 9, 15, 9 (8, 14, 8).

### TDD Cycle Evidence (5.70a)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `layout.test.ts`: the `shelf` layer is {10, 64, 180, 231} and ends at 295 | `shelf` undefined | layer added |
| `layout.test.ts`: only `shelf` is exempt; the same rect named `sleeveBack` or `settings` is refused; a layout without it is refused | `Object.assign(undefined)`: no such layer | `REQUIRED_LAYERS` |
| `bounds.test.ts`: 172 x 223 and 172 x 162 (sleeve back) as literals; the capacity table; 9 / 15 entries per page (8 / 14 accessible) | `expected 162 to be 223` | `PANEL_INNER_HEIGHT` from `shelf` |
| `App.panels.test.tsx`: the panel is {10, 64, 180, 231} in the four views; settings keeps {10, 20, 180, 214}; only the sleeve back and settings end at 234 (the shelf panel at 295); the fader is inert under the crate, the open sleeve, the history and the gate and no Tab stop reaches it; operable with a record on | panel rect ended at 234, fader operable | `panelRects`, `inert` |
| `TurntableView.test.tsx`: the fader is inert with no record and a kept record, the Drop key is not; operable with a record on and inert with the sleeve back out | seen failing with the `inert` expression put back | `inert` |
| pins, green from the start | `sleeveBackLayout.test.ts` unedited (157); `layout.test.ts` "sleeveBack and settings are as they were" | - |

Rewritten, not deleted, because they pinned the 162 px panel: the history and sleeve paging cases in `HistoryView.paging.test.tsx`, `SleeveView.test.tsx` (the albums now have 14 and 6 tracks so that the pages still split where the case means them to) and `App.history.test.tsx` (7 and 13 entries on the first page at 2x and 3x); `crateLayout.test.ts` (the capacity), `AuthView.test.tsx` (a comment), and the pin tests of the sleeve and the history, which now also carry 223 as a literal.

### Work unit evidence (5.70a)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run scripts/art/layout.test.ts src/bounds.test.ts src/App.panels.test.tsx src/features/turntable/TurntableView.test.tsx`: all green |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER` set for `fringe.test.ts`) 184 files, 4,199 passed, 4 skipped; lint, typecheck, `art:check` (ok, every sheet as before), `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` and `-- design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit: the layer, `panelRects`, the two constants, the fader's `inert` and the tests that moved with them |

Authored lines: about 416 (302 added, 114 deleted, layout.json excluded) against ~300; most of the excess is the old paging tests that had to move to the new numbers.

Not verified without the real app: how the crate looks on the taller panel until 5.70b lays it out (its rows still sit at the top, the cover is the old size), and the lowest rows of the open sleeve and history under an open Settings.

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70b the crate's face: layout, sleeves behind, ledge, status line, 2026-12-16

### What was built (5.70b)

- `crateLayout(m)` returns every rect, in art pixels on the device: the cover button, its picture, the four spaces, the announce line's y, the two sleeves behind, the ledge, the key rows' y and the status line's y. The cover is `146 - 4L` as its own formula (`COVER_BASE`). The four spaces share `229 - L - (6 + C + 4) - (2K + 8 + 2)`, the spare pixels going to the lowest; the ledge's top row is the row right under the cover button (`button.y + button.h`, which is the table's "Ledge y"). `crateCoverRect(m)` is the layout's picture, so the trip's origin follows with no change to the trip code. All four rows of the table of R3-7 are pinned as literals.
- `CrateView`: every part is a `.placed` box, positioned from the layout less the panel's inner corner (14, 68), so nothing flows and the status line, which has its own place at the lowest space, moves nothing when it shows or clears. `--crate-h` is the inner box's 223. The sleeves behind are `min(2, albums after this one)`: none behind the last album, one behind the one before it, `data-depth` 1 (nearer) and 2, `aria-hidden`, drawn before the cover so that it lies over them.
- `shelf.css`: `.crate` is `position: relative` and `.crate__behind` and `.crate__ledge` are CSS boxes in the four tones with no blur and no alpha (a 1 px `ink` outline, a face, a 1 px top edge as an inset shadow: `sage` with `mist` nearer, `shade` with `sage` farther; the ledge `sage` with a `mist` row). `atoms.css`: `.device__panel` has `mist` right and bottom edges; every other panel keeps `sage` (pinned).
- `ShelfView.tsx` needed no change: the crate carries its own box, and the messages, the gate and the empty shelf still flow from the top of the taller panel.
- `trip.test.ts`: the origins the trip tests pass are now the new pictures (108, 104, 88, 84 px at the table's positions), and the one literal path of the first cover ticks (107, 104, 100, 95, 90, 86, 83, 82) follows the 108 px start. The trip code did not change.

### TDD Cycle Evidence (5.70b)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `crateLayout.test.ts`: every rect is the row of the table, for the four sets (3x pixel, 3x accessible, 2x and 4x pixel, 2x and 4x accessible); cover 90 / 110 / 90 and 86 / 106 / 86; the spaces differ by at most 1 with the spare ones at the bottom and the keys' gap smaller than each; every number whole and every rect inside the 229 px face; the status line centred in the lowest space; the sleeves behind and the ledge at their offsets; the picture is the button less 1 px and `crateCoverRect` is the picture column | `crateLayout` returned only `cover` (no `button`, `spaces`...) and `crateCoverRect` still said y 80 | `crateLayout` |
| `CrateView.test.tsx`: each part is placed where the layout says at six metric sets; the crate is 223 high; the status or error line moves no other element; 2, 2, 1, 0 sleeves behind across four albums and 1, 0 for two and one; their offsets, order and `aria-hidden` | nothing was placed (`{x: 0, y: 0, w: 0, h: 0}`), no `.crate__behind` | `CrateView` |
| `shelf.css.test.ts`: `.crate` relative with `--crate-h` and no flow; the sleeves behind and the ledge in the tones with no blur, alpha or gradient; no pointer events; key rows centred | no such rules | `shelf.css` |
| `atoms.css.test.ts`: `.device__panel` has `mist` on its right and bottom; `.panel` is as it was (pin, green from the start) | no `.device__panel` rule | `atoms.css` |
| `bounds.test.ts`: the crate's lowest row ends above row 294; the lowest space holds the status line; the rejected 110 px cover at 2x and 4x would leave spaces under it (arithmetic) | `statusY` did not exist | `crateLayout` |

Rewritten, not deleted: the three crate cases of `crateLayout.test.ts` that pinned the old rows (the 162 sum, the cover's button and picture literals at y 79 to 85, the "inside the inner box and clear of the key rows" case), and the crate case of `bounds.test.ts` that pinned rows summing to the whole box.

### Work unit evidence (5.70b)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/shelf src/components/atoms.css.test.ts src/scaling.css.test.ts src/bounds.test.ts src/features/turntable/motion/trip.test.ts`: all green |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER` for `fringe.test.ts`) 184 files, 4,259 passed before the trip test fix and green after; lint and typecheck clean; art, tokens, metrics and font checks and the two `git diff --stat` empty (see the final run recorded under 5.70d) |
| Rollback boundary | this commit: `crateLayout`, `CrateView`, `shelf.css`, the panel's edge in `atoms.css` and their tests; 5.70a stays |

Authored lines: about 700 (565 added, 134 deleted) against ~320 planned: the layout table, the six metric sets and the four CSS test groups are most of it (about 70% tests).

Not verified without the real app: the face against `93-shelf-C2.png` (the spaces, the sleeves behind, the ledge, the status line, which is the orchestrator's 5.70e capture), that the crate's box really starts at the panel's inner corner (14, 68) in the browser (it is the first thing in the panel when connected), and the mist edges on the chassis.

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70c the R2-D1 crate flip, variant A: the frame plan measured from `60-crate.gif`, 2026-12-16

Recorded before any RED test, as the task asks. Sources, all read-only: `60-crate.gif` (1220 x 560, two variants side by side; the left half is variant A), `60-frame.png`, and the generator `elepe-work/tools/crate-proto.py`. The gif was read frame by frame with PIL and the numbers below were read from its pixels and checked against the generator.

### What the gif holds

- 36 ticks of 83 ms (the gif stores 15 frames because it merges identical neighbours, and writes 80 ms for 83): a hold of 8 ticks (660 ms) on album 1, the "next" flip of 6 ticks, a hold of 8 on album 11, the "previous" flip of 6 ticks, a hold of 8 on album 1. A flip is 6 ticks, 0.5 s, 12 fps. Nothing else moves in either flip: the announce line, the keys and the rest of the panel are the held frame's, apart from the title.
- The sleeve is the cover's picture in a 1 px `ink` edge, so it is the cover button's size (110 px at 3x pixel, the old button) and its left and right `ink` columns are the button's own border columns: it never moves horizontally. The `mist` top highlight is one row, 1 px inside the edge, over the picture's first row and as wide as the picture (108 px). Both are drawn on every frame the sleeve is.
- The moving sleeve is clipped from the bottom at art row 190 (exclusive) in the old layout, where the button ended at row 189: it shows through the row right under the button, which is where the ledge of R3-7 has its top row. So the clip is "through the ledge's top row", and nothing of the sleeve is below it. It is never scaled: the cover keeps 108 px on every frame; only the top of the sleeve moves.
- "Next": the next album's cover is already in place under it from the first frame (pasted before the sleeve); the front sleeve is the OLD album's. The sleeve's top (its `ink` row), measured at rows 89, 107, 131, 155, 175, 187 with the button's top at row 79, so it sits 10, 28, 52, 76, 96, 108 px below the button's top (the generator's `ease`, a slow-fast-slow curve: steps of 10, 18, 24, 24, 20, 12). On the last frame (108) only 3 rows of it show: the `ink` row, the highlight and one picture row. The tick after is the next album at rest.
- The title: the old album's on frames 1 to 5 and the new one's on frame 6 only, for both directions.
- "Previous": the sleeve that moves is the ARRIVING album's, over the album that was current, which stays in place and is not clipped. Measured tops 177, 159, 135, 111, 91, 79, which are 98, 80, 56, 32, 12 and 0 px below the button's top (the generator's `108 - ease[i]`). The last frame of the gif's "previous" has the sleeve exactly on its rest place with its highlight; the tick after is the plain album.

### What the gif shows beyond the design text, and the one difference

- Beyond the text: the highlight is the picture's first row (not a row of its own), the sleeve's width is the button's, the clip is through the ledge's top row, and the in-place cover under it is the album that is not moving.
- The gif's "previous" is not the exact reverse of its "next": its drops are 98, 80, 56, 32, 12, 0, the exact reverse of next's would be 108, 96, 76, 52, 28, 10. The settled decision of 2026-12-16 says "frame for frame the reverse", and the two differ by at most 12 px per frame with the same 6 ticks. I took the settled decision: the reverse starts with the sleeve barely showing (3 rows) where the gif's pops in with 13 rows, and ends 10 px short of its rest, where the gif's ends at it. Neither is worse; if the maintainer prefers the gif's list for "previous", it is one array in `crateFlip.ts`.
- Scaling to the other covers: the prototype exists at one size only (a 108 px picture). The drops are the gif's, scaled by picture / 108 and rounded to whole art pixels (the 110 px button at 3x pixel is exactly the gif's). At 2x and 4x pixel (88 px), 3x accessible (104) and 2x and 4x accessible (84) the last drop is the picture's side, so that 3 rows always show, and the steps stay strictly increasing.
- Floors: 6 ticks of 83.3 ms, none held for fewer ticks than the gif's, which holds each exactly one tick. The real flip holds each step one tick of the shared 12 fps loop.

### What was built (5.70c)

- `crateFlip.ts`: the six frames of a flip, pure. `PROTOTYPE_DROPS` is the gif's 10, 28, 52, 76, 96, 108 on a 108 px picture; `crateFlip(direction, picture)` scales them by `picture / 108`, rounded to whole art pixels. Next moves the LEAVING sleeve over the arriving cover (already in place); previous moves the ARRIVING sleeve over the leaving cover with the drops reversed; the title is the leaving album's on frames 1 to 5 and the arriving one's on the sixth.
- `useCrateFlip.ts`: a step hook on the shared `Scheduler` (as `useSleevePull`), one step per tick of `FRAME_MS` (1000 / 12 ms), six steps, then rest. A request starts step 0 in the same render. A request that comes while one plays cuts it and plays none (no queue); a request of null (the album changed from outside, as a trip's return does) stops it; reduced motion plays none; a request there at mount, or taken up already, starts nothing.
- `CrateView`: the title, the live region, the cover's name and the target of the cover and "Put on the turntable" keys are the SHOWN album's (the leaving one until the last frame); the cover button holds the cover that does not move; the moving sleeve is a `.crate__sleeve` in a `.crate__lip` box (the button's rect, one row taller, ending at the ledge's top row) drawn after the cover and before the ledge, so it goes behind the lip. The sleeves behind follow the shown album, so they do not move during a flip and their number changes on the last frame. A flip key asks for the arriving cover (`warm`) at the press, besides the neighbours asked for at rest. `motion` (clock and reduced-motion switch) is an optional prop, for tests.
- `shelf.css`: `crate-in`, its keyframes, `data-flip`, `data-direction` and the reduced-motion rule are gone; the sleeve has the button's size, a 1 px `ink` edge, a `mist` highlight over the picture's first row (`::after`) and moves by `top: calc(var(--drop) * var(--px))` only, never a transform.

### TDD Cycle Evidence (5.70c)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `crateFlip.test.ts` (20): 6 frames; drops 10, 28, 52, 76, 96, 108; previous is the exact reverse; the title switches on the last frame only; whole, strictly increasing, 3 rows showing on the lowest frame at the six covers; scaled lists at 88, 104 and 84 px | the module did not exist | `crateFlip.ts` |
| `useCrateFlip.test.tsx` (12): rest, first step in the same render, 6 steps of one tick each (a floor of 6 ticks, no step shorter), cut by a new request with no second flip, null stops it, reduced motion none, no late replay, loop cancelled | the module did not exist | `useCrateFlip.ts` |
| `CrateView.test.tsx` (flip): both sleeves mounted on every frame (next and previous), the gif's drops, the lip's box and its place before the ledge, no scale or canvas or transform, no sideways move, the title on the last frame only (announce line, live region, cover name), the sleeves behind not moving and changing on the last frame, the keys act on the shown album, a press mid-flip cuts to the latest target, an outside change stops it, reduced motion, whole pixels at six sets, a cold cover is asked for at the press | no `motion` prop, no `.crate__lip`, the title switched at the press | `CrateView.tsx`, `shelf.css` |
| `shelf.css.test.ts`, `crate.css.test.ts`: no `crate-in`, no `data-flip`, no animation, keyframe or reduced-motion rule; the lip clips, the sleeve is the button's size and moves by `top` only, `ink` edge, `mist` highlight, four tones, no blur or alpha | the old rules were there | `shelf.css` |
| pin, green from the start: at the first and the last album the key stays `aria-disabled` and nothing flips; an album changed from outside plays nothing; reduced motion shows the final frame at once | the old code satisfied them | - |

Rewritten, not deleted: the "marks a flip, and only a flip, for the slide" cases of `CrateView.test.tsx` (the `data-flip` mark, its end, its cancel and its timer) became the flip cases above; the "entrance motion" and "slides in whole steps at 12 fps" cases of `shelf.css.test.ts` and `crate.css.test.ts` became the "no slide, no animation" pins; the cases of `CrateView.test.tsx` and `ShelfView.test.tsx` that flip and read the title now run under reduced motion, where the final frame comes at once, because the title changes on the sixth tick of a real flip.

### Work unit evidence (5.70c)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/shelf`: 10 files, 262 passed |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER`) 186 files, 4,305 passed, 4 skipped; lint, typecheck, `art:check`, `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` and `-- design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit: the three new modules, `CrateView`'s flip, the flip rules of `shelf.css` and their tests; 5.70a and 5.70b stay |

Authored lines: about 1,080 (904 added, 177 deleted) against ~300 planned. The pure frames, the hook and the six-set pixel cases carry most of it (about 75% tests); the code is about 270 lines. It cannot shrink without dropping the cases the spec names.

What happens with a cover that is not warm: the neighbours of the album on show are asked for when it is shown, so a `<` or `>` has both its covers. A jump by Home or End, or a press before that effect ran, asks for the arriving cover at the press (`warm`), and the flip does not wait for it: until the picture arrives its sleeve shows the `shade` face inside the `ink` edge and the other sleeve is still drawn, so the crate is never empty, but that cover can arrive a few frames late. A fetch that is slow is the only case, and it is the same as before the flip.

Not verified without the real app: the first flip of a session after a reload (whether a warm `Image` is enough for an `<img>` mounted later to paint on its first frame, as 73c86a5 found it was not for CSS layers; `decoding="sync"` is the safety), the frame after a "previous" flip (the arriving cover moves from the sleeve's `<img>` to the button's, a new element), the highlight and the edge against `60-frame.png`, and the lip against the ledge at the pixel.

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70d the plate counter's font as a file in the release build, 2026-12-16

### What was built (5.70d)

- `ui/vite.config.ts`: `build.assetsInlineLimit` is a function, `(filePath) => FONT.test(filePath) ? false : undefined`, with `FONT = /\.(?:otf|woff2?|ttf)$/i`: a font is never inlined, and anything else gets `undefined`, which asks Vite for its own default (4,096 bytes). The function form was confirmed against the installed Vite 8.3.3: `node_modules/vite/dist/node/index.d.ts` types it as `number | ((filePath: string, content: Buffer) => boolean | undefined)` and its comment says that returning nothing applies the default logic. The content security policy in `src-tauri/tauri.conf.json` is not touched.
- `ui/src/styles/fonts.build.test.ts` (new, node environment): the config's function answers false for `plate-digits.otf` and for a small `.woff2`, `.woff` and `.ttf` at 3,000 and 100 bytes, in any case, and `undefined` for a small `.png` and `.svg` and for a name that only contains an extension (`notes.otf.txt`); a real build (Vite's `build` with `write: false`, the real config) has no `data:` URL with a font type in any emitted CSS or JS and has `assets/plate-digits-<hash>.otf` among its assets; and the policy pin (below). The build takes about 0.4 s, so it stays in the test run and needs no separate script.

### TDD Cycle Evidence (5.70d)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| the config never inlines a font (3 cases) | `assetsInlineLimit` was not a function: the config had no `build` key, so Vite's default 4,096 bytes inlined the 3 KB font | `vite.config.ts` |
| a real build emits every font as a file | the built CSS carried `data:font/otf;base64,...` for the plate font (one match) | `vite.config.ts` |
| pin, green from the start: `default-src 'self'` and no `font-src` in `csp` and `devCsp`, no `data:` for fonts; the existing `fonts.test.ts` case is unedited | - | - |

### Work unit evidence (5.70d)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/styles/fonts.build.test.ts src/styles/fonts.test.ts`: 15 passed |
| Release build | `pnpm -C ui build`: built in about 350 ms; no `data:font` or `data:application/font` in `ui/dist`; `assets/plate-digits-DrEUbLR7.otf` is a file; the only `data:` URLs left are the sprites' PNGs, which `img-src` allows and which were inlined before |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER` for `fringe.test.ts`) 187 files, 4,310 passed, 4 skipped; lint, typecheck, `art:check` (ok), `tokens:check`, `metrics:check`, `font:check` clean; `git diff --stat -- src-tauri crates` and `-- design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit alone: the one config key and its test |

Authored lines: about 105 (the config 9, the test 96) against ~60.

Not verified without the real app: the release build itself drawing the counter in the plate face (5.70f, item 10).

### Slice 5j-7 so far (5.70a to 5.70d), for the orchestrator's 5.70e

- Commits: 5.70a `2b7c5e9`, 5.70b `52cda1e`, 5.70c `9a9dc63`, 5.70d (this commit). 5.70e and 5.70f are not done.
- Authored lines against `feat/m1-device-27` with the formula of 5.70e, the four commits together: 1,866 added and 415 deleted, 2,281 in all, against the plan of about 980 (a 5.70a of about 416, a 5.70b of about 700, a 5.70c of about 1,080, a 5.70d of about 105). Most of the excess is tests: the paging cases that had to move to the new capacities, the six sets of metrics of the layout and the flip, and the four CSS groups. This is over the 400-line review policy, which `size:exception` (accepted 2026-12-15) covers, and it is also over the 2,000-line ceiling that task 5.70 said was not at risk (1,695 of the 2,281 are test lines, 74%, and about 586 are code): the maintainer or the orchestrator has to decide whether 5j-7 is split or the ceiling is accepted. Nothing was cut to fit.
- Deviations: none from `design.md` except the one the frame plan records ("previous" is the exact reverse of "next", as settled, where the gif's own list differs a little), and one reading of the table: "Ledge y" is the row right under the cover button (the button's bottom row is the row above), which is what the table's numbers and the prototype's clip both say, while the spec says the ledge's top row is "the cover's bottom edge".
- What the orchestrator should capture live in 5.70e is in the report of this change; the short list is: the shelf at 3x against `93-shelf-C2.png` (all four views), the fader inert under each panel and operable with a record on, a "next" and a "previous" flip frame by frame against `60-crate.gif`, the first flip after a reload, and the release build's plate counter.

### 5.70e, the orchestrator's captures (2026-12-17, real app over CDP, 3x unless said)

| Check | Result |
|---|---|
| Crate rects at 3x pixel | equal to the table: panel 10,64,180,231; button 45,112,110; picture 46,113,108; announce 81; sleeves behind 48,109,104,8 and 51,106,98,8; ledge 35,222,130,4; keys 243; status 281 |
| 3x accessible, 2x pixel | covers 106 and 90, spaces as the layout gives them; the picture 48,114,104 and 56,120,88 |
| Crate, open sleeve and history | one panel of the same rect, no deck pixel beside or under it; the gate was not captured (it needs a log out) |
| "Next" | 6 ticks of 80 to 94 ms; the sleeve 10, 28, 52, 76, 96, 108 px down; title on the last tick; rest on the tick after |
| "Previous" | the exact reverse; title on the last tick; no flash when the cover changes element |
| Pixels of every captured frame of four flips | nothing drawn under the ledge or beside the cover; beside `60-crate.gif`: `96-flip-strip.png` |
| A press in the middle of a flip | cuts to the latest album at once, no second flip |
| End, a jump of 31 albums | 6 ticks; the sleeves behind go from 2 to 0 on the last |
| Load and eject | the cover starts and ends exactly on the crate's picture (46,113,108); after an eject the window equals the one before the load, but for the moving title |
| Fader | inert with the shelf, operable with a record on, inert again after the eject |

Found and fixed in `79004c3` (tests first, three seen red):

1. The first flip after the cover on show had never been asked for drew its sleeve EMPTY for one frame (13 ms): only the neighbours were warmed. The album on show is now warmed too. Repeated live five times (three reloads, two changes of font): no empty sleeve.
2. During a flip the cover and "Put on the turntable" acted on the album being left, so a quick press put the wrong record on. From the press on they act on the album the crate is going to. The title still changes on the last tick.

Gates at `79004c3`: 4,308 passed, 4 skipped; the two cases of `scripts/art/sheets/index.test.ts` timed out at 5 s with the app running and pass alone (known). `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check`, `font:check` and `build` clean; no `data:font` in `ui/dist`; Rust, art and sprites unchanged.

Authored lines against `feat/m1-device-27`: 1,877 added, 421 deleted (2,298; plan about 980, about three quarters are tests).

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70g the crate's three lines and its keys (R3-9), 2026-12-17

### What was built (5.70g)

- `crateLayout.ts`: the rule of R3-9 is in the code, the table is in the tests. The counter, the title and the artists are three lines of L with gaps of 3 and 2 (`linesY`, which replaces `announceY`); `free` is 229 less those lines, the sleeves behind (6), the cover, the ledge (4), the two key rows with their outlines and the 7 from the ledge to the first row; the lowest space is `max(ceil(free / 2), L + 3)`, the rest is shared by the space over the counter and the one over the cover, the spare pixel to the top. `spaces` is now `[top, over the cover, under the ledge (7), lowest]`. The cover is still `146 - 4L` and `crateCoverRect` is still the layout's picture, so the trips did not change.
- `CrateView.tsx`: `.crate__counter`, `.crate__title` and `.crate__artists`, each a `.placed` box holding one `FitLine`, in place of the announce line. They follow the SHOWN album (the one the flip leaves until its last frame), as the live region does, which stays one `aria-live` element with the one sentence "Album 1 of 32: title, artists". `target` (what the keys act on) is untouched.
- `shelf.css`: the three lines clip like the status line (`overflow: hidden`, `min-width: 0`); `.crate__keys` has a box gap of 4 (it was 2: the outlines touched). No colour is set on the lines, so they take the panel's `mist` on `shade`.

### TDD Cycle Evidence (5.70g)

Runner: `pnpm -C ui exec vitest run <path>` (`pnpm -C ui test` for the gate). All RED runs were seen before any production edit.

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `crateLayout.test.ts`: every rect is the row of the table of R3-9 (`linesY`, button, picture, spaces, ledge y, key rows, status y) at the six sets (6 cases) | `layout.linesY` was `undefined` (the old layout had `announceY`); the numbers differ too: the picture column below fails on 113 against 121 | `crateLayout` |
| the counter, the title and the artists are three lines of L with gaps of 3 and 2 (6) | `linesY` was `undefined` | `crateLayout` |
| the first key row's outline is 7 px under the ledge, and the spaces plus the lines, the cover with its sleeves and ledge and the keys add up to 229 (6) | the gap was 16, `spaces[2]` was 16 (and `linesY` was `undefined`) | `crateLayout` |
| the rows run in order down the face, whole and inside it, with the three lines first (6); whole art pixels at 1x (1) | `layout.linesY` was not iterable / `undefined` | `crateLayout` |
| `crateCoverRect` is the picture column of the table of R3-9 (6) | the old picture y (113, 120, 114, 121) against the table's (121, 131, 123, 132) | `crateLayout` |
| `CrateView.test.tsx`: the three lines hold "Album 1 of 3", "Alpha", "Artist 0, Guest", each in a `.placed` box with one `FitLine` (1); each is placed where `crateLayout.linesY` says at six sets (6); the crate has eight placed parts (1) | no `.crate__counter`, `.crate__title` or `.crate__artists`: `null` for every line, the old `.crate__announce` was there | `CrateView`, `shelf.css` |
| only the line that does not fit moves: a title that does not fit (1), artists that do not fit (1), all three fit (1); jsdom has no layout, so the cases give the box 172 px and 5 px a letter | the lines did not exist, the state of each was `missing` | `CrateView` |
| none of the three lines is in the live region or speaks by itself (1) | no such lines (`closest` of `null`) | `CrateView` |
| the three change together on the last frame of a flip, next and previous (2): frames 1 to 5 hold the leaving album's counter, title and artists and the sentence whole, the sixth the arriving album's | the lines did not exist (`null`, `null`, `null` against "Album 2 of 4", "Bravo", "Artist 1") | `CrateView` |
| the cases that read the title (`shows one album at a time`, the announces-and-flips case, the controlled cases, the order of the rows, the pin of the two ends, a press in the middle, an outside change, reduced motion; 9 in all) | read the title through the new lines: `null` instead of "Alpha", "Bravo", "Charlie" | `CrateView` |
| `shelf.css.test.ts`: the three lines and the status line clip and take no width of their own (1); the keys of a row are 4 art px apart (1) | the rule still read `.crate__announce` and `gap: calc(2 * ...)` | `shelf.css` |

Pins, green from the start, and said so:

- 'the status line fits in the lowest space with at least 1 px over and under it, centred' at the six sets (6): the old equal spaces (16 to 18) already held it; it now holds it at L + 3 to 17 or 18. The same for 'the lowest space is the largest, at least L + 3, and the spare pixel goes to the top' (6).
- 'the first key row with Try again fits the 172 px at the six sets, with the new gap of 4' (1): it fits with room to spare, so the gap of 4 needed no change to the widths.
- 'the live region is still one sentence, in one element' (1), and 'no colour is set on the three lines, so they are `mist` on `shade` and never `sage`' (1).
- `bounds.test.ts`, the rejected 110 px cover: rewritten with the three lines (what is left, 9 at 2x pixel and 4 at 2x accessible, is under the L + 3 the lowest space must have); green because it is arithmetic over the code's own constants.
- `trip.test.ts`: the origins are the new pictures (121, 131, 123, 132), as the table has them. The trip takes its origin as an argument, so these tests were green with the old numbers as well; the change keeps the literal equal to `crateCoverRect`. The trip code did not change.

Rewritten, not deleted: the four equal spaces case and the table of R3-7 (now the table of R3-9 with `linesY` and `statusY`), the `announceY` cases, the `.crate__announce` rule of `shelf.css.test.ts`, the `getByText("Alpha"...)` reads of `CrateView.test.tsx` (the cover's hidden title is the same text, so they read the title line now), and the 'switches the title on the last frame only' case (now the three lines and the sentence).

The rule and the table agree at every set: the six sets of the table, and whole numbers at 1x. No bending of either.

### Work unit evidence (5.70g)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/shelf src/bounds.test.ts src/features/turntable`: green (13 files in `shelf`, 282 passed) |
| Runtime harness | N/A for this unit: no runtime boundary is crossed; the orchestrator's 5.70i captures the real face |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER`) 187 files, 4,330 passed, 4 skipped, no flake; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates design/art ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `crateLayout.ts`, `CrateView.tsx`, `shelf.css` and their tests; 5.70a to 5.70d stay |

Authored lines: 292 added and 128 deleted, 420 in all (the code is 61 added and 32 deleted), against about 300 planned: the table of six sets, the flip cases that read three lines and the CSS cases are most of it.

Not verified without the real app: the face against `98-shelf-text.png` variant B (the lines' pixels, the counter in `mist`, the gaps of 3 and 2, the keys 7 under the ledge, 2 px of panel between two keys), that no title or artists at the maintainer's 32 albums moves except the ones that do not fit, and the status line's place in the larger lowest space.

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70h Settings covers the shelf (R3-9), 2026-12-17

### What was built (5.70h)

- `layout.ts`: `panelRects.settingsOverShelf`, derived: the `settings` layer's x, y and width, and a height that ends where the `shelf` layer does (`shelf.y + shelf.h - settings.y`), so {10, 20, 180, 275}. `layout.json` and `panelRects.settings` do not change, and `validateLayout`'s rule for `settings` (above the fader) is untouched.
- `SettingsView.tsx`: a required `recordOn` prop. With a record on the panel is `panelRects.settings` and has the panel's own edges; with none it is `panelRects.settingsOverShelf` and has the class `settings--over-shelf`. It is the same `Panel` element in both cases, so nothing is mounted again when the prop changes while the panel is open. The rows are not touched: Close keeps `margin-top: auto` and so rests on the bottom of the taller rect.
- `TopBarContainer.tsx`: a required `recordOn` prop, handed to the panel. `App.tsx` passes `onPlatter`, the turntable's snapshot (`state.kind === "record"`), not the trip: a record that arrives or leaves while Settings is open resizes it in place.
- `settings.css`: `.settings.settings--over-shelf` has `ink` top and left and `mist` right and bottom, as `.device__panel` does. Two classes, so the order of the sheets does not matter.

### TDD Cycle Evidence (5.70h)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| new `panelRects.test.ts` (3): `settingsOverShelf` is {10, 20, 180, 275} and ends at row 295; it is derived from the `settings` and `shelf` layers; its box holds the shelf panel's | `panelRects.settingsOverShelf` was `undefined` (a `TypeError` on `.x`, and `undefined` against the rect) | `layout.ts` |
| `SettingsView.test.tsx`: with no record on it is {10, 20, 180, 275} with the class `settings--over-shelf` (1); it changes with the record while it is open, the same panel element and the same Close key, with focus still on it, and the key still answers (1) | the rect stayed {10, 20, 180, 214} and there was no class (`recordOn` was ignored) | `SettingsView.tsx`, `settings.css` |
| `TopBarContainer.test.tsx`: the panel is 214 high with a record on and 275 with none (1) | 214 where 275 was expected: the container passed nothing down | `TopBarContainer.tsx` |
| `App.panels.test.tsx`: with no record on Settings is {10, 20, 180, 275} and ends where the shelf panel does, over the crate, the history, the open sleeve and the gate (1, rewritten from the case that said 214); it changes with the record while it is open, in place (1) | 214 where 275 was expected over the crate (the settings rect was used whatever the record) | `App.tsx` and the above |
| `settings.css.test.ts`: `.settings.settings--over-shelf` has `ink` `mist` `mist` `ink` edges, and `.settings` sets no border (1) | the rule was missing (the matched body was `''`) | `settings.css` |
| `bounds.test.ts`: over the shelf Settings is 275 high, ends at the shelf's last row, and its rows fit it (1) | `panelRects.settingsOverShelf` was `undefined` | `layout.ts` |

Pins, green from the start, and said so: 'with a record on it is {10, 20, 180, 214} as before, with the panel's own edges' in `SettingsView.test.tsx` and in `App.panels.test.tsx` (a record on, then Settings); `layout.json` and `panelRects.settings` unchanged (in `panelRects.test.ts`, and the existing `layout.test.ts` pins); the rows keep their order with Close last, whether a record is on or not; `.settings` sets no border and no colour of its own; the existing 'only the sleeve back and settings end above the fader row' case (a record on) and the 'sit on their own rects' case (a record on), both unedited.

Rewritten, not deleted: the 'settings opened over the crate, the open sleeve, the history or the gate keeps {10, 20, 180, 214}' case of `App.panels.test.tsx` (now 275, and the gate and the open sleeve are covered too). Test helpers: `SettingsView.test.tsx`'s `setup` and `TopBarContainer.test.tsx`'s `Harness` pass a record on by default, and `closeKeys.test.tsx` passes `recordOn`.

One honest limit, and what I did about it. The first version of the App-level case also asserted that focus stays on the key it was on when a record arrives while Settings is open. It failed: `TurntableView` calls `focus()` on its own heading when its state changes, and under jsdom `inert` does not stop that, while a browser ignores `focus()` on an element inside an `inert` subtree (the device is `inert` while Settings is open). So the App case now asserts what the code controls, that the panel, its rect and its keys are the same elements before and after (a remount is what would lose focus), and that the focus is kept is asserted on the panel itself in `SettingsView.test.tsx` and `TopBarContainer.test.tsx`, where jsdom has nothing else moving focus. Whether focus really stays under the real `inert` is for 5.70i or the live check.

### Work unit evidence (5.70h)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable/scene/panelRects.test.ts src/features/window src/bounds.test.ts src/App.panels.test.tsx src/closeKeys.test.tsx`: 19 files, all green |
| Runtime harness | N/A for this unit: no runtime boundary is crossed; the orchestrator's 5.70i captures Settings over the shelf and with a record on |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER`) 188 files, 4,344 passed, 4 skipped, no flake; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates design/art ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `panelRects.settingsOverShelf`, `recordOn` through `App`, `TopBarContainer` and `SettingsView`, the edge rule of `settings.css` and their tests; 5.70g stays |

Authored lines: 264 added and 13 deleted, 277 in all (the code is 34 added and 3 deleted), against about 110 planned: three layers of tests (the rect, the view, the container and the App) and the new `panelRects.test.ts` are most of it (about 88% tests).

Not verified without the real app: the panel's edges against `96-settings-over-shelf.png`, right (the `mist` right and bottom edges on the chassis, Close resting on row 294), Settings ending exactly at row 295 over each of the four views, and that focus stays on a key when a record arrives while Settings is open (under the real `inert`).

## Slice 5j-7 (PR 5j-7, `feat/m1-device-28`), 5.70j two lines over the cover, not three (R3-9 corrected, variant A), 2026-12-17

The maintainer corrected the choice (`ef3f0e7`): variant A, not B. The counter is one line, and "title, artists" is the next. This replaces the third line built in 5.70g; the centring of `d141714` stays.

### What was built (5.70j)

- `crateLayout.ts`: `linesY` is `[counter, title with the artists]`; the gap between them is 3 (`TITLE_GAP` is gone); the first key row's outline is 8 px under the ledge (`LEDGE_TO_KEYS`, was 7); with `r` what is left of the 229 px, the lowest space is `max(ceil(2r / 5), L + 3)` and the rest is shared by the space over the counter and the one over the cover, the spare pixel to the top. `r` is 44 at all six sets (the cover is `146 - 4L` and a key is `L + 4`), so the spaces are 13, 13, 8 and 18 at all six.
- `CrateView.tsx`: `.crate__counter` holds "Album 1 of 32" and `.crate__title` holds one `FitLine` of "title, artists"; `.crate__artists` is gone. Both follow the SHOWN album and the live region keeps its one sentence, so a flip changes both lines and the sentence on the last frame. `crateCoverRect` still reads the layout, so the trips did not change.
- `shelf.css`: the clip and centring rule is `.crate__counter, .crate__title, .crate__status`, with `text-align: center` from `d141714` kept.

### TDD Cycle Evidence (5.70j)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `crateLayout.test.ts`: every rect is the row of the new table at the six sets (6) | `linesY` had three entries, with the old numbers (for example 3x pixel: button y 120 against 118, spaces 9, 8, 7, 17 against 13, 13, 8, 18) | `crateLayout` |
| the counter and the title with the artists are two lines of L with a gap of 3 (6) | `linesY` had length 3 | `crateLayout` |
| the spaces are 13, 13, 8 and 18 at every set, and what is left is 44 (6) | the spaces were 9, 8, 7, 17 and the like (the arithmetic for what is left, 44, held in the test itself) | `crateLayout` |
| the first key row's outline is 8 px under the ledge, and the spaces plus the lines, the cover and the keys add up to 229 (6) | the gap was 7 | `crateLayout` |
| `crateCoverRect` is the picture column of the new table (6) | the old picture y (121, 131, 123, 132) against 119, 129, 121, 131 | `crateLayout` |
| `CrateView.test.tsx`: two lines hold "Album 1 of 3" and "Alpha, Artist 0, Guest", no `.crate__artists`, two FitLines in all (1); none is in the live region (1) | the title line held only "Alpha", and a third line was there | `CrateView` |
| artists that do not fit make the title line move, and only it (1) | the artists were in a line of their own: the title line fit and stayed put | `CrateView` |
| the counter and the title with the artists change together on the last frame, next and previous (2) | the title line said "Bravo", not "Bravo, Artist 1" | `CrateView` |
| the cases that read the title line (shows one album at a time, announces and follows the flip, the controlled cases, a press in the middle of a flip, reduced motion; 6) | "Alpha" instead of "Alpha, Artist 0, Guest" (and the like) | `CrateView` |
| `shelf.css.test.ts`: the two lines and the status line clip (1); centred, from `d141714`, now over two lines (1); no `.crate__artists` rule left (1) | the rules still named three lines | `shelf.css` |

Pins, green from the start: the cases for a third line that became cases for two but already held (the title only moving when it does not fit; when both fit, none moves; the order of the rows); the status line fits in the lowest space with a pixel over and under it, and the lowest space is the largest and at least L + 3, at the six sets; the first key row with Try again fits 172 px; the live region is one sentence in one element; two new alignment pins (below); the trip origins (literals passed in, now 119, 129, 121, 131 as the table has them; green either way); and `bounds.test.ts`, where the rejected 110 px cover is rewritten with the two lines and the new rule (it would leave at most 3 px over the cover, against 13).

Alignment against variant A, in everything the tests can see: (1) `shelf.css.test.ts` keeps `text-align: center` on the two lines and the status line, and adds that no `.crate` rule sets a left or start alignment and that `.marquee` is a block with no alignment of its own, so a fitting FitLine takes the line's centring; (2) `CrateView.test.tsx` adds, at six sets, that the two lines, both key rows and the status line are boxes of the panel's inner width (172) whose centre is the cover's centre; the key rows are already `justify-content: center` (pinned). What a test cannot see is a line that overflows: CSS starts it at the left, which is what a moving text needs. It is not checked against the picture's pixels.

The rule and the table agree at all six sets, so there is nothing to report on that. Rewritten, not deleted: the three-line cases of 5.70g (the table, the gaps, the spaces, the clip rule, the lines read in the flip cases, the `shown()` helper that rebuilds the sentence from the lines) became cases for two.

### Work unit evidence (5.70j)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/shelf src/bounds.test.ts src/features/turntable`: 80 files, 2,071 passed |
| Runtime harness | N/A for this unit: no runtime boundary is crossed; the orchestrator's 5.70i captures the face |
| Gates | `pnpm -C ui test` (with `ELEPE_BROWSER`) 188 files, 4,359 passed, 4 skipped, no flake; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat -- src-tauri crates design/art ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `crateLayout.ts`, `CrateView.tsx`, `shelf.css` and their tests; Settings (5.70h) is untouched |

Authored lines: 154 added and 120 deleted, 274 in all (the code is 20 added and 26 deleted), against about 120 planned: the new table at six sets and the flip cases are most of it. Settings did not change.

Not verified without the real app: the face against variant A of `98-shelf-text.png` (the counter in `mist`, the 3 px gap, the keys 8 under the ledge, the lines centred), and the maintainer's 32 albums moving 2.

### 5.70i, the orchestrator's captures (2026-12-17, real app over CDP, 3x pixel)

| Check | Result |
|---|---|
| The crate beside variant A of `98-shelf-text.png` | two centred lines, the cover, the ledge and the keys as drawn; the lines were left aligned in the first build (fixed in `d141714`, test first) |
| "Next" and "Previous" | 6 ticks of 80 to 107 ms, the drops of the plan, both lines and the sleeves behind change on the last tick, no empty sleeve |
| Load and eject | the cover starts and ends exactly on the crate's picture (46,119,108); the window after the eject is pixel for pixel the one before the load |
| Settings | {10, 20, 180, 275} over the shelf with `mist` edges, at 2x and 3x; {10, 20, 180, 214} with a record on |
| Fader | operable with a record on |
| Lines that move, of 32 albums | 3x: 2 (22 before); 2x: 15 (31 before), from the width of each text in the app's own font |

5.70k, after that capture: the maintainer asked for the cover, the ledge and the keys higher, with the space over the sleeves equal to the one under the ledge. `crateLayout.test.ts` was rewritten first (18 cases red on the old numbers: the table, the picture column and the spaces at six sets), then the rule. The numbers above are the ones before it; the picture is now at 46,113,108 at 3x.

5.70l, a bug the maintainer found live: the sleeve could be pulled out in the middle of a load, over the dither, and every put-back sent the load to its hold again. Two causes: the bay's button did not know of the trip (only the Drop key did), and the engine rewound a load past its hold whenever `ready` went false. The second also happened by itself when the sides arrived after the 1.5 s wait. Four tests red first: the trip's ticks with `ready` going false from four different ticks, the keys during a trip, the hint, and the whole app with the bay, Put back and Drop pressed on every tick of a load.
Live at 2x, with the fix: a load pressed 100 times on the bay and on Put back, and an eject pressed 90 times, play every step once and take the time of an untouched one (3,755 and 3,748 ms against 3,753 and 3,761). The captures found two more cuts, each fixed with its test red first: the previous tick drawn again for one frame (about 12 ms) when the sides arrived mid-trip, and an eject pressed while the sleeve was going back, which made the sleeve jump into the bay.

Authored lines against `feat/m1-device-27`: 2361 insertions(+), 448 deletions(-).

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73a the hand-over fixtures, 2026-12-17

Strict TDD. Branch `feat/m1-device-29` (base `feat/m1-device-28`). Apply order of this batch: 5.73a, 5.73b, 5.73c, 5.73d, 5.73e, 5.73g, one commit each; 5.73f is the orchestrator's.

### What was built (5.73a)

- The orchestrator's part, committed here: `fixtures/4w81uLwtHNI0rgoLYBJCIT.rgba` and `fixtures/6qFUIhNdmvQcOBFFSIa46e.rgba` (16,384 bytes each; `cmp` against the raw reads of `labels-v2/` says equal) and `fixtures/expected-30.json` (30 entries with `id`, `before`, `colors`, `changed`, `design`, `monochrome`, `families` and `roles`; never edited by apply). `22BVJ7Phbagnr8hhECDzqk.rgba` (LOS FLAVORZ, from 5.71a) is byte for byte `22BVJ7Phbagnr8hhECDzqk.raw`, so it stays.
- New `label/fixtures.test.ts` (node environment): six pins.

### TDD Cycle Evidence (5.73a)

| Test | RED | GREEN |
|---|---|---|
| each read fixture of the folder is 64 x 64 RGBA, 16,384 bytes | PIN, green from the start | `fixtures.test.ts` |
| expected-30.json lists 30 distinct ids and exactly three have `changed` true | PIN, green from the start | same |
| on the other 27 `colors` equals `before`, and every `colors` has 2 or 3 hex colours | PIN, green from the start | same |
| the five covers of 5.71 that do not change keep the hexes `palette.test` pins | PIN, green from the start | same |
| `before` of LOS FLAVORZ equals the hexes `palette.test` pins today | PIN, green from the start | same |
| the hand-over has `monochrome`, `families`, `design` and `roles` (every role is one of the colours) | PIN, green from the start | same |

There is no RED here by design: the task is a pin and setup of data. `pnpm -C ui exec vitest run src/features/turntable/label/fixtures.test.ts`: 6 passed.

### Work unit evidence (5.73a)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable/label/fixtures.test.ts`: 1 file, 6 passed |
| Runtime harness | N/A: data and pins, no runtime boundary |
| Gates | `pnpm -C ui test` 189 files, 4,365 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean |
| Rollback boundary | this commit: `fixtures.test.ts`, the two `.rgba` and `expected-30.json` |

Authored lines: 79 (`fixtures.test.ts`), against about 40 planned: the comment, the `Expected` type and the sixth pin. The two `.rgba` and `expected-30.json` are not authored lines.

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73b colour families in the palette (R4-2), 2026-12-17

### What was built (5.73b)

- `palette.ts`: `Palette.families: number`, required. `FAMILY_CHROMA` 0.05, `FAMILY_HUE` 45, `FAMILY_SHARE` 0.06; `hueOf` (`atan2(b, a)` of the centre, in [0, 360)), `hueGap` (the shortest way round) and `familiesOf(kept)`, which walks the clusters `extractPalette` already keeps (skips chroma below 0.05, joins the first family whose head is less than 45 degrees away, adds shares, keeps the families of at least 6 %, in the order of their heads' salience). The choice of heads: `monochrome` keeps today's two colours and reports `families`; three families or more take the heads of the first three; two families with one that has no member among the chosen clusters make that head colour 3 (colours 1 and 2 stay, also with no third colour); anything else is today's palette. Clusters are compared, not hexes; every colour still goes through `shown`; `FALLBACK` and the empty image have `families` 0. No randomness, no new pass over the pixels.
- The tests that build a palette by hand gain `families` (`archetypes.test.ts`, `SleeveBack.card.test.tsx`, `TurntableContainer.load.test.tsx`: the ones `tsc` listed, nothing else). `labelFor` does not read `families` yet, so no label is drawn differently.

### Which rule moves which cover (the design does not name it)

The hand-over, read from the pixels by the code, gives this (the task text swaps the two last covers):

| Cover | Families | Rule that moves the palette |
|---|---|---|
| LOS FLAVORZ `22BVJ7...` | 3 | three families or more: today three reds, now the red, the green and the blue (`#f3605a #799828 #51a1cb`) |
| `4w81uLwtHNI0rgoLYBJCIT` | 2 | two families and one is missing: before `#dd8950 #162832 #9b5341` (the brown is in the orange family); colours 1 and 2 stay and the blue head `#0c6396` takes the third place |
| `6qFUIhNdmvQcOBFFSIa46e` | 3 | three families or more, with a grey-olive second colour: before `#aadbfc #6c6b57 #d1a96b`; the palette is the three heads `#aadbfc #d1a96b #88ae69` and `#6c6b57` leaves |

So the task's 'two families and one missing' case (named there as `6qFUI`) is `4w81u` in the data, and `6qFUI` is a three-family cover. The tests follow the data. All three equal `expected-30.json` exactly, on the first run of the code.

### TDD Cycle Evidence (5.73b)

RED run before `palette.ts` changed: `palette.test.ts` 45 tests, 23 failed, 22 passed.

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| 'three hue families: the palette is the head of each, the most salient first (LOS FLAVORZ)' | gave `#f3605a #553b3c #a94036` (three reds) and no `families` | `palette.ts` |
| 'two families and one missing: it takes the third place and colours 1 and 2 stay (4w81u)' | third colour `#9b5341`, not the blue `#0c6396`; no `families` | same |
| 'three families with a grey second colour: the heads of the three, and the grey leaves (6qFUI)' | the grey-olive `#6c6b57` stayed | same |
| 'a real cover gives the palette and the families of expected-30.json' (8 covers) | no `families` on all eight; the three that change also differ in hexes | same |
| 'two families and one is missing, with only two colours before' (synthetic: red, a grey and a dark slate 0.07 from the grey) | `families` undefined (the preconditions, asserted in the test, held: slate within 0.12 of the grey, 100 degrees from red) | same |
| 'a family of less than 6 % does not count, and the palette stays as it was' (4.98 %) | `families` undefined | same |
| 'a family of 6 % or more counts: the third colour is its head' (6.25 %) | `families` undefined | same |
| 'hues 44 degrees apart are one family and 46 are two' (three pairs: 100/144/146, 338/22/24 and 22/338/336, so across 0 degrees both ways) | `families` undefined; the gaps measured from the pixels are within 0.5 degrees of 44 and of 46 (asserted in the test) | same |
| 'a blue cover in three shades keeps today's hexes and reports one family' | `families` undefined (the hexes `#1e3cbe #5a78e1 #0a1964` were taken from the code before the change) | same |
| 'a grey cover reports no family and a palette of today' (ramp: `#5b5b5b #f3f3f3 #b7b7b7`) | `families` undefined | same |
| 'a grey that leads and three families: the palette is the three heads, the most salient first' | `families` undefined | same |
| 'a uniform chromatic cover' (families 1) and 'a uniform grey cover' (families 0), the two pins of 5.71 made whole; 'an empty image' (families 0) | `families` undefined | same |

Pins, green from the start and called so: 'the other five covers of 5.71 keep their hexes' (the existing cases, now `toMatchObject` on `colors` and `monochrome`); 'the palette is the same on two runs over the same read' (the extraction was already deterministic; it stays green); 'palette.ts uses no Math.random, no Date and no performance.now' (the existing one, still green with the new code); 'every real-cover fixture is 64 x 64 RGBA' (now ten covers).

Preconditions of the synthetic covers are asserted in the tests themselves (`toLab` and `distance`), as 5.71 did. The 44 and 46 degree colours are found by a small search over the 8-bit neighbours of the OKLab target (`colourAt`), so the gap is measured on the real pixels and not assumed.

### Work unit evidence (5.73b)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable/label`: 6 files, 88 passed |
| Runtime harness | N/A: a pure function, no runtime boundary; the labels are not drawn differently yet |
| Gates | `pnpm -C ui test` 189 files, 4,385 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean |
| Rollback boundary | this commit: `palette.ts`, `palette.test.ts` and the `families` field in the three tests that build a palette |

Authored lines: 283 added and 18 deleted, 301 in all (the code is 70 added and 7 deleted), against about 190 planned: the synthetic covers, the hue search and the eight real covers are most of it.

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73c the leading colour on every label and the six new designs (R4-1, R4-3), 2026-12-17

### What was built (5.73c)

- `archetypes.ts`: `THREE` (rings, quadrants, band, horizon, sunrise, crescent, thirds, diagonal, segments), `TWO` (split, rim, rays, stripes, halftone, lines) and `ARCHETYPES = [...THREE, ...TWO, "mono"]` (16 names). `ball(cx, cy, r, fill)`, `turned(shape)` (every point to `((x - y) * SQRT1_2, (x + y) * SQRT1_2)`, as `proto.mts` does) and the builders of the six designs with the numbers of the table of R4-3 (`horizon`, `sunrise`, `crescent`, `thirds` with `t = rng() * 120`, `diagonal`, `segments`). The ten old builders are not touched.
- `labelFor(albumId, palette)`, one generator `mulberry32(hashSeed(albumId))`: a monochrome palette returns `mono` with no draw and no shuffle; otherwise `allowed(palette)` (three colours with `families` >= 2: `THREE`; three colours with `families` <= 1: `THREE` then `TWO`; fewer than three colours: `TWO`); the first draw picks `names[floor(rng() * names.length)]`; the roles are today's shuffle over all three colours for a three-colour design and over the first two for a two-colour one; the same generator goes on into the builder. No wear yet. `Palette.families` is read here for the first time.
- The circles of `rim`, `rings` and `mono` stay at exactly (0, 0); `OFF` and `mark` of `proto.mts` are not here.

### Compared with the references (5.73c)

- The six new designs were drawn from this code (a scratch HTML of the sixteen builders, rasterised by a separate headless Chrome, outside the repo) and set beside `97-designs.png`: the horizon (field under, thin band over its edge), the sunrise (sun low, the lower half under the field), the crescent (large circle to the right of the centre, the small one further right), the thirds (three sectors of 120 degrees), the diagonal (two strips from top left to bottom right) and the segments (six wedges of 30 degrees from the top, clockwise, round a central circle) have the same shapes, positions and proportions. Only the colour roles differ in my picture (I gave the roles in a fixed order; the sheet shows the album's shuffle). `rim`, `rings` and `mono` are concentric, with no dash and no off-centre circle, as decided.
- Colour roles and designs of the 30 covers equal `expected-30.json` exactly (test below), which is the "Nueva" column of 96.

### TDD Cycle Evidence (5.73c)

Pins first (written before the change and seen green on the code of 5.73b): 'the ten old designs build the same shapes as before' (ten cases: shape count and the FNV digest of the JSON of every shape, taken from the code of 5.71 with `mulberry32(7)` and the colours `#aa0000 #00aa00 #0000aa`), 'the circles of `rim`, `rings` and `mono` are centred at exactly (0, 0)' (the three builders and 200 labels), 'a monochrome palette gives mono and draws nothing from the generator of the id' (the module's `mulberry32` is wrapped to count draws per seed), 'three colours in one family or none take a three-colour or a two-colour design'. Also green from the start and kept: 'uses mono for near-monochrome palettes and for nothing else', 'uses only colours of the palette', 'keeps every shape inside the disc' (now over every kind of palette), 'starts with the full disc and carries no text', 'copes with a palette of a single colour'.

RED run: `archetypes.test.ts` 44 tests, 16 failed, 28 passed. Fifteen of them failed for the stated reason once a stand-in of `THREE` and `TWO` (two `export const`, nothing else; reverted, not committed) let the tests reach the behaviour; the six new-design cases and 'every three-colour design shows its three colours' fail for the missing designs (`BUILDS[name] is not a function`).

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| 'the leading colour is on every label, as that colour' (200 ids x 6 kinds of palette) | `album-1-7919 rays`: the palette's first colour `#2f5d3a` was missing (a two-colour design that drops it) | `labelFor` |
| 'a two-colour design uses the first two colours of the palette and no other' | `album-1-7919 rays` used `#ddcfa0` and `#9c7a3c`, not `#2f5d3a` and `#ddcfa0` | same |
| 'three colours in two families, or in three, only get a three-colour design' | `album-0-0` got a two-colour design | same |
| 'fewer than three colours only get a two-colour design' | `album-3-23757` got a three-colour design from the ten of before | same |
| 'a three-colour design shows all three colours of the palette' | each label was right; the count of three-colour labels was 248, under the 300 the test requires (so it is the only one of these that was red on the count, not on a colour) | same |
| 'reaches all sixteen designs over the ids, none above 25 percent' (200 ids x the three kinds that are not monochrome; mono checked apart) | `ARCHETYPES` had 10 | `ARCHETYPES` |
| 'the two lists and mono make the sixteen, in the order of the design' | the stand-in list started with `split` | `THREE`, `TWO` |
| 'every three-colour design shows its three colours' | `BUILDS[name] is not a function` for the new ones | builders |
| horizon, sunrise, crescent, thirds, diagonal and segments, one each, with the numbers of R4-3 | `BUILDS[name] is not a function` | builders |
| 'on the 30 shelf covers the design and the colour roles equal expected-30.json' | `04uhhcjGVCHodMgZjXOlye`: `band`, not `stripes` | `labelFor` |

The 30 covers are exact on the first run of the code: 30 designs and 30 lists of roles equal `expected-30.json`, with no change to the code or the data after the first GREEN.

### Work unit evidence (5.73c)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable`: 67 files, 1,747 passed (`labelClip.test.ts` runs over `ARCHETYPES`, so it covers the six new designs in the clip, the hole and the ring by itself) |
| Runtime harness | N/A: pure functions and their rasters in `labelClip.test.ts`; the real app is the orchestrator's capture |
| Gates | `pnpm -C ui test` 189 files, 4,502 passed, 4 skipped (a first full run had `scripts/art/sheets/index.test.ts` (2), `shadowClip.test.ts` and `App.history.test.tsx` time out under load; the three files pass alone, 19 tests, and the second full run is clean); `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat feat/m1-device-28 -- src-tauri crates design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `archetypes.ts` and `archetypes.test.ts` |

Authored lines: 408 added and 52 deleted, 460 in all (the code is 68 added and 21 deleted), against about 270 planned: the pins with their digests, the 200-id cases over six kinds of palette and the six design cases are most of it. `CenterLabel`, `ShapeView` and `Shape` are untouched.

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73d the pure wear module (R4-4), 2026-12-17

### What was built (5.73d)

- New `label/wear.ts`, pure and unused until 5.73e: `Grain { x, y, r }`; `scuffsOf(albumId)` with `mulberry32(hashSeed(albumId + ":wear"))` and the steps of `wear3.py` in their order (g; four scuffs, base g for 0 and 1 and g + 2.2 for 2 and 3, t, q, a; `int(2, 5)` grains with r = r0 u(0.55, 1.15) and the walk; `int(1, 3)` specks at r0 u(2.2, 4) from the position after the last move, r = r0 u(0.28, 0.45); a grain whose hypot + r is 0.9 or more is dropped whole), `wornTone(hex)`, `fieldsOf(shapes)` (throws on a circle that is not centred, and on a polygon) and `wearOf(albumId, shapes)` (one opaque shape per field a grain touches: a circle when it lies wholly in the field, otherwise a 16-sided polygon with each point moved along its radius into the field). `Field` is exported with `fieldsOf`.
- The three bounds of the design's "Risks" were read before the RED tests were fixed: the reference (`wear3.py` level `a`) is inside every one of them (13 to 31 grains, at most 1.29 % of the disc, radii 0.0073 to 0.0299, evenness 0.476 and 0.313) and the same steps with `mulberry32` too (12 to 29, 1.19 %, 0.467, 0.292). None was outside, so none changed and the algorithm is as in the reference.

### Measured on this code (the 1,000 ids `album-i-i*7919`, `mulberry32`)

| Property | Bound | Measured |
|---|---|---|
| Grains left after the drop | 4 to 32 | 14 to 31 |
| Grain radius, speck radius | 0.0143 to 0.0299, 0.0072 to 0.0117 | 0.0073 to 0.0299 overall; the tests split grains from specks |
| Sum of grain areas, share of the disc | at most 2 %, mean 0.6 to 0.9 % | at most 1.164 %, mean 0.767 % |
| Widest sector with no scuff centre | at least 176 degrees | at least 177.78 |
| Length of the area-weighted mean direction | median at least 0.35, at least 0.2 in 90 % | median 0.473, 10th percentile 0.308, lowest 0.096 |

### Compared with the references (5.73d)

Rim, rings, mono and a black rim were drawn from this code with their wear (a scratch HTML rasterised by a separate headless Chrome, outside the repo) and set beside the first row, "A", of `100-wear-zoom.png`: the grains are the same kind of mark (a few overlapping dots with loose specks, no straight edge), the same size next to the label, the tone is the field's own (a darker grey on the white rim, a lighter blue on the navy, a darker brown on the sand and on the brown field, lighter on the black rim, a darker red on the red and on the line), they sit in two uneven groups and none reaches the ring. A grain on the thin line of mono is drawn in the line's darker tone and stays on it. The grains differ from the reference's own because the generator is `mulberry32` and not Python's, as the design says.

### TDD Cycle Evidence (5.73d)

RED: `wear.test.ts` failed as a whole, `Cannot find module './wear'` (the suite had no tests to run), for every case below.

| Test | RED | GREEN |
|---|---|---|
| 'over 1,000 ids: 4 scuffs and 4 to 32 grains left, grain radius 0.0143 to 0.0299 and speck radius 0.0072 to 0.0117' | no module | `scuffsOf` |
| 'the sum of grain areas is never above 2 % of the disc and its mean over the ids is 0.6 to 0.9 %' | no module | same |
| 'the widest sector with no scuff centre is at least 176 degrees' | no module | same |
| 'the length of the area-weighted mean direction has a median of at least 0.35 and is at least 0.2 in 90 % of the ids' | no module | same |
| 'the first grain of each scuff always stays, and no grain reaches the ring' | no module | same |
| 'gathers the scuffs in two groups' (0 and 1 within a radian, 2 and 3 within a radian) | no module | same |
| 'the same id gives the same grains on two runs and a different id a different set' (1,000 distinct sets) | no module | same |
| 'is deterministic code: no Math.random, no Date and no performance.now' | no module | same |
| 'the tone of each field of the table is exactly' (six pairs) | no module | `wornTone` |
| 'darkens by 20 % from a luminance of 32 and lightens below it' (`#202020` and `#1f1f1f`) and 'caps each channel at 255' (`#0000ff`) | no module; after the first GREEN `#202020` was red: the luminance of a grey of 32 summed to 31.999999999999996, so it took the lighter branch | `wornTone` compares in whole thousandths (299 R + 587 G + 114 B against 32,000) |
| 'the fields of rim are 0 to 0.78 and 0.78 to 1', 'those of rings are 0, 0.26, 0.5, 0.72 and 1', 'those of mono are 0 to 0.61, the line 0.61 to 0.63 and 0.63 to 1' | no module | `fieldsOf` |
| 'a circle that is not centred throws' (off in x, off in y, and through `wearOf`), 'a polygon ... throws' | no module | same |
| 'a grain that lies in one field is a circle ...; one on an edge is a 16-sided polygon', 'draws only opaque fills' | no module | `wearOf` |
| 'a grain on two fields has each field's own tone' | no module | same |
| 'the mono line is darker under a grain' (`#7c0000` gives `#630000`, on the line between 0.61 and 0.63) | no module | same |
| 'no shape of a field leaves that field' (300 ids x rim, rings, mono) and 'stays inside the label' | no module | same |
| 'every grain of the scuffs is drawn, on every field it touches', 'does not change the shapes it is given', 'the same id and design give the same wear' | no module | same |

No pin here: the module is new, so every case was red.

### Work unit evidence (5.73d)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable/label/wear.test.ts`: 30 passed |
| Runtime harness | N/A: a pure module, not used by the app until 5.73e |
| Gates | `pnpm -C ui test` 190 files, 4,532 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean |
| Rollback boundary | this commit: `wear.ts` and `wear.test.ts` |

Authored lines: 450 added (`wear.ts` 139 with its comments, `wear.test.ts` 311), against about 200 planned: the 1,000-id bounds, the fields and the geometry cases are most of it. A chord of a polygon on the inner edge of a field sags by about 0.002 of the label's radius at the smallest field (0.26); the tests read the vertices, which are exactly in the field.

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73e the wear on the round designs (R4-4), 2026-12-17

### What was built (5.73e)

- `archetypes.ts`: `labelFor` returns `[...design, ...wear]` for `rim`, `rings` and `mono` only, through `wearOf(albumId, design)` (a small `worn(label, albumId)` after the design is built, for the monochrome branch and for the others); every other design is returned as it is. `buildArchetype` stays the plain design and the wear takes nothing from the generator of the design: it has its own, seeded with `albumId + ":wear"` inside `scuffsOf`. `CenterLabel` (which builds the label in a `useMemo` per album and palette), `ShapeView` and `Shape` do not change. `wear.ts` is imported by `archetypes.ts` and imports only the `Shape` type from it, so there is no cycle at run time.

### Tests that changed because of the decision (rewritten, none deleted)

- 'uses only colours of the palette' became 'uses only colours of the palette or, on a round design only, their worn tone'.
- The three cases that read the colours of a whole label (the 30 covers' roles, 'a two-colour design uses the first two colours', 'a three-colour design shows all three') now read the design part of the label (the first `designSize` shapes), because the wear is drawn after it in worn tones; 'the circles of rim, rings and mono are centred' and the mono pin ('draws nothing from the generator') read the design part too, since a grain is not concentric.

### Compared with the references (5.73e)

The labels of the round designs as `labelFor` gives them (design, then wear) are what 5.73d drew and compared with the first row "A" of `100-wear-zoom.png`; the clip scans below show the same shapes cut by the real ring and hole sprites at every frame and flight size. Nothing in `CenterLabel`'s markup changed: the grains are more `circle` and `polygon` elements in the same svg.

### TDD Cycle Evidence (5.73e)

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `archetypes.test.ts`: 'only rim, rings and mono are worn: every other design is its design alone' | the set of worn designs was empty (nothing is worn) | `labelFor` |
| 'every round label is worn: more shapes than its design, all in a palette colour or its worn tone' | `album-0-0`: 2 shapes, not more than the 2 of its design | same |
| 'the same id and cover give deeply equal labels, wear included' | equal, but `album-0-0` had no more shapes than its design | same |
| 'the wear takes nothing from the generator of the design: it has a generator of its own' | the generator seeded `hashSeed(id + ":wear")` drew 0 numbers (none was made); the design's own draws, 2 for rim and 3 for rings, were already right, so they are the pin of that case | same |
| `scene/labelClip.test.ts`: 'leaves no worn rim, rings and mono label pixel outside the ring, on a gap or in the hole' at frames 0, 1 and 2 (9) and at the twelve flight sizes (36), 24 turns each, the shapes of `labelFor` | the label had no wear: 2 shapes for rim and mono and 4 for rings, against the design's own count plus 3 that the case requires | same: the clip held for every grain, the ring, the gaps and the hole on the first run, so the scan itself is a pin that the clip already satisfied, and it was red only for the missing wear |
| `scene/CenterLabel.test.tsx`: 'a round label is drawn with its wear: the worn shapes of labelFor, after the design, in the worn tone of their field' (a uniform cover is monochrome, so mono) | `labelFor` gave 2 shapes, not more than 2 | same |
| 'builds the worn label once for an album and its cover, not once for each render' (`wearOf` is wrapped in a spy that calls the real one; two re-renders) | `wearOf` was called 0 times | same (1 call: the `useMemo` holds) |
| `SleeveBack.card.test.tsx`: 'the label on the card is the same print as the one on the deck, wear included, and the band has no wear' | the card's label had 2 shapes (no wear), not more than 2 | same: the card's label equals `labelFor`'s shapes and the `CenterLabel` the deck draws from the same album and source, and the band is two flat swatches with no svg, circle or polygon |

Pin, green from the start: 'a label has fewer than about 70 shapes, and none has a filter, a mask, a blend mode or an opacity' (every shape has only `type`, `cx`, `cy`, `r`, `fill`, `stroke`, `strokeWidth` or `points`; over 1,200 labels, fewer than 70 shapes). The measure after the change: at most 32 grains and at most 2 shapes per grain.

The deck itself is not part of `TurntableView` (the scene is mounted above it), so the card is compared with a `CenterLabel` of the same album id, cover and source, which is what `SceneView` mounts for the deck (`albumId`, `imageUrl`, `source`), and with `labelFor` directly.

### Work unit evidence (5.73e)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable`: 68 files, 1,831 passed |
| Runtime harness | N/A: pure functions and their rasters in `labelClip.test.ts` (the real ring, gap and hole sprites); the app is the orchestrator's capture |
| Gates | `pnpm -C ui test` 190 files, 4,586 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat feat/m1-device-28 -- src-tauri crates design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `archetypes.ts` (the `worn` step) and the tests of `archetypes`, `labelClip`, `CenterLabel` and `SleeveBack.card` |

Authored lines: 256 added and 25 deleted, 281 in all (the code is 16 added and 4 deleted), against about 110 planned: 45 pixel scans with a 24-turn loop each and the seven new cases are most of it.

## Slice 5j-8 (PR 5j-8, `feat/m1-device-29`), 5.73g the second record has its own label (R4-7), 2026-12-17

### What was built (5.73g)

- `archetypes.ts`: `RecordNumber` (1 or 2) and `labelFor(albumId, palette, record = 1)`. Record 2 has the same draws of the same generator: the builder gets its colours moved by one role (`[c1, c2, c0]`, or `[c1, c0]`, which for `mono` is the darker disc with the leading colour on the line), or, for `split`, `rays` and `thirds` only, the next design of the same list that is not one of the three (`nextDesign`: rim, stripes, diagonal) with the colours of record 1 where they were. The wear is chosen on the design that comes out (so `split` gives a worn `rim`) and is seeded with `albumId + ":2"`, so the two records are not worn in the same places. Record 1 is the code of before: its digest over the 30 covers is unchanged.
- `scene/useSideRecord.ts` (new, beside `useSideRings`): `{ record, before }` for the shown record. `record` is `SideView.disc` of the side on show (2 for a disc of 2 or more), taken from the side's place (`discOf`, now exported from `turntableState.ts`) while the sides are not known, so the label never changes when they arrive. `before` is the record of the side before this one, kept across a change of side as `useSideRings` keeps the rings, and is `record` itself for another album (its label is never drawn).
- `CenterLabel.tsx`: `record` (1 by default) and `outgoing` (adds `center-label--out`). `SceneView.tsx` and `TripOverlay.tsx`: when `before !== record` they draw two labels in the label layer, the leaving one first; `scene.css` and `tripOverlay.css` hide the leaving label unless the scene or the overlay is `[data-outgoing]` and hide the new one while it is (`.center-label--out + .center-label`), the same signal as the rings, `frame.outgoing`, which is true from the first tick of the hold and up to trip tick 24. A flip has one record, so it draws one label. `SleeveBack` is untouched and prints record 1.

### Compared with the references (5.73g)

The sixteen designs, record 1 beside record 2, were drawn from `labelFor` (scratch HTML, rasterised by a separate headless Chrome, outside the repo) with the palette of `104-second-disc-16.png` and set beside it: thirteen designs have their colours one role on (rings: the outer ring yellow and the centre orange, quadrants, band, horizon, sunrise, crescent, segments, stripes, halftone, lines, rim of a rim album, and `mono`: the darker disc with the line in the leading red), and `split`, `rays` and `thirds` give `rim`, `stripes` and `diagonal` with the colours of record 1, as in the sheet's red boxes. The colours that sheet shows come from its own id; mine come from the ids the search found, so the roles differ and the rule is the same.

### TDD Cycle Evidence (5.73g)

RED run before any code: the new cases failed, `labelFor` ignoring its third argument gave two equal labels.

| Test | RED seen, for the stated reason | GREEN |
|---|---|---|
| `archetypes.test.ts`: 'record 2 differs from record 1 at every turn, for each of the sixteen designs' (a 41 x 41 grid over the label, 120 turns of 3 degrees, at least 25 % at the best match) | `rings: expected 0 to be >= 0.25` (the two labels were equal) | `labelFor` |
| 'moving the colours is used for thirteen designs and another design for split, rays and thirds only: rim, stripes and diagonal' (literals) | `rings`: record 2 equal to record 1, so not the colours moved by one pick | same |
| 'two worn records are not worn in the same places' | 19 grains shared in `album-23-182137` (the same seed) | same |
| `scene/CenterLabel.test.tsx`: 'draws the label of the record it is given' and 'marks the label of the record that is leaving' | record 2 gave record 1's fills; no `center-label--out` class | `CenterLabel` |
| `scene/SceneView.test.tsx`: 'A and B share a label and C and D the other, with the physical record of SideView.disc' | side 2 (C) drew record 1's fills | `useSideRecord`, `SceneView`, `CenterLabel` |
| 'a disc change keeps the old label through the hold and up to trip tick 24, and has the new one from tick 25' (the hold, then the 48 ticks of `changeDiscTrip()` with `outgoing` for the first 24, then rest) | `tick 25`: record 1's fills were still drawn where record 2's were wanted | same |
| 'draws one label at rest' | one label, record 1's, where the second record's was wanted | same |
| `scene/TripOverlay.test.tsx`: 'a disc change draws the old record's label through the hold and up to trip tick 24 and the new record's from tick 25, on every tick of the disc in flight' (the 46 ticks that fly a disc) and 'a flip changes no label, and the second record's label is the one of a side of disc 2' | record 1's fills where record 2's were wanted (one label only, none leaving) | `TripOverlay`, `tripOverlay.css` |
| `scene/useSideRecord.test.tsx` (7 cases: the disc of A, B, C, D and none; `SideView.disc` and not the letter; the record before after a change of disc, both ways; a flip; the sides not known and then known; another album; two sides) | no module | `useSideRecord` |
| `scene.css.test.ts` and `tripOverlay.css.test.ts`: the leaving label is hidden unless outgoing and the new one while it is | no rule | the two sheets |
| `SleeveBack.card.test.tsx`: 'the sleeve back prints record 1, even when a side of the second record is on the platter' | red only on its precondition (the two records' labels must differ, and they were equal); the part that is the pin, the card equals record 1's label, holds | same |

The scene and overlay cases were seen failing twice: first because the two labels were equal, and, after `labelFor` was done, with `SceneView`, `TripOverlay` and `CenterLabel` put back to their old code, for the reasons in the rows above (8 failed, among them 'tick 25').

Pins, green from the start and called so: 'record 1 is the label of before, for the 30 covers' (the FNV digest 450151736 of the JSON of the 30 labels, wear included, taken from the code of 5.73e; and the explicit `1` equals the default); 'a control: moving the colours of split, rays and thirds gives the same label turned' (under 3 %, three cases: the exception is proved and not assumed); 'record 2 uses the colours of record 1 and always the leading one' (200 ids x 6 kinds of palette: green while the two records were equal, it guards the rotation); 'is deterministic'; 'a flip changes no label' in the scene (one label throughout); `SleeveBack` printing record 1 (above).

### Work unit evidence (5.73g)

| Evidence | Value |
|---|---|
| Focused test command | `pnpm -C ui exec vitest run src/features/turntable`: 69 files, 1,858 passed |
| Runtime harness | N/A for the app: the scene and the overlay are driven tick by tick with a hand-written motion (the same signal, `frame.outgoing`, as for the rings); the stylesheets' hiding rules are applied by selector, as the rings' cases do, because jsdom does not load them. What it cannot see is in the next paragraph |
| Gates | `pnpm -C ui test` 191 files, 4,613 passed, 4 skipped; `lint`, `typecheck`, `art:check` (ok), `tokens:check`, `metrics:check` and `font:check` clean; `git diff --stat feat/m1-device-28 -- src-tauri crates design/art/generated ui/src/assets/sprites` empty |
| Rollback boundary | this commit: `archetypes.ts` (`labelFor`'s record), `useSideRecord.ts`, `CenterLabel.tsx`, `SceneView.tsx`, `TripOverlay.tsx`, the two stylesheets, `turntableState.ts` (`discOf` exported) and the tests |

Authored lines: 633 added and 15 deleted, 648 in all (the code is 120 added and 13 deleted, `useSideRecord.ts` 30 of them; the tests the rest, `useSideRecord.test.tsx` 79 of them), against about 220 planned: the 120-turn raster of sixteen designs, the 48-tick disc change in the scene and in the overlay and the seven hook cases are most of it. 5.73a to 5.73g together are 2,084 insertions and 85 deletions, 2,169 in all (`git diff --shortstat feat/m1-device-28...HEAD` with the exclusions of 5.73f, openspec and the binary reads and `expected-30.json` left out; 23 files), against about 810 planned by subtask and 1,200 to 1,600 at history rates: the over-run is tests (the 1,000-id bounds of the wear, the 200-id cases over six kinds of palette, the pixel scans of the worn labels at 45 sizes and frames, and the rasters of record 2), and the code itself is small.

Not verified without the real app: that the old label is the one on screen through the hold (it is the CSS rule, applied by selector in the tests, on the real `frame.outgoing`); that the label does not flash when the sleeve swallows one disc and gives back the other, at every flight size; and the wear of record 2 beside record 1 at 3x.

#### 5.73f The gates and the captures (orchestrator, 2026-12-17; still open)

- `feat/m1-device-28` merged in (5.70l). Gates: 191 files, 4,619 passed, 4 skipped; `lint`, `typecheck`, `art:check`, `tokens:check`, `metrics:check`, `font:check` and `build` clean; no Rust, sheet or sprite changed. 2,084 lines added and 85 deleted against `feat/m1-device-28`.
- The 32 albums of the live shelf, with the app's own modules in the running window (`elepe-work/g3/round4/101-labels-32.png`): the 23 that are in `expected-30.json` have its colours, families and design exactly; the other 9 are new to the shelf. The 19 albums of three sides or more have a second label of their own; only `rays` and `thirds` changed design (no album of two records has `split`).
- Live at 2x, a change from A to C (Underwater, `102-disc-change.png`), all 58 frames: the record that leaves keeps its label until the sleeve has swallowed it, and the one that comes out has the new one. The sleeve back prints record 1. The wear of `rim` is on the platter and on the sleeve back, centred (`104-close.png`).
- Pending: the wear turning with the label on a playing side, and a look at 3x. Playing is real audio, so it is the maintainer's to see.

#### 5.73h Every label is worn, and fainter (R4-8, 2026-12-17)

RED first: 21 cases failed on the old code (only the round designs worn, opaque tones, no `wear` on a label). The designs did not move: the digest of the 30 covers' designs, taken from the code before, is pinned. Cases of `wornTone` and `fieldsOf` left with the functions; the colour cases went back to "only colours of the palette". Gates: 191 files, 4,602 passed, 4 skipped; `lint`, `typecheck`, the four art and text checks and `build` clean.

#### 5.73i Twelve designs, and segments in eight parts (R4-9, 2026-12-17)

RED first: 6 cases failed on the old code. Then 23 of the 30 covers gave equal labels on both records with the code of before and the new one (their digest, 1320250693, is the same from both and is pinned); the other seven are the five of a removed design and the two with `segments`. On the live shelf of 32 albums, 21 are equal and 11 change: 10 had a removed design and one had `segments`. Gates: 191 files, 4,537 passed, 4 skipped; `lint`, `typecheck`, the four art and text checks and `build` clean.

#### 5.74a The disc of the release: the field, the adapter, the store and migration 003 (R4-5, 2026-12-17)

RED first, each seen failing. The new tests were written before the field existed and did not compile (`Track` had no `disc_number`); the field was then added everywhere as `None` (the adapter and the store included) so that the failures below are behaviour and not a compile error. `library.rs`: 'tracks keep their disc number' (left `[None, None, None]`, right `[Some(1), Some(1), Some(1)]`: the field was dropped) and 'a missing number is unknown' (the track with number 1 read `None`). `migrations.rs`: 'a version 2 file keeps its tracks and their disc is unknown' (built by running scripts 001 and 002 only, then `user_version = 2`; failed with `no such column: disc_number`, because version 2 was the last) and the two `user_version` checks, which said 2 against 3. `shelf.rs` (store): 'disc numbers round trip' (`[None, None, None]` against `[Some(1), Some(2), None]`) and 'a refresh gives a stored album its discs' (the tracks came back with `disc_number: None` after `sync_shelf`). Green from the start: 'no request is made for the discs alone' (one request for a page whose albums carry their tracks inline) and 'opening a version 2 file loses no album, track or history row' (nothing could lose a row before the migration existed, so it is a guard and not a RED).

Then GREEN: `Track.disc_number: Option<u32>`; `playable()` fills it from the field it already reads, and a missing number stays `None` (never 1); `003_release_discs.sql` (a comment and `ALTER TABLE album_tracks ADD COLUMN disc_number INTEGER;`, no default, no backfill) registered in `migrations/mod.rs`; `shelf_repo.rs` reads and writes the column. The track order and `ORDER BY position` did not change. Every `Track { .. }` literal got `disc_number: None` (17 sites in 16 files, the compiler's list; none of the test literals states a number but the new ones). The doc comment of `SideView.disc` now says it is a physical disc of the record, not the disc of the release; `cargo test` regenerated `ui/src/ipc/bindings/SideView.ts` (one comment line, no field change) and it is committed.

Gates: `cargo test --workspace` 678 passed, 0 failed, 1 ignored; `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean; `pnpm -C ui typecheck` clean; `git diff --exit-code ui/src/ipc/bindings` empty after the commit. Authored lines of the commit: about 225 (219 added, 6 deleted, bindings and `openspec` left out) against the 280 planned. No deviation.

#### 5.74b The packing by release discs, with both oracles (R4-5, 2026-12-17)

RED first, 11 tests seen failing on the code of 5.74a (the packing ignored the numbers) and each for its stated reason. 'three discs of 54, 32 and 23 minutes' (14, 9 and 6 tracks; cuts `[7, 14, 21, 29]` against `[7, 14, 23, 29]`: balance alone cut across discs); 'two discs of 12 and 20 minutes are a side each' (cuts `[4, 8]` against `[3, 8]`); 'a long disc and a short one' (`[3, 6, 10, 14]` against `[4, 8, 12, 14]`); 'three short discs fill four sides and the earliest disc splits' (counts `[2, 2, 2, 3]` against `[1, 2, 3, 3]`); 'three discs of one track leave D blank' (two sides, `AB`); 'four discs get a side each with the limit lifted' (counts `[2, 2, 2, 3]` against `[2, 2, 3, 2]`); 'a disc that is one overlong track sits alone' (two sides; the album was `40, 5 | 5, 5, 5`, because `40 | 5, 5` packs the same without discs and would not have been a RED); 'discs numbered 1 and 3 are two discs' (`[4, 8]`); the property 'no side holds two release discs' and the oracle property (shrunk to three zero-length tracks on discs 1, 1, 2, which were cut `1 | 2` against `2 | 1`); and the exhaustive test (same album, limit 4). Green from the start, as the task says: 'numbers that do not count give today's packing' (five discs, numbers that go down, a number missing in the middle, a number missing on the first track) and 'an album of one disc and more than 3 tracks packs as before'.

Then GREEN: `disc_groups(tracks)` (every track needs a number, the numbers never go down, 2 to 4 different ones; otherwise all zeros), `press(durations, groups, policy)` as the one function (`pack` passes `disc_groups`, `pack_durations` keeps its signature and passes zeros), `is_feasible` also asks `groups[from] == groups[to - 1]`, `minimum_sides` closes a side where the group changes, and `balanced_cuts` takes the groups. The limit lifted at four sides is `u64::MAX`, and the group rule does not read it. The module's rules in `packing/mod.rs` gain the release disc rule. The oracle (`properties.rs`) takes the groups, reads the numbers with its own `oracle_groups` and shares no code with the optimiser: a set of cuts that puts two groups on a side is not feasible. Two uses: random (1 to 10 tracks, numbers that count, partly missing or going down, limits 1 to 60, 512 cases; it also checks that no side holds two discs, that the tracks tile in order and that there are at most four sides) and the exhaustive test (every album of 1 to 6 tracks with durations from {0, 2, 5}, every way to split it into discs numbered 1, 2, 3..., limits 4 and 7: 55,986 packings, asserted above 50,000; about 2.5 s). One property on a disc-less album also checks that `pack_durations` gives the same plan as `pack`.

Tests that changed: `packing_matches_the_exhaustive_oracle` is now the disc version (an all-unknown numbering is one of its cases, so the old no-disc check still holds); `check_invariants` passes `&vec![0; n]` to `minimum_sides` (its signature gained the groups). The other tests of the module are unchanged.

Gates: `cargo test --workspace` 690 passed, 0 failed, 1 ignored (the 36 packing tests among them); `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean. Authored lines of the commit: about 465 (425 added, 41 deleted) against the 300 planned: the tests are the over-run (the oracle's groups, the two oracle uses and the eleven scenarios), and the production code is about 60 lines. No deviation.

#### 5.74c A short single stays on side A (R4-6, 2026-12-17)

RED first, each seen failing for its stated reason. 'a short single of three tracks is whole on side A' (side A held tracks `0..1`, not `0..3`), 'of two tracks' (counts `[1, 1]` against `[2, 0]`), 'of exactly 22 minutes' (`[1, 2]` against `[3, 0]`) and a case of mine, 'the short single follows the limit of the policy' (a 10-minute policy: three tracks of 10 minutes whole, three of 11 minutes packed as before; the first half failed with `[1, 2]`). The oracle's R4-6 rule is written in the oracle itself (`Oracle::expected`: one group, at most 3 tracks written as a plain 3, total at most its own limit: two sides, side A holds all) and the blank rule of `check_invariants` learned it; with only that, `invariants_hold_for_small_cases`, `invariants_hold_for_album_sized_inputs`, `packing_matches_the_exhaustive_oracle` and the exhaustive test failed (`Some([1, 2])` against `Some([2])`; the blank list `[]` against `[1]`). Green from the start, the pins: 'three tracks over 22 minutes are packed as before' (three tracks of 8 minutes 20 seconds: `[1, 2]`), 'four tracks are not a short single' (`[2, 2]`), and 'release discs come before the short single' (two discs of one track, three discs of one track and two discs of 2 and 1 tracks keep a side per disc; Q1). The changed test 'ties resolve to the earliest cut' takes five 1-minute tracks (`[2, 3]`) and passed on the old code too. No other test of the workspace packed an album of 2 or 3 tracks within 22 minutes and expected a split: the suite lists none, so none was rewritten. The blank side B of a short single is the one of a single-track album, which the existing tests of the sleeve, the runout, `BlankSide` and "heard in full" already cover; no UI test was added.

Then GREEN: `WHOLE_SIDE_TRACKS = 3` and, in `press`, a short single when every track is in group 0, the album has at most that many tracks and its total is at most the policy's limit (so 22 minutes exactly fits, and no second constant for the limit): two sides, A holds all and B is blank. Release discs come first because an album of 2 to 4 release discs has a group other than 0. The module's rules gain the short single.

Gates: `cargo test --workspace` 697 passed, 0 failed, 1 ignored (43 packing tests); `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean. Authored lines of the commit: about 140 (117 added, 23 deleted) against the 120 planned.

CHECKPOINT of 5.74: `git diff --shortstat feat/m1-device-29...HEAD -- . ':!*.png' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` gives 28 files changed, 755 insertions(+), 64 deletions(-): 819 authored lines for 5.74a to 5.74c, against 700 planned for them (the tests of 5.74b and the oracle are the over-run). Measured plus the 370 planned for 5.74d and 5.74e is about 1,190, under the 1,700 that asks the maintainer to decide, so 5.74d may start. No deviation.

#### 5.74d The sides of the record on the platter (R4-5, 2026-12-17)

RED first. Core: 'the pressing is the album and the plan the record was pressed with, and none with no record' did not compile (no `Turntable::pressing()`); it loads with a plan that is not the default packing (a 10-minute limit, four sides), so it can only pass by returning the plan it was given. Runtime: 'pressing is read like the view and carries no I/O' did not compile (no `DriverHandle::pressing()`); it also asserts that the player is never asked and that the driver emits no event. For the commands the shell was first built with `AlbumSidesView::pressed`, `sides_of` and a `TurntableService::pressed_sides` that answered `None`, so the behaviour could fail on its own: 'a refresh does not change the sides of the record on the platter' failed on `on_the_platter == pressed` (the answer had sides of one track, `Track 1` alone on A, against A holding tracks 1 and 2: it packed the stored album again). The album is four 10-minute tracks, stored without numbers (A, B), then stored with disc numbers 1, 2, 2, 2 (A to D, one track each). The test is one test with both halves, as the task says: the second half, 'after the eject the new sides are served' (A to D, one track each), runs after the first assertion, so it was not seen failing on its own, and it asserts the four letters and their tracks. A setup guard in it asserts that the shelf alone now packs the album on `ABCD`. Pins, green from the start: 'an album that is not on the platter is packed from the shelf' (an empty platter, and another record on the platter, give the shelf's answer) and 'the side that plays and the one Flip offers at runout are those of the pressing, and no track of another packing is requested': playback was already safe, so this one never failed (a refresh lands while the record is on; side A plays tracks 1 and 2, the flip offers B, B plays tracks 3 and 4, B has no next side and a second flip is refused, and the only two play requests are the two sides of the pressing).

Then GREEN: `Record` keeps its `Album` and `SidePlan` (`album_id()` reads the album; `Record::pressing()`), `Turntable::pressing()` returns them, `DriverHandle::pressing()` is a request like `view()` that clones both and touches nothing else, `AlbumSidesView::pressed(&album, &plan)` is the mapping that `ShelfService::album_sides` used (now `pack`, then `pressed`), `TurntableService::pressed_sides(album_id)` answers it when that album is on the platter, and `sides_of(shelf, turntable, album_id)` is the plain async function that asks the turntable first; the command `album_sides` calls it. The command's name, its argument (`album_id`) and its answer are the same: `git diff --exit-code ui/src/ipc/bindings` is empty after `cargo test`. The test `Rig` of the turntable commands gained its shelf (`repo`). Accepted and not tested, as the task says: an open sleeve on the shelf keeps the sides it was opened with until it is opened again.

Gates: `cargo test --workspace` 702 passed, 0 failed, 1 ignored; `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings` clean; bindings clean. No deviation.

#### 5.74e The ask after the load (R4-5, 2026-12-17)

Read first: `turntableStore.ts` asked for the sides with the load (R3-3) and then not again for that record (`sidesAskedFor` was set by the load), and a later fix (5.70l) made the motion engine leave its hold for good (`sequence.replanned`) whatever `ready` says. RED, each seen failing for its stated reason (6 failed of 35, `turntableStore.test.ts`): 'sides asked before the load are replaced by the pressed ones' (asked `["a1"]` against `["a1", "a1"]`), 'a later snapshot of the same record does not ask again' (the same count), 'an answer read before the load that arrives last does not replace the pressed ones' (the sides stayed `null`: there was no second ask to stand), 'asks twice again for a record that was put back and loaded again' (`["a1", "a1"]` against four asks), and the two cases that pinned one ask per record, now one before the load and one after: 'with the sides there first, the first record state already holds them' and 'with the sides slower, the load does not wait for them', both with `["a1", "a1"]`. Green from the start: 'an equal answer keeps the same object and changes nothing on screen' and 'a failed ask after the load leaves the sides that were read', which pass on the old code because there was only one ask. For the first, a mutation (the equality check replaced by `false`) made it and the first-state case fail, so it does hold the rule.

Then GREEN: after the first snapshot of a record the store asks once more and that answer stands (`replaceSides`); an equal answer (the same JSON) leaves the same object and notifies nobody, a different one replaces the sides. Each ask has a number and an answer older than one already taken in is dropped, so the ask made with the load, answered last, cannot replace the pressed sides. The ask made with the load adds no turn of its own (the first version wrapped it in an async function, which put its answer after the load's snapshot and broke the existing 'a load made through the store asks for the sides with it' wiring test; seen failing, then fixed by calling `api.sides(..).then` directly as before). A failed ask after the load keeps the sides already read; a record put back and loaded again asks twice again. Not done: no pack in the UI, no field of `disc_number`; `ui/src/ipc/bindings` is untouched.

The different answer in the middle of a trip: no existing test covered it, so `useMotion.test.tsx` gained 'different sides arriving in the middle of a trip replace the sides without sending it back to its hold or changing a tick'. It lets a load run, swaps the sides for four others at ticks 1, just before the trip leaves its hold, on that tick and at three later ticks, and compares every tick's `trip` and `away` with the run that never swapped. It was green on the first run of the engine, so the engine needed no change (the arm's groove pose does change with the new side length, which is right, so the test leaves the arm out and says why).

Gates: `pnpm -C ui test` 191 files, 4,544 passed, 4 skipped, no timeout; `pnpm -C ui lint` and `typecheck` clean; `git diff --exit-code ui/src/ipc/bindings` empty. No deviation.

Measured at the end of 5.74e: `git diff --shortstat feat/m1-device-29...HEAD -- . ':!*.png' ':!pnpm-lock.yaml' ':!ui/src/ipc/bindings' ':!openspec'` gives 37 files changed, 1,250 insertions(+), 128 deletions(-): 1,378 authored lines for 5.74a to 5.74e, against about 1,070 planned (the 2,000 ceiling is not near). 5.74d is 353 (316 added, 37 deleted) and 5.74e is 206 (179 added, 27 deleted).

#### 5.74f Gates and live check of the sides (2026-12-17)

Gates, rerun by the orchestrator: `cargo fmt`, `clippy` and `cargo test --workspace` (702 passed, 1 ignored) clean, bindings unchanged; UI 191 files, 4,544 passed, 4 skipped; `lint`, `typecheck`, the four art and text checks and `build` clean. Size against `feat/m1-device-29`: 1,378 authored lines.

- A copy of the maintainer's version 2 database opened as version 3 with every row equal: 32 albums, 461 tracks, 85 album listens, 125 side listens and 359 plays. Every `disc_number` was NULL, and the albums packed as one disc.
- On the real account, with the maintainer's word and a backup taken first: after the refresh all 525 tracks of the 36 albums have their disc number, and the history counts are the same. Two albums have more than one release disc:
  - Le Clique: Vida Rockstar (X), by JHAYCO (14, 9 and 6 tracks): A 7, B 7, C 9 and D 6, so disc 1 on A and B, disc 2 on C and disc 3 on D. It was 7, 7, 8 and 7.
  - good kid, m.A.A.d city (Deluxe) (12 and 5): 5, 4, 3 and 5, the sides it had, which already cut there.
- Short singles: PBR ELBAIFO (2 tracks) and Please Behave Radio Vol.1 (3) are whole on A. The open sleeve says "Side B is blank." and the key on the sleeve back is disabled and named "Side B, blank". The other 28 albums have the sides they had.
- A refresh with Le Clique on the platter left its sides equal and the app on side A. Choosing C changed the disc and showed the second record's label.
- Not checked live: a refresh that gives other sides to the record on the platter (the numbers were already stored, so the tests hold it), the app offline, and the 3x look. The live run was at 2x, with nothing played.

### 5.75: no text in sage (2026-12-17)

- Five style rules drew text in `sage` on `shade` (2.6:1, under the 4.5:1 the brand asks): open sleeve times, crate sleeve artists and track count, history subheadings and times, and the base track time. They now take the colour of the text around them. The sleeve back keeps `shade` on `mist` (5.8:1).
- Guard test `ui/src/styles/legibility.test.ts`: RED with the five rules, GREEN after. UI 192 files, 4,545 passed, 4 skipped; lint, typecheck and the four art and text checks clean.

### 5.76: the open sleeve's one key row and air (2026-12-17)

- `SleeveView.tsx`: the two `.sleeve__keys` rows are one. "Put it on" (accessible name "Put it on the turntable") comes first, then `CloseKey` ("Close sleeve"), pushed to the right end by `.sleeve__keys .close-key { margin-left: auto }`. With no playable side or no handler the row holds Close alone, still at the right. The crate's "Put on the turntable" is untouched. The heading is `Side A` + a real space + the time span, and `.side__heading` is no longer a flex row, so the space renders: in headless Chrome the time started 2 px after the side with the flex row (the space collapsed) and a whole space after it without.
- `shelf.css`: 2 art px of air under every `.side__heading`, above `.side + .side`, and over and under `.sleeve__keys` (the key row's top margin is on top of the sleeve's gap).
- `paging.ts`: `PageRows.groupGap` (optional, default 0) is paid, on top of the heading, by a group that opens on a page that already holds another group. `SleeveView` passes `heading: line + SLEEVE_AIR` and `groupGap: SLEEVE_AIR`; the history and the sleeve back pass neither, so they page as before.
- `crateLayout.ts`: `SLEEVE_AIR = 2` and `sleeveCapacity = PANEL_INNER_HEIGHT - 2L - 2K - 4G - 2 * SLEEVE_AIR` = 203 - 4L. At 2x pixel (L 14, K 18, G 2): 223 - 28 - 36 - 8 - 4 = 147 (it was 131). Pixel 2x/3x/4x: 147, 167, 147 (were 131, 156, 131); accessible: 143, 163, 143 (were 126, 151, 126).
- Page 1 of a 4-track side A and a 2-track side B at 2x pixel: all 6 before (78 + 14 + 32 = 124 of 131) and all 6 after (80 + 2 + 16 + 32 = 130 of 147); the room differs: B could have held 2 tracks before and holds 3 now (146 of 147). An album of 14 + 6 tracks goes from four pages to three.
- Specs: `app-shell` gains the scenario "The open sleeve's one key row and its air"; no existing scenario described the open sleeve's keys, and the crate scenarios keep "Put on the turntable".
- Tests changed because the decision changes what they pin (not weakened): `SleeveView.test.tsx` (one row replaces "two key rows"; paging numbers 8 tracks on page 1, B opens on page 2; 3x holds 14 of A), `bounds.test.ts` (the sleeve's row budget, capacity table and key-row widths: "Put it on" and "Close" share one row), `rowChrome.css.test.ts` (four gaps, and the air is `SLEEVE_AIR` in four places), `crateLayout.test.ts`, `ShelfView.test.tsx` (the "not offered" queries now look for "put it on"), and the App, ShelfContainer and panel tests that press the open sleeve's key (they find "Put it on the turntable"; the crate-key tests keep the old name).

RED (before any production change; 40 failures across 10 files): `crateLayout.test.ts` (`SLEEVE_AIR` missing, capacity 131 not 147), `paging.test.ts` ("charges it on top of the heading": the group cost was ignored), `shelf.css.test.ts` (the five air and key-row rules), `bounds.test.ts` (the sleeve's budget and capacity table), `SleeveView.test.tsx` (no "Put it on the turntable", two rows, 131 capacity) and the App, ShelfContainer and ShelfView tests that look for the new name; `toHaveAccessibleName("Side A 13:20")` got "Side A13:20" before the space was moved into the heading. GREEN after the five production edits.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files, 4,560 passed, 4 skipped; `lint`, `typecheck`, `metrics:check`, `font:check`, `art:check` ("ok"), `tokens:check` and `build` clean. No Rust, art or generated file touched. Not checked live: the look of the real sleeve at 2x, 3x and 4x (the maintainer's check).


### 5.77: a space between a track and its length (2026-12-17)

- Found in the bug pass: the sleeve back named its track keys "Vida Rockstar3:26". A text space now sits between the title and the length (not drawn: the row is a flex box). RED with two new `GrooveList` tests, GREEN after; `SleeveBack.card.test.tsx` pinned the joined text and now pins "C one 5:00".

### 5.78: the trip's dim as shade lines (R5-5, 2026-12-17)

- The dim of a load, an eject and a disc change is `shade` horizontal lines on every other art row, no longer an `ink` 4 x 4 Bayer checker. `motion/bayer.ts` gains `lineTile(level)` (0 to 8, `LINE_MAX_LEVEL`) with the same URI style and validation as `bayerTile`: level L lights the L cells of rows 0 and 2 with the lowest Bayer entries (0, 1, 2, 3, 8, 9, 10, 11), so level 8 is both rows whole, every level adds exactly one cell, and no cell of rows 1 or 3 is ever lit. `bayerTile` is unchanged (the shelf panel's dissolve keeps it). `TripOverlay.tsx` writes `lineTile(dim)` as --tile; `tripOverlay.css` fills `.trip__dither` with `var(--elepe-color-shade)` and its comments say R5-5 amends R3-3 for the dim.
- Levels and ticks are untouched: `trip.ts` has DIM_IN 1, 3, 4, 5, 7, 8, DIM_HELD 8 and DIM_OUT 7, 5, 4, 3, 1, 0, so no level is above 8 and no rule had to be invented.
- Tests that pinned the ink checker were moved to the new rule, none weakened or deleted: `tripOverlay.css.test.ts` (levels 1 to 8 decode to the ranked cells of rows 0 and 2 over an 8 x 8 window, level 8 is both lines whole; the dither is `shade` and no longer `ink`; the 4-unit tile check reads `lineTile(8)`) and `TripOverlay.test.tsx` (the mask is `lineTile(level)` on every tick; the eject bound is `LINE_MAX_LEVEL`). New: `bayer.test.ts` "lineTile (R5-5)" (6 tests: order of entries, URI shape, every level 0 to 8, one cell per level, never rows 1 or 3, range errors and `bayerTile` intact) and a `TripOverlay` test that a load, an eject and a disc change write rows 0 and 2 only, with the levels 1, 3, 4, 5, 7, 8 and level 5 different from `bayerTile(5)`. The shelf `PanelStage` tests are untouched and pass.

RED (before any production change): `bayer.test.ts`, `tripOverlay.css.test.ts` and `TripOverlay.test.tsx` ran 12 failures in 3 files, all from `lineTile` and `LINE_MAX_LEVEL` not existing ("lineTile is not a function"). GREEN after the three production edits: the turntable folder passed (69 files, 1,797 tests).

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files, 4,570 passed, 4 skipped (no flaky retry needed); `lint` clean; `typecheck` clean (after a `!` on one indexed test read); `art:check` "ok"; `tokens:check`, `metrics:check` and `font:check` clean; `build` clean. No Rust, art or generated file touched; `pnpm tauri build` not run. Authored lines: 178 (147 added, 31 deleted) across six `ui/src` files, plus this entry and the ticked task. Not checked live: the look of the shade lines (the maintainer's check against `trama-zoom-2.png`, variant G).

### 5.79: the dim's lines fade as whole lines (R5-6, 2026-12-17)

- `lineTile(level)` in `motion/bayer.ts` is now a 4 x 8 tile (viewBox `0 0 4 8`, new `LINE_TILE_HEIGHT`) that only holds whole lines: level L (0 to 8, same `LINE_MAX_LEVEL`, same RangeError) shows the first ceil(L / 2) rows of the order 0, 4, 2, 6, each a full row of four cells. Level 0 none, 1 and 2 row 0, 3 and 4 rows 0 and 4, 5 and 6 rows 0, 4 and 2, 7 and 8 rows 0, 2, 4 and 6 (the same picture as R5-5's level 8). The URI style is unchanged (one 1 x 1 rect per cell), `bayerTile` and the shelf dissolve are untouched, and `trip.ts` ticks and levels are unchanged.
- `tripOverlay.css`: the dim's `mask-size` is `calc(4 * var(--px, 1px)) calc(8 * var(--px, 1px))`, still anchored on art pixel (0, 0); the comment says R5-6 (whole lines, 4 x 8 tile). `shade`, the opacity rules and the clip-path are as they were.
- Tests moved to the new rule, none weakened or deleted: `bayer.test.ts` "lineTile (R5-6)" (7 tests: level range, the 4 x 8 URI shape, the first ceil(L / 2) rows of 0, 4, 2, 6 for every level plus the spelled-out table, only whole rows of four cells, never an odd row, ceil(L / 2) lines that never go down and level 8 is rows 0, 2, 4, 6, range errors and `bayerTile` intact at 4 x 4), `tripOverlay.css.test.ts` (levels 1 to 8 decoded over an 8 x 16 window; the mask size is 4 x 8 at 1x to 4x and `BODY_TOP % 8 === 0`) and `TripOverlay.test.tsx` (every tick of a load, an eject and a disc change writes 4 x ceil(L / 2) cells on even rows, ceil(L / 2) distinct rows).

RED (tests first, no production change): `bayer.test.ts`, `tripOverlay.css.test.ts` and `TripOverlay.test.tsx` ran 7 failures in 3 files (the viewBox is still 4 x 4, the cell count is still L instead of 4 x ceil(L / 2), and the mask size is still 4 x 4). GREEN after the two production edits: the turntable folder passed (69 files, 1,798 tests).

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 4,571 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `pnpm tauri build` not run. Authored lines: 163 (85 added, 78 deleted) across five `ui/src` files, plus this entry and the ticked task. Not checked live: the look of the fade (the maintainer's check against `fundido-zoom.png`, variant H).

### 5.80: the dim cuts whole, clear of the platter and the bay; the shelf goes whole (R5-7, 2026-12-17)

- The dim has one picture. `scene/dimMask.ts` (new, pure) builds its mask as an SVG data URI from the layout geometry: viewBox `0 0 200 284` (the dim's box: the whole art width, art rows 16 to 299), `shape-rendering='crispEdges'`, one `<rect height='1'>` per run of line pixels on every even art row, skipping the holes. The platter hole is the well's own midpoint circle (`circleReach`, a port of `circlePoints` and `discMask` of `scripts/art/draw.mjs`, around `anchors.spindle` with radius `(platter.w - 1) / 2`), ink outline included: 14,729 pixels, which is NOT the `onPlatter` circle of `layout.ts` (that differs by 16 pixels). The bay hole is `layers.bay`. `inPlatterHole`, `inBayHole`, `DIM_TOP` and `dimMask()` are exported; the URI is computed once and cached.
- Why a pure function and not a generated asset: the geometry (circle, bay, rows) is already in `layout.json` and the generator's own circle, so no pixel list is copied; the hole's correctness is proven by a test against the sprite instead of by a build step. `ui/src/assets/sprites/` and the art pipeline are untouched.
- `TripOverlay.tsx` puts `--dim-mask: url("<dimMask()>")` on the dither once, in its JSX, and no longer writes any tile per tick; `data-dim` stays the tick's level (absent at 0), so the ticks and levels of `trip.ts` are unchanged and any level above 0 shows the full mask. `DITHER_TOP` moved to `dimMask.ts` as `DIM_TOP` (only the overlay used it). `tripOverlay.css`: the active rule is `mask-image: var(--dim-mask); mask-size: 100% 100%; mask-repeat: no-repeat; mask-position: 0 0` over the same box (left 0, top the row under the title bar, bottom 0) and the same rounded-corner clip-path, so a mask pixel is one art pixel at every scale; the tile `mask-size`, `mask-repeat: repeat` and shifted `mask-position` are gone. Colour, corners, cover and record above the lines, disc change, reduced motion, focus and `inert` are as they were.
- `PanelStage.tsx` writes `hidden` at level 0, `data-shelf` (the level) at 1 to 15 and nothing at 16, and no mask or `--tile`; `panelStage.css` hides `.panel-stage[data-shelf]` with `visibility: hidden`, so the panel (and the chassis strip) show only at 16.
- Removed code with no caller: `motion/bayer.ts` whole (`bayerTile`, `lineTile`, `LINE_*`, `BAYER_MATRIX`, `TILE`, `MAX_LEVEL`) and `bayer.test.ts` (its generator-comparison test only guarded the matrix the app no longer holds; `BAYER4` stays in `scripts/art/draw.mjs`, still used by the sheet generators and their own test). Comments that described the R3-3 dissolve, R5-5 or R5-6 now say R5-7 (`tripOverlay.css`, `panelStage.css`, `TripOverlay.tsx`, `PanelStage.tsx`, `trip.ts`, `transitions.ts`, `motionEngine.ts`, `TurntableContainer.tsx`, `App.tsx`).
- Tests (none weakened): new `dimMask.test.ts` (7 tests) reads `chassis.png`, flood-fills the platter from the box's corners and proves `inPlatterHole` equals those 14,729 pixels on every pixel of the sprite, `inBayHole` equals `layers.bay` exactly, the box is 200 x 284 from row 16, a line pixel is on every even row pixel that is not a hole and nowhere else (no hole pixel holds a line, count rechecked from the sprite), the SVG has only crisp `<rect height=1>` on integer cells with maximal runs and no curve or blend, and the URI is stable and safe in `url("...")`. `tripOverlay.css.test.ts`: one mask for every level, mask 100% x 100% on the 200 x 284 box at 1x to 4x, anchored on (0, 0), and the R5-6 tile tests replaced by these. `TripOverlay.test.tsx`: every tick of a load, an eject and a disc change carries the same `--dim-mask` and never `--tile`; `data-dim` is the level or absent at 0. `PanelStage.test.tsx` and `panelStage.css.test.ts`: no mask or `--tile` at any level, `data-shelf` 1 to 15 hidden whole via `visibility: hidden`, only 16 shows. `App.motion.test.tsx`: the shelf test is renamed to the whole-hide rule (levels still 13, 11, 8, 5, 3, 0).

RED (tests first, no production change): `dimMask.test.ts`, `tripOverlay.css.test.ts` and `TripOverlay.test.tsx` failed to load ("Cannot find module './dimMask'"); `panelStage.css.test.ts` failed (`.panel-stage[data-shelf]` had `mask-image`, no `visibility: hidden`); `PanelStage.test.tsx` failed 3 (a `--tile` Bayer URL was still written at levels 1 to 15). GREEN: `dimMask.ts` first (7 of 7; its first run caught my own loose bound on the line count, replaced by an exact recount from the sprite), then the five production edits: the turntable folder and `App.motion.test.tsx` passed (70 files, 1,811 tests).

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files (one removed, one added), 4,564 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `pnpm tauri build` and the app not run. Authored lines: 738 (373 added, 365 deleted) across 18 `ui/src` files, of which 200 deleted are `bayer.ts` and its test and 252 added are `dimMask.ts` and its test; the rest are the production edits, the moved tests and comments. It exceeds the 400-line review budget because a whole module and its tests are replaced by one; it cannot shrink without dropping the sprite proof or leaving dead code (`size:exception` recommended if the maintainer wants the number recorded). Not checked live: the look of the cut dim and the whole shelf (the maintainer's check against `comparacion-real.gif`, `comparacion-lenta.gif` and `zoom-cruce.png`, variant "J + foco").

### 5.81: the interlaced dim and the borderless travelling cover (R5-8, 2026-12-17)

- The dim has two pictures cut from one list. `scene/dimMask.ts` now builds the runs of line pixels once (`lineRuns`: every even art row of the box, less the platter's pixels and the bay) and cuts both masks from them (`maskOf(keep)`): `dimMask()` keeps every run (R5-7's full picture, unchanged byte for byte) and the new `dimMaskHalf()` keeps the runs whose art row is a multiple of 4 (box row y + 16, and 16 is a multiple of 4), with the same viewBox, holes and crisp rects. Both are cached; neither is a second hand-built list.
- `TripOverlay.tsx` puts `--dim-mask` and `--dim-mask-half` on the dither once. `tripOverlay.css` keeps the `.trip[data-dim]` rule (full mask, size, position) and adds `.trip[data-dim="1"] .trip__dither, .trip[data-dim="2"] .trip__dither { mask-image: var(--dim-mask-half) }` after it, so levels 1 and 2 draw the half mask and 3 and up the full one; 0 still draws nothing. With `trip.ts` unchanged, that is one interlaced tick (level 1) at the start of a load's dim in and at the end of its dim out, and the same reversed in an eject.
- The travelling cover is borderless on every tick. Removed: the `data-cover-ring` attribute and its `setAttr` in `TripOverlay.tsx`, the `.trip[data-cover-ring] .trip__cover { box-shadow }` rule in `tripOverlay.css` (the `ink` token is no longer used in that sheet), the `ring` flag of the trip frames and the `TripCover` type in `motion/trip.ts` (`cover` is a plain `Rect | null`, and the `covering` helper is gone). Comments that described the ring (R2-D2, R3-3) now say R5-8 (`tripOverlay.css`, `TripOverlay.tsx`, `trip.ts`, `crateLayout.ts`, `crateLayout.test.ts`). Ticks and levels in `trip.ts`, the holes, the shelf, the colour, the corners, the disc change, reduced motion, focus and `inert` are as they were.
- Tests (none weakened): `dimMask.test.ts` +3 (the half mask is exactly the full mask's pixels on rows that are multiples of 4 and nothing else, 71 rows of the 284; the same holes, checked on every pixel of the box; the same header and every rect of it is one of the full mask's, character for character, with a safe stable URI that differs from the full one). `tripOverlay.css.test.ts`: the "one mask, no rule picks a level" tests now say the only level selectors are 1 and 2, in one rule that sets only the half mask, after the rule it overrides; the colour-token test now expects `shade` alone; the cover test now expects no `box-shadow`, `border`, `outline`, `data-cover-ring` or `ink` anywhere in the sheet. `TripOverlay.test.tsx`: both masks are on the dither from the first render and on every tick of a load, an eject and a disc change; no `data-cover-ring` on any tick of those three trips, and the cover is drawn on every tick of a load and an eject. `trip.test.ts`, `transitions.test.ts`, `useMotion.test.tsx` and `App.motion.test.tsx`: covers are bare boxes (`toEqual` of the box, and the keys of every cover of the three trips are exactly x, y, w, h); the live-DOM tests now require `ring: false` on every tick of a load and an eject and no ring in the six held eject ticks.

RED (tests first, no production change): 20 failures in 7 files: `dimMask.test.ts` 3 (`dimMaskHalf is not a function`), `tripOverlay.css.test.ts` 4 (no half-mask rule, `ink` still in the sheet, the ring rule still there), `TripOverlay.test.tsx` 2 (no `--dim-mask-half`, `data-cover-ring` on 41 ticks), `trip.test.ts` 5 and `transitions.test.ts` 1 and `useMotion.test.tsx` 2 (the covers carried `ring`), `App.motion.test.tsx` 3 (the live overlay still set the ring). GREEN after `dimMask.ts` and the overlay, style sheet and `trip.ts` edits: the turntable folder, the shelf folder and `App.motion.test.tsx` passed (83 files, 2,122 tests).

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files passed, 4,568 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `pnpm tauri build` and the app not run. Authored lines: 338 (225 added, 113 deleted) across 13 `ui/src` files, plus this entry and the ticked task; under the 400-line budget. Not checked live: the look of the interlaced ticks and the borderless cover (the maintainer's check against `elepe-work/g3/dither/fade3/todo-junto.gif`, column "Entrelazado").

### 5.82: the cover's border everywhere, the shelf under the lines and the `shade` flight shadow (R5-9, 2026-12-17)

- (a) The cover carries the crate cover's border everywhere. `tripOverlay.css` `.trip__cover` gets `box-sizing: border-box` and `border: var(--px, 1px) solid var(--elepe-color-ink)` (the same declaration as `.sleeve-button`), on every tick and with or without an image (the no-image box keeps the `shade` face inside the same border); the `img` fills what is inside the border, so the picture sits 1 px in on each side. `scene.css` `.scene__cover` (the bay's cover, `.scene__bay .scene__cover`) gets the same two declarations. The boxes (`--x --y --w --h`, the bay's layer) are unchanged. R5-8's outside ring is not back: no `box-shadow`, `outline` or `data-cover-ring` anywhere.
- (b) The shelf under the lines. `trip.ts` exports `SHELF_SHOWN_FROM = 11` (the ticks and levels are unchanged: `[13, 11, 8, 5, 3, 0]`, reversed for an eject). `PanelStage.tsx` writes `hidden` at level 0, `data-shelf` (the level) at 1 to 10, and nothing from 11 up, so the panel is drawn whole at 11, 13 and 16; `panelStage.css` is unchanged in behaviour (`[data-shelf]` is still `visibility: hidden`). In a load the panel stays two ticks after the lines arrive (levels 13 and 11, dim 1 and 3); in an eject it appears two ticks before they leave (dim 3 and 1, levels 11 and 13).
- The dim over a drawn panel has no holes. `dimMask.ts` adds `dimMaskWhole()` (one `<rect height='1'>` across the full 200 width on every even row 0 to 282 of the 200 x 284 box: 142 rects) and `dimMaskWholeHalf()` (the rows that are multiples of 4: 71 rects), cut with the same `maskOf` and the same SVG conventions (viewBox `0 0 200 284`, `crispEdges`, safe in `url("...")`) from a second, hole-free run list; `maskOf` now takes its run list. `TripOverlay.tsx` carries the four masks once (`--dim-mask`, `--dim-mask-half`, `--dim-mask-whole`, `--dim-mask-whole-half`) and writes `data-panel` on the overlay in every draw from the tick's own `frame.shelf >= SHELF_SHOWN_FROM` (the panel's own input, never the DOM and no `:has`). `tripOverlay.css`: after the R5-8 rules, `.trip[data-panel][data-dim] .trip__dither` sets the whole mask and `.trip[data-panel][data-dim="1"], [data-dim="2"]` the whole half mask; each has one attribute more than the rule it overrides and comes after it, so the holed masks stand whenever the panel is hidden.
- (c) The flight shadows are `shade`. `disc-size-shadow` and `disc-record-shadow` carry a `trip__shadow` class and `tripOverlay.css` has `.trip .trip__shadow { background-color: var(--elepe-color-shade) }` (two classes beat the scene's `.scene__ink`); the mask, the frames and the offsets (2, then 1 and 0) are unchanged, and the tonearm shadows and every other `scene__ink` keep ink.
- Tests (none weakened): `dimMask.test.ts` +4 (the whole mask is exactly 142 full-width rects on box rows 0 to 282 and lights every pixel of every even art row, platter and bay included; the whole half mask is exactly the 71 rows that are multiples of 4; each is the holed mask with its holes filled and the same rows; the same viewBox and crisp whole-pixel rects, a safe stable URI of its own). `PanelStage.test.tsx`: the visibility per level (0, 3, 5, 8 hidden; 11, 13, 16 drawn; every level 0 to 16 checked), the load (13 and 11 drawn, 8, 5, 3, 0 hidden), the eject (0, 3, 5, 8 hidden, 11 and 13 drawn, then 16), the no-mask rule over 1 to 15 and the stage/overlay agreement on all 94 ticks now say the R5-9 rule. `TripOverlay.test.tsx` +4: the four masks on the dither from the first render and on every tick; `data-panel` on at shelf 11, 13 and 16 and off below, per tick of a load (first two) and an eject (last two), and off on every tick when the frame's shelf is 0; both shadows carry `trip__shadow` and are the only masks over a fill. `tripOverlay.css.test.ts`: the cover's border (border-box, 1 art px ink, the same as `.sleeve-button`, no ring) with the old no-border pins replaced; the over-panel rules (selectors, order, mask image only, no `:has`); the shadow rule; the colour tokens are now exactly `shade` and `ink`; the level selectors are 1, 2, 1, 2. `scene.css.test.ts` +1 (the bay cover's border). `trip.test.ts` +1 (`SHELF_SHOWN_FROM` and the drawn ticks). `App.motion.test.tsx`: the shelf levels of the launch load, the load, the eject, the stage/overlay agreement and the settings test read the drawn-from-11 rule (the DOM shows 11, 13 and 16 alike, so they read 16; the overlay's `data-panel` tells them apart and is asserted too).
- Comments that said "16 only", "no border" or "dissolving" now say R5-9 (`trip.ts`, `motionEngine.ts`, `crateLayout.ts`, `PanelStage.tsx`, `TripOverlay.tsx`, `tripOverlay.css`, `panelStage.css`).

RED (tests first, no production change): 17 failures in 5 files in `scene/` (`dimMask.test.ts` 4: `dimMaskWhole` and `dimMaskWholeHalf` not functions; `PanelStage.test.tsx` 4: levels 11 and 13 still carried `data-shelf`; `TripOverlay.test.tsx` 3: no hole-free masks, no `data-panel`, no `trip__shadow`; `tripOverlay.css.test.ts` 5: no border, no over-panel rules, no shadow rule, level selectors, token set; `scene.css.test.ts` 1: no border on `.scene__cover`), plus 3 in `App.motion.test.tsx` (the live stage still hid levels 13 and 11 and the overlay had no `data-panel`). GREEN after the production edits: the turntable folder and `App.motion.test.tsx` (70 files, 1,828 tests); two tests of mine that I had left pinned to the old level (`PanelStage.test.tsx` agreement and two in `App.motion.test.tsx`) failed once on the first GREEN run and were moved to the new rule.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files passed, 4,582 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check` and `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `pnpm tauri build` and the app not run. Authored lines: 495 (426 added, 69 deleted) across 17 `ui/src` files, plus this entry and the ticked task; of these about 330 are tests. It is over the 400-line review budget because the rule has three parts, each with its test and the old pins moved; it cannot shrink without dropping tests (`size:exception` recommended if the maintainer wants the number recorded). Not checked live: the look of the border, the panel under the lines and the `shade` shadow (the maintainer's check against `flash-propuesta.gif` and `disco-sombra.gif`, variant "A: sombra shade").
- Heads up for the maintainer's live check: `crateCoverRect` is the crate cover's PICTURE (the button's box less its 1 px border, R3-5), and the travelling cover's box is that same rect with the border now inside it (the box is unchanged, as R5-9 says), so at the crate end of a load and an eject the travelling picture is 1 px in on each side of the crate's picture and its ink ring sits on the crate's outermost picture pixels (one pixel inside the crate button's own ink ring): a 1 px step in the picture when the crate's cover swaps in. If it reads as a jump, the origin would have to be the button's box, a change to `crateCoverRect` that R5-9 does not ask for.

### 5.83: the flying record's shadow is 1 px for the whole flight (R5-10, 2026-12-17)

- `trip.ts`: `growTicks()` calls `flying(size, centre, 1, true)` instead of `2`; `landTicks()` stays `[1, 0]`, `outTicks()` stays 0. `TripDisc.shadow` and `flying()`'s parameter narrow to `0 | 1`; the `TripDisc.shadow` and `growTicks` doc comments say R5-10. `TripOverlay.tsx` needed no change (it writes `--oy` from `disc.shadow`); `tripOverlay.css`'s comment on the two flight shadows now says 1 in flight, then 0. The eject and the disc change follow, being the load's reverse and the load's ticks.
- Tests (first): `trip.test.ts` (the 47-tick step check, the shadow ladder 0 / 1 x 14 / 1, 0, the eject's 14 shrink ticks at 1, the in-device comment), `transitions.test.ts` (the 14 grow ticks of a launched load at 1), `TripOverlay.test.tsx` (the load's `--oy` ladder is 0 x 8, 1 x 14, 1, 0, 0 x 6; new test: the eject's is 0 x 6, 0, 1, 1 x 14, 0 x 8).
- One test had to change its expectation beyond the number: with the shadow 1 in flight, grow tick 14 (the record exactly on its seat, 125) is identical to the landing's first tick (125, seat, shadow 1), and in the disc change the lift's second tick is identical to the first shrink tick. R5-10 says so ("the first landing tick is unchanged from the flight"). `trip.test.ts` "has no hold" used to count one repeated tick (the turn at the sleeve); it now pins the three repeats by index (2, 24 and 46 of the 48 ticks) and the three pairs, so a new accidental hold would still fail it. No tick was added or removed (R5-10: the ticks do not change); if the repeated seat tick reads as a hold in the live check, that is a decision for the maintainer.

RED (tests first, no production change): 4 failures in 2 files (`trip.test.ts` and `TripOverlay.test.tsx`: the 47-tick check, the grow shadow ladder, the eject shrink and the overlay `--oy` ladder still read 2). The eject overlay test was added after that run, and the `transitions.test.ts` pin surfaced only in the full turntable run, both against the old 2. GREEN after the production change; the "no hold" test failed once (the new repeats described above) and was updated as noted.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files passed, 4,583 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `design.md` untouched; `pnpm tauri build` and the app not run. Authored lines: 53 (34 added, 19 deleted) across 5 `ui/src` files, plus this entry and the ticked task; about 45 are tests. Not checked live: the look of the 1 px shadow (the maintainer's check against `sombra-pareja.gif` and `sombra-giro.png`, variant "B").

### 5.84: the open sleeve's key row is reversed (R5-11, 2026-12-17)

- `SleeveView.tsx`: in `.sleeve__keys`, `CloseKey` comes first and "Put it on" (accessible name "Put it on the turntable") second, so the document order, Tab and a screen reader read the row left to right; the `Open` doc comment says R5-11. `shelf.css`: `.sleeve__keys` gains `justify-content: space-between` (the first key rests at the left end, the last at the right end, a single key stays at the left) and the `.sleeve__keys .close-key { margin-left: auto }` rule of R5-1 is removed; the comment says R5-11. Names, widths (`--key-w`), the row's 2 px air (R5-2), the focus on the title, the crate's "Put on the turntable" key and the turntable's `SleeveBack` do not change.
- Tests (first): `SleeveView.test.tsx` (the row's children are `[Close, Put it on]`, Close precedes Put it on in the document, the tab order is Previous page, Next page, Close sleeve, Put it on the turntable; the Close-alone tests stand), `shelf.css.test.ts` (the row is `display: flex` with `justify-content: space-between`; no `.sleeve__keys .close-key` rule, no `margin-left` and no end-justified row, so a lone Close stays at the left), `closeKeys.test.tsx` (the shared placement rule takes the number of keys after Close: the open sleeve has Close one key short of the end of its tab order, every other panel keeps Close last), `bounds.test.ts` (the sleeve keys row lists Close then Put it on; the width sum is the same).
- Layout is pinned by the CSS rule, as the R5-1 tests did (jsdom has no layout); not checked live: the look of the row against the maintainer's R5-11 choice.

RED (tests first, no production change): 6 failures in 3 files (`SleeveView.test.tsx` DOM order and tab order, `shelf.css.test.ts` space-between and the leftover margin rule, `closeKeys.test.tsx` both open-sleeve cases). GREEN after the production change: the 3 files, 40 tests.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files, 4,583 passed, 4 skipped; the one failure was the known flaky `scripts/art/sheets/index.test.ts` ("is reproducible from one run to the next"), which passed in isolation (4 of 4); `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `design.md` untouched; `pnpm tauri build` and the app not run. Authored lines: 53 (32 added, 21 deleted) across 6 `ui/src` files, plus this entry and the ticked task; about 40 are tests.

### 5.85: Cancel before Confirm, and the open sleeve's keys side by side (R5-12, 2026-12-17)

- `SleeveBack.tsx`: the question footer's `.turntable__keys` row renders `{previous}{next}`, Cancel, then Confirm, so the document order, Tab and a screen reader read it left to right; the doc comment and the focus comment name the new order. The row's 2 px gap, the focus on the prompt when asking, Escape (cancels first, a second Escape closes the sleeve) and the prompt rows do not change. No code depended on Confirm being first: the dialog's Tab wrap reads `[...querySelectorAll(FOCUSABLE)]` and takes the first and last, so Shift+Tab from the first key of the sleeve now wraps to Confirm (the last key of the question) instead of Cancel. The comments in `sleeveBackLayout.ts` and `components/Marquee.tsx` ("Cancel is the first stop") are accurate for the new order.
- `shelf.css`: `.sleeve__keys` drops `justify-content: space-between`, so Close and "Put it on" sit side by side from the left edge with the existing 2 px gap, and Close alone stays at the left; the R5-2 margins are kept. The comments in `shelf.css`, `SleeveView.tsx` and `closeKeys.test.tsx` say R5-12. The DOM and Tab order of the sleeve row (Close, then Put it on) is R5-11's and is unchanged.
- Tests (first): `shelf.css.test.ts` (the row is `display: flex` with the 2 px gap and no `justify-content` of `space-between`, `space-around`, `space-evenly`, `center` or an end, no `margin-left`/inline-start margin on the row and none on a key of it; Close alone stays at the left), `SleeveBack.test.tsx` (Tab from the question reaches Previous page, Next page, Cancel, Confirm; Shift+Tab from the first key wraps to Confirm; the keyboard confirm takes two Tabs), `SleeveBack.card.test.tsx` (the keys of the question are Previous page, Next page, Cancel, Confirm after the rows; a single-page side asks with Cancel and Confirm, and one Tab reaches Cancel; the long-side track question has the same order), `TurntableView.test.tsx` and `TurntableContainer.test.tsx` (Tab reaches Cancel, then Confirm, and two Tabs and Enter confirm), `bounds.test.ts` (the question and confirm rows list Cancel before Confirm; the width sums are the same). `SleeveView.test.tsx` titles name R5-12; its DOM and Tab order assertions already held.
- Layout is pinned by the CSS rule, as the R5-1 and R5-11 tests did (jsdom has no layout); not checked live: the look of the two rows against the maintainer's R5-12 choice.

RED (tests first, no production change): 9 failures in 4 files (`shelf.css.test.ts` space-between; `SleeveBack.test.tsx` the Tab order and the Shift+Tab wrap; `SleeveBack.card.test.tsx` the three question-key orders and the Tab-to-Cancel test; `TurntableView.test.tsx` the two Tab-reaches-Cancel tests). GREEN after the production change; the full run then showed 3 more tests that pressed Tab once and Enter to confirm (`SleeveBack.test.tsx`, `TurntableContainer.test.tsx`, `TurntableView.test.tsx`), which now press Tab twice, with no assertion weakened. The sleeve's CRLF-in-working-copy `TurntableContainer.test.tsx` kept its line endings.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files, 4,584 passed, 4 skipped (no flaky retry needed); `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `design.md` untouched; `pnpm tauri build` and the app not run. Authored lines: 86 (50 added, 36 deleted) across 13 `ui/src` files, plus this entry and the ticked task; about 50 are tests.

### 5.86: the cued counter shows the track's start (R5-13, 2026-12-17)

- No Rust change: the snapshot already carries it. `snapshot_from` (`src-tauri/src/commands/turntable.rs`) fills `track`, `track_ms` and `side_ms` from `Turntable::position`, which reads the stopped clock, and `select_track` cues at `track_start_ms(track)` (the sum of the durations of the tracks before it, the same layout `locate` uses while playing). `src-tauri/src/commands/turntable/tests.rs` already pins it (`choose_track` returns cued, side 0, track 1, `side_ms` 600_000). The UI only ignored it.
- `plateCounter.ts` `sideClock`: `cued` now shares the `needle_up` branch, `elapsedMs = min(side_ms ?? 0, totalMs)`, so a cued track reads its start ("4:05/21:46", spoken "4:05 of 21:46"), a record cued at the side's start (or with no position) reads 0:00, and the clock holds still. The spoken clock follows. The arm, the display lines, the playing, needle-up and runout clocks and the 100-minute rule are untouched; the doc comment says R5-13.
- Tests (first): `plateCounter.test.ts` gets a "record cued on a track (R5-13)" block over a 4:05 / 6:30 / 11:11 side (21:46) on a four-side, two-disc record: track 2 reads "4:05/21:46" and "4:05 of 21:46"; holds still whatever `now` says; cued on track 1 and with no track read 0:00; the last track reads "10:35/21:46"; the cued track of side B, C and D; capped at the end of the side; elapsed alone from 100 minutes ("4:05", spoken "4:05 of 100:00"); playing, needle-up and runout unchanged. Two fixtures pinned "cued reads 0:00" with the default snapshot's `side_ms` of 1 s, which is not a state the backend produces for a record cued at the side's start (it sends 0): `plateCounter.test.ts` "reads the side that is up" and `PlateGlass.test.tsx` (the 100-minute cued case, and the `startsAt` cued/runout pair) now say `side_ms: 0`. No expectation changed.

RED (tests first, no production change): 6 failures in `plateCounter.test.ts` (every new cued-on-a-track expectation read 0:00). GREEN after the production change; the full run then showed the one `PlateGlass.test.tsx` fixture above, whose snapshot said `side_ms` 1_000.

Gates (foreground, `ELEPE_BROWSER` set): `pnpm -C ui test` 192 files, 4,592 passed, 4 skipped; `lint`, `typecheck`, `tokens:check`, `metrics:check`, `font:check` clean; `art:check` "ok"; `build` clean. No Rust, art or generated file touched; `design.md` untouched; `pnpm tauri build` and the app not run; not checked live: the counter on a track cued from the sleeve back. Authored lines: 99 (90 added, 9 deleted) across 3 `ui/src` files, about 80 of them tests.

### 5.87: the window is put back to its size after a scale change, in any event order (R5-14, 2026-12-17)

- Cause (likely, not proven live): `Fit` waited for Windows' resize after a scale change (`awaiting_resize`) and put the size back only then. When the resize reaches `Fit::resized` before `ScaleFactorChanged` sets the flag (or without it), nothing puts the size back, and `refit` returns early while the flag is set, so a 2x window stayed at Windows' suggested 500 x 750 at 125%. The rule is now order-independent.
- `src-tauri/src/window.rs`: `Surface` gets `fn inner_size(&self) -> Option<(u32, u32)>` (real impl `WebviewWindow::inner_size`). `State` gets `answered: Option<(u32, u32)>`, the off size last put back.
  - `resized`: every non-empty resize whose size is not the target puts the size back (zoom on again first), awaiting or not. The same off size twice in a row is answered once (and a repeat clears `awaiting_resize`, so a refused size cannot hold the re-fits off forever); reaching the target clears the guard and the flag. Empty (minimised) resizes are still ignored.
  - `scale_factor_changed`: recomputes target and zoom as before and clears the guard (Windows' resize that follows may be the size refused before it). With the window's inner size known: on the target means nothing is awaited; off the target puts it back at once (zoom, then size), and the flag stays set until the resize that follows. With the size unknown or empty it waits for the resize, as before.
  - `refit` (focus, move, `choose`): when the multiple is unchanged but the window reports another non-empty size, it is put back too (`keep_inside`, size, zoom), once per off size. Still nothing before the first placement, while minimised, or while a scale change awaits its resize (so Windows is not fought more than once). `moved` goes through `refit`, so a drag answers an off size once.
  - No lock is held across any window call; keep-inside (R2-D9, move before resize), multiples and the Settings choice are untouched. Module docs describe the rule (R5-14).
- Tests (first, `src-tauri/src/window/tests.rs`; the fake gets an `inner` cell, none by default so every older test runs as before): resize before the scale-change event is put back, and the window's own resize and Windows' later one after the event are too; resize after the event; off size with nothing pending; the same off size three times answered once; another off size is answered and reaching the target clears the guard; a scale change clears the guard; the scale handler puts back a window found off (and waits for nothing when found on, then a choice is not held back); focus and move re-fits put an off window back once and re-arm after the target; on-target or unknown size is left alone; minimised or waiting windows are left alone by the re-fits; an off re-fit moves the window inside before sizing; no lock held across the new calls.
- Two existing expectations changed, both because the rule they pinned ("a resize to another size after the awaited one is ignored") is exactly what R5-14 reverses; nothing was weakened, the rest of each test stands: `the_size_is_put_back_after_windows_resizes_for_the_new_scale` (its tail resized to 900 x 1350 after the target was reached and expected no size call; it now expects `Size(600, 900)`, and the matching 600 x 900 resize is asserted separately to need none) and `a_resize_that_already_matches_needs_no_size_call` (its last line, a 700 x 1000 resize expecting no size call, is dropped; the new off-size tests assert the opposite).

RED (tests first, only the `inner_size` trait method and its fake added): 10 of the 74 `window::tests` failed (the pre-R5-14 `the_size_is_put_back_after_windows_resizes_for_the_new_scale` with its new tail, and nine new ones: resize before the event, off size with nothing pending, same off size answered once, another off size and guard, scale handler off and on target, focus re-fit, move re-fit, off re-fit moving inside). GREEN after the production change.

Gates (foreground): `cargo test --workspace` 716 passed, 0 failed (`window::tests` 74); `cargo fmt --all --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean. No binding changed, so `pnpm -C ui typecheck` not run. `tauri build` and the app not run. Not checked live (maintainer and orchestrator): the move from the 100% monitor to the 125% one, and Windows scaling 100% -> 125% -> 150% -> 100% with the app open. Doubt: the real event order under Tauri 2 is not proven; the fix does not depend on it. Authored lines: 378 in 2 Rust files (347 added, 31 deleted; 262 of them in the tests), plus this entry and the `tasks.md` tick.

### 5.70f / 5.56 final live pass, part 1 (2026-12-17, maintainer present, release build)

Not ticked: the pass continues. Recorded here so it resumes where it stopped.

- Trip dim, cover and shadows: the maintainer rejected the ink checker and the stepped line fades and approved R5-5 to R5-10 from live recordings (tasks 5.78 to 5.83). The live frames of the load and the eject match the approved prototypes pixel for pixel (the dim masks, the half mask, the 1 px `shade` flight shadow).
- Keys: R5-11 and R5-12 (Close then "Put it on" side by side on the open sleeve; `<`, `>`, Cancel, Confirm on the sleeve back), checked live, including the question asked with the needle up.
- Cued counter: R5-13 checked live (a track cued from the sleeve back reads its start, 3:03/15:08; the drop continues from it; a fresh load reads 0:00).
- Item (11) real labels, still and turning, and item (12) real sides (Le Clique on four sides from three discs, a short single, a two-disc album, a one-disc album): approved by the maintainer ("todo perfecto").
- 5.56: reduced motion approved; a restart keeps the accessible font, CRT off and always-on-top (file and window checked); keyboard-only use approved by the maintainer; whole pixels at 100, 125 and 150 % approved.
- Bug found and fixed: moving the window to a 125 % monitor, or switching Windows to 125 %, left it at Windows' size with a dark band (R5-14, task 5.87). Checked live after the fix with a window-size log: every scale and monitor change ends at 400 x 600 physical. While a drag crosses monitors the window briefly takes Windows' size and is put back about 0.1 to 0.2 s later; it is gone on release. The maintainer accepted it as a minor visual effect and asked not to log it anywhere.
- Earlier open items: the missing Deltron play is most likely a play shorter than 30 s that Spotify never lists (later plays keep arriving); not an Elepé bug, unconfirmed. The cued mid-side "0:00" became R5-13.
- Left: item (13), the demo recording by the maintainer, and anything of 5.56 the maintainer still wants to see. Then push `feat/m1-device-32` and open its PR (the maintainer approved it for after the review); 5.80 (738 lines) and 5.82 (495) need a `size:exception` note.

## 5.57 preparation: landed lines and archive readiness (2026-12-18)

Not ready to archive. The code is done and merged; what is left is the maintainer's live verdict and the closing ticks. 5.57 itself, 5.6, 5.56, 5.69, 5.69q, 5.70f and every USER task stay unticked here. This section prepares 5.57 while the final live pass (part 1 above) is still running; refresh the open-task table after the verdict.

### Quick path to the archive

1. The maintainer finishes the final live pass (5.70f) and the 5.56 re-run and gives the verdict.
2. The ticks in "Ticks due after the verdict" below are made, in that order, by the maintainer or by the orchestrator on the maintainer's explicit word (never by apply).
3. `sdd-apply` runs 5.57: ticks 5.6 and 5.57, refreshes this section.
4. Optional `sdd-verify` for `surco-v1-foundation`, then `sdd-archive` for `surco-v1-foundation`.
5. Only then `sdd-verify` and `sdd-archive` for `side-start-reliability` (see "Archive order").

### What is done

| Item | State |
|------|-------|
| Code and docs tasks | 321 task lines are `[x]` in `tasks.md`; 12 are `[ ]` (all listed below) |
| Pull requests | #27 to #78 merged to `main`, none open; per-PR authored lines (78,330 in all for slices 5b to round 5) are in the forecast of `tasks.md`, "Landed authored lines per merged PR" |
| Round 5 (tasks 5.75 to 5.87) | Landed in #77 and #78 |
| Final live pass, part 1 (2026-12-17) | Recorded above: trip dim, cover and shadows (R5-5 to R5-10), keys (R5-11, R5-12), cued counter (R5-13), items (11) and (12) of 5.70f, and from 5.56 reduced motion, a restart keeping accessible font, CRT and always-on-top, keyboard-only use and whole pixels at 100, 125 and 150 % |
| Next step named in part 1 | "Push `feat/m1-device-32` and open its PR": done, it is #78, merged |

### Open tasks and who owns them

| Task | What is open | Owner | Closes when |
|------|--------------|-------|-------------|
| 5.70f | Item (13), the demo recording, and a verdict. Part 1 approves items (11) and (12) and the live trip frames, but does not list items (1) to (10) one by one | Maintainer (USER, BLOCKING) | The verdict is recorded in this file |
| 5.56 | The re-run. Part 1 does not record an outcome for: transparent and opaque builds, 1x, a monitor change in both directions beyond the R5-14 log, fault states, the logged-out state, a natural runout, the 5b-5h observations (row 2 heading against the clock at 2x and 4x, the 2 px accessible progress bar, the top bar while Settings is open), item (h) (clipped track titles on the sleeve back), and the two items the first run carried over: touch input and screen reader speech | Maintainer (USER, BLOCKING) | The maintainer says what still needs a look and gives the verdict |
| 5.69q, 5.69, 5.70 | Nothing to build. Their own text says the 5.70f verdict closes them | Maintainer, or the orchestrator on the maintainer's explicit word | 5.70f verdict |
| 5.73f | The orchestrator's capture, open since 2026-12-17. Its pending part (the wear turning with the label on a playing side, a look at 3x) is the maintainer's item (11) of 5.70f, which part 1 approved "still and turning" | Orchestrator, on the maintainer's word | 5.70f verdict |
| 5.73 | Parent of 5.73a to 5.73i; waits for 5.73f | Orchestrator | 5.73f ticked |
| 5.74 | Parent; every subtask including 5.74f is `[x]`. Its text names item (12) of 5.70f as the maintainer's pass, and part 1 approved it | Orchestrator, on the maintainer's word | 5.70f verdict |
| 5.66, 5.68 | Parents whose subtasks are all `[x]` (their live checks 5.66m and 5.68t are ticked) and whose PRs are merged (#62, #63; #65, #66, #68, #69). No pending condition is written in them; the boxes were never ticked. Bookkeeping | Maintainer's word, then the orchestrator or 5.57 | With the other parent ticks |
| 5.6 | Parent of 5.7 to 5.57 | Agent (`sdd-apply`), as part of 5.57 | After 5.56 is ticked |
| 5.57 | Close slice 5b: this note, the forecast and the tick of 5.6 | Agent (`sdd-apply`) | After the 5.56 re-run is ticked |

Open observations that are not tasks: the missing play of Deltron (part 1: most likely a play shorter than 30 s that Spotify never lists; unconfirmed).

### Ticks due after the verdict

| Verdict | Ticks that become due (none made here) |
|---------|----------------------------------------|
| 5.70f given | 5.70f; then 5.69q, 5.69, 5.70; 5.73f then 5.73; 5.74 |
| 5.56 re-run passed | 5.56 |
| Bookkeeping | 5.66 and 5.68 on the maintainer's word |
| Then, by `sdd-apply` | 5.6 and 5.57 |

### Deferred and dropped items

The 5.57 rule asks that every slice 5j task that did not land is deferred or dropped by the maintainer, with the decision written next to it. There is none: tasks 5.64 to 5.72 all landed (PRs #60 to #69, #72 to #74), and so did the code of 5.73 to 5.87 (#75 to #78; the parent boxes 5.73 and 5.74 wait for the ticks below). The decisions that changed scope instead of dropping it:

| Item | Decision |
|------|----------|
| R2-4 option B (a pixel font for the history time) | Withdrawn by the maintainer on 2026-12-12; option A was built (task 5.65, `design.md` "G3 round 2 amendments") |
| The first trip of 5.69 and its live check 5.69q | Replaced by the round 3 trip (task 5.72, `design.md` "G3 round 3 amendments (2026-12-15)"); the unsettled 5.69q items moved to 5.70f |
| 5.56 decisions (a) and (b), the whole-line pause key and the `clip` title at 1x | Settled at G3 by D5 and D6 (pause glyph and reveal panel, `design.md` "G3 amendments (2026-12-11)") |
| 5.56 decisions (c) to (g) | Decided on 2026-12-11 and built by task 5.52h |
| 5.56 decision (i), the History key hidden behind an open sleeve | Kept as is, decided 2026-12-11 |
| 5.56 decision (j), closing the sleeve by click during the pull-out | Built by task 5.59b (F5) |
| 5.56 decision (h), clipped track titles on the sleeve back | No separate outcome is recorded; 5.56 says it is decided with (b). Ask the maintainer to confirm it in the verdict |
| Touch input and screen reader speech | Carried over by 5.56 since the first run, never recorded as run. The maintainer decides: check them in the re-run, or record them as not verified for v1 |

### Archive order

`side-start-reliability` (a separate change, merged as #79 to #82) MUST be archived after this change.

| Why | Evidence |
|-----|----------|
| Its delta spec `openspec/changes/side-start-reliability/specs/turntable-playback/spec.md` MODIFIES two requirements, "Play a side" and "Choose a track", and ADDS "The needle lands where it was dropped" | Base text of the two modified requirements is in this change: `specs/turntable-playback/spec.md` lines 9 and 92 |
| `openspec/specs/` is empty, so no base exists until this change is archived | The delta's own header says so; `side-start-reliability/proposal.md`, "Dependencies": `surco-v1-foundation` should be archived first |
| This change's specs are full specs (no ADDED, MODIFIED or REMOVED headers): 6 domains and 57 requirements (album-shelf 6, app-shell 23, listening-history 5, side-packing 7, spotify-auth 5, turntable-playback 11) | Archiving creates `openspec/specs/<domain>/spec.md` from them. Nothing is merged destructively, so the config rule "warn before merging destructive deltas" has nothing to warn about |

After this change is archived, the base `turntable-playback` spec carries the pre-`side-start-reliability` text. Check that the two modified requirement headers still match exactly before archiving the other change. `side-start-reliability` is not edited by this change and has its own open work: 5.2 (the D2 history check, USER, required before the 1.1 release), 6.1 (`sdd-verify`) and 6.2 (follow-ups). It narrows `design.md:72` of this change by its Decision 11 and does not edit it.

Two facts to confirm in the verdict, because the text of 5.70f was written before them: it says no PR of the stack merges before 5.70f is approved and gives a merge order, and all of #72 to #78 are already merged to `main`.

### 5.70f / 5.56 final live pass, part 2 and verdict (2026-12-19, maintainer present, release build from main `414aba7`)

- Item (13), the demo recording: covered by the portfolio demo film recorded on 2026-12-18 (maintainer's decision).
- The release build now carries `side-start-reliability` (PRs #79 to #82). The maintainer dropped the needle on mid-side tracks and approved it: the chosen track plays, nothing sounds different from before.
- Verdict: the maintainer approved the final live pass. On the maintainer's explicit word the orchestrator ticked 5.70f, 5.69q, 5.69 and 5.56.
- Question raised, not an Elepé bug as far as the evidence goes: browser videos (Kick, X) sometimes freeze or loop when a record starts. Elepé plays no audio itself (no audio element or context in `ui/src`) and only sends Spotify's Web API play command; the likely cause is the local audio setup (Spotify on the AMD device, Voicemeeter). Suggested check for the maintainer: start Spotify from its own app while a video plays.

### Closing ticks (2026-12-19, orchestrator, on the maintainer's word "marcalas y seguí con el cierre")

- From the 5.70f verdict: 5.70, 5.73f (its pending part was item (11) of 5.70f, approved), 5.73, 5.74.
- Bookkeeping parents whose subtasks are all ticked and whose PRs are merged: 5.66, 5.68.
- 5.6 and 5.57: the 5.56 re-run is ticked, every PR of slices 5b, 5i and 5j and rounds 3 to 5 is merged (#27 to #78), and the landed line counts and the archive readiness note are recorded (commit `1b1be8c`).
- Recorded, not reopened: part 1 lists no outcome for some 5.56 items (transparent and opaque builds, 1x, touch, screen-reader speech, decision (h)); the maintainer approved the pass as a whole. PRs #72 to #78 merged before 5.70f, which the 5.70f text said they would not; the maintainer had approved those merges.
