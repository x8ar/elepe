# Archive report: database-safety

Date: 2026-12-24. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-24-database-safety/`.

## Verdict

PASS WITH WARNINGS, from `verify-report.md`. No critical finding. The four warnings are about weak proof and one spec delta. W3 (the new requirement under MODIFIED) was settled before archive: the delta now has it under `## ADDED Requirements`.

## Specs merged

The three deltas that change existing specs were applied by copying their text into the main specs. Only the requirements named in the deltas were replaced or added. Every other line of the main specs is unchanged. No scenario disappeared: every scenario of each replaced requirement is in its delta.

| Main spec | Change | Requirements before to after | Scenarios before to after |
|-----------|--------|------------------------------|---------------------------|
| `openspec/specs/app-launch/spec.md` | MODIFIED "A failed start is visible" and "What the box says"; ADDED "The box opens what it names" after "What the box says" | 4 to 5 | 15 to 23 (+8) |
| `openspec/specs/listening-history/spec.md` | MODIFIED "Persistence and migrations" | 5 to 5 | 22 to 24 (+2) |
| `openspec/specs/local-log/spec.md` | MODIFIED "Events that are recorded" | 10 to 10 | 26 to 28 (+2) |
| `openspec/specs/database-safety/spec.md` | NEW spec, copied as it is | 0 to 9 | 0 to 36 (+36) |

The counts come from `rg -c '^### Requirement:'` and `rg -c '^#### Scenario:'` on each file.

The change folder was moved with `git mv` to `openspec/changes/archive/2026-12-24-database-safety/`. The move was checked with `diff -r` against a copy taken before the move, and the diff was empty.

## Pull requests

All merged into `main`.

- #165: the schema 3 fixture and frozen scripts.
- #166: each failure has its case.
- #167: the files are looked at before SQLite opens them.
- #168: the box and the closing.
- #169: links in the box.
- #170: the checked copy before a schema change.
- #171: reuse of equal copies, crash tests, timing and docs.

## Settled after the report

- S5: `CHANGELOG.md` now says that the download page is linked when a newer version is needed.

## Stays open

From the verify report. Suggestions and warnings only, none blocking.

- W1: the path "SQLite refuses or opens read only after a clean look" has no test of its wiring; `open.rs:238` and `:264` can be removed with all tests green.
- W2: the 5 second wait of the spec is not pinned; the "stays" tests use the short test wait.
- W4: "No space for the copy" is proven only by classification; no test runs out of space.
- S2: the retry of a held file at the rename has no test.
- S3: the "update failed" test does not cover rows that exist only in the `-wal` file.
- S4: the held and read-only cases are Windows only, and CI runs on Linux, so they run only by hand.
- S8: "What a second launch does" says the running copy brings its window forward; while a database box is open it cannot, and only the new scenario says so.

All tasks are ticked. The USER tasks 4.6, 4.7 and 4.11 were confirmed by the maintainer.
