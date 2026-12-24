# Archive report: A local log, one running copy and a start failure you can see

Archived on 2026-12-23.

## Specs merged

- `openspec/specs/app-shell/spec.md`: MODIFIED "Settings panel" replaced as a whole. Scenarios 15 to 18 (the log key). 19 lines added.
- `openspec/specs/spotify-auth/spec.md`: MODIFIED "Refresh" (scenarios 1 to 7) and "Logout" (scenarios 1 to 4). 56 lines added. Requirements stay at 5; scenarios go from 12 to 21.
- `openspec/specs/local-log/spec.md`: new capability, copied from the delta with its Purpose section. 10 requirements, 26 scenarios.
- `openspec/specs/app-launch/spec.md`: new capability, copied from the delta with its Purpose section. 4 requirements, 15 scenarios.

Lines removed from the main specs: none (`git diff --numstat` shows additions only). No "(Previously" note was added.

## Pull requests

Phases 0 to 6 were merged as #101 to #105 and #146 to #160.

## Verdict

Pass with warnings, nothing critical (`verify-report.md`, 2026-12-23): 0 critical, 5 warnings, 6 suggestions.

## Still open

- Verify warnings W1 to W5 and suggestions S1 to S3 stay open; none blocks the archive. S4 to S6, stale statements in the documents, were corrected before the archive.
- A full disk was not tested.
- The log key over a loaded record was seen only in captures.
- Network traffic was not captured; "No traffic for the log" rests on reading the code and on task 7.1.
- Task 7.4 (USER: push, PR and merge of the verify and archive record) stays open.
