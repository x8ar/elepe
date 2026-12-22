# Apply progress: panels over a loaded record

Mode: Strict TDD (`pnpm -C ui test`, vitest). Branch `feat/panels-over-record`.

## Phase 1: Settings and Escape (tasks 1.1 to 1.8 done)

1.9 (on screen), 1.10 and 1.11 (USER) were pending when this was written; they are recorded below.

### Commits

| Commit | Content | Lines outside `openspec/` (added + deleted) |
|---|---|---|
| `30aec31` | 1.1, tick of the archived task 6.3 | 0 |
| `42630c6` | 1.2 to 1.5, Settings | 506 (284 + 222) |
| `121f205` | 1.6 and 1.7, Escape | 331 (324 + 7) |
| Total (`git diff --numstat main...HEAD`) | | 837 (608 + 229) |

The forecast was 340 to 500. The split into PR 1a (`30aec31`, `42630c6`) and PR 1b (`121f205`) applies. 1a alone is over 400: it needs `size:exception` or a maintainer decision. Nothing was cut to fit.

### TDD evidence

| Task | RED (observed) | GREEN | Refactor |
|---|---|---|---|
| 1.1 | Not code | Committed alone | None |
| 1.2, 1.3 | 21 failed, 328 passed (349), 8 files: rect still 214, the old end rule, the `settings--over-shelf` edges | 349 of 349, `art:check` ok, no sprite changed | None needed |
| 1.4 | 4 failed, 192 passed (196): strip visible, no `data-settings`, no shadow rule | 383 of 383 (13 files), typecheck clean | None needed |
| 1.5 | Docs | Committed with 1.2 to 1.4 | None |
| 1.6 | `App.escape.test.tsx`: 28 failed, 3 passed (31), the 3 being "Settings alone"; `escape.test.ts`: "is the press of Escape" failed on an empty signature | See 1.7 | None |
| 1.7 | From 1.6 | 472 of 472 (18 files), typecheck and lint clean | None needed |
| 1.8 | Gates | Below | |

The open-sleeve case of 1.4 in `TurntableView.test.tsx` passed before the code (the strip is already hidden at rest): it is a pin, not a RED.

The first RED run of 1.6 failed the moving-sleeve rows for a wrong reason (motion was on from launch, so the load never ended and the sleeve never opened). The test now turns motion on after the record has landed, and RED was run again against the old handlers.

No separate safety-net run was made before editing. In the RED runs, every failure was a new or changed expectation; the other tests in those files passed. The REFACTOR column says "None needed" where no code was touched after GREEN.

### Work unit evidence

| Unit | Focused test and result | Runtime harness | Rollback boundary |
|---|---|---|---|
| Settings | `vitest run TurntableView turntable.css App.panels TurntableContainer`: 383 passed | Not run: it is task 1.9 | Revert `42630c6`, after `121f205` |
| Escape | `vitest run App.escape window/escape ...`: 472 passed | Not run: it is task 1.9 | Revert `121f205` alone |

### Gates (1.8)

| Gate | Result |
|---|---|
| `pnpm -C ui test` | 194 files, 4656 passed, 4 skipped (`it.runIf` in `tonearm.geometry.test.ts`) |
| `lint`, `typecheck` | Clean |
| `tokens:check`, `art:check`, `metrics:check` | Pass |
| `build` | Pass |
| `cargo test --workspace` | 28 suites, 966 passed, 0 failed, 1 ignored |

### Files

- Settings: `design/art/layout.json`, `design/art/README.md`, `design/brief/brand.md`, `CHANGELOG.md`, `ui/scripts/art/layout.mjs`, `ui/src/App.tsx`, `features/turntable/{TurntableContainer.tsx,TurntableView.tsx,turntable.css,scene/layout.ts}`, `features/window/{SettingsView.tsx,TopBarContainer.tsx,settings.css}`, and their tests.
- Escape: `features/window/escape.ts` (new), `TopBarContainer.tsx`, `features/turntable/{SleeveBack.tsx,TurntableView.tsx}`, `features/shelf/SleeveView.tsx`, `CHANGELOG.md`, `ui/src/App.escape.test.tsx`, `features/window/escape.test.ts` (new).

### Deviations

