# Tasks: Panels over a loaded record

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,030 to 1,630 authored, tests included, outside `openspec/`, over 4 PRs |
| 400-line budget risk | High (PR 1 and PR 3 may pass 400) |
| Chained PRs recommended | Yes |
| Suggested split | PR 1, 2, 3, 4, in order; fallback splits for PR 1 and PR 3 below |
| Delivery strategy | ask-on-risk |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

The maintainer approved four PRs stacked to `main`, about 400 lines each, on 2026-12-21.

### Suggested Work Units

| Unit (lines) | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 (340-500) | Settings down to row 295; Escape one layer at a time | 1 | `pnpm -C ui test` for `layout`, `Settings`, `TopBar`, `App` | Browser harness, invented records | Revert the PR; revert PR 4 and PR 3 first |
| 2 (210-380) | Login gap, lost margins, dates, "Try again", display text | 2 | `pnpm -C ui test` for `auth`, `History`, `textMetrics`, `bounds`, `App` | Browser harness | Revert the PR; independent |
| 3 (330-500) | Line masks, then the layer behind the sleeve back | 3 | `pnpm -C ui test` for `dimMask`, `SheetsReady`, `sleeveSteps`, `SleeveLines` | Browser harness | Revert the PR; revert PR 4 first |
| 4 (150-250) | Lines stay until the trip's own are whole | 4 | `pnpm -C ui test` for `sleeveHold`, `SleeveLines`, `TurntableView` | Browser harness, stand-in eject with a chosen delay | Revert the PR |

Fallback splits, used only when the line count clearly passes 400:

- PR 1 becomes 1a (tasks 1.2 to 1.5, Settings) and 1b (tasks 1.6 and 1.7, Escape).
- PR 3 becomes 3a (tasks 3.1 and 3.2, masks, no visible change) and 3b (the rest).

Any other overrun: stop and ask (ask-on-risk).

No release happens between PR 3 and PR 4. Without PR 4 the lines blink before an eject.

## How every phase works

