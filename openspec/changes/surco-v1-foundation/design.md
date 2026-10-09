# Design: Elepé v1 Foundation (M1: turntable)

## Technical Approach

Hexagonal Tauri v2 app. `elepe-core` is a sans-IO crate: domain model, side packing, a pure turntable state machine (`handle(event) -> (state, effects)`), and port traits. Adapter crates implement ports (`elepe-spotify`, `elepe-store`). `src-tauri` is the composition root: it wires adapters, runs the async driver loop (timers, polling, effect execution) and exposes a narrow IPC surface. The TypeScript UI only renders projections and sends intents. Playback is Spotify Connect remote control of the desktop client (explore option b).

## Workspace Layout

```
Cargo.toml                 # [workspace] members = crates/*, src-tauri
crates/elepe-core/         # model/, packing/, turntable/, history/, ports/, error.rs  (deps: thiserror, async-trait)
crates/elepe-spotify/      # auth/ (pkce, loopback, token_store), http/ (client, limiter), library.rs, playback.rs, history.rs
crates/elepe-store/        # migrations/, db.rs, shelf_repo.rs, play_log.rs, listen_log.rs
src-tauri/                 # main.rs, state.rs, commands/, runtime/ (driver, poller), dto.rs, capabilities/
ui/                        # Vite + React + TS (see UI Architecture)
design/                    # reserved: brief/ (user brand brief), tokens/tokens.json, README.md
```

## Architecture Decisions