- `closeKeys.test.tsx` is `ui/src/closeKeys.test.tsx`, as `tasks.md` says; the `components/` path in the design is wrong.
- `turntable.css.test.ts` already existed; the shadow rule was added to it.
- `design/art/README.md` "Counted rows" also changed: it said every view reads the 162 art px panel.
- In `layout.test.ts`, the assertions that Settings ends by row 234 and keeps clear of the fader are gone, because those rules no longer apply to it. The sleeve back keeps them.
- `SettingsView` and `TopBarContainer` no longer take a record input, so "a record arriving moves no focus" is now a new render with focus kept. The App test emits the record and checks that nothing is mounted again; jsdom cannot check focus there (the device is `inert` only in a browser).

### On screen (1.9)

Browser harness with a stand-in shell and invented records.

- **Margins:** with Settings open and no trip running, columns 0 to 9 and 190 to 199 equal the bare chassis, pixel by pixel, in all 40 screens taken: empty, cued and needle up at 2x, 3x and 4x, playing and runout at 3x, and over the sleeve back at the three sizes. 2x and 4x were taken with the pixel face and CRT off, and with the accessible face and CRT on; 3x with the four combinations.
- **Panel:** its edges are on columns 10 and 189 and rows 20 and 294, with the right and bottom ones in `#dde3cf`.
- **Moving sleeve and question:** the margins are bare with Settings over a sleeve that is moving and over one that asks a question.
- **Escape:** one press closes only Settings, focus goes to its button and the sleeve is as before, its question included. The next press closes the sleeve, or cancels the question.
- **A record that arrives** with focus on "Accessible font" leaves focus there.
- **A trip's lines** still show beside the panel.
- Settings over the history and over the shelf's open sleeve was not captured. Their rect is the shelf's, and the Escape test covers the open sleeve.

### Delivery

837 authored lines, so the approved fallback applies: PR 1a is Settings (506 lines, 222 of them deletions) and PR 1b is Escape (331, of which 298 are tests).

## Phase 2: Small fixes and display text (done)

2.11 and 2.12: the maintainer approved the screens, and the push and merge of PR 2, on 2026-12-22. 2.2: the maintainer approved the stills on 2026-12-22. The branch starts from `main` at `de63ed1`.

### Commits

| Commit | Content | Lines outside `openspec/` (added + deleted) |
|---|---|---|
| `7868159` | Tick of 2.1 and 2.2 | 0 |
| `664ebb7` | 2.3, lost margins | 78 (71 + 7) |
| `bbef282` | 2.4 and 2.5, date column | 117 (97 + 20) |
| `5ca4901` | 2.6, "Try again" | 30 (30 + 0) |
| `555a860` | 2.7 and 2.8, display text | 194 (184 + 10) |
| Total (`git diff --numstat main...HEAD`) | | 419 (382 + 37) |

The forecast was 210 to 380, so the total is over 400 and needs a maintainer decision (ask-on-risk). Nothing was cut to fit. If it is split, the natural parts are `664ebb7`, `bbef282` and `5ca4901` (225, the small fixes, design slice 2) and `555a860` (194, the display text, design slice 3). The only generated line in the count is `tabularDigit: 639` in `textMetrics.ts`.

### TDD evidence

| Task | Safety net | RED (observed) | GREEN | Refactor |
|---|---|---|---|---|
| 2.3 | 2559 of 2559 (99 files) | 4 failed, 23 passed (27): the three rules weigh less than the resets | `features/auth` and `features/shelf`: 377 of 377 | None needed |
| 2.4, 2.5 | Same run | 18 failed: no `tabularWidth`, and 80 art px against 80 for "Nov 11, 2025" | 493 of 493 (25 files), `metrics:check` and typecheck clean | None needed |
| 2.6 | Same run | 7 failed, 190 passed (197): no `align-self` rule | 329 of 329 (9 files) | None needed |
| 2.7, 2.8 | Same run | 16 failed, 285 passed (301): "Put a record on." while not connected | 2170 of 2170 (77 files), typecheck clean | None needed |
| 2.9 | Gates | Below | | |

The loading, connected, no-flash and the volume and fault cases of 2.7 passed before the code: they are pins.

### Changed existing expectations

