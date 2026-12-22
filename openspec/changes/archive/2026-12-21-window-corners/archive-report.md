# Archive report: window-corners

**Change**: Clear corners around the device
**Archived**: 2026-12-21, to `openspec/changes/archive/2026-12-21-window-corners/`
**Branch**: `fix/window-corners`
**Code commit**: `ba15c98` (per `verify-report.md`)

## What shipped

The page is cleared under `.device` in `base.css`. `.device` in `device.css` gets `--corner` and two `ink` bands, so the desktop shows through the clear corner pixels and the device body stays opaque. Tests are in `palette.test.ts`.

## Spec sync

- `openspec/specs/app-shell/spec.md`: the requirement "Frameless window" was replaced by the MODIFIED block of the delta. The block adds one paragraph, one `AND` line in "Unsupported capability", and two scenarios: "Clear corners around the device" and "Launch before the device is drawn". Nothing else in the file changed.

## Task state at close

- Done: 1.1 to 1.4, 2.1, 3.1, 3.2, 4.1, 4.2 (9 of 10).
- Unfinished: 4.3, the push, the PR to main and the merge. These belong to the maintainer and are not done.

## Verification

Per `verify-report.md`: verdict "Pass with warnings", 0 critical, 5 warnings, 5 suggestions.

Warnings, as recorded in the "After this report" section of `verify-report.md`:

- W1 and W2: the launch scenario now starts at the first painted frame and names the corner squares.
- W3: the file records that the maintainer was told the opaque fallback was checked by the orchestrator, and agreed to close the change. This archive does not re-check that record.
- W4: the coverage table no longer counts task 3.2 for dragging.
- W5: accepted, as the design explains.

The files record no action on suggestions S1 to S5. They are left as written.
