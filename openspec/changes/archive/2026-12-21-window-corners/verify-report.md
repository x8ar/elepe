# Verify report: Clear corners around the device

Change `window-corners`, branch `fix/window-corners`, code commit `ba15c98`, against `main` (0 commits behind). Date: 2026-12-21. Mode: Strict TDD. Store: openspec.

## Verdict

Pass with warnings: 0 critical, 5 warnings, 5 suggestions. The code matches the design and the automated checks that were run pass. The warnings are about what the spec says compared with what was observed, and about what the live record covers.

## Task state (as observed, not rewritten)

- Ticked: 1.1 to 1.4, 2.1, 3.1, 3.2 (7 of 10).
- Open: 4.1 (this verify), 4.2 (archive), 4.3 (USER: push, PR, merge).

## Commands run in this phase

| Command | Result |
|---|---|
| `pnpm -C ui test` with `ELEPE_BROWSER` set to the installed Google Chrome | exit 0; 192 files passed; 4595 tests passed, 4 skipped |
| `vitest run src/styles/palette.test.ts src/styles/fringe.test.ts --reporter=verbose` | exit 0; 18 of 18 passed; the real-browser pixel scan of `fringe.test.ts` ran (about 1.5 s), not skipped |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui art:check` | exit 0, `art:check: ok` |
| `pnpm -C ui tokens:check` | exit 0 |
| `pnpm -C ui build` | exit 0; the built CSS keeps `body:has(.device)` and the device ground |
| `git status` after the checks | clean before this report was written |

Not run:

- `cargo test --workspace`, `cargo build --workspace`, `cargo fmt`, `cargo clippy`. Git shows no Rust, Cargo, `src-tauri` or `crates` file in the diff. The proposal success criteria and `rules.verify` name cargo commands; task 2.1 explains why they are not run for a CSS change, and the CI workflow runs the cargo tests on a pull request. This is not a pass: no cargo result exists for this branch here.
- The app and the live checks. They were judged from `apply-progress.md` only.
- Coverage: no coverage tool is configured.

## Design coherence

- `base.css`: the comment and the `body:has(.device)` rule match the design. The `body` rule is unchanged.
- `device.css`: the comment, `--corner` and the two `ink` bands match the design. The existing declarations are unchanged.
- `palette.test.ts`: the three planned tests are there, and the old `ink` body test is kept. A `css()` helper strips comments.
- `chassis.png`, read in this phase: 200 x 300, 40 clear pixels, no partly transparent pixel, 24 painted pixels inside the four corner squares (6 each). This matches the design and the 24 pixels seen in check 3.1.
- `fringe.test.ts` is unchanged, as planned.
- Size: 71 authored lines outside `openspec/` (67 added, 4 removed). The forecast was 30 to 60. Far under the 400-line budget.

## Spec delta against the main requirement

Every line of the main requirement "Frameless window" is in the delta, including the "(Previously: ...)" note and both scenarios. Added: the paragraph with two MUST statements, one `AND` line in "Unsupported capability", and two scenarios. Nothing is removed or reworded.

## Spec coverage

| Requirement or scenario | Automated | Live record | Status |
|---|---|---|---|
| Frameless window with its own top bar; area outside the body transparent | rule test for the page | 3.1: 40 of 40 clear pixels at 2x and 3x; 3.2: maintainer approved the corners | Covered |
| Page is `ink` until the device is on it | rule test | 3.1: whole window `ink` before the device, at 2x and 3x | Covered, see W2 |
| Text never outside the device body | none | 3.2 asked about text; design geometry | Static reasoning only, see S3 |
| Unsupported capability (opaque window, controls, `ink` corners) | none | Orchestrator: 40 of 40 corner pixels `ink`, nothing shows through, minimise, restore, close | Partly covered, see W3 and W4 |
| Drag and controls | existing tests: the drag region is on the top bar only and not on its buttons | none for dragging, in either build | Partly covered, see W4 |
| Clear corners around the device | rule tests and chassis pixel read | 3.1 and 3.2 | Covered, see S2 |
| Launch before the device is drawn | rule test (the page is cleared only under `.device`) | 3.1: first frames at both sizes | Covered with exceptions, see W1 and W2 |

Not covered live: dragging the opaque build (stated as not tried), dragging the transparent build (not recorded), keyboard operation of minimise and close, high contrast, and launches on any platform other than Windows 11.

## Warnings

- **W1. One see-through frame at 3x.** Check 3.1 saw one frame with 24 painted art pixels see-through, between the device entering the page and its picture being painted. The design accepts it. The scenario says the window shows `ink` and "is not see-through" while "the device is not yet drawn", which this frame does not meet if "drawn" means painted. The requirement paragraph ("until the device is on the page") is met. Align the scenario wording with the accepted behaviour before the archive merges it.
- **W2. The first 200 to 260 ms are outside what the scenario allows as written.** The window is visible before the page paints anything. The record says this was the same before the change, so it is not a regression, but it does not say what the screen showed then, and the new scenario states the window shows `ink` from launch. Narrow the scenario (from the first painted frame) or record it as a known limit.
- **W3. The maintainer's approval is narrower than task 3.2 and the success criterion.** Section 3.2 records approval of the corners and lists what the maintainer was asked to look at (light and dark, 2x and 3x, after minimising, text). It does not record the cold starts of design step 4, and it says the opaque fallback was checked by the orchestrator, not by the maintainer. The proposal asks the maintainer to approve the launch at 2x and 3x and the `ink` corners of the fallback, and task 3.2 is ticked. The maintainer should confirm or accept this before the push.
- **W4. Dragging was not tried live.** `apply-progress.md` states it for the opaque build and records no drag for the transparent one. The task coverage table counts 3.2 for "drag and controls in the opaque build", which the record does not support. The code risk is low: no drag code changed, the top bar is untouched, and the existing tests check the drag region attribute.
- **W5. The new CSS tests assert style rule text.** They check the source of the sheets, not rendered behaviour (implementation detail coupling in the Strict TDD audit). The design chose this on purpose and relies on the live check for behaviour.

## Suggestions

- **S1.** The chassis assertion catches a `--corner` that is too small, not one that is too large: a larger value would still pass while the ground covered less of the body. Asserting that 4 is the smallest size that holds every clear pixel would close this.
- **S2.** For the final state of the built change, 3.1 records the clear corner pixels but has no explicit line saying no body pixel lets anything through (the proposal's probe did, on a probe build). Add it if it was measured.
- **S3.** "Text MUST NOT sit on the area outside the device body" has no test. The proposal also describes scenarios only, while the delta adds two MUST statements.
- **S4.** The "no background on `html`, `:root` or `#root`" loop reads `base.css` only. A background added in another sheet would not be caught.
- **S5.** The header and "Remaining" section of `apply-progress.md` still say 5 of 10 tasks and list 3.1 and 3.2 as open.