- `shelf.css.test.ts` (two assertions) and `rowChrome.css.test.ts` (one): the side heading rule is now `.side .side__heading`. The values asserted are the same. The `rowChrome` one was found by the first full run and folded into the margins commit.
- `textMetrics.test.ts`: the `fixed()` helper gains `tabularWidth`, which the type now requires.
- `HistoryView.paging.test.tsx` and `bounds.test.ts` (history entry check): the column is the tabular width.
- `App.test.tsx` (three) and `App.volume.test.tsx` (one): logged out, the display now reads "Connect to Spotify first.". The design named one of them.

### Work unit evidence

| Unit | Focused test | Runtime harness | Rollback boundary |
|---|---|---|---|
| Margins | `vitest run features/auth features/shelf` | On screen (2.10), below | Revert `664ebb7` |
| Date column | `vitest run features/window features/history src/bounds.test.ts` | On screen (2.10), below | Revert `bbef282` |
| "Try again" | `vitest run features/history src/bounds.test.ts` | On screen (2.10), below | Revert `5ca4901` |
| Display text | `vitest run src/App features/turntable src/bounds.test.ts` | On screen (2.10), below | Revert `555a860` |

### Gates (2.9)

| Gate | Result |
|---|---|
| `pnpm -C ui test` | 194 files, 4701 tests: 4696 passed, 4 skipped, 1 timed out at 5 s under load (`scripts/art/sheets/index.test.ts`, "is reproducible from one run to the next"). That file alone: 4 of 4 passed |
| `lint`, `typecheck` | Clean |
| `tokens:check`, `art:check`, `metrics:check` | Pass |
| `build` | Pass |

`cargo test --workspace` was not needed: neither `layout.json` nor anything Rust reads changed.

### Deviations

- None in behaviour. The design said "one selector each"; each of the two auth rules and the shelf rule gained a second class.
- The notice, volume failure and fault cases of 2.7 are in `TurntableView.display.test.tsx`, not `App.test.tsx`: while not connected the app reads no volume.

### On screen (2.10)

Browser harness with a stand-in shell and invented records, 60 screens: login, history dates, "Try again" alone and over the lists, and the shelf's open sleeve, at 2x, 3x and 4x, in both faces, with the CRT off and on. All measures are in art px.

- **Login:** 2 between the text and the key, of which the ink edge takes 1; 1 under the heading.
- **Open sleeve:** 2 under each side heading.
- **History:** no date or time is wider than its column, "Nov 11, 2025" included.
- **"Try again":** 47 to 68 wide, of the 172 it took before, alone and over the lists.
- **Display:** both rows fit without a marquee; the widest is 150.5 of 171. It also reads "Connect to Spotify first." with no client ID, and "Put a record on." when connected.
- **No panel overflows.**
- **Against the approved stills** (CRT off): dates, "Try again" alone and the open sleeve are equal pixel by pixel; the login differs only in the display's second row, the new text.

After the gates, two comments were reworded (`HistoryView.tsx`, `text-metrics.mjs`). Lint, typecheck, `metrics:check` and the history and metrics tests (157) passed again.

## Phase 3: Lines behind the sleeve back (tasks 3.1 to 3.7 done)

3.10 and 3.11: on 2026-12-22 the maintainer approved the screens with one more line at the bottom (below), and the push and merge of both parts. The branch starts from `main` at `cb1d8c0`.

### Commits

| Commit | Content | Lines outside `openspec/` (added + deleted) |
|---|---|---|
| `d3f3b0f` | 3.1 and 3.2, masks, no visible change | 229 (209 + 20) |
| `82a0fe3` | 3.3 and 3.4, the level of each sleeve step | 61 (53 + 8) |
| `1a328aa` | 3.5 and 3.6, the layer behind the sleeve back | 441 (440 + 1) |
| Total (`git diff --numstat main...HEAD`) | | 731 (702 + 29) |

The forecast was 330 to 500, so the total is over 400 and needs a maintainer decision. No generated file is in the count. Nothing was cut to fit. With the planned split, 3a (`d3f3b0f`) is 229 and 3b (`82a0fe3`, `1a328aa`) is 502, still over 400. With the level moved into 3a, 3a is 290 and 3b is 441.