- Order: phases are sequential, with one writer. No task runs in parallel. Each PR branches from `main` after the one before it is merged.
- TDD: write the tests, run them, see them fail (RED), then write the code until they pass (GREEN). Record RED and GREEN output in `openspec/changes/panels-over-record/apply-progress.md`. A RED test may need empty signatures to compile. Tests ship in the same commit as the code. Conventional Commits.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/` and generated files. Never cut tests or comments to fit.
- GATES: `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui tokens:check`, `pnpm -C ui art:check`, `pnpm -C ui metrics:check`, `pnpm -C ui build`. A new worktree needs `pnpm install` once.
- Generated files (`ui/src/styles/tokens.css`, `ui/src/assets/sprites/`, `ui/src/ipc/bindings/`, the generated block of the text metrics) change only through their command.
- On-screen checks use the browser harness with a stand-in shell and invented records, outside the repository. No login, no request and no audio. Every screen is checked at 2x, 3x and 4x, in the pixel and accessible faces, with the CRT effect on and off.
- Tasks marked USER belong to the maintainer. An agent never ticks them.

## Phase 1: Settings and Escape (PR 1, design slice 1)

- [x] 1.1 Bring `main` into `feat/panels-over-record`, so the archive of `shelf-refresh-cost` is present. Then tick task 6.3 in `openspec/changes/archive/2026-12-21-shelf-refresh-cost/tasks.md` (the maintainer approved it on 2026-12-21, after the archive). Done when committed on its own.
- [x] 1.2 RED, Settings rect: in `ui/scripts/art/layout.test.ts`, the validator refuses a `settings` rect that does not end where `shelf` ends, still refuses one that starts lower than the display, and still refuses a sleeve back past row 234. In `ui/src/features/turntable/scene/panelRects.test.ts`, one Settings rect `{10, 20, 180, 275}`. In `ui/src/features/window/settingsLayout.test.ts`, inner height 267. In `ui/src/bounds.test.ts`, one fit test at height 275 in both faces replaces the two sizes. In `ui/src/features/window/settings.css.test.ts`, the right and bottom `mist` edges are on `.panel.settings` and `settings--over-shelf` is gone. In `ui/src/features/window/SettingsView.test.tsx`, `ui/src/features/window/TopBarContainer.test.tsx` and `ui/src/App.panels.test.tsx`, replace the size-switch tests with one size, and keep "a record arriving moves no focus". Remove `recordOn` from `ui/src/closeKeys.test.tsx`. Done when they fail.
- [x] 1.3 GREEN: set `settings` to `{10, 20, 180, 275}` in `design/art/layout.json`; in `ui/scripts/art/layout.mjs` take `settings` out of `PANELS` and make `settingsProblems` require the end of `shelf`; drop `settingsOverShelf` from `ui/src/features/turntable/scene/layout.ts`; drop `recordOn` from `ui/src/App.tsx`, `ui/src/features/window/TopBarContainer.tsx` and `ui/src/features/window/SettingsView.tsx`; move the edges in `ui/src/features/window/settings.css`. No sprite is regenerated; `pnpm -C ui art:check` confirms it. Done when 1.2 passes.
- [x] 1.4 RED then GREEN, bare margins: in `ui/src/features/turntable/TurntableView.test.tsx` and `ui/src/App.panels.test.tsx`, with Settings open the strip is hidden and still mounted, the section carries `data-settings`, and on close the sleeve, its page, its question and its shadow are as before. In `ui/src/features/turntable/turntable.css.test.ts` (create if absent), read the sheet as text for the shadow rule under `[data-settings]`. Then pass `settingsOpen` from `ui/src/App.tsx` through `ui/src/features/turntable/TurntableContainer.tsx` to `ui/src/features/turntable/TurntableView.tsx`, add it to `stripHidden`, and add the rule to `ui/src/features/turntable/turntable.css`. Done when they pass.
- [x] 1.5 Update the Settings text in `design/brief/brand.md` (it covers the fader) and the layout rules in `design/art/README.md`. Add one line for listeners about the Settings size under 1.1.0 "Also fixed" in `CHANGELOG.md`. Change `docs/roadmap.md` only if a line there is now false. Done when committed with 1.2 to 1.4 as the Settings commit.
- [x] 1.6 RED, Escape: create `ui/src/App.escape.test.tsx` with every row of the table in design decision 3 (sleeve at rest, moving, asking, the shelf's open sleeve, Settings alone, sleeve alone), each with focus in Settings, on the top bar and on the body; the first press closes only Settings with focus on the Settings button, the second acts on the sleeve; a repeated `keydown` closes only Settings and never acts on a sleeve afterwards. Create `ui/src/features/window/escape.test.ts` for `isEscapePress` (Escape and not `event.repeat`). Done when they fail.
- [x] 1.7 GREEN: create `ui/src/features/window/escape.ts`; in `ui/src/features/window/TopBarContainer.tsx` listen on `window` in the capture phase and call `preventDefault()` and `stopImmediatePropagation()`; use `isEscapePress` in `ui/src/features/turntable/SleeveBack.tsx`, `ui/src/features/turntable/TurntableView.tsx` and `ui/src/features/shelf/SleeveView.tsx`. Add one changelog line for the Escape order in `CHANGELOG.md`. Done when 1.6 and the existing Escape tests pass; commit as the Escape commit.
- [x] 1.8 Run GATES and `cargo test --workspace` once (`design/art/layout.json` changed). Run the line count. Done when all pass and the count is recorded.
- [x] 1.9 On screen, in the browser harness (2x, 3x, 4x, both faces, CRT on and off): with Settings open, columns 0 to 9 and 190 to 199 equal the bare chassis (cued, playing, needle up, runout, and over the sleeve moving, at rest and asking); Settings covers columns 10 to 189 and rows 20 to 294 with `#dde3cf` edges, also over the shelf, history and open sleeve; its rows fit; a trip's lines still show beside it. Compare with the approved still. Done when the results are recorded.
- [x] 1.10 USER: approve the screens of Settings and the Escape behaviour.
- [x] 1.11 USER: approve push and PR 1 (or 1a and 1b), then merge.

