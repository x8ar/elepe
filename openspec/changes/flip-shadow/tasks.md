# Tasks: A lighter shadow under the record in a flip

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 30 to 60 |
| 400-line budget risk | Low |
| Chained PRs recommended | No |
| Suggested split | Single PR |
| Delivery strategy | ask-on-risk |
| Chain strategy | pending (not needed for one PR) |

Decision needed before apply: No
Chained PRs recommended: No
Chain strategy: pending
400-line budget risk: Low

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | The flip's shadow stays still under the record | PR 1 | `pnpm -C ui exec vitest run scene.css SceneView` | `pnpm tauri dev`, one A to B and one B to A flip at 2x (USER, Phase 3) | Revert the one commit: `SceneView.tsx`, `scene.css`, their two tests and the comments in `transitions.ts` and `flip.mjs` |

## Phase 1: Still shadow (one work unit, one commit)

Spec: "A same-disc side change flips the record in place" (app-shell). Strict TDD. Tasks run in order.

- [x] 1.1 RED: rewrite the test at `ui/src/features/turntable/scene/scene.css.test.ts` lines 79-83. The disc rises by `--lift` alone, with a default of 0; the stylesheet has no `--shadow`; no `.scene__flip-shadow` rule declares `transform`, `translate`, `top` or `margin`. Run the focused command and record the failure.
- [x] 1.2 RED: rewrite the test at `ui/src/features/turntable/scene/SceneView.test.tsx` lines 857-868. For each of the nine looks, `--lift` is the look's lift, `--shadow` is unset on the root and on the shadow layer, and the shadow's `--y` is the record's. The same holds outside a flip, with `--lift` at 0. Run the focused command and record the failure.
- [x] 1.3 GREEN: delete the `--shadow` write in `ui/src/features/turntable/scene/SceneView.tsx` (line 152). In `ui/src/features/turntable/scene/scene.css`, delete the `--shadow` default (line 14) and the `.scene__flip-shadow` transform rule with its comment (lines 70-73). Keep `.scene[data-squash] .scene__flip-shadow { z-index: 1 }`. The tests from 1.1 and 1.2 pass, and the z-index test stays green.
- [x] 1.4 Update the other tests that pinned the offset in `ui/src/features/turntable/scene/SceneView.test.tsx`: line 920 checks `--lift` only; lines 936 and 952-957 (title, comment, last assertion) say the shadow stays seated, with no `--shadow`; the comment at line 1074 drops "or follow the shadow down".
- [x] 1.5 Edit the comments as the design says: `ui/src/features/turntable/scene/SceneView.tsx` (on `applySquash`), `ui/src/features/turntable/scene/scene.css` (lines 11-12, and the strobe comment at 75-77 with the design's text), `ui/src/features/turntable/motion/transitions.ts` (on `Squash`) and `ui/scripts/art/sheets/flip.mjs` (header: "It is drawn seated, and the scene leaves it there"). No sheet pixel changes.
- [x] 1.6 Search for `--shadow` in `ui/src` (read-only) and `ui/scripts` (read-only). Only the tests that forbid it may match. The focused command passes.
- [x] 1.7 Commit tests and code together as `fix(ui): keep the flip shadow still under the record`. Do not stage `design/art/elepe.lnk` (read-only).

## Phase 2: Gates

Needs Phase 1. Record each observed result.

- [x] 2.1 Run `pnpm -C ui test`.
- [x] 2.2 Run `pnpm -C ui lint` and `pnpm -C ui typecheck`.
- [x] 2.3 Run `pnpm -C ui art:check` and `pnpm -C ui tokens:check`.
- [x] 2.4 Run `pnpm -C ui build`.
- [x] 2.5 Run `git status`: no change in `ui/src/styles/tokens.css` (read-only), `ui/src/assets/sprites/` (read-only) or `ui/src/ipc/bindings/` (read-only).

## Phase 3: Live check (USER)

Needs Phase 2. Only the maintainer ticks this.

- [x] 3.1 USER: in the real app at 2x, with reduced motion off, play one A to B and one B to A flip and compare them with option E of the approved reference (the 2x flip-shadow GIF, kept outside the repository). Look at the band under the record at lift 1 and 2, and at the edge frame, where it is 3 art px tall and 2 px wide.

## Phase 4: Delivery and close

Needs Phase 3. Tasks run in order.

- [ ] 4.1 USER: push and open the PR, only on the maintainer's word.
- [ ] 4.2 Run the SDD verify phase for `flip-shadow`.
- [ ] 4.3 Archive the change, which merges the delta into `openspec/specs/app-shell/spec.md`.
