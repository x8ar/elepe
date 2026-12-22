# Tasks: Clear corners around the device

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 30 to 60 |
| 400-line budget risk | Low |
| Chained PRs recommended | No |
| Suggested split | Single PR to main |
| Delivery strategy | ask-on-risk |
| Chain strategy | pending (not needed for one PR) |

Decision needed before apply: No
Chained PRs recommended: No
Chain strategy: pending
400-line budget risk: Low

### Suggested Work Units

| Unit | Goal | Likely PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|-----------|----------------------|-----------------|-------------------|
| 1 | The desktop shows through the clear corner pixels, and the launch stays `ink` | PR 1 | `pnpm -C ui exec vitest run styles/palette.test.ts` | `pnpm tauri dev`, corners and launch at 2x and 3x (Phase 3) | Revert the one commit: `base.css`, `device.css` and `palette.test.ts` |

## Phase 1: Clear corners (one work unit, one commit)

Spec: "Frameless window" (app-shell). Strict TDD. Tasks run in order. The test code and the CSS are in `design.md`.

- [x] 1.1 RED: in `describe("palette base CSS")` of `ui/src/styles/palette.test.ts`, add the test that `body:has(.device)` sets `background: transparent` and that no `html`, `:root` or `#root` rule declares a background. Add the class name guard: `ui/src/App.tsx` (read-only) has `<main ... className="device">`. Keep the existing `ink` body test. Run the focused command and record the failure on the missing rule. The guard passes from the start; record it as such.
- [x] 1.2 RED: in `ui/src/styles/palette.test.ts`, add the test that `.device` in `ui/src/styles/device.css` (read-only) has two `ink` bands, each short of the edge by `--corner` (4 art px) on one axis. The same test reads `ui/src/assets/sprites/chassis.png` (read-only): every clear pixel is inside the 4 x 4 square of a corner, and the chassis is opaque outside those squares. Run the focused command and record the failure on the missing ground.
- [x] 1.3 GREEN: in `ui/src/styles/base.css`, add `body:has(.device) { background: transparent; }` after the `body` rule, which stays as it is. Replace the comment on `body` with the one in the design (text sits on the device, never on the transparent area). The test from 1.1 passes.
- [x] 1.4 GREEN: in `ui/src/styles/device.css`, add `--corner` and the two `ink` bands to `.device`, with the design's comment; the existing declarations stay. The focused command passes. Commit these tests and both stylesheets together as `fix(ui): clear the corners around the device`.

## Phase 2: Gates

Needs Phase 1. Record each observed result.

- [x] 2.1 With `ELEPE_BROWSER` set to an installed Chromium-based browser, run `pnpm -C ui test` and confirm that `fringe.test.ts` ran and was not skipped. Then run `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui art:check`, `pnpm -C ui tokens:check` and `pnpm -C ui build`. Run `git status`: no change to `ui/src/styles/tokens.css` (read-only), `ui/src/assets/sprites/` (read-only) or `ui/src/ipc/bindings/` (read-only). `cargo test --workspace` is not run for a CSS change; `cargo fmt --all --check` and the Tauri shell tests run in CI.

## Phase 3: Live checks

Needs Phase 2. The development copy opens with an empty shelf and logged out. Do not log in.

- [x] 3.1 Orchestrator: pixel check in the real window (`pnpm tauri dev`) with a coloured window behind, at 2x and 3x. All 40 clear art pixels show what is behind and no body pixel lets anything through. Capture the first frames of a cold start at both sizes: the window is `ink` before the device is drawn and never see-through. 3x needs 900 free pixels of height. If a see-through frame appears, stop and report it.
- [x] 3.2 USER: live check of the design, steps 1 to 6 of "USER: live check, before the push" in `design.md`: corners over light and dark, text edges, minimise and restore, at least five cold starts at 2x and at 3x, and the opaque fallback (`pnpm tauri dev --config src-tauri/tauri.opaque.conf.json` (read-only): `ink` corners, drag, minimize and close). Only the maintainer ticks this.

## Phase 4: Close and delivery

Needs Phase 3. Tasks run in order.

- [x] 4.1 Run the SDD verify phase for `window-corners`.
- [x] 4.2 Archive the change, which merges the delta into `openspec/specs/app-shell/spec.md`.
- [ ] 4.3 USER: approve the push, the PR to main and the merge. Nothing is pushed or merged without the maintainer's word.

## Spec Coverage

| Spec scenario (app-shell, "Frameless window") | Automated | Live |
|-----------------------------------------------|-----------|------|
| Unsupported capability (opaque window, controls, `ink` corners) | none | 3.2 |
| Drag and controls | 2.1 (existing UI suite) | none here: no code of the top bar changes. The maintainer dragged this same window in `local-log` task 0.4 |
| Clear corners around the device | 1.1, 1.2 | 3.1, 3.2 |
| Launch before the device is drawn | 1.1 (the page is cleared only under `.device`), 1.2 | 3.1, 3.2 |
