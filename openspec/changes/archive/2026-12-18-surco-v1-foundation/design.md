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
- Runout: the primary, first-focused action is the flip, labelled "Turn the record over" (same disc) or "Put on side C" (next disc); the `SideChooser` follows. (Since 5b and G3 d the key's visible label is "Flip" and these phrases live in its accessible name: "Flip: turn the record over", and for the next disc "Flip: put on side C", the latter by the same pattern, to confirm at the G3 re-run. A next-disc flip plays eject then load, G3 D3.) On the last side only the chooser and "Put back in the sleeve" are shown.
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

## Amendment: Retro Window (slice 5b)

Covers the amended `app-shell` requirements (frameless window, always on top, integer scaling, palette, legibility, turntable motion, reduced motion, marquee, CRT, persisted preferences) and the approved brief `design/brief/brand.md`. Grounded in the merged code: `tauri.conf.json` ships `alwaysOnTop: true` (the spec now says off by default) at a fixed 420×640; `tauri.opaque.conf.json` is the opaque fallback; the capability grants only drag, minimize and close; `App.tsx` switches shelf/turntable on `onPlatter`; `TurntableContainer` ticks once a second only while playing; `estimatePosition` and `sideProgress` already give side progress; `AlbumSidesView` carries no cover URL; tokens flow `design/tokens/tokens.json` → `ui/scripts/build-tokens.mjs` → `tokens.css`, guarded by `tokens:check` in the `ui` CI job.

### Decisions

| Topic | Choice | Rejected | Rationale |
|---|---|---|---|
| Art tooling language | Node ESM scripts in `ui/scripts/art/` beside `build-tokens.mjs`, with `pngjs` (pure JS) as the only new dev dependency | Python + Pillow; `sharp`; Rust `xtask` with `image` | Same runtime, CI job and test runner (Vitest already includes `scripts/**/*.test.ts`); no native binaries; the quantize prototype is ~100 lines and ports directly |
| Single source of art geometry | `design/art/layout.json`: base size, palette reference, and the rectangle/anchor of every layer (platter centre, arm pivot, display, keys, sleeve bay). Read by the generators, the mockup script and the UI scene | Positions duplicated in CSS and generators | One edit moves art and DOM together; base size is still an open brief question |
| Palette source | The four tones become tokens (`color.ink/shade/sage/mist` plus semantic aliases); the palette check reads `tokens.json` | A second palette file | Tokens stay the one colour source for CSS and art |
| Retouch precedence | Per sheet: `design/art/retouched/<sheet>.png` wins over `design/art/generated/<sheet>.png`; `art:build` copies the winner to `ui/src/assets/sprites/` | Merging at frame level | Editors work on whole sheets; one rule, easy to audit |
| Review gate | `design/art/review.json` records, per sheet, the SHA-256 of the approved PNG and the date. `art:check` fails if an integrated sprite has no matching approval, so `art:build` integrates approved sheets only, and the UI uses in-palette CSS stand-ins until a sheet is approved. `pnpm -C ui art:approve <sheet>` runs only on the maintainer's explicit instruction, never on the agent's initiative (G2 round 2 process: see "Amendment: Tonearm round 2 and agent retouch", decision 8) | Approval by convention only | Makes "every sprite is retouched and reviewed by the user" enforceable in CI |
| Scene rendering | DOM layers (`<div>` sprites with `background-image` and stepped `background-position`, `image-rendering: pixelated`), all decorative and `aria-hidden` | One `<canvas>` | Testable in jsdom, the existing semantic DOM and tests stay; canvas remains the fallback if the scaling spike fails |
| Device pixels | Rust sets the webview zoom to `1 / scale_factor`, so one CSS px is one device px and the art unit `--px` is the integer scale N | Fractional `--px = N / devicePixelRatio` | Integer math everywhere; fractional units round through LayoutUnit (1/64 px) and risk off-by-one seams. Fractional units stay the fallback |
| Scale and window size | Rust picks N = clamp(min(⌊workW / 200⌋, ⌊workH / 300⌋), 1, MAX_SCALE) from the monitor work area in physical px, sets the inner size to `200N × 300N` physical, then shows the window (`visible: false` in config); recomputed on `ScaleFactorChanged`. The webview zoom `1 / scale_factor` is re-applied on every `Resized` event with a non-zero size (restore from minimized included) and on every `Moved` event, not only at first placement and on `ScaleFactorChanged` (G3 F31: WebView2 does not keep the zoom across a minimize or a monitor change, and a lost zoom at 125% gave N = 2 with a blurred 2.5 device px art unit). UI guard: `artScale` derives N = round(innerWidth × devicePixelRatio / 200); while `devicePixelRatio` is not 1 (zoom lost) it uses the fractional fallback `--px = N / devicePixelRatio` and logs a warning until Rust re-applies the zoom | Sizing from the webview (needs `set-size` permission, first frame flashes); applying the zoom once | No new webview permission, no flash; the zoom survives minimize, restore and monitor moves |
| Preferences | Rust-owned `preferences.json` in the app config dir (`{alwaysOnTop, accessibleFont, crt}`; defaults `alwaysOnTop: false`, `accessibleFont: false`, `crt: true`), atomic write (temp + rename), unreadable file → defaults + warning. Commands `preferences_get`, `preferences_set`; `set` applies always-on-top itself | `localStorage`; SQLite migration 003; `tauri-plugin-store` | Always-on-top must apply before the window shows; the webview gets no `set-always-on-top` permission; prefs survive a broken database; no new plugin. Holds no secrets |
| Cover on the label | Add `image_url: Option<String>` to `AlbumSidesView` (DTO field from the existing `albums` row; no new state). The label is derived from the cover (next row), the sleeve shows the cover itself | Joining the shelf store in the UI | The sleeve screen also needs the cover; the shelf store lives inside `ShelfContainer` |
| Centre label (G1 round 1) | A derivative of the cover, drawn as inline SVG (vector: crisp edges at any angle, smooth rotation, no canvas drawing). Pure module `features/turntable/label/`: `extractPalette(rgba)` (downsample, median-cut quantize in OKLab, weight by area, merge perceptually close colours, return the dominant plus up to two contrasting colours; near-monochrome covers are flagged so the mono archetype is chosen), a seeded PRNG (FNV-1a hash of the album id into mulberry32), and archetype functions `(palette, rng) -> shapes` for split, rings, rim, rays (five), stripes (three vertical), quadrants, halftone, band, mono (one colour with a fine darker line, chosen for near-monochrome covers) and lines (lower-half stripes thickening toward the rim), as approved by the maintainer in design/art/mockup/label-archetypes-draft-2.png; no side letter or other text. `labelFor(albumId, palette)` picks the archetype and the colour roles from the seed only, so the same id and cover always give the same label. **Clip (G3 P1):** the label stays vector and rotates smoothly, but it is clipped to the inside of the `label-ring` hole: a pure `labelClipPath(ringAlpha)` traces the stepped inner edge of the `label-ring` sheet into a whole-art-pixel polygon, applied as `clip-path` on the label layer, so no label pixel (anti-aliased or not) shows under or past the ring at any angle (G3 measured 164 to 288 off-palette device px past the ring at the diagonals, CenterLabel.tsx:61-72) | Rasterising the label to the art grid with pre-rendered angle frames (G3: rejected, smooth rotation kept); rotating the cover itself (the old design); pixelating the cover into the four tones; a per-session random label | The cover stays crisp in the sleeve; a printed-label look reads as a record; determinism gives diversity with consistency and makes the generator testable without a DOM |
| Cover pixels for the palette | The UI loads the cover with `crossOrigin="anonymous"` into an offscreen canvas only to read pixels (`getImageData`), and caches the palette per album id in memory | Reading pixels in Rust | Keeps the IPC surface unchanged. **Unverified**: the Spotify image CDN must answer with CORS headers, otherwise the canvas is tainted. Fallback if it does not: a Rust command that fetches the cover and returns the palette (decide in 5b-4 with a one-minute check) |
| Track list (G1 round 1) | The tracks live on the back of the sleeve: `SleeveView` is a button in the bay that opens a pulled-out overlay (`SleeveBack`) holding the existing `SideChooser` and `GrooveList` content, grouped by disc. The confirmation flow and the choose commands are unchanged; choosing returns the sleeve to the bay. The display keeps title (marquee), time and notices | Track list on the display; a separate screen | The display is 180 x 40 art px: too small for 10+ tracks; the sleeve is the physical object that carries the track list |
| Pull-out motion | One transition of a few steps at 12 fps: the sleeve scales up from the bay rectangle to the overlay rectangle in whole-pixel steps, then a `flip` (horizontal squeeze to the edge, then widen) swaps front for back; closing plays it in reverse. Pure `sleeveSteps(from, to)` model, driven by `useSleevePull`, a sibling hook of `useMotion` that shares its `Scheduler`, 12 fps and reduced-motion hook (amended 2026-12-11, maintainer decision: whether the sleeve is open is local state of `TurntableView`, and the sleeve is a mounted box that needs a render per step). The dialog is mounted from the first step, so Escape and Close act at once and reverse the motion from the current step. From the first step the device behind is `inert`, the moving box takes pointer input (a click on it closes or reverses the motion, as the flap of the sleeve), and Escape is handled at document level, so focus never falls to `body` and Tab never reaches behind the dialog (G3 F5). The bay is empty while the sleeve is out, during the pull-out included (G3 P4). Reduced motion jumps to the final frame. The overlay is `role="dialog"` with focus moved inside and returned to the bay button on close, Escape closes | CSS keyframes; fractional scaling | Whole-pixel steps keep the pixel look; the legible order (grow, turn, show) tells the listener what happened |
| Crate shelf (G1 round 1) | When no record is loaded the shelf shows one large cover at a time with previous and next keys (arrows, Home, End) and a "Put on the turntable" action; the current album is announced in a live region. The flip is a short horizontal slide in whole-pixel steps (instant under reduced motion). The "History" key stays | The row of spines; a grid | Digging in a bin is the physical metaphor; one big cover shows the colour the device is built to frame |
| Track-gap rings (G1 round 1) | **Runtime stacking of a pre-drawn `rings` sheet.** The generator draws one frame per ring radius (r = 26 to 58 in steps of 1: 33 frames of 125 x 125, a single 1 px midpoint circle in `shade`, record-sized and record-anchored). The UI computes one radius per track boundary of the side on the platter (pure `ringRadii(trackDurationsMs)`: cumulative time fraction mapped from the outermost to the innermost radius, rings kept at least 2 px apart) and stacks one sprite layer per ring | Generated variants per track count (explodes: sides have 1 to 20+ tracks, and the rings must follow the real durations); drawing circles in a canvas or with CSS borders (CSS circles are antialiased, so off-palette; neither is reviewable as art); baking rings into the record sheet | Rings stay approved pixel art that the user can retouch, in the four tones, exact at integer scales, and one sprite per ring is a trivial DOM list. The record sheet itself is now a plain disc with a subtle sheen. A side with more than 17 tracks loses the 2 px separation and merges the closest rings (known limit, rare) |
| Layout spacing rule (G1 round 1) | `layout.json` gains a `text` section (the live-text areas: wordmark, three top-bar buttons, display title, line, progress bar). `validateLayout` enforces at least 3 art px of air between every text area and its container, between neighbouring text areas, and between the keys and the bay | A convention checked by eye | The rule is measurable, so it is a test, and the UI reads the same rectangles |
| Animation driver | One `requestAnimationFrame` loop per scene (`useMotion`), running only while something moves; writes `transform` and frame indices to refs, no React re-render per frame. Pure models decide everything | CSS keyframes | CSS cannot follow a variable spin-up/spin-down rate or a progress-driven arm |
| Fonts | `geist` (runtime dependency; `GeistPixel-Square.woff2` is not in the package `exports` map, so the style sheet loads it by its `node_modules` path), `@fontsource/atkinson-hyperlegible`, GNU Unifont OTF vendored in `ui/src/assets/fonts/unifont/` with its OFL text; all served from `'self'` | Google Fonts; converting Unifont to woff2 (needs Python tooling) | CSP `default-src 'self'` already covers fonts; WebView2 loads OTF directly |
| CRT | Opaque palette scanlines (V4): one `ink` line on the last device row of every other art row of the display background (one line every four art rows at 1x), a layer between the display background and the text; text sits directly on the lines; static; on by default, turned off from the settings panel. Approved at G1 round 2 | Translucent overlay, flicker; every other device row; one line per art row; plain `shade` behind the text areas; `sage` lines; an `ink` background | A translucent overlay produces off-palette pixels; never above text; V4 kept the text legible with the lightest weight in the palette |
| Text size (G1 round 2) | Geist Pixel at font-size (1000 / 38) x k device px, k = max(1, floor(9.5N / 19)), so the 19k cap height fits the text area and every glyph edge lands on a whole device pixel; Atkinson sized to the same cap height; `layout.json` text areas unchanged | One font pixel = one art pixel (the 38-unit grid has half-pixel outlines, so it blurs at 3x) | Crisp text at every scale |

### File layout

```
design/art/
  layout.json            # base size + layer rectangles and anchors
  README.md              # the retouch loop (below)
  reference/             # AI references for organic parts (gitignored, like the brief references)
  source/                # editor files (.aseprite/.pxo), committed, binary
  generated/             # generator output, committed, reproducible
  retouched/             # retouch PNGs, written by the agent or exported by the maintainer (see decision 8 of the G2 round 2 amendment) (+ <sheet>.base.sha256: the generated file it started from)
  review.json            # user approvals: sheet -> {sha256, date}
ui/scripts/art/
  png.mjs palette.mjs    # pngjs I/O, nearest-tone snap, palette check
  draw.mjs               # midpoint circle, scanline fill, ellipse, Bayer 4x4 ordered dither, bevels
  sheets/*.mjs           # one deterministic generator per geometric sheet
  rotsprite.mjs          # angle frames from a master (scale2x x3, nearest rotate, downsample, snap); kept in the toolbox, no longer used by the arm (G2 round 1)
  tonearm.mjs            # the tonearm built from geometry: parts in arm coordinates, stylus, pose angles, rest angle, per-pose renderer (G2 round 1; replaces the master readers)
  halftone.mjs           # the per-frame half-tone pass, run on every rendered arm pose
  quantize.mjs           # box downscale + snap for AI references (prototype port)
  build.mjs check.mjs approve.mjs mockup.mjs
ui/src/assets/sprites/   # integrated sheets + manifest.json (frame size, count, anchor) — generated
```

Scripts: `art:gen` (write `generated/`), `art:build` (assemble sprites + manifest), `art:mockup` (static composite of each brief screen at 3x into a gitignored folder), `art:approve`, `art:check` (CI: every PNG under `retouched/`, `generated/`, `assets/sprites/` uses only the four tones or full transparency; regenerating reproduces `generated/` byte for byte; assembled sprites are current; every integrated sheet is approved; a retouched sheet whose `base.sha256` no longer matches its generated file fails as a stale retouch). The `ui` CI job gains `pnpm -C ui art:check` beside `tokens:check`.

**Retouch loop.** 1) Geometric: `art:gen`; organic: reference → `quantize` → `retouched/` draft (the tonearm is no longer organic: it is rendered from geometry, see "Amendment: Tonearm from geometry"). 2) The user opens the sheet at 3x in Pixelorama or Aseprite, edits, saves the source to `source/` and exports the PNG to `retouched/`. 3) `art:mockup` for context. 4) The user runs `art:approve <sheet>`. 5) `art:build`. *(History: steps 2 and 4 were replaced at G2 round 2. The agent now applies the maintainer's described change, through the generator or a retouch PNG written with the art toolbox, and `art:approve` runs only on the maintainer's explicit instruction. See "Amendment: Tonearm round 2 and agent retouch", decision 8, and `design/art/README.md`, "The retouch loop".)* Generator changes after approval surface as stale retouches, never as silent replacements.

### Sprite inventory (sizes in art px, final values in `layout.json` after the mockup)

