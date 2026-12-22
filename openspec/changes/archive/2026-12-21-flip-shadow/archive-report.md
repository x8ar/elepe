# Archive report: flip-shadow

**Change**: A lighter shadow under the record in a flip
**Archived**: 2026-12-21, to `openspec/changes/archive/2026-12-21-flip-shadow/`
**Branch**: `fix/flip-shadow`
**Code commit**: `054d3c9` `fix(ui): keep the flip shadow still under the record`

## What shipped

During a flip the shadow under the record stays still at the record's seat. Only the record rises and drops. The change touched `SceneView.tsx`, `scene.css`, their two tests, and comments in `transitions.ts` and `scripts/art/sheets/flip.mjs`. No sheet pixels changed.

## Spec sync

- `openspec/specs/app-shell/spec.md`: one line added to the scenario "A same-disc side change flips the record in place" of the requirement "Turntable motion reflects state". No line removed.

## Task state at close

- Done: 1.1 to 1.7 (strict TDD, one commit), 2.1 to 2.5 (gates), 3.1 (live check), 4.2 (verify), 4.3 (archive).
- Unfinished: 4.1, push and open the PR. The maintainer authorized the push, the PR and its merge on 2026-12-21, to follow the archive in the same PR.
- Count: 15 of 16 tasks complete.

`apply-progress.md` was written before 3.1 was approved and says "12 of 16" with 3.1 open. That is a historical snapshot. The final state is in the list above.

## Verification

Per `verify-report.md` (written at verification time): 0 critical, 1 warning, 2 suggestions. The UI test run passed: 4592 tests passed, 4 skipped, 0 failed. The count comes from the final-state facts and matches the verify report.

## Open finding (not fixed)

- W1 from `verify-report.md`: during a flip the shadow paints over the spindle seen through the record's hole. The spec says the spindle shows through the hole on every frame. It was there before this change. It is a follow-up for the maintainer to decide. No code change was made for it in this change.

## Sources

- Read: proposal, spec delta, design, tasks, apply-progress, verify-report (openspec files).
- Engram: nothing read or written for this archive, per the maintainer's instruction. No observation IDs apply.