## Phase 2: Small fixes and display text (PR 2, design slices 2 and 3)

Checked: the accessible font has the `tnum` feature, and all its digits are 639 units of 1000. The pixel font has none, so it keeps its proportional table. The `font-variant-numeric` fallback of design decision 6 is not needed.

- [x] 2.1 Prepare stills, outside the repository: login, history dates and "Try again" before and after, and the display text in both faces at 2x, 3x and 4x. Done when they can be shown.
- [x] 2.2 USER: approve the stills before the code (record it if already approved).
- [x] 2.3 RED then GREEN, lost margins: in `ui/src/features/auth/auth.css.test.ts` and `ui/src/features/shelf/shelf.css.test.ts` (create if absent), read each sheet as text: the login body gap, the login heading gap and the open sleeve's side heading gap each have more weight than `.device p` and the heading reset. Then fix one selector each in `ui/src/features/auth/auth.css` (`.auth .auth__body`, and the heading) and `ui/src/features/shelf/shelf.css`. Add one line for the login key in `CHANGELOG.md`. Done when they pass; commit.
- [x] 2.4 RED, dates: in `ui/src/features/window/textMetrics.test.ts`, `tabularWidth` uses 639 of 1000 per digit in the accessible face and the proportional table in the pixel face. In `ui/src/features/history/HistoryView.paging.test.tsx` (the cases near lines 334 to 354 now expect the tabular width in the accessible face) add "Nov 11, 2025" and a date of wide digits in both faces. In `ui/src/bounds.test.ts`, every date of the year fits its row. Done when they fail.
- [x] 2.5 GREEN: make `ui/scripts/text-metrics.mjs` read the `tnum` digit width per face (no number for a face without it); add `tabularWidth` to `ui/src/features/window/textMetrics.ts` and rewrite its generated block with `pnpm -C ui metrics`; use it in `timeColumn` in `ui/src/features/history/HistoryView.tsx` and in the history check of `ui/src/bounds.test.ts`; correct the comment. Add one changelog line for the dates in `CHANGELOG.md`. Done when 2.4 and `pnpm -C ui metrics:check` pass; commit.
- [x] 2.6 RED then GREEN, "Try again": in `ui/src/features/history/history.css.test.ts` (create if absent), `.history__action` sets `align-self: flex-start`; in `ui/src/bounds.test.ts`, its width is whole art pixels and narrower than the column in both faces, alone and over the lists. Then add the rule to `ui/src/features/history/history.css`. Add one changelog line in `CHANGELOG.md`. Done when they pass; commit.
- [x] 2.7 RED, display text: in `ui/src/App.test.tsx` (the case near line 373 now expects the new text while logged out), test each session kind: logged out, connecting, denied, missing client ID and error show "Connect to Spotify first."; `loading` and `connected` show "Put a record on."; a check that ends connected shows no frame with the new text; when the session connects, row 2 changes, focus does not move and no live region changes; a fault, volume failure or notice still wins the row. In `ui/src/bounds.test.ts`, both rows fit 171 art px at 2x, 3x and 4x in both faces. Done when they fail. `ui/src/features/turntable/TurntableContainer.loggedOut.test.tsx` (read-only) stays green.
- [x] 2.8 GREEN: add `CONNECT_FIRST_TEXT` beside `IDLE_TEXT` in `ui/src/features/turntable/displayLine.ts`; derive `connectFirst` (neither `connected` nor `loading`) in `ui/src/App.tsx`; pass it through `ui/src/features/turntable/TurntableContainer.tsx` to `phaseFor` in `ui/src/features/turntable/TurntableView.tsx`, default `false`. `loggedIn` and `headingFor` do not change. Add one changelog line in `CHANGELOG.md`. Done when 2.7 passes; commit.
- [x] 2.9 Run GATES and the line count. `cargo test --workspace` is not needed: neither `layout.json` nor anything Rust reads changed. Done when all pass and the count is recorded.
- [x] 2.10 On screen (2x, 3x, 4x, both faces, CRT on and off): at least one clear art row between the login text and the key's ink edge; 1 px under the login heading and 2 px under each side heading; no date or time past its line; "Try again" as wide as its words, alone and over the lists; both display rows with no marquee. Done when the results are recorded.
- [x] 2.11 USER: approve the screens.
- [x] 2.12 USER: approve push and PR 2, then merge.

