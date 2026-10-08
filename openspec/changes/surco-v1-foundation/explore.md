# Exploration: surco-v1-foundation (technical decisions)

**Current state:** greenfield repo, `strict_tdd: false`, stack undecided. All evidence comes from official docs; items that could not be verified are marked UNVERIFIED.

## 1. Playback (critical decision)

| Option | Evidence | Runout / side-end detection | True shuffle | Verdict |
|---|---|---|---|---|
| (a) Web Playback SDK in the app webview | Spotify lists Chrome, Firefox, Safari and Edge; no mention of Tauri, WebView2 or Electron. Requires EME and an encrypted-media iframe policy ([docs](https://developer.spotify.com/documentation/web-playback-sdk)). A Spotify moderator stated Electron is unsupported; castLabs Electron builds report Widevine license 500 or playback cutting out ([forum](https://community.spotify.com/t5/Spotify-for-Developers/Issue-using-Widevine-DRM-development-license-in-an-Electron-app/m-p/6068831/highlight/true), [forum](https://community.spotify.com/t5/Spotify-for-Developers/WebSDK-500-error-on-license-endpoint-after-successful-device/m-p/6975176/highlight/true)). WebView2 Widevine support is claimed only in a GitHub comment ([live-share-sdk#14](https://github.com/microsoft/live-share-sdk/issues/14)). No report of the SDK working in Tauri/WebView2. | Best: per-track player events. | Same as (b). | Unproven. Time-boxed spike only. |
| (b) Spotify Connect remote control via Web API | All player endpoints survived the Feb 2026 changes, including queue and recently-played ([changelog](https://developer.spotify.com/documentation/web-api/references/changes/february-2026)). `PUT /me/player/play` accepts `uris`, `context_uri`, `offset`; Premium required ([ref](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback)). `GET /me/player` returns `progress_ms`, `is_playing`, `item`, `timestamp` ([ref](https://developer.spotify.com/documentation/web-api/reference/get-information-about-the-users-current-playback)). | Good, via polling. | App-side shuffle. | **Recommended for v1.** |
| (c) librespot | Reimplements an unofficial client; ToS/legal risk; not covered by Dev Mode policy. | n/a | n/a | Rejected. |

**Recommendation for v1: (b).** The playback device is the official Spotify desktop client. No DRM involved.

- **Side playback:** `PUT /me/player/play` with `uris` set to exactly one side's tracks. Never use an album context (Spotify would roll into the next side). Works for cross-album pressings too.
- **Runout and clock:** local playback clock derived from `progress_ms` + `timestamp`, corrected by polling every 5–10 s; tighter polling near the expected end of the last track. When the last track ends, the core emits `Runout` and the adapter pauses.
- **True shuffle:** the domain shuffles (Fisher–Yates or deck shuffle without repeats) and sends the shuffled `uris`; Spotify `shuffle_state` stays off. Sidesteps queue-control limits.
- **Fallback / spike S1:** minimal Tauri window; check `navigator.requestMediaKeySystemAccess('com.widevine.alpha')` resolves and the SDK reaches `ready` and plays a full track. If it passes, add (a) behind the same `PlaybackPort` (`playSide(uris)`, `pause()`, `state()`, event stream) without touching the domain.

**UNVERIFIED:**
- Whether Spotify autoplay continues after a `uris` list ends (mitigated by pausing at runout).
- Maximum length of `uris` (~22-minute sides fit comfortably).
- WebView2 with Spotify's Widevine license check.
- Dev Mode policy: "Sound recordings may not be synchronized with visual media". Synced lyrics are text, probably fine; flagged as a risk for a public repo.

## 2. Desktop shell and language

| Option | Pros | Cons |
|---|---|---|
| **Tauri v2** (Rust + web UI) | Small bundle; WebView2 preinstalled and self-updating on Windows 11 ([doc](https://v2.tauri.app/reference/webview-versions/)); frameless, transparent, always-on-top options; a Rust core crate maps cleanly onto hexagonal architecture; strong portfolio signal. | Rust learning curve; transparent + always-on-top on Windows UNVERIFIED (test early). |
| Electron | Single language (TS); mature ecosystem; bundled Chromium for predictable rendering. | Large bundle; DRM path reported broken with Spotify; weaker small-tool feel. |
| Wails (Go) | Small; uses WebView2. | Smaller ecosystem; less portfolio recognition. |

**Recommendation: Tauri v2.** Domain in a plain Rust crate `surco-core` (no Tauri, HTTP or SQL dependency); adapters in separate crates; UI in TypeScript; pixel art via CSS `image-rendering: pixelated`. Electron is the fallback if Rust slows delivery.

## 3. Auth

- Authorization Code with PKCE ([doc](https://developer.spotify.com/documentation/web-api/concepts/authorization)).
- **Verified redirect rules:** `localhost` is not allowed; use `http://127.0.0.1:PORT` or `http://[::1]:PORT`. Plain HTTP only for loopback; dynamic ports allowed for loopback IP literals ([doc](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri)).
- **Flow:** one-shot listener on `127.0.0.1:0` → open system browser → validate `state` → exchange code → access token kept in memory only.
- **Token storage:** refresh token in Windows Credential Manager via the `keyring` crate, from Rust. Never exposed to the webview.
- **Scopes (UNVERIFIED per endpoint):** `user-read-playback-state`, `user-modify-playback-state`, `user-read-currently-playing`, `user-read-recently-played`, `user-library-read`, `playlist-read-private`, `playlist-read-collaborative`.
- **Public repo:** Dev Mode allows 5 users and requires owner Premium ([doc](https://developer.spotify.com/documentation/web-api/concepts/quota-modes)); cloners register their own client ID. Client ID is configurable; PKCE needs no secret.

## 4. Persistence

| Option | Verdict |
|---|---|
| **SQLite via `rusqlite` (bundled) in a Rust persistence adapter, embedded migrations (`rusqlite_migration` or `refinery`)** | Recommended. Keeps SQL out of UI and domain. |
| `tauri-plugin-sql` | SQL invoked from JS ([doc](https://v2.tauri.app/plugin/sql/)); breaks the hexagonal boundary. |

- **Schema sketch:** `plays`, `tracks` (ISRC + Spotify URI), `pressings`, `pressing_tracks` (side, position), `tag_cache`, `lyrics_cache`, `import_runs`.
- **Immutability:** `Pressing` has no mutators; SQLite triggers reject `UPDATE`/`DELETE` on pressing tables.
- **History gaps:** `recently-played` returns at most 50 items with `after`/`before` cursors ([ref](https://developer.spotify.com/documentation/web-api/reference/get-recently-played)). Poll every few minutes and resume from the stored cursor at startup. Extended Streaming History import fills gaps; dedupe imported vs polled plays by `track_uri` + timestamp tolerance.
- **Dedup finding:** batch `GET /tracks` was removed, so ISRC lookup is one request per track. Fetch lazily and cache permanently. The import file has URIs but no ISRCs, so the Graveyard is built in two stages: candidate selection from local stats, then ISRC enrichment of the shortlist only. Name + duration fallback kept.

## 5. Testing (enables strict TDD later)

| Layer | Tooling |
|---|---|
| Domain (pressing, graveyard criteria, dedup, side packing) | `cargo test` + `proptest` for packing. Ports are traits with in-memory fakes. |
| Adapter contracts | `wiremock` / `httpmock` with recorded JSON fixtures; same contract suite runs against real adapter and fake. |
| UI | Vitest + Testing Library with Tauri IPC mocking ([doc](https://v2.tauri.app/develop/tests/)). |
| E2E | WebdriverIO + `tauri-driver` (Windows supported); a few smoke tests. |
| Lint / format | `clippy`, `rustfmt`, ESLint or Biome, `tsc --noEmit`. |

Set `strict_tdd: true` and `test_command: cargo test --workspace` once the scaffold exists.

## 6. Rate limiting and caching

| API | Constraint | Strategy |
|---|---|---|
| Spotify | Rolling 30 s window, 429 + `Retry-After`; lower unpublished Dev Mode limit ([doc](https://developer.spotify.com/documentation/web-api/concepts/rate-limits)); quota shared per developer account. | Central client with token bucket and `Retry-After` backoff; adaptive polling; permanent cache for tracks/ISRCs; playlist `snapshot_id` to skip unchanged playlists; handle `QUOTA_EXCEEDED`. |
| Last.fm | `track.getTopTags` needs an API key, returns tags with `count` ([ref](https://www.last.fm/api/show/track.getTopTags)). ToS: honor HTTP caching, 100 MB data cap, attribution, non-commercial ([ToS](https://www.last.fm/api/tos)). Numeric limit unpublished. | ~2 req/s throttle; SQLite tag cache with long TTL (e.g. 90 days) + negative cache; attribution in UI. |
| LRCLIB | `GET /api/get` with `track_name`, `artist_name`, optional `album_name`, `duration` (±2 s match); returns `syncedLyrics`, `instrumental`; 503 with `Retry-After: 1` ([API mirror](https://context7.com/tranxuanthang/lrclib/llms.txt)). Rate limit / User-Agent requirement UNVERIFIED. | Cache per track forever + negative cache with TTL; fetch lazily when a side starts; identifying `User-Agent`; honor `Retry-After`. |

## Risks

1. Spike S1 may show the Web Playback SDK works, making Connect-only conservative.
2. Spotify Dev Mode quota is unpublished; per-track ISRC fetches could hit it.
3. Spotify may keep playing after the `uris` list ends (UNVERIFIED).
4. Tauri transparent + always-on-top on Windows UNVERIFIED.
5. Spotify changed the API twice in 2026; it can shift again.
6. `recently-played` capped at 50 items; history gaps possible.

## Open questions

1. Is requiring the Spotify desktop client open as the playback device acceptable for v1 (option b)?
2. Run a one-day S1 spike on the Web Playback SDK in WebView2, or skip it?
3. Rust as the core language, or all-TypeScript with Electron?
4. Extended Streaming History import in the first milestone or later?