### TDD evidence

| Task | Safety net | RED (observed) | GREEN | Refactor |
|---|---|---|---|---|
| 3.1, 3.2 | 436 of 436 (17 files) | 11 failed, 18 passed (29): no sleeve masks, `SheetsReady` held no line mask | 106 of 106 (5 files), typecheck clean | One run builder now cuts the trip's masks too; their four hashes are the same before and after |
| 3.3, 3.4 | Same run | 20 failed, 10 passed (30): no `linesFor`, no step index | 42 of 42 (2 files), typecheck clean | None needed |
| 3.5, 3.6 | Same run | 22 failed, 23 passed (45); `SleeveLines.tsx` and `sleeveLines.css` did not exist | 659 of 659 (28 files), typecheck and lint clean | A dead fallback selector removed from the CSS test (13 of 13) |
| 3.7 | Gates | Below | | |

On the first GREEN run of 3.6, four cases failed because the view told "sleeve in" before the level "none" (one commit, but the order now is level first).

### Changed existing expectations

- `sleeveSteps.test.ts`: the two exact "show" step assertions gain `index: 8`, as the design says.

`dimMask.test.ts` is unchanged and green.

### Work unit evidence

| Unit | Focused test | Runtime harness | Rollback boundary |
|---|---|---|---|
| Masks | `vitest run dimMask SheetsReady TripOverlay` | N/A: no visible change | Revert `d3f3b0f`, after `1a328aa` |
| Level | `vitest run sleeveSteps useSleevePull` | N/A: a pure function | Revert `82a0fe3`, after `1a328aa` |
| Layer | `vitest run SleeveLines TurntableView TurntableContainer App` | On screen (3.8, 3.9), below | Revert `1a328aa` alone |

### Gates (3.7)

| Gate | Result |
|---|---|
| `pnpm -C ui test` | 197 files, 4764 passed, 4 skipped, no timeout |
| `lint`, `typecheck` | Clean |
| `tokens:check`, `art:check`, `metrics:check` | Pass |
| `build` | Pass |

`cargo test --workspace` was not needed: neither `layout.json` nor anything Rust reads changed.

### Deviations

- `LineLevel` is "none", "half" and "whole". The design also lists "held": Phase 4 adds it with the hold. The held mask is built, tested and preloaded, and nothing draws it yet.
- The line masks are preloaded as masks only, not as background pictures.

As planned, the lines still blink before an eject until Phase 4: no release before it.

### On screen (3.8)

Browser harness with a stand-in shell and an invented record. Stills with the needle up at 2x, 3x and 4x, in both faces, with the CRT off and on; movement at 3x in the pixel face.

- **At rest:** outside the sleeve, its shadow, the display and the bay, every even row from 18 to 296 is `#4b5747` on columns 1 to 198 (2 to 197 on row 296), and every other pixel is as with the sleeve in the bay. Rows 0 to 17, 295 and 297 to 299 and columns 0 and 199 do not change, and neither does the display. The counter and the empty bay are lined. The arm's tip above the sleeve and the strip key's left edge go with the sleeve out, as before this change.
- **CRT:** its rows on the counter are all odd, so they never meet the lines.
- **Movement:** all 19 different pictures of a pull-out and its return, on a page just opened, are equal pixel by pixel to those of the approved prototype, the interlaced step included, but for row 296 (below).
- **Reversed** on the way out and on the way back: each step has its own level, with no gap.
- **A side that starts elsewhere:** the sleeve and the lines go in the same frame.
- **Clicks** on the lined Drop key, counter, fader and bay send nothing and leave the sleeve open.
- **Settings over the sleeve:** the margins have no lines, and the lines come back when it closes.

### Performance (3.9)

A trace from the lift, with the sleeve opened 0.12 s later: paints and animation frames stop by 1 s, and from there to 6.7 s there is not one of either. No `will-change` is needed. The areas painted before that were not told apart: the sleeve was moving in the same second.

### Row 296, after the maintainer's review

The lines stopped at row 294, and so did the prototype. The maintainer saw the plain band that left at the bottom, which the lines of a trip do not have. They now include row 296, on columns 2 to 197, inside the ink of the rounded corners. Six cases of `dimMask.lines.test.ts` failed first, and the change is folded into `d3f3b0f`. The 48 stills taken again equal the approved simulation pixel by pixel, and the 19 pictures of the movement change only on that row.

