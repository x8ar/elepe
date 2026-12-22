# Apply progress: A lighter shadow under the record in a flip

Mode: Strict TDD. Tasks 1.1 to 2.5 are done (12 of 16). 3.1 (the maintainer's live check) and Phase 4 are open.

Code commit: `054d3c9` `fix(ui): keep the flip shadow still under the record`.

## TDD Cycle Evidence

| Task | Test file | Layer | Safety net | RED | GREEN | Triangulate | Refactor |
|---|---|---|---|---|---|---|---|
| 1.1, 1.3 | `scene.css.test.ts` | Unit (stylesheet) | 105/105 in the two files | Failed: stylesheet contains `--shadow` | Passed | Default, property and four forbidden declarations | None needed |
| 1.2, 1.3 | `SceneView.test.tsx` | Component | Same run | Failed: root `--shadow` was `"0"`, expected unset | Passed | Nine looks, before and after a flip | None needed |
| 1.4 | `SceneView.test.tsx` | Component | Same run | Test updates only | Passed | N/A | None needed |
| 1.5 | N/A | Comments only | N/A | N/A | Passed | Skipped: no behavior | N/A |

RED run of `pnpm -C ui exec vitest run scene.css SceneView`: 2 failed, one per new test (`scene.css.test.ts` 1 of 20, `SceneView.test.tsx` 1 of 85).
GREEN run of the same command: 2 files, 105 tests passed.

## Work Unit Evidence

| Evidence | Result |
|---|---|
| Focused test | `pnpm -C ui exec vitest run scene.css SceneView`: exit 0, 105 passed |
| Runtime harness | Not run: the live check in the real app is task 3.1, the maintainer's |
| Rollback boundary | Revert `054d3c9` |

Search for `--shadow` in `ui/src` and `ui/scripts` (1.6): matches only in the two test files that forbid it.

## Gates

| Command | Result |
|---|---|
| `pnpm -C ui test` | exit 0: 192 files passed; 4592 tests passed, 4 skipped, 0 failed. The skips are four cases in `scripts/art/tonearm.geometry.test.ts`, not touched here |
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui art:check` | exit 0: `art:check: ok` |
| `pnpm -C ui tokens:check` | exit 0 |
| `pnpm -C ui build` | exit 0 |
| `git status` (2.5) | No change in tokens, sprites or bindings |

The full suite ran twice, both green; the second run used the verbose reporter to name the skips.

## Size and deviations

Authored lines in `054d3c9` (`git show --numstat`): 33 added, 30 deleted, 63 in total. The forecast was 30 to 60; the budget is 400.

Deviations from the design: none. No sprite, timing or frame changed.

## 3.1 Live check (USER), 2026-12-21

The maintainer tried the flip in the release build of `967a267` (`pnpm tauri build --no-bundle`) and approved the shadow: "ya la probé y está bastante bien. Era lo que esperaba."
