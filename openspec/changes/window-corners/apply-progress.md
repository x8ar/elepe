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