## Phase 3: Lines behind the sleeve back (PR 3, design 4a and 4b)

`ui/src/features/turntable/scene/dimMask.test.ts` does not change: it proves the trip's four masks are byte for byte as before. PR 3 alone still blinks before an eject, so no release happens before PR 4.

- [x] 3.1 RED, masks: create `ui/src/features/turntable/scene/dimMask.lines.test.ts`, checking every pixel of each mask: half is rows that are multiples of 4 from 20 to 296; whole is even rows 18 to 296, row 296 only on columns 2 to 197; held is whole plus a bay hole; all on columns 1 to 198 with platter and display holes; no run on rows 16, 17 or below 296, or on columns 0 and 199; half and whole are subsets of the trip's rows. In `ui/src/features/turntable/scene/SheetsReady.test.tsx`, the three new masks and the trip's four are held from the start. Done when they fail.
- [x] 3.2 GREEN: make the run builder of `ui/src/features/turntable/scene/dimMask.ts` one function with bounds and a hole test, keeping `maskOf` and its 200 x 284 box from row 16; hold the seven masks in `ui/src/features/turntable/scene/SheetsReady.tsx`. Done when 3.1 and `ui/src/features/turntable/scene/dimMask.test.ts` (read-only) pass; commit (no visible change).
- [x] 3.3 RED, level: in `ui/src/features/turntable/motion/sleeveSteps.test.ts`, `linesFor` for every step out, back and reversed at each step (not out: none; step index 0: half; any other step or rest: whole); the two exact "show" assertions near lines 76 and 93 gain the step index. Done when they fail.
- [x] 3.4 GREEN: add `LineLevel`, `linesFor` and the index on `SleeveStep` in `ui/src/features/turntable/motion/sleeveSteps.ts`. Done when 3.3 passes.
- [x] 3.5 RED, layer: create `ui/src/features/turntable/scene/SleeveLines.test.tsx` and `ui/src/features/turntable/scene/SleeveLines.css.test.ts`: `shade` colour and the mask per level; `aria-hidden`, `pointer-events: none`, z-index 2; document order between `SceneView` and `TurntableView`, checked against every layer of the table in design decision 4; not drawn while Settings is open, back on close. In `ui/src/features/turntable/TurntableView.pullout.test.tsx`: the level of each step out, back and reversed; reduced motion is whole at once and none at once, never half; a side that starts elsewhere gives none in the same render; a flip or disc change chosen on the back has no lines before the change starts. Done when they fail.
- [x] 3.6 GREEN: create `ui/src/features/turntable/scene/SleeveLines.tsx` and `ui/src/features/turntable/scene/sleeveLines.css`; report the level from `ui/src/features/turntable/TurntableView.tsx` in a layout effect; render the layer in `ui/src/features/turntable/TurntableContainer.tsx` and pass it `settingsOpen`. Add one changelog line for the lines in `CHANGELOG.md`. Done when 3.5 passes; commit.
- [x] 3.7 Run GATES and the line count. `cargo test --workspace` is not needed: neither `layout.json` nor anything Rust reads changed. Done when all pass and the count is recorded.
- [x] 3.8 On screen (2x, 3x, 4x, both faces, CRT on and off): column 5 at rest is `#4b5747` on even rows 18 to 296 and `#8e9a82` on odd rows; no line on rows 0 to 17, columns 0 and 199, the display, the sleeve or the platter; counter and empty bay lined; on the counter the new lines and the CRT's never share a row; step 0 out and back; the first opening after a cold start has its first step; a click on a lined part does nothing; with Settings open the margins are bare. Match the approved moving prototype or better it. Done when the results are recorded.
- [x] 3.9 Performance check in the harness, on an album with short titles: lift the needle, open the sleeve at once, turn on paint flashing and record 5 s. Pass: flashes only in the platter's box for under 1 s, then none, and no animation frames. Done when recorded; a fail is reported before any `will-change` is added.
- [x] 3.10 USER: approve the screens.
- [x] 3.11 USER: approve push and PR 3 (or 3a and 3b), then merge. No release until PR 4 is merged.

