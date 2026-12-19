# Archive Report: hidden-track-filter

**Change**: hidden-track-filter
**Archived**: 2026-12-19
**Archived to**: `openspec/changes/archive/2026-12-19-hidden-track-filter/`
**Artifact store**: openspec
**Delivery PRs**: #84 (slice 1, merge `a4ea71f`) and #85 (slice 2, merge `17f21f6`), both merged to main with CI green. PR #85 needed `94c709f` to fix a rustdoc private-intra-doc-link failure in CI.

## Specs Synced

| Domain | Action | Details |
|--------|--------|---------|
| album-shelf | Updated | 1 added requirement ("Tracks the listener cannot play"), 1 modified requirement ("Local cache"), 0 removed |

Composition ran through `gentle-ai sdd-archive-compose` (exit 0) against a copy of the delta in which one annotation line was removed (see the note below). The delta file itself was not modified and moves to the archive unchanged.

### Note left out of the main spec (intentional)

The delta's MODIFIED "Local cache" block carries a `(Previously: ...)` annotation line directly after the requirement text. It was intentionally left out of `openspec/specs/album-shelf/spec.md`. The project already has a follow-up to remove such notes from main specs (two in turntable-playback), so the main spec does not gain a new one. The archived delta still contains the note as history.

The only change to the existing "Local cache" requirement in the main spec is the scenario bullet "AND no request is made for the disc numbers alone", which now reads "the album-by-album track reads that the refresh makes anyway for "Tracks the listener cannot play" carry them" in place of "the refresh's own answers carry them".

## Archive Contents

- proposal.md: present
- specs/album-shelf/spec.md: present (delta)
- design.md: present
- exploration.md: present
- tasks.md: present, 30/30 tasks complete, 0 unfinished
- apply-progress.md: present (intermediate snapshot)
- verify-report.md: present (intermediate snapshot)

## Final State at Close

Ranked per the Final-State Authority: the tasks artifact first, then the final-state facts from the close request, then the intermediate `verify-report` and `apply-progress` snapshots.

- **Implementation**: 30 of 30 tasks complete (`tasks.md`).
- **Live probe (task 3.1)**: 40 requests, no 429, 18.4 s. 11 hidden tracks on 6 albums were left out, all confirmed hidden by the maintainer. 33 albums were identical to the cache. No album ended with 0 tracks. No URI changed.
- **Maintainer live check (task 3.2)**: approved on a release build of main, including optional check (d). The all-hidden album (PBR ELBAIFO) stays with 0 tracks and refuses to load with "That record has nothing to play."
- **Verify (per `verify-report`, at verification time)**: 0 CRITICAL, 1 WARNING, 5 SUGGESTION.
  - WARNING: an unrelated art-sheets UI test timeout under load in `ui/scripts/art/sheets/index.test.ts`. It needs a separate fix and is not part of this change.
  - S4: `design.md` "Open Questions" items are still unchecked, though the maintainer's approvals settle them. The historical bytes were left as they are, per the archive rules.

## Follow-ups

Recorded in `docs/v2-ideas.md`:
- Greyed hidden tracks.
- A needle-did-not-land fault.
- A fresh track read on load.
- Refreshing the shelf without restarting.

## Observation to Watch (not a claim of this change)

The 3 off-side drops of side-start-reliability are an observation to watch. This change makes no claim about them.

## Traceability

- Engram observations read: none. The artifact store for this change is openspec, so every artifact was read from its file path.

## Verification of Archive Operations

- Main spec composition: `gentle-ai sdd-archive-compose --canonical openspec/specs/album-shelf/spec.md --delta <scratch copy of delta without the annotation line> --output openspec/specs/album-shelf/spec.md.compose-tmp`, then `mv` into place. Exit 0.
- Folder move: `git mv openspec/changes/hidden-track-filter openspec/changes/archive/2026-12-19-hidden-track-filter`. Readback `diff -r` against a pre-move snapshot was empty. The source directory is gone.