| Decision | Choice | Rejected | Rationale |
|---|---|---|---|
| Core style | Functional core: `Turntable::handle` returns effects; driver executes them | Core calling ports directly inside transitions | Fully deterministic tests; no async/timers in domain |
| Port async | `async-trait` traits in core (no runtime dep) | Native `async fn` in trait | Needs `dyn` + `Send` for app state; native form is not dyn-compatible |
| Token ownership | Tokens live only in `elepe-spotify`; `TokenStore` is an adapter-internal trait; core sees only `SessionPort` (status/login/logout) | `TokenStore` in core | Tokens are not domain concepts; keeps them unreachable from IPC DTOs |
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
Idle --Load(plan)--> Cued{first playable side, cued at track 0}
Cued | NeedleUp | Runout --SelectSide(s)--> Cued{s, cued at track 0}     (NeedleUp: logs the abandoned run)
Cued | NeedleUp --SelectTrack(t)--> Cued{side, cued at track t}          (NeedleUp: logs the abandoned run)
Cued --DropNeedle--> Playing{side} from the cued track
Playing --LiftNeedle--> NeedleUp{side, pos}  --DropNeedle--> Playing (resume at pos)
Playing --Observed(side end | foreign item)--> Runout{side}   [effect: Pause]
Runout --Flip--> Cued{next playable side}   (no next side: refused, NOT_ALLOWED)
any --Eject--> Idle      Playing --Observed(no device)--> NeedleUp + error
Idle | Playing --SelectSide | SelectTrack--> refused (NOT_ALLOWED); a playing side keeps playing
```

Effects: `PlaySide{uris, offset, position_ms}`, `Pause`, `ScheduleTick(at)`, `LogSide(SideListen{placement, completed, skipped})`, `LogAlbumComplete{placement}`. A side run counts as played through only when the needle went down at the side's first track and the run reached runout with no forward jump (see the amendment below). `LogAlbumComplete` is emitted once per placement, at whichever runout completes the set. Startup always enters `Idle` and emits no `Play` (no autoplay).

## Amendment: Choosing Sides and Tracks (slice 4e)

Covers the amended `turntable-playback` requirements "Choose a side", "Choose a track" and "Flip", and the amended `listening-history` "Heard in full". Grounded in the merged 4a–4d code: `Command::SelectSide` exists but only from `Cued`; `DropNeedle{track}` already plays from a track; `Flip` on the last side puts the record away; `Record::finish` overwrites a side's outcome; `LogAlbumComplete` is only emitted at the last side's runout.

### Decisions

| Topic | Choice | Rejected | Rationale |
|---|---|---|---|
| Choosing a side | Widen `SelectSide(s)` to `Cued`, `NeedleUp`, `Runout`; result is `Cued{s}` at track 0. Re-choosing the loaded side is allowed | New `ChooseSide` variant; allowing it from `Idle` | Reuses the existing command; `Idle` has no record, `Load` already cues the first playable side |
| Choosing a track | New `SelectTrack(t)` from `Cued` and `NeedleUp`; result is `Cued{side}` with the clock stopped at `track_start_ms(t)` | Track choice held only in the UI | Rust stays the source of truth; the existing snapshot `track`/`side_ms` fields already report the cued groove, so the snapshot DTO does not change |
| Drop | `DropNeedle` from `Cued` drops at the cued track; from `NeedleUp` it resumes. Core keeps `DropNeedle{track: Some}` as an atomic choose-and-drop for tests | Removing the core field | Avoids rewriting ~40 existing core tests; the IPC no longer exposes a target |
| Resume position | `SelectSide`/`SelectTrack` from `NeedleUp` discards it and emits `LogSide{completed: false}` for the abandoned run (as `Eject` does) | Keeping a resume position across a choice | Moving the arm loses the place on a real turntable; one `SideListen` per run keeps 5a rows consistent |
| While playing | `SelectSide`, `SelectTrack`, `Flip` refused with `InvalidTransition` → `NOT_ALLOWED`; state and playback untouched | Auto-lift then choose | Spec "Not while playing"; the UI does not render the choosers while playing |
| Flip | `Runout` only, to `next_playable`; on the last side it is refused (`NOT_ALLOWED`) instead of putting the record away | Keep flip-to-sleeve (4a deviation 2) | Spec: no next side is offered by flip; "Put back in the sleeve" stays `Eject`. The driver's "flip past the last side" release trigger is removed |
| Port | No change: `PlaybackPort::play_side(uris, offset, position_ms)` already sends `offset.position` with only the side's URIs | Album context with offset | Already spec-compliant (`playback.rs::play_body`) |
| IPC | Add `turntable_choose_side{side}`, `turntable_choose_track{track}` (indices, `u32`); `turntable_drop_needle` takes no arguments | Keep `drop_needle{side?, track?}` | Removes the non-atomic `SelectSide`-then-drop sequence (4c deviation 1); one way to choose |
| Error codes | Existing only: `NOT_ALLOWED` (wrong state), `UNKNOWN_TARGET` (bad index), `NOTHING_TO_PLAY` (blank side) | New codes | `From<&DomainError>` already maps all three |
| Disc grouping | `SideView` gains `disc: u32` (1-based, `index / 2 + 1`) computed in `commands/shelf.rs` | Derive in the UI | Packing owns the even-sides invariant; the UI stays dumb |

### Run rule and the 5a hook

- A **run** starts at every non-resume drop. `skipped` is set when the drop lands anywhere but side position 0, or when a forward jump is observed; a resume leaves it unchanged. (Replaces "skip unless landing where the needle was", which counted a choose-then-drop at track 3 as clean.)
- `Record` keeps `played_through: Vec<bool>`, set (never cleared) when a run reaches runout with `completed && !skipped`; it lives for one placement and is dropped by `put_away`.
- `heard_in_full()` = every playable side played through, in any order. At each runout, if it just became true and `album_logged` is false, emit `LogAlbumComplete` and set the flag.
- `Turntable` keeps a `placement: u64` counter incremented on `Load`; `SideListen` and `LogAlbumComplete` carry it so 5a can group `side_listens` under one `album_listens` row and mark a placement `abandoned` on eject. 5a builds persistence only; the core decides the predicate.

### UI structure (neutral tokens until 5b)

- `SideChooser` (Cued, NeedleUp, Runout): one group per disc ("Disc 1": Side A, Side B), each side a button; the side on the platter has `aria-current="true"`, blank sides are disabled. Buttons, not radios, so arrow keys never send commands.
- `GrooveList` (Cued, NeedleUp): the tracks of the side on the platter as an ordered list of buttons; the cued track has `aria-current`. In `Cued` a press sends `chooseTrack`. In `NeedleUp` a track or side press arms the existing confirmation (focus on the question, Tab to Confirm, Escape cancels), and Confirm sends the choice, not a drop.
- Runout: the primary, first-focused action is the flip, labelled "Turn the record over" (same disc) or "Put on side C" (next disc); the `SideChooser` follows. On the last side only the chooser and "Put back in the sleeve" are shown.
- Playing renders no chooser: reaching another groove takes lift, choose (confirmed) and drop, so no single input skips. Lift stays a single pause action, unchanged.
- Store: add `chooseSide(i)`, `chooseTrack(i)`; `dropNeedle()` loses its target; `NeedleTarget` is removed.

### Estimate and boundary

| Area | Authored lines (code + tests) |
|---|---|
| Core (transitions, run rule, record, placement) | ~150 + ~400 |
| Shell (commands, allowlist, `disc`, driver release, mapping tests) | ~130 + ~270 |
| UI (client, store, `SideChooser`, `GrooveList`, three views) | ~280 + ~550 |
| Total | ~1,780 (history runs about 1.5–2x high) |

Deliver as slice 4e before 5a, in two stacked PRs: **4e-1** core + shell (~950, CI green alone; `drop_needle` keeps its optional `side`/`track` arguments so the 4d UI keeps working) and **4e-2** UI (~830), which switches to the choose commands and removes those arguments. 5a then consumes `placement` and the once-per-placement `LogAlbumComplete`.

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
6. `KeyringTokenStore`: service `elepe`, account `spotify-refresh-token` (Windows Credential Manager). Client ID comes from `ELEPE_SPOTIFY_CLIENT_ID` or `config.toml` in the app config dir.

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
      source TEXT CHECK(source IN ('recently_played','elepe')), UNIQUE(track_uri, played_at));
sync_cursors(name TEXT PK, value TEXT, updated_at TEXT);   -- 'recently_played_after'
album_listens(id INTEGER PK, album_id TEXT, started_at TEXT, completed_at TEXT,
              status TEXT CHECK(status IN ('in_progress','complete','abandoned')));
side_listens(id INTEGER PK, album_listen_id INT REFERENCES album_listens, side_label TEXT,
             started_at TEXT, ended_at TEXT, completed INT, skipped INT);
```
Timestamps are UTC RFC 3339 with milliseconds. Side plans are computed, not stored.

