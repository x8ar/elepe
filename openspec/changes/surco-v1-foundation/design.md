# Design: Surco v1 Foundation (M1: turntable)

## Technical Approach

Hexagonal Tauri v2 app. `surco-core` is a sans-IO crate: domain model, side packing, a pure turntable state machine (`handle(event) -> (state, effects)`), and port traits. Adapter crates implement ports (`surco-spotify`, `surco-store`). `src-tauri` is the composition root: it wires adapters, runs the async driver loop (timers, polling, effect execution) and exposes a narrow IPC surface. The TypeScript UI only renders projections and sends intents. Playback is Spotify Connect remote control of the desktop client (explore option b).

## Workspace Layout

```
Cargo.toml                 # [workspace] members = crates/*, src-tauri
crates/surco-core/         # model/, packing/, turntable/, history/, ports/, error.rs  (deps: thiserror, async-trait)
crates/surco-spotify/      # auth/ (pkce, loopback, token_store), http/ (client, limiter), library.rs, playback.rs, history.rs
crates/surco-store/        # migrations/, db.rs, shelf_repo.rs, play_log.rs, listen_log.rs
src-tauri/                 # main.rs, state.rs, commands/, runtime/ (driver, poller), dto.rs, capabilities/
ui/                        # Vite + React + TS (see UI Architecture)
design/                    # reserved: brief/ (user brand brief), tokens/tokens.json, README.md
```

## Architecture Decisions

| Decision | Choice | Rejected | Rationale |
|---|---|---|---|
| Core style | Functional core: `Turntable::handle` returns effects; driver executes them | Core calling ports directly inside transitions | Fully deterministic tests; no async/timers in domain |
| Port async | `async-trait` traits in core (no runtime dep) | Native `async fn` in trait | Needs `dyn` + `Send` for app state; native form is not dyn-compatible |
| Token ownership | Tokens live only in `surco-spotify`; `TokenStore` is an adapter-internal trait; core sees only `SessionPort` (status/login/logout) | `TokenStore` in core | Tokens are not domain concepts; keeps them unreachable from IPC DTOs |
| Persistence | `rusqlite` (bundled) + `rusqlite_migration` (`user_version`), one connection behind `Mutex`, calls via `spawn_blocking` | `refinery`, `tauri-plugin-sql`, sqlx | Smallest embedded option; SQL stays out of UI/domain |
| HTTP | `reqwest` (rustls) behind one `SpotifyHttp` client owning limiter + auth | Per-endpoint clients | Single choke point for rate limits, 401 refresh, redaction |
| TS types | `ts-rs` generates DTO types; thin hand-written `invoke` wrappers | `tauri-specta` (RC churn) | Stable, type-safe, little magic |
| UI framework | React 19 + Vite + TS, container-presentational | Solid/Svelte/vanilla | Matches team expertise and Testing Library tooling |
| Pause semantics | No separate "pause": `LiftNeedle` pauses; `DropNeedle(None)` resumes | Pause/resume buttons | Preserves vinyl vocabulary; one concept for pause and skip |

## Domain Model and Side Packing

`Album{id, uri, title, artists, tracks: Vec<Track>}`, `Track{uri, title, duration_ms: u32}` (order = disc, then track number). `SidePlan{sides: Vec<Side>, discs: u8}`, `Side{label: char ('A'..), tracks: Range<usize>, duration_ms}`. `PackingPolicy{side_limit_ms = 1_320_000}`.

**Feasible side**: total ≤ limit, or exactly one track (covers the overlong-track rule).
**Side count**: `k` = minimum feasible contiguous sides (greedy fill, optimal for contiguous packing); `discs = max(1, ceil(k/2))`; total sides `T = 2·discs` (always even, per spec "Even side count"). Tracks are packed into `S = min(T, n_tracks)` non-empty sides; when `S < T` (only possible as `T − S = 1`, e.g. a single-track album or three overlong tracks), the final side is emitted as a `Side { blank: true, tracks: [] }` (spec "Blank final side"). Any `S ≥ k` stays feasible (splitting a feasible multi-track side keeps it feasible). An empty track list yields no sides.
**Most balanced**: among feasible partitions into exactly `S` non-empty contiguous sides, minimize `Σ side_duration²` (equivalent to minimum variance, since the total is fixed; forced overlong sides add a constant). Ties: lexicographically smallest cut-index vector (deterministic).
**Algorithm**: DP `cost[j][i] = min_p cost[j-1][p] + (P[i]-P[p])²` over prefix sums, feasible segments only, `u128` accumulators. O(S·n²) time, O(S·n) space; trivial for albums (n < 100).
**Errors**: `EmptyAlbum`, `ZeroDuration(track)`.

## Turntable State Machine

