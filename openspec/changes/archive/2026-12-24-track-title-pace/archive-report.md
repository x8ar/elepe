# Archive report: track-title-pace

Date: 2026-12-24. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-24-track-title-pace/`.

## Verdict

PASS WITH WARNINGS, from `verify-report.md`. No critical finding.

## Specs merged

Both deltas are ADDED, one requirement each. Text and scenarios are unchanged. Both anchors were found, so nothing was appended at the end. No existing line was changed or removed.

| Main spec | Requirement added | Requirements | Scenarios | Placement |
|-----------|-------------------|--------------|-----------|-----------|
| `openspec/specs/turntable-playback/spec.md` | The track shown follows the side's clock | 17 to 18 | 102 to 118 (+16) | After "Clock" |
| `openspec/specs/app-shell/spec.md` | The playing track is named and announced | 24 to 25 | 183 to 188 (+5) | After "Observable states" |

## Pull requests

- #162: the core keeps the track shown on a side and holds it through a small correction. Merged.
- #163: the title moves on at the boundary, driven by the timer. Merged.

## Stays open

- W2 (verify report): four announcement scenarios are proven only in parts. Rust and UI are tested apart, and no screen reader was used.
- S1 to S4 (verify report): suggestions only, not blocking.
- W1 was settled: the app-shell delta now says that two tracks in a row with the same title may be announced as one.
- Task 3.3 (USER) stays open: approve push, PR and merge of the verify and archive record.