| Sheet | Frame | Frames | Origin |
|---|---|---|---|
| `chassis` (body, stepped corners, top-bar strip, panels, sleeve bay) | 200×300 | 1 | generated |
| `lid` (closed device, connect screen; covers the platter well and the arm base) | 180×137 | 1 | generated |
| `record` (plain dark disc, lit rim, subtle dithered sheen; no groove texture) | 125×125 | 1 | generated |
| `rings` (one 1 px track-gap ring per frame, radius 26 to 58) | 125×125 | 33 | generated |
| `strobe` (rim band and dots, two in six lit) | 137×137 | 6 | generated |
| `sheen` | 125×125 | 4 | generated |
| `label-ring` (hard ring + spindle over the cover edge) | 39×39 | 1 | generated |
| `flip` | 125×125 | 6 | generated |
| ~~`arm-down`~~, ~~`arm-up`~~ | superseded at G2 round 1 by `arm` and `arm-shadow` | — | — |
| `arm` (33 grooves, one per ring radius; runout, rest, swing poses; no shadow) | swept bounds of all poses, one anchor | 35 + m (m = 3) | geometry → half-tone → retouch |
| `arm-shadow` (each `arm` pose's B2 cast shadow in `shade`: the silhouette plus outline swept from offset (1, 1) to (2, 2), touching the arm; G3. Drawn twice by the UI: `shade` as the sheet is off the platter, and the same frame as an alpha mask in `ink` inside the platter circle, G3 5.60e, maintainer 2026-12-12) | `arm` anchor; frame 2 px wider and taller than `arm` | 35 + m | derived from the winning `arm` sheet |
| `arm-base` (disc, plate, arm lock, anti-skating dial, lift platform) | `armBase` layer, 42×42 | 1 | generated → retouch |
| `cue-lever` (down, up) | `cueLever` layer | 2 | generated → retouch |
| `target-light` (off, on) | 8×12 | 2 | organic masters, side by side (unchanged; position moves) |
| `keys` (start/stop: idle, pressed; the real Drop/Lift key since G3 D1. The 33 and 45 frames are retired: an engraved "33 1/3" plate drawn in `chassis` replaces those keys, G3 P3) | 34×28 | 2 | generated |
| `titlebar` (minimize, close, pin, settings: idle, pressed; pin on). G3 5.60e: minimize is the same 5 px line moved to the vertical centre of the 9×9 frame; settings keeps its original 5×5 gear (the new gear and the slider icons were rejected by the maintainer, 2026-12-12) | 9×9 | 9 | generated → retouch |
| `icons` (play, pause, back, history, settings) | 7×7 | 5 | generated |
| `display-frame` (1 px `ink` bezel and `mist` glass glints top-left, bottom-right; drawn above the CRT and below the text, G3 P5; no glint pixel within 1 art px of a text area) | 180×40 | 1 | generated |
| `bevel` (button, panel, scroll; 9-slice for `border-image`) | 9×9 | 3 | generated |

About 160 frames in 19 sheets after G3 (33 groove poses in `arm` and `arm-shadow`, `keys` down to 2 frames); about 140 after G2 round 2 (`fader-cap` added at G2 round 2; 18 after G2 round 1: the `rings` sheet added at G1 round 1; `arm`, `arm-shadow`, `arm-base` and `cue-lever` replace `arm-down` and `arm-up` at G2 round 1); all binary, excluded from the line budget. The `chassis` strobe dots are 2 x 2 px and static here (36 dots); the `strobe` sheet animates them.

### Tonearm geometry (slice 5b-3b)

> **Superseded at G2 round 1** by "Amendment: Tonearm from geometry" (below). The pivot position and the angle-from-radius idea still hold; the master, the rotsprite frames, the angles listed here and the rest at 0 degrees do not. Kept as the record of 5.34.

The master is the arm at rest (0 degrees): 31×125, the pivot at (15.5, 23) in pixel-centre coordinates and the stylus under the headshell at (11, 118), so the stylus is a fixed length L = |(-4.5, 95)| ≈ 95.1 px from the pivot. Master pixel (16, 23) lands on the `armPivot` anchor (169, 84), which puts the arm's real pivot P at (168.5, 84); the spindle S is at (78, 132). The arm turns clockwise on screen, which swings the stylus from the arm base on the right over the record on the left.

The angle t at which the stylus is r px from the spindle comes from the triangle P, S, stylus. With D = |S - P| ≈ 102.4, the angle at the pivot between the spindle and the stylus is phi = acos((D² + L² - r²) / (2·D·L)), and t = a(S - P) - phi - a(stylus - P), where a(v) is the angle of v clockwise from straight down (the arm reaches the pose on the rest side of the line P-S first). The code is `angleForRadius` in `tonearm.mjs`; angles are kept to 0.01 degrees.

- 12 groove radii in equal steps from 58 (the lead-in) to 26 (the last groove): the band of the `rings` sheet, so progress p puts the stylus over the ring of a track boundary at p.
- The runout is at r = label radius (19.5) + 2.5 = 22.
- The rest is 0 degrees, the master as drawn.

Result: grooves 25.46, 27.23, 29.00, 30.77, 32.53, 34.29, 36.04, 37.79, 39.55, 41.30, 43.06 and 44.83 degrees, runout 47.29, rest 0 (a sweep of about 19 degrees from the lead-in to the last groove).

The frame is the same for every pose: the box that holds the master turned by every angle (x from -64 to +37 and y from 0 to 125 in master pixels), plus a pixel all round, and a pixel more on the left so that the pivot pixel (83, 24) has the (x + y) parity of `armPivot` (the checker of the half-tone pass, laid on each frame's own corner, then falls on the lattice of the whole device).

The half-tone pass (`halftone.mjs`) runs after rotsprite on every frame, because a checkerboard does not survive a rotation. A sage pixel and a shade pixel that touch across a boundary become the checker (sage where (x + y) is even) when both lie on a surface at least 5×5 opaque pixels, each side runs at least 3 px across the boundary and is at least 2 px thick along it. Ink, mist and clear pixels never change; the 4 px tube keeps its solid bands. A turn of 0 degrees returns the master itself, so the rest frame is the hand-drawn art.

### Scene composition and motion

Layers, back to front (amended at G3, P5 and F1): chassis (with the engraved "33 1/3" plate) → sleeve bay (the real cover; empty while the sleeve is out) → record (slides in whole-pixel steps on load/eject) → track-gap rings (one sprite per boundary of the side) → sheen → strobe → derived centre label (inline SVG, rotated, clipped to the inside of the ring hole) → label ring → arm base → cue lever → arm shadow → arm → target light → Drop/Lift key → display glass (the display background, inset 1 art px at the top and left and 2 art px at the bottom and right, as mockup 06) → CRT → display bezel and `display-frame` glints → live text → panel (shelf, history, shelf sleeve, sleeve back or settings, when open) → top bar. The bezel and glints sit above the CRT and below the text, so the display reads as glass and the CRT never covers the frame (G3 found the frame hidden under an opaque display background). Panels end at art y ≤ 234, so 3 art px of air stay above the fader row (y 238 to 252); the fader is never covered, so it stays operable under the shelf and history panels and is `inert` only while a modal (settings, or the sleeve while it is out) is open; anything a panel covers (the actions strip, and the arm and arm base whose top rows 62 and 63 rise above the panel top at y 64) is not drawn and is `inert` while the panel is fully shown, so no fragment shows at a panel edge and no covered key takes focus (G3 F1, F16; maintainer decision 2026-12-11, refined at the slice 5i-1 live check). Everything is positioned in `--px` units from `layout.json`; the cover keeps its own pixels.

Pure models in `ui/src/features/turntable/motion/`:

- `spin.ts`: speed ramps linearly to 33⅓ rpm in 0.7 s and down to 0 in 0.9 s; `phase += speed · dt`. Target speed is 1 only in `playing`.
- `frames.ts`: strobe/sheen index from phase (frame rate at full speed ≤ 10 fps, motion not luminance flashing); label angle = phase · 360°. The arm is a tuple `{pose, lever, light}` (G2 round 1, amended at G3, see "Arm motion" below); the shadow is always the B2 `arm-shadow` frame of the current pose, in every state (no shadow level in the tuple): playing = groove pose from progress, lever down, light off; `runout` = runout pose, lever down; `needle_up` = the current groove pose, lever up, light on; `cued` = rest pose, lever up, light on. Groove pose from progress f: `pose = RING_MAX − round(RING_MAX − f · (RING_MAX − RING_MIN))`, the same radius and rounding as `ringRadii`, so at a track boundary the stylus sits on that boundary's ring (G3 D2; with 12 poses it was up to 1.45 px and ±41 s off).
- `transitions.ts`: `transitionFor(prev, next)` → `load | eject | drop | lift | flip | changeDisc | null` from successive snapshots (no backend change); each plays a short sequence at 12 fps (drop and lift follow "Arm motion" below; flip plays `flip`). G3 D3: a side change runs strictly in order, never overlapped: the sleeve returns to the bay (when the choice came from the sleeve back), the arm swings back to rest, then the record changes, then the cued state shows. The record change is a `flip` only for the other side of the same disc (A ↔ B, C ↔ D); a change to another disc (A/B ↔ C/D) is `changeDisc`, which plays eject then load, not a flip. A load starts only once its data (rings, label palette, cover) is ready (G3 F7), and after an eject the shelf panel appears only when the slide has finished (G3 F6).
- `useMotion(state, { reducedMotion, scheduler })`: one rAF loop with an injectable `scheduler {now, request, cancel}` (defaults to `performance.now`/rAF). Progress comes from the existing `estimatePosition(snapshot, at, now, …)` on the same clock; the store is untouched. Reduced motion (`matchMedia('(prefers-reduced-motion: reduce)')`): no loop, final frame of each state, label still. The target light changes only on a state change, so nothing toggles faster than the state machine allows.

### Window, top bar and existing screens

- `tauri.conf.json`: `alwaysOnTop: false`, `visible: false`, `transparent: true`, `shadow: false`; size set at runtime. `tauri.opaque.conf.json`: same plus `backgroundColor: "#1c211d"`. Capability: add `allow-preferences-get`, `allow-preferences-set` (app manifest in `build.rs`); no new `core:window` permission. `config_tests.rs` assertions follow.
- New `src-tauri/src/window.rs` (`pick_scale`, apply size/zoom/show, scale-change handler) and `preferences.rs` + `commands/preferences.rs`; ts-rs `Preferences` binding.
- UI: `features/window/` (`TopBarContainer` with `windowApi` minimize/close through `@tauri-apps/api/window`, pin toggle via `preferencesApi`, open state of the settings panel; `TopBarView` with `data-tauri-drag-region` on the bar only and, in order, the settings button (`aria-expanded`), the pin (`aria-pressed`), minimize and close; a `SettingsPanel` over the display with the accessible-font and CRT toggles, closed by Escape with focus returned to the settings button), `features/preferences/` (store loaded in `main.tsx` before the first render; sets `data-font` and `data-crt` on the root). `App.tsx` becomes a `Device` frame: top bar, scene, display panel; the drag region moves off `<main>`.
- Restyle without behaviour change: containers, stores and `*State.ts` stay; each view keeps its headings, roles, labels and copy, so the existing role/name-based tests hold. Styling moves to `components/` atoms (`PixelButton` with the bevel 9-slice, `Panel`, `Display`, `Marquee`, `FocusRing` as a 2-art-px `mist`/`ink` box shadow) and the feature `.css` files. ~~Long lists (sleeve tracks, history) scroll inside panels with pixel scrollbars.~~ Superseded 2026-10-21: nothing scrolls; lists are paged (see "Amendment: No scrolling").
- `Marquee`: scrolls only when the injected `measure()` reports overflow; 1 art px per step at 20 steps/s, 1.5 s pause at the start of each pass; a pause button; while paused, a small in-palette pause glyph shows at the end of the line (G3 D5); the container carries the full title as its accessible name and the moving copies are `aria-hidden`; reduced motion shows an ellipsis and reveals the full title in an `ink`-on-`mist` panel on focus or hover. A line shown with `clip` gets the same full-text reveal panel on focus or hover (G3 D6). The reveal panel wraps its text: it never inherits the line's `white-space: nowrap` (G3 F9). A question never contains a marquee or a pause key: confirmation copy is static (G3 D4, D5).

### Data flow

```
turntable store --state--> TurntableContainer --props--> SceneView + useMotion(rAF, scheduler)
                                                           |-- spin/frames/transitions (pure)
preferences.json <--> preferences.rs --cmd--> preferencesStore --> root data-font / data-crt
monitor work area --> window.rs: N, zoom 1/scale, size 200N x 300N --> UI reads N = innerWidth/200
design/art/* --art:build--> ui/src/assets/sprites + manifest --> SceneView
```

### Testing

| Layer | What | Approach |
|---|---|---|
| Rust unit | `pick_scale` (1x floor, cap, 125%/150% work areas), preferences defaults/round trip/corrupt file/atomic write, commands and allowlist, config assertions | `cargo test -p elepe`, `tempfile` |
| Scripts | palette check (in-palette, off-palette, semi-transparent), generator determinism (hash), precedence, approval and stale-retouch rules, rotsprite and quantize snap | Vitest under `ui/scripts/art/` with tiny fixture PNGs |
| UI unit | spin ramps, frame selection (clamping, runout, needle up, cued), transitions, marquee steps and pauses, `artScale` | pure Vitest |
| UI components | motion loop driven by a fake scheduler (and Vitest fake timers for the marquee); reduced motion renders final frames with no loop; scene is `aria-hidden` with no focusables; top bar keyboard (Tab, Enter, Space), `aria-pressed` on the pin and `aria-expanded` on the settings button; settings panel opens, closes on Escape and returns focus; CRT on by default and ordered below text; accessible-font toggle; all existing view/container/App tests unchanged | Testing Library + `mockIPC` |
| Gates (user) | G1 mockup of the brief screens at 3x (settles base size and layout); G2 per-sheet retouch and approval; G3 live check | see slice plan |
| Live check | 100/125/150% scaling and a monitor change: screenshots sampled for whole-pixel mapping and the four tones outside covers and text; motion with reduced motion on and off; always-on-top, accessible font and CRT survive a restart; transparency and the opaque build; keyboard-only pass; vocabulary check | manual, recorded in `apply-progress.md` |

### Slice and PR plan (authored lines; history runs 1.5–2x high)

| PR | Content | Estimate | Gate after |
|---|---|---|---|
| 5b-1 | Palette tokens, `layout.json`, art scripts (I/O, draw primitives, check, build, approve, mockup, quantize), first-pass generators for chassis and record, CI step, art README | ~1,300 | G1 mockup |
| 5b-2 | Window: `window.rs`, zoom, config/capability changes, preferences (Rust + store), top bar, fonts, root `--px`, palette base CSS | ~1,350 | — |
| 5b-3 | Remaining geometric generators, `rotsprite`, tonearm master pipeline, `AlbumSidesView.image_url` | ~1,100 | G2 retouch and approval of every sheet |
| 5b-4 | Scene layers, motion models, `useMotion`, transitions, turntable screen, ring radii, derived centre label (palette extraction, seeded archetypes) | ~2,000 (G1 round 1 added ~600; may split 5b-4a scene and motion / 5b-4b label and rings) | — |
| 5b-5 | Device composition, restyle of auth/shelf/sleeve/history/turntable views, sleeve pull-out and back, crate shelf, marquee, CRT, screen states from brief §6 | ~2,500 (G1 round 1 added ~900; plan three PRs: 5b-5a composition and restyle, 5b-5b sleeve back and crate, 5b-5c marquee and CRT) | G3 live check |

Total ~8,200 authored lines after G1 round 1, in five to seven stacked PRs, each green alone; art binaries excluded. 5b-4 and 5b-5 are the likeliest to exceed 1,800 and split at the boundaries named in the table.

### Risks

- Zoom-based device pixels are unverified on WebView2 (exact `set_zoom` behaviour, ClearType, monitor changes); 5b-2 starts with a spike at 125% and 150%. Fallback: fractional `--px`, then canvas for the scene.
- Text antialiasing will produce pixels outside the four tones at glyph edges (Atkinson always, Geist Pixel unless grid-aligned); the palette scenario may need to exclude text regions.
- Unifont's 16-px grid does not divide evenly at odd scales; non-Latin fallback text may be slightly soft at 3x.
- The opaque fallback is chosen at build time (merge config), not detected at runtime.
- ~70 frames of user retouching gate 5b-4; the approval rule blocks integration until done.
- 200×300 is tight for history; the sleeve back removes the track list from the display, but the base size is still open in the brief.
- Palette extraction reads cover pixels in the webview; if the image CDN does not send CORS headers the canvas is tainted and the extraction moves to Rust (see the decisions table).
- The pulled-out sleeve covers the device while open: focus must be trapped inside it and returned to the bay button on close.

### Product decisions (resolved with the user, 2026-10-09)

1. Scale cap: `MAX_SCALE = 4`; the window uses the largest whole multiple from 2 to 4 that fits the work area.
2. The four-tone check covers the art files (sprites) only. Live text and album covers are outside it; the app-shell spec says so.
3. The listening history is reached from the shelf through a "History" key that swaps the collection for the history in the same area, and is not offered while a record is on the platter.
4. The CRT look (opaque palette scanlines) is judged at gate G1 on the assembled mockup, then approved or adjusted. Settled at G1 round 2 (below): V4, on by default.
5. The strobe, moving small dots at up to 10 fps, is motion, not flashing: the three-per-second limit concerns large luminance changes.

### G1 decisions (round 1)

The maintainer reviewed the first mockups (`04-sleeve`, `05-cued`, `06-playing`) on 2026-10-09 and decided:

1. The track list lives on the back of the sleeve. Pressing the sleeve in the bay pulls it out, enlarged over the device, and turns it over to show the sides (A, B, C, D, grouped by disc) with their tracks. Choosing there follows today's rules (unconfirmed when cued or at runout, confirmation mid-side with the needle up), then the sleeve returns to the bay. The motion is fluid and legible; instant under reduced motion; keyboard and screen-reader accessible. The display keeps only the title (marquee), time and notices.
2. The shelf (platter empty, no record loaded) is a crate: one large cover at a time, flipped through like a record-store bin, keyboard operable.
3. The centre label is a derivative of the cover: a printed-style label with crisp edges built from at most 3 colours extracted from the cover (the dominant colour plus one or two that contrast with it, never a rainbow), its style generated deterministically from the album id from a small set of generic archetypes (split, rings, rim, rays (five), stripes (three vertical), quadrants, halftone, band, mono (one colour with a fine darker line, chosen for near-monochrome covers) and lines (lower-half stripes thickening toward the rim), as approved by the maintainer in design/art/mockup/label-archetypes-draft-2.png; no side letter or other text). The sleeve keeps the real cover. Palette wording: covers and cover-derived labels are the only full-colour elements.
4. Spacing: at least 3 to 4 art px of air between any text area and its border, and between top-bar buttons.
5. Record art is minimal: a plain dark disc, a subtle sheen and only the track-gap rings (one ring per track boundary of the side). No dense groove texture. Approach decided above (runtime stacking of the `rings` sheet).
6. Strobe dots are 2 x 2 art px, fewer (36) and more spaced.
7. The sleeve bay grows from 76 to 90 art px; the keys shrink (start/stop 34 x 28, 33 and 45 20 x 20) with 6 px between them and 4 px to the bay. (G3: the 33 and 45 keys are replaced by an engraved "33 1/3" plate, and start/stop becomes the real Drop/Lift key; see "G3 amendments (2026-12-11)".)

### G1 decisions (round 2)

The maintainer reviewed a real-font preview of `06-playing` on 2026-10-09 (rendered outside the repository from `06-playing.png`, `layout.json` and `GeistPixel-Square.woff2` from `geist` 1.7.2, with CRT variants V1 to V5 side by side) and decided:

1. Base window size: 200 x 300 art px, confirmed. `pick_scale` and `layout.json` keep it.
2. Text size (option T-B): Geist Pixel Square is drawn on a 38-unit grid (1000 upem, one font pixel is 76 units), and about half its outline coordinates fall on half-pixel offsets. Making one font pixel equal one art pixel therefore blurs at odd scales (3x). The text is rendered at font-size (1000 / 38) x k device px, where k is the largest integer of at least 1 whose cap height (19k device px) fits the text area: k = max(1, floor(9.5N / 19)) at scale N. Every glyph edge lands on a whole device pixel, so the text is crisp and smaller (cap height 19 device px, about 6 art px, at 3x). The text areas in `layout.json` stay as they are. Atkinson Hyperlegible is sized to the same cap height.
3. CRT look (V4): in the display background, one `ink` scanline on the last device row (y % N == N - 1) of every other art row (art rows with row % 2 == 0, counted within the display). At 1x it is one line every four art rows. Static. Text sits directly on top of the lines, with no plain background behind the text areas; the CRT layer stays below live text. On by default.
4. Settings (option C): a settings (gear) button in the top bar, left of the pin, opens a panel over the display. The panel holds the accessible-font toggle and the CRT toggle, and is where later settings go (for example custom designs). The top bar keeps the pin (always on top), minimize and close. There are no separate font or CRT buttons in the top bar.
5. Wordmark (option W3): live text, all lowercase, "elepé". The product name is written in lowercase wherever the app shows it to users (wordmark, window title). This is a product decision only: code identifiers and existing prose are not renamed.
6. Icon: the three programmatic concepts (record from above, mini turntable, sleeve with record) were rejected. The icon will be made from Higgsfield-generated references, quantized to the four tones with `quantize.mjs`, then retouched by the maintainer.

Still pending for 5.17: the icon.

## Amendment: Tonearm from geometry (G2 round 1)

At gate G2 the maintainer compared the 5.34 output (`06-playing.png`, the arm contact sheets) with the SL-1200MK2 manual parts figure (`design/art/reference/tonearm/sl1200mk2-manual-parts-figure.png`, gitignored) and rejected it: the arm reads too thin, the base is small and empty, the tube is a symmetric S instead of the real shape, and rotsprite drops outline pixels, so the arm loses its contour while it swings. Measured against the figure with the platter as the unit, the pivot position and the pivot-to-stylus length (about 97 art px) already match. The maintainer approved the prototype in `design/art/reference/tonearm/proc-v2/` (gitignored: `preview.png`, `zoom.png`, `proc.mjs`) as the visual reference; the implementation formalises `proc.mjs` and is expected to improve on it. Gate G2 judges the result.

### Decisions

| Topic | Choice | Rejected | Rationale |
|---|---|---|---|
| Arm rendering | Rendered from geometry per pose: for every pixel centre the inverse rotation gives arm coordinates (s along the arm from the pivot, n across it) and a pure `sample(s, n)` returns the part and material. `rotsprite` stays in the toolbox; the arm no longer uses it | Rotating a bitmap master (5.34); rendering the arm live in the UI | A rotation loses outline pixels and thins the arm; geometry gives a clean frame at any angle. Live rendering would bypass the review gate and the DOM sprite scene |
| Outline | A continuous 1 px `ink` outline: every empty pixel 4-adjacent to the arm's union | Outline drawn per part | Contour cannot break at any angle; it is testable as an invariant |
| Shading | Cylinders shaded from a fixed screen light, upper-left and above, L = normalise(−0.55, −0.60, 0.58); normal (e·t, √(1 − t²)) with t the normalised offset across the part; tone `mist` if L·N > 0.66, `sage` if > 0.30, else `shade`. Flat parts are `shade` with a `sage` edge on the side facing the light. `halftone.mjs` runs after rendering | Hand-shaded master | The light stays fixed while the arm turns, as on screen; same four tones and half-tone rule as every sheet |
| Lift cue | Two signals: the cueing lever and the target light. The cast shadow (B2, G3) is the same in every state and grounds the arm instead of signalling the lift. Amended by R2-D12 (2026-12-13): a third signal while the needle is up, the 1 px lifted shadow (R2-D6's contiguous frame) and the headshell end 1 px toward the light, pivot fixed | Shadow alone; a raised (offset) arm; a shadow that changes with the lift (G2 rounds 1 and 2, superseded at G3) | Each signal alone is weak at 1x; the lever and the light change only with the lift state, so together they read as "lifted" without breaking the top-down view |
| Shadow layer | **Separate `arm-shadow` sheet**, drawn below `arm`: one frame per `arm` pose holding the B2 cast shadow in `shade` (G3): the arm's silhouette plus outline shifted by (1, 1) and by (2, 2), united, minus the arm's own pixels, so the shadow touches the arm with no gap. The frame keeps the `arm` anchor and is 2 px wider and taller; the UI draws it with no offset, in `shade` clipped off the platter (Follow-up 2) and again in `ink` clipped to the platter circle: a shadow is one tone darker than what it falls on (G3 5.60e, maintainer 2026-12-12). Amended by R2-D12 (2026-12-13): the sheet also holds one lifted frame per groove pose (R2-D6's, shared by R2-D12), and the `arm` sheet one lifted frame per groove pose | Shadow baked into the arm sheets (the prototype); a solid k = 1 frame plus checker frames offset by (k, k) (G2 round 1); "lifted k = 2 and k = 3" frames with a 1 px gap (G2 round 2 decision 6) | Separate, the arm is retouched once and the shadow is derived from the winning `arm` sheet. The arm layer covers its own shadow, as the prototype's skip rule did |
| Arm sheets | One `arm` sheet with every pose replaces `arm-down` and `arm-up` | Keeping `arm-down` (13) and `arm-up` (14) | With the shadow separate, down and lifted frames would be pixel-identical except for the rest pose |
| Arm base | Its own static `arm-base` sheet over the chassis; the chassis stops drawing the plate, ring and cap there | Drawn into `chassis` | The base is detailed art that will be retouched several times; inside `chassis` every change would make the large chassis approval stale |
| Cueing lever | Its own 2-frame `cue-lever` sheet (down, up) in a new `cueLever` layer | Part of the base or arm sheets | It changes with the lift state, independently of the arm pose |

### Arm parts (arm coordinates, art px; tunable within the tests)

- Counterweight (G2 round 2): a polished cylinder, s −21 to −8, half-width 7.5, 3 px diagonal step cut from each corner. Tones: a `mist` stripe of fixed width (±0.22 of the half-width) where L·N peaks, `sage` where L·N > 0.42, else `shade`. Rear band (s < −18.5) and front ring (s > −10.5) one tone darker, set off from the body by 1 px `ink` grooves at s −18 and s −11.
- Stem: s −8 to −3, half-width 2.2. Pivot cap (G2 round 2): r 3.6; `ink` screw under r 1.3, `mist` ring to r 2.7, `shade` rim outside it, so the cap stands out from the yoke.
- Yoke bracket (G2 round 2): turns with the arm, its axis 62° from the arm's axis toward +n, so on an arm that points down it runs from the upper left to the lower right; 11 px of bar behind the pivot, 4 px in front, half-width 1.8, round ends; a bright cylinder (one tone lighter) shaded across its own axis; the cap lies over it.
- Tube: radius 2.6 from s = 4 to the collar; centre line n(s) = 0.05(s − 6) for s < 44, then 1.9 + 0.05(s − 44) − 0.015(s − 44)² (nearly straight with a slight drift to the right, then one gentle bend toward the record: a "J"; the pieces share value and slope at s = 44). The bend starts at about 59% of the tube, the centre line ends about 11 px off the axis at the collar and meets it at about 41° to the arm axis (G2 round 2 follow-up: the first curve started at 70%, ended 15.7 px off at 57°, which read as exaggerated against the manual).
- Knurled collar: s 70 to 75, radius 3.4, the tone darkened on odd (x + y).
- Headshell: half-length 12, half-width 4.2, angled toward the record from the end of the collar by the tube's own end direction (about 41°) plus a 3° offset angle, so the plate continues the tube with no elbow; three through-holes (r 1.55) in a row along its axis; two `sage` screws at the front; a finger-lift wire on the outer side (the side away from the spindle at every pose), a 2 px thick `shade` capsule from inside the plate at (4, 3.5) to a tip at (7.4, 9.4) in headshell coordinates (along, across), as on the real arm.
- Stylus: on the headshell axis, 0.75 of the half-length from its centre toward the front.

### Poses and frame

The pivot P stays at (168.5, 84) and the spindle centre is (78.5, 132.5). Pose angles are found numerically from the geometry (bisection on the stylus distance to the spindle), so they follow any tuning of the parts:

- 33 groove poses, one per ring radius: groove i puts the stylus at r = 58 − i, i = 0 to 32 (the `rings` band, `RING_MAX` 58 to `RING_MIN` 26 in steps of 1, so groove i matches `rings` frame 32 − i). G3 D2 replaced the 12 equal steps, which put the stylus up to 1.45 px off a ring at a track change. The runout pose at r = 22.
- Rest: the smallest turn away from the record (negative, in 0.5° steps) that keeps every headshell pixel at x ≥ 150, 3 px clear of the platter (about −9.5° with the prototype numbers; −5.5° once the finger lift moved to the outer side, because the wire no longer reaches toward the platter; −7° with the gentler tube curve, whose headshell follows the tube's end direction).
- m swing poses evenly spaced between rest and the lead-in groove, at most 5° apart (m ≈ 7).
- Sheet order (G3): grooves 0 to 32, runout 33, rest 34, swing poses 35 onward from rest toward the record (35, 36, 37 with m = 3; 38 frames). `frames.ts` follows: `GROOVE_POSES = 33`, `RUNOUT_POSE = 33`, `REST_POSE = 34`, `SWING_POSES = [35, 36, 37]`. `arm-shadow` repeats that order, one B2 frame per pose.

The frame is the swept bounds of every pose plus its outline, with the anchor (the pivot pixel) at the same position in every frame and the (x + y) parity of `armPivot`, as in 5.34. These supersede the 5.34 angles (25.46 to 44.83, runout 47.29, rest 0).

### Arm base and cueing lever

`arm-base` (frame = the `armBase` layer): a dark disc of r ≈ 19.5 around P with a `shade` ring; a light inner plate of r ≈ 12.5, lit on the upper left; the arm lock as a silver L-shaped wing on the upper right of the plate; the anti-skating dial on the right of the rim (r ≈ 4, knurled); the lift platform below the arm. `cue-lever` is drawn with real presence (the prototype's lever is too small): at least 2 px thick plus outline, a light knob at the tip, sticking out of the lower-right rim; down lies along the rim, up stands clear of it.

`layout.json` gains `cueLever` (starting value `{x: 179, y: 90, w: 11, h: 16}`) and `targetLight` moves beside the headshell, to the right of it (starting value `{x: 178, y: 178, w: 8, h: 12}`, size unchanged). The rules are authoritative and tested; the starting values are adjusted to satisfy them: the target light keeps at least 2 px from every pixel of the rest and swing poses including outline and the shadow (the B2 shadow since G3); the cue lever keeps at least 1 px from the arm (not its shadow) at the rest pose; both stay inside the chassis and 3 px from the platter and the bay. The chassis draws the target-light well at the new rectangle, so the `chassis` draft changes.

### Look corrections (G2 round 2)

The maintainer compared `tonearm-geometry-composite.png` with the manual figure and the approved prototype and asked for these. They are built and tested (5.34f to 5.34l):

| Defect found | Correction |
|---|---|
| The finger lift was on the record side of the headshell (it points down and to the right on the real arm, away from the record) | Moved to the outer side (+n in headshell coordinates). It is a `shade` capsule 2.1 px thick, about 6.5 px long, from inside the plate at (4, 3.5) to the tip (7.2, 9.2), angled forward. Tests: it lies on the side opposite the spindle at the rest, the lead-in, groove 5 and the runout, and has at least 12 body pixels with a 2 px body at every pose. The rest moved from −9° to −5.5° because the wire no longer reaches toward the platter, so there are 3 swing poses (17 frames) |
| The yoke and the pivot cap read as an X or a clip | The yoke is a bright silver capsule at 62° to the arm (upper left to lower right on an arm that points down), 11 px behind the pivot and 4 px in front, 3.6 px wide, shaded across its own axis (the cylinder offset carries an axis, so the lit side follows the light at every pose). The cap is an ink screw, a mist ring and a shade rim, so it stands out from the bracket. Tests: one 4-connected mechanism, long end to the upper left, round cap with three tones, at every pose |
| The counterweight read as a pale box | Polished cylinder: a mist stripe of fixed width that follows the peak of L·N (so it shows at every pose; fixed thresholds lost it at the rest), sage body, shade dark side, 3 px diagonal cut on each corner, rear band and front ring one tone darker with 1 px ink grooves. Size unchanged (15 x 14 px) |
| The base did not carry the weight of "where the arm meets the deck" | `arm-base`: dark disc r 20 with a 3 px shade ring, light plate r 12 (mist upper left, sage, a shade edge, each step a device-lattice checker), silver L-shaped lock (mist wing with sage side, ink outline) at the upper right of the plate, the anti-skating dial (r 4, mist and sage knurl, ink pointer) on the right of the rim, a 14 x 5 lift platform under the arm and a 4 x 5 arm rest post on the chassis side of the tube at the rest pose (touching the tube's outline, clear of the arm). Readable at 1x and 3x |
| The lever was a 1 px tick | `cue-lever`: a 2.2 px stick with a mist knob (r 2) and a sage hinge on the lower-right rim. Down it lies along the rim (tangent, up and to the right, knob 19.8 px from the pivot); up it stands clear (radial, down and to the right, knob 25.4 px) |
| Broken one pixel shading band on the tube (single sage specks) | `renderArm` ends by repainting every pixel with no neighbour of its own tone with its first non-ink neighbour; test: no orphan sage, shade or mist at any pose |

### Arm motion (requirements for 5b-4, tasks 5.39 to 5.43)

- Swing: any change of resting pose (cued to a groove, needle up to rest after a new choice, runout to rest on flip or eject) is done lifted (lever up, light on) and eases in and out: the angle follows a smoothstep over the sequence and each frame shows the nearest pose, holding a pose when the eased angle has not reached the next one. At most 8 frames at 12 fps. The B2 shadow follows each pose.
- Drop: swing to the groove pose lifted, hold that pose for 3 frames, the lever going down and the light switching off on the last one. Lift: the reverse in place (lever up and light on on the first frame, then the hold). A drop is therefore at most 11 frames (under 1 s). The shadow does not change during a drop or a lift (G3 B2; previously it closed 3 → 2 → 1, then 3 → 2 → 0).
- Playing: the groove pose follows progress (33 poses, see "Poses and frame"). Reduced motion: no sequence, the final tuple of the new state at once.

### Testing (scripts)

Per pose: the tube body is at least 5 px wide plus outline; every empty pixel 4-adjacent to the arm is `ink` (outline continuity); the anchor is identical in every frame; the stylus lies within 0.5 px of its target radius; the rest pose keeps the headshell at x ≥ 150; all frames are in palette and deterministic (hash). `arm-shadow` frames match the `arm` silhouette plus outline, and checker pixels sit on even (x + y) in device coordinates. `validateLayout` checks `cueLever` and the target-light clearance. Mockups 05 to 08 show base, lever, shadow and light.

### Rollout

The arm drafts were never approved, so nothing goes stale in `review.json` except the `chassis` draft (target-light well, plate removed). `arm-master.png` leaves `retouched/` (git history keeps it); `sheets/arm-down.mjs` and `arm-up.mjs` give way to `arm.mjs`, `arm-shadow.mjs`, `arm-base.mjs` and `cue-lever.mjs`. Task 5.34 needs a follow-up task and G2 sub-tasks for the new sheets (sdd-tasks), and 5.39 to 5.43 follow the arm tuple above.

### Risks

- The derived `arm-shadow` depends on the winning `arm` sheet: a retouch of `arm` regenerates the shadow and its approval goes stale (intended, but it is one more approval per arm retouch).
- The B2 shadow touches the outline and adds up to 2 px of `shade` on the lower right of the arm; in `shade` (not `ink`) it is meant to read as a cast shadow rather than a heavier outline; the maintainer chose it from rendered G3 prototypes, and the re-run of G3 checks it live at 1x to 4x.
- ~~On the black record the shadow is invisible (accepted as physically correct), so over the record the lift reads only from the lever and the light.~~ Superseded at G3 5.60e (maintainer, 2026-12-12): a shadow is one tone darker than what it falls on. Over the platter circle the same B2 frame is drawn in `ink` (over the platter rim, `shade` with `mist` dots, it reads as a darker band; over the `ink` record it hides the rings, the sheen and the strobe pixels where it falls), so the shadow is visible there too. The lift still reads from the lever and the light.
- The starting rectangles for `cueLever` and `targetLight` are estimates from the prototype; the clearance tests may move them by a few pixels.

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

## Amendment: Tonearm round 2 and agent retouch (G2 round 2)

The maintainer reviewed mockups 05 to 07 (3x) against the SL-1200MK2 reference and asked for: a slightly longer arm; a headshell end that reads as distinct parts instead of one blob; a simplified arm base that keeps the essence of the real one; and a new gate process in which the agent applies the requested changes. Numbers below are in the arm coordinates of `tonearm.mjs` (s along the arm from the pivot, n across it, art px) unless stated; they are starting values that the tests pin.

### Decisions

1. **Longer arm, +7%.** The pivot-to-stylus length grows from about 93.6 px to about 100.2 px: the tube gains 4 px and the headshell end gains 3 px. Tube from s = 4 to the collar at s 74 (was 70); collar s 74 to 79 (was 70 to 75); `BEND = {from: 47, drift: 0.05, curve: 0.0145}` (was 44, 0.05, 0.015), so the bend still starts at about 61% of the tube, ends about 11.2 px off the axis and meets the collar at about 41.3°. The headshell offset angle stays 3° (phi ≈ 44.3°). `REACH` (112) still holds the farthest pixel (about 101 px with outline). Rejected: scaling every part (the counterweight, base and pivot already match the reference); +10% or more (the rest headshell would crowd the bay).
2. **Pose and layout rules are unchanged; the values are re-measured.** The pivot pixel stays `armPivot` (169, 84); grooves, runout and rest are solved again by the existing bisection and rest search, so all angles, m and the swing poses change; `poseFrame` is re-measured (new size, same anchor rule and parity). `validateLayout` must still pass with the same rules. If a rect fails: `targetLight` keeps x = 178 and takes the smallest y ≥ 178 that passes and keeps its vertical centre within 3 px of the stylus y at rest (expected about y 184); only if no y up to the bay margin passes does it step right 1 px at a time. `cueLever` steps right 1 px at a time, then down, until it passes. The chassis draws the target-light well at the new rect, so the `chassis` draft changes (it is not approved, nothing goes stale).
3. **Thicker tube, plain collar.** Tube radius 3.0 (was 2.6): a 6 px body at every pose. Collar radius 3.8 (was 3.4), a plain cylinder one tone darker than the tube; the knurl (the odd-lattice darkening in `armCanvas`) is retired, because on 5 px it reads as checker noise.
4. **Headshell end in five sections.** `HEADSHELL` is redefined in headshell coordinates (u from the collar end along phi, w across it, +w the outer side); `STYLUS` becomes the needle tip. Each section differs from its neighbour by tone and by width, so the outline steps between them; no seam line is needed.

   | Section (tube to tip) | u | Half-width | Material |
   |---|---|---|---|
   | Connector neck | 0 to 3 | 2.5 | bright cylinder (mist and sage) |
   | Headshell plate | 3 to 15 | 4.4 | flat `shade`, `sage` lit edge; no holes, no screws |
   | Finger lift (outer side) | wire from (11, 3.5) to tip (14.4, 9.4) | 1.05 | flat `shade`, as now |
   | Cartridge body | 15 to 19.5 | 3.4 | flat `sage`, `mist` lit edge |
   | Stylus guard (front of the cartridge) | 19.5 to 22 | 1.9 | flat `shade` |
   | Needle | the pixels at u 23 and 24 on the axis | 1 px | `mist`; u 24 is `STYLUS` |

   At 1x the widths read 9, 7, 4 and 1 px. The needle is placed as pixels, not sampled, so it is exactly 1 px wide at every angle. `HEADSHELL_PARTS` (rest clearance) becomes neck, plate, lift, cartridge, guard and needle. Rejected: keeping the three holes and two screws (at 1x they were the "blob" noise); a cartridge fully hidden under the plate (the real view, but it reads as one shape).
5. **Half-tone only on the counterweight.** `halftoneCanvas(canvas, {only})` gains an optional mask of the pixels it may change; `renderArm` passes the counterweight's pixels only. Tube, collar, headshell and base parts keep solid bands. `closeOrphans` skips the needle pixels (a diagonal 2 px needle would otherwise be repainted).
6. **Shadow: B2, contiguous and constant (superseded at G3, 2026-12-11).** `arm-shadow` has one frame per `arm` pose (35 + m): the silhouette plus outline shifted by (1, 1) and by (2, 2), united, minus the arm's own pixels, in `shade` (Follow-up 2), so the shadow touches the arm with no gap. It is `shade` off the platter and `ink` inside the platter circle (a shadow is one tone darker than what it falls on; G3 5.60e, maintainer 2026-12-12). It is shown in every state, playing and runout included, and does not change during a drop or a lift; the lift reads from the cueing lever and the target light. The arm tuple loses its `shadow` field. The checker frames stay retired. *History:* G2 round 2 had dropped the contact shadow (k = 1, because over the chassis it merged with the `ink` outline into a 2 px edge) and kept "lifted k = 2 / k = 3" frames separated from the arm by 1 px of background, hidden while playing. At G3 the maintainer rejected that: on the chassis the 1 px gap read as a light line between arm and shadow, so the arm looked detached and lifted high even at rest. B2 (swept 1 to 2) was chosen over a 1 to 3 sweep (too lifted), a 1 px contact shadow and a 2 to 3 sweep with a gap; the `shade` tone keeps it from reading as a heavier outline. This replaces "shadow 1", "3 → 2 → 1" and "3 → 2 → 0" in "Arm motion" and the mockup tuples.
7. **Arm base, simplified (same 42 × 42 layer, anchor (21, 21)).** Frame coordinates, C = (21, 21), d = distance from C; every shape solid (no checker, no knurl), each with its own `ink` edge, and at least 1 px of base field between any two shapes:
   - base: disc d ≤ 20, `shade` field, 1 px `ink` outline;
   - height-adjust ring: 7.5 < d ≤ 11.5, `ink` at both edges, `sage` between, `mist` on the upper-left arc facing the light;
   - pivot housing: d ≤ 7.5, three solid bands by (x − 21 + y − 21)/√2: `mist` ≤ −2.5, `sage` ≤ 2.5, `shade` beyond (the arm's yoke and cap lie on it);
   - anti-skating dial: centre C + (16, −2), body r 2.5 (`mist` upper-left half, `sage` lower-right), `ink` pointer pixel at the centre, `ink` outline that joins the base outline at the rim;
   - lift platform and arm rest post: placed from the rest pose (rest-pose arm coordinates, so they follow the new angle): platform s 13 to 16, n from tube centre − 6.5 to + 3.5 (`sage`, `mist` lit edge); post with its lock clip on the chassis side, s 14 to 19, n tube centre + 4.5 to + 8 (`sage`, `mist` cap at the far end, an `ink` notch facing the tube).
   The upper-right L-shaped lock wing and the checkered plate are removed (the overlap the maintainer saw at 1x). Rejected: a larger layer (it would touch the platter and the cue lever, and every layout rule would move).
8. **Gate G2 process: the agent retouches, the maintainer decides.** The maintainer no longer retouches by hand. The agent applies the changes the maintainer describes: multi-frame geometric sheets (`arm`, `arm-shadow`, `rings`, `strobe`, and so on) only through their generator; static sheets either through their generator or as a pixel retouch PNG written to `design/art/retouched/<sheet>.png` with the art toolbox (`png.mjs`, palette snap), subject to the same size, palette and stale-retouch checks. The agent then runs `art:mockup` and shows the mockups. `pnpm -C ui art:approve <sheet>` runs only on the maintainer's explicit instruction for that sheet; never on the agent's initiative. This supersedes "Only the user runs `pnpm -C ui art:approve <sheet>`" in the "Review gate" row and steps 2 and 4 of the retouch loop in "Amendment: Retro Window". Wording to change: README ("Only the user runs it", "Only the user runs `art:approve icon`", retouch loop steps 2 and 4) and task 5.36 ("Only the user runs `art:approve`") become "runs only on the maintainer's explicit instruction"; 5.36 is no longer a USER retouch task but a maintainer review and approval gate.

### Tests that change

| File | Change |
|---|---|
| `tonearm.geometry.test.ts` | length 100.2 ± 0.5; tube body ≥ 6 px (was 5); new `HEADSHELL` shape; per pose: sections in order with distinct tones, widths plate > body > guard > needle, needle exactly 2 px and never 2 px thick; lift tests on the new u; no knurl |
| `halftone.test.ts` | the `only` mask leaves every other pixel unchanged |
| `sheets/arm.test.ts` | frame size, pose count and hash re-pinned; rendered pixels outside the counterweight equal the pre-half-tone pixels |
| `sheets/arm-shadow.test.ts` | (G3) one B2 frame per pose; each frame equals the union of the silhouette plus outline shifted by (1, 1) and (2, 2), minus the arm; every shadow pixel is `shade`; the shadow is 4-connected to the arm's outline (no gap) |
| `sheets/arm-base.test.ts` | the shapes above, solid (no 2 × 2 checker), 1 px separation, post and platform clear of the rest arm, anchor (21, 21), hash |
| `layout.test.ts` | re-measured rects pass; the light-centre rule |
| `mockup.test.ts` | the tuple `{pose, lever, light}` with the B2 shadow of the pose (G3) |
| `sheets/chassis.test.ts`, `sheets/cue-lever.test.ts` | re-pinned only if their rects move |

### Task stubs (for sdd-tasks)

- 5.34m Tonearm geometry: longer and thicker tube, plain collar, five-section headshell and needle (decisions 1, 3, 4).
- 5.34n Half-tone mask on the counterweight; orphan closing skips the needle (decision 5).
- 5.34o `arm-shadow` lifted-2/lifted-3 with the 1 px gap; mockup tuple with shadow 0, 2, 3 (decision 6 as built at G2; replaced by B2 at G3, slice 5i-3).
- 5.34p `arm-base` redesign (decision 7).
- 5.34q Re-measure and re-pin: poses, frame, `targetLight`/`cueLever`, chassis well, regenerated PNGs, `art:check` green (decision 2).
- 5.34r Agent-retouch process: README and task 5.36 wording (decision 8); README tonearm paragraph (no holes, screws or knurl; half-tone on the counterweight; separated shadow).
- 5.34s Show mockups 05 to 08 to the maintainer for G2 round 3; apply described changes; approve only on instruction.

Risks: 5.39 to 5.43 (5b-4) must use the shadow rule in force (B2 since G3); the longer arm may push `targetLight` toward the bay margin; a 1 px needle over the black record shows only as `mist`, by design.

### Follow-up (G2 round 2 review): the head reads as separate sections

The orchestrator's look at 05-cued and 06-playing found that the plate and the cartridge merged into one dark block, the finger lift read as a stubby leg and the head nearly vanished over the dark record. The head end keeps its five-section design and gains two ink seams; only tones and proportions change (`tonearm.mjs`):

- Sections in `u` (hw = half-width): neck 0 to 3 (hw 2.5, bright cylinder), plate 3 to 12 (hw 4.2, flat shade, lit sage edge), seam 12 to 13 (ink, hw 4.2), cartridge 13 to 18.5 (5.5 long, hw 2.8, flat **sage with a lit mist edge**, so it is lighter than the plate), seam 18.5 to 19.5 (ink, hw 2.8), guard 19.5 to 22.5 (hw 1.5, flat shade), needle at u 23 and 24 (mist, 1 px wide; the tip stays at u 24 so the arm is as long as before). The plate shrinks from 12 to 9 px so the head is not one slab. The seams are the part `seam`: 1 px of ink inside the outline, between plate and cartridge and between cartridge and guard, so the sections separate even where two tones are close.
- Finger lift: a slim lever, a 1 px core (half-width 0.62) in mist with the arm's ink outline, from (10, 3.6) to (13.3, 7.3) in headshell coordinates: it leaves the plate's outer side near the front and points forward and out, about 48 degrees from the axis, about 5 px long, clear of the cartridge. It replaces the 2.1 px shade wire.
- Over the record: the neck (bright) and the cartridge (sage, mist edge) and the mist lever and needle are the light parts; the outline is never drawn over them (it is only added on empty pixels), so on ink they keep their tones and the head silhouette reads.
- `HEADSHELL_PARTS` gains `seam`. The needle, the `HEADSHELL` angle, `STYLUS` and the poses are unchanged; the `arm` and `arm-shadow` hashes are re-pinned (forced).

### Follow-up 2 (G2 round 2 review, maintainer prototype): a slim arm, a shade shadow clipped off the platter

The maintainer rejected the arm of the first follow-up as too thick and not reading as an arm (reference: the Technics SL-1200MK2 manual figure). The orchestrator built a prototype and the maintainer approved it; this note records the approved numbers (`tonearm.mjs`) and supersedes the matching numbers above and in the Tonearm round 2 decisions (the tube radius, the collar, the section sizes, the 100.2 px length and the "tube at least 6 px" rule).

- Slim parts: tube radius 1.3 (was 3.0), collar radius 2.1 (was 3.8), yoke `{back 9, front 4, halfWidth 1.4}`, cap `{radius 3.0, ring 2.2, screw 1.0}`, stem half-width 1.6, counterweight half-width 7 (round 3 and the bands unchanged), neck `{0, 2, 1.6}`.
- Head sections in `u`: plate 2 to 15 (hw 3.2, flat shade, lit sage edge) with three 1 px ink holes on the axis at u 5, 8 and 11 (a new part, `hole`, drawn as a 1.5 px square so it is 1 to 3 pixels at any angle); seam 15 to 16 (ink, hw 3.2); cartridge 16 to 19 (hw 2.1, sage, mist edge); seam 19 to 20 (ink, hw 2.1); guard 20 to 21.5 (hw 1.1, flat shade); needle at u 22 and 23 (the tip moves from u 24 to 23). Finger lift: start (9, 3.2), tip (12.5, 9), half-width 0.62 (about 59 degrees from the axis, about 7 px long).
- Consequences, all forced and re-pinned: the pivot-to-stylus length is 99.3 px (was 100.2); the poses are grooves 12.97 to 31.62, runout 33.93, rest -5 (unchanged), swing -0.51, 3.98, 8.48 (still m = 3, 17 frames; 38 frames since G3, with 33 grooves between the same end angles); `poseFrame` is 94 x 121 with the anchor at (77, 22); the stylus y at rest is 181.48, so the light centre rule (within 3 px) holds with `targetLight` still `{178, 178, 8, 12}` and `cueLever` unchanged (`layout.json`, `chassis` and the chassis PNG do not change). Tests: the tube is checked as 2 to 4 px across a 1 px slab (the old "at least 6 px" rule is retired), the cap screw is a single ink pixel in a mist ring, and the light check on the slim tube skips the vertical pose.
- Shadow tone: the `arm-shadow` frames are drawn in `shade`, not `ink`, so the shadow is softer than the arm's ink outline (on the chassis; inside the platter circle the same frame is drawn in `ink`, G3 5.60e). (The 1 px gap kept here was removed at G3: the shadow is now B2, see decision 6.)
- Shadow clip (G3 5.60e, maintainer 2026-12-12: this was "the shadow falls on the chassis only, never on the platter or the record"; it now falls on both, one tone darker than what it falls on, so the `shade` frame is clipped off the platter circle and the same frame is drawn in `ink` inside it). The mockup (`mockup.mjs`) clips it with `platterCircle(layout)` (centre and radius from the `platter` rect: centre (x + w/2, y + h/2), radius w/2) and `onPlatter(circle, x, y)` (an art pixel is on the platter when its centre is inside the circle or on its edge); `blitFrame` leaves those pixels out of the `shade` pass for `arm-shadow` and draws only those pixels, in the `ink` tone, in a second pass.
- **Requirement for the scene (5b-4, task 5.42, amended at G3 5.60e):** the `shade` shadow layer is clipped to outside the platter circle derived from the `platter` rect of `layout.json` (for example a CSS `clip-path` with the circle cut out), so the `shade` shadow shows on the chassis only. A second shadow layer right after it is clipped to the circle itself (the complement: the same pixel rows without the outer rectangle) and paints the `ink` tone through the same `arm-shadow` frame used as a CSS `mask-image` (same frame position and size as the background of the first layer, so no second sheet and the 19-sheet count holds). Both sit above the rings, the sheen, the strobe and the label and below the arm. The same circle as `platterCircle` is the source of truth; no change to the sheet is needed.
- Pivot centre: the yoke and cap were looked at at 1x and 3x for a simplification (the yoke as one flat tone instead of a shaded bar); the change was not clearly cleaner (the busy look is mostly the `arm-base` rings behind it), so the approved look is kept.
- README (task 5.34r) must describe this: a slim tube, three small holes in the plate, no screws or knurl, a shade shadow clipped off the platter, frame 94 x 121.

## Amendment: Volume fader and lower-left block (G2 round 2)

Covers `turntable-playback` "Volume control" and the proposal's volume bullet. The maintainer approved the look from mockups: the lower-left block is the fader row above the three keys, both inside the bay's vertical span (y 205 to 294), with more air under the platter (bottom y 201). Values are 1x art px.

### Geometry (`layout.json`)

| Layer | Rect | Note |
|---|---|---|
| `volume` (new) | {x 10, y 238, w 86, h 15} | the whole fader: glyphs, scale, slot and the cap at both ends (x 10..95, y 238..252) |
| `volumeSlot` (new) | {x 19, y 244, w 63, h 3} | the `ink` channel; the cap's travel |
| `keyStartStop` | {x 10, y 256, w 34, h 28} | was y 252; the real Drop/Lift key since G3 D1 |
| `speedPlate` (G3, replaces `key33`, `key45`) | {x 50, y 262, w 46, h 16} | engraved "33 1/3" plate drawn in `chassis`: `ink` outline, `shade` face, `mist` lip on the lower and right inner edges, `mist` 3 × 5 digits centred, the slash retouched. `key33`/`key45` were {x 50 / 76, y 260, w 20, h 20} |

Checks: `volume` to `keyStartStop` 3 px, to the bay 4 px, to the platter 37 px. `validateLayout` adds `volume` and `volumeSlot` to `REQUIRED_LAYERS`, `volume` to `BAY_CLEAR_OF`, the key spacing rule between `volume` and each key (`MIN_AIR`), `volumeSlot` inside `volume`, and the cap clearance rule below. No ±1 px adjustment is needed with these values.

Drawn inside `volume` (all in `chassis`): shade rim 1 px round the channel (x 18..82, y 243..247); `mist` lower lip (x 18..82, y 248); 11 `ink` ticks at x = 19 + round(6.2 i), i = 0..10 (19, 25, 31, 38, 44, 50, 56, 62, 69, 75, 81), bottom row y 241, 3 px tall (y 239) at i = 0, 5, 10, else 2 px (y 240); glyphs in `glyphs.mjs`, `ink`, rows y 242..248 (centred on the channel row 245): `SPEAKER_QUIET` at x 10 and `SPEAKER_LOUD` right-aligned at x 87:

```
SPEAKER_QUIET  "...#" "..##" "####" "####" "####" "..##" "...#"
SPEAKER_LOUD   "...#...#." "..##....#" "####.#..#" "####.#..#" "####.#..#" "..##....#" "...#...#."
```

**Value to pixels.** v = clamp(round(percent), 0, 100); cap centre column cx(v) = slot.x + round(v · (slot.w − 1) / 100), so 0 is x 19 and 100 is x 81 (the slot ends); cap left = cx − 4, top = 239 (centre row 245). Same rounding as the ticks, so v = 10 i sits exactly on tick i. Pointer inverse: v = clamp(round((x − slot.x) · 100 / (slot.w − 1)), 0, 100). At both ends the cap keeps 1 px from the glyphs (x 14 and 86 stay clear) and stays inside `volume`: the clearance rule `validateLayout` checks.

### Decisions

| Topic | Choice | Rejected | Rationale |
|---|---|---|---|
| Art split | Slot, rim, lip, scale and glyphs in `chassis` (static); cap in a new `fader-cap` sheet, 9 × 13, anchor (4, 6), 2 frames: idle, held (ribs moved one row, shown while dragging). No disabled frame: when disabled the cap is hidden | Cap in `chassis`; one frame per value | The cap moves; a small sheet retouches alone without staling the large chassis (same reason as `arm-base`); hiding the cap honours "no made-up value". 19 sheets; 5.37 lists `fader-cap` |
| Cap art | `ink` outline, `shade` body, `sage` ribs on rows 2, 4, …, 10 (columns 1..7), `mist` centre column 4 rows 1..11 marking the value | Panel, label, number | Approved mockup: SL-1200 pitch-fader look; the value is read from the scale |
| Route | `volume_set` / `volume_get` commands call `PlaybackPort` directly through a `VolumeService` sharing the driver's `Arc<dyn PlaybackPort>`; never a turntable `Command` | A `SetVolume` command in the state machine | Volume is not a transition: no `InvalidTransition`, no clock effect, no confirmation, so "Volume is not a skip" holds by construction |
| Reading | `PlaybackSnapshot` gains `volume: DeviceVolume { Unsupported, Percent(u8) }` (from `device.supports_volume`, `device.volume_percent`; a missing percent is `Unsupported`). The driver copies it into `TurntableView`; `TurntableSnapshot.volume: VolumeView` (`noDevice` / `unsupported` / `level{percent}`). With no record the driver does not poll, so the UI calls `volume_get` on deck mount and on window focus, only while logged in: logged out, the UI never calls `volume_get`, the fader is disabled with no display message (G3 g) | A separate volume poller | One poll serves both; no new background traffic |
| Throttle | Latest-wins: at most one request in flight and at most one per 250 ms; values in between coalesce; on release the final value is always sent | 150 ms; debounce only | Requests are `Interactive`; the bucket refills 2/s with capacity 10, so 250 ms keeps a 2 s drag (~8 tokens) inside capacity and leaves play/pause tokens; debounce feels dead while dragging |
| UI state | `volumeStore`: `confirmed` (last backend value) and `pending` (local input). Shown = `pending ?? confirmed`; polls update `confirmed` and move the cap only when nothing is pending; failure clears `pending` (rollback) | Optimistic store | The "no optimistic playback state" rule holds: pending is input state, discarded on failure |
| Errors | The adapter maps a 403 whose reason is `VOLUME_CONTROL_DISALLOW` (shape UNVERIFIED, pinned by fixture) to new `PortErrorKind::Unsupported`. `volume_set` maps errors through `Fault::from_kind` to the `FaultCode` set (plus `VOLUME_UNSUPPORTED`), and the UI shows them with `describeFault` in a `role="status"` notice; `Unsupported` disables the fader | A volume-only error table | One mapping and one copy for device faults ("Device and error handling") |

**Slider.** One `div role="slider"`, `aria-label="Volume"`, `aria-valuemin` 0, `aria-valuemax` 100, `aria-valuenow`, focusable, `FocusRing` round `volume`. Keys: Right/Up +5, Left/Down −5, Page Up/Down ±10, Home 0, End 100, through the same throttle. Pointer: down on the slot or cap jumps then drags (pointer capture). Disabled (`noDevice`, `unsupported`, logged out): `aria-disabled="true"`, no `aria-valuenow`, `aria-valuetext` "No device available", "This device cannot change volume" or "Log in to control the volume" (G3 g), cap hidden, keys ignored, still focusable, except while a modal is open (settings, or the sleeve while it is out: then `inert`, G3 F1; maintainer decision 2026-12-11). A first `volume_get` that fails with any error leaves the "Checking the volume" state and shows the failure through the display rows, never a stuck checking state (G3 F11).

### Interfaces

```rust
async fn set_volume(&self, percent: u8) -> PortResult<()>; // PlaybackPort; Spotify: PUT me/player/volume?volume_percent=N, Interactive
```
Commands `volume_get() -> VolumeView`, `volume_set{percent: u8} -> VolumeView` (percent > 100 is clamped in Rust); ts-rs `VolumeView`; capability and allowlist gain both.

### Tests

| File | Change |
|---|---|
| `layout.test.ts` | new rects pass; `volume` missing, too close to a key or the bay, slot outside, cap clearance at 0 and 100 each fail |
| `sheets/chassis.test.ts` | slot, lip, 11 ticks at the listed x and heights, glyph pixels; key wells at the new y; hash re-pinned |
| `sheets/fader-cap.test.ts` (new) | 9 × 13, 2 frames, tones by row, centre column `mist`, palette, hash |
| `sheets/keys.test.ts`, `mockup.test.ts` | re-pinned if they read positions; mockups show the fader at 40 |
| core `testing` | `FakePlayback` records `SetVolume(u8)` and can fail it; `SimPlayer` and `examples/side.rs` implement it; snapshot literals gain `volume` |
| `elepe-spotify/tests/playback.rs` | wiremock: query `volume_percent`, 204 ok, 404 no device, 403 disallow → `Unsupported`; `snapshot_from` reads both device fields |
| shell | `volume_set` / `volume_get` map views and errors; the driver never sees a volume call; `TurntableSnapshot.volume` from a poll |
| UI | `fader.ts` (cx, inverse, clamp), throttle with fake timers (≤ 1 per 250 ms, final value sent), store rollback and poll merge, `FaderView` spec scenarios (drag, external change, keyboard, unsupported, no device, failure, not a skip) |

### Task stubs (for sdd-tasks)

- 5.34t `layout.json` volume rects and key moves; `validateLayout` rules (blocks G2).
- 5.34u `chassis`: slot, lip, scale, speaker glyphs in `glyphs.mjs`; key wells follow (blocks G2).
- 5.34v `fader-cap` sheet, registered in `sheets/index.mjs`; 5.37 lists 19 sheets (blocks G2).
- 5.34w Mockups 05 to 08 with the fader at 40, shown at G2 round 3 with 5.34s (blocks G2).
- 5.43a Core: `set_volume`, `DeviceVolume`, `PortErrorKind::Unsupported`, fakes (5b-4; not G2).
- 5.43b Spotify adapter and fixtures (5b-4; not G2).
- 5.43c Shell: `VolumeService`, commands, capability, `TurntableSnapshot.volume`, error mapping (5b-4; not G2).
- 5.48a UI: `fader.ts`, throttle, `volumeStore`, `FaderView` with sprites, scenario tests (5b-5a; not G2).

**As built (5b-3d-2).** The cap follows the maintainer-approved sketch (`volume-v5`): the `mist` line is horizontal (row 6, columns 1 to 7, in place of the rib on that row) and the `sage` ribs are on rows 2, 4, 8 and 10; the held frame moves them to rows 3, 5, 9 and 11. This replaces "mist centre column 4 rows 1..11" and "ribs on rows 2, 4, ..., 10" above. The cap's centre column (4) still marks the value. All geometry numbers are as designed (the sketch's slot was 2 px longer; the designed slot keeps the cap 1 px from the speakers at both ends). The size and anchor of the cap are the `CAP` constant in `layout.mjs`, shared by the sheet and the cap clearance rule; there is no `faderCap` layout layer.

Risks: the 403 reason shape is unverified (fixture pinned, live check at G3); a long drag can still meet the limiter (coalescing bounds the queue to one); the volume shown with no record refreshes only on mount and focus.

## Amendment: No scrolling (maintainer decision 2026-10-21)

Covers app-shell "No scrolling", "Settings panel", "Crate shelf" ("Everything visible at once"), "Listening history access", listening-history "History paging" and the volume notice clause of turntable-playback "Volume control". Supersedes "Long lists scroll inside panels with pixel scrollbars" (Window, top bar and existing screens) and the pixel scrollbars of 5.45/5.46. The `bevel` sheet keeps its third (scroll) frame unused; no art change.

### Fit model

Every box is filled with rows whose heights are whole art px, computed by one pure module, so a page size is arithmetic over `layout.json`, never a DOM measurement.

| Quantity (art px) | Rule | 2x / 3x / 4x, pixel face | same, accessible face |
|---|---|---|---|
| Line `L` | ceil(font size in device px / N), font size from `textSize` (T-B, unchanged) | 14 / 9 / 14 | 15 / 10 / 15 |
| Key `K` | L + 4 (1 px border and 1 px padding, top and bottom, as `.pixel-button` today) | 18 / 13 / 18 | 19 / 14 / 19 |
| Entry `E` | L + 2 (1 px air, 1 px `ink` rule) | 16 / 11 / 16 | 17 / 12 / 17 |
| Gap `G` | 2 | | |

`trackTextSize` also sets `--text-line-pixel` and `--text-line-accessible` (unitless); `base.css` sets `line-height: calc(var(--text-line-…) * var(--px))` by `data-font`. Text kinds: a **line** (titles, entries, notices, key labels) is one row, `white-space: nowrap`, shown through `FitLine`; a **block** (auth and empty-state copy only) wraps, and its line count is computed by `wrapLines(text, boxW, metrics)` from per-face advance tables (Basic Latin and Latin-1, in font units) pinned in `textMetrics.ts`; other characters count as one em (Unifont upper bound). Widths of key labels use the same tables. Panel inner box: `sleeveBack` 180 × 170 minus border and padding = 172 × 162 (G3 F1: the rect was 180 × 184, ending at art y 247 inside the fader row; it now ends at y 233, so `layout.json` sleeveBack becomes {x 10, y 64, w 180, h 170}, and `validateLayout` requires every panel rect to end at y ≤ 234, at least 3 art px above `volume`).

### Inventory and fixes

| Surface | Today | Fix |
|---|---|---|
| `.panel` (`atoms.css` 58-59) | `overflow-y: auto` | `overflow: hidden`; every view in it is paged or budgeted |
| `.display__body` (75) | `overflow-y: auto` | `overflow: hidden`; the display holds exactly two rows (below) |
| Pixel scrollbar rules (94-109) | scrollbar styles | deleted; `Panel` doc comment and the `atoms.css.test.ts` scroll case are inverted |
| `html`, `body`, `#root` | document can scroll | `overflow: hidden; overscroll-behavior: none` in `base.css` |
| Display text (`TurntableView`) | heading, record, fault (2 paragraphs), notice, body, "Now playing"/"Next" | The rows sit at the `layout.json` text areas (`title` y 24, `line` y 38, `progress` y 51), never at offsets of their own (G3 F8). `displayRows()` picks both rows. While a turntable fault or a volume failure shows (G3 e): row 1 says what happened ("No device found"), row 2 what to do ("Open Spotify on a device"), both static lines, every fault copy fitting at 2x to 4x in both faces; the title returns when the fault clears. Otherwise row 1 (`title` area): track title while playing, else album title and artists, `FitLine` always-mode marquee; with no record, the heading text; row 2 (`line` area): the first of notice, phase line (heading text and time). The `h2` stays the focus target and becomes `sr-only` when a message takes the rows. "Next" is dropped from the display (the sleeve back marks the current track). The progress element uses palette tones only: the track in a dark tone, the fill in a light tone, whole art px height and edges; a test pins that it paints no colour outside the four tones (G3 f) |
| Actions strip (86 × 31) | two stacked text keys, the longer wraps | One row of keys, `K` tall. Drop, Resume and Lift are no longer strip keys: the drawn start/stop key on the chassis is the real Drop/Lift key (a `button` outside the `aria-hidden` scene at `keyStartStop`, `keys` idle and pressed frames, the current copy as its accessible name), and the floating play/pause icon key is removed (G3 D1). The strip keeps the back icon key (Put back in the sleeve, `aria-label` with the current copy), "Flip" and "Try again" as text (they fit 84 px at 2x by the width table). The Flip key's visible label stays "Flip"; its accessible name is "Flip: turn the record over", starting with the visible label (G3 d) |
| Fader notice (`fader.css` 15-17) | scrolls in the strip | Moves to the display rows: `FaderContainer` exposes the volume fault, `TurntableContainer` passes it to `TurntableView` as `volumeFault`; `displayRows()` shows it as what happened (row 1) and what to do (row 2), G3 e |
| Session block (`AuthView` in the panel) | heading, body, Log out above the shelf | Connected: shown only in the Settings panel. Other states (connect, waiting, denied, missing client ID, error) stay in the shelf panel as a gate in place of the shelf, budgeted as block text; the missing-client-ID copy is shortened to fit at 2x accessible |
| Crate (`CrateView`, `.crate__cover` 60 px) | session, heading, History key, announce, cover, wrapping keys | See "Shelf layout" |
| Shelf sleeve (`SleeveView`) | all sides and tracks under the crate | Replaces the crate while open (the crate stays mounted, hidden); title and artists as lines, sides as groups paged with `Pager`; two key rows: "Put on the turntable", "Close sleeve" |
| Sleeve back (`SleeveBack`) | chooser, track list, confirm, Close | Variant C (G3 P4, direction of mockup `04b-sleeve-back.png`): a `mist` paper card 180 × 168 at (10, 64), 1 px `ink` border and a 2 px hard `ink` shadow to the right and below (rows to y 233); a 3 px band along the top in the three label colours; text in `ink`, artist and times in `shade` (12.43:1 and 5.80:1 on `mist`); a header with a 28 px label disc (the derived label, 1 px `ink` rim), then title and artist. One side at a time (G3 D7, no-scroll rule): "Choose a side" heading `sr-only`; side keys show the letter only (`aria-label` keeps "Side A 21:34"), up to two rows, beyond that the sides are paged; track heading `L`; tracks as entries, paged; bottom region, reserved at `2L + 2G + K`: `Pager` and Close, or while a question is asked the confirm group, so asking never moves the list. The confirm group is two static rows and then Confirm and Cancel, with no marquee and no pause key (G3 D4): "Put side B on the platter?" / "You lose your place on side A." The header rows reduce the track capacity; the bounds test pins the tracks per page at 2x to 4x in both faces |
| History (`history.css`) | list scrolls | Paged (below) |
| Settings panel (5.49) | planned over the 180 × 40 display | New `settings` rect {x 10, y 20, w 180, h 214} (display top to `sleeveBack` bottom, art y 233; was h 228, G3 F1) over display and platter: heading, two toggles, account line, Log out |

### Shelf layout

Rows, top to bottom: announce line (`L`), cover (square `C`, centred), keys row 1 (`<`, `>` with names "Previous album", "Next album", and the App-owned "History" key passed in as a `keys` node), keys row 2 ("Put on the turntable"), status line (`L`, reserved even when empty so the cover never jumps; refreshing, stale or the problem, whose "Try again" joins row 1). The "Your shelf" heading becomes `sr-only`. `C = min(172, 162 − 2L − 2K − 4G) = 146 − 4L`: 90 / 110 / 90 (pixel), 86 / 106 / 86 (accessible) at 2x / 3x / 4x, against 60 before this amendment (G3 F1 lowered the inner height from 176 to 162; it was 104 / 124 / 104 and 100 / 120 / 100). Moving the session block out frees about 60 art px at 2x pixel (heading, two body lines, Log out, 3 px margin); hiding the shelf heading frees 14 more.

### History paging

- `capacity = 162 − K − L − K − 3G` (Back key, heading, pager row; 162 since G3 F1, was 176), minus `L + G` for a problem line and `K + G` more when it is retryable.
- `paginate(groups, capacity, {heading: L, row: E})` flattens "Heard in full" then "Recently played": greedy, a page opens with the heading of the group its first entry belongs to (repeated across pages), a heading never ends a page, at least one entry per page. Five entries per page at 2x, ten at 3x (six and eleven before G3 F1).
- Entry: one line, title and artists in a focus-mode `FitLine`, the time right-aligned and never shrunk.
- `Pager`: keys `<` and `>` named "Previous page" and "Next page", `aria-disabled` at the ends (focus is kept, as in the crate), Page Up and Page Down inside the history region; "Page N of M" in an `aria-live="polite"` `aria-atomic` paragraph (announced on change only). Empty, loading and unavailable states render no pager.
- State: the page index is local UI state in `HistoryView` (as `CrateView` keeps its index); metrics come from a `TextMetricsContext` that `App` provides from the art scale and the font preference, so views stay presentational and tests inject a fixed value (default: 3x pixel). Reset: new data (a different list of entry keys) returns to page 1; a capacity change (scale or font) moves to the page holding the first entry previously shown; swapping to the shelf and back keeps the page.

### Decisions

| Topic | Option | Tradeoff | Decision |
|---|---|---|---|
| Page size | measure the DOM (`ResizeObserver`) | jsdom has no layout; scale/font races | pure metrics over `layout.json` |
| Text width | `measure()` everywhere | not testable without a browser | lines use `FitLine` with injected `measure()` (as the Marquee design); only app copy and key labels use pinned advance tables |
| Advance tables | parse fonts at runtime | ships a font parser | `ui/scripts/text-metrics.mjs` (dev dependency `fontkit`) writes `textMetrics.ts`; a test regenerates and compares, like `tokens:check` |
| Strip keys | shorter text labels | two keys do not fit 84 px at 2x | icon keys from the existing sheet, names unchanged; since G3 D1 the transport (Drop, Resume, Lift) is the chassis start/stop key, so the strip keeps only the back icon key, Flip and Try again |
| Session in Settings | duplicate store | two sessions can disagree | `App` creates one `AuthStore` and passes it to `AuthContainer` and `TopBarContainer` (the existing `store` prop pattern) |
| Account name | omit | the spec requires it | `AuthSnapshot::LoggedIn { account: Option<String> }` from `GET /me` `display_name` (falls back to the id), fetched once after login or the first status, cached in memory; `None` shows "Spotify account". Scope need UNVERIFIED (expected none), pinned by fixture |

### Interfaces

```ts
// features/window/textMetrics.ts
type Face = "pixel" | "accessible";
interface TextMetrics { line: number; key: number; entry: number; gap: number; width(text: string): number }
function textMetrics(scale: number, face: Face): TextMetrics;
function wrapLines(text: string, boxWidth: number, m: TextMetrics): number;
// components/paging.ts
function paginate<T>(groups: { key: string; items: T[] }[], capacity: number,
  rows: { heading: number; row: number }): { key: string; items: T[] }[][];
// components/Pager.tsx, components/FitLine.tsx (Marquee with mode "always" | "focus")
```

### Tests

- `noScroll.css.test.ts` (node, walks `ui/src` like `scaling.css.test.ts`): no `overflow`, `overflow-x` or `overflow-y` of `auto`, `scroll` or `overlay`; no `::-webkit-scrollbar` or `scrollbar-` declaration; `html`/`body` hidden.
- `textMetrics.test.ts`: the table above for N = 1..4 and both faces; the tables match a regeneration from the shipped fonts.
- `bounds.test.ts` (pure): for N = 2..4, both faces, fixtures with 200 albums, 50 history entries, a 24-track side, 12 sides, every auth and fault copy: each view's row budget fits its `layout.json` box, every block's `wrapLines` fits, every key row fits 172 or 84 px.
- Component tests bind views to the model: a history page renders exactly `paginate` entries; pager names, `aria-disabled`, "Page 2 of 3" announced; empty state has no pager; reset rules; the display has two rows; a turntable fault or a volume failure takes both rows (what happened, what to do; G3 e); Log out is in the Settings panel only and works with one Enter.
- `atoms.css.test.ts` scroll case inverted; a CSS pin that line height and key padding and border equal the metrics constants.

### Tasks and order (authored lines)

| Suggested task | Content | Lines |
|---|---|---|
| 5.52, 5.53 | `Marquee` plus `FitLine` focus mode | ~600 |
| 5.52a | text metrics, line-height variables, advance tables and script | ~350 |
| 5.52b | `paginate`, `Pager`, `TextMetricsContext` | ~250 |
| 5.52c | history paging | ~350 |
| 5.54 | CRT (unchanged) | ~200 |
| 5.48 + 5.52d | display rows, `displayLine`, strip icon keys, volume notice move, screen states | ~450 |
| 5.52e | crate layout, shelf sleeve and sleeve back paging, auth gate copy | ~450 |
| 5.49 + 5.52f | Settings rect and panel with the session block, shared `AuthStore`; account name (Spotify `me`, `AuthService` cache, `AuthSnapshot`, fixtures) | ~600 |
| 5.52g | scroll CSS removal, `noScroll` and `bounds` tests | ~300 |

PR 5b-5c: 5.52 to 5.52c and 5.54 (~1,750). PR 5b-5d: 5.48 + 5.52d, 5.52e, 5.49 + 5.52f, 5.52g (~1,800); if the 5.51-style checkpoint passes 1,700, 5.49 + 5.52f becomes 5b-5e. The scroll rules are removed last (5.52g) so no list is clipped in between; each PR is green alone. History runs 1.5 to 2x high: 5b-5d is the likeliest to split.

### 1x (maintainer decision 2026-10-21)

At 1x rule T-B gives a 27 art px line (k = 1 is the smallest crisp size), which cannot fit the 10 px display text areas. `pick_scale` returns 1 only when the monitor work area is under 400 x 600 physical px. Decision: the fit guarantee covers 2x to 4x; at 1x nothing scrolls either (the no-overflow style rule is scale-independent), panels still page (one history entry per page), and text that does not fit is clipped with an ellipsis. The bounds matrix runs N = 2..4; one 1x test asserts the display rows clip with an ellipsis and no box scrolls.

Risks: the icon keys change the strip's look (check at G3); advance tables fail safe only for app copy, titles rely on `FitLine`; `GET /me` adds one request per session.

## G3 amendments (2026-12-11)

Gate G3 (live check with the maintainer, audit findings F1 to F31) produced the decisions below, approved by the maintainer on 2026-12-11. Each is written into the section it changes, replacing the earlier rule; this list is the index.

| Decision | What changed | Where in this document |
|---|---|---|
| F1, F16 | Every panel (shelf, history, shelf sleeve, sleeve back, settings) ends at art y ≤ 234, above the fader row; `sleeveBack` h 170, `settings` h 214; capacities recomputed; fader operable under shelf and history, `inert` only under a modal (settings, sleeve out); what a panel covers (strip, arm, arm base) is hidden and `inert` while it is fully shown | Scene composition; No scrolling: fit model, inventory, shelf layout, history paging |
| P5 | Display glass inset 1 px top/left, 2 px bottom/right; bezel and `display-frame` glints above the CRT, below the text; glints clear of the text | Scene composition (layer order); sprite inventory |
| F8, e, f | Display rows at the `layout.json` areas; a fault takes both rows (what happened, what to do); progress in palette tones | No scrolling: inventory (Display text, Fader notice) |
| P1 | Centre label stays vector, clipped to the inside of the `label-ring` hole | Retro Window decisions (Centre label) |
| P2 (B2) | Contiguous arm shadow swept from offset 1 to 2, in every state: `shade` off the platter, `ink` inside the platter circle (a shadow is one tone darker than what it falls on; G3 5.60e, maintainer 2026-12-12); supersedes G2 round 2 decision 6 and the k = 1 contact rule. Amended by R2-D12 (2026-12-13): while the needle is up, the shadow uses R2-D6's 1 px lifted frame and the headshell rises 1 px toward the light, so the shadow is no longer the same in every state | Tonearm from geometry (Lift cue, Shadow layer, Arm motion, risks); Tonearm round 2 decision 6; frames.ts |
| D2 | 33 groove poses, one per ring radius; pose indices: grooves 0 to 32, runout 33, rest 34, swing 35 to 37 | Poses and frame; sprite inventory; frames.ts |
| D1, P3 | Chassis start/stop key is the real Drop/Lift key; floating play/pause icon key removed; engraved "33 1/3" plate (`speedPlate`) replaces the 33/45 keys | Volume amendment geometry; sprite inventory (`keys`); No scrolling: actions strip |
| Title bar | Minimize line centred; settings keeps its original gear (G3 5.60e, maintainer 2026-12-12) | Sprite inventory (`titlebar`) |
| P4, D7, D4 | Sleeve back variant C, one side at a time; change-side confirmation as two static rows | No scrolling: inventory (Sleeve back) |
| D3, F6, F7 | Side change in order (sleeve back, arm to rest, flip, ready); a disc change is eject then load; load waits for its data; shelf panel after the eject slide | Scene composition (`transitions.ts`) |
| F5 | Device `inert` while the sleeve is out; the moving box takes the click; Escape at document level; bay empty during pull-out | Retro Window decisions (Pull-out motion) |
| D5, D6, F9 | Pause glyph on a paused marquee; reveal panel for `clip` lines, wrapping; no marquee or pause key inside a question | Window, top bar and existing screens (`Marquee`) |
| d | Flip key: visible "Flip", accessible name "Flip: turn the record over" | No scrolling: actions strip; 4e UI structure |
| g, F11 | No `volume_get` while logged out; fader disabled with "Log in to control the volume"; a failed first read never sticks | Volume amendment (Reading, Slider) |
| F31 | WebView2 zoom re-applied on every non-zero `Resized` and on `Moved`; UI guard on `devicePixelRatio` | Retro Window decisions (Scale and window size) |

Unchanged by decision: the History key stays in the crate (G3 i). Fixes without a design change: F13 (focus after "Put back in the sleeve" and at launch lands on a visible target) and the polish items F14, F15, F18 to F26.

Delivery: slices 5i-1 (panels and display), 5i-2 (sleeve and motion), 5i-3 (art retouches: `titlebar`, `chassis` plate, `keys`, `arm`, `arm-shadow`; each sheet re-approved by the maintainer before commit), 5i-4 (text and states), 5i-5 (zoom), 5i-6 (polish), then the G3 re-run.

Risks: the B2 shadow no longer signals the lift, so "the arm is raised" rests on the lever and the light (re-check at the G3 re-run; amended by R2-D12, 2026-12-13, which brings back a lifted look with a contiguous shadow); the sleeve back's 2 px shadow overhangs the `sleeveBack` rect by 2 px on the right (x 190 to 191, inside the chassis margin); regenerating `arm` and `arm-shadow` makes their approvals stale until the maintainer re-approves.

## G3 round 2 amendments (2026-12-12)

The maintainer's second live pass on the slice 5i-5 tip, at 2x (findings R2-1 to R2-8 and design requests R2-D1 to R2-D9; screenshots 14 to 24). This section records causes and decisions. It does not rewrite earlier sections yet: sdd-spec and sdd-tasks carry the decided items, and a PROTOTYPE FIRST item is written into the section it changes only after the maintainer approves its prototype.

**GOVERNING RULE (maintainer, 2026-12-13): an approved prototype is the floor. The implementation must reproduce it faithfully and may improve it, but must never be worse in look, timing, cleanliness or resolution.** Every item decided from a prototype (R2-D1 to R2-D9, R2-D12 and R2-D13) therefore lists:
- (a) the prototype files, which are the visual reference. They live outside the repo: images under `elepe-work/g3/round2/`, generator scripts under `elepe-work/tools/`;
- (b) the prototype's known shortcuts. The real version must NOT reproduce them, and a shortcut is never part of the reference;
- (c) the maintainer's amendments, each as a testable acceptance criterion;
- (d) the acceptance step: a real-app capture at the same frames and the same scale as the prototype, shown side by side with it before the maintainer approves. A visible regression against the prototype blocks the slice.

**TIMING SLACK (maintainer, 2026-12-13): every duration, hold or tempo taken from a prototype is a FLOOR with slack, never an exact target.** In the maintainer's words: "darle holgura para que tarden más, nunca menos... procurar calidad siempre, antes que unos cuantos milisegundos". It applies to every item in this section, including those whose text says "frame for frame" or "follow the GIF":
- shorter than the prototype fails;
- longer is allowed when it reads better; about +30 % per element is the guide, and anything beyond it is reported at the live check, not failed;
- structural counts stay exact: the number of frames, steps, phases and states in a sequence, and the steps per turn (for example R2-D5's S = 24); the disc's own rate is not a prototype tempo and stays 33 1/3 rpm (R2-D5);
- tests pin the floor (each hold at least the prototype's) and the counts, never an exact duration.

Statuses: **decided** (no product choice, may be implemented); **MAINTAINER DECISION PENDING** (options listed, one Recommended); **PROTOTYPE FIRST** (no implementation before the maintainer sees a prototype or contact sheet). An item decided from a prototype is implemented under the governing rule above.

### Index

| Item | Subject | Status | Slice |
|---|---|---|---|
| R2-1 | Centre label escapes the ring while turning | decided (probe first) | 5j-1 |
| R2-2 | Side question shows one page of the side; its second row is cut | decided 2026-12-12: option A (pager keys in the question row; second row "You lose your place.") | 5j-2 |
| R2-3 | Display row 2 at 2x: heading cropped against the clock | resolved by R2-D4 (decided 2026-12-12): the clock leaves row 2; fallback withdrawn | 5j-3 |
| R2-4 | History time column | column per group: decided; date: decided 2026-12-12, option A (shorter times) | 5j-1, 5j-2 |
| R2-5 | Window not re-fitted after a work-area change | decided | 5j-1 |
| R2-6 | Ring lines after side changes | resolved, no change | — |
| R2-7 | Idle row 2 runs as a marquee at 2x | decided | 5j-1 |
| R2-8 | Fader cap missing for about 14 s after load and eject | decided | 5j-1 |
| R2-8b | The fader reads an idle device and re-reads on needle drop | decided 2026-12-12 (maintainer, 5j-1 live check) | 5j-1 |
| R2-8c | The idle fallback prefers the last level seen for that device while it was active | decided 2026-12-13 (maintainer, 5j-3 live check) | 5j-3b |
| R2-D1 | Crate flip | DECIDED (maintainer, 2026-12-13, from prototype `60-crate.gif`): variant A (drop behind the lip / rise over); B rejected; `<` `>` keys unchanged, no horizontal drift; governing rule | 5j-7 |
| R2-D2 | Load motion | DECIDED (maintainer, 2026-12-13, from prototype `59-load-eject.gif`): as specified, with the dither below the top bar only and the vector label visible for the whole trip; governing rule. Amended by R3-1 to R3-6 (2026-12-15) | 5j-6, 5j-6b |
| R2-D3 | Eject motion | DECIDED (maintainer, 2026-12-13, from prototype `59-load-eject.gif`): the exact reverse of R2-D2, same amendments; governing rule. Amended by R3-1 to R3-6 (2026-12-15) | 5j-6, 5j-6b |
| R2-D4 | Side counter on the plate | decided 2026-12-12 (maintainer, prototypes and pixel probe): variant (a) with the 3-wide "/", route A, plate glass, `sage` lip, plate 1 px left; `chassis` and `plate-frame` need approval; governing rule | 5j-3 |
| R2-D5 | Label turns in step with the art | DECIDED (maintainer, 2026-12-13, from prototype `55-label-step.gif`): variant B, S = 24; A shown next to B at the live check; C rejected; governing rule | 5j-5 |
| R2-D6 | Arm float while playing | DECIDED (maintainer, 2026-12-13, from prototype `57-arm-lift.gif`): variant B2, a 1 px shadow lift every two turns, the arm never moves; A rejected; the float `arm-shadow` frames approved 2026-12-13; governing rule | 5j-5 (art), 5j-5b (behaviour) |
| R2-D7 | "Lift the needle first" hint | decided 2026-12-12 (maintainer approved the prototype): bay stays a button, `aria-disabled`, row 2 for 3 s, key pulse; governing rule | 5j-3b |
| R2-D8 | Same-disc side change: the flip animation reads poorly | DECIDED (maintainer, 2026-12-13, from prototype `58-flip.gif`): lift, squash the real record, edge, widen to the other side's own rings, drop; vector label; pre-drawn squash frames; governing rule | 5j-5c, 5j-5e |
| R2-D9 | Window size option | decided 2026-12-12 (maintainer, prototype in the live Settings panel): option A cycling row, 1x not offered; governing rule | 5j-4 |
| R2-D10 | Back key glyph reverted to the left arrow with a longer tail | decided 2026-12-12 (maintainer, 5j-1 live check); supersedes the 5.63 / F22 eject glyph | 5j-1 |
| R2-D11 | At most two discs (sides A to D) | decided 2026-12-12 (maintainer accepted the proposal) | 5j-3 |
| R2-D12 | Needle lift look | DECIDED (maintainer, 2026-12-13, from prototypes `69-needle-lift.gif` and `70-needle-arm.gif`): variant A3 faithful (amended at the 5.68e art gate, 2026-12-13): the lifted arm (headshell end 1 px toward the light, pivot fixed) over a ground shadow (the seated silhouette swept by offsets 0 to 2, minus the lifted arm); amends G3 P2 and the Lift cue row; the lifted `arm` frames and the needle-up `arm-shadow` frames approved 2026-12-13; governing rule | 5j-5 (geometry and art), 5j-5b (behaviour) |
| R2-D13 | Label colours (cover-derived palette) | DECIDED (maintainer, 2026-12-13, from prototypes `77-label-colors-v2.png` and `78-label-colors-v3.png`): k-means in OKLab (k = 10, deterministic init) replaces median cut; colour 1 the most salient (area weighted by chroma), colour 2 the light/dark contrast, colour 3 the next distinct one; a chromatic colour is shown by its lit, saturated half (v3); `Palette`, `mono` rule, archetypes and clip unchanged; governing rule. Input amendment (5.71g live check): the cover is read at natural size and resampled to 64 x 64 like PIL (BILINEAR, bit-exact) | 5j-5d |

### Bugs

**R2-1 Centre label escapes the ring.**
- Cause (not proven from the code; a probe comes first). The 5.61a clip is a CSS `clip-path: url(#elepe-label-clip)` on the label layer: an `objectBoundingBox` path of whole-art-pixel rows from `labelClipPath()` (`scene/labelClip.ts`). The `center-label` svg turns inside that layer through `transform: rotate(var(--angle))` (`scene.css`, `.scene__label .center-label`), which `applyFrame` (`SceneView.tsx`) writes on every frame. The path is exact at any N: rows are multiples of 1/39 of the 39 art px box, written to 6 decimals, so the error is under 0.001 device px at 4x. Plain rounding cannot move an edge by 2.5 art px. The escape seen (about 5 px per corner) matches the pre-fix G3 measurement, and 5.61a proved the clip with a node raster, never in WebView2. The likeliest cause is that the live webview does not apply the CSS clip to the turning svg: the per-frame transform may give the svg a layer of its own, where the clip is lost or applied in another space. The clip shape is the less likely cause.
- ROOT CAUSE PROVEN (2026-12-12, maintainer screenshot round2/25.png): the `label-ring` sprite has isolated clear pixels between its outer `ink` outline and its inner coloured line on every diagonal (rows 4-8 and 30-34, one per row per side, so 5 per corner). `labelClipPath()` treats every clear pixel not 4-connected to the border as hole, so these gaps are clipped IN, and the label shows outside the ring line. The probe below repeated the same mistake. Fix: the hole is only the clear pixels 4-connected to the centre; the gaps then show the vinyl. No art change is needed.
- (Superseded) Probe result (orchestrator, 2026-12-12): 0 label pixels outside the `label-ring` hole. Measured at 3x over 6 frames while playing (angles about 160-200°, the clip applied once). The maintainer's 2x screenshots 15, 16 and 18 also give 0. The escape the maintainer reports may be the ring art itself, for example its `mist` highlight arc read as label. 5.64a waits until the maintainer points at the exact pixels.
- Probe (harness, before RED). Over CDP, at 2x and 3x, still and playing:
  - scan the label box for label colours outside the `label-ring` hole mask;
  - record where escaped pixels lie: at the ring's outer diagonals (the clip is not applied) or within 1 art px of the hole edge (shape or coverage);
  - read `getComputedStyle(label).clipPath` and count the elements that carry the clip id.
- Fix (holds for either outcome). The clip moves inside the label's own SVG:
  - `CenterLabel` takes optional hole rows. Its svg, which does not turn, holds a `<clipPath clipPathUnits="userSpaceOnUse">` of `<rect>`s with whole art-px coordinates and `shape-rendering="crispEdges"`.
  - An inner `<g>` carries the rotation (`transform-box: view-box`, `transform-origin: center`, still driven by `--angle`). Clip and rotation are painted in one SVG subtree, with no CSS clip on an HTML layer.
  - The clip id comes from `useId`: the sleeve back's label (unclipped) never collides with it.
  - `labelClipPath()` becomes `labelHoleRows()` in art px, and the `LABEL_CLIP_*` defs leave `SceneView`.
- Tests:
  - `labelClip.test`: 'the hole rows are whole art px and equal the label-ring interior'.
  - `CenterLabel.test`: 'with hole rows, the shapes turn in a group and the clip rects do not turn'; 'two labels get different clip ids'.
  - `SceneView.test`: 'the label layer has no CSS clip-path'.
  - Acceptance (harness, user-assisted): the CDP scan finds no label pixel outside the hole at 1x to 4x, still and at 8 angles while playing.
- Spec impact: app-shell "Cover-derived centre label" gains a scenario: at every scale, still and turning, no label pixel shows past the ring. If R2-D5 picks the raster label (variant C), the raster's own mask replaces this clip.

**R2-2 The side question shows one page.**
- Cause.
  - `SleeveBack` previews only the first page of the side asked for (`previewTracks`, the 5.61e deviation). While a question is asked it takes the bottom region (`bottomRegion` = 2L + 2G + K, `sleeveBackLayout.ts`), so there is no pager.
  - The capacity is small on every page, not only while asking. `trackCapacity` = 157 − 30 − K − L − (2L + 2G + K) − 3G. At 2x and 4x in the pixel face that is 39 art px: two entries of 16. At 3x it is five.
  - The second question row ("You lose your place on side A.", 30 characters) is wider than 172 art px at 2x, so it is clipped.
  - `bounds.test.ts` never measures the question copy.
- Options (MAINTAINER DECISION PENDING):

| Option | Tradeoff |
|---|---|
| A. **Recommended.** Pager keys in the question's key row: `<` and `>` before Confirm and Cancel, the page position announced only (as the inline side pager) | Smallest change (~150 lines); keeps the 5.61e flow. Still two tracks per page at 2x and 4x in the pixel face, so a 15-minute side takes 3 to 4 pages. The key row must fit 172 art px in the accessible face at 2x (bounds test) |
| B. Two steps. With the needle up, a side key opens that side as ordinary browsing: normal pager, and "Put side B on" in place of Close. The question appears after that key | The whole side with the existing pager, and an unchanged question. One more press per side change, new key copy, and it supersedes 5.61e |
| C. A one-row question in the card. The consequence goes to display row 2 while asking. Adds option A's pager | Three entries per page at 2x. The question is split between the modal and the inert display, so the dialog's description must carry both rows |

  - Every option shortens the second row so it fits at 2x to 4x in both faces. Recommended copy, pending with the option: "You lose your place." Row 1 names the side asked for; the side left behind is the one on the platter.
  - The bounds matrix gains the question rows and the key row.
- DECIDED (maintainer, 2026-12-12): option A, with the second row "You lose your place.".
- Spec impact: app-shell "No scrolling" adds the question copy to its fit scenario. turntable-playback "Choose a side" already allows reading the tracks of one side.

**R2-3 Display row 2 at 2x.**
- Cause.
  - Row 2 (`.display__row.turntable__line`, `TurntableView`) is a flex row. The heading `FitLine` takes what the clock leaves (`.display__row h2 { flex: 1 1 0; min-width: 0 }`), and the clock is `flex: none`.
  - At 2x the clock ("0:17 of 15:08") takes about 85 art px and leaves about 84 of 171. "Playing side A" or "Needle up on side A" needs more, so the heading runs as a marquee whose box ends 2 art px from the clock. Its cut edge reads as cropped and overlapped.
  - The bounds matrix checks fault and notice copy, not the phase line with its clock.
- Decision.
  - R2-D4 resolves it: the clock moves to the plate, and row 2 holds the heading alone, which fits at 2x to 4x in both faces. It ships with R2-D4 in 5j-3, with the bounds test 'every phase line fits row 2 at 2x to 4x in both faces'.
  - If R2-D4 is rejected (MAINTAINER DECISION PENDING then), the options are: A. **Recommended**: a compact clock "0:17/15:08" and a shorter heading ("Side A, playing"); B. the clock alone in row 2 while playing, with the heading in row 1 after the title.
  - RESOLVED (2026-12-12): R2-D4 is decided, so the clock leaves row 2 and the fallback is withdrawn.

**R2-4 History time column.**
- Cause: `timeColumn(page, width)` (`HistoryView.tsx`, 5.61b) takes the widest short time on the whole page. A "Heard in full" entry ("Oct 8", `shortHeardOn`) therefore reserves the width of a play time ("Dec 12 12:27", `shortPlayedAt`), and its title is cut.
- Decided (5j-1): one time column per group on the page. Test: 'the heard-in-full rows of a page reserve the width of their own widest date'.
- Smaller date (MAINTAINER DECISION PENDING). At 2x and 3x the text is already at its smallest crisp size (k = 1, rule T-B, "G1 decisions (round 2)"), so smaller live type would not be crisp.

| Option | Tradeoff |
|---|---|
| A. **Recommended.** Shorter play times: today "12:27", earlier days "Dec 12", another year "Dec 12, 2025"; the full date and time stay in the accessible text | Frees about six characters (about 40 art px at 2x) for titles, with no new art. The time of day of older plays is no longer visible |
| B. A smaller pixel face for times: the plate's 3 × 5 digits (R2-D4) plus month letters, as a generated webfont, so it stays live text | What was asked, literally. Needs R2-D4 route A. Digits 5 art px tall at 2x are at the edge of legible |
| C. Keep the format | Titles gain only what the column per group frees |

- DECIDED (maintainer, 2026-12-12): option A, shorter play times. Correction from the maintainer: the pixel-font request was never about history dates. It was about R2-D4, the side counter on the plate, so option B is withdrawn.
- Spec impact: listening-history "History paging" (entry line), for A or B.

**R2-5 Window not re-fitted.**
- Cause: `Fit::target_for` (`src-tauri/src/window.rs`) runs only in `place` and `scale_factor_changed`. `resized` only restores the stored target after a scale change, and `moved` only re-applies the zoom. A resolution that drops and returns at the same scale factor fires no `ScaleFactorChanged`, so N stays at the value picked while the work area was small.
- Fix.
  - `Fit::refit(surface)` recomputes `target_for`. It acts only when the window is placed, not minimised, and not awaiting the resize of a scale change, and only when the target differs from the current one. It then stores the target, sets the size and re-applies the zoom.
  - `manage` calls it on `Focused(true)` and on `Moved`. A drag costs one monitor query per event, and the size call happens only when N changes.
  - No platform display-change hook. Tauri is expected to expose none (UNVERIFIED, to confirm at RED), and a Win32 subclass for a rare event is rejected.
  - R2-D9 later makes `refit` honour a remembered size.
- Tests (`window/tests.rs`):
  - 'a work area that grows at the same factor re-fits on focus to the larger N';
  - 'one that shrinks re-fits on move';
  - 'no size call when N is unchanged';
  - 'no refit while minimised or while a scale change awaits its resize'.
- Spec impact: app-shell "Integer scaling" gains a scenario: the work area changes with no scale change, and at the next focus or move the window takes the largest multiple that fits.

**R2-6 Ring lines after side changes.** Resolved, with no change.
- The rings are stable per side. They are track boundaries placed by cumulative duration (`ringRadii`):
  - side A, [184, 156, 368, 201] s: the long third track puts one ring near the label;
  - side B, [188, 235, 223, 251] s: even spacing;
  - side C, [216, 199, 190, 229, 207] s: four rings;
  - side D, [229, 205, 237, 213] s.
- A and C are the fronts of different discs (disc 1 is A/B, disc 2 is C/D), so they differ, and A→C is a disc change (eject, then load).
- The arm starts each side at pose 0 and moves about 1 art px every 28 s on a 15-minute side (33 poses).
- To be explained to the maintainer at the 5j-1 check.

**R2-7 Idle row 2 marquee.**
- Decided: with no record, row 2 says "Put a record on." instead of "Nothing is playing. Put a record on." (`phaseFor`, `TurntableView.tsx`). Row 1 already says "The platter is empty", and the short copy fits at 2x without a marquee.
- Tests: the bounds matrix covers every idle and loading row 2 at 2x to 4x in both faces; the vocabulary check passes.
- The maintainer may veto the copy at the 5j-1 check.

**R2-8 Fader cap missing after load and eject.**
- Cause.
  - The fader takes the volume that each turntable snapshot carries (`FaderContainer`: `polled` → `store.receive`).
  - That volume is the driver's cached `volume` (`runtime/driver.rs`). Only a successful poll sets it, and polls run only in `Playing` and `Runout` (`is_pollable`). `view_of(None)` is `NoDevice` (`commands/volume.rs`, `snapshot_from`).
  - So a load before the session's first poll sends `no_device`, and so does a load after a poll answered 204 (`GET /me/player` with no player: "An empty body (204) means no device"). Either one overwrites the level the fader read at mount.
  - Nothing reads again when the platter changes. `refresh` runs only on mount and on window focus, and with no record `polled` is null, so the store keeps `no_device` through the eject.
  - The cap returns with the first poll after a drop: about 2 s for the command, then `MAX_POLL` (10 s) far from the side's end. That matches the ~14.5 s measured. 5.61c covered only a failed first read.
- Fix.
  1. A snapshot says "not seen" instead of "no device": `TurntableSnapshot.volume` becomes `Option<VolumeView>`. It is `None` until a poll has seen the player (the driver keeps a `seen` flag beside `volume`), and the UI's `receive` ignores `None`.
  2. `FaderContainer` reads again (`store.refresh`) when the album on the platter changes, to a record or to none: load, eject and disc change, while logged in.
  3. Unchanged: a poll that really finds no player still sends `no_device`.
- Tests:
  - driver: 'a load before any poll carries no volume, not no device';
  - shell: 'the snapshot volume is null until a poll sees the player';
  - UI: 'a load snapshot without a volume keeps the level read at mount'; 'the fader reads the volume again on load and on eject'; 'the cap is back after one read, with no wait for a poll'.
- (Resolved by R2-8b, 2026-12-12) Out of scope (risk): with no active player but an available device, the fader still says "No device available" until something plays. Showing that device's level would need `volume_set` to target it by `device_id`; deferred.
- Spec impact: turntable-playback "Volume control" gains a scenario: loading or ejecting a record while the volume is known never shows "No device available".

**R2-8b The fader reads an idle device and re-reads on needle drop.** Decided (maintainer, 2026-12-12); supersedes R2-8's out-of-scope note.
- Finding (5j-1 live check): after 5.64a-b the cap never disappears once shown, but it appears late. With Spotify idle (no active device) the app opened with no cap; after a load and a drop the music played, and the cap appeared only when the window was moved. The maintainer wants the cap from app open.
- Cause.
  - `volume_get` reads `PlaybackPort::state()` (`GET /me/player`). With no active device Spotify answers 204, so `NoDevice`. A load starts nothing, so R2-8's load re-read is `NoDevice` too.
  - A drop wakes a device (`SpotifyPlayback::play_side` → `usable_device()` → `GET /me/player/devices` → `pick_device`: not restricted, Computer first), but nothing reads the volume again. The driver polls lazily far from the side's end, so the cap can stay missing for minutes; moving the window fires `focus`, the only re-read.
  - The device list already carries `volume_percent` and `supports_volume`; `ApiDevice` does not deserialize them.
- Decisions:

| Decision | Choice | Rejected | Why |
|---|---|---|---|
| Where the fallback lives | A new port method `PlaybackPort::volume()`: the volume of the device a side plays on, the active one, else the one a drop would wake. The Spotify adapter overrides it; the trait default is `state()`'s volume | (a) `VolumeService` calls `state()`, then a new `idle_device_volume()`; (b) the idle device folded into `state()` | The device choice (`pick_device`) is a Spotify rule and stays in the adapter, behind one call. (a) splits "active, else idle" across service and adapter for no gain. (b) changes what the driver reads: to the driver a 204 means "no player", and runout detection relies on it. The driver and `TurntableSnapshot` stay untouched (volume is not a turntable matter) |
| `volume_set` with no active device | Targets the same idle device: on `NoActiveDevice` the adapter picks it with `usable_device()` and sends the request once more with `device_id`, as `play_side` does | The fader shown but disabled until playback; remembering the id from the last read | A level that cannot be moved reads as broken, and the fader is enabled whenever it shows a level. The retry reuses the existing pattern and keeps no state; a remembered id goes stale |
| UI trigger | `FaderContainer` gains `playing?: boolean` (the needle is down on a side) and reads again on its false → true edge | Passing the turntable phase | The fader needs only the edge; the phase union would couple it to the turntable's vocabulary |

- Contract.
  - Port (`crates/elepe-core/src/ports/playback.rs`), no other signature changes; the default keeps `SimPlayer`, `FakePlayback` and the `side` example compiling:
    ```rust
    /// The volume of the device a side plays on: the active device, else the
    /// one `play_side` would wake. `None` when there is no such device.
    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        Ok(self.state().await?.map(|snapshot| snapshot.volume))
    }
    ```
    `set_volume`'s doc becomes "sets the volume of that same device".
  - Adapter (`SpotifyPlayback`):
    - `ApiDevice` gains `supports_volume` and `volume_percent`; the rule of `ApiPlayerDevice::volume` becomes one function shared by both.
    - `pick_device` returns `&ApiDevice`; `usable_device` maps it to its id.
    - `volume()`: `GET /me/player`; an active device answers with its volume. On 204, `GET /me/player/devices` (Interactive) and the picked device's volume. No device picked, or a list that cannot be read (logged at debug, as in `usable_device`): `None`. An error from the first read is returned as today.
    - `set_volume`: as today; on `NoActiveDevice`, one retry with `device_id` from `usable_device()`; with no device, the original error.
  - Command: `VolumeService::get` returns `view_of(self.playback.volume().await?)`; `set` is unchanged. `VolumeView` and its binding are unchanged.
  - UI: `TurntableContainer` hoists `playing = state.kind === "record" && state.snapshot.phase === "playing"` (already computed for `useClock`) and passes it to the fader. `FaderContainer` keeps a ref of the last `playing` and calls `store.refresh()` when it turns true while logged in; not at mount (the mount read covers it) and not on a lift.
- Race: the playing snapshot may arrive before Spotify reports the woken device as active. The 204 path then reports that same device, so the re-read shows its level either way. The drop re-read matters most when no device was listed at launch (Spotify started after Elepé).
- Cost: one extra `GET /me/player/devices` per read, only when no device is active (mount, focus, platter change, a drop while idle). A change while idle costs the refused `PUT`, the list and the retried `PUT`, within the fader's bounded rate. Nothing extra once a device is active.
- UNVERIFIED: that Spotify accepts `PUT /me/player/volume` with `device_id` on an inactive device. Checked at the 5j-1 live check, before the push. If it is refused, stop and ask the maintainer (the idle level shown read-only, or no level until playback).
- Unchanged: a driver poll that finds no player still sends `no_device` (R2-8, point 3); the next focus or drop read restores the level.
- Tests (STRICT TDD, RED first):
  - adapter, over the fake HTTP layer (`crates/elepe-spotify/tests/playback.rs`): 'with an active device the volume comes from the player and no device list is asked'; 'with no active device the volume is that of the device a drop would wake' (Computer before Smartphone, restricted skipped); 'an idle device without volume support is unsupported'; 'no device listed, or a list that cannot be read, is no device'; 'with no active device a volume change is sent once more to that device by id'; 'with no device to wake, it fails with no active device';
  - command, over `FakePlayback` (which gains an idle device that `volume()` reports): 'reading the volume reports the idle device's level'; the existing three-view cases still hold;
  - UI (`FaderContainer.test.tsx`): 'the fader reads the volume again when the needle goes down'; 'not when it is lifted, and not twice at mount with the needle down'.
- Files: `crates/elepe-core/src/ports/playback.rs`, `crates/elepe-core/src/testing/playback.rs`, `crates/elepe-spotify/src/playback.rs`, `crates/elepe-spotify/tests/playback.rs`, `src-tauri/src/commands/volume.rs`, `src-tauri/src/commands/volume/tests.rs`, `ui/src/features/turntable/volume/FaderContainer.tsx` and its test, `ui/src/features/turntable/TurntableContainer.tsx`. Untouched: `src-tauri/src/runtime/driver.rs`, `TurntableSnapshot`, the ts-rs bindings. About 250 authored lines.
- Spec impact: turntable-playback "Volume control" states the idle-device rule and the drop re-read, and gains "Idle device level shown at launch" and "Volume re-read when the needle drops"; "No active device" narrows to no device to start a side on.

**R2-8d A stale polled level does not move the fader (2026-12-13, task 5.66q).**
- Proven at the 5j-3b live check with an in-page recorder: with the needle up `volume_get` read 44 (the level just set) while the turntable snapshot still carried the driver's last poll, 74; polls are lazy while a side plays, so command answers and state events repeat a cached level and the cap jumped 44 -> 74 -> 44 on each lift and play (visual only). R2-8c (list lag) was the first hypothesis and stays as a guard, but this is the proven cause.
- Decision: the fader treats a polled level as news only when it differs from the previous non-null poll. The edge lives in `FaderContainer`; the memory is neither reset on a platter change or login nor cleared by a `null` poll, because the direct reads are the authority at their own moments and a reset would let the cache re-enter right after them.
- Cost: if the listener moves Spotify's volume back to exactly the cached value, the fader shows it only at the next direct read.

**R2-8c The idle fallback prefers the last level seen for that same device.** Decided (maintainer, 2026-12-13, 5j-3 live check); refines R2-8b's fallback. Slice 5j-3b, task 5.66p.
- Finding (5j-3 live check, 2026-12-13, maintainer with only the Spotify desktop app and Elepé open): with the needle up, `volume_get` answered 34 while the last turntable poll (while playing) had carried 61 for the same, only device. The fader jumped 61 to 34 and back on play and pause, and minutes later it healed by itself.
- Cause (inferred, not proven): R2-8b's idle fallback reads `GET /me/player/devices`, whose `volume_percent` lags behind the active player's. With the needle up `GET /me/player` answered 204 (no active device), so the fallback ran and read the lagging list.
- Decision: with no active device, the level of the device the fallback picks is **the last level seen for that same device while it was active in this session**. The devices list is used only for a device not yet seen active (for example at app open, before anything has played).
- Where the memory lives: in the Spotify adapter, not in the port, the service or the driver. `SpotifyPlayback` gains `levels: Arc<Mutex<Levels>>` (the `std` mutex and the `PoisonError::into_inner` pattern of `remembered`; the struct stays `Clone` and clones share it). `Levels` holds `by_device: HashMap<String, u8>` (the level, keyed by device id) and `active: Option<String>` (the id the last `GET /me/player` saw). It lives for the session (the process) and is not touched by `release()`. It never reaches the port: `PlaybackPort::volume`, `state` and `set_volume` keep their signatures and meanings.
- Contract (adapter only):
  - `ApiPlayerDevice` gains `id: Option<String>`. A private reader of `GET /me/player` returns the snapshot together with the device id; the port's `state()` calls it and returns the snapshot as before, and `volume()` calls it too. `snapshot_from`'s result and `PlaybackSnapshot` do not change.
  - Every such read that sees an active device with a level (`DeviceVolume::Percent`) and an id stores that level under that id and sets `active` to the id. A read of 204 sets `active` to `None`. A device without an id or without a percent stores nothing.
  - `volume()`, on 204: lists the devices and picks one as today (`pick_device`); if `by_device` holds that device's id, the answer is `Percent(remembered)`, else the list's own volume as today. An unreadable list, or no device picked, is `None` as today.
  - `set_volume(percent)` on success stores the clamped percent: under `active` when the first request (no `device_id`) succeeded (nothing when `active` is `None`), or under the id the retry targeted (`usable_device()`) when it was sent by id. Nothing is stored on a failure. So a change made from the fader while idle is the level reported next, not the lagging list's, and a change made while active survives a lift before the next poll.
  - No new request and no change to the order of the existing ones: the list is still read on the 204 path, because it decides which device is picked.
- Rejected: caching in the driver or `TurntableSnapshot` (volume is not a turntable matter, and the driver's 204 means "no player"); a time limit on the memory (the lag's duration is unknown, and the memory is replaced by every active read); trusting the list over the memory when they disagree (that is the bug).
- Risk: a level changed from outside Elepé while no device is active (the listener turns the desktop app down with the player stopped) is not seen until the device is active again; the fader then shows the older level. Accepted: it is the same level the listener last saw in Elepé, and the next active read corrects it.
- Unchanged: the driver, `TurntableSnapshot`, the ts-rs bindings, `VolumeService`, `VolumeView` and the UI.
- Tests (STRICT TDD, RED first), adapter over the fake HTTP layer (`crates/elepe-spotify/tests/playback.rs`; an inline player body with `device.id` and a percent that differs from the list's, as `player_in` does for the modes): 'with no active device, a device seen active earlier reports its last seen level, not the device list's' (a `volume()` that reads 61 from the player, then 204 with the list saying 34, reports 61); 'a device never seen active reports the device list's level' (a fresh adapter on 204 reports the list's 40 as in R2-8b); 'a level set from the fader while idle is the one reported next, not the list's' (the retried `PUT` by id with 20, then a 204 read with the list at 40, reports 20; and a `PUT` accepted while active, then a 204, reports that level); 'the memory is per device id' (the Computer seen at 61 and the phone at 70, a list that picks the phone reports 70 and one that picks the Computer 61; a device never seen reports its own list level).
- Files: `crates/elepe-spotify/src/playback.rs` and `crates/elepe-spotify/tests/playback.rs`. About 120 authored lines.
- Spec impact: turntable-playback "Volume control" gains a scenario: with the needle up the fader keeps the level last seen on the device, and does not jump between the player's level and the list's.

**R2-D10 Back key glyph reverted to the left arrow with a longer tail.** Decided (maintainer, 2026-12-12, 5j-1 live check); supersedes the eject glyph of 5.63 (G3 F22, commit 44e7bea).
- Finding: the eject glyph (triangle over a bar) does not read as "go back" on the key that puts the record back in the sleeve.
- Decision: `BACK` returns to the earlier left arrow, with the tail one pixel longer so the head carries less weight. It is 8 wide by 7 tall: `...#....`, `..##....`, `.#######`, `########`, `.#######`, `..##....`, `...#....`.
- Rejected: the eject (B), the U-turn variants and the bar + arrow (`|←`) variants. The plain arrow reads best as "go back", and the maintainer accepts that reading.
- Placement: the key is 17 art px wide, so an 8-wide glyph cannot centre. The spare pixel goes on the right: the head starts one column left of where the 7-wide icons start. `PLAY`, `PAUSE`, `HISTORY` and `GEAR` stay 7 x 7 and do not move. The `icons` sheet keeps one frame size (suggested 9 x 7, the 7-wide icons at frame column 1 and `BACK` at column 0); the mechanism is left to apply, the invariants are in 5.64g.
- Art gate: the regenerated `icons` sheet is approved in chat (2026-12-12) and recorded with `art:approve icons`. Slice 5j-1, task 5.64g.

### Design requests

Every item below is decided (R2-D4, R2-D7, R2-D9 and R2-D11 on 2026-12-12; R2-D1, R2-D2, R2-D3, R2-D5, R2-D6, R2-D8, R2-D12 and R2-D13 on 2026-12-13, from their prototypes). The items decided from a prototype follow the GOVERNING RULE at the top of this section: the approved prototype is the floor. Shared constraints:
- whole art pixels at every scale;
- four tones for everything except covers and labels: no blur and no alpha, so dimming is an ordered `ink` dither;
- reduced motion jumps to the final frame: no dim, no float, a still label;
- sequences keep the 12 fps step clock (`FRAME_MS`);
- each PR stays under 2,000 authored lines.

A prototype is a contact sheet at 2x and 3x plus a frame-stepped GIF or a CDP capture, shown before any RED test.

**R2-D1 Crate flip.**
- Intent: flipping between albums reads as real, one sleeve passing over the next; "fluid, clean, not overloaded". After the 12 fps change: "se ve igual que antes".
- Today (`shelf.css`, `crate-in`): only the new page slides 8 art px in `steps(4)` over 333 ms, and the old page vanishes at once, so it reads as a nudge.
- Proposal: both sleeves stay mounted during the flip. CSS keyframes cannot keep the outgoing page, so a step hook on the shared `Scheduler` drives it, like `useSleevePull`.
  - Variant A (Recommended for the prototype). "Next": the front sleeve drops behind the crate's front lip. It is clipped from the bottom, not scaled, so the cover stays at its real resolution, and it reveals the next sleeve already in place. "Previous": the previous sleeve rises over the current one. 6 frames (0.5 s), with a 1 px `ink` edge and a `mist` top highlight on the moving sleeve.
  - Variant B: the incoming sleeve slides in from the side over the current one, with the sleeve back's 2 px hard `ink` shadow; 6 frames.
  - A press during a flip jumps to the latest target (no queue).
- Spec: app-shell "Crate shelf".
- DECIDED (maintainer, 2026-12-13, from prototype `60-crate.gif`): variant A, under the GOVERNING RULE (the prototype is the floor). B is rejected: it reads like a carousel.
  - (a) Reference: `elepe-work/g3/round2/60-crate.gif` and `60-frame.png`; generator `elepe-work/tools/crate-proto.py`.
  - (b) Shortcuts not to reproduce: none recorded by the maintainer. The real flip uses the real crate covers at their real resolution.
  - (c) Acceptance criteria:
    - "next": the front sleeve drops behind the crate's front lip, clipped from the bottom at the lip and never scaled (its cover keeps the crate cover rect's size on every frame), revealing the next sleeve already in place;
    - "previous": the previous sleeve rises over the current one;
    - 6 frames on the 12 fps step clock (0.5 s); both sleeves are mounted on every frame of the flip;
    - the moving sleeve carries a 1 px `ink` edge and a `mist` top highlight;
    - neither sleeve moves horizontally on any frame (no drift);
    - the album title switches on the last frame only;
    - a press mid-flip jumps to the latest target (no queue);
    - the `<` `>` keys stay as they are: ordinal previous/next, consistent with the history and side-question pagers (vertical arrows would read as scrolling);
    - reduced motion: the final frame at once.
  - Settled 2026-12-16 (orchestrator defaults for 5.70c; the spec is album-shelf "Crate flip"). The GIF governs where it shows something else:
    - "previous" is the exact reverse of "next": the sleeve comes up from behind the lip, clipped there, frame for frame;
    - the sleeves behind the cover do not move during a flip; their number changes on the last frame, with the title;
    - the announcement for assistive technology is made on the last frame, with the title;
    - at the two ends the key stays `aria-disabled` and nothing flips (a pin);
    - a press mid-flip cuts the running flip at once: the crate rests on the latest target, with no second flip.
  - (d) Acceptance: a real-app capture of a "next" and a "previous" flip at the prototype's frames and scale, side by side with `60-crate.gif`, before maintainer approval; a visible regression blocks.

**R2-D2 Load.** (Superseded in part by R3-1 to R3-6, 2026-12-15: 47 ticks, gradual dither and shelf dissolve, 14 growth ticks, rings on every disc tick, the cover starts on the crate's picture. See "G3 round 3 amendments".)
- Intent:
  - the cover travels down into the bay;
  - the rest of the screen is dimmed (today it looks "sucia": parts overlap and are clipped);
  - the record slides out of the side of the sleeve at the sleeve's size, then takes its normal size and drops onto the platter;
  - the motion is slower, so it is noticed.
- Today (`sequenceFor`, case `load`): arm frames, then 6 slide frames of the full-size record from the bay centre, over the cover (about 0.5 s).
- Proposal, at 12 fps:

| Step | Frames | What |
|---|---|---|
| Dim in | 2 | `ink` Bayer dither at 25 %, then 50 %, over the device body below the top bar (amended 2026-12-13); the moving cover and record are above it |
| Cover to bay | 8 | from the crate cover rect to `bayCover`, smoothstep, whole art px for position and size; the shelf panel is hidden from the first frame |
| Hold | 1 (+ wait) | the sleeve sits in the bay and waits here for the record data. G3 F7 moves from "the load starts" to "the record leaves the sleeve" |
| Out of the sleeve | 8 | the disc, at sleeve size, is drawn behind the cover, clipped by the sleeve edge that faces the platter (the left edge, from the prototype), and slides until clear |
| Grow and travel | 6 | the diameter goes from sleeve size to 125 through pre-drawn sizes; the centre moves to the platter |
| Drop | 2 | a 1 px `ink` shadow under the disc closes 2 → 1 → 0; the rings show on the last frame (amended 2026-12-13: the label is visible for the whole trip) |
| Dim out | 2 | 50 %, 25 %, none |

- About 29 frames, 2.4 s; the prototype also shows a 3 s variant with held frames.
- New art: a `record-size` sheet of 5 generated discs between sleeve size and 125 px, approved like every sheet. CSS scaling of the 125 px sprite would leave the art grid.
- The arm stays at rest.
- Supersedes the 5.59 load order (G3 D3, F7).
- Spec: app-shell "Turntable motion reflects state".

**R2-D3 Eject.** (Superseded in part by R3-1 to R3-6, 2026-12-15: the reverse of the 47-tick load, the shelf returns over the last 6 ticks, a disc change is 48 ticks with each side's rings.)
- The exact reverse of R2-D2, after the arm's existing swing to rest:
  - dim in, 2 frames;
  - lift, 2;
  - shrink and travel to the sleeve edge, 6;
  - into the sleeve, 8;
  - hold, 1;
  - cover up to the crate cover rect, 8. The shelf panel appears under it on the last frame, so G3 F6 holds;
  - dim out, 2.
  About 29 frames plus the arm.
- A disc change (A/B ↔ C/D) keeps the sleeve in the bay: lift, shrink, into the sleeve, out, grow, drop. No cover trip and no dim; about 32 frames.
- Rewords "Eject keeps the record whole": the record still keeps its label, rings and arm until it is in the sleeve.

DECIDED R2-D2 and R2-D3 (maintainer, 2026-12-13, from prototype `59-load-eject.gif`): load, eject and the disc change as specified above, with the amendments below, under the GOVERNING RULE (the prototype is the floor). The maintainer praised the dither as the right retro choice (no blur).
- (a) Reference: `elepe-work/g3/round2/59-load-eject.gif`, its key frames `59-k12.png`, `59-k22.png`, `59-k30.png`, `59-k38.png` and `59-strip.png`; generator `elepe-work/tools/load-proto.py`. Frame counts and holds follow the GIF; where the table above and the GIF differ, the GIF governs.
- (b) Shortcuts not to reproduce:
  - the dimmed top bar;
  - the crudely downscaled discs: the real ones come from the generated, approved `record-size` sheet;
  - the stale display text: the real display shows the real phase line on every frame.
- (c) Acceptance criteria:
  - the dither covers only the device body below `topBar` (`layout.json`: x 1, y 1, w 198, h 15). The title bar (wordmark, settings, pin, minimize, close) is never dimmed and stays the header: no dither pixel inside `topBar` on any frame of a load or an eject;
  - the dither is an `ink` Bayer pattern at 25 % and 50 %: four tones, no alpha, no blur; (superseded by R3-3: levels 1, 3, 4, 5, 7, 8 of 16)
  - the cover travels from the crate cover rect to `bayCover` with smoothstep, whole art px for position and size; the hold waits for the record data;
  - the disc leaves through the sleeve's left edge at sleeve size, then grows through the `record-size` discs and travels with a shadow, then drops;
  - the centre label is visible on every frame from the first frame the disc shows to the landing: it is the vector `CenterLabel`, never rasterised or pixelated, scaled with the disc to that size's label hole and never past it (R2-1's rule at every size), and clipped by the sleeve edge with the disc;
  - the rings appear on landing (they depend on the side) and not before; on an eject they leave on the lift; (superseded by R3-1: the disc carries its side's rings on every tick it shows)
  - the eject is the exact reverse frame for frame; a disc change (A/B ↔ C/D) keeps the sleeve in the bay, with no cover trip and no dim, and the same label rule;
  - reduced motion: the final frame at once, no dim.
- (d) Acceptance: a real-app capture of a load, an eject and a disc change at the prototype's frames and scale, side by side with `59-load-eject.gif` and its key frames, before maintainer approval; a visible regression blocks. The `record-size` sheet is approved with `art:approve` before its commit.

**R2-D4 Side counter on the plate.**
- Intent: the side time ("0:17 of 15:08") moves to the plate next to Drop/Lift and replaces the "33 1/3" digits ("no suman nada"). It is drawn in the plate's pixel digit font, so it reads as part of the device.
- Supersedes and resolves:
  - the "33 1/3" plate of G3 P3 (task 5.60b, approved at 5.60e on 2026-12-12);
  - the clock in row 2, which resolves R2-3.
- Fit: the `speedPlate` face (46 × 16, about 43 × 13 inside) holds "15:08/15:08" in 3 × 5 digits with 1 px spacing (39 px).
- Prototype variants: (a) "0:17/15:08"; (b) elapsed time only; (c) elapsed over total, in two rows. The prototype also shows what the plate says with no clock: cued at the start "0:00/15:08", runout, and blank when idle.
- The counter updates once a second (`TICK_MS`), also under reduced motion: a clock is information.
- Maintainer note (2026-12-12): the pixel font is for this counter only. It frees display row 2 for the album name and the other text. The maintainer suggests an existing open-licensed pixel font close to the plate digits, so no one has to draw every glyph by hand. A webfont generated from the existing `glyphs.mjs` digits is also acceptable, since the counter needs only 0-9, ":" and "/". The prototype should show both.
- (Superseded by the decision below) Route options: A, a webfont generated from the `glyphs.mjs` digits; B, a `plate-digits` sprite sheet, `aria-hidden`, with a spec exception to "Legibility".

DECIDED (maintainer, 2026-12-12, from the prototypes):

| Decision | Choice | Rejected | Why |
|---|---|---|---|
| Content | Variant (a): one row, elapsed, separator, total, `m:ss` with minutes not zero-padded (`formatDuration`). Separator: the 3-wide slash "/" (decided 2026-12-12 from the separator prototype) | (b) elapsed only; (c) two rows. Separators: B, the 5-wide slash of "33 1/3"; C, a bar; D, a dash; E, a dot; F, a space | One row reads at a glance, and the total gives the side's length without the display. The maintainer kept A, the 3 px slash |
| Route | A: a font generated from the plate digits, so the counter is live text in `mist` on `shade` (an allowed pair), never baked into art | B: a sprite sheet (needs a "Legibility" exception); an existing open pixel font (no close match to the 3 × 5 digits) | Keeps "Legibility" whole and reuses the plate's own glyphs |
| Glass | The plate gets the display's glass: CRT lines behind the text and corner glints, built the way the display is built | Glints only in the chassis face | Consistency with the display (G3 P5); the CRT layer would cover chassis-only glints |
| Position | Equal air to the key and the bay (5 / 5), still centred vertically on the key's ink rows | Today's 6 / 4 | Maintainer, measured at 3x and verified by a pixel probe |
| Lit lip | The plate's lip (its bottom row and right column inside the ink outline) becomes `sage`, like the display's lip | Today's `mist` lip | Matches the display glass, which shows `sage` between the `shade` glass and the ink outline on its bottom and right |

- States, by turntable phase:
  - no record, loading, a blank side: the plate is empty;
  - cued at the start: "0:00/15:08";
  - playing: ticks once a second from `estimatePosition` (as `phaseTime` does today);
  - needle up: the frozen position;
  - runout: "15:08/15:08".
  - A total of 100 minutes or more (a single long track, or a very long album under R2-D11) would pass the glass ("100:00/100:00" is 47 px), so the plate then shows the elapsed time alone.
- Glyphs (rows top to bottom, `#` lit). `glyphs.mjs` holds the full set as `PLATE_GLYPHS`, the one source of the font. `1` and `3` stay as they are: `1` `.#.,##.,.#.,.#.,###`; `3` `###,..#,###,..#,###`. New:
  - `0` `###,#.#,#.#,#.#,###`; `2` `###,..#,###,#..,###`; `4` `#.#,#.#,###,..#,..#`; `5` `###,#..,###,..#,###`; `6` `###,#..,###,#.#,###`;
  - `7` `###,..#,..#,..#,..#`; `8` `###,#.#,###,#.#,###`; `9` `###,#.#,###,..#,###`;
  - `:`, 1 wide: `.,#,.,#,.`;
  - `/`, 3 wide (decided 2026-12-12): `..#,..#,.#.,#..,#..`. The worst case "15:08/15:08" is 39 px, with 2 px of air each side in the 43 px glass.
  - 1 px between glyphs.
  - The 5-wide `SLASH` loses its only user with "33 1/3" and is removed. `DIGITS` folds into `PLATE_GLYPHS`. The `glyphs.mjs` header no longer mentions "33 1/3".
- Font. `ui/scripts/art/plate-font.mjs` writes `ui/src/assets/fonts/plate/plate-digits.otf` from `PLATE_GLYPHS`: one square contour per lit pixel, 100 units per art px, units per em 500, ascender 500, descender 0, advance (width + 1) × 100. `pnpm -C ui font` writes it and `font:check` fails when the committed bytes differ from a fresh build, as `tokens:check` does; the dates in the font's header are fixed, so the build is deterministic. Candidate dev dependency: `opentype.js` (MIT). Its write API is confirmed at RED through Context7 (`fontkit` only reads). OTF already loads in the webview (`unifont-18.0.01.otf`).
- Text placement inside the glass (glass = plate x + 1 to x + 43, y + 1 to y + 13; glass rows and columns counted from 0):
  - font size `calc(5 * var(--px))`, line height the same, so one font pixel is one art px;
  - glyph rows 4 to 8 (4 rows above, 4 below);
  - centred box (decided 2026-12-13 after the live check; it replaces plain right-alignment, which left a short side far right with a big empty left, worse than the approved prototype 41, 42 and 50 where the text was centred): the text is laid out in a box as wide as the worst case of the side on the platter, its total written twice ("<total>/<total>": "4:48/4:48" is 31 px, "15:08/15:08" is 39 px; from 100 minutes the total-length elapsed time alone, "100:00" is 21 px). The box is centred in the 43 px glass in whole art px, and if the spare width is odd the extra pixel goes on the right (with these glyphs every width and the glass are odd, so the spare is always even and the rule never fires on the real plate). The text is right-aligned inside the box, so the total never moves while the elapsed time grows. "4:48/4:48" starts at glass column 6 and "15:08/15:08" at column 2 (2 px of air each side, the last lit column is 40). A side under ten minutes is centred at every elapsed time; a side of 10 to 99 minutes is centred from 10:00 on and shows spare room on the left only during 0:00 to 9:59. Widths are measured in the plate font's advances (glyph width + 1 px, the air after the last glyph not counted), never in characters. `plateLayout` in `plateCounter.ts` is the pure function; `PlateGlass` passes its `textX` as `--text-x` and the stylesheet places the text at `left: calc((1 + var(--text-x)) * var(--px))`.
- Glass layers, as the display (`Display.tsx`, `atoms.css`, `crt.css`), back to front:
  1. the chassis plate face (ink outline, `shade` face, `sage` lip, glints, no digits);
  2. `.plate__crt`: `ink` lines one device row thick, on the last device row of every other art row, counted from the top of the glass (glass rows 0, 2, ..., 12). The period rule is that of `.display__crt`: 2 art rows from 2x, 4 at 1x. The layer is inset to the glass (1 art px top and left, 2 bottom and right), and `:root[data-crt="off"]` hides it. `crt.css` shares one declaration between `.display__crt` and `.plate__crt`;
  3. the `plate-frame` sprite: a new sheet as large as the `speedPlate` layer, holding only the glints, on the same pixels as the chassis glints (the `display-frame` pattern);
  4. the live text.
- Glints: 3 steps, `mist`. Top left: rows of 3, 2 and 1 art px, starting one art px in from the glass's top-left corner (plate x + 2, y + 2). Bottom right: rows of 1, 2 and 3, flush to the glass's bottom-right inner corner (plate x + 43, y + 13). This is the display's 4-step glint at size 3: `glint()` in `parts.mjs` gains a size argument (default `GLINT`). The glints occupy glass rows 1 to 3 and 10 to 12, so they never touch the text (rows 4 to 8).
- Position. Measured between ink outlines at 3x and verified by a pixel probe (maintainer, 2026-12-12), in agreement with `layout.json`:
  - horizontal: the Drop/Lift key's right ink edge is x = 43 (`keyStartStop` x 10 + w 34 − 1) and the bay's left ink edge x = 100 (`bay` x). The free span is x 44 to 99 (56 px); the plate (46 wide) sits at x 50 to 95 today (6 / 4). It moves 1 art px LEFT, to x 49 to 94 (5 / 5);
  - vertical: the key's outer ink runs y 256 to 283 (28 rows, the `keyStartStop` layer; an earlier reading of 280 was the inner well). The plate at y 262 to 277 is already centred: 5 free rows above (257 to 261) and 5 below (278 to 282), centre 270 on both. No vertical change;
  - **new rect: `speedPlate` { x: 49, y: 262, w: 46, h: 16 }**: only the 1 px move left.
  - Air to the fader block (`volume`, last row 252) stays 9 rows.
  - `layout.test.ts`: both rect expectations (the speed plate case and the volume fader block) become `{ x: 49, y: 262, w: 46, h: 16 }`. The key gap goes from 6 to 5 (`speedPlate.x − (keyStartStop.x + keyStartStop.w)`, the free columns after the key's ink edge at x = 43), and the bay gap from 4 to 5 (`bay.x − (speedPlate.x + speedPlate.w)`, up to the bay's ink edge at x = 100). The fader gap stays 9, and the centring assertion on the 28-row key (`speedPlate.y + speedPlate.h / 2 === keyStartStop.y + keyStartStop.h / 2`) stays. The negative cases that place the plate at x 46 and 52 still fail for the same reasons, and x 47 still passes.
- Lit lip: in `chassis.mjs` the plate's lip comes from two `fillMask` calls of its own (its bottom row inside the outline and its right column inside the outline), and both turn from `MIST` to `SAGE`. No other part shares that code:
  - the display recess is `sink(..., lip: SAGE)` already, which is the look the plate copies;
  - the key well and the bay use `sink(..., lip: MIST)` and keep it;
  - the target light uses `lip: SHADE`;
  - the fader slot has its own `mist` line below it.
  So only the plate changes. The `keys` sheet repeats the key well's `mist` lip and is untouched.
- Accessibility: the visible counter is `aria-hidden`. The accessible text is today's wording ("0:17 of 15:08"), placed after the row 2 heading in DOM order, not a live region, so screen-reader output does not change.
- Art gate: `chassis` (plate face without "33 1/3", plate moved 1 px left, `sage` lip, glints) and the new `plate-frame` sheet are shown to the maintainer and recorded with `art:approve` before the commit.
- R2-3 is resolved: row 2 holds the heading alone (`phaseFor` returns no `time`), with the bounds test 'every phase line fits row 2 at 2x to 4x in both faces'.
- Tests (STRICT TDD): `glyphs` (every plate glyph is 5 rows, digits 3 wide, `:` 1 wide); `plate-font` (deterministic bytes, advances, one contour per lit pixel); `font:check`; `chassis.test` (no digits on the face, the glints, the `sage` lip on the plate only, the new rect); `plate-frame.test` (glints only, on the chassis pixels); `layout.test`; `TurntableView`/counter tests for each state and the 100-minute fallback; `bounds.test` (the worst case fits the glass at 1x to 4x; the text never covers a glint); `crt.css` test (the plate's lines and the off rule).
- Files: `ui/scripts/art/sheets/glyphs.mjs`, `parts.mjs`, `chassis.mjs`, a new `plate-frame.mjs` (and the sheet registry), `ui/scripts/art/plate-font.mjs`, `ui/package.json`, `design/art/layout.json`, `design/art/review.json`, `ui/src/assets/fonts/plate/`, `ui/src/components/crt.css`, a new plate component under `ui/src/features/turntable/`, `TurntableView.tsx`, `turntable.css`, and their tests.
- Spec: app-shell "Legibility" (the counter is live text in the plate font), "Layout spacing" (the plate rect), and the display no longer carries the time. The separator is the 3-wide slash.
- GOVERNING RULE (the approved prototype is the floor): reference `elepe-work/g3/round2/41-plate-counter-variants.png` to `45-plate-spacing.png`, `49-plate-separators.png` and `50-plate-lip.png`; generator `elepe-work/tools/plate-proto.py`. Acceptance: a real-app capture of the plate at 2x and 3x (cued, playing, runout), side by side with those images, before the `chassis` and `plate-frame` approval; a visible regression blocks.

**R2-D5 Label in step.**
- Intent: the vector label turns at a different rate and smoothness from the rest of the art. It should step with the art, as one object.
- Current rates (33⅓ rpm = 0.556 turns/s, `spin.ts`):
  - the label angle `phase · 360` (`labelAngle`, `frames.ts`) is written on every animation frame, about 3.3° per frame at 60 Hz, anti-aliased;
  - the strobe changes 12 times per turn (`STROBE_STEPS_PER_TURN`, 6.7 Hz);
  - the sheen changes 4 times per turn (2.2 Hz);
  - the rings never change.
- "In step" means one disc step clock: the label angle changes only on the frames where the strobe changes, `angle = floor(phase · S) · 360 / S`, with S a multiple of 12.
- Variants:
  - A. S = 12: 30° at 6.7 Hz, exactly the strobe.
  - B. S = 24: 15° at 13.3 Hz; the strobe changes every other label step.
  - C. The label rasterised to the art grid at S angles: crisp pixels, with the hole as its mask, which also ends R2-1's clip.
- Spec conflicts: C reopens the G3 rejection of a raster label and conflicts with "Palette restriction" ("crisp, not pixelated") and with the "rotate smoothly" wording of "Turntable motion reflects state". A and B only amend "smoothly".
- Recommended for the prototype: A, B and C side by side.
- DECIDED (maintainer, 2026-12-13, from prototype `55-label-step.gif`): variant B, S = 24 (15° steps at 13.3 Hz; the strobe changes on every other label step), under the GOVERNING RULE (the prototype is the floor). The maintainer first leaned towards A (S = 12), so the live check shows A next to B in the real app, which differ by one constant, to confirm. C (the raster label) is rejected: the spec conflicts above no longer apply, and R2-1's clip stays the label mask.
  - (a) Reference: `elepe-work/g3/round2/55-label-step.gif` and `55-frame7.png`.
  - (b) Shortcuts not to reproduce: none for A and B (they were computed exactly); C's crude raster is irrelevant.
  - (c) Acceptance criteria:
    - one constant, `S = 24`, sets the label step; `angle = floor(phase · S) · 360 / S`;
    - the label angle changes only on a label step and is still between steps (no per-frame interpolation);
    - every strobe change falls on a label step (one strobe change per two label steps); sheen and rings unchanged;
    - the label stays the vector `CenterLabel`, clipped by the `label-ring` hole at every step;
    - reduced motion: a still label.
  - (d) Acceptance: a real-app capture at the prototype's frames and scale, side by side with `55-label-step.gif`, with A (S = 12) shown next to B, before maintainer approval; a visible regression blocks.
  - Rate confirmed (maintainer, 2026-12-13): the disc stays at 33 1/3 rpm (`REVOLUTIONS_PER_SECOND`, `spin.ts`), because the maintainer wants it realistic; the label, strobe and sheen keep one rate and one step clock. `55-label-step.gif` plays 11 % fast (30 ms GIF frames instead of 33.3 ms, so one turn takes 1.62 s instead of 1.8 s), so the real app is the reference for speed, and the re-timed `elepe-work/g3/round2/55b-33rpm-real.gif` shows the true rate. The capture in (d) is compared with `55b-33rpm-real.gif` for speed and with `55-label-step.gif` for look.
- Spec impact: "Turntable motion reflects state" replaces "rotate smoothly" with "turns in 15° steps with the strobe".

**R2-D6 Arm float.**
- Intent: a subtle wobble or float, like a real arm. Today the arm is static.
- Current rate: the groove pose follows progress only (`groovePose`): one pose, about 1 art px of stylus travel, every ~28 s on a 15-minute side.
- Variants:
  - A (Recommended for the prototype): eccentric sway. A real record that sits off-centre swings the arm once per turn, so the pose is `groovePose ± 1` over a turn: [0, +1, 0, −1], one per quarter turn (2.2 changes/s), on R2-D5's disc step clock, clamped to grooves 0 to 32.
  - B. Lift float: once per turn the shadow alternates between the B2 frame and a frame swept from 1 to 3 px. Needs new `arm-shadow` frames and approval.
  - C. Both.
- Conflict: A conflicts with G3 D2 (the stylus exactly on a ring at a track change). The stylus is on the ring on average and crosses it twice per turn; judged on the prototype.
- Only while playing; none under reduced motion.
- DECIDED (maintainer, 2026-12-13, from prototype `57-arm-lift.gif`): variant B2, under the GOVERNING RULE (the prototype is the floor). Variant A (the pose sway ±1, `56-arm-float.gif`) is rejected as "too much", so the G3 D2 conflict above no longer applies. The arm never moves. Once every two turns (about 3.6 s, on R2-D5's disc step clock) its shadow lifts 1 px, as if the arm rose a hair, then settles. Measured in B2 (5.68b, 2026-12-13): the lift is held for a whole turn every two turns (disc steps 24 to 47 of the 48-step cycle), and it rises and settles in one step each; the GIF governs over the words "then settles".
  - (a) Reference: `elepe-work/g3/round2/57-arm-lift.gif` and `57-frame.png`; the `arm` part of its generator under `elepe-work/tools/`. The lift's length and its settle follow the GIF frame for frame.
  - (b) Shortcut not to reproduce: the prototype translated the whole shadow 1 px, which opened a 1 px gap between the arm and its shadow. The real version draws new `arm-shadow` frames, one lifted frame per playing groove pose, where the shadow is stretched 1 px outward and stays contiguous with the arm.
  - (c) Acceptance criteria:
    - in every lifted frame, no background pixel lies between the arm's outline and its shadow (the sheet test checks each lifted frame against its arm pose);
    - the stylus pose never changes because of the float: on every frame `arm.pose` is the `groovePose` of the position, and only the shadow frame differs;
    - one lift per two turns, phased on the disc step clock;
    - only while playing: none when cued, with the needle up, in runout, or during a sequence; none under reduced motion;
    - the lifted frames stay inside `SHADOW_BOX` and both shadow clips (shade off the platter, ink on it).
  - (d) Acceptance: a real-app capture over at least one lift, at the prototype's frames and scale, side by side with `57-arm-lift.gif`, before maintainer approval; a visible regression blocks. The regenerated `arm-shadow` sheet needs maintainer art approval (`art:approve arm-shadow`) before its commit.
  - (2026-12-13, amended at the 5.68e art gate) The float is unchanged: the SEATED arm over the stretched shadow, the seated silhouette swept by offsets 1 to 3 minus the seated arm's pixels; these are frames 38 + k of `arm-shadow`, drawn only under the seated arm. R2-D12 does NOT reuse them: its needle-up ground shadow is a separate set (frames 71 + k; see R2-D12). This supersedes the earlier "one shared lifted shadow frame" note.
  - Slice: the float frames landed in 5j-5 (5.68e, approved 2026-12-13); the float behaviour goes to 5j-5b (`feat/m1-device-22`).

**R2-D7 Lift-first hint.**
- AMENDED (maintainer, 2026-12-13): the key pulse is two flashes (2 frames pressed, 2 released, 2 pressed, about 0.5 s) that a press restarts, capped at three flashes in any one second (task 5.66r).
- Intent: a subtle hint when an action needs the needle lifted (the sleeve back, or a side change, while playing): "Lift the needle first…". It must not invade the screen.
- Today the bay is simply not offered while playing (`available` in `TurntableView`), so a click does nothing and says nothing.
- Proposal:
  - the bay stays a button while playing, `aria-disabled="true"`, with the description "Lift the needle first";
  - a press shows that line in display row 2 for 3 s, through the existing notice path (polite, not an alert);
  - it also pulses the Drop/Lift key's pressed frame for 2 frames, pointing at the remedy.
- Alternative: a one-line tag above the bay (it covers art).
- Copy and pulse are PROTOTYPE FIRST, with the vocabulary check. R2-D4 helps, since it frees row 2 of the clock.
- DECIDED (maintainer, 2026-12-12, approving the prototype): the proposal above, as written. The bay stays a button with `aria-disabled="true"` and the description "Lift the needle first"; a press shows "Lift the needle first." in row 2 for 3 s, polite and not an alert, and the Drop/Lift key shows its pressed frame for 2 frames (a pulse); under reduced motion there is no pulse and the text still shows. The one-line tag above the bay is rejected. Slice 5j-3b (moved out of 5j-3 by the size checkpoint 5.66i), task 5.66j to 5.66l.
- GOVERNING RULE (the approved prototype is the floor): reference `elepe-work/g3/round2/48-hint-mock.png` (raw capture `47-hint-raw.png`). Acceptance: a real-app capture of the hint at the prototype's scale, side by side with `48-hint-mock.png`, at the 5j-3b live check; a visible regression blocks.

**R2-D8 Same-disc side change.**
- Intent: A↔B flips the record in place on the platter, with no trip into the sleeve and out again.
- Code today:
  - A same-disc change is already an in-place `flip`: `transitionFor` tells the discs apart with `discOf`, and `sequenceFor` (case `flip`) plays the arm to rest, 6 `flip` frames (0.5 s), then the arm onward.
  - Only a disc change slides to the bay and back (`changeDisc`).
- ANSWERED (maintainer, 2026-12-12): the behaviour is right. A→B flips in place, and A→C changes the disc. The maintainer still finds the flip animation itself poor ("la animación está mal"). The item becomes a redesign of the flip look, PROTOTYPE FIRST, starting from the A→B proposal below. The A→C look follows R2-D2 and R2-D3.
- (Was pending) which change the maintainer saw.
  - If A→C: it works as designed, and its look follows R2-D3.
  - If A→B: the flip is too quick to read, or the sleeve's return before it (the G3 D3 order) reads as a trip into the sleeve. Proposal then: lift for 2 frames (R2-D2's drop shadow opening 0 → 2), the 6 `flip` frames held for 2 ticks each (1 s), drop for 2; about 1.3 s plus the arm.
- DECIDED (maintainer, 2026-12-13, from prototype `58-flip.gif`): the direction is approved, under the GOVERNING RULE (the prototype is the floor). Sequence: lift 2 px with a shadow (2 frames, R2-D2's drop shadow); squash the REAL record, rings and label, 100 % → 70 % → 35 %; the edge (an `ink` band with a `mist` highlight); widen 35 % → 70 % → 100 % showing the other side; drop (2 frames). About 1.3 s, each squash step held 2 ticks (about 167 ms at 12 fps); the arm stays at rest as today.
  - (a) Reference: `elepe-work/g3/round2/58-flip.gif`, `58-frame0.png` and `58-frame.png`; generator `elepe-work/tools/flip-proto.py`. Frame counts and holds follow the GIF.
  - (b) Shortcuts not to reproduce: the mirrored side-A image used as side B; the label downscaled to the art grid.
  - (c) Acceptance criteria:
    - the first half (100 % to 35 %) shows the rings of the side that was up (`seen.before`); after the edge the rings are the NEW side's, built from its own track durations (`ringRadii`), never the side-A rings mirrored. A test with two sides of different radii checks each half's ring set;
    - the centre label keeps full vector resolution while squashing: a `scaleX` transform on the vector `CenterLabel`, never rasterised, clipped by the squashed `label-ring` hole; hidden on the edge frame;
    - the squashed record, rings and label ring are whole art pixels in the four tones on every frame;
    - the arm pose and lever do not change during the flip;
    - reduced motion: the new side at once.
  - (d) Acceptance: a real-app capture of an A→B and a B→A flip at the prototype's frames and scale, side by side with `58-flip.gif`, before maintainer approval; a visible regression blocks. The new and regenerated sheets need `art:approve` before their commit.

| Squashed record on the art grid | Tradeoff | Decision |
|---|---|---|
| Pre-drawn squash frames, generated per width: `flip` regenerated as the body at 70 % and 35 % plus the edge, lit like the `record` sprite (no mirror), so widening lands on the `record` sprite; a new `rings-squash` sheet with one 1 px `shade` ellipse per ring radius (26 to 58) per width (70 %, 35 %; 66 frames); `label-ring` gains its two squashed frames, and the label clip follows each squashed hole | More sheet frames and approvals; the rings are composed at runtime from each side's own radii, exactly as `RingsLayer` does today | Chosen: whole art pixels, four tones, hash-pinned and approved like every sheet, and side-correct rings by construction |
| Runtime CSS `scaleX` of the `record` and `rings` sprites | No new art | Rejected: a non-integer scale resamples pixel art off the art grid (blur or uneven pixels), against "whole art pixels" and the palette rule |
| Runtime canvas drawing of squashed rings | No sheet | Rejected: a second drawing path outside the generated, approved sheets |

The label is the one runtime-scaled layer, because it is vector and exempt from the four-tone rule (covers and labels are).

**R2-D9 Window size option.**
- Intent: in Settings, the multiples that fit, the largest by default, remembered ("buena implementación"). It also settles R2-5 for good.
- Proposal:
  - `Preferences` gains `windowScale: number | null` (null means the largest that fits), with its ts-rs binding and `preferences.json` entry; the defaults do not change.
  - The Settings panel gains a "Window size" row with one key per multiple that fits (`aria-pressed`, a radio-like group).
  - Rust applies the choice in `preferences_set` through `Fit`, with no new webview permission.
  - `refit` (R2-5) uses min(remembered, largest that fits) and keeps the choice when a smaller monitor forces less.
- Pending sub-choice: whether 1x is offered when 2x fits. Recommended: no, offer 2x to 4x; 1x stays automatic when nothing larger fits, as today, because text clips at 1x.
- Prototype: the Settings panel at 2x and 4x with the new row and its bounds.
- DECIDED (maintainer, 2026-12-12, from a prototype in the live Settings panel): option A, one Settings row like the existing toggle rows, "Window size" with the current multiple on the right ("3x"); each press moves to the next multiple that fits, largest first and wrapping (e.g. 3x, 2x, 3x). Rejected: B, a label with one key per multiple. 1x is not offered (the recommended answer to the sub-choice): it stays automatic only when nothing larger fits. The choice is remembered; a smaller monitor shrinks the window and the larger one brings the chosen size back.
- GOVERNING RULE (the approved prototype is the floor): reference `elepe-work/g3/round2/54-size-proto.png`. Acceptance: a real-app capture of the Settings panel with the "Window size" row at the prototype's scale, side by side with `54-size-proto.png`, before maintainer approval; a visible regression blocks.
- Task-phase decisions (sdd-tasks, 2026-12-12; no product choice; they supersede the "Proposal" bullets above where they differ):
  - The row is a native button, not `role="switch"` or `aria-pressed` (two states) and not a radio group (the rejected option B). The current size is in its accessible name ("Window size 3x"; the value span is not `aria-hidden`), an `aria-describedby` sentence says what a press does and a polite `sr-only` status says the new size once the window has it. With nothing to choose it is `aria-disabled` and keeps focus.
  - One source of truth in Rust: a read-only app command `window_sizes` answers the multiples that fit (2 up to the largest that fits, largest first, never 1, empty when only 1x fits). The UI shows the multiple the window has (`innerWidth / 200`), never the stored choice.
  - `windowScale` is `null` for "the largest that fits"; cycling to the largest stores `null`; a value outside 2 to 4 reads as `null`. `Fit` takes the smaller of the choice and the largest that fits in `place`, `scale_factor_changed` and `refit`, so R2-5's re-fit on focus and move also brings a chosen size back on a larger monitor.
  - The webview gets one app-command permission (`allow-window-sizes`, a read) and no window permission; the `core:` permission list is unchanged.
  - Open for the maintainer (tasks 5.67, "Questions"): what the row does when only one size fits (Recommended: stays, `aria-disabled`); whether a window that grows past the work area is moved back inside (Recommended: yes, as an extra task after the live check); whether choosing the largest is stored as automatic (Recommended: yes).
- DECIDED (maintainer, 2026-12-13, all three Recommended options):
  - Q1: when only one size fits (a small laptop at 2x, or only 1x), the row stays, shows the multiple the window has and is `aria-disabled`, so Settings looks the same on every display and the feature stays discoverable.
  - Q2: yes. A size that pushes the window past the work area moves the window back inside, as the extra task 5.67h, decided before the live check so the check covers it. The `Surface` trait gains `position()`, `work_rect()` and `set_position()`. A pure rule `position_inside` shifts the window per axis only as far as it must, and a window larger than the work area aligns its top left to the area's, so the top bar stays reachable. `choose` and `refit` call it with the new target size, before `set_inner_size` and with no `Fit` lock held, so the window grows in place and never shows past an edge. `place` (the hidden first show) and `scale_factor_changed` (Windows' own resize rectangle) are not changed.
  - Q3: choosing the largest multiple stores `null` (automatic), so a larger display later grows the window and cycling back to the largest is the way back to the default.
- Spec: app-shell "Settings panel", "Integer scaling" and "Display preferences persist" (written, G3 round 2, 2026-12-12).

**R2-D11 At most two discs (sides A to D).** Decided (maintainer, 2026-12-12, accepting the orchestrator's proposal).
- Intent: albums split into A, B, C and D only; E and F are unnecessary.
- Today: `pack_durations` (`crates/elepe-core/src/packing/mod.rs`) takes the smallest even side count that admits a packing within the 22-minute limit. An album over about 88 minutes therefore gets E, F and beyond (a live library album of 17 tracks and 93 minutes packed into 6 sides, see apply-progress), up to Z.
- Rule:
  - a record has at most 4 sides;
  - an album that fits 4 sides of 22 minutes keeps today's packing: 2 or 4 sides, balanced, with a blank final side when there are fewer tracks than sides;
  - an album that does not fit is pressed on exactly 4 sides with the limit lifted, by the same smallest-sum-of-squares rule with ties to the earliest cuts. No track is ever cut or dropped.

| Decision | Choice | Rejected | Why |
|---|---|---|---|
| Where the cap lives | A constant `MAX_SIDES: usize = 4` in `packing`, applied in `pack_durations` | A `max_sides` field on `PackingPolicy` | No caller needs another value. The side limit is a parameter only so tests can use small numbers, and the small-case properties already reach the cap often (limits 1 to 60, up to 10 tracks). `PackingPolicy::new` and `DomainError` stay unchanged |
| Overflow packing | `balanced_cuts(durations, 4, u64::MAX)`: every segment is feasible, so only balance decides | Cap at 4 and keep the limit for the first sides (overflow on D); drop tracks | Balanced sides read as a real double LP. The rule reuses the existing optimiser and oracle |

- Sketch:
  ```rust
  let (total_sides, limit) = if minimum <= MAX_SIDES {
      (2 * minimum.div_ceil(2), limit)
  } else {
      (MAX_SIDES, u64::MAX) // the limit is lifted, never a track
  };
  ```
- Edge cases:
  - Overflow implies more than 4 tracks (each track alone is always feasible, so `minimum` ≤ n). Four sides are then all filled, with no blank.
  - A single overlong track: 1 side minimum, so A holds it and B is blank, as today.
  - Fewer than 4 tracks: never overflows; today's rules (A and B, or A to D with a blank D for three oversized tracks) hold.
  - Five oversized tracks of equal length: A, B and C hold one each and D the last two (equal cost, earliest cuts).
- `label`: its range is index 0 to 3, 'A' to 'D' (`const LABELS: [char; MAX_SIDES]`). The fallback to the replacement character beyond Z goes. The module doc (rule 3), the `Side.label` and `SidePlan` docs ("an even number of sides, at most four") and the ts-rs doc of `SideView.label` follow (bindings regenerated).
- UI: no code change is required.
  - Side keys: `sideKeyWidth` already counts A to D. A four-side record is one row on one page (`sideKeyPages(box(4))` at 2x pixel).
  - Disc grouping: `discOf` (`turntableState.ts`, `transitions.ts`) and `byDisc` (`SideChooser`) return discs 1 and 2 only. The motion's disc change (A/B ↔ C/D) is unchanged.
  - Sleeve layout: `SleeveView` pages at most 4 side groups. Lifted sides are longer, so they take more pages, which the pager already handles.
  - `layout.json` holds no per-side sizes, so there is nothing for E or F to remove. The side-key paging branch of `sideKeyPages` (more than two rows) is no longer reached by a real album. It stays (generic and tested; removing it costs about 150 deleted lines for no listener gain), and a later cleanup may remove it.
  - Longer sides change nothing structural: rings, groove poses and the clock scale with the side's duration. The plate counter's 100-minute fallback (R2-D4) covers very long sides.
- Stored history: plans are computed on demand, never stored. `side_sessions.side_label` is `TEXT NOT NULL` with no check, and the history view shows albums, not side letters, so rows recorded as E or F stay readable and untouched. No migration.
- Tests (STRICT TDD, `packing/properties.rs` and `packing/tests.rs`):
  - `check_invariants`: at most 4 sides; the limit rule only when `minimum_sides` ≤ 4, otherwise exactly 4 sides with no blank;
  - the oracle caps at 4 and uses an unlimited limit on overflow;
  - 'a 93-minute album of 17 tracks is pressed on four sides';
  - 'five equal oversized tracks: the last two share side D';
  - 'never a side after D' (property over album-sized inputs);
  - UI `bounds.test`: 'a four-side record lays its side keys on one row and one page at 2x to 4x in both faces'.
- Files: `crates/elepe-core/src/packing/mod.rs`, `properties.rs`, `tests.rs`, `crates/elepe-core/src/model/side.rs` (docs), the `SideView` DTO doc and binding, `ui/src/bounds.test.ts`. About 200 authored lines.
- Spec: side-packing "Even side count" (cap and overflow rule), "Side limit and ordering", "Oversized track" and the "Property" scenario; new scenarios "An album longer than four sides of 22 minutes is pressed on four longer sides", "Five oversized tracks" and "Never more than two discs" (written, G3 round 2, 2026-12-12).

**R2-D12 Needle lift look.**
- Intent: when the needle is lifted, the platter slows down (its 0.9 s spin-down, `SPIN_DOWN_S`, `spin.ts`), but the arm shows no lift: only the cue lever and the target light change (`armTuple`, `frames.ts`: `needle_up` keeps the groove pose and the seated shadow). The maintainer wants the lift to be seen.
- History: G2 had lifted shadow frames (k = 2 and k = 3, G2 round 2 decision 6). G3 dropped them for P2 (B2: "the same shadow in every state"), because those frames left a 1 px gap between the arm and its shadow. R2-D6's technique (lifted `arm-shadow` frames stretched outward, contiguous with the arm) removes that gap.
- Amendment of G3 (maintainer, 2026-12-13): "ahora sí podemos dibujar bien la sombra, por eso la decisión anteriormente tomada no tiene validez". G3 P2 and the Tonearm "Lift cue" and "Shadow layer" rows carry an "amended by R2-D12" note; their history stays.
- DECIDED (maintainer, 2026-12-13, from prototypes `69-needle-lift.gif` and `70-needle-arm.gif`): variant A3, under the GOVERNING RULE (the prototype is the floor) and the TIMING SLACK rule.
  - Shadow (AMENDED, maintainer, 2026-12-13, at the 5.68e art gate: "A3 faithful"): while the needle is up (`needle_up`), the shadow stays on the GROUND. It is the SEATED arm's silhouette swept by offsets 0, 1 and 2 (toward (2, 2)), minus the LIFTED arm's pixels. Offset 0 fills the pixels the lifted headshell vacates, so no gap opens between the arm and its shadow; near the pivot the frame equals today's B2, and at the headshell the only separation is the arm's own 1 px rise.
  - Why: in the approved prototype A3 (`70-needle-arm.gif`; generator `needle-arm-proto.py`, `sreach = 2`), the shadow stays on the ground. The earlier wording here ("the 1 px lifted frame, the same stretched, contiguous frame as R2-D6, reaching offset 3", that is a lifted shadow of reach 3 plus the lifted arm) doubled the separation at the headshell to the rejected 2 px look. It was an orchestrator relay error, caught when apply measured the A3 generator (5.68c).
  - Arm: the HEADSHELL END rises 1 px toward the light (up-left, the reverse of the shadow's (1, 1) step), with the pivot fixed. This is a new "lifted" `arm` frame per groove pose, redrawn from geometry in `ui/scripts/art/tonearm.mjs`, never a shifted or cut bitmap. The displacement is distributed smoothly along the tube, as a tilt about the pivot projects. As built (5.68d, measured): 0 up to s = 5 (`LIFT_FROM`, so the pivot cap, the yoke, the stem and the counterweight stay exactly as drawn), rising linearly with s, and exactly 1 px from s = 77.9 (`LIFT_TO`, the headshell's back corner, 1.1 px before the collar's end because the headshell is angled to the tube) to the needle. `tonearm.mjs` gains a `lift` parameter (0 seated, 1 lifted) applied in the inverse mapping before `sample(s, n)`, so the outline rule, shading and half-tone run unchanged on the lifted shape.
  - Rejected: 2 px ("demasiado sombra, muy grueso"); A2, the whole arm moving 1 px, which moves the pivot (physically wrong; it reads as a jump); A, the shadow only, since the maintainer wants it plus a subtle arm movement.
  - Timing: the lift happens during the spin-down after Lift (the `lift` transition, `transitions.ts`); it settles on Drop (the `drop` transition). Measured in A3 (5.68c): the rise and the settle are each ONE step (the lifted look is up one tick after the Lift and seated one tick after the Drop); the earlier "settles faster than the rise" applied only to the rejected 2 px panel of `69-needle-lift.gif`. The step order and holds follow `70-needle-arm.gif` (A3) as floors with slack, on the 12 fps step clock (`FRAME_MS`).
  - Reduced motion: the lifted look at once on Lift and the seated look at once on Drop, with no transition.
  - Not while cued at rest: the rest pose (34) is off the record, so it keeps its seated frames.
  - Open default (sdd-tasks states it; vetoable at the live check): the lifted look exists only in `needle_up`, at groove poses 0 to 32. Runout (pose 33) has the needle down (lever down), so it stays seated. When a lifted arm swings back to rest (needle up, then the sleeve back or a side change), the arm settles to its seated frame before the first swing pose, because the swing (35 to 37) and rest poses get no lifted frames.
- Shadow frame rule (SUPERSEDED, maintainer, 2026-12-13, at the 5.68e art gate; the planned fallback of a second set is confirmed): the two shadows are separate sets. The R2-D6 float is unchanged: the SEATED arm over the stretched shadow (the seated silhouette swept by offsets 1 to 3, minus the seated arm). The R2-D12 needle-up shadow is the ground shadow above (offsets 0 to 2, minus the lifted arm), drawn under the LIFTED arm. The earlier rule (one shared lifted frame per groove pose that subtracts only the pixels both arms cover) passed both contiguity tests, but under the lifted arm it showed the reach-3 shadow, the rejected 2 px look.
- Sheets as built and approved (maintainer, 2026-12-13, task 5.68e):
  - `arm`: 71 frames in a 94 x 121 cell, anchor (77, 22); 0 to 37 the poses; 38 + k the lifted arm of groove pose k (k = 0 to 32). Pixel hash `e074ae951853...`.
  - `arm-shadow`: 104 frames in a 97 x 124 cell on the arm's anchor; 0 to 37 the B2 shadow of each pose; 38 + k the float of groove pose k (R2-D6); 71 + k the needle-up ground shadow of groove pose k (R2-D12). Pixel hash `267640fe1085...`. Only the float reaches offset 3, the third extra column and row of the cell.
  - Addressing: the arm frame is `pose`, or `38 + pose` when lifted; the shadow frame is `pose`, `38 + pose` for the float, or `71 + pose` with the needle up; a non-groove pose has only its own frame. The two sheets no longer have the same frame count: `LIFTED_FIRST` (38) is shared, and `UP_FIRST` (71) addresses the needle-up set.
  - Previews, under `elepe-work/g3/round2/`: `72-gate-compare.png`, `72-gate-zoom.png`, `73-in-context.png` and `73-zoom-tube-headshell.png`.
- (a) References, under `elepe-work/g3/round2/`:
  - `69-needle-lift.gif` and `69-frame-up.png`: 1 px versus 2 px, shadow only;
  - `70-needle-arm.gif` and `70-frame-up.png`: A, A2 and A3;
  - `70-zoom-cut.png`: the A3 shortcut.
  Generators: `elepe-work/tools/needle-lift-proto.py` and `elepe-work/tools/needle-arm-proto.py`.
- (b) Shortcuts not to reproduce:
  - A3's prototype cut the arm sprite at 55 % of its length and shifted the far part, which left a visible step (a jog and a broken outline) in the tube; see `70-zoom-cut.png`;
  - the prototype base is a playing capture, so the lever and the light did not change; the real version changes them as today;
  - A3 drew its shadow from the unmoved silhouette with no offset 0, so the pixels the moved part vacates (75 at pose 16) show bare background; the real ground shadow fills them (offset 0).
- (c) Acceptance criteria:
  - the lifted `arm` frames are drawn from geometry and have no step or broken outline in the tube; a sheet test checks the outline continuity of every lifted frame (one continuous 1 px `ink` outline, as the seated invariant);
  - the pivot and the base pixels are identical between each lifted frame and its seated frame;
  - the headshell is offset exactly 1 px toward the light, and no tube pixel moves by more than 1 px;
  - the needle-up ground shadow is contiguous with the lifted arm: no background pixel lies between them, it fills every pixel the lifted arm vacates and it holds none under the lifted arm (checked per groove pose);
  - anti-thickness guard: needle-up shadow pixels never pass offset 2 of the seated silhouette (each lies 0, 1 or 2 px down and right of a seated arm pixel, and none reaches the cell's third extra column or row), so the rejected 2 px look cannot return (tested);
  - the stylus pose (`groovePose`) does not change: `arm.pose` is the same in `needle_up` as in `playing` at the same progress; only the frame variant differs;
  - the lifted frames stay inside the `arm` frame or its documented growth, `SHADOW_BOX`, and both shadow clips (`shade` off the platter, `ink` on it);
  - the lever and the light still change as today;
  - R2-D6's float applies only while playing, so the two never stack: in `needle_up` the shadow is the R2-D12 ground shadow (frame 71 + pose) and never an R2-D6 cycle;
  - reduced motion: no transition frames.
- (d) Live check: a real-app capture of a Lift and a Drop at the prototype's scale, side by side with `70-needle-arm.gif`, before maintainer approval; a visible regression blocks. The new lifted `arm` frames and the needle-up `arm-shadow` frames need `art:approve arm` and `art:approve arm-shadow` before their commit (done 2026-12-13: `arm` `e074ae951853`, `arm-shadow` `267640fe1085`, committed with 5.68e).
- Spec impact: app-shell "Turntable motion reflects state" (or the tonearm requirement that states the lift cue) gains a scenario: lifting the needle shows the arm raised (headshell 1 px toward the light, ground shadow) and dropping it settles the arm; the "same shadow in every state" wording is amended. (2026-12-13) The written scenario "The needle lift is seen on the arm and its shadow" still says "the shadow shows the 1 px lifted frame"; it must be amended to the ground shadow (offsets 0 to 2 minus the lifted arm).
- Slice (checkpoint 5.68j, maintainer, 2026-12-13): the `lift` geometry (5.68d) and the approved art (5.68e) are in 5j-5 (`feat/m1-device-21`); the needle-up behaviour (the `needle_up` frame tuple, the Lift and Drop steps, reduced motion) goes to 5j-5b (`feat/m1-device-22`) with R2-D6's float, because both choose frames of the same two sheets and must never stack.

**R2-D13 Label colours (cover-derived palette).**
- Report (maintainer, 2026-12-13): labels pick the wrong colours. BALLIN DE VERDAD, where a rose suit is what stands out ("claramente el color que sobresalta es el rosa"), gets a cream, black and grey-brown label (`#ccc7bd`, `#24221e`, `#8f6f6b`); other albums likewise.
- Cause (verified by the orchestrator, running today's `palette.ts` on 30 real shelf covers): `medianCut` (`ui/src/features/turntable/label/palette.ts`) splits each box at its median, so all 8 boxes hold the same number of points (12.5 % each) and the "dominant" (the heaviest after `merge`) is picked by the tie-break of `heaviest` (lightness, then a, then b), not by area. Box averaging also dilutes a vivid accent into its neighbours: BALLIN's rose becomes `#825353` and is not even chosen.
- Scope: only the extraction inside `extractPalette` changes. Unchanged (amended at the 5.71g live check, see "Input amendment" below): the input (the cover read at `READ_SIZE` 64 by `loadCoverPixels`, then today's `downsample` to OKLab points with `GRID` 32, so 1,024 points for a 64 x 64 read); `toLab`, `toHex` and `distance`; the `Palette { colors, monochrome }` contract and `FALLBACK`; the session cache (`createPaletteSource`) and `useCoverPalette`; `labelFor` (the archetype and the colour roles by album-id seed); `CenterLabel`, the vector label and its R2-1 clip.
- DECIDED (maintainer, 2026-12-13, "Sí, vamos con eso", from prototype `77-label-colors-v2.png`, with the brightness refinement prototyped as v3, `78-label-colors-v3.png`, which the maintainer confirms at the live check), under the GOVERNING RULE: v3 is the floor. The TIMING SLACK rule does not apply: nothing here is timed.
  1. Clusters: k-means in OKLab on the downsampled points, k = 10. Deterministic init: the first centre is the point of median lightness (points stable-sorted by L ascending, index floor(n / 2)); each next centre is the point with the largest minimum distance to the centres so far (the first such point, in point order, wins ties); stop early when that distance is below 0.02. Then 15 Lloyd iterations: assign each point to its nearest centre (the lowest centre index wins ties), then move each centre to the mean of its members; an empty cluster keeps its centre. Members and shares come from the last assignment; share = members / points; clusters with share 0 are dropped.
  2. Salience: keep the clusters with share >= 0.03; salience = share x (0.25 + chroma / 0.08), where chroma = hypot(a, b) of the centre; stable sort by salience, descending.
  3. Selection, on the cluster centres: colour 1 is the most salient. Colour 2 is, among the other kept clusters at OKLab distance >= 0.12 from colour 1, the one with the largest |L - L1| (light/dark contrast, so the label stays legible; ties keep salience order). Colour 3 is the next most salient kept cluster at distance >= 0.12 from both chosen. Fewer colours when none qualify.
  4. Shown colour ("the face of a cluster", v3): a chosen cluster whose centre chroma is >= 0.04 and that has at least 4 members is shown as the mean of the top half of its members ranked by chroma + 0.5 x L (stable ascending sort; the members from index floor(m / 2) up). A near-grey or tiny cluster is shown as its centre. Selection still uses the centres; only the shown colour changes. Why: the shadows inside a coloured area no longer darken the accent, and greys are untouched. BALLIN's rose goes from v2 `#a44a5a` to v3 `#aa485b` (the cover's rose pixels have median `#a93c53`, so v3 is faithful); LOS FLAVORZ `#e75f59` to `#f3605a`; Tranki, Todo Pasa `#de2058` to `#ea1755`; the grey covers (5202, CONCRETO, TRES CREUS, Please Behave Radio Vol.1, House Of Balloons) are identical in v2 and v3.
  5. Monochrome keeps today's rule, applied to the new candidates. Today `monochrome` is true exactly when the contrast loop finds no second colour (no swatch with share >= 0.02 lies 0.12 or more from the dominant); the palette is then the dominant and the dominant at 0.6 x L (`DARKER`, a and b kept); an empty or fully transparent read gives `FALLBACK`. Now it is true exactly when step 3 finds no colour 2 (no kept cluster, share >= 0.03, lies 0.12 or more from colour 1's centre); the palette is then the shown colour 1 and that colour at 0.6 x L, a and b kept. `FALLBACK` is unchanged. So `labelFor` still gives `mono` to the covers where nothing contrasts with the leading colour, and to no other. A uniform cover gives the same `Palette` as today (one cluster, whose mean is today's box mean, summed in the same order).
  - Correction to the brief (verified in `compare.json` and `compare3-0.5.json`): TRES CREUS, Please Behave Radio Vol.1 and House Of Balloons are NOT monochrome today. Today's code gives each three colours and `monochrome: false` (`#f1f2ed #0e181f #838788`, `#ffffff #000000 #686868`, `#d9d9d9 #1f1f1f #727272`); v3 gives them two, two and three colours, still not monochrome, because black and white contrast. None of the 30 shelf covers is monochrome under either algorithm. Grey covers do not keep today's hexes either (5202: today `#242322 #b9b9b9 #666565`, v3 `#282625 #c1c1c1 #4b4943`); "identical" holds between v2 and v3 only. Criterion (c) is written accordingly.
  - Accepted with the decision: the share floor for every colour rises from 2 % to 3 % of the downsampled points, so a cover whose only contrast covers 2 to 3 % now gets `mono`.
- Determinism and exactness: no randomness (`Math.random`, a seedless or time-based init). Sums and means run in point order, as the prototype's filter then reduce, and every distance uses today's `distance` (`Math.hypot`), so the implementation can match the prototype's hexes exactly. One assignment pass per iteration that accumulates per-cluster sums in point order is allowed: it adds the same floats in the same order as the prototype's per-cluster filter.
- Performance: 1,024 points x 10 centres x 15 iterations, about 150,000 distances plus the init, once per album; the result stays cached for the session by `createPaletteSource`, as today. Guide: under 5 ms per cover in the webview, noted once at the live check, not a CI gate.
- (a) References, under the session workspace `elepe-work/`:
  - `g3/round2/78-label-colors-v3.png` (v3, the floor), `g3/round2/77-label-colors-v2.png` (v2, the approved direction) and `g3/round2/76-label-colors.png` (today's output, the bug);
  - reference code `labels/proto3b.mts` run with `MIXL=0.5` (v3; the `face` function) and `labels/proto2.mts` (v2); outputs `labels/compare3-0.5.json` and `labels/compare2.json`; today's output in `labels/compare.json`;
  - real cover fixtures `labels/raw/<albumId>.rgba` (64 x 64 RGBA, PIL BILINEAR from the 300 px Spotify covers), the covers in `labels/covers/*.jpg`, ids and titles in `labels/shelf.json`.
- (b) Shortcuts not to reproduce, each guarded by a test that rejects it:
  - median cut with equal-weight boxes (every cluster the same share): shares must follow the areas;
  - colour 1 chosen by area alone, so a large grey field wins;
  - a chromatic cluster shown by its whole mean, the dark rose (BALLIN must give `#aa485b`, not `#a44a5a`);
  - colour 2 chosen by salience instead of lightness contrast;
  - any randomness: `Math.random`, a seedless or time-based init.
- (c) Acceptance criteria (the slice's tests, in `label/palette.test.ts`):
  - deterministic: the same pixels give an identical `Palette` twice in one run, and the fixture hexes are constants, so across runs too;
  - a synthetic cover with a vivid accent of about 15 % (today's `RED`, chroma about 0.2) over a NEUTRAL grey field (R = G = B) returns the accent as colour 1. The field must be neutral: the accent leads when share x (0.25 + chroma / 0.08) beats the field's, so an 85 % cream field of chroma 0.03 would rightly win;
  - colour 2 is the max-|ΔL| candidate: in a synthetic cover where the second most salient cluster is close to colour 1 in lightness and another qualifying cluster is much lighter or darker, colour 2 is the latter;
  - monochrome: today's outputs for two uniform covers (one chromatic, such as `RED`, and one grey) are pinned as constants BEFORE the change and still pass after it; today's tests "flags a near-monochrome cover and adds a darker tone for the fine line" and "treats an empty or fully transparent image as monochrome" pass unchanged;
  - real-cover fixtures, copied into the repo as `ui/src/features/turntable/label/fixtures/<albumId>.rgba` (16,384 bytes each, about 96 KB in all; `*.rgba binary` added to `.gitattributes`): BALLIN DE VERDAD `4HPYO1GUQAP77kq7sC0WvS`, 1000mg `0hytP3RZLub19AIeoiykuw`, LOS FLAVORZ `22BVJ7Phbagnr8hhECDzqk`, Underwater `4CD94BoI6vtgW8FRcqb08Y`, TRES CREUS `3XBIEuPt853rX8Fn5DbG5s` and Please Behave Radio Vol.1 `3RZUXlDgrgHwFmCtn93Nku`. Each gives exactly the v3 hexes of `compare3-0.5.json`, which the orchestrator hands to apply, with `monochrome: false`. Rule: exact hex match to the prototype output, or document the difference and stop for a maintainer decision; never a tolerance;
  - at most 3 colours; colours at least 0.12 apart in OKLab, checked on synthetic covers made of uniform areas (there the shown colour equals the centre); the fixtures are pinned by exact hex;
  - today's tests that encode median-cut behaviour are updated, never deleted. Expected: "picks up a small accent against a large field" draws its light patch on 3.6 % of the pixels, about 2.6 % of the block-averaged points, under the new 3 % floor; its patch grows to at least 5 % of the points and its intent stays.
- (d) Live check: the maintainer looks at real labels in the app, at least BALLIN DE VERDAD, 1000mg, LOS FLAVORZ, Tranki, Todo Pasa and one grey cover (5202 or CONCRETO), next to `78-label-colors-v3.png`. The webview reads the cover through its own canvas scaling, not PIL BILINEAR, so a hex may differ by a few units from the fixtures: the fixtures pin the algorithm, the live check pins the look. A visible regression against v3 blocks. (Superseded by the input amendment below: the live input now equals the fixtures' input, so live hexes must equal `compare3-0.5.json` exactly.)
- Input amendment (maintainer, 2026-12-13, at the 5.71g live check). Supersedes "Unchanged: the input" in Scope and the "few units" allowance in (d).
  - Evidence (orchestrator, measured live in the WebView2 app via CDP): 16 of the 30 shelf covers give live palettes that differ from v3 (good kid's colour 1 turns grey-green instead of blue; BALLIN's rose is `#a13e51` instead of `#aa485b`; Porque Puedo and Cuban Linx get a near-black or maroon third colour); sheet `g3/round2/79-label-colors-live.png`. Live extraction takes 9 to 25 ms per cover, once per album, cached.
  - Cause: the input raster, not the algorithm. On identical input the code matches the prototype for all 30 covers. The canvas `drawImage` downscale from 300 to 64 differs from PIL `Image.resize((64, 64), BILINEAR)` by a mean of 3.6/255 per channel on 1000mg, enough to change the clusters. The webview's full-size decode (`drawImage` at natural size, then `getImageData`) is byte-identical to PIL's decode of the same 300 px Spotify JPEG (3 covers: mean 0, max 0), and PIL BILINEAR applied to those webview pixels gives the fixtures exactly (mean 0, max 0).
  - DECIDED (the maintainer chose the recommended option): `loadCoverPixels` draws the cover at its natural size (`naturalWidth` x `naturalHeight`), reads it with `getImageData`, and downsamples it to `READ_SIZE` x `READ_SIZE` (64 x 64) in its own code with Pillow's BILINEAR resample, bit-exact, in a new pure module `ui/src/features/turntable/label/resample.ts`. The `CoverDom` seam's `createContext` takes the canvas width and height. Everything after the read (`downsample` with `GRID` 32, `extractPalette`, the session cache) is unchanged.
  - The resample follows Pillow's `Resample.c` (`ImagingResample`, `precompute_coeffs`, `normalize_coeffs_8bpc`):
    - separable, two passes: horizontal (input width to 64) into a uint8 intermediate, then vertical (input height to 64); a pass whose input and output sizes are equal is skipped, so a 64 x 64 image is returned unchanged (identity);
    - per axis, in doubles: scale = in / out, filterscale = max(scale, 1), support = 1.0 x filterscale, triangle filter f(x) = 1 - |x| for |x| < 1, else 0; for output index i: centre = (i + 0.5) x scale, xmin = max(trunc(centre - support + 0.5), 0), xmax = min(trunc(centre + support + 0.5), in); the weight of input x in [xmin, xmax) is f((x - centre + 0.5) / filterscale) (`Resample.c` multiplies by the reciprocal `ss = 1.0 / filterscale`; apply uses the source's exact form), the weights are summed in x order and each is divided by the sum;
    - fixed point: PRECISION_BITS = 22; coefficient = trunc(k x 2^22 + (k < 0 ? -0.5 : 0.5)); each output channel accumulates from 1 << 21, adds coefficient x input in x order, shifts right by 22 and clamps to 0..255. Every intermediate stays below 2^31, so JS number arithmetic is exact;
    - channels: R, G, B and A are resampled independently with the same coefficients. Opaque covers are the supported case (Spotify covers are JPEGs, alpha 255), where Pillow's RGBA to RGBa premultiply and back is the identity, so the result equals Pillow's. A translucent cover is not alpha-weighted as in Pillow, so its read may differ from Pillow's; a fully transparent image stays fully transparent, so `FALLBACK` still applies.
  - Acceptance:
    1. unit test (`label/resample.test.ts`): a deterministic synthetic 300 x 300 RGBA pattern (alpha 255, built by the same formula in the test and in the script) resampled by `resample.ts` equals, byte for byte, a committed 64 x 64 fixture `label/fixtures/resample-300.rgba` (16,384 bytes) made by Pillow `Image.resize((64, 64), Image.BILINEAR)`; the generating script is committed next to it (`label/fixtures/make_resample_fixture.py`) with the Pillow version it ran on; a 64 x 64 input is returned unchanged;
    2. live check: the live palettes of all 30 shelf covers equal `compare3-0.5.json` exactly (the orchestrator runs it via CDP); any difference is documented and stops for a maintainer decision, never a tolerance;
    3. the existing `coverPalette` tests are adapted (the fake `CoverDom` now draws at natural size and the read is resampled), never deleted.
  - Performance: the full-size read and the resample run once per album and stay cached by `createPaletteSource`; the time per cover is noted at the live check, not a CI gate.
  - Size: about 150 to 200 authored lines (`resample.ts` about 70, `coverPalette.ts` about 15, tests about 60, the script about 25); the fixture binary is not authored lines.
  - Governing rule: v3 stays the floor; this makes the live input equal to the prototype's, so the fixtures pin the algorithm and the live check pins the same hexes.
- Size: no new art, no Rust, no IPC change. About 300 to 350 authored lines (`palette.ts` about +90 and -60, tests about 200, `.gitattributes` 1); about 450 to 600 at history rates. The binary fixtures are not authored lines.
- Spec impact: app-shell "Cover-derived centre label": "the dominant colour plus one or two that contrast with it" becomes the most salient colour (area weighted by chroma) plus a light/dark contrast colour and optionally one more distinct colour, never a rainbow; `mono` stays for near-monochrome covers (nothing on the cover contrasts with the leading colour); a scenario for the leading accent is added. sdd-spec writes it.
- Slice: 5j-5d, a new small slice on branch `feat/m1-device-23` (base `feat/m1-device-22`), placed before 5j-5c by the maintainer on 2026-12-13, so 5j-5c, 5j-6 and 5j-7 move to `-24`, `-25` and `-26`. It depends on nothing else in round 2. (Later, checkpoint 5.68p, maintainer, 2026-12-13: 5j-5e, split out of 5j-5c, took `-25`, so 5j-6 and 5j-7 moved again to `-26` and `-27`.)

### Slicing (authored lines; history runs 1.5 to 2x high)

| Slice | Branch (base) | Content | Estimate | Gate |
|---|---|---|---|---|
| 5j-1 | `feat/m1-device-16` (`feat/m1-device-15`) | R2-1 (after the probe), R2-8, R2-8b and R2-D10 (added at the live check), R2-5, R2-4 column per group, R2-7 | ~800 (R2-8 ~300, R2-5 ~200, R2-1 ~180, the rest ~120); 1,200 to 1,600 at history rates; R2-8b adds ~250 and R2-D10 ~60 | live check at 2x and 3x; R2-6 explained |
| 5j-2 | `feat/m1-device-17` (`-16`) | R2-2 and R2-4 date, as decided | ~300 to 450 | the two decisions |
| 5j-3 | `feat/m1-device-18` (`-17`) | R2-D11 first (no prototype gate, own commits), then R2-D4 counter (plate font, plate glass with CRT and `plate-frame`, `chassis` plate face, plate moved), R2-3 | ~1,150 to 1,400 before the move (R2-D11 ~200, R2-D4 ~800 to 900, R2-D7 ~150 to 250); 1,908 measured at the checkpoint after R2-D4 (2026-12-13), so measured plus ~300 for R2-D7 passed 1,700 and R2-D7 moved to slice 5j-3b (task 5.66n) | `chassis` and `plate-frame` approval (D4 content, separator and rect are decided; D7 decided 2026-12-12) |
| 5j-3b | `feat/m1-device-19` (`-18`) | R2-D7 "Lift the needle first" hint (the bay while a side plays, the key pulse), moved out of 5j-3 by the checkpoint; R2-8c, the fader's idle fallback prefers the last level seen for that device (adapter only, added at the 5j-3 live check) | ~380 to 420 (R2-D7 ~260 to 300, R2-8c ~120); ~520 to 680 at history rates | the live check items (7), (8) and (10) of 5.66m (D7 decided 2026-12-12, R2-8c 2026-12-13) |
| 5j-4 | `feat/m1-device-20` (`-19`) | R2-D9 window size | ~500 to 700; about 1,000 by subtask (tasked 2026-12-12), checkpoint after the Rust half; 5.67h (Q2, 2026-12-13) adds ~120 | D9 decided 2026-12-12; capture vs `54-size-proto.png` (governing rule) |
| 5j-5 | `feat/m1-device-21` (`-20`) | R2-D5 (the disc step clock), the `lift` parameter of `tonearm.mjs` (R2-D12 geometry) and the approved art: `arm` 71 frames, `arm-shadow` 104 frames (the R2-D6 float and the R2-D12 needle-up sets); closes now (checkpoint 5.68j, maintainer, 2026-12-13) | 1,111 authored lines measured at checkpoint 5.68j | D5 decided 2026-12-13; `arm` and `arm-shadow` approved 2026-12-13; capture vs `55` / `55b`, A next to B (governing rule) |
| 5j-5b | `feat/m1-device-22` (`-21`) | R2-D6 float and R2-D12 needle-up behaviour (frame selection on the disc step clock, the Lift and Drop steps, reduced motion); no new art | set in `tasks.md` | D6 and D12 decided 2026-12-13; captures vs `57` and `70` (governing rule, timing slack) |
| 5j-5d | `feat/m1-device-23` (`-22`), placed before 5j-5c (maintainer, 2026-12-13) | R2-D13 label palette; no art | set in `tasks.md` | D13 decided 2026-12-13; live check of real labels vs `78-label-colors-v3.png` |
| 5j-5c | `feat/m1-device-24` (`-23`) | R2-D8 sheets (`flip`, `rings-squash`, `label-ring` squash frames) and the flip sequence (5.68k to 5.68o); split at 5.68o / 5.68q (checkpoint 5.68p, maintainer, 2026-12-13) | 1,561 authored lines measured at checkpoint 5.68p (2,561 projected for the whole of R2-D8) | D8 decided 2026-12-13; sheet approvals (D8's sheets, given); the UI gates; no live capture of its own (nothing draws the flip until 5j-5e) |
| 5j-5e | `feat/m1-device-25` (`-24`), split out of 5j-5c at checkpoint 5.68p (maintainer, 2026-12-13) | R2-D8 engine and scene: the engine carries the squash, and the scene draws the squashed record, rings, lift and the squashed vector label (5.68q to 5.68s); no new art | ~960 to 1,280 | capture vs `58-flip.gif` (governing rule, timing slack) |
| 5j-6 | `feat/m1-device-26` (`-25`) | R2-D2, R2-D3, disc change | ~1,300 to 1,700; splits into 5j-6a (motion model, `record-size` sheet, tests) and 5j-6b (dim, cover travel, scene layers) if the checkpoint passes 1,700 | D2 and D3 decided 2026-12-13; sheet approval; capture vs `59-load-eject.gif` (governing rule). (Superseded by round 3, 2026-12-15: built as one PR of about 5,200 lines; R3-1 to R3-8 follow in 5j-6b and 5j-7, see "G3 round 3 amendments", Slicing) |
| 5j-7 | `feat/m1-device-27` (`-26`); `-28` (`-27`) since round 3 | R2-D1 crate; R3-7 joins it (round 3, 2026-12-15) | ~350 to 500; 900 to 1,200 with R3-7 | D1 decided 2026-12-13; capture vs `60-crate.gif` (governing rule) |

After 5j-1, the order follows the maintainer's answers and the prototypes. Slices 5j-3 to 5j-7 depend on one another only as listed below, so they may be reordered, and the stack bases follow the order.

The stack has twelve PRs (checkpoint 5.68j, maintainer, 2026-12-13, which split 5j-5 three ways; R2-D13 added 5j-5d, placed before 5j-5c by the maintainer on 2026-12-13; checkpoint 5.68p, maintainer, 2026-12-13, split 5j-5c into 5j-5c and 5j-5e): 5j-1, 5j-2, 5j-3, 5j-3b, 5j-4, 5j-5, 5j-5b, 5j-5d, 5j-5c, 5j-5e, 5j-6 and 5j-7, on `feat/m1-device-16` to `feat/m1-device-27`. If 5j-6 splits into 5j-6a and 5j-6b at its checkpoint, 5j-6b and 5j-7 shift one branch number. (Round 3, 2026-12-15: thirteen PRs; 5j-6 did not split, the new 5j-6b holds round 3 on `-27`, and 5j-7 moves to `-28`.)

Dependencies:
- R2-3 on R2-D4.
- R2-D7 is easier after R2-D4, which frees row 2.
- (Withdrawn: R2-4 took option A.) R2-4 option B on R2-D4 route A (the pixel webfont).
- R2-D11 depends on nothing; R2-D4's 100-minute fallback covers the longer sides it allows.
- R2-5 before R2-D9, which extends `refit`.
- R2-D3 on R2-D2 (its reverse); the disc change and R2-D8's lift and drop reuse R2-D2's sub-sequences.
- R2-D6 on R2-D5 (one disc step clock).
- R2-D12's look on the 5j-5 art and `lift` geometry. (Amended 2026-12-13 at the 5.68e art gate: R2-D12 no longer reuses R2-D6's frames, since the two shadows are separate sets; their behaviour still ships together in 5j-5b, because the float must never run with the needle up.)
- 5j-5b on 5j-5 (the disc step clock and the approved `arm` and `arm-shadow` sheets); 5j-5c stacks on 5j-5b by order only.
- 5j-5e on 5j-5c (the approved `flip`, `rings-squash` and `label-ring` squash sheets and the flip sequence).
- (Withdrawn 2026-12-13: C rejected.) R2-D5 variant C replaces R2-1's clip.
- R2-D8's squashed label ring and label clip extend R2-1's clip to the squash widths.
- R2-8 depends on nothing; R2-8b on R2-8; R2-8c on R2-8b (landed in 5j-1) and on nothing in 5j-3b, so it can be done before or after R2-D7.
- R2-D13 depends on nothing (palette extraction only), so 5j-5d can sit anywhere in the stack.

Threat matrix: N/A. No routing, shell, subprocess, VCS automation or process-integration boundary.

Risks:
- R2-1's cause is unproven until the probe. If the in-SVG clip still leaks, the fallback is R2-D5's raster label (C). (Superseded: the root cause is proven and fixed in the clip, and C is rejected 2026-12-13.)
- R2-8 makes the snapshot's `volume` optional, which touches every snapshot fixture.
- R2-8b relies on Spotify accepting a volume change by `device_id` on an inactive device (UNVERIFIED until the 5j-1 live check).
- R2-5 grows the window on focus after a work-area change. The listener may notice a jump, but it is what the spec asks.
- R2-D2 and R2-D3 add a sheet and about 2.4 s to every load and eject. A disc change grows from about 1 s to 2.7 s.
- R2-D4 route A adds a font build step and a dev dependency (`opentype.js`, API unconfirmed until RED), and the font must build to the same bytes every time.
- (Resolved 2026-12-12) R2-D4's vertical rect: the pixel probe found the key's outer ink at y 256 to 283, as in `layout.json`, so the plate keeps y = 262. The separator is decided (3-wide "/").
- R2-D11 lifts the 22-minute limit for albums over four sides, so sides of 30 minutes or more appear; the plate and the sleeve pager already handle them.
- R2-D5 and R2-D6 amend approved G3 points: P1 (the smooth label) and D2 (the stylus on the ring). (2026-12-13: only P1 is amended; B2 never moves the stylus, so D2 holds.)
- (2026-12-13) The governing rule makes each prototype a floor: where the generated sheets or the real timing cannot match a GIF, the slice stops for a maintainer decision rather than shipping below it.
- (2026-12-13) R2-D8 adds about 70 sheet frames (`rings-squash` alone is 66 record-sized frames) and three approvals; R2-D6 adds one float `arm-shadow` frame per playing groove pose (frames 38 to 70).
- (2026-12-13) R2-D12: the `arm` sheet gains about 33 lifted frames (one per groove pose), which makes the `arm` approval stale; `tonearm.mjs` geometry gains a `lift` parameter, and the sub-pixel displacement along the tube must still round to a continuous outline at every groove angle. (Resolved 2026-12-13: the outline and tube tests pass at all 33 groove poses, 5.68d; at the 5.68e art gate the maintainer chose "A3 faithful", so `arm-shadow` has two separate sets of 33 frames, 104 in all, and the shared shadow frame rule is superseded.)
- (2026-12-13) The `arm` (71) and `arm-shadow` (104) frame counts now differ, so the old "as many shadow frames as arm frames" pin is gone; 5j-5b must address the needle-up set through `UP_FIRST` (71), and a wrong offset would show the float under the lifted arm (the rejected reach-3 look). Frame-tuple tests guard each state.
- (2026-12-13) The app-shell scenario "The needle lift is seen on the arm and its shadow" still says the shadow shows "the 1 px lifted frame"; it must be amended to the ground shadow before 5j-5b's behaviour tests are written from it.
- (2026-12-13) R2-D12 and R2-D8 together made 5j-5 the largest art slice of the round. (Resolved at checkpoint 5.68j, maintainer, 2026-12-13: 1,111 authored lines measured; 5j-5 splits three ways into 5j-5, 5j-5b and 5j-5c, see the slicing table.) (Again at checkpoint 5.68p, maintainer, 2026-12-13: 1,561 authored lines measured for 5j-5c against `feat/m1-device-23`, 2,561 projected, past 1,700; 5j-5c splits at 5.68o / 5.68q into 5j-5c (sheets and flip sequence) and 5j-5e (engine squash and scene, ~960 to 1,280), see the slicing table.)
- (2026-12-13) The TIMING SLACK rule makes every prototype duration a lower bound; a capture that runs faster than its prototype fails, so timing tests assert minimums, not equalities.
- (2026-12-13) R2-D13: exact hex match with the prototype depends on summing in point order and measuring with `Math.hypot`, as the prototype does; the live webview reads covers through its own canvas scaling, so live hexes may differ by a few units from the PIL-made fixtures (resolved at the 5.71g live check: the cover is now resampled like PIL, bit-exact, so live hexes must match exactly); the 3 % share floor (2 % today) moves covers whose only contrast covers 2 to 3 % to `mono`.

## G3 round 3 amendments (2026-12-15)

The maintainer tried the load and the eject on the real app (5.69q) and decided R3-1 to R3-8. This section says how to build them. It supersedes R2-D2 and R2-D3 where they differ. The GOVERNING RULE and the TIMING SLACK of round 2 apply.

References, all under `elepe-work/g3/round2/` (read-only): `93-trip-final-12fps.gif`, `93-strip.png`, `93-plan.json` (every tick of the load) and `93-shelf-C2.png`. Generators, under `elepe-work/tools/round3/` (read-only): `final.py`, `trip2.py`, `shelf2.py`. `59-load-eject.gif` is superseded where it differs.

### Approach

**One owner per phase.** At rest, the panel draws the crate's cover and the scene draws the seated record and the bay's cover. On every tick of a trip, the trip overlay draws the cover and the disc, above the dither and the panel. Both owners draw the same picture at the same box on the two ticks either side of a hand-off, so a hand-off changes no pixel.

| Item | Decision | Why | Rejected |
|---|---|---|---|
| Rings in flight | New `rings-size` sheet: one circle per DIAMETER, shared by every disc size | 82 frames cover all sizes | One frame per radius and size (about 400 frames); circles drawn at run time (leaves the approved-art rule) |
| Spindle | New `spindle` sheet, one fixed layer under the record | It can never travel, squash or turn | Painting it into `chassis`: it could not be drawn crisp in the seated record's hole above the dither |
| Holes | Cut in the art and in the label's clip path | Shows what is really behind | Painting a "hole" over the label |
| Dissolve | A 4 x 4 Bayer mask on a box around the real panel | The real text and keys dissolve; no copy to keep in step | A screenshot or a second crate |
| Panel timing | Mask and `hidden` written from the motion frame, in the same draw as the overlay | A React commit can land a tick late, which is today's empty tick | React state per tick |
| Crate state | The album on show lives in the shelf store, by id | An eject must be able to set it, also after a restart | `useState` in `CrateView` |

### Art (one approval session, four sheets)

| Sheet | Change | Frames |
|---|---|---|
| `label-ring` | The three caps are removed; the interior is clear | 3 of 39 x 39 |
| `record-size` | 12 discs, then their 12 label rings without caps (`fillGaps` stays) | 24 of 125 x 125 |
| `rings-size` (new) | 1 px `sage` circles, diameters 34 to 115, frame = diameter - 34 | 82 of 125 x 125 (10,250 px wide, like `arm-shadow`) |
| `spindle` (new) | Today's cap, pixel for pixel (`spindleDiameter(39)` = 5) | 1 of 5 x 5 |

- Unchanged: `record`, `rings`, `rings-squash`, `flip`, `sheen`, `chassis`. No other item of the round needs art.
- Every shape has the parity of its disc, sits at `cellOffset(n)` and shares the disc's middle. An even circle is the edge of `roundMask`; an odd one is `circlePoints`. The odd diameters 53 to 115 must equal the `rings` frames pixel for pixel.
- `rings-size` stays under 16,384 px wide, the usual texture limit.

**Discs.** `DISC_SIZES` = 82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123; 125 is the `record` sprite. The plan's 83 and 124 are dropped on purpose: their label rings would be 25 and 38 px, between neighbours of 26 and 39, so the label would shrink for one tick while the disc grows. Tick 1 holds 82 and tick 13 is already 125, each within 1 px of the formula. The label rings are then 26, 26, 27, 29, 29, 31, 32, 34, 34, 36, 38, 39, 39, 39 and never shrink.

| Grow tick | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| size @ x, y | 82 @ 18, 207 | 84 @ 15, 201 | 87 @ 13, 193 | 91 @ 12, 181 | 95 @ 11, 168 | 99 @ 11, 154 | 104 @ 11, 139 |

| Grow tick | 8 | 9 | 10 | 11 | 12 | 13 | 14 |
|---|---|---|---|---|---|---|---|
| size @ x, y | 108 @ 12, 125 | 112 @ 13, 111 | 116 @ 14, 98 | 120 @ 14, 86 | 123 @ 15, 78 | 125 @ 15, 72 | 125 @ 16, 70 |

With t = i / 14 and h = smoothstep(t), the middle is x = 63 + 15.5 h - 62 (t³ - 2t² + t), y = 250 - 117.5 h, and the box is `discBox(size, middle)`. x falls to 11 and then rises, with no step back, so there is no jitter. The table is the contract; a test pins it.

**Hole sizes** (`spindleDiameter(labelSize(n))`): 4 at 82 and 84; 3 at 87 to 99; 4 at 104 to 120; 5 at 123 and 125. The step between 3 and 4 comes from parity and is also in the prototype. Squashed holes are 4 and 2 columns wide, the silhouettes of today's squashed caps.

### R3-1 Rings in flight

- `motion/rings.ts`: new pure `flightRings(radii, size)`. Diameter = (2r + 1) x size / 125, rounded to the parity of `size`, and never smaller than the same ring had at the previous flight size. Neighbours keep a diameter gap of 4, which leaves one clear pixel between two lines. They are nudged apart, and merged only when they do not fit, with the same method as `ringRadii` (extract the shared helper). The band at 82 holds 11 rings at that gap, so a side of 12 rings or more loses some on the smallest discs and has them back as it grows (corrected 2026-12-16; it read "about 17").
- `TripOverlay` gets two sets of ring layers, leaving and arriving, chosen by `frame.outgoing` as in the scene. Extract the `seen` / `before` logic of `SceneView` into one hook, `useSideRings(shown)`, used by both (`shown` is the kept record view of R3-3). At 125 the overlay uses `RingsLayer`; below 125 it writes the `rings-size` frame and the disc's box.
- Order in the disc group: shadow, body, rings, sheen (125 only), label, label ring, spindle.
- `incomingAt("changeDisc")` becomes the first tick of the arriving exit (trip tick 25 of 48).
- Remove `Trip.rings`. Rings show whenever the disc shows. If the sides are still unknown when the 1.5 s wait ends, the disc flies without rings and they appear when the data arrives.

Acceptance: on every disc tick the overlay draws the expected ring count for that size, 1 px lines, none touching; the leaving side's rings up to change tick 24 and the arriving side's from tick 25.

Do not: scale `rings`; show rings only at 125; use the new side's rings on the leaving disc because the state already changed.

Tests: `rings.test` (parity, gap, growth, 17 rings at 82), `rings-size.test`, `transitions.test` (incoming index), `TripOverlay.test` (ring frames on every tick of the three trips).

### R3-2 Spindle and holes

- Scene order: chassis, bay, mat, flip shadow, **spindle**, record and everything above it. The layer sits at (76, 130), 5 x 5. It is not a `scene__disc`, takes no `--lift`, has no frame to write and is never hidden.
- Empty platter: the spindle is on the `ink` platter at rest and on the `shade` mat during a trip. Seated record: it shows through the hole, with the same pixels as today. Flip: the record rises over it, and the squashed hole shows whatever part of the spindle is behind it.
- Trip: the flight hole shows the deck under it, dithered like the rest. The overlay has its own crisp copy of the spindle, drawn whenever the 125 disc is on its seat, at (16, 70), whatever its shadow: grow tick 14, both landing ticks and the dim ticks, and the same ticks of an eject and of a disc change (settled 2026-12-16 by the orchestrator; with "only at shadow 0" it turned from dithered to crisp two ticks after the disc arrived). On grow tick 13 the 125 disc is one pixel off and has no copy. The reason: the seated record is never dithered and its hole is part of it. The shadow keeps the disc's own frame, so it has no ink inside the hole.
- `labelClip.ts`: each path gets the hole's rows as extra rectangles and the `<path>` gets `clipRule="evenodd"`. The hole comes from `roundMask(spindleDiameter(n))`, or from the squashed ellipse. The clip stays on the layer that does not turn, so the hole is still while the label turns. Build each path from `drawRing(n)` and the squash recipe instead of drawing whole sheets at module load.
- The label on the back of the sleeve has no clip and does not change.
- Decision 2026-12-16 (orchestrator, at the 5.72a art gate): the full ring, `label-ring` frame 0, paints the 20 diagonal-gap pixels `ink`, as the flight rings do (`fillGaps` moved to `label-ring.mjs`, `drawRing` fills at every size, so `record-size` is unchanged). On the seat the platter behind is ink, so nothing shows; on grow ticks 13 and 14 and while landing the 125 disc is off its seat over a dithered deck and the gaps would glint for a tick. The squashed frames have no such gap.

Acceptance: at 125 the clip's hole is exactly the spindle's silhouette; at each of the 13 sizes and 2 squashes no label, ring or disc pixel falls in the hole; the spindle's element never changes during a flip or a trip.

Do not: paint the hole over the label; put the clip on the turning element; move the spindle with the record; leave a cap in any sheet.

Tests: `label-ring.test` and `record-size.test` (interior clear), `spindle.test` (equals the old cap), `labelClip.test` (hole = cap silhouette at every size), `SceneView.test` (order and no class `scene__disc`).

### R3-3 Dither and dissolve

Trip model (`trip.ts`):

```ts
interface Trip {
  dim: number;          // 0 to 16
  shelf: number;        // 0 to 16: how much of the panel is drawn
  cover: (Rect & { ring: boolean }) | null;
  disc: TripDisc | null;
  away: boolean;
}
```

| Load ticks | `dim` | `shelf` | Cover (ring) | Disc |
|---|---|---|---|---|
| 1 to 6, dim in | 1, 3, 4, 5, 7, 8 | 13, 11, 8, 5, 3, 0 | crate picture (ring) | none |
| 7 to 14, cover | 8 | 0 | crate to bay (ring) | none |
| 15 to 17, hold | 8 | 0 | bay (ring) | none |
| 18 to 25, out | 8 | 0 | bay (ring) | 82, behind the cover, shadow 0 |
| 26 to 39, grow | 8 | 0 | bay (ring) | table above, above the cover, shadow 2 |
| 40, 41, land | 8 | 0 | bay (ring) | 125, shadow 1, then 0 |
| 42 to 47, dim out | 7, 5, 4, 3, 1, 0 | 0 | bay (no ring) | 125, shadow 0, `away` false |

An eject is the reversed list. A disc change is the reverse of ticks 18 to 41 followed by ticks 18 to 41, with `dim` and `shelf` 0: 48 ticks. The constants become `DIM_TICKS` 6 and `GROW_TICKS` 14.

- **Level of the panel.** `MotionStep` and `MotionFrame` get `shelf`. Outside a trip it is 16 with no record and 0 with one. The eject's arm steps are 0 and its final step is 16. A load that replaces another record without an empty platter between them has `shelf` 0 on every tick: no shelf was showing.
- **Mask.** New pure `motion/bayer.ts`: `bayerTile(level)` returns a 4 x 4 SVG data URI. A cell is lit when its matrix entry is below the level. A test compares its matrix with `BAYER4`. The tile is 4 art px wide and anchored on art pixel (0, 0). The dither and the panel use it.
- **Stage.** New `scene/PanelStage.tsx`, rendered by `TurntableContainer` between the view and the overlay. `App` passes the panel as a prop. The box covers the whole device (no pointer events of its own), so the mask needs no offset. In the same motion draw as the overlay it writes `hidden` (level 0), the mask (1 to 15) or no mask (16). React must not own that `hidden`.
- **Top edge.** The arm reaches two rows above the panel and the prototype dissolves from row 62. The stage therefore also holds a strip of the `chassis` sprite, rows 62 and 63, x 10 to 189. At 16 it matches the chassis and covers the arm's two rows; while dissolving it uncovers them cell by cell.
- **Assistive technology.** The stage is `inert` from the React state: a record is on, or an eject runs. The panel is drawn, but cannot be reached, for the whole dissolve.
- **Stacking.** Panel stage z 3, trip overlay z 4, settings z 5 (R3-8). The panel now also covers the cue lever and the target light (z 2).
- **Never dithered.** The overlay draws the cover and the whole 125 record, `sheen` included, above the dither through the last dim tick. `labelAngle` and `sheen` come from the same frame as the scene's. The strobe band outside the record is dithered, as in the prototype. Pin with a test that the arm and its shadow at rest do not meet the record's circle; they would be covered if they did.
- The display (its text and its progress bar) switches with the state and is not part of the stage. It is the only thing on the deck that does.
- **The deck stays drawn until the shelf covers it.** Today an eject empties the actions strip, the plate's counter and the Drop key on its first tick, because the state has no record any more. One mechanism fixes the three: `TurntableContainer` keeps the last record view in a new hook, `useShownRecord(state, motion.busy)`.
  - It returns the record state while there is one. When the record goes, it returns the last one until the engine is no longer busy, so through the arm's swing, the trip and the first whole tick of the panel. It lets go in a layout effect that runs after `useMotion` has seen the new state. The keys are therefore never unmounted for one render, and an eject with no trip (reduced motion, or before the landing) lets go at once.
  - It replaces the separate `kept` copies in `SceneView` and `TripOverlay`. `TurntableView` gets it as `shown`, beside `state`.
  - From `shown`: the strip's keys, the plate's counter and the Drop key's transport. From `state`: the display, the heading, the spoken clock, the live regions, the bay's button and every `inert`.
  - `RecordBody` is split so that the strip's keys (the `Actions` part of `CuedView`, `NeedleUpView` and `RunoutView`) render without the display's and the spoken parts.
  - While `shown` is only kept, the strip is drawn but `inert`, so nothing in it can be pressed, reached or announced. The counter is `aria-hidden`, as always, and it is frozen. The Drop key follows R3-8.
- **On a load** the strip and the key are there from tick 1, under the panel at level 13. The counter needs the sides, so `turntableStore.load` asks for them (a local read) together with the load, and `apply` uses them if they have arrived. The load never waits for them. Only a late answer or a load from outside can still make the counter appear during a trip.
- **Focus on an eject.** The pressed key sits in the strip, which becomes `inert`. In the same commit the existing effect moves focus to the turntable's heading, which says "The platter is empty". If the Drop key has the focus instead, it keeps it: the effect skips that case during an eject. When the trip ends, focus goes to the crate's cover key (R3-6). It never rests on `body` or on an inert key.

Acceptance:
- the levels above, in order, with the cover's box constant on ticks 1 to 6; no dithered pixel in the cover or the record on any tick; no pixel above row 16 changes; whole art pixels at 2x, 3x and 4x;
- from the press of the eject key until the panel is whole, the strip's keys, the plate's counter and the Drop key are drawn as they were on every tick, under the dither and the returning shelf; on a load they are drawn from tick 1. Apart from the display, nothing on the deck vanishes or appears by itself during a trip, save the counter in the late-answer case above.

Do not: use opacity, or the old 2 x 2 tiles; anchor the mask on the panel's own corner; unmount or copy the panel; toggle `hidden` from React; keep a separate copy of the last record for each control; feed the kept view to the display or a live region.

Tests:
- `bayer.test`, `trip.test` (the whole table), `PanelStage.test` (mask, `hidden` and `inert` per tick).
- `useShownRecord.test`: kept through an eject, released when busy ends, at once with no trip, replaced by a new record.
- `TurntableView.test`: with `state` idle and `shown` a cued, needle-up and run-out record, the same strip keys and counter are drawn, the strip is `inert`, a press sends nothing, and the display says the platter is empty.
- `turntableStore.test`: the sides are asked with the load and are in the first record state when they came first; a slow or failed answer does not delay the load.
- `App.motion.test`: replaces the two cases that expect the panel hidden during dim in and dim out; on every eject tick the strip's key element and the counter's text equal those before the press, and focus goes from the key to the heading to the crate's cover; on every load tick with the sides ready, the strip's key and the counter are drawn.

### R3-4 One line, 47 ticks

- `growTicks()` returns the 14 boxes of the table. The exit does not change. The 125 disc is no longer always on its seat (tick 13), so the overlay's 125 layers take their position from the disc's box.
- `loadTrip` is 47 ticks, about 3.9 s. `LOAD_WAIT_MS` and the wait on the last hold tick (trip tick 17) do not change. On a long wait everything stands still with the cover on the bay.

Acceptance: 47 ticks for a load and an eject, 48 for a disc change; no disc step longer than 13.5 px; sizes never shrink on a load; only sizes that have a frame.

Do not: interpolate at run time with CSS; add a 24 fps clock; shorten the hold.

Tests: `trip.test` (boxes, centre step, reversal), `useMotion.test` (the wait holds tick 17).

### R3-5 The sleeve is one object

**Cause.** After the last trip tick the engine shows the `final` step for a whole tick: `trip` is null, so the overlay's cover is gone, but `busy` is still true, so `App` keeps the panel `hidden`. That is the empty tick. The panel then goes from `hidden` to shown, and the browser restarts the CSS animation `crate-in` on `.crate__page`. That is the 8 px slide.

**Fix.**
- The `final` step has `shelf` 16, so the panel is whole on the very tick the overlay lets go.
- `crate-in` plays only under `data-flip`. `flipTo` sets it. The end of the animation, hiding the panel and any change of album from outside clear it. 5j-7 then deletes the CSS animation.
- `crateCoverRect(m)` returns the PICTURE: the button's box less 1 px per side. The overlay's ring is outside it, on the button's own border.

| Hand-off | Tick before | Tick after |
|---|---|---|
| Crate to trip | panel 16, its cover | panel 13, masked; overlay draws the same cover and ring over it |
| Trip to rest, load | overlay: bay cover, record, spindle; `dim` 0 | scene: the same pixels |
| Rest to trip, eject | scene; the arm is at rest | overlay: the same pixels; `dim` 0 |
| Trip to crate | panel 13, masked; overlay cover and ring | panel 16, its cover; overlay empty |

- The sides are not known on tick 1, so today's moving cover would be an empty box. `App` passes `coverOf(albumId)` from the shelf store. The overlay and the scene use `sides?.image_url ?? coverOf(id)`, and the overlay keeps its first URL for the whole trip.

Acceptance: in a capture from the cover's arrival to 12 ticks after the eject, the cover's region is identical on every sample. The same holds from 2 ticks before a load to its tick 6.

Do not: hide the slide by delaying it; fade the cover; leave a 1 px difference for the ring to hide.

Tests: `crateLayout.test` (picture box), `App.motion.test` (a cover is drawn on every tick including the final one; no `data-flip` after an eject), `shelf.css.test` (no animation without `data-flip`).

### R3-6 Trips start and end on the shelf

- **State.** `shelfStore` gains `shown: { id, index } | null`, `flipTo(index)` and `returnToCrate(id)`. `CrateView` becomes controlled. When a new list arrives, the id wins; if it is gone, the index is clamped. A logout clears `shown`.
- `returnToCrate(id)` closes the open sleeve and shows `id`. If the list is loaded and has no such album, the crate keeps what it had. If the list is not loaded yet, the id is kept and resolved when it arrives.
- `App` creates the shelf store and passes it down. It calls `returnToCrate`:
  - on "Put on the turntable", before `turntable.load`, so the crate with that cover is on screen before tick 1;
  - while the platter holds album X, whenever X or the list changes. This covers a restart, an outside load and an album flipped away from. By the time of the eject nothing is left to close.
- **History.** It shows only while no record is on (`showHistory && !onPlatter`), and the flag is cleared when a record arrives. This reset does not go through `swap`, so it does not move focus.
- **Focus.** `useScreenFocus` keeps its rule: when the record has left, focus goes to the crate's cover key, or to the first operable key. It runs when `inert` is removed.
- **Album not on the shelf.** The eject runs in full to the crate's place. At rest the crate's own cover replaces the sleeve's: one visible swap, which the brief accepts. With an empty shelf the sleeve gives way to the message.
- If `turntable.load` fails, the listener is on the crate with the album on show and the error in its place.

Acceptance: from the open sleeve, from the history, after flipping elsewhere and after a restart, an eject ends on the crate with the platter's album, and focus is on a visible key.

Do not: send the album as a React `key` to reset the crate; change the crate at the end of the eject (it must be right before the dissolve begins).

Tests: `shelfStore.test`, `CrateView.test` (controlled), `App.panels.test` (the four starts, an album not on the shelf, a list that arrives late).

### R3-7 The shelf takes the whole body

- `layout.json`: new layer `shelf` {10, 64, 180, 231}, ending at 295 with the bay. `validateLayout` exempts it, and only it, from the end at row 234 and from the air and overlap checks against the deck it covers. `sleeveBack` and `settings` do not change.
- **Who uses it.** One full-height panel for every view (maintainer, 2026-12-15): the crate, its messages, the login gate, the open sleeve and the history. `panelRects.shelf`, `.sleeve` and `.history` are all the new rect, so the panel never changes size between views. `PANEL_INNER_HEIGHT` becomes `layers.shelf.h - 8` = 223, and `PANEL_INNER_WIDTH` (172) reads the same layer.
- **Who does not.** The turntable's own sleeve back keeps `panelRects.sleeveBack`, `sleeveCard` and `CARD_INNER_HEIGHT` 157. They derive from `sleeveBack`, not from `PANEL_INNER_HEIGHT`, so its pull-out and paging stay as they are. Settings keeps {10, 20, 180, 214}.
- **Capacities.** The formulas do not change; each value grows by 61 px. The gate and the shelf messages only gain room.

| Capacity (was → is) | 2x, 4x pixel | 3x pixel | 2x, 4x accessible | 3x accessible |
|---|---|---|---|---|
| Open sleeve (`sleeveCapacity`) | 70 → 131 | 95 → 156 | 65 → 126 | 90 → 151 |
| History (`historyCapacity`, no problem line) | 106 → 167 | 121 → 182 | 103 → 164 | 118 → 179 |
| History entries on a page with one heading | 5 → 9 | 10 → 15 | 5 → 8 | 9 → 14 |

- **Deck under the panel.** The opaque panel covers the volume, the key, the plate, the bay, the cue lever and the target light. With no record the bay is not a button and the key is only art, so the fader is the one control left: `TurntableView` makes it `inert` while there is no record (`record === null`), under all three views and the gate, and still while the sleeve back is out. The key that R3-8 keeps during an eject must stay outside that `inert`. In a dissolve the deck returns under the same cells.
- **Layout.** `crateLayout(m)` returns every rect, and CSS places them absolutely. The face is 229 px high (65 to 294). The cover keeps its present size at every scale, `146 - 4L`. Today that number is what is left of `PANEL_INNER_HEIGHT`; it must become its own formula, or the new height would blow the cover up to the panel's width. The four spaces share 229 - L - (6 + C + 4) - (2K + 8 + 2); spare pixels go to the lowest ones. The 8 is the gap between the key boxes, 6 px visible between their outlines; the 2 are the outer outlines.

| Metrics | L / K | Cover button (x, y, side) | Picture | Spaces | Announce y | Ledge y | Key rows y |
|---|---|---|---|---|---|---|---|
| 3x pixel | 9 / 13 | 45, 112, 110 | 46, 113, 108 (the plan) | 16, 16, 16, 16 | 81 | 222 | 243, 264 |
| 3x accessible | 10 / 14 | 47, 113, 106 | 48, 114, 104 | 16, 16, 16, 17 | 81 | 219 | 240, 262 |
| 2x, 4x pixel | 14 / 18 | 55, 119, 90 | 56, 120, 88 | 17, 17, 17, 18 | 82 | 209 | 231, 257 |
| 2x, 4x accessible | 15 / 19 | 57, 120, 86 | 58, 121, 84 | 17, 17, 18, 18 | 82 | 206 | 229, 256 |

- Rejected: 110 at 2x and 4x too. It leaves spaces of 12 or 13 px, less than the 14 or 15 px status line that has to fit in the lowest one.
- **Status line.** One line, centred in the lowest space, reserved even when empty. Nothing moves when it shows or clears.
- **Sleeves behind.** CSS boxes, no art: 3 px up and 3 px in per side (`sage` face, `mist` top edge), and 6 and 6 (`shade` face, `sage` top edge), each with a 1 px `ink` outline. Their number is min(2, albums after this one). It is one expression, so the honest ends are cheap.
- **Ledge.** 4 px high, 10 px wider than the cover per side: `ink` outline, one `mist` row, one `sage` row. Its top row is the cover's bottom edge. That line is the lip where R2-D1 A clips the dropping sleeve.
- The shelf panel's right and bottom edges are `mist`, as in the reference. The default `sage` edge would vanish on the chassis.

Acceptance:
- the numbers above;
- the panel has the same rect in the crate, the open sleeve, the history and the gate;
- no deck pixel shows beside, over or under it at rest in any of them, and Tab never reaches the fader there;
- with a record on and no panel open, the fader is operable again;
- the pager rows and Close of the open sleeve and the history rest at the bottom of the taller panel, at the same y on every page;
- the sleeve back and Settings are pixel for pixel as before;
- a capture at 3x beside `93-shelf-C2.png`.

Do not: measure the DOM; hide the deck with `display: none` (the dissolve needs it); let the status line push a row; change `sleeveBack` to get the new height (it would resize the sleeve back and its pull-out).

Tests:
- `crateLayout.test`: the layout table, and the cover at 90 / 110 / 90 and 86 / 106 / 86 with the new height.
- `bounds.test`: two heights as literals, 223 for the crate, the open sleeve, the history, the gate and the messages, and 162 for the sleeve back; the entries per page above.
- `layout.test.ts`: the new layer, its exemption, and `sleeveBack` and `settings` unchanged.
- `sleeveBackLayout.test`: stays green unedited (157).
- `App.panels.test`: one rect for the four views; the fader inert under each (today's case expects it operable under the shelf and the history) and operable with a record on; the "no panel past row 234" case keeps only the sleeve back and Settings.
- `SleeveView.pin.test`, `HistoryView.pin.test` and `AuthView.test` read the constant and follow it.

### R3-9 The crate's texts, its keys and Settings over the shelf (2026-12-17)

Decided by the maintainer on 2026-12-17, with the shelf of R3-7 live. References: `elepe-work/g3/round3/98-shelf-text.png`, variant A (read-only), and `elepe-work/g3/round3/96-settings-over-shelf.png`, right (read-only). It replaces the "Layout" bullet and the table of R3-7; its cover sizes, panel, sleeves behind, ledge and status line stay.

- **Two lines, not one** (variant A; corrected by the maintainer the same day: variant B, three lines, was approved by mistake and built in `6c06cbf`). Over the cover, each centred and each its own `FitLine`: the counter "Album 1 of 32", and "title, artists". Measured on the maintainer's 32 albums at 3x: 22 announce lines had to move, 2 do with two lines. B moved none and is rejected by the maintainer's taste.
- Both are `mist` on `shade`. The reference draws the counter in `sage`; `brand.md` never allows that pair for text (2.1 to 2.6).
- The live region keeps its one sentence, "Album 1 of 32: title, artists". In a flip both lines and the sentence change together, on the last frame.
- **Gaps.** 3 px between the two lines. 8 px from the ledge to the outline of the first key row ("a bit closer to the shelf"; it was 16). 8 px between the key boxes of the two rows, as before. 2 px of panel show between the outlines of two keys in a row (a box gap of 4; the outlines touched before).
- **Spaces.** 13 px over the counter, 7 px from the second line to the farthest sleeve, 8 px under the ledge, and the rest, 24 px, under the keys, where the status line is centred (it keeps at least L + 3). The 7 and the 8 read as equal, since a letter ends a pixel or two over the bottom of its line. (Maintainer, 2026-12-17, on the live app: the cover, the ledge and the keys went up 6 px, the lines stayed; it was 13, 13, 8 and 18.) As the cover is 146 - 4L and a key L + 4, the spaces are the same at all six sets.

| Metrics | L / K | Counter, title y | Cover button (x, y, side) | Picture | Ledge y | Key rows y | Status y |
|---|---|---|---|---|---|---|---|
| 3x pixel | 9 / 13 | 78, 90 | 45, 112, 110 | 46, 113, 108 | 222 | 235, 256 | 277 |
| 3x accessible | 10 / 14 | 78, 91 | 47, 114, 106 | 48, 115, 104 | 220 | 233, 255 | 277 |
| 2x, 4x pixel | 14 / 18 | 78, 95 | 55, 122, 90 | 56, 123, 88 | 212 | 225, 251 | 275 |
| 2x, 4x accessible | 15 / 19 | 78, 96 | 57, 124, 86 | 58, 125, 84 | 210 | 223, 250 | 274 |

- The trips and the flip read the cover's rect from the layout, so their code does not change; their literals in tests do.
- **Settings over the shelf.** With no record on the platter (the crate, its messages, the gate, the open sleeve and the history) Settings is {10, 20, 180, 275}: it ends at row 295 with the panel it covers, so none of that panel's keys shows below it. Its right and bottom edges are then `mist`, like every full-height panel. With a record on it stays {10, 20, 180, 214} with its present edges. `panelRects.settingsOverShelf` derives from the `settings` and `shelf` layers; `layout.json` does not change. The rows do not move; Close stays at the bottom. The choice follows the record of the snapshot (`onPlatter`), not the trip.

Do not: draw text in `sage` on `shade`; measure the DOM; shrink the cover; make the live region speak twice; change the size of Settings while a record is on.

### R3-8 Drop during a trip, and Settings

- The engine exposes `trippingState` beside `busyState`: true while a load, an eject or a disc change runs, or while a disc change is held. `busy` alone would also disable the key during a drop or a lift.
- `DropLiftKey` gets `disabled`. It renders `aria-disabled`, stays focusable, sends no command and shows no pressed frame. During an eject the state has no record and the key would become plain art, so it takes its transport from `shown`, the kept record view of R3-3, until the trip ends. It is the one kept control that is not `inert`.
- The bay's button and the keys of the strip follow the same rule (2026-12-17, a bug the maintainer found live): pressing the bay during a load pulled the sleeve out over the dither, and putting it back sent the load to its hold again, without end. They are `aria-disabled` and send nothing while `trippingState` is true; the strip's keys look the same at rest and disabled, so nothing pops. The bay shows no "Lift the needle first." then.
- A load waits only once: after the first tick past its hold (`replanned`), `ready` going false no longer rewinds it. Besides the sleeve, the sides of an album arriving after `LOAD_WAIT_MS` did it.
- The engine's clock never goes back: a frame carries the time it began, which can be before a state change was drawn, and that drew the previous tick again for one frame when the sides arrived.
- "Put back" pressed while the sleeve returns to the bay waits for it (about a second at most), since an eject takes the cover from the bay. Opening the sleeve again takes the request back.
- An eject that comes from outside before the landing still ends the load at once ("Replaced trips").
- Settings is above the dither through the z order of R3-3.

Do not: use the `disabled` attribute (it loses focus); derive the state from `busy`.

Tests: `DropLiftKey.test`, `TurntableView.test` (focus stays on the key through an eject), `settings.css.test` and `tripOverlay.css.test` (z order).

### Replaced trips and reduced motion

- An eject before the landing ends at once: `trip` null, `shelf` 16. The crate already shows the album (R3-6). `landedAt` stays the first step with `away` false, now trip tick 42.
- Any other replacement starts from its own first step. `dim`, `shelf`, cover and disc all come from the current step, so nothing is left behind.
- Reduced motion: no trip. `shelf` goes between 16 and 0 at once, and the R3-6 changes still apply.

### Slicing

Accepted by the maintainer (2026-12-15).

| Slice | Branch (base) | Content | Estimate (authored lines) |
|---|---|---|---|
| 5j-6 | `feat/m1-device-26` | As built, closed to new work; 5.69q is recorded as "round 3 decided" and its remaining items move to the live check of 5j-7 | about 5,200, `size:exception` already accepted |
| 5j-6b | `feat/m1-device-27` (`-26`) | R3-1 to R3-6 and R3-8. The art gate comes first, then the trip model, the overlay, the stage, the shelf store | 1,500 to 2,000 |
| 5j-7 | `feat/m1-device-28` (`-27`) | R3-7, then the R2-D1 crate flip on its ledge. No art | 900 to 1,200 (850 to 1,100 before the full-height answer: no rect per view, but more tests to move to 223 px and the fader's `inert`) |

- **Merge order.** The three PRs are stacked, and none merges to `main` until the maintainer approves the live check at the end of 5j-7. Then they merge in order: 5j-6, 5j-6b, 5j-7.
- Nothing more goes into 5j-6. It works, it is already large, and round 3 replaces part of its code; a separate diff is easier to review and to revert.
- R3-7 goes with the flip because both rewrite `CrateView`, `shelf.css` and `crateLayout`. 5j-6b reads the cover's and the panel's rects from the layout, so R3-7 changes no trip code.
- 5j-6b ends with a short capture by the orchestrator (hand-offs and tick counts). The maintainer's live check comes once, at the end of 5j-7, with the C2 shelf in place. That pass is also the recordable demo.

Threat matrix: N/A. No routing, shell, subprocess, VCS automation or process-integration boundary.

### Resolved question

Should the history and the open sleeve also take the whole body? ANSWERED (maintainer, 2026-12-15): yes, one full-height panel for the crate, the open sleeve and the history, with the fader inert under all three. Rejected: keeping those two above the fader, which would shrink the panel and bring the lower deck back each time one opens. R3-7 holds the design. This reverses G3 F1 for these views (the fader operable under the shelf and the history). It is built in 5j-7. No question is open.

### Risks

- The last dim-out level is 0, so load tick 47 looks like rest and the first trip tick of an eject shows no change. This is the approved plan.
- The cover's `ink` ring goes at the first dim-out tick, as in the prototype: the bay's cover has no ring at rest.
- Settled 2026-12-17 (R3-9): Settings covers the whole panel while no record is on.
- On the edge frame of a flip the spindle may show beside the thin record. Check it live.
- The mask on the panel has not been measured at 4x. If a tick drops, narrow the masked box first; the levels do not change.
- None of these numbers has been run. They come from the plan and from arithmetic over the text metrics, and the RED tests are their first check.

## G3 round 4 amendments (2026-12-16)

The maintainer decided R4-1 to R4-6: better centre labels (slice 5j-8) and sides that follow the release's discs (slice 5j-9). This section says how to build them. It amends R2-D11 and "Centre label" (R2-D13) where they differ. The GOVERNING RULE applies: the approved references are the floor. Nothing here is timed.

References, all under `elepe-work/g3/labels-v2/` (read-only): `96-labels-before-after.png`, `97-designs.png`, `100-wear-zoom.png` and `100-wear-spin.gif`. Reference code in the same folder: `proto.mts` (`palette`, `label`) and `wear3.py` (which builds on `wear2.py` and `wear.py`) (read-only). Two details of 96 and 97 are REJECTED: the off-centre inner circles and the dash on the round designs. In 100 only the first row, "A", is approved.

### Approach

| Item | Decision | Why | Rejected |
|---|---|---|---|
| Families | `Palette` gains `families: number`; `labelFor` decides from it which designs are allowed | The palette reports a fact about the cover; the choice of design stays in one place | A `varied` flag (mixes the two); passing clusters out of `palette.ts` |
| Worn tone | Each grain is drawn per field, in that field's own worn colour, as ordinary `Shape`s | Right on every field and on the mono line; no new element, id, opacity or clip | One black path at 20 % opacity (cannot lighten a dark field in its own hue); a second copy of the label under a `clipPath` (a nested clip inside the turning label, the R2-1 kind of risk); a bitmap texture |
| Release disc | `disc_number: Option<u32>` on the core's `Track` | `pack` already receives the tracks, so no caller changes | A list of cuts on `Album` (a second thing to keep in step with the tracks) |
| Forced cuts | One more feasibility condition in the existing optimiser: a side holds one release disc | Same cost, tie rule and oracle as today | Packing each disc alone and then sharing out the spare sides (a second algorithm with its own ties) |
| Sides of the record on the platter | Asked from the turntable, not packed again from the store | A refresh can change an album's packing while its record is on | Blocking the refresh while a record is on; storing side plans in SQLite |

**Words.** The maintainer's "disco" is a disc of the release, as Spotify numbers it: `disc_number` in code, "release disc" in docs. `SideView.disc`, `SidePlan::discs`, `discOf` and "disc change" keep meaning a physical record of two sides. The two differ: in the JHAYCO example release discs 2 and 3 are the two faces of physical disc 2. Never compare one with the other.

### Slice 5j-8: centre labels

### R4-1 The leading colour is always on the label

`labelFor(albumId, palette)`, in this order, with one generator `mulberry32(hashSeed(albumId))`:

1. `palette.monochrome` gives `mono`, as today: no draw from the generator and no shuffle.
2. Otherwise the list of allowed designs is:

| Palette | Allowed designs, in this order |
|---|---|
| 3 colours, `families` >= 2 | `THREE` |
| 3 colours, `families` <= 1 | `THREE`, then `TWO` |
| fewer than 3 colours | `TWO` |

   - `THREE` = rings, quadrants, band, horizon, sunrise, crescent, thirds, diagonal, segments. (AMENDED by R4-9, 2026-12-17: four designs are removed and their places are taken by designs that stay.)
   - `TWO` = split, rim, rays, stripes, halftone, lines.
3. The first draw picks the design: `names[floor(rng() * names.length)]`.
4. The roles are today's shuffle, over all three colours for a `THREE` design and over the first two for a `TWO` design. A two-colour design therefore always holds colour 1.
5. The same generator goes on into the builder (`rays`, `stripes`, `thirds`).

The order of both lists and of the draws is part of the contract: with it, every design and colour role equals the "Nueva" column of 96. The wear takes nothing from this generator (R4-4).

### R4-2 Colour families

In `palette.ts`, after `kept` (the clusters with share >= `MIN_SHARE`, by salience):

```ts
interface Palette {
  colors: string[];      // at most 3; the leading colour is first
  monochrome: boolean;
  /** Hue families that cover at least 6 % of the cover: 0 for a grey cover, 1 for shades of one colour. */
  families: number;
}
```

- `familiesOf(kept)`: walk `kept` in order and skip clusters of chroma < `FAMILY_CHROMA` (0.05). A cluster joins the first family whose HEAD is less than `FAMILY_HUE` (45) degrees away (`atan2(b, a)` of the centre, shortest way round); otherwise it starts a family and is its head. Shares add up. Keep the families with share >= `FAMILY_SHARE` (0.06). They stay in the order of their heads' salience. Lightness is never read.
- The palette, from today's choice (`lead`, `second`, `third`):
  - `monochrome`: today's two colours. `families` is reported and not used.
  - Three families or more: the heads of the first three.
  - Two families, and one has no member among the chosen clusters (chroma >= 0.05, less than 45 degrees from its head): colours 1 and 2 stay and that family's head becomes colour 3, also when there was no third colour.
  - Anything else: today's palette, the same hexes.
- Compare clusters, not hexes (the prototype finds them again by hex because it wraps the old function). Every colour still goes through `shown`.
- `families` is required, not optional, so the type checker finds every hand-written palette. `FALLBACK` has 0.
- **Consumers.** `SleeveBack` draws its band from `colors` in order: the leading colour stays first and there are still 2 or 3, so it needs no change. `createPaletteSource` and `useCoverPalette` carry the object as it is.
- No randomness and no new pass over the pixels: the same cover gives the same palette.
- The heads have no minimum OKLab distance between them, as in the reference. R2-D13's 0.12 between every pair still holds for a palette that does not change. Adding a floor could change an approved palette.

### R4-3 Six new designs

Unit disc, y down, angles in degrees with 0 up and clockwise. `c0`, `c1`, `c2` are the shuffled roles. Every design starts with the full disc in `c0`. `strip` and `wedge` are the existing helpers; `ball(cx, cy, r)` is a filled circle.

| Design | After the disc, back to front |
|---|---|
| `horizon` | `strip(y, 0.08, 1, c1)`, `strip(y, -0.10, 0.08, c2)` |
| `sunrise` | `ball(0, 0.2, 0.56, c1)`, `strip(y, 0.2, 1, c2)`, which covers the lower half of the sun |
| `crescent` | `ball(0.2, 0, 0.74, c1)`, `ball(0.4, 0, 0.4, c2)` |
| `thirds` | t = `rng() * 120`; `wedge(t, t + 120, c1)`, `wedge(t + 120, t + 240, c2)` |
| `diagonal` | `strip(y, -0.46, -0.12, c1)` and `strip(y, 0.12, 0.46, c2)`, every point turned 45 degrees: (x, y) becomes ((x - y) / √2, (x + y) / √2) |
| `segments` | six `wedge(60i, 60i + 30, c1)` for i = 0 to 5, `ball(0, 0, 0.66, c2)` |

- The off-centre circles of `sunrise` and `crescent` are the approved drawing. The rejection is about `rim`, `rings` and `mono`: their circles stay at exactly (0, 0).
- The ten designs of today build the same shapes as before.

### R4-4 Wear on the round designs

AMENDED by R4-8 (2026-12-17): the strength, tones, fields and drawing below are replaced; the grains and their bounds stay.

Only `rim`, `rings` and `mono` get it. Approved strength: level `a` of `wear3.py`, "muy sutil" (final, maintainer, 2026-12-16): 4 scuffs, r0 = 0.026, 20 % darker.

New pure module `label/wear.ts`:

```ts
interface Grain { x: number; y: number; r: number }
/** Four scuffs; the first grain of each is its centre. */
export function scuffsOf(albumId: string): Grain[][];
/** The colour of a worn field. */
export function wornTone(hex: string): string;
/** The wear of a round design, to draw after its shapes. */
export function wearOf(albumId: string, shapes: Shape[]): Shape[];
```

**Grains.** Generator `mulberry32(hashSeed(albumId + ":wear"))`, so the wear changes no design and no role. `u(lo, hi)` is uniform and `int(lo, hi)` includes both ends. The steps and their order are those of `wear3.py`:

1. g = u(0, 2π).
2. For scuff i = 0 to 3: the base is g for i = 0 and 1, and g + 2.2 rad for i = 2 and 3. t = base + u(-0.5, 0.5), q = u(0.40, 0.84), (x, y) = (cos t · q, sin t · q), a = u(0, 2π).
3. int(2, 5) grains: add one at (x, y) with r = r0 · u(0.55, 1.15); then a += u(-1, 1), s = r0 · u(0.8, 1.5) and (x, y) moves s along a.
4. int(1, 3) specks around the last (x, y): at angle u(0, 2π), distance r0 · u(2.2, 4), with r = r0 · u(0.28, 0.45).
5. Drop whole every grain with hypot(x, y) + r >= 0.9. The first grain of a scuff always stays (0.84 + 0.03 < 0.9).

**Fields.** `fieldsOf(shapes)` reads the concentric circles back to front and returns rings `{ inner, outer, colour }`: a filled circle replaces everything inside its radius, and a stroke is the ring r ± width / 2. For `rim` that is 0 to 0.78 and 0.78 to 1; for `rings` 0, 0.26, 0.5, 0.72, 1; for `mono` 0 to 0.61, the line 0.61 to 0.63, and 0.63 to 1. It throws on a circle that is not centred.

**Drawing.** For every field a grain touches (hypot - r < outer and hypot + r > inner), one shape in `wornTone(colour)`:
- the grain lies wholly in the field: a `circle`;
- it straddles an edge: a 16-sided `polygon` of the grain, with each point moved along its radius into [inner, outer]. The parts of a grain on two fields meet on the edge, each in its own tone. The mono line keeps its place and is darker where a grain crosses it.

All fills are opaque, so grains that overlap do not darken twice. `labelFor` returns `[...design, ...wear]`; `buildArchetype` stays the plain design. `CenterLabel`, `ShapeView` and `Shape` do not change.

**Tone.** Per channel, with luminance = 0.299 R + 0.587 G + 0.114 B:
- luminance >= 32: round(0.8 v);
- below 32: min(255, round(1.44 v + 11)), the same hue a little lighter.

| Field | Worn | Field | Worn |
|---|---|---|---|
| `#f2fbff` | `#c2c9cc` | `#041a5c` | `#11308f` |
| `#c8281e` | `#a02018` | `#111712` | `#232c25` |
| `#7c0000` | `#630000` | `#101010` | `#222222` |

**Why it holds everywhere.** The wear is part of the label's vector shapes. It turns, squashes and scales with the label at every flight size, and the layer's clip cuts it at the ring and at the hole (R3-2). Nothing is rasterised. At 125 a grain is 0.6 to 1.2 art px across and a speck 0.3 to 0.5.

**On the sleeve back.** Drawn there too: it is the same `CenterLabel`, so the label is the same print on the deck and on the sleeve. On that 26 px disc the grains are 0.4 to 0.8 art px. A switch to leave them out would be one more state with no gain. The band has no wear.

**Cost.** At most 32 grains, so about 25 to 40 small shapes; `halftone` already has 46. No filter, mask, blend mode or opacity. The shapes are built once per album (`useMemo`).

**Measured bounds** (the generator is not Python's, so the look is pinned by these, over 1,000 ids):

| Property | Bound |
|---|---|
| Scuffs; grains left after step 5 | 4; 4 to 32 |
| Grain radius; speck radius | 0.0143 to 0.0299; 0.0072 to 0.0117 |
| Sum of grain areas, share of the disc | never above 2 %; mean over the ids 0.6 to 0.9 % |
| Tone | exactly the table above |
| Evenness, hard: the widest sector with no scuff centre | at least 176 degrees |
| Evenness, statistical: length of the area-weighted mean direction (0 is even, 1 is one point) | median at least 0.35; at least 0.2 in 90 % of the ids |

Before the RED tests are fixed, the orchestrator measures the same numbers on `wear3.py` level `a` for seeds 1 to 1,000. If the reference falls outside a bound, the bound is wrong and changes; the algorithm does not.

### 5j-8 acceptance, files and tests

Acceptance:
- on the 30 shelf covers, the palettes, designs and colour roles equal the output of `proto.mts`: 3 palettes change (LOS FLAVORZ, `4w81u`, `6qFUI`) and 27 keep their hexes. The orchestrator hands over the hexes; they are exact, never a tolerance;
- colour 1 of the palette is on every label;
- every three-colour design shows its three colours;
- the same id and cover give deeply equal labels, wear included;
- a capture of the app at 3x, still and turning, beside the first row of `100-wear-zoom.png` and beside 97. Worse than the reference blocks.

Do not: bring back `OFF` or `mark` from `proto.mts`; move the centre of a round design's circle; pick another row of sheet 100; rasterise the label or the wear; use `Math.random` or a date; draw the wear from the generator of the design; make `families` optional; drop old designs; put text on a label.

| File (`ui/src/features/turntable/label/`) | Change |
|---|---|
| `palette.ts` | `families`, `familiesOf`, the choice of heads |
| `archetypes.ts` | `THREE` and `TWO`, six builders, `ball`, the allowed list, the two-colour shuffle, the wear appended. `ARCHETYPES` = `THREE`, `TWO` and `mono`: 16 names |
| `wear.ts` (new) | as above |
| `fixtures/` | the covers `4w81u...` and `6qFUI...` at 64 x 64 (binary) |
| tests with hand-written palettes (`archetypes`, `SleeveBack.card`, `TurntableContainer.load`) | `families` added |

RED tests, and why each fails today:

| Test | Today |
|---|---|
| `palette.test`: 'three hue families: the palette is the head of each, the most salient first' (LOS FLAVORZ) | gives `#f3605a #553b3c #a94036`, three reds |
| 'two families and one missing: it takes the third place and colours 1 and 2 stay' (`6qFUI`) | the blue is not in the palette |
| 'a family of less than 6 % does not count' | there is no `families` |
| 'hues 44 degrees apart are one family and 46 are two', also across 0 degrees | there is no `families` |
| 'a blue cover in three shades keeps today's hexes and reports one family' | no `families`; the hexes are the pin |
| `archetypes.test`: 'the leading colour is on every label' (200 ids, each kind of palette) | two-colour designs drop it |
| 'a two-colour design uses the first two colours' | it uses any two of the three |
| 'three colours in two families only get a three-colour design' | six of nine designs use two |
| one test per new design with the numbers of the table | the design does not exist |
| 'reaches all sixteen designs over the ids, none above 25 %' (equal shares of the three non-monochrome kinds of palette; `mono` is checked apart, since it is every monochrome palette) | there are ten |
| `wear.test`: the bounds, the tones, 'a grain on two fields has each field's own tone', 'the mono line is darker under a grain', 'no shape of a field leaves that field' | there is no module |
| 'only rim, rings and mono are worn' | nothing is worn |

Pins, green from the start: the ten old designs build the same shapes; the circles of `rim`, `rings` and `mono` are centred at exactly 0; the other five fixture covers keep their hexes.

Tests that change: 'uses only colours of the palette' accepts a palette colour or, on a round design only, its worn tone; the LOS FLAVORZ fixture takes its new hexes; 'reaches all ten'. `labelClip.test` runs over `ARCHETYPES`, so it covers the new designs by itself; it gains one case with the shapes of `labelFor` for each round design.

Spec impact (app-shell): "Cover-derived centre label" (families, the sixteen designs, the leading colour always present, the wear on round designs); "Palette restriction" ("only colours extracted from its own cover" becomes those colours or their worn tone). Scenarios: 'Leading colour on every label', 'A cover of several colours shows three', 'Shades of one colour keep their palette', 'A round label shows its turn'.

### R4-7 The second record has its own label

Decided by the maintainer on 2026-12-16, after the live pass of 5j-6b: with one label per album, a disc change reads as the same record coming back. Approved reference: `elepe-work/g3/labels-v2/104-second-disc-16.png` (read-only), all sixteen designs.

- The label belongs to the physical record (`SideView.disc`, two sides each): A and B share one, C and D the other, also when C and D hold different release discs. A flip never changes the label. With the cap at D there are two records at most.
- Record 1 is exactly the label of R4-1 to R4-4. Nothing approved changes.
- Record 2 is the same design with its colours moved by one role: the builder gets `[c1, c2, c0]` (or `[c1, c0]`) instead of `[c0, c1, c2]`. The same draws of the generator go into it, so the geometry is the same and the leading colour stays on the label.
- (AMENDED by R4-9, 2026-12-17: `thirds` is removed, so two designs.) Three designs, and only these, take another design instead, because moving their colours gives the same label turned: `split` (half a turn), `rays` (one ray) and `thirds` (a third of a turn; swapping two of its colours only reverses their order, which cannot be told apart while it turns). Record 2 is then the next design of the same list (`THREE` or `TWO`) that is not one of the three, with the colours of record 1 where they were: `split` gives `rim`, `rays` gives `stripes`, `thirds` gives `diagonal`.
- Measured on the sixteen designs (`sym.py` and `prof.py` beside the reference): the share of the label that still differs at the best matching turn is 0 to 0.4 % for those three and 50 % or more for the other thirteen; the share of colour that changes at each radius, which is what a turning label shows, is at most 1 % for the three and 25 % or more for the rest.
- `labelFor(albumId, palette, record = 1)`. The wear of record 2 is seeded with `albumId + ":2"`, so two worn records are not worn in the same places.
- `CenterLabel` takes the record. The scene and the trip overlay draw the label of the side that is leaving until `incomingAt`, as they do with its rings (`useSideRings`), so the sleeve swallows one label and gives back the other. The first tick of the hold already has the state on the new side: the old label must stay.
- The print on the sleeve back is always record 1's.

Do not: give A and B different labels; move the colours of `split`, `rays` or `thirds`; use another design for any of the other thirteen; change the label of record 1; change the label in the middle of a trip while the disc is in sight.

### R4-8 Every label is worn, and fainter

Decided by the maintainer on 2026-12-17 on the live app, from `elepe-work/g3/wear-v2/desgaste.html` (read-only): option C, the faintest of three. It replaces the strength, the tones, the fields and the drawing of R4-4; its grains, their generator and their measured bounds stay.

- All the designs are worn, on both records and on the sleeve back.
- A grain is black where the field at its centre has a luminance of 32 or more, and white where it is darker. The field is the colour of the shape on top there.

| Designs | Black | White |
|---|---|---|
| `rim`, `rings`, `mono` (the wear is all that shows the turn) | 7 % | 3.15 % |
| every other design | 4 % | 1.8 % |

- `Label` has `wear: { fill, opacity, grains }[]` beside `shapes`, which is the design alone. `CenterLabel` draws each entry as one `g` with the opacity on the group, so grains that overlap do not add up.
- Why opacity: it is right on any design without cutting a grain at the edges between fields. A copy of the design in worn tones under a `clipPath` was tried first and left a darker edge round every grain.
- `wornTone` and `fieldsOf` are gone.

Do not: give each grain its own opacity; wear a round design as faintly as the others; change the grains.

### R4-9 Twelve designs

Decided by the maintainer on 2026-12-17, looking at all sixteen turning in `elepe-work/g3/designs/etiquetas.html` (read-only).

- `quadrants`, `sunrise`, `crescent` and `thirds` are removed. Twelve stay: five of three colours (`rings`, `band`, `horizon`, `diagonal`, `segments`), the six of two colours and `mono`.
- `segments` has eight parts of 45 degrees (`wedge(90 i, 90 i + 45, c1)` for i = 0 to 3) instead of twelve of 30: twelve read as too busy. The central circle stays at 0.66.
- The draw of a three-colour design keeps nine places, so that no other album changes its label: rings, `horizon`, band, horizon, `diagonal`, `band`, `segments`, diagonal, segments. The ones in code style took the place of quadrants, sunrise, crescent and thirds, in that order. The most any design has is two places of nine (22 %).
- With `thirds` gone, only `split` and `rays` take another design on the second record (R4-7): `rim` and `stripes`.
- A label must be generic: the album id picks the design, so it has to suit any cover. A star was drawn and rejected because it is a symbol, which belongs to the cover. Simple designs win over busy ones.

Do not: bring back a removed design; add a design with a symbol or a figure; shorten the list of places.

### Slice 5j-9: sides

### R4-5 A side holds one release disc

**Domain.** `Track` gains `disc_number: Option<u32>`: "the disc of the release this track is on, as the provider numbers it; `None` when unknown". `playable()` in the Spotify adapter fills it from the field it already reads. The order of the tracks does not change.

**When discs count.** `disc_groups(tracks)` gives each track the index of its release disc (0, 1, 2...). The discs count only if every track has a number, the numbers never go down in play order, and there are 2 to 4 different ones. Otherwise every track is in group 0, which is today's packing. Only changes of number matter, so discs numbered 1 and 3 are two discs.

**Packing.** One function, `press(durations, groups, policy)`. `pack` calls it with `disc_groups`; `pack_durations` keeps its signature and passes all zeros.

- `is_feasible` for tracks `from..to` also asks `groups[from] == groups[to - 1]`. The groups never go down, so the two ends are enough.
- `minimum_sides` also closes a side where the group changes. Its result is the sum of each disc's own minimum.
- The rest is R2-D11 unchanged: up to 4 sides at the limit, the smallest even count; more than 4, exactly 4 sides with the limit lifted. Then `balanced_cuts` gives the smallest sum of squares, ties to the earliest cuts.

So the spare sides are not handed out by a rule of their own: the optimiser puts them where they lower the sum most. A lifted limit never lifts the disc rule. A packing always exists: there are at most 4 discs, every disc has a track, and the sides asked for are between the minimum and the number of tracks.

| Case | Result |
|---|---|
| JHAYCO: 14, 9 and 6 tracks, about 54, 32 and 23 minutes | needs at least 7 sides at the limit, so 4 lifted: disc 1 on A and B, disc 2 on C, disc 3 on D |
| 2 discs of 12 and 20 minutes | A and B, one disc each. Two sides, not four: the smallest even count is kept |
| 2 discs of 60 and 10 minutes | A, B and C hold disc 1, D holds disc 2, all within the limit |
| 3 discs of 15 minutes, three tracks each | needs 3 sides, so 4: disc 1 splits (a tie, so the earliest cut), sides of 1, 2, 3 and 3 tracks. D is not blank |
| 3 discs with one 10-minute track each | A, B and C; D is blank (fewer tracks than sides) |
| 4 discs | one per side, always, lifted when one is longer than the limit |
| A disc that is one overlong track | it sits alone on its side, as today |
| More than 4 discs, one disc, a missing number, numbers that go down | today's packing |

### R4-6 A short single stays on side A

When the album counts as one release disc, has at most `WHOLE_SIDE_TRACKS` (3) tracks and its total fits the side limit, side A holds everything and B is blank. Exactly 22 minutes fits. Three tracks over 22 minutes follow today's rule. The test uses the policy's limit, not a second constant.

**What a blank side B does today.** Single-track albums already have one, so no UI code changes:
- the open sleeve says "Side B is blank."; on the sleeve back its key is disabled and named "Side B, blank";
- at the runout of A `has_next_side` is false: no Flip key, and "That was the last side." for assistive technology;
- choosing B is refused by the core (`BlankSide`); the plate is empty on a blank side;
- "heard in full" asks for the playable sides only, so playing A through logs the album.

### Stored albums and the migration

`crates/elepe-store/src/migrations/003_release_discs.sql`, additive:

```sql
-- Migration 003: the disc of the release each track is on.
-- NULL means not known yet: albums stored before this migration get it on
-- their next refresh, and are packed as one disc until then.
ALTER TABLE album_tracks ADD COLUMN disc_number INTEGER;
```

- `shelf_repo.rs` reads and writes the column. `user_version` becomes 3.
- No backfill job and no extra request. `sync_shelf` already rewrites every saved album with its tracks on each refresh, the app refreshes at start, and the same answers already carry `disc_number`. The first refresh that succeeds fills every album.
- Until then, and offline, the numbers are NULL and the album has today's sides. It plays as always.
- Rejected: a default of 1 (it would state a fact nobody read); fetching discs when an album is loaded (a request in the path of a load).

### The record on the platter

- **Playback** is safe. `Record` is pressed at the load and keeps its own sides and URIs; a refresh never reaches it.
- **The names are not.** `album_sides` packs the stored album again each time it is asked. If a refresh brings the discs between that question and the load, the deck would draw the letters, rings and track list of one packing while the turntable plays another. This can happen today when a track list changes, but rarely; the first refresh after this migration makes it likely for every album of several discs.
- **Fix.** While an album is on the platter, its sides are the ones it was pressed with:
  - core: `Record` keeps its `Album` and `SidePlan` (instead of the id alone) and `Turntable::pressing()` returns them;
  - runtime: `DriverHandle::pressing()`, a read like `view()`;
  - commands: the mapping in `ShelfService::album_sides` becomes `AlbumSidesView::pressed(&album, &plan)`. `TurntableService::pressed_sides(album_id)` returns it when that album is on the platter. The command `album_sides` asks the turntable first and the shelf otherwise, through one plain async function that tests can call. The command's name, arguments and answer do not change.
  - UI: 5j-6b asks for the sides together with the load, which may be answered before the record is pressed. `turntableStore` therefore also asks once after the load has answered, and that answer stands. Equal answers keep the same object, so nothing is drawn again.
- After the eject the album has its new sides everywhere.
- **No session is saved.** The platter lives in memory and closing the app puts the record back. There is nothing to migrate.
- **History.** `side_listens.side_label` is written and never read back by the app; "heard in full" is decided in memory, per placement. Rows with old letters stay as they are.
- An open sleeve on the shelf keeps the sides it was opened with until it is opened again. Accepted: it needs the first refresh to land while that sleeve is open.

### 5j-9 acceptance, files and tests

Acceptance: the table of cases; every track on one side, in order; with 2 to 4 release discs no side holds two of them; never more than four sides; an album of one disc and more than 3 tracks packs exactly as before; a database from version 2 opens, plays, and has its discs after one refresh; during that refresh the sides shown are those of the record that plays.

Do not: reorder or drop a track; add a fifth side; keep the limit by joining two discs; default a missing number to 1; pack in the UI or in the adapter; send `disc_number` to the UI; use it to fill `SideView.disc`; edit migration 001 or 002; store side plans.

| File | Change |
|---|---|
| `crates/elepe-core/src/model/album.rs` | `Track.disc_number` |
| `crates/elepe-core/src/packing/mod.rs`, `partition.rs` | `disc_groups`, `press`, the group condition, the single-side rule, the module's rules |
| `crates/elepe-core/src/turntable/record.rs`, `machine.rs` | `pressing()` |
| `crates/elepe-spotify/src/library.rs` | fills the number |
| `crates/elepe-store/src/migrations/003_release_discs.sql` (new), `mod.rs`, `shelf_repo.rs` | the column |
| `src-tauri/src/runtime/driver.rs`, `commands/shelf.rs`, `commands/turntable.rs` | the sides of the record on the platter |
| `ui/src/features/turntable/turntableStore.ts` | the ask after the load |
| every `Track { .. }` literal (about 18, nearly all in tests) | the new field |

Bindings: no field changes. The doc comment of `SideView.disc` gains "not the disc of the release", so `cargo test` regenerates `SideView.ts`; commit it.

**Oracle** (`packing/properties.rs`). It keeps trying every set of cuts and takes the groups: a set that joins two groups in one side is not feasible. It shares no code with the optimiser. Two uses:
- random: up to 10 tracks, 1 to 6 discs, limits 1 to 60, 512 cases;
- exhaustive, a plain test: every album of 1 to 6 tracks with durations from {0, 2, 5}, every way to split it into discs, limits 4 and 7. About 56,000 packings.

RED tests, and why each fails today:

| Test | Today |
|---|---|
| 'three discs of 54, 32 and 23 minutes: A and B, C, D' | balance alone cuts across discs |
| 'two discs of 12 and 20 minutes are a side each' (3 and 5 tracks of 4 minutes) | cuts 4 and 4 |
| 'three short discs fill four sides and the earliest disc splits' | cuts 2, 2, 2, 3 |
| 'three discs of one track leave D blank' | two sides |
| 'four discs, a side each, with the limit lifted' | cuts by balance |
| 'discs numbered 1 and 3 are two discs' | numbers are not read |
| 'a short single of three tracks is whole on side A' and 'of exactly 22 minutes' | splits it |
| 'no side holds two discs' (property) and both oracles | no groups |
| `library.rs`: 'tracks keep their disc number', 'a missing number is unknown' | the field is dropped |
| `migrations.rs`: 'a version 2 file keeps its tracks and their disc is unknown' (built from scripts 001 and 002) | version 2 is the last |
| `shelf.rs` (store): 'disc numbers round trip', 'a refresh gives a stored album its discs' | no column |
| `shelf/tests.rs`: 'a refresh does not change the sides of the record on the platter', 'after the eject the new sides are served' | packs the stored album again |
| `turntableStore.test`: 'sides asked before the load are replaced by the pressed ones' | one ask per record |

Pins, green from the start: five discs, numbers that go down and partly missing numbers pack like no numbers; three tracks over 22 minutes as today.

Tests that change: 'ties resolve to the earliest cut' takes five 1-minute tracks (sides of 2 and 3), because three now stay on A; the blank rule of `check_invariants` and `packing_matches_the_exhaustive_oracle` learn R4-6; the two `user_version` checks become 3.

Spec impact. side-packing: "Even side count" and "Balanced split" (release discs), "Blank final side" and the "Property" scenario (a short single), a new requirement "Release discs" with the cases above. turntable-playback: the sides of the record on the platter do not change while it is on. album-shelf "Local cache": a stored album with unknown discs is packed as one disc until a refresh. listening-history: none.

### Slicing

| Slice | Branch (base) | Content | Estimate (authored lines) |
|---|---|---|---|
| 5j-8 | `feat/m1-device-29` (`-28`) | R4-1 to R4-4. Commits: families; designs and roles; wear. No art sheet, no Rust | 650 to 900 |
| 5j-9 | `feat/m1-device-30` (`-29`) | R4-5 and R4-6. Commits: the field, the adapter and the store; the packing; the sides of the record on the platter | 750 to 1,050 |

- Both pass 400 lines. If a smaller pull request is wanted, the wear and the sides of the record on the platter are the clean places to cut.
- **Dependencies.** 5j-8 on 5j-6b only for the label clip with the hole (its new `labelClip.test` case); it edits none of the files 5j-6b or 5j-7 move. 5j-9 on 5j-6b's load, which asks for the sides early: read `turntableStore` again before starting. Neither slice depends on the other; the order is the stack's.
- **Merge order.** Round 3's rule extends to five stacked pull requests: 5j-6, 5j-6b, 5j-7, 5j-8, 5j-9. The maintainer's live check (5.70f, also the demo build) moves from the end of 5j-7 to the end of 5j-9, and none merges before it.
- For 5.70f: wait for the first refresh, then look at the real labels, a round label turning, JHAYCO's four sides and a short single.

Threat matrix: N/A. No routing, shell, subprocess, VCS automation or process-integration boundary.

### Open questions

- [x] Q1. An album of 2 or 3 release discs with at most 3 tracks in all that fits 22 minutes: R4-5 gives each disc its side, R4-6 puts everything on A. DECIDED 2026-12-16 (orchestrator default, following the recommendation): R4-5 first ("never two discs on one side").
- [x] Q2. A cover whose most salient colour is grey and that has three families: the reference takes the three family heads, so the grey leaves the palette and the first head leads. DECIDED 2026-12-16 (orchestrator default, following the recommendation): as the reference, which the maintainer saw and approved.

### Risks

- The wear bounds were measured on 2026-12-16 (orchestrator, 1,000 seeds each). `wear3.py` level `a` gives 13 to 31 grains, at most 1.29 % of the disc (mean 0.776 %), radii 0.0073 to 0.0299, and evenness 0.476 (median) and 0.313 (the lowest tenth). The same steps with `mulberry32` give 12 to 29, 1.19 % (0.776 %), the same radii, 0.467 and 0.292. Every bound holds. The expected palettes and designs of the 30 covers are in `elepe-work/g3/labels-v2/expected-30.json` (read-only), beside the 64 x 64 reads of the three covers that change. Nothing else in this section has been run.
- Two family heads of low chroma can be close in colour, because no minimum distance applies. None of the 30 covers was reported to do it; look for it at the live check.
- The wear is subtle by choice: on some albums the two groups pull against each other and the turn reads less.
- Nearly every album gets a new label, and many albums get new sides after the first refresh. Both are expected.
- An older build cannot open a database at version 3. This matters only when going back to an earlier branch: keep a copy of the file.

## G3 round 5 amendment (2026-12-17): the open sleeve's keys and air

Decided by the maintainer on 2026-12-17 from live prototypes (`elepe-work/g3/close-row/fila-close.png`, layout B, and `aire.png`, "B + poco aire"; read-only, made on the release build by editing the page, so they show the look, not the paging).

- R5-1. One key row. The open sleeve's two key rows become one: "Put it on" on the left and "Close" on the right, at the two ends of the row like the pager's keys above it. "Put it on" keeps the accessible name "Put it on the turntable" (the visible words lead it). The crate's own "Put on the turntable" key is unchanged. With no playable side the row holds "Close" alone, on the right. Each key is as wide as its word (`--key-w` from the advance table), as today.
- R5-2. Air, 2 art px each, at every scale and in both fonts: under every side heading (between "Side A 15:08" and its first track); above every side heading that follows another side on the same page (between the last track of a side and the next heading); between the pager row and the key row (on top of the sleeve's gap); and between the key row and the bottom of the panel.
- R5-3. The heading keeps a space between the side and its time ("Side A 15:08"; today it reads "Side A15:08").
- R5-4. Paging stays arithmetic (`paginate`, `sleeveCapacity`), never a DOM measurement: the capacity loses one key row and one gap and gains the two new 2 px air rows below the page; a side heading costs its line plus 2, and a heading that opens a second or later group on a page costs 2 more. Tracks are never dropped: what does not fit goes to the next page.
- R5-5. The trip's dim is lines, not a checker (decided by the maintainer on 2026-12-17 at the final live pass, from live prototypes `elepe-work/g3/dither/trama-variantes-2.png` and `trama-zoom-2.png`, variant G; read-only). The ink checker made the device look dirty, and where the record crossed the ink platter its ink edge merged with the ink dots into blots. The dim of a load, an eject and a disc change is now `shade` horizontal lines on every other art row: in the 4 x 4 tile, the cells of rows 0 and 2 only. It keeps its ticks and levels (dim in 1, 3, 4, 5, 7, 8 and dim out 7, 5, 4, 3, 1, 0): level L lights the L cells of those two rows with the lowest Bayer entries (0, 1, 2, 3, 8, 9, 10, 11), so level 8 is both lines whole and every level lights one cell more than the one before. Still opaque or clear, never blended; anchored on art pixel (0, 0); not over the title bar or the chassis' rounded corners. The shelf panel's dissolve keeps its Bayer tiles. This amends R3-3's "the only colour is ink" for the dim only.
- R5-6. The lines fade as whole lines (decided by the maintainer on 2026-12-17 at the final live pass, from live stills `elepe-work/g3/dither/fundido-lineas.png` and `fundido-zoom.png`, variant H; read-only). R5-5's tile lit the cells of its two rows in Bayer order, so the dim in and out showed broken dashes. The dim's tile is now four art pixels wide and eight tall, and it only ever holds whole lines: level L (0 to 8, the same levels and ticks) shows the first ceil(L / 2) rows of the order 0, 4, 2, 6. So level 1 and 2 are one line in eight rows, 3 and 4 two (every fourth row), 5 and 6 three, and 7 and 8 four (every other row, the same picture as R5-5's level 8). A level never shows part of a line, and a higher level never shows fewer lines. Still `shade`, opaque or clear, anchored on art pixel (0, 0), and sized to 4 x 8 art pixels at every scale. This replaces R5-5's cell order; the rest of R5-5 stands.
- R5-7. The dim cuts in and out whole, with the platter and the bay left clear, and the shelf goes and comes back whole (decided by the maintainer on 2026-12-17 at the final live pass, from live recordings `elepe-work/g3/dither/spot/comparacion-real.gif`, `comparacion-lenta.gif` and `zoom-cruce.png`, variant "J + foco"; read-only). R5-6's whole-line fade still read as steps and left wide gaps at its thin end, the shelf still dissolved through the old Bayer dots, and the lines mixed with the platter and the record. Now: (a) the dim has one picture only: on every tick whose level is above 0 it is the full lines (`shade`, every even art row, the same rows as R5-6's level 8), and on a tick at level 0 it is not drawn. The ticks and the levels of `trip.ts` do not change, so the dim starts on the first dim-in tick and ends on the last dim-out tick. (b) The lines are never drawn on the platter or on the bay: the platter's hole is the platter's own pixels in `chassis.png` (inside `layout.json` `layers.platter`, every pixel that is not the background colour reached from the box's corners, its ink outline included), and the bay's hole is `layers.bay`. Holes are in whole art pixels, never an anti-aliased curve, anchored on art pixel (0, 0); the chassis' rounded bottom corners stay excluded and the title bar stays clear. (c) The shelf panel is drawn whole or not at all: hidden on every tick whose shelf level is below 16, so it disappears on the first dim-in tick, with the lines, and comes back on the first tick at 16, as the lines go. No Bayer mask is drawn anywhere in a trip. The cover and the record stay drawn above the lines, the disc change still has no dim, and reduced motion, focus and `inert` do not change. This replaces R5-6 and the dissolve part of R3-3.
- R5-8. The dim comes in and goes out interlaced, and the travelling cover has no border (decided by the maintainer on 2026-12-17 at the final live pass, from the live recording `elepe-work/g3/dither/fade3/todo-junto.gif`, column "Entrelazado"; read-only). R5-7's cut was right in speed but read as the lines popping in, and the cover's 1 px `ink` ring (R2-D2, R3-3) popped in on the first trip tick and out at the first dim-out tick, while neither the crate's cover nor the bay's has one. Now: (a) on a tick whose dim level is 1 or 2 the dim draws only every other line of R5-7's picture: the even art rows whose row is a multiple of 4 (one line in four rows), with the same platter and bay holes; on a level of 3 or more it draws R5-7's full picture; on 0 nothing. With `trip.ts` unchanged that is one interlaced tick at the start of a load's dim in (level 1) and one at the end of its dim out (level 1), and the same, reversed, in an eject. (b) The travelling cover is drawn with no border on every tick: the same picture as the crate's cover and the bay's cover. Everything else in R5-7 stands (the shelf whole or not at all, the holes, the colour, the corners, the ticks).
- R5-9. The cover always has its shelf border, the shelf comes and goes under the lines, and the flying record's shadow is `shade` (decided by the maintainer on 2026-12-17 at the final live pass, from the live recordings `elepe-work/g3/flash/flash-propuesta.gif` and `elepe-work/g3/disc/disco-sombra.gif`, variant "A: sombra shade"; read-only). At the end of an eject the whole shelf appeared on the same tick the lines left, which read as a flash; the cover was framed on the shelf but bare in flight and in the bay; and the flying record's `ink` shadow, two pixels under it, read over the `shade` lines as a second black edge. Now: (a) the cover carries the crate cover's border everywhere: a 1 art px `ink` border inside its box, in the crate (as today), on the travelling cover on every tick, and on the bay's cover at rest (the picture is 1 px in on each side; an album with no image keeps the `shade` box with the same border). It replaces nothing R5-8 removed: the old ring was drawn outside the box and only in flight. (b) The shelf panel is drawn whole at shelf levels 11, 13 and 16 and hidden below 11, so in an eject it appears two ticks before the lines leave and in a load it stays two ticks after they arrive. While the panel is drawn under a dim (shelf 11 or 13 with a dim level above 0) the dim has no holes: R5-7's lines on every even art row across the whole box (R5-8's half picture, every row multiple of 4, at levels 1 and 2), so the panel is lined evenly and no platter or bay shape shows through it; with the panel hidden the holes stay as R5-7. (c) Both shadows of the flying record (`disc-size-shadow`, `disc-record-shadow`) are `shade`, not `ink`, with the same offsets (2, then 1 and 0 as it lands). The ticks and levels of `trip.ts`, the interlace, the corners, the cover's place and size, the disc change, reduced motion, focus and `inert` do not change.
- R5-10. The flying record's shadow is 1 art px for the whole flight (decided by the maintainer on 2026-12-17 at the final live pass, from the live recordings `elepe-work/g3/shadow/sombra-pareja.gif` and `sombra-giro.png`, variant "B: 1 px en todo el vuelo"; read-only). With R5-9's `shade` shadow, the disc sliding out of the sleeve (shadow 0) read with a thin edge under it, and on the first grow tick the shadow jumped to 2 px as the disc rose, so the shadow seemed to grow a pixel. Now the grow and travel ticks carry shadow 1 instead of 2, and the landing keeps 1 then 0 (so the first landing tick is unchanged from the flight). The out ticks stay at 0. `TripDisc.shadow` narrows to `0 | 1`. Everything else (the ticks, the path, the sizes, the `shade` colour, which layers carry the shadow, the eject as the reverse) does not change.
- R5-11. The open sleeve's key row is reversed: "Close" on the left and "Put it on" on the right (decided by the maintainer on 2026-12-17 at the final live pass; it amends R5-1). The back key sits under the pager's `<` and the forward key under its `>`: left goes back, right goes on. With no playable side the row holds "Close" alone, on the left. The document order follows the row (Close first), so Tab and the screen reader read it left to right. Names, widths, the row's air (R5-2), the focus on the title when the sleeve opens, the crate's own "Put on the turntable" key and the turntable's sleeve back do not change.
- R5-12. Left goes back, right goes on, with the keys side by side (decided by the maintainer on 2026-12-17 at the final live pass; it amends R5-11). (a) The sleeve back's question row is `<`, `>` (when the list has more than one page), then Cancel, then Confirm: Cancel before Confirm, in the document and on screen, so Tab and the screen reader read it left to right. The keys stay side by side with the row's 2 px gap, as today. (b) The open sleeve's key row keeps R5-11's order (Close, then "Put it on") but the two keys sit side by side from the left edge with the same 2 px gap as the question row, not at the two ends of the row; Close alone stays at the left. Names, widths, the rows' air (R5-2), the prompt rows, focus on asking, Escape and the crate's own "Put on the turntable" key do not change.
- R5-13. A record cued on a track shows where that track starts (decided by the maintainer on 2026-12-17 at the final live pass). Moving the needle to a track with the needle up ("Move the needle to ...?", Confirm) leaves the record cued on that track: the arm parks at rest and Drop plays that track, but the plate counter read "0:00/21:46" and jumped to the track's start on the drop, so nothing showed where the needle would fall. Now, while the record is cued on a track, the counter's elapsed time is that track's start within the side (the sum of the durations of the tracks before it on the side, as the playing counter counts it), e.g. "4:05/21:46", and the spoken clock says the same ("4:05 of 21:46"). A record cued at the start of a side (no track) still reads 0:00. The arm, the display lines, the needle-up, playing and runout clocks, and the 100-minute rule do not change.
- R5-14. The window is put back to its size after any scale change, whatever the order of the events (found by the maintainer on 2026-12-17 at the final live pass, 5.56/5.70f). Moving the window from a 100% monitor to a 125% one, or changing Windows scaling from 100% to 125% with the window open, left the window at Windows' suggested size (about 500 x 750 physical pixels for a 2x window) with the art drawn at its right 400 x 600 in the top left and an empty dark band right and below; at 150% it came out right. The art itself stayed whole pixels at every scale. `Fit` waits for the resize that follows a scale change (the 5.18 design), so the likely cause is that Windows' resize reaches the handler before (or without) the scale-change event, which then waits for a resize that never comes. The window is not resizable (`resizable: false`), so any inner size other than the target is wrong: now every non-empty resize whose size is not the target puts the size back to the target (and the zoom on again), whether or not a scale change is awaited, and the scale-change handler and the focus and move re-fits also put a window that is off its target back. To avoid a loop with a window manager that refuses the size, the same off size is not answered twice in a row. Minimised windows, the choice in Settings, keeping the window inside the work area (R2-D9) and the multiples that fit do not change.
