# Verify report: panels over a loaded record

## Verdict

**PASS WITH WARNINGS.** 0 CRITICAL, 2 WARNING, 4 SUGGESTION.

All gates pass, every delta scenario has a passing named test, an on-screen record, or both, and every success criterion is met. The two warnings are about spec text that the archive would carry into `openspec/specs/`, not about behaviour that fails.

- Verified tree: commit `190875f` of `feat/panels-over-record`, which is the tree `main` gets with the last PR.
- Base before the change: `81b27b1`. Outside `openspec/`: 2632 lines added, 316 deleted.
- Mode: Strict TDD. Artifact store: openspec.
- Tasks: 1.1 to 4.11 are ticked. 5.1 (this report), 5.2 (archive) and 5.3 (USER) are open. No task was ticked or changed here.

## Gates

| Command | Result |
|---|---|
| `pnpm -C ui test` (`ELEPE_BROWSER` set to the local Chrome) | Exit 0. 198 files, 4814 passed, 4 skipped, no timeout |
| `pnpm -C ui lint` | Exit 0 |
| `pnpm -C ui typecheck` | Exit 0 |
| `pnpm -C ui tokens:check` | Exit 0 |
| `pnpm -C ui art:check` | Exit 0, `art:check: ok` |
| `pnpm -C ui metrics:check` | Exit 0 |
| `pnpm -C ui build` | Exit 0 |
| `cargo fmt --all --check` | Exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | Exit 0 |
| `cargo test --workspace` | Exit 0. 28 suites, 966 passed, 0 failed, 1 ignored |
| `cargo build --workspace` | Exit 0 |
| `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS="-D warnings"` | Exit 0 |

`git status` was empty after all gates, so `ui/src/ipc/bindings` is unchanged.

## Scenarios

Evidence key: T is a named test in the passing suite, S is the on-screen record in `apply-progress.md` (read, not repeated here), C is code read for this report. Paths are under `ui/src/`; `tt/` is `features/turntable/`.

### app-shell: Lines behind the sleeve back

| Scenario | Result | Evidence |
|---|---|---|
| The lines at rest | Pass | T `tt/scene/dimMask.lines.test.ts` "every pixel is lit on its rows, on columns 1 to 198...", "the bay and the side counter are lined..."; C `tt/scene/dimMask.ts`; S 3.8 |
| In and out by steps | Pass | T `tt/TurntableView.pullout.test.tsx` "is interlaced on the first step out...", "goes back the same way..."; S 3.8 |
| Reversed halfway | Pass | T same file, "reversed on step %i of the way out", "reversed %i frames into the way back"; S 3.8 |
| Reduced motion | Pass | T same file, "under reduced motion is whole at once and none at once, never interlaced"; S 4.9 |
| The record is clear while the sleeve moves | Pass | T `dimMask.lines.test.ts`, platter hole checked pixel by pixel; C `inPlatterHole`; S 3.8 |
| Still at rest | Pass, record only | S 3.9 (no paint or frame from 1 s to 6.7 s). Taken before Phase 4, see S3 |
| The background takes no action | Pass | T `tt/scene/SleeveLines.test.tsx` "is hidden from assistive technology and announces nothing"; `SleeveLines.css.test.ts` "takes no pointer"; S 3.8 |
| "Put back in the sleeve" while the sleeve returns | Pass for an eject that takes the record off within the limit, see W1 | T `SleeveLines.test.tsx` "on every frame from the press to the trip's level 3, %s" (needle up and cued); S 4.9 |
| The request is taken back | Pass | T "the request is taken back: no eject, and the step rule, also on the next close"; S 4.9 |
| The record leaves on its own | Pass | T "the record goes on its own, the sleeve %s...", "reduced motion: they go with the sleeve"; S 4.9 (at rest only on screen) |
| The action that was to follow does not run | Pass | T "%s: they go 250 ms after the answer", "the eject is dropped...", "the eject never answers..."; S 4.9 |
| A flip or a disc change after the sleeve | Pass | T "follow the step rule before and during %s"; pullout "has left before %s chosen on the back can start" |
| A side starts from elsewhere | Pass | T pullout "goes in the same render as a side that starts elsewhere, %s..."; S 3.8 |

### app-shell: Settings panel

