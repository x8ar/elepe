# Design: Panels over a loaded record

[V] is read in the code, with file and line. [A] is not checked yet. Paths are under `ui/src/` unless they start with another folder. Rows and columns are art pixels counted from 0. "Ends at row 295" means row 294 is the last one painted. No test, lint or build was run for this document.

## Technical Approach

- **Settings** gets one rect. `App` already knows when it is open and tells the turntable, which stops drawing what sticks out beside the panel.
- **Escape** gets a fixed order. Settings listens first and stops the event.
- **The lines** are one still layer between the scene and the sleeve. It uses the trip's own mask code. A pure function gives their level from the sleeve step on screen.
- **The hold** (the lines staying until an eject's own lines are whole) is a small pure state machine. Every state that holds has a bounded way out.

```
Turntable state ─┐
sleeve step ─────┼─> useSleeveLines ──level──> TurntableContainer ──> SleeveLines (z 2)
Put back ────────┘    none | half | whole | held                         ^
                                                     motion.frame.trip.dim ≥ 3: off, same draw as TripOverlay
App.settingsOpen ──> TurntableContainer ──> TurntableView: strip hidden, sleeve shadow off
                                        └─> SleeveLines: not drawn
```

No Rust, IPC, preference or data change.

## Decisions

### 1. Settings has one rect

**Choice.** In `design/art/layout.json`, `settings` becomes `{10, 20, 180, 275}` (today h is 214 [V `design/art/layout.json:22`]). In `ui/scripts/art/layout.mjs`:

- `settings` leaves `PANELS`, so only `sleeveBack` must end by row 234 and keep air over the fader [V `ui/scripts/art/layout.mjs:55-56`].
- `settingsProblems` keeps "starts no lower than the display". Its second rule changes from "covers the sleeve back's bottom" to "ends exactly where `shelf` ends" [V `ui/scripts/art/layout.mjs:229-244`].

`panelRects.settingsOverShelf`, the `recordOn` prop (`App`, `TopBarContainer`, `SettingsView`) and the class `settings--over-shelf` go away. The `mist` right and bottom edges move to `.panel.settings`. Two classes, so the order of the sheets does not matter against `.panel`.

**Rejected.** Keeping both rects and always picking the tall one: dead code that can come back.

**Sprites.** None is regenerated. No sheet reads `layers.settings`; its only reader in `ui/scripts` is `layout.mjs` [V by search]. Nothing hashes `layout.json`: hashes are of pixels [V `ui/scripts/art/png.mjs:42`]. `art:check` renders the sheets again and confirms it.

**Fit.** The rows fit 275 in both faces today; the test for the tall rect already says so [V `bounds.test.ts:334-342`].

### 2. What shows beside Settings, and who knows it is open

Only three things can stick out past columns 10 to 189 with no trip running:

| What | Where | Hidden by |
|---|---|---|
| The ink outline of the strip's keys | Column 9 [V `components/atoms.css:26`] | `visibility: hidden` on the strip, as the sleeve at rest does today [V `features/turntable/TurntableView.tsx:384-393`] |
| The sleeve's shadow | Columns 190 and 191, 2 px [V `features/turntable/turntable.css:282`] | A CSS rule under `[data-settings]` |
| The new lines | Columns 1 to 198 | `SleeveLines` does not draw |

The arm, its shadow, the lever and the light stay inside columns 92 to 189 [V from `design/art/layout.json:12-14,26` and `assets/sprites/manifest.json`], so nothing else needs hiding.

**Choice.** `App` owns `settingsOpen` already [V `App.tsx:86`]. It passes it to `TurntableContainer`, which passes it to `TurntableView` and `SleeveLines`. The view adds it to `stripHidden` and sets `data-settings` on its section.

Nothing is unmounted and no focus moves. Focus is already on the "Settings" heading [V `features/window/SettingsView.tsx:112`] and the device is `inert` [V `App.tsx:127`]. When Settings closes, the sleeve, its page, its question and its shadow are as they were.

**Rejected.**
- CSS on `.device[inert]`: `inert` would mean two things, and jsdom does not apply the sheets, so no test would see it.
- A React context: there is one consumer.
- Unmounting the strip or the sleeve: it loses the page and the question.

### 3. Escape: a fixed order

**Choice.** The Settings listener moves from `document`, bubble phase [V `features/window/TopBarContainer.tsx:94`] to `window`, **capture** phase, and calls `preventDefault()` and `stopImmediatePropagation()`. Window capture runs before every other listener here: the question's (`document`, capture [V `features/turntable/SleeveBack.tsx:191`]), React's own, the turntable's [V `features/turntable/TurntableView.tsx:352`] and the shelf sleeve's [V `features/shelf/SleeveView.tsx:143`]. So while Settings is open it is the only one that acts.

A held key repeats `keydown`. Without care, the repeat after Settings closes would act on the sleeve. A small shared check, `isEscapePress(event)` (Escape and not `event.repeat`), is used by every Escape handler. Settings still swallows repeats while it is open.

| Open | First press | Second press |
|---|---|---|
| Settings over the sleeve at rest | Closes Settings | Closes the sleeve |
| Settings over the moving sleeve | Closes Settings; the motion goes on | Reverses or closes it |
| Settings over a question | Closes Settings; the question stays | Cancels the question |
| Settings over the shelf's open sleeve | Closes Settings | Closes that sleeve |
| Settings alone, or a sleeve alone | As today | As today |

The result is the same with focus in Settings, in the top bar or on the body, because all these listeners are above the focused element. The history listens to no key [V by search].

**Focus on close.** It goes to the Settings button, also over an open sleeve, as the approved table says. From there Escape still reaches the sleeve, and Tab goes through the top bar and into the sleeve, since the rest is `inert`.

**Rejected.**
- A registry of open layers: its order would depend on effects, and the question's effect registers again on every render.
- Passing `settingsOpen` to each listener: each new one must remember it.
- Returning focus into the sleeve: it contradicts the approved table.

### 4. The lines: owner, place and level

**Choice.** A new `features/turntable/scene/SleeveLines.tsx`, rendered by `TurntableContainer` between `SceneView` and `TurntableView`, with `z-index: 2`, `aria-hidden` and `pointer-events: none`.

| Layer, bottom to top | z | Against the lines |
|---|---|---|
| Chassis, record, bay cover | auto or 1 | Under |
| Arm, lever, light (`.scene__over`) | 2, earlier in the document [V `features/turntable/scene/scene.css:78-80`] | Under |
| **SleeveLines** | **2** | |
| Drop key, strip, display, plate, fader | auto; later in the document, but positioned auto is under 2 | Under. The display has a hole, so it stays clear |
| Flap and sleeve back | 2, later in the document [V `features/turntable/turntable.css:266,388`] | Over |
| Panel stage, trip, Settings | 3, 4, 5 [V `features/turntable/scene/tripOverlay.css:7`, `features/window/settings.css:6`] | Over |

`.scene` and `.turntable` make no stacking context, so these numbers compare directly [V `features/turntable/scene/scene.css`, `features/turntable/turntable.css:5`].

**Rejected.** `z-index: 1` for the lines: the arm is at 2 and would stay clear. Raising the sleeve to 3: it ties with the panel stage.

**The pattern.** `dimMask.ts` cuts runs of pixels from even rows, with holes, and `maskOf` turns them into an SVG mask [V `features/turntable/scene/dimMask.ts:85-119`]. The run builder becomes one function with bounds and a hole test. `maskOf` stays as it is, with the same 200 x 284 box from row 16, so our rows and the trip's fall on the same pixels.

| Mask | Rows | Columns | Holes |
|---|---|---|---|
| Half | Multiples of 4, 20 to 296 | 1 to 198 | Platter, display |
| Whole | Even, 18 to 296 | 1 to 198 | Platter, display |
| Held | Even, 18 to 296 | 1 to 198 | Platter, display, bay |

The layer is `background-color: var(--elepe-color-shade)` with `mask-image`, as the trip is [V `features/turntable/scene/tripOverlay.css:29-73`]. Row 296 meets the rounded corners of the chassis, so there it runs only from column 2 to 197, inside their ink, and no clear pixel is painted. (It stopped at row 294 at first; the maintainer saw the plain band it left at the bottom, which no trip has.) The trip's four masks must come out byte for byte as today; `dimMask.test.ts` stays unchanged and proves it.

**Rejected.** A second SVG with the colour written in it: two pictures that can drift apart, and a colour outside the tokens.

**The first step.** A mask that has not loaded paints nothing. `SheetsReady` holds every sheet from the start for this reason [V `features/turntable/scene/SheetsReady.tsx:7-13`]. It will also hold our three masks and the trip's four. An unloaded trip mask would leave a clear frame at the hand-over.

**Step to level.** A pure function in `motion/sleeveSteps.ts`:

```ts
export type LineLevel = "none" | "half" | "whole" | "held";
/** The level of the step on screen. `step` is the index on the way out, null at rest. */
export function linesFor(step: number | null, out: boolean): "none" | "half" | "whole";
```

Not out: none. Step 0 (the first out, the last back): half. Any other step, or at rest: whole. `SleeveStep` carries its index, so nobody guesses it from the rect. Two existing assertions compare the "show" step with an exact object and gain the field [V `features/turntable/motion/sleeveSteps.test.ts:76,93`].

- **Reversed halfway:** the hook shows the step next to the current one in the same render [V `features/turntable/motion/useSleevePull.ts:52-64`], and the level goes with it.
- **Reduced motion:** there are no steps, so whole at once and none at once.
- **A side starts elsewhere:** the sleeve stops being out in that render, so the level is none in the same frame.

The view reports the level in a layout effect, as `onSleeveOut` does today [V `features/turntable/TurntableView.tsx:362-366`]. React renders the container again before the paint, so the sleeve and its lines change in one frame.

### 5. The lines hold until the trip's are whole

Two actions qualify: "Put back in the sleeve" while the sleeve returns, and a record taken off from elsewhere while the sleeve is out. A flip has no trip and a disc change has level 0 on every tick [V `features/turntable/motion/trip.ts:174-177`], so they follow the step rule.

Today a ref, `ejectWaits`, remembers the first case [V `features/turntable/TurntableView.tsx:369-381`]. It becomes a state with a pure `nextHold` in `motion/sleeveHold.ts`, used by a hook `useSleeveLines` in the view.

| State | Means | Level | Leaves when |
|---|---|---|---|
| `none` | Nothing to wait for | From the step | |
| `waiting` | Put back pressed, sleeve still out | Whole, step 0 included | The sleeve is opened again: `none`. The sleeve reaches the bay: `sent`, and the eject is called. The record goes: `leaving`, and no eject is called |
| `sent` | The eject was called, the record is still on | Held | The record goes: `leaving`. The sleeve is opened again: `none`. The timer ends: `none` |
| `leaving` | The record is gone and its trip runs | Held | `shown === null`: `none`. A record is on again: `none` |

`leaving` is also entered from `none` when the record goes and the sleeve was out in the last commit.

**The hand-over.** `SleeveLines` subscribes to `motion`, as `TripOverlay` does. In the draw where `frame.trip.dim` is 3 or more it turns itself off, so there is no frame with neither layer and none where the background thins out. It then stays off (a ref) until the level leaves `held`; otherwise our lines would come back at the trip's end, when its level drops to 1 and 0. The number 3 is exported from `trip.ts` as `DIM_WHOLE_FROM`. The subscription runs while Settings hides the layer too, so closing Settings mid-trip does not bring the lines back.

**Why a bay hole in `held`.** The cover is back in the bay then, and no line may fall on the sleeve. The trip's mask has the same hole.

**The timer in `sent`.** `onEject` returns the command's promise (today it is dropped with `void` [V `features/turntable/TurntableContainer.tsx:156`]).

- `HOLD_LIMIT_MS = 1500` from the call, the same as the longest wait of a load [V `features/turntable/motion/useRecordReady.ts:7`]. It covers an answer that never comes: a Spotify request alone may take 15 s [V `crates/elepe-spotify/src/http/client.rs:92`].
- When the promise settles and the record is still on, what is left is cut to 250 ms. This covers a failure, a refusal and an eject dropped because another command was running: the store settles in all three [V `features/turntable/turntableStore.ts:147-167`]. It is not 0 because the backend's pushed state may arrive just after the answer, and going at once would blink.

**Every ending.**

| What happens | How the lines go |
|---|---|
| The eject runs | At the trip's level 3 |
| It fails, is refused or is dropped | At most 250 ms after the answer |
| It never answers | 1.5 s after the call. If the eject comes later, its trip draws its own lines as a normal one |
| Taken back (sleeve opened again) | No eject; the step rule, also on the next close |
| The record goes on its own | At the trip's level 3; the sleeve goes at once |
| Reduced motion, or a record that never landed | No trip, so `shown` is null before the paint and the lines go with the sleeve |
| Another record is put on during the trip | At once |

**The guarantee.** With no sleeve out, the lines are drawn only in `sent`, which has a timer, or in `leaving`, which ends when the engine goes quiet: `useShownRecord` lets go then, by reading the engine itself [V `features/turntable/useShownRecord.ts:50-63`]. An eject sequence is a finite list of steps. **The test:** one table over every row above, with fake timers and a hand clock, that ends with no lines drawn. It is the test that must never be weakened.

`tripping` is not used for this. In a render it is one state behind; `shown` is right.

**What the eye sees.**

- The background does not change from the press to the end of the trip's whole lines.
- With the needle up, the arm goes back first (about 9 ticks). The lines hold through it.
- On the trip's level 1 tick, its one line in four falls on our rows in the same colour, so the background is the same. The display, row 16, the corners on row 296, and columns 0 and 199 get that first interlaced tick, as in any trip.
- On level 3 the display gets whole lines, and rows 16 and 298, the corners on row 296 and columns 0 and 199 are covered too. These are the trip's own limits, and trips are out of scope.
- The display's **text** changes earlier, when the state goes idle, at least two ticks (about 167 ms) before level 3. So the text and the lines do not change in the same frame.

**Rejected.**
- Letting the step rule run and hiding the gap with a shorter trip: it changes trips.
- Starting the eject while the sleeve moves: it cuts the return.
- Reading the overlay from the page to know when it is whole: the frame already says it.

### 6. Small fixes

**Login gap.** `.auth__body` asks for 2 px [V `features/auth/auth.css:9`] and `.device p` sets 0 with more weight [V `styles/device.css:47`]. The rule becomes `.auth .auth__body`. The key's ink edge takes 1 px of the gap, so 1 clear row is left, which is what the spec asks for.
*Rejected:* lowering the weight of `.device p`. It also covers padding, font size and list styles in every sheet, for a one-line fix.

**Who else the general rule affects.** Two more margins on headings are lost in the same way: 1 px under the login heading [V `features/auth/auth.css:4`] and 2 px under each side heading of the shelf's open sleeve [V `features/shelf/shelf.css:63`, `features/shelf/SleeveView.tsx:46`]. Both layouts already count that air [V `bounds.test.ts:257,361`]. Slice 2 fixes both too.

**Date widths.** `timeColumn` measures with proportional digits [V `features/history/HistoryView.tsx:72-75`], but `.device time` draws tabular ones [V `styles/device.css:69-73`]. In the accessible face a "1" is much narrower than its tabular form.

- `ui/scripts/text-metrics.mjs` reads the width of the digits with the font's `tnum` feature, through `fontkit`, and writes one more number per face into the generated block. A face without `tnum` gets no number and keeps its table.
- `TextMetrics` gets `tabularWidth(text)`: digits at that width, everything else from the table.
- `timeColumn` and the history check in `bounds.test.ts` use it.

*Rejected:* `font-variant-numeric: normal` on the dates. One line, but the digits of two rows stop lining up. It is the fallback if `fontkit` does not give the feature [A].

**"Try again".** `.history__action { align-self: flex-start; }`. The class is on the key and has no rule today [V `features/history/HistoryView.tsx:55`]. One rule covers both places that stretch it, the view and the pager region over the lists [V `features/history/history.css:5`, `components/pager.css:3-9`]. The width is already whole art pixels through `--key-w` [V `components/PixelButton.tsx:24`].

### 7. Display text while not connected

`App` reads the session's kind [V `App.tsx:83`]. It derives one more boolean, `connectFirst`: the kind is neither `connected` nor `loading`. That covers logged out, connecting, denied, missing client ID and error, as the spec says. It goes to `TurntableContainer` and `TurntableView`, with `false` as the default.

- `phaseFor` picks `CONNECT_FIRST_TEXT = "Connect to Spotify first."` instead of `IDLE_TEXT` when the platter is idle. Row 1 does not change.
- `loggedIn` stays as it is: the fader needs it and it is false while loading.
- `headingFor` is not touched, so the key stays `"idle"` and the view moves no focus [V `features/turntable/TurntableView.tsx:257-264`].
- The idle line is in no live region [V `features/turntable/TurntableView.tsx:436-450`], so nothing new is announced.
- A fault, a volume failure or a notice still wins the row [V `features/turntable/displayLine.ts:68-80`].

*Rejected:* using `loggedIn` for the text. A connected listener would see the wrong text flash at launch.

### 8. Performance

The layer changes twice when the sleeve opens and twice when it closes, and nothing writes to it in between. At rest the frame loop stops once the platter does [V `features/turntable/motion/motionEngine.ts:385`], at most 0.9 s after a lift [V `features/turntable/motion/spin.ts:8`].

**Correction.** The proposal expects no redraw of the pattern while the platter slows down. I expect a small one [A]: the strobe, sheen and label repaint inside the platter's box (columns 10 to 146, rows 64 to 200), and the lines in that box's corners share the same painted layer. It is limited to that box and to 0.9 s. No `will-change` unless a measure shows dropped frames.

**Check, about a minute.** Use the browser harness, never the real app, and an album with short titles: a long one keeps its marquee moving in the display. Lift the needle, open the sleeve at once, turn on paint flashing and record 5 s. Pass: flashes only in the platter's box for under 1 s, then none, and no animation frames.

## Slices

**Delivery, approved on 2026-12-21.** Four PRs stacked to `main`: PR 1 is slice 1, PR 2 is slices 2 and 3, PR 3 is 4a and 4b, PR 4 is 4c. This replaces the PR grouping below. See `tasks.md`.

Line counts are authored lines with tests, without `openspec/`. Recent changes grew two to three times, mostly in tests; these ranges already include it.

### Slice 1: Settings and Escape (340 to 500, likely over 400)

**Cut:** 1a Settings (250 to 350), then 1b Escape (90 to 150). Ship 1a and 1b as separate PRs if 1a passes 300.

| File | Change |
|---|---|
| `design/art/layout.json`, `ui/scripts/art/layout.mjs` | Rect and rules |
| `features/turntable/scene/layout.ts` | Drop `settingsOverShelf` |
| `features/window/SettingsView.tsx`, `settings.css`, `TopBarContainer.tsx` | One rect; edges; drop `recordOn`; Escape |
| `features/window/escape.ts` (new) | `isEscapePress` |
| `App.tsx`, `features/turntable/TurntableContainer.tsx`, `TurntableView.tsx`, `turntable.css` | `settingsOpen`, hidden strip, `[data-settings]` shadow rule |
| `features/turntable/SleeveBack.tsx`, `features/shelf/SleeveView.tsx` | Use `isEscapePress` |
| `design/brief/brand.md:46`, `design/art/README.md:113-130` | Settings covers the fader; new rules |

**Existing tests that will fail, and why**

| Test | Why |
|---|---|
| `ui/scripts/art/layout.test.ts` (lines 64 to 169) | Pins h 214, the end at 234 and the old messages |
| `features/turntable/scene/panelRects.test.ts` | Pins `settingsOverShelf` and 214 |
| `features/window/settingsLayout.test.ts:8-15` | Inner height 206; it becomes 267 |
| `bounds.test.ts:326-342` | Two sizes; one test at 275 replaces both |
| `features/window/settings.css.test.ts:33-42` | Names the removed class |
| `features/window/SettingsView.test.tsx`, `TopBarContainer.test.tsx`, `App.panels.test.tsx` | Test the switch of size. Keep "a record arriving moves no focus", now with one size |
| `closeKeys.test.tsx` | Passes `recordOn` (typecheck) |

**New tests, written first**

- The validator refuses a Settings rect that does not end where `shelf` does, and still refuses a sleeve back past 234.
- With Settings open, the strip is hidden and still mounted; `turntable.css` has the shadow rule (read as text).
- Every row of the Escape table, each with focus in Settings, the top bar and the body.
- A held Escape closes only Settings.
- Closing Settings keeps the sleeve, its page and its question, with focus on the Settings button.

### Slice 2: login gap, dates, "Try again" (130 to 230)

| File | Change |
|---|---|
| `features/auth/auth.css`, `features/history/history.css` | One rule each |
| `ui/scripts/text-metrics.mjs`, `features/window/textMetrics.ts` | Tabular digit width; the block is rewritten by `pnpm -C ui metrics` |
| `features/history/HistoryView.tsx` | `tabularWidth` in `timeColumn`; fix the comment |

**Will fail:** `HistoryView.paging.test.tsx:334-354` in the accessible face, because it expects the proportional width; the cases at 2x in the pixel face stay green if that font has no `tnum` [A]. `textMetrics.test.ts:139` stays green once `readAdvances` returns the new number and the block is regenerated.

**New tests:** the auth rule has more weight than `.device p` (read as text); a date of ones ("Nov 11, 2025") reserves its tabular width in both faces; every date of the year fits the row in `bounds.test.ts`; the rule for "Try again".

### Slice 3: display text (80 to 150)

Files: `App.tsx`, `TurntableContainer.tsx`, `TurntableView.tsx`, `displayLine.ts` (the new text beside `IDLE_TEXT`).

**Will fail:** `App.test.tsx:373`, which expects "Put a record on." while logged out. `TurntableContainer.loggedOut.test.tsx:51-62` must stay green: no alert and no status.

**New tests:** the text for each session kind, `loading` and `connected` included; no frame with the new text when the check ends connected; focus and live regions unchanged when it connects; a notice still wins; both rows fit 171 at 2x, 3x and 4x in both faces.

### Slice 4: the lines (450 to 700, over the proposal's 250 to 400)

Three PRs:

| PR | Content | Lines |
|---|---|---|
| 4a | Run builder and three masks in `dimMask.ts`; `SheetsReady` holds seven masks. No visible change | 150 to 220 |
| 4b | `SleeveLines.tsx` and its sheet, `linesFor`, the report from the view, hidden under Settings | 180 to 280 |
| 4c | `motion/sleeveHold.ts`, `useSleeveLines`, `DIM_WHOLE_FROM`, `onEject` returns its promise; `design/brief/brand.md` | 150 to 250 |

4b alone still blinks before an eject. Do not release between 4b and 4c.

**Will fail:** `sleeveSteps.test.ts:76,93` (the step gains a field). **Must stay green, unchanged:** `dimMask.test.ts`; `TurntableView.pullout.test.tsx:362-394` (Put back waits, ejects once, is taken back). `tripOverlay.css.test.ts` and `SheetsReady.test.tsx` are not affected: they check with `toContain` and on other files.

**New tests**

- 4a: every pixel of each mask against the rows, columns and holes above. No run on rows 16, 17 or below 296, or on columns 0 and 199. Our half and whole masks are subsets of the trip's rows.
- 4b: the level of each step, out, back and reversed at each step; reduced motion never gives `half`; document order and z-index against every layer in the table; none in the same render as a side that starts; not drawn while Settings is open.
- 4c: `nextHold` as a table; the "every ending" test; a frame by frame test from the press to level 3, with the needle up and cued, where no frame is below whole; the lines do not come back after level 3, also when Settings closes during the trip; a record that goes while the sleeve is at rest, moving or on step 0.

## Checks

Automatic, on every slice: `pnpm -C ui test`, `lint`, `typecheck`, `tokens:check`, `art:check`, `metrics:check`, and `cargo test --workspace`.

On screen, in the browser harness, at 2x, 3x and 4x, in both faces, with the CRT on and off:

| Slice | Look at |
|---|---|
| 1 | Columns 0 to 9 and 190 to 199 equal the bare chassis with Settings open: cued, playing, needle up, runout, and over the sleeve moving, at rest and asking |
| 2 | One clear row over the login key; no date past its line; the width of "Try again", alone and over the lists |
| 3 | Both rows, with no marquee |
| 4 | Column 5 at rest; step 0 out and back; the display clear; the counter with the CRT on; the hand-over frame by frame; the performance check |

On the counter, the new lines fall on even rows and the CRT's on odd ones (the glass starts at row 263 [V `components/crt.css:35-39`]), so they alternate and never share a row.

**USER.** The maintainer approves the stills of slices 2 and 3 and each slice live. The moving prototype of slice 4 is approved already; the real thing must match it or be better. The one intended difference is the bay hole in `held`.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification or process-integration boundary.

## Migration / Rollout

None. No data, IPC or preference change and no one-way door. Each PR reverts alone, except that slice 4 relies on slice 1 to hide the margins: revert 4 (4c, 4b, 4a) before 1.

## Risks

| Risk | Answer |
|---|---|
| Lines left on the deck | The guarantee and the table test in decision 5 |
| An eject slower than 1.5 s blinks | Accepted: better than a deck that stays lined. Measure a normal eject in 4c [A] |
| Playback starts elsewhere while a Put back waits: the eject is still sent, as today | Not changed. The lines then hold by the same rules |
| The three masks add to start-up | Small SVG text, built once [A] |

## Spec scenarios adjusted

The delta spec now has these three points. Every scenario of "Lines behind the sleeve back" can be built. Two points on wording, and one scenario elsewhere that cannot be built as written:

1. **"The lines at rest"** says the bay and the glass are lined. Both are already `shade` [V `ui/scripts/art/sheets/chassis.mjs:115,122`], so the lines only show on their edges, the digits and the glints. A test can only check that the even rows are `#4b5747`.
2. **"Put back in the sleeve" while the sleeve returns**: "no frame shows fewer lines" needs "outside the sleeve". When the cover is back in the bay, it is clear.
3. **"The session connects"** (Observable states) says focus does not move with focus "on any control". The gate and its heading and key disappear when the session connects [V `features/auth/AuthView.tsx:96`], so focus on them cannot stay. Suggested: "on a control that is still there, or on the display's heading".

## Resolved questions

1. **The two other lost margins** (decision 6): the login heading's 1 px and the side heading's 2 px in the shelf's open sleeve. Slice 2 fixes both, one selector each, and shows them in its still. The style sheets already ask for both, and the main spec asks for the second ("2 art pixels of air lie under every side heading").
