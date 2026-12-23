# Archive report: Ask Spotify about the player less often (player-read-pace)

Archived on 2026-12-22.

## Specs merged

Four delta specs were merged into the main specs with `gentle-ai sdd-archive-compose` (exit 0 for each). The deltas hold only ADDED and MODIFIED sections: no REMOVED or RENAMED section, so no requirement was removed.

| Spec | Added | Modified |
| --- | --- | --- |
| turntable-playback | 5 | 3 |
| album-shelf | 0 | 1 |
| listening-history | 0 | 1 |
| app-shell | 0 | 1 |

Added in turntable-playback:

- Reading when the window gets the focus
- A press does not wait behind a read
- An end nobody saw
- Presses while Spotify asks to slow down
- A pause that does not arrive

Modified:

- turntable-playback: Clock, Runout, Volume control
- album-shelf: Rate-limit resilience
- listening-history: Heard in full
- app-shell: Observable states

## Counts, before and after the merge

| Spec | Requirements before | Requirements after | Scenarios before | Scenarios after |
| --- | --- | --- | --- | --- |
| turntable-playback | 12 | 17 | 73 | 102 |
| album-shelf | 10 | 10 | 67 | 68 |
| listening-history | 5 | 5 | 19 | 22 |
| app-shell | 24 | 24 | 179 | 180 |

- Requirement titles removed: none.
- Scenarios lost: none. No scenario disappeared from any requirement, MODIFIED or not.
- Requirements outside the deltas are byte-identical to the pre-merge main specs: 9 of 9 (turntable-playback), 9 of 9 (album-shelf), 4 of 4 (listening-history), 23 of 23 (app-shell).
- Each delta requirement is in the main spec byte for byte: 8 of 8, 1 of 1, 1 of 1, 1 of 1.
- Preambles are unchanged.
- No "(Previously" note was added. Counts before and after: turntable-playback 2 and 2, album-shelf 1 and 1, listening-history 1 and 1, app-shell 6 and 6.
- No em dash in any line the merge added.

Method: the check was a Python script (run with `-I`, kept outside the repository) that compared the merged files with a snapshot of `openspec/specs/` taken before the merge, at HEAD `ba30546`.

## Mechanical readback

The change folder was moved with `git mv` after a pre-move snapshot. The verbatim `diff -r` output was:

```
DIFF_EMPTY exit=0
```

(The `diff -r` printed nothing; the marker shows exit status 0.) This report was written after the readback, so it is not part of the comparison.

## Final state

State at close, from the sources in order of authority: the launch prompt for the archive, then the archived `tasks.md`, then the verify report.

- Tasks: 45 ticked, 4 unticked. C.2 (this archive) is ticked in the archived `tasks.md`, before the move.
- Verification: `verify-report.md` records a verdict of PASS WITH WARNINGS at verification time (commit `d91efd5`): 0 CRITICAL, 7 WARNING, 7 SUGGESTION. The verify report says its warnings should be corrected before the archive, because the archive would otherwise write untrue requirements into `openspec/specs/`. They were corrected in the deltas before the archive, in commit `ba30546`, with no change of code (see "After the report" in `verify-report.md`), and the main specs hold the corrected text. The warnings are:
  - W1. A focus after the runout watch is not a turntable read.
  - W2. A lift refused with a wait does not show "Too many requests. Wait a moment.".
  - W3. "It MUST go away ... with the next press that succeeds" (runout pause) is not true.
  - W4. A given-up owed pause keeps its message while the side is no longer playing.
  - W5. A refused automatic volume read is not surfaced.
  - W6. A runout pause refused for no active device says nothing.
  - W7. `app-shell` is contradicted and has no delta.
  All seven are closed by that commit.
- Unticked tasks in the archived `tasks.md` (all USER or optional; none was ticked by this archive):
  - 1a.4: task 5.4 of the separate change `release-identity`. It needs the maintainer's word. 1a.5 is ticked although 1a.4 is unticked; the file does not say why.
  - 7.9: optional live check (sleep during a side). Not done.
  - 7.10: done. The maintainer approved it and the three pull requests were merged on 2026-12-22 (#141, #142, #143). The code of `main` was compared with the verified one and is the same.
  - C.3: approval of push, PR and merge of the verify and archive record. Open.

## Links and paths

- Links into the moved folder: none. The archived files contain only external links.
- Old-path text inside the archived `tasks.md` (12 occurrences of `openspec/changes/player-read-pace/`): historical text in an archived file. Left unchanged, as archived tasks keep their bytes.
- Outside the change folder, `docs/v2-ideas.md:111` names the change in prose ("Change `player-read-pace` asks Spotify every 30 seconds while a side plays"). It is a name, not a path, so no link was changed. That sentence describes the behaviour before this change and was not edited here.

## Files

- `openspec/specs/turntable-playback/spec.md`: merged (5 ADDED, 3 MODIFIED).
- `openspec/specs/album-shelf/spec.md`: merged (1 MODIFIED).
- `openspec/specs/listening-history/spec.md`: merged (1 MODIFIED).
- `openspec/specs/app-shell/spec.md`: merged (1 MODIFIED).
- `openspec/changes/archive/2026-12-22-player-read-pace/`: the moved change folder (`git mv`); `tasks.md` had C.2 ticked before the move.
- `openspec/changes/archive/2026-12-22-player-read-pace/archive-report.md`: this report.