### Delivery

731 authored lines, most of them tests, in two pull requests: 3a is the masks and the level (`d3f3b0f` and `82a0fe3`, 290 lines, no visible change) and 3b is the layer (`1a328aa`, 441).

## Phase 4: The lines stay until the trip's are whole (tasks 4.1 to 4.6 and 4.8 done)

4.7 (USER), 4.9 (on screen), 4.10 and 4.11 (USER) were pending when this was written; they are recorded below. The branch starts from `main` at `6d15710`.

### Commits

| Commit | Content | Lines outside `openspec/` (added + deleted) |
|---|---|---|
| `c1bb9b7` | 4.1, the state machine of the hold | 107 (107 + 0) |
| `8de9f56` | 4.2 to 4.4, the hold and the hand-over | 896 (853 + 43) |
| `df10d0e` | 4.5, brand brief | 1 (1 + 0) |
| Total (`git diff --numstat main...HEAD`) | | 1004 (961 + 43) |

The forecast was 150 to 250, so the total is over 400 and needs a maintainer decision (ask-on-risk). Production code and docs are 246 lines; tests are 758, most of them the "Every ending" table and the frame by frame cases. No generated file is in the count. Nothing was cut to fit. The only split that keeps each part whole is the state machine first (`c1bb9b7`, 107, no visible change) and then the rest (897), which is still over 400.

### TDD evidence

| Task | Safety net | RED (observed) | GREEN | Refactor |
|---|---|---|---|---|
| 4.1 | 1891 of 1891 (72 files, `features/turntable`) | 19 failed of 19: `nextHold` was an empty signature that threw | 19 of 19 | None needed |
| 4.2 | Same run | 24 failed, 65 passed (89), 3 files: no `held` level or mask rule, no hand-over, the lines left with the record or the sleeve; one unhandled error from the rejected eject that the old code dropped | See 4.3 | None |
| 4.3, 4.4 | From 4.1 and 4.2 | From 4.2 | 133 of 133 (6 files: `SleeveLines`, `TurntableView.pullout`, `sleeveHold`, `dimMask`), then 2085 of 2085 (80 files, `features/turntable` and `App`), typecheck and lint clean | None needed |
| 4.5, 4.6 | Docs | Not code | Committed | None |
| 4.8 | Gates | Below | | |

### Changed existing tests

No expectation was weakened or removed, and `dimMask.test.ts` and the "Put back waits, ejects once, is taken back" test are unchanged.

- `TurntableView.pullout.test.tsx`: the local `Level` type gains "held", which the callback's type now includes.
- `SleeveLines.test.tsx`: the existing renders pass `motion`, now a required prop, and the masks case also asserts the held mask.
- `SleeveLines.css.test.ts`: one assertion added, for the held mask rule.

### Work unit evidence

| Unit | Focused test | Runtime harness | Rollback boundary |
|---|---|---|---|
| State machine | `vitest run sleeveHold` | N/A: a pure function | Revert `c1bb9b7`, after `8de9f56` |
| Hold and hand-over | `vitest run SleeveLines TurntableView.pullout` | Not run here: it is task 4.9 | Revert `8de9f56` alone |
| Brand brief | N/A: text | N/A | Revert `df10d0e` |

### Eject time against the 1.5 s limit (4.6)

Read in the code, **not measured live**: no app was run and no request was made. Path: `turntable_eject`, `TurntableService::eject`, the driver's `Command::Eject`, `Turntable::eject`, then `hand_back` (`PlaybackPort::release`), and only after that the state is pushed and the command answers.

| Request | When |
|---|---|
| `PUT me/player/shuffle` | Elepé switched shuffle off for a side and it was on before |
| `PUT me/player/repeat` | The same, for repeat |
| `PUT me/player/pause` | Only from a playing side. The sleeve cannot be open then, so only if playback started elsewhere while Put back waited |
| `GET me/player` | Not sent by the eject: a runout poll already in flight is served first |
| Token refresh | Only when the cached access token is about to expire |

The listening history is written off the driver's task and adds nothing.