| Scenario | Result | Evidence |
|---|---|---|
| Open and close | Pass | T `features/window/TopBarView.test.tsx` "reports the settings panel state with aria-expanded" |
| Session block in settings | Pass | T `App.settings.test.tsx` "shows the account name and Log out in the panel and nowhere else" |
| Log out by keyboard | Pass | T same file, including "Log out also lifts inert..." |
| Escape | Pass | T `App.escape.test.tsx` "closes it, and a second press does nothing" |
| Window size row | Pass | T `features/window/SettingsView.test.tsx` "has a Window size key between CRT effect and Log out..." |
| Window size by keyboard | Pass | T `features/window/TopBarContainer.test.tsx` "TopBarContainer window size" |
| Nothing to choose | Pass | T `features/window/SettingsView.test.tsx` "with nothing to change it is aria-disabled, keeps focus and a press does nothing" |
| The panel is above the trip's dither | Pass | T `features/window/settings.css.test.ts` "(R3-8) is above the trip overlay's dither..."; S 1.9 |
| One size with and without a record | Pass | T `tt/scene/panelRects.test.ts`; `App.panels.test.tsx` "Settings ends at row 295 over the crate...", "with a record on Settings has the same size as with none"; `bounds.test.ts` "Settings is 275 high..."; S 1.9 |
| A record arrives while the panel is open | Pass | T `App.panels.test.tsx` "a record arriving while it is open... never mounted again"; S 1.9 (focus checked on screen) |
| Bare margins | Pass | T `tt/TurntableView.test.tsx` "hides the strip..."; C `turntable.css` `[data-settings]` rule; S 1.9 (pixel by pixel) |
| Over the sleeve back | Pass | T `App.panels.test.tsx` "over the sleeve back..."; `SleeveLines.test.tsx` "is not drawn while Settings is open..."; S 1.9 and 3.8 |
| Closing over the sleeve back | Pass | T `App.panels.test.tsx` "closing leaves its page and its question as they were" |
| Escape over the sleeve back | Pass | T `App.escape.test.tsx` rows "at rest", "moving", "a question asked", each with first and second press |
| A trip's lines still show beside the panel | Pass, record only | S 1.9; C `settings.css` z-index 5 over the trip's 4 |

### app-shell: Legibility

| Scenario | Result | Evidence |
|---|---|---|
| Contrast | Pass | No colour pair changed; C diff. Covered by the green style tests, no single ratio test found |
| No colour fringes | Pass | T `styles/fringe.test.ts` "the text style rule asks for grayscale antialiasing"; no new browser scan |
| Non-Latin title | Pass | T `styles/fonts.test.ts` "fallback face" |
| Accessible font | Pass | T `styles/typography.test.ts` "is Atkinson Hyperlegible, then Unifont..." |
| Side counter on the plate | Pass | T `bounds.test.ts` "the side counter on the plate (R2-D4)"; `tt/PlateGlass.test.tsx`; S 3.8 (lines cross it) |
| The counter is not announced | Pass | T `tt/TurntableContainer.test.tsx` "changes no live region on a tick..." |

### app-shell: Track list on the back of the sleeve

| Scenario | Result | Evidence |
|---|---|---|
| Open the sleeve | Pass | T pullout "the bay is empty while the sleeve is out"; `TurntableContainer.scene.test.tsx` |
| Lift the needle first | Pass | T `tt/TurntableView.hint.test.tsx` |
| One side at a time | Pass | T `tt/SleeveBack.card.test.tsx` "only one side shows..." |
| Click on the moving box and Escape | Pass | T `App.escape.test.tsx` "the moving sleeve"; pullout suite |
| Choose and return | Pass | T `tt/TurntableView.test.tsx` "choosing a track"; `TurntableContainer.test.tsx` |
| Mid-side confirmation | Pass | T `tt/SleeveBack.test.tsx` "asks before it gives up the place with the needle up..." |
| Change-side confirmation | Pass | T `SleeveBack.card.test.tsx` "the confirmation is two static rows..." |
| A paged side asked for | Pass | T same file, "a paged question keeps --bottom-height..." and the paging key cases |
| A side key with the record cued | Pass | T `tt/SleeveBack.test.tsx` "puts a side on at once..." |
| Reduced motion | Pass | T pullout reduced motion cases |
| Display content | Pass | T `tt/TurntableView.display.test.tsx` "holds no track list in %s" |
| Fault on the display | Pass | T `bounds.test.ts` "every fault message and todo fits one row..."; display suite |

### app-shell: Layout spacing

