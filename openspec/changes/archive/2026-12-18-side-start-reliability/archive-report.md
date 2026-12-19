# Archive Report: side-start-reliability

**Change**: side-start-reliability
**Archived on**: 2026-12-18
**Archived to**: `openspec/changes/archive/2026-12-18-side-start-reliability/`
**Artifact store**: openspec (repo-local)
**Branch**: `feat/m1-device-37` (archive commit not pushed)

## Specs Synced

| Domain | Action | Details |
|--------|--------|---------|
| turntable-playback | Updated | 1 added, 2 modified, 0 removed requirements |

Composition: `gentle-ai sdd-archive-compose --canonical openspec/specs/turntable-playback/spec.md --delta openspec/changes/side-start-reliability/specs/turntable-playback/spec.md --output openspec/specs/turntable-playback/spec.md.compose-tmp && mv` (exit 0).

Merge results:
- Requirements: 11 before, 12 after. Nothing removed.
- Scenarios: 35 before, 57 after (22 added: 20 in "The needle lands where it was dropped", plus 1 each in the modified "Play a side" and "Choose a track").
- Modified "Play a side" and "Choose a track" carry the one-prime exception text ("The only permitted use of an album context is one priming request ..."). Both blocks also carry the delta's `(Previously: "MUST NOT use an album context" with no exception.)` line, copied verbatim from the delta.
- Diff stat of `openspec/specs/turntable-playback/spec.md`: 161 insertions, 2 deletions. The two deleted lines are the old bodies of the two modified requirements.
- Line endings: LF in the index.

## Archive Contents

- proposal.md: present
- exploration.md: present
- specs/turntable-playback/spec.md (delta): present
- design.md: present
- tasks.md: present, 47 of 47 complete, 0 unfinished (per the tasks artifact and dispatcher status)
- apply-progress.md: present (intermediate snapshot)
- verify-report.md: present (intermediate snapshot)

## Implementation State at Close

Per the orchestrator's final-state facts, which outrank the intermediate snapshots:
- Merged on `main` as PRs #79 to #82, each labelled `size:exception`.
- 47 of 47 tasks ticked, including the tuning tasks 4.9 to 4.12 from the first live gate.
- USER 5.1 (live gate: two runs, 96 real drops, 10 of 10 wrong starts corrected) approved by the maintainer.
- USER 5.2 (history check with a positive control) approved by the maintainer.

## Verification Findings (verify-report, at verification time)

Source: `verify-report.md` of this change, a snapshot written before the later tuning and merge work. Counts are as stated in the final-state facts.
- Critical: 0.
- W1, audibility about 3.3 to 4.2 s: accepted by the maintainer.
- W2, no log-capture harness for the `warn!` lines: no resolution is recorded in the final-state facts. Treat as open at close.
- W3, file sizes: resolved by `size:exception` on all four PRs.
- Suggestions: 5, as listed in the verify report.

## Follow-Ups (task 6.2, unchanged)

- Cross-album pressings.
- `hidden-track-filter`.
- A 429 on a landing read.
- The runout last track possibly never reaching history.

## Contradictions and Gaps

- No contradictions between the tasks artifact and the final-state facts.
- Engram observation IDs: none read. The change was persisted as openspec only, so no Engram observations were used as sources.
- No native delta-spec validator was run. `sdd-archive-compose` exit 0 is the only composition evidence.
- Judgment call for the maintainer: the `(Previously: ...)` lines from the delta now sit in the two modified requirements of the main spec. They were not removed because the composer copies the delta verbatim and the convention forbids hand edits to the merge.

## Mechanical Readback

Snapshot taken before the move (`cp -R`), then `git mv`, then `diff -r <snapshot> openspec/changes/archive/2026-12-18-side-start-reliability`. Output: empty (PASS). The active `openspec/changes/side-start-reliability/` no longer exists.