```
Idle --Load(plan)--> Cued{side=A, needle up}
Cued --DropNeedle(track?)--> Playing{side, track, anchor}
Playing --LiftNeedle--> NeedleUp{side, track, pos}  --DropNeedle--> Playing
Playing --Observed(side end | foreign item)--> Runout{side}   [effect: Pause]
Runout --Flip--> Cued{next side}      (last side: Flip -> Cued{A}; album complete logged at last Runout)
any --Eject--> Idle      Playing --Observed(no device)--> NeedleUp + error
```

Effects: `Play{uris, offset, position_ms}`, `Pause`, `ScheduleTick(at)`, `LogSide{completed, skipped}`, `LogAlbumComplete`. A `DropNeedle(Some(track))` or an externally detected jump marks the side `skipped`; the exact "heard in full" predicate follows the `listening-history` spec. Startup always enters `Idle` and emits no `Play` (no autoplay).

## Clock, Polling, Runout

- Anchor = `(progress_ms, Instant at response − RTT/2)`; position = anchor + elapsed while playing. Spotify's `timestamp` is not used for the anchor.
- Poll interval = `clamp(remaining_side_ms / 2, 1 s, 10 s)`; paused/idle: 30 s; `ScheduleTick` at expected side end + 750 ms forces a confirming poll.
- Runout when: last side track reaches `duration − 1500 ms`, or `is_playing=false` on the last track, or the observed item is outside the side's `uris`. The driver pauses immediately.
- Drift > 3 s or an unexpected track index re-anchors and, when it moves forward, flags a skip.

## Auth (PKCE + Keyring)

1. Bind `127.0.0.1:0`; `redirect_uri = http://127.0.0.1:{port}/callback`.
2. Verifier: 64 random bytes base64url; challenge S256; `state`: 32 random bytes.
3. Open the constructed `accounts.spotify.com/authorize` URL via `tauri-plugin-opener` (Rust side only).
4. Accept one `GET /callback`, compare `state` in constant time, 5 min timeout, reply with a static page, close the listener.
5. Exchange the code; access token stays in memory (`RwLock`), refreshed 60 s before expiry; a rotated refresh token is persisted.
6. `KeyringTokenStore`: service `surco`, account `spotify-refresh-token` (Windows Credential Manager). Client ID comes from `SURCO_SPOTIFY_CLIENT_ID` or `config.toml` in the app config dir.

## Rate-Limited Client

- Token bucket (default capacity 10, refill 2/s, configurable), with 2 tokens reserved for interactive calls (play/pause/state); background calls (shelf, recently-played) wait.
- 429: honor `Retry-After` as a global `blocked_until`; retry up to 3 times with jitter (all M1 calls are idempotent).
- 401: refresh once, then retry once. 5xx: backoff retry. 404 "no active device": `NoActiveDevice`.
- `QUOTA_EXCEEDED` (signal shape UNVERIFIED; detected from the error body and pinned by a fixture): not retryable; suspend background polling for 1 h and surface the error.
- `tracing` redacts `Authorization` headers and token bodies.

## SQLite Schema (migration 001, additive only)

```sql
albums(spotify_id TEXT PK, uri, title, artist_display, release_date, image_url,
       total_tracks INT, total_duration_ms INT, saved_at TEXT, fetched_at TEXT);
album_tracks(album_id TEXT REFERENCES albums, position INT, track_uri, title,
             artist_display, duration_ms INT, PRIMARY KEY(album_id, position));
plays(id INTEGER PK, track_uri TEXT, played_at TEXT, context_uri TEXT,
      source TEXT CHECK(source IN ('recently_played','surco')), UNIQUE(track_uri, played_at));
sync_cursors(name TEXT PK, value TEXT, updated_at TEXT);   -- 'recently_played_after'
album_listens(id INTEGER PK, album_id TEXT, started_at TEXT, completed_at TEXT,
              status TEXT CHECK(status IN ('in_progress','complete','abandoned')));
side_listens(id INTEGER PK, album_listen_id INT REFERENCES album_listens, side_label TEXT,
             started_at TEXT, ended_at TEXT, completed INT, skipped INT);
```
Timestamps are UTC RFC 3339 with milliseconds. Side plans are computed, not stored.

## Ports (surco-core::ports)

`LibraryPort{saved_albums(cursor), album_tracks(id)}`, `PlaybackPort{play_side(uris, offset, pos), pause(), state() -> Option<PlaybackSnapshot>}`, `RecentPlaysPort{recently_played(after)}`, `ShelfRepo`, `PlayLog` (idempotent insert + cursor), `ListenLog`, `Clock{now_utc(), monotonic()}`, `SessionPort{status(), login(), logout()}`. Every port has an in-memory fake in `surco-core::testing` (feature `fakes`). A future Web Playback SDK adapter pushes snapshots into the same driver channel.

## Error Model