| Scenario | Result | Evidence |
|---|---|---|
| Air around text | Pass | T `bounds.test.ts` budgets; `features/auth/auth.css.test.ts`; S 2.10 |
| The login key does not touch the text | Pass | T `auth.css.test.ts` "puts 2 art px under the body..."; C `auth.css`; S 2.10 (2 rows, 1 clear) |
| Panels end above the fader | Pass | T `App.panels.test.tsx` "only the sleeve back ends above the fader row..." |
| The history and the open sleeve take the whole body | Pass | T `App.panels.test.tsx` "Settings ends at row 295 over..."; `scene/panelRects.test.ts`. On screen for Settings over them: not captured, see S2 |
| Speed plate and Drop/Lift key | Pass | T `TurntableView.test.tsx` "TurntableView Drop/Lift key (G3 D1)" |
| Plate centred between the key and the bay | Pass | T `ui/scripts/art/layout.test.ts` "speedPlate passes the key spacing and bay-clear rules..."; rect unchanged by this change |
| Plate glass | Pass | T `components/crt.test.tsx` "the layer order is glass, CRT, frame glints, text"; `bounds.test.ts` glint rows |
| Keys on the art grid | Pass | T `bounds.test.ts` "is as wide as its words in whole art px..." and the key row cases |
| Pager and rows at rest | Pass | T `components/Pager.test.tsx` |
| Close keys | Pass | T `closeKeys.test.tsx` |
| The open sleeve's one key row and its air | Pass | T `features/shelf/shelf.css.test.ts`, `crateLayout.test.ts`; S 2.10 (2 rows under each side heading) |
| Key families | Pass | T `tt/keys.css.test.ts` |
| Hover | Pass | T `components/atoms.css.test.ts` "every key has a hover tone distinct from idle and pressed..." |

### app-shell: Observable states

| Scenario | Result | Evidence |
|---|---|---|
| Runout | Pass | T `tt/PlateGlass.test.tsx`, `TurntableView.test.tsx` |
| A command in flight | Pass | T `tt/TurntableView.pending.test.tsx` "activating Drop shows the pending cue..." |
| Idle display copy | Pass | T `App.test.tsx` "asks for a record while the session is %s" |
| Not connected | Pass | T `App.test.tsx` "says to connect first while the session is %s", "...after the access was denied"; `bounds.test.ts` "both rows of an empty platter while not connected fit 171 art px..."; S 2.10 |
| The session is still being checked | Pass | T "asks for a record...", "shows no frame with the connect text when the check ends connected" |
| The session connects | Pass | T "changes row 2 when the session connects, leaving focus on %s and the live regions alone" |
| Row 2 holds the heading alone | Pass | T `TurntableView.test.tsx` "holds the heading and nothing drawn beside it..." |
| Side counter by state | Pass | T `tt/PlateGlass.test.tsx` |

### listening-history: History paging

| Scenario | Result | Evidence |
|---|---|---|
| Page size fits the panel | Pass | T `features/history/HistoryView.paging.test.tsx` |
| Next and previous | Pass | T `components/Pager.test.tsx` |
| Empty history | Pass | T `HistoryView.paging.test.tsx` "an empty history shows the empty state and no pager..." |
| Time column per group | Pass | T same file, "HistoryView time column" |
| Dates end on their line | Pass | T same file, "the column of %s is the width it takes as drawn..."; `bounds.test.ts` "every date of a year... fits its row"; S 2.10 |
| Try again takes its own width | Pass | T `history.css.test.ts`; `bounds.test.ts` "the history's Try again key"; S 2.10 (47 to 68 of 172) |
| Short play time | Pass | T `HistoryView.paging.test.tsx` "HistoryView short play times"; `historyState.test.ts` "shortPlayedAt" |

## Success criteria of the proposal

| Criterion | Result |
|---|---|
| Settings covers columns 10 to 189, rows 20 to 294, `#dde3cf` edges, with and without a record | Met (rect tests, S 1.9) |
| Margins match the bare chassis, also over the sleeve back | Met (S 1.9) |
| Column 5 is `#4b5747` on even rows 18 to 296 and `#8e9a82` between | Met (mask test, S 3.8) |
| No line on rows 0 to 17, columns 0 and 199, the display or the sleeve | Met (mask test, S 3.8) |
| Step 1 out and the last step back at one row in four; reduced motion neither | Met |
| No scene repaint in 5 s at rest | Met on the Phase 3 record, see S3 |
| One clear row between the login text and the key's ink edge | Met (S 2.10) |
| No date past its line; "Try again" as wide as its text | Met |
| Both rows of the new display text fit 171 art px | Met |
| `pnpm -C ui test`, `lint`, `typecheck`, `art:check`, `cargo test --workspace` pass | Met |
| USER approvals of the prototype and each slice | Recorded in `tasks.md` and `apply-progress.md`; taken as recorded |

## Agreement of documents and code