## TDD compliance

| Check | Result | Details |
|---|---|---|
| TDD evidence reported | Yes | Table in `apply-progress.md` |
| Tasks with tests | Yes | 1.1 to 1.4 are covered by 3 new tests |
| RED | Recorded, not independently confirmed | Failure messages are recorded and fit the old code; tests and code share one commit |
| GREEN | Confirmed | The tests pass in this run |
| Triangulation | Adequate | Clearing rule, class name guard, ground and chassis pixels |
| Safety net | Recorded | 15 of 15 before the change |

Test layers: 3 new unit tests in 1 file. No integration or end-to-end test was added.

Assertion quality: 0 critical, 1 warning (W5). No tautology. The one loop runs over real rules of `base.css`, and the empty-list assertion has a non-empty companion.

Quality: lint and typecheck report no errors.

## Next

The implementation is complete. Recommended next step: archive (4.2), after settling the scenario wording of W1 and W2 and the maintainer's word on W3 and W4. These findings are diagnostic and do not gate the archive.

## After this report

- Warnings 1 and 2: the launch scenario now starts at the first painted frame and names the corner squares.
- Warning 3: the maintainer was told that the opaque fallback was checked by the orchestrator, and agreed to close the change.
- Warning 4: the coverage table no longer counts task 3.2 for dragging.
- Warning 5: accepted, as the design explains.
