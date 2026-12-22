# Apply progress: Clear corners around the device

Mode: Strict TDD. Delivery: one PR to main (ask-on-risk, budget risk Low).
Done: 1.1 to 1.4 and 2.1 (5 of 10 tasks). Phases 3 and 4 are open.

## Commit

`ba15c98` `fix(ui): let the desktop show through the window corners`

It holds the tests and both stylesheets. The CSS and comments are those of `design.md`.

## TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|------|-----------|-------|------------|-----|-------|-------------|----------|
| 1.1 | `ui/src/styles/palette.test.ts` | Unit (style sheet rules) | 15/15 (`palette.test.ts` and `fringe.test.ts`) | Failed on the missing rule: `expected '' to match /background:\s*transparent;/`. The class name guard passed from the start | Passed after 1.3 | Two tests: the clearing rule with no `html`, `:root` or `#root` background, and the class name guard | `css()` helper for comment-free sheets |
| 1.2 | `ui/src/styles/palette.test.ts` | Unit (style sheet rule and sprite pixels) | Same run | Failed on the missing ground: `expected undefined to be 'linear-gradient(...'` | Passed after 1.4 | With `--corner` set to 3 art px the test failed on the chassis check (`expected false to be true`); restored | None needed |
| 1.3 | `ui/src/styles/base.css` | Production CSS | Same run | From 1.1 | Passed | See 1.1 | None needed |
| 1.4 | `ui/src/styles/device.css` | Production CSS | Same run | From 1.2 | Focused run: 2 files, 18/18 passed | See 1.2 | None needed |

Tests written: 3. Approval tests: none. Pure functions: none (CSS change).

## Work Unit Evidence

| Evidence | Result |
|----------|--------|
| Focused test | `pnpm -C ui exec vitest run src/styles/palette.test.ts src/styles/fringe.test.ts`: 2 files, 18 tests passed |
| Runtime harness | Not run. The real window check is Phase 3 (tasks 3.1 and 3.2); the app was not started. The `vite build` output keeps both new rules |
| Rollback boundary | Revert `ba15c98`: `base.css`, `device.css`, `palette.test.ts` |

## Gates (task 2.1)

`ELEPE_BROWSER` pointed to the installed Google Chrome.

| Command | Result |
|---------|--------|
| `pnpm -C ui test` | exit 0; 192 files passed; 4595 tests passed, 4 skipped (all in `scripts/art/tonearm.geometry.test.ts`) |
| `fringe.test.ts` | Ran, not skipped: 3 tests passed, including the real-browser pixel scan |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui art:check` | exit 0, `art:check: ok` |
| `pnpm -C ui tokens:check` | exit 0 |
| `pnpm -C ui build` | exit 0 |
| `git status` after the gates | Only the three files of the change; no change to `tokens.css`, the sprites or the IPC bindings |

After the gates, one blank line was added to `palette.test.ts`. The focused run (18/18), lint and typecheck passed again; the full suite and the build were not repeated.

`cargo test --workspace` and `cargo fmt` were not run, as task 2.1 states for a CSS change.

## Size

Authored lines without `openspec/`: 71 (67 added, 4 removed). The forecast was 30 to 60; still far under the 400-line budget.

## Deviations

- The commit message is the one given at launch, not the one in task 1.4 (`fix(ui): clear the corners around the device`).
- Test 3 compares the whole `background` value, so an added fill colour or third layer also fails it.

## Remaining

3.1 (orchestrator, live pixel check), 3.2 (USER), 4.1, 4.2, 4.3 (USER).

## 3.1 Pixel check in the real window (2026-12-21)

Development copy with Tauri 2.12.1, a plain magenta window behind, screen captures about every 14 ms from the moment the window is visible.

| | Before the change, 3x | After, 2x | After, 3x |
|---|---|---|---|
| Launches recorded | 3 | 4 | 4 |
| Window visible, nothing painted yet | about 230 to 260 ms | about 200 to 250 ms | about 220 to 240 ms |
| Then the whole window is `ink` | yes | yes | yes |
| Then the device is drawn, about 65 to 125 ms later | yes, corners `ink` | yes, corners clear | yes, corners clear |
| See-through frames between `ink` and the device | none | none | corners only, one frame, see below |
| Clear corner pixels at the end | 0 of 40 | 40 of 40 | 40 of 40 when the window was whole on the screen |

- **The first 200 to 260 ms are not new.** The window is shown before the page paints anything, and this was the same before the change.
- **One frame at 3x** showed 24 art pixels of the body see-through: 6 in each corner square, and nothing else. It is the frame between the device entering the page and its picture being painted, as the design accepts. The ink ground held the rest of the window.
- **In two of the 3x launches** Windows placed the window with its bottom 28 px under the taskbar, so only the two top corners could be counted: 20 of 20. It also happened before the change, once in three launches. It is not part of this change.

## 3.2 Live check by the maintainer (2026-12-21)

The maintainer looked at the corners in the development copy and approved them. They were asked to look over light and dark, at 2x and 3x, after minimising, and at the text.

The opaque fallback was checked by the orchestrator, not by the maintainer: 40 of 40 corner pixels are `ink`, nothing behind shows through, and it minimises, restores and closes. Dragging it was not tried; the top bar code is the same in both builds.
