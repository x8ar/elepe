# Archive Report: surco-v1-foundation (Elepé v1)

**Archived on**: 2026-12-18
**Archived to**: `openspec/changes/archive/2026-12-18-surco-v1-foundation/`
**Artifact store**: openspec (repo-local)
**Branch**: `feat/m1-device-37` (not pushed)
**Engram traceability**: no Engram artifacts were read; openspec mode reads the files above. The archive report is saved to Engram as `sdd/surco-v1-foundation/archive-report` (project `cambiar-nombre-carpeta`).

This report records the state of the change AT CLOSE. Snapshot documents (`apply-progress.md`, `verify-report.md`) are preserved byte for byte and are not rewritten. Where a snapshot's claim differs from the final state, the final state is reported here and the snapshot is attributed.

## Specs synced to main

The change had no delta headers (no ADDED, MODIFIED, REMOVED or RENAMED sections). Each spec is a full spec, and no main spec existed in `openspec/specs/` (it held only `.gitkeep`). Each full spec was therefore copied as the main spec with a mechanical `cp`, a readback `diff -r`, and an atomic `mv`. No `sdd-archive-compose` merge was needed.

| Domain | Main spec created | Requirements |
|--------|-------------------|--------------|
| album-shelf | `openspec/specs/album-shelf/spec.md` | full spec |
| app-shell | `openspec/specs/app-shell/spec.md` | full spec |
| listening-history | `openspec/specs/listening-history/spec.md` | full spec |
| side-packing | `openspec/specs/side-packing/spec.md` | full spec |
| spotify-auth | `openspec/specs/spotify-auth/spec.md` | full spec |
| turntable-playback | `openspec/specs/turntable-playback/spec.md` | full spec |

The later change `side-start-reliability` (PRs #79 to #82, still open in `openspec/changes/side-start-reliability/`) modifies the "Play a side" and "Choose a track" requirements of `turntable-playback`. Its delta is NOT applied here. It is to be archived next, against the main spec created above. `openspec/changes/side-start-reliability/` was not touched.

## Archive contents

- `proposal.md`: present.
- `specs/`: six full domain specs, present (see above).
- `design.md`: present.
- `tasks.md`: present. 362 of 362 tasks are ticked (`- [x]`); 0 unfinished. Bytes preserved.
- `apply-progress.md`: present. Intermediate snapshot; bytes preserved.
- `verify-report.md`: present. Intermediate snapshot (2026-12-19); bytes preserved.
- `explore.md` and `.gentle-ai-instance`: present; moved with the folder (not listed by the dispatcher).

## Final state at close

Ranking applied: (1) persisted `tasks.md`, (2) the orchestrator's final-state facts, (3) `verify-report.md` and `apply-progress.md` as history only.

- **Implementation**: complete. 362 of 362 tasks ticked (per `tasks.md`).
- **Final live pass**: the maintainer approved the final live pass 5.70f / 5.56 on 2026-12-19 (`apply-progress.md`, "5.70f / 5.56 final live pass, part 2 and verdict", and "Closing ticks"). The "5.57 preparation ... Not ready to archive, 12 open" headline in `apply-progress.md` is SUPERSEDED by the closing ticks. It is not the current state.
- **Automated gates** (per `verify-report.md`, 2026-12-19, and the orchestrator's final-state facts): all green. `cargo test --workspace`: 809 passed, 1 ignored. `pnpm -C ui test`: 4592 passed, 4 skipped. `tokens:check` and `art:check` clean. Clippy and fmt clean at verification time.
- **Verification findings** (per `verify-report.md`, at verification time): 0 CRITICAL, 3 WARNING, 7 SUGGESTION. None blocks archive.

### Warning W1: not verified live for v1

Recorded as "not verified live for v1", per the maintainer. The following have no recorded live outcome in the final pass. The maintainer approved the pass as a whole; these are live-confirmation gaps, not missing implementation. Automated tests cover the logic of each.

- transparent versus opaque builds
- 1x display scale
- a monitor change in both directions (beyond the logged R5-14 entry)
- fault states
- the logged-out state
- a natural runout (runout was reached in the live checks 4.26 and 5a; a natural runout is not listed in the final pass)
- decision (h), clipped track titles on the sleeve back
- touch input (never run)
- screen reader speech (never run)

### Unticked proposal success criteria

The five success-criteria boxes in `proposal.md` (lines 90 to 94) remain unticked (`- [ ]`). They were NOT ticked during archive. Noted for the record: "Login survives a restart without exposing tokens to the webview"; "A side plays exactly its tracks and pauses at runout"; "Opening the app plays nothing"; "Sides never exceed the length limit (property tests)"; "Albums heard in full and recent plays persist".

### Contradictions recorded

- `apply-progress.md` headline "5.57 preparation ... Not ready to archive, 12 open" versus the closing ticks in `apply-progress.md` (2026-12-19). Ranked: the closing ticks and the tasks artifact (362 of 362 ticked) outrank the snapshot. Resolved as complete.
- `verify-report.md` flagged W1 and the touch and screen reader checks as open. Ranked: the maintainer's final-state fact (approved as a whole, W1 recorded as "not verified live for v1") outranks the snapshot. Reported as "not verified for v1", not as passed.

## Verification of the archive operation

- Main specs: six `diff -r` readbacks, each empty (exit 0), taken before and after the atomic `mv`.
- Change folder: moved with `git mv` to the dated archive path; a pre-move snapshot was compared with `diff -r` after the move. The source path no longer exists. Collision check passed (archive held only `.gitkeep`).
- Not modified: `openspec/changes/side-start-reliability/`, code, tests, generated files, `design/`, and `design/art/elepe.lnk` (left untracked).