- Masks match the stated geometry: even rows 18 to 296, columns 1 to 198, row 296 on columns 2 to 197, half level on multiples of 4, held level with the bay clear, display and platter clear (`ui/src/features/turntable/scene/dimMask.ts`).
- Limits in code: `HOLD_LIMIT_MS = 1500` and `SETTLED_MS = 250` (`ui/src/features/turntable/useSleeveLines.ts` lines 7 and 12).
- `design/brief/brand.md` and `CHANGELOG.md` agree with the code, apart from the wording in W1.
- The delta requirements marked MODIFIED keep every scenario of the main specs, so the archive drops none.

## Findings

### CRITICAL

None.

### WARNING

**W1. The spec text promises more than the code does about the wait for an eject.**

- `specs/app-shell/spec.md` line 11 (delta): the lines MUST stay whole until the action's own lines are whole, and when the action does not run they MUST go with the sleeve.
- The code ends the wait 1.5 s after the eject call, or 250 ms after an answer that left the record on (`useSleeveLines.ts` lines 7 and 12). A failed or unanswered eject therefore leaves the lines on after the sleeve is in the bay, and a slower successful eject makes them leave and come back once.
- Neither limit appears in the delta spec. `design/brief/brand.md` line 44 says the background "never blinks".
- The 1.5 s limit itself is settled by the maintainer and is not the finding. Once archived, the main spec would state a rule the code is designed to break past that limit.
- Suggested: state both limits and the slow case in the delta before the archive, and soften "never blinks".

**W2. The merged app-shell spec will describe a dim that is no longer drawn.**

The code draws `shade` lines on even rows with the platter and bay clear (`scene/tripOverlay.css`, `scene/dimMask.ts`), and shows or hides the shelf panel whole (`scene/PanelStage.tsx`). There is no `ink` Bayer pattern and no cell-by-cell dissolve. This predates the change. Requirements in `openspec/specs/app-shell/spec.md` that will contradict the new line text:

| Requirement | Where |
|---|---|
| Record trips: load, eject and disc change (G3 round 2, 2026-12-13, R2-D2 and R2-D3) | body (line 360); scenarios "The load brings the cover to the bay" (365), "The dither stays below the top bar" (408 to 415: `ink` Bayer 4 x 4, and "everything else" dithered although platter and bay are holes), "The shelf dissolves and returns cell by cell" (417 to 423), "The arm stays at rest through every trip" (463), and the "dither" or "dissolve" wording at 435, 474, 475, 482, 516 |
| Turntable motion reflects state | "Eject keeps the record whole" (247, 249), "Every record has a see-through hole" (349), "The spindle never moves" (356) |
| Crate shelf | line 767, "the cells through which the deck shows while the shelf dissolves or returns" |
| Settings panel | lines 50 and 93 to 96. The delta replaces this requirement but keeps the wording ("the trip's dither and the dissolve of the shelf", delta lines 90 and 133 to 137) |

### SUGGESTION

**S1.** The delta's "Settings panel" requirement (line 90) names "the dimming lines of a load, an eject or a disc change". A disc change draws no dimming lines, as the same delta says in "Lines behind the sleeve back". Its scenario already says "that dims the device".

**S2.** Task 1.9 asked for Settings over the history and over the shelf's open sleeve. `apply-progress.md` says neither was captured. The rect is covered by `App.panels.test.tsx`.

**S3.** The performance record (3.9) predates Phase 4, which made `SleeveLines` subscribe to the motion engine. `scene/SleeveLines.tsx` lines 37 to 44 writes `data-level` on every engine write without comparing it first, unlike `PanelStage`. It can only run while the engine writes, so at rest nothing changes; the slow-down with the sleeve open was not re-measured.

**S4.** `apply-progress.md` lines 7 and 243 still list tasks as pending that later sections and `tasks.md` record as done.

## Strict TDD compliance

| Check | Result |
|---|---|
| TDD evidence reported | Yes, one table per phase with RED, GREEN and REFACTOR. No TRIANGULATE column |
| Test files exist | Yes; 29 test files changed |
| GREEN confirmed now | Yes, the whole suite passes |
| Safety net | Reported for Phases 2 to 4. Phase 1 states that no separate run was made before editing |
| RED history | Taken from the record; it cannot be reproduced from the final tree |

- Test layers: pure unit tests (masks, hold, Escape, metrics, layout), style sheets read as text, and component or app tests with Testing Library in jsdom. No end-to-end runner; on-screen checks used the browser harness.
- Coverage: skipped, none is configured.
- Assertion audit: a search for tautologies and focused or skipped tests in the added lines, and a read of the main new tests, found no problem. Not every added test line was read.

## Not checked

- Nothing was run in the app or in the browser harness for this report. On-screen and performance results are those recorded in `apply-progress.md`.
- No real eject was timed; no request reached Spotify.
- jsdom does not apply style sheets, so stacking, `inert` behaviour and pixel colours rest on the style text tests and the on-screen record.
