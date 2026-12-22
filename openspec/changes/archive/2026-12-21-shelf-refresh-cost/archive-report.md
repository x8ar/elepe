# Archive report: Opening the shelf costs a few requests, not one per album

Archived on 2026-12-21.

## Specs merged

Three delta specs were merged into the main specs. No other requirement was touched.

| Spec | Added | Modified |
| --- | --- | --- |
| album-shelf | 3 | 5 |
| listening-history | 0 | 1 |
| turntable-playback | 0 | 1 |

Added in album-shelf, after "Rate-limit resilience":

- The check of an album at use
- Quota pause
- What the listener reads during a quota pause

Modified in album-shelf:

- Shelf listing
- Local cache
- Sync changes
- Rate-limit resilience
- Tracks the listener cannot play (hidden-track-filter, 2026-12-18)

Modified in listening-history:

- Recently-played polling

Modified in turntable-playback:

- The record keeps the sides it was pressed with (G3 round 4, 2026-12-16, R4-5)

Each modified requirement replaces the whole requirement of the same name, scenarios included. All names matched the main specs exactly.

## Pull requests

The change shipped in eleven pull requests, all merged on 2026-12-21: #106 to #116.

- Phase 1, check at use: #106, #107, #108
- Phase 2, cheap refresh: #109, #110, #111
- Phase 3, quota pause in memory: #112
- Phase 4, saved pause and startup order: #113, #114, #115
- Phase 5, texts, changelog, docs and live checks: #116

## Verification

- 60 of 62 scenarios are proven by tests or the browser run.
- 2 scenarios are partly proven.
- The live check of the cheaper refresh passed.
- A real quota pause was not seen live. It is covered by tests only.

The full record is in verify-report.md in this folder.

## Still open

- 6.3 (USER): approve push, PR and merge of the verify and archive record.
- Follow-ups listed in tasks.md:
  - The pace of player reads (D6): the next change.
  - A plain rate limit with a long wait also stops play and pause. Take it together with the pace of player reads.
  - Pressing "Put on the turntable" and flipping to another album within 2 seconds ignores the second press. Nothing on screen says that the record is on its way.
  - When 1.1.0 is out, change the last sentence of the published 1.0.0 release note.
  - The optional live probe of the proposal runs only with the maintainer's word.