## Phase 4: The lines stay until the trip's are whole (PR 4, design 4c)

- [x] 4.1 RED, state machine: create `ui/src/features/turntable/motion/sleeveHold.test.ts` with `nextHold` as a table over the states `none`, `waiting`, `sent` and `leaving` of design decision 5: taken back (no eject), bay reached (`sent`), record gone while waiting (`leaving`, no eject), record gone at rest, moving or on step 0, `shown === null`, a record on again, and the timer. Done when it fails.
- [x] 4.2 RED, every ending: in `ui/src/features/turntable/scene/SleeveLines.test.tsx` and `ui/src/features/turntable/TurntableView.pullout.test.tsx`, with fake timers and a hand clock, one table over every row of "Every ending" in design decision 5 that ends with no lines drawn (never weaken this test): eject runs, fails, is refused, is dropped (at most 250 ms after the answer), never answers (1.5 s after the call), taken back, record goes on its own, reduced motion, record that never landed, another record put on during the trip. Add a frame by frame test from the press to trip level 3, needle up and cued, with no frame below whole and the bay clear in `held`; the lines do not come back after level 3, also when Settings closes during the trip; a flip and a disc change follow the step rule. Done when they fail.
- [x] 4.3 GREEN: create `ui/src/features/turntable/motion/sleeveHold.ts` and `ui/src/features/turntable/useSleeveLines.ts` (`HOLD_LIMIT_MS = 1500`, 250 ms after a settled answer), replacing the `ejectWaits` ref in `ui/src/features/turntable/TurntableView.tsx`. Done when 4.1 passes.
- [x] 4.4 GREEN, hand-over: export `DIM_WHOLE_FROM` from `ui/src/features/turntable/motion/trip.ts`; make `onEject` return the command's promise in `ui/src/features/turntable/TurntableContainer.tsx`; in `ui/src/features/turntable/scene/SleeveLines.tsx` subscribe to `motion`, turn off in the draw where `frame.trip.dim` reaches it, and stay off until the level leaves `held`, also while Settings hides the layer. Done when 4.2 passes and the "Put back waits, ejects once, is taken back" tests of `ui/src/features/turntable/TurntableView.pullout.test.tsx` pass unchanged; commit.
- [x] 4.5 Describe the lines behind the sleeve back, and their stay until the trip's, in `design/brief/brand.md`. No new changelog line: the hold was never released without it. Done when committed.
- [x] 4.6 Measure a normal eject against the 1.5 s limit without a real player: list the Spotify requests on the eject path of `src-tauri/src/commands/turntable.rs` (read-only), and record in `openspec/changes/panels-over-record/apply-progress.md` the expected time, marked as not measured live, with what happens when it is slower (the lines go at 1.5 s and the trip draws its own). Done when recorded.
- [x] 4.7 USER: decide whether the limit stands on that record or whether you want a real eject timed, and how. A time over 1.5 s is discussed before the PR.
- [x] 4.8 Run GATES and the line count. `cargo test --workspace` is not needed: neither `layout.json` nor anything Rust reads changed. Done when all pass and the count is recorded.
- [x] 4.9 On screen (2x, 3x, 4x, both faces, CRT on and off): "Put back in the sleeve" while the sleeve returns, frame by frame to the hand-over, needle up and cued; taken back; a record removed from elsewhere; stand-in eject answers that fail, arrive late and never arrive; Settings opened and closed during the trip; reduced motion. The only intended difference from the approved prototype is the bay hole in `held`. Done when the results are recorded.
- [x] 4.10 USER: approve the screens.
- [x] 4.11 USER: approve push and PR 4, then merge.

