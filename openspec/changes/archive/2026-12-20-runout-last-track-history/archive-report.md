# Archive Report: runout-last-track-history

**Change**: runout-last-track-history
**Archived**: 2026-12-20
**Archived to**: `openspec/changes/archive/2026-12-20-runout-last-track-history/`
**Artifact store**: openspec
**Delivery PRs**: #87, #88, #89, #90 (slices 1 and 2, merged earlier), #91 (slice 3) and #92 (slice 4), all merged to main. Main is at `a08f0e3`.

## Specs Synced

| Domain | Action | Details |
|--------|--------|---------|
| turntable-playback | Updated | 0 added, 2 modified ("Clock", "Runout"), 0 removed |

Composition ran through `gentle-ai sdd-archive-compose` (exit 0) with `--canonical openspec/specs/turntable-playback/spec.md --delta openspec/changes/runout-last-track-history/specs/turntable-playback/spec.md`, then `mv` into place. The delta carries no `(Previously: ...)` notes, so none entered the main spec. Every other requirement of the main spec is unchanged.

Two edits went beyond the composition:

- Task 6.4: in "The needle lands where it was dropped", scenario "The side still stops by itself after a correction", the THEN line changed "paused" to "stopped". That is the only word changed in that requirement.
- The composed output dropped the blank line between the "Runout" requirement and "Flip". It was restored so the main spec keeps one blank line between requirements.

## Archive Contents

- proposal.md: present
- specs/turntable-playback/spec.md: present (delta)
- design.md: present
- exploration.md: present
- apply-progress.md: present (intermediate snapshot)
- verify-report.md: present (intermediate snapshot; committed separately before the archive, see Commits)
- tasks.md: present, 6.1 to 6.5 ticked at archive. Phases 0 to 5 were already ticked, with 5.5 ticked as described under W1 below. Unfinished: none observed in tasks.md.

## Final State at Close

Ranked per the Final-State Authority: the tasks artifact first, then the final-state facts from the close request, then the intermediate `verify-report` and `apply-progress` snapshots.

- **Implementation**: all tasks in Phases 0 to 5 are ticked in tasks.md. Phase 6 is complete at close.
- **Verify (per `verify-report`, written 2026-12-20 at branch `docs/runout-last-track-history-close`, `c826f4d`)**: 0 CRITICAL, 2 WARNING, 4 SUGGESTION. Every gate was green at that time: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (845 passed, 0 failed, 1 ignored), the rustdoc gate, `pnpm -C ui test` (192 files, 4592 passed, 4 skipped), `pnpm -C ui lint`, `pnpm -C ui typecheck`, `pnpm -C ui build`, and `cargo build --workspace`. No code has changed since that run; the later commits are documentation and SDD bookkeeping only.
- **Scenario coverage (per `verify-report`, at verification time)**: 19 of 19 delta scenarios have at least one named passing test. The verify report lists the map.
- **Live checks (per tasks.md and `apply-progress.md`)**:
  - 5.2, crossfade off, through the driver: clean stop at the end, no pause sent, side counted as played through, last track listed.
  - 5.3, crossfade on: clean stop, no pause sent, side counted as played through, last track listed. The repeat on the last track minus 1 also ended with a clean stop. The stuck end did not appear in any live run.
  - 5.5, run in the release app with crossfade on (1 s) on another album: pause from Spotify mid-way through the last track lifted the needle with no fault; resume continued; the side reached runout by itself and was still at runout 15 s later; the side listen is `completed = 1`; after a restart the last track was in the database and first in the History panel. The crossfade-off part of 5.5 was not run in the app.

### Accepted warnings (recorded as they stand)

- **W1. Task 5.5 was accepted by delegation, not run in full.** On 2026-12-20 the maintainer, away from the computer, delegated task 5.5 to the orchestrator and accepted as passed what could not be run. The orchestrator ran the crossfade-on part only. The crossfade-off part of 5.5 in the app was not run; the evidence for crossfade off is run 5.2 through the driver only. Whether crossfade off passes in the app is untested.
- **W2. The stuck end has not been seen in a live run.** The pause after the grace (spec scenario "A player stuck at the end is paused after the grace" and the `StuckAtEnd` log line) was not observed against real Spotify in any run. It is covered by core and runtime tests only. The code stays as a safety net. The docs (`docs/development.md`, `docs/v2-ideas.md`) and two doc comments were reworded in `ea805b5` to say crossfade can leave a side stuck, not that it always does. The cause hypothesis (consecutive album tracks may not crossfade) comes from one run on one album and is not confirmed.

### Suggestions from the verify report (informational)

- S1. `run_out` emits `StuckAtEnd` only when a listen was produced. In practice a stuck end always has one; no scenario is affected.
- S2. "No item while playing before the tail" is pinned at the read level and by a property, with no machine-level observation test for that exact `Pause`.
- S3. Slice 3 recorded no separate safety-net run before its first edit; the green baseline is the recorded merged slice 2 tip.
- S4. Authored lines of slice 4 (4C) came to 212 against a 60 to 90 estimate; the reason is recorded in `apply-progress.md`.

## Follow-ups

Recorded in `docs/v2-ideas.md` (per the verify report and the change's notes):
- The History panel reads its list at launch and when the deck goes back to idle, not when an import lands.

## Observation to Watch (not a claim of this change)

None recorded for this change beyond W2 above.

## Traceability

- Engram observations read: none. The artifact store for this change is openspec, so every artifact was read from its file path.
- Engram mirror: `sdd/runout-last-track-history/archive-report`, project `cambiar-nombre-carpeta`, written at close (capture_prompt false).

## Commits

- `a540651` `docs(sdd): add verify report for runout-last-track-history`: adds `verify-report.md`, committed on its own before the archive.
- Archive commit: `docs(sdd): archive runout-last-track-history` (hash recorded in the close result; it cannot be written into this file before it exists).

## Verification of Archive Operations

- Main spec composition: `gentle-ai sdd-archive-compose --canonical openspec/specs/turntable-playback/spec.md --delta openspec/changes/runout-last-track-history/specs/turntable-playback/spec.md --output openspec/specs/turntable-playback/spec.md.compose-tmp`, then `mv` into place. Exit 0.
- Folder move: `git mv openspec/changes/runout-last-track-history openspec/changes/archive/2026-12-20-runout-last-track-history`. Readback `diff -r` against a pre-move snapshot was empty (exit 0). The source directory is gone.
- This report was written into the archived folder after the readback. It is additive and was not part of the pre-move snapshot.
