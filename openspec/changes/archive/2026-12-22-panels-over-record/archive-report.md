# Archive report: Panels over a loaded record

Archived on 2026-12-22.

## Specs merged

Two delta specs were merged into the main specs. No other requirement was touched.

| Spec | Added | Modified |
| --- | --- | --- |
| app-shell | 1 | 5 |
| listening-history | 0 | 1 |

Added in app-shell:

- Lines behind the sleeve back

Modified in app-shell:

- Settings panel
- Legibility
- Track list on the back of the sleeve
- Layout spacing
- Observable states

Modified in listening-history:

- History paging

One definition line was added once to the Purpose section of app-shell, because the spec did not already state it: "Art rows and columns are counted from 0 at the top left of the device. A range "rows 20 to 294" includes both ends."

Method: a Python script (UTF-8, newline preserved) appended the ADDED requirement and replaced each MODIFIED requirement, from its heading to its last non-blank line, with the delta text of the same name, scenarios included. Delta headings ("## ADDED Requirements", "## MODIFIED Requirements", "# Delta for App Shell") were not copied. The "(Previously: ...)" notes are the ones already in the delta text; none was added.

## Proof

Checked by a script that reads the merged files and `git show HEAD:<file>`:

| Check | app-shell | listening-history |
| --- | --- | --- |
| Delta requirements equal to the main spec (byte for byte) | 6 of 6 | 1 of 1 |
| Requirements not in the deltas equal to HEAD | 18 of 18 | 4 of 4 |
| No requirement lost or added beyond the ADDED ones | pass | pass |
| No duplicate requirement names | 24 names, none repeated | 5 names, none repeated |
| Delta headings in the main spec | none | none |
| Preamble changed only by the definition line | pass | unchanged |

Counts, before and after the merge:

| Spec | Requirements before | Requirements after | Scenarios before | Scenarios after |
| --- | --- | --- | --- | --- |
| app-shell | 23 | 24 | 155 | 179 |
| listening-history | 5 | 5 | 17 | 19 |

"(Previously" notes: 6 in app-shell and 1 in listening-history, before and after.

## Final state

State at close:

- The change shipped in six pull requests, #118 to #123. All are merged to `main`; the last merge is #123 (383f49c).
- Verification: `verify-report.md` (written at verification time) gave a verdict of PASS WITH WARNINGS, with 0 CRITICAL, 2 WARNING and 4 SUGGESTION. The findings were handled in commit 93d79b0: S1, S3 and S4 there too, as `apply-progress.md` records. Warning W1 (the 250 ms and 1.5 s limits of the eject wait) is stated in the merged delta. Warning W2 (the stale `ink` dither text) is not fixed here; see Follow-up.
- Task 5.1 is ticked. Task 5.2 (this archive) is ticked in the archived `tasks.md`.
- Task 5.3 (USER: approve push, PR and merge of the verify and archive record) is open. It waits for the maintainer.
- Unfinished tasks in `tasks.md`: 5.3 only (47 ticked, 1 open at archive).

## Follow-up

- Stale text: the requirements "Record trips: load, eject and disc change (G3 round 2, 2026-12-13, R2-D2 and R2-D3)", "Turntable motion reflects state" and "Crate shelf" in `openspec/specs/app-shell/spec.md` still describe an `ink` dither and a cell-by-cell dissolve that the code no longer draws. The verify report (W2) records the same mismatch. It was known and left as it is; it is not part of this archive.

## Files

- `openspec/specs/app-shell/spec.md`: merged (ADDED, MODIFIED, definition line).
- `openspec/specs/listening-history/spec.md`: merged (MODIFIED).
- `openspec/changes/panels-over-record/tasks.md`: task 5.2 ticked before the move.
- `openspec/changes/panels-over-record/archive-report.md`: this report.
- `openspec/changes/archive/2026-12-22-panels-over-record/`: the moved change folder.

Links: the change folder contains no relative Markdown links, so none needed fixing. Text that names the old path `openspec/changes/panels-over-record/` is historical and was left unchanged.