## Ports (elepe-core::ports)

`LibraryPort{saved_albums(cursor), album_tracks(id)}`, `PlaybackPort{play_side(uris, offset, pos), pause(), state() -> Option<PlaybackSnapshot>}`, `RecentPlaysPort{recently_played(after)}`, `ShelfRepo`, `PlayLog` (idempotent insert + cursor), `ListenLog`, `Clock{now_utc(), monotonic()}`, `SessionPort{status(), login(), logout()}`. Every port has an in-memory fake in `elepe-core::testing` (feature `fakes`). A future Web Playback SDK adapter pushes snapshots into the same driver channel.

## Error Model

Core: `DomainError` (`EmptyAlbum`, `InvalidTransition{state, command}`). Ports: `PortError{kind, message}`, where `kind` is one of `Unauthorized | NoActiveDevice | PremiumRequired | RateLimited{retry_after} | QuotaExceeded | Network | NotFound | Storage | Unexpected`. IPC: `IpcError{code: "NO_ACTIVE_DEVICE"…, message, retryable}`; the UI maps `code` to copy. No error ever carries a token or a raw response body.

## IPC Surface

Commands (`Result<T, IpcError>`): `auth_status`, `auth_login`, `auth_logout`, `shelf_list{refresh}`, `album_sides{album_id}`, `turntable_state`, `turntable_load{album_id}`, `turntable_choose_side{side}`, `turntable_choose_track{track}`, `turntable_drop_needle`, `turntable_lift_needle`, `turntable_flip`, `turntable_eject`, `history_recent{limit}`, `history_albums`. Events: `turntable://state` (`TurntableView`), `auth://changed`, `app://error`. Token isolation: DTOs contain no secret fields (serialization test); capabilities allow only these commands plus window controls; no http/fs/shell plugin in the webview; CSP `connect-src ipc: http://ipc.localhost`, `img-src 'self' https://i.scdn.co`.

## UI Architecture

```
ui/src/ipc/        client.ts (typed invoke wrappers), events.ts, bindings/ (ts-rs output)
ui/src/features/   auth|shelf|turntable|history/  *Container.tsx (IPC + state) + *View.tsx (props only)
ui/src/components/ atoms/molecules (presentational, no IPC imports; lint-enforced)
ui/src/styles/     tokens.css (generated), base.css
```
- State: Rust is the source of truth. One store per feature built on `useSyncExternalStore`, fed by commands and events; no optimistic playback state.
- Tokens: `design/tokens/tokens.json` (W3C design-tokens format) → `pnpm tokens` script → `ui/src/styles/tokens.css` as `--elepe-*` custom properties. Components use only `var(--elepe-*)`. Placeholder neutral tokens until the user's brief lands in `design/brief/`.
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
| 4e | choose from each state, refusal while playing, no `PlaySide` on choice, drop URIs + offset, out-of-order heard-in-full, put-back reset, mid-side drop, once-per-placement log | core unit + proptest (random choose/drop/lift sequences: a choice never emits `PlaySide`); shell service tests; Vitest keyboard tests for the choosers and the confirm |
| E2E | launch idle (no play), shelf render | WebdriverIO + `tauri-driver`, 2–3 smoke tests |

## Slice Mapping

| # | Slice | Delivers |
|---|---|---|
| 1 | Scaffold + core | workspace, CI (fmt, clippy, test, vitest), model, packing + proptests, port traits + fakes, window flags spike, `design/` |
| 2 | Auth + HTTP | `elepe-spotify` auth, keyring, limiter, fixtures, auth IPC + UI |
| 3 | Store + shelf | migration 001, repos, `LibraryPort`, shelf IPC + UI |
| 4 | Turntable | state machine, Connect `PlaybackPort`, driver/poller, turntable IPC + UI |
| 4e | Choose side and track | amendment below: core transitions and run rule, choose commands, disc grouping, side and groove choosers |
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
- [x] Whether Spotify autoplays past the `uris` list: it stops by itself (task 4.8); the runout pause stays as a safety net.
- [x] Product: a pause (lift, then resume at the same place) does not disqualify a side; only a forward jump does. The listening-history spec says so explicitly.
- [x] Product: a side played through stays counted for the placement even if it is replayed partially (sticky).
- [x] Product: choosing a side or track from `NeedleUp` mid-side asks for confirmation, because lifting is a plain pause and this choice is where the needle-lift friction of the turntable-playback spec lives. At runout, choice is unconfirmed.