Expected, assuming 100 to 400 ms for each request (an assumption, not a measurement):

- No side played, or shuffle and repeat already off: no request, a few milliseconds.
- One or two modes to put back: the usual case with requests, about 0.1 to 0.8 s. Under the limit.
- Two modes plus a poll in flight plus a token refresh: up to about 1.6 s, a rare coincidence.

Slower than that happens with a rate limit (the `Retry-After` wait), server errors (retries with backoff), an empty limiter bucket or a request near the 15 s timeout. Then the lines go 1.5 s after the call and the trip draws its own when the eject answers, so the background blinks once, as it did before this phase. The deck is never left lined.

### Gates (4.8)

| Gate | Result |
|---|---|
| `pnpm -C ui test` | 198 files, 4814 passed, 4 skipped, no timeout |
| `lint`, `typecheck` | Clean |
| `tokens:check`, `art:check`, `metrics:check` | Pass |
| `build` | Pass |

`cargo test --workspace` was not needed: neither `layout.json` nor anything Rust reads changed.

### Deviations

- None in behaviour. Details the design left open:
- An `onEject` that hands nothing back has no answer to shorten the wait, so it gets the whole 1.5 s.
- The 250 ms after an answer is a second timer beside the limit, and the first to fire ends the wait, so no clock is read.
- `SleeveLines` writes `data-level` only from its effect, so a render never puts back what a frame took away.
- The "record that never landed" row of the table mounts the view and the lines without the container: with the app's own states the sleeve cannot be open during a load.

### 4.9 On-screen check (browser harness, stand-in Spotify answers)

The harness reads the level of both line layers on every animation frame and flags a gap: lines whole, then thinner or gone, then whole again. Run first on `main` without this phase, it found the known gap of 395 ms. The pictures were read too: margin column 5, even rows 66 to 288, odd rows 67 to 289, and row 296.

| Case | Result |
|---|---|
| Put back while the sleeve returns, cued | No gap. Held for 0.32 s, then the trip's lines from level 3 |
| The same with the needle up | No gap. Held for 0.81 s, through the arm's return |
| Taken back (sleeve opened again) | No eject is sent, the lines stay whole |
| Record removed from elsewhere, sleeve at rest | No gap |
| Eject fails | The lines go 0.3 s after the call, the record stays |
| Eject never answers | The lines go 1.5 s after the call |
| Eject answers after 2.5 s | The lines go at 1.5 s and the trip draws its own: one gap of 1.2 s. This is what 4.7 decides |
| Settings opened and closed during the trip | The lines do not come back after the hand-over. Opened in the 80 ms before it, the margins beside Settings show the trip's thinner lines for two frames, as Settings hides ours by design |
| Reduced motion | Whole at once and none at once |

Scale and face: the cued case at 2x with the CRT on, 3x, and 4x in the accessible face; the removed record at 2x in the accessible face and 3x; the needle up at 3x, also in the accessible face with the CRT on; the other cases at 3x in the pixel face. Not run: every case at every combination, as the timing does not depend on them and the still pictures of all of them were checked in Phase 3. The bay is clear in the held lines, the one intended difference from the prototype.

### 4.7, 4.10 and 4.11: maintainer decisions (2026-12-22)

- 4.7: the 1.5 s limit stands on the estimate. No real eject was timed. A slower answer makes the lines leave and come back once, as before this phase.
- 4.10: the moving screens are approved.
- 4.11: one pull request, over the size budget because most of its lines are tests, merged when its checks pass.

## Phase 5: after the verify report

- W1: the delta and the brand brief now state the two limits of the wait (1.5 s after the call, 250 ms after an answer).
- S1 and the Settings part of W2: the delta of "Settings panel" speaks of the trip's lines, and no longer says that a disc change draws them.
- S3: the performance check of 3.9 was repeated on the final code (short titles, needle lifted and sleeve opened at once): paints and animation frames in the first second only, then none in the 5 s that followed.
- S4: the two outdated "pending" notes above were corrected.
- Left as it was: the rest of W2. "Record trips", "Turntable motion reflects state" and "Crate shelf" in the main spec described an `ink` dither and a dissolving shelf before this change, and it does not modify them. They need a documentation change of their own.