## Phase 5: Verify and archive

- [ ] 5.1 On merged `main`, run GATES, `cargo test --workspace` and `cargo build --workspace`; run sdd-verify and check every scenario and success criterion. Done when `openspec/changes/panels-over-record/verify-report.md` records the results.
- [ ] 5.2 Run sdd-archive for `openspec/changes/panels-over-record/`, merging the deltas into `openspec/specs/`; check that the merged app-shell spec does not contradict the line description where it still describes an `ink` dither. Done when archived.
- [ ] 5.3 USER: approve push, PR and merge of the verify and archive record.

## Spec coverage

"Kept" means existing behaviour: its tests stay green under the GATES and 5.1 checks it.

| Scenario group | Tasks |
|---|---|
| **app-shell: Lines behind the sleeve back** | |
| The lines at rest | 3.1, 3.5, 3.8 |
| In and out by steps; Reversed halfway; Reduced motion | 3.3 to 3.6, 3.8 |
| The record is clear while the sleeve moves | 3.1, 3.8 |
| Still at rest | 3.9 |
| The background takes no action | 3.5, 3.8 |
| "Put back" while the sleeve returns; The request is taken back | 4.1 to 4.4, 4.9 |
| The record leaves on its own; The action that was to follow does not run | 4.1 to 4.4, 4.6, 4.9 |
| A flip or a disc change after the sleeve | 3.5, 4.2 |
| A side starts from elsewhere | 3.5, 3.6 |
| **app-shell: Settings panel** | |
| One size with and without a record; A record arrives while the panel is open | 1.2, 1.3, 1.9 |
| Bare margins; Over the sleeve back; Closing over the sleeve back | 1.4, 1.9, 3.5 |
| Escape; Escape over the sleeve back | 1.6, 1.7 |
| A trip's lines still show beside the panel; The panel is above the trip's dither | 1.9 (kept) |
| Open and close; Session block; Log out by keyboard | 1.3 (kept) |
| Window size row, by keyboard, nothing to choose | 1.2, 1.3 (kept) |
| **app-shell: Legibility** | |
| Contrast; Side counter on the plate; The counter is not announced | 3.5, 3.8 (kept) |
| No colour fringes; Non-Latin title; Accessible font | 2.10 (kept) |
| **app-shell: Track list on the back of the sleeve** | |
| Click on the moving box and Escape | 1.6, 1.7, 3.5 |
| Change-side confirmation; A paged side asked for | 1.6, 1.7 (kept) |
| Open the sleeve; One side at a time; Choose and return; A side key cued; Mid-side confirmation; Reduced motion | 3.5 (kept) |
| Lift the needle first; Display content; Fault on the display | 2.7 (kept) |
| **app-shell: Layout spacing** | |
| The login key does not touch the text; Air around text | 2.3, 2.10 |
| The open sleeve's one key row and its air | 2.3, 2.10 |
| Panels end above the fader; The history and the open sleeve take the whole body | 1.2, 1.3, 1.9 |
| Keys on the art grid | 2.6 (kept) |
| Pager and rows at rest; Close keys | 1.2, 2.6 (kept) |
| Speed plate and Drop/Lift key; Plate centred; Plate glass | 3.8 (kept) |
| Key families; Hover | 2.10 (kept) |
| **app-shell: Observable states** | |
| Not connected; The session is still being checked; The session connects | 2.7, 2.8, 2.10 |
| Idle display copy | 2.7 |
| Runout; A command in flight; Row 2 holds the heading alone; Side counter by state | 2.8 (kept) |
| **listening-history: History paging** | |
| Dates end on their line; Time column per group | 2.4, 2.5, 2.10 |
| Try again takes its own width | 2.6, 2.10 |
| Page size fits; Next and previous; Empty history; Short play time | 2.4 (kept) |