Core: `DomainError` (`EmptyAlbum`, `InvalidTransition{state, command}`). Ports: `PortError{kind, message}`, where `kind` is one of `Unauthorized | NoActiveDevice | PremiumRequired | RateLimited{retry_after} | QuotaExceeded | Network | NotFound | Storage | Unexpected`. IPC: `IpcError{code: "NO_ACTIVE_DEVICE"…, message, retryable}`; the UI maps `code` to copy. No error ever carries a token or a raw response body.

## IPC Surface

Commands (`Result<T, IpcError>`): `auth_status`, `auth_login`, `auth_logout`, `shelf_list{refresh}`, `album_sides{album_id}`, `turntable_state`, `turntable_load{album_id}`, `turntable_drop_needle{track?}`, `turntable_lift_needle`, `turntable_flip`, `turntable_eject`, `history_recent{limit}`, `history_albums`. Events: `turntable://state` (`TurntableView`), `auth://changed`, `app://error`. Token isolation: DTOs contain no secret fields (serialization test); capabilities allow only these commands plus window controls; no http/fs/shell plugin in the webview; CSP `connect-src ipc: http://ipc.localhost`, `img-src 'self' https://i.scdn.co`.

## UI Architecture

```
ui/src/ipc/        client.ts (typed invoke wrappers), events.ts, bindings/ (ts-rs output)
ui/src/features/   auth|shelf|turntable|history/  *Container.tsx (IPC + state) + *View.tsx (props only)
ui/src/components/ atoms/molecules (presentational, no IPC imports; lint-enforced)
ui/src/styles/     tokens.css (generated), base.css
```
- State: Rust is the source of truth. One store per feature built on `useSyncExternalStore`, fed by commands and events; no optimistic playback state.
- Tokens: `design/tokens/tokens.json` (W3C design-tokens format) → `pnpm tokens` script → `ui/src/styles/tokens.css` as `--surco-*` custom properties. Components use only `var(--surco-*)`. Placeholder neutral tokens until the user's brief lands in `design/brief/`.
- Window: `decorations: false`, `data-tauri-drag-region`; transparent + always-on-top behind a config flag with an opaque fallback.
- Vocabulary: a Vitest check fails if UI copy contains "playlist".

## Data Flow

```
UI intent --invoke--> command --> Driver --handle--> Turntable (core)
                                   |  <-effects-- 
                       PlaybackPort/ListenLog (adapters) --> Spotify / SQLite
Poller --snapshot--> Driver --> emit turntable://state --> UI store --> View
```

## Testing Strategy

| Layer | What | Approach |
|---|---|---|
| Core unit | packing, state machine, clock math | `cargo test`; `proptest`: order preserved, sides ≤ limit or single track, S rule, DP = brute force for n ≤ 10 |
| Adapter contract | Spotify endpoints, 429/401/quota, PKCE callback | `wiremock` + recorded JSON fixtures; shared contract suite also runs against fakes |
| Store | migrations, idempotent plays, cursor | in-memory SQLite |
| Driver | runout, adaptive polling | fake `Clock` + fake `PlaybackPort` scripted snapshots |
| UI | containers/views, IPC errors | Vitest + Testing Library + `@tauri-apps/api/mocks` |
| E2E | launch idle (no play), shelf render | WebdriverIO + `tauri-driver`, 2–3 smoke tests |

## Slice Mapping

| # | Slice | Delivers |
|---|---|---|
| 1 | Scaffold + core | workspace, CI (fmt, clippy, test, vitest), model, packing + proptests, port traits + fakes, window flags spike, `design/` |
| 2 | Auth + HTTP | `surco-spotify` auth, keyring, limiter, fixtures, auth IPC + UI |
| 3 | Store + shelf | migration 001, repos, `LibraryPort`, shelf IPC + UI |
| 4 | Turntable | state machine, Connect `PlaybackPort`, driver/poller, turntable IPC + UI |
| 5 | History + window | recently-played poller + cursor, listen log, history UI, final window styling |

## Threat Matrix

| Boundary | Applicability |
|---|---|
| Documentation-like paths | N/A: no file classification or execution |
| Git repository selection | N/A: no VCS automation |
| Commit state | N/A: no VCS automation |
| Push state | N/A: no VCS automation |
| PR commands | N/A: no PR automation |

The only external hand-off is opening a browser URL that Rust builds from constants (no user input) through `tauri-plugin-opener`, together with the loopback listener covered under Auth.

## Migration / Rollout

Greenfield. Migrations are additive and embedded; a reset means deleting the DB file and the keyring entry. After slice 1, set `strict_tdd: true` and `test_command: cargo test --workspace && pnpm -C ui test`.

## Open Questions

- [ ] Spotify loopback redirect: verify that a dynamic port works with the registered `http://127.0.0.1/callback`; otherwise use a fixed, configurable port.
- [ ] Exact `QUOTA_EXCEEDED` response shape (needs a live capture for the fixture).
- [ ] Whether Spotify autoplays past the `uris` list (pause-at-runout covers it; measure the leak in slice 4).
