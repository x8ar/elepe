# Archive report: update-engine

Date: 2026-12-28. Artifact store: openspec. Change archived to `openspec/changes/archive/2026-12-28-update-engine/`. Pull requests #212 to #234.

## Shipped

- PRs #212 to #233: the update engine (step 6 of version 1.1), with the look, download, signature check, install and update settings of `app-update`.
- PR #234: the screen box for a screen that did not appear or stopped working, and the fixes of the verification findings W1 and S1 (commits `75e0d34` and `7685d87`, merged in `e86031c`).

## Verdict

Verification (`verify-report.md`, at verification time): PASS WITH WARNINGS. Critical 0, warnings 2, suggestions 4.

Final state at close, from the launch facts and the git history:

- W1 (a second launch could put the blank window over the screen box): fixed in #234, commit `75e0d34`.
- S1 (the fixed updater values were guarded in the settings only): fixed in #234, commit `7685d87`.
- W2 (the UI suite times out under load on one computer): open.
- S2, S3, S4: open.

The verification snapshot said "98 ticked, 0 open" for the tasks. The current `tasks.md` is the authority: 104 tasks, 103 ticked, 1 open (14.6). The artifacts read do not explain the difference of 6 tasks.

## Specs changed

| Main spec | Change | Requirements before to after | Scenarios before to after |
|-----------|--------|------------------------------|---------------------------|
| `openspec/specs/app-launch/spec.md` | MODIFIED "What a second launch does", "What the box says", "The box opens what it names"; ADDED "A screen that does not appear or stops working"; Purpose extended (see Edits outside the deltas) | 5 to 6 | 23 to 35 |
| `openspec/specs/local-log/spec.md` | MODIFIED "What the log never holds", "Privacy is checked by a test", "Events that are recorded" | 10 to 10 | 37 to 40 |
| `openspec/specs/release-build/spec.md` | ADDED "Only a release build needs the signing key", "CI proves that the signature carries the version", "One version over another is checked in CI" | 10 to 13 | 22 to 30 |
| `openspec/specs/app-shell/spec.md` | One sentence added to the body of "Always on top" (see Edits outside the deltas) | 30 to 30 | 230 to 230 |
| `openspec/specs/app-update/spec.md` | New capability, copied from the delta | new, 17 requirements | new, 51 scenarios |

The merge of `app-launch`, `local-log` and `release-build` was done by `gentle-ai sdd-archive-compose` (exit 0 for each). The new `app-update` spec was copied with `cp` and checked with `diff -r` (empty).

Checks of the merge: every requirement that the deltas do not name is unchanged in its text. The changed lines of the three composed specs fall only inside the named requirements, or are additions at the end of the file.

## Headings lost or renamed

- Renamed on purpose: scenario "The other texts are unchanged" (in "What the box says", `app-launch`) is now "The rest of the texts is unchanged".
- Lost: none. Every other requirement and scenario heading from before the merge is still present.
- Added scenarios in MODIFIED requirements: "Every other failed start has the download lines" (`app-launch`), "The screen box is open" (`app-launch`), "A failed update" (`local-log`), "An update that is installed" (`local-log`), "A screen that does not appear" (`local-log`).

## Edits outside the deltas

1. `openspec/specs/app-shell/spec.md`, requirement "Always on top", body: added at the end, before the scenarios: "While the box for a screen that did not appear or stopped working is open, the window MUST NOT be kept above it." Source: the verification finding W1 and S4, not a delta.
2. `openspec/specs/app-launch/spec.md`, Purpose: now also names the box for a screen that did not appear or stopped working. Source: the archive instruction; the delta has no Purpose change.
3. `openspec/specs/app-launch/spec.md`, `local-log` and `release-build`: the composition left out the blank line before some requirement headings. The blank lines were restored. No text was changed.

## Contradiction not resolved

- `openspec/specs/release-build/spec.md`, requirement "The installer is built and checked in CI", says: "The check MUST fail unless there is exactly one installer, with the version of the root `Cargo.toml`."
- The merged requirement "One version over another is checked in CI" needs a second, higher-version installer, and `.github/workflows/ci.yml` (job `installer`, step "Build a second installer, of a higher version") builds it as `999.0.0` in the same job.
- Not reworded. The maintainer decides whether "exactly one installer" stays, and how it reads with the second build.

## Open tasks

- 14.6 (USER, by hand, on a release copy whose screen does not appear): stays unticked. It is carried to step 8 of version 1.1 (the release rehearsal).
- No other task is open in `tasks.md`.

## Open findings (from `verify-report.md`, at verification time)

- W2: the UI suite failed under load on one computer (9 tests in 6 of 209 files, eight with a 5 s timeout). The same files passed alone. Open.
- S2: two ways a look or a download end with no result line. Open.
- S3: a rolled back release can make one yes fail. Open.
- S4: the order "lower the window, then show the box" is sent, not confirmed. Open.

## Checks

- From `verify-report.md` (at verification time, Windows 11): clippy and the workspace tests were run, and the UI suite failed as described under W2. Not re-run by this archive.
- This archive changed no code and ran no tests.
- Not proven by the tests at verification time: the real stacking of the box over the window, a passive install that keeps the listener's files in real use, and a login after an update. These belong to step 8 and task 14.6.

## Known limits

- The CI results recorded in `apply-progress.md` (tasks 12.5 and 13.9) are claims; the verification did not check them against GitHub.
- The archive does not change the status of any finding; the open ones stay open.

## Traceability

- Artifact store: openspec. No Engram observation IDs apply: the artifacts were read from the change folder.
- Present in the archive, unchanged: `proposal.md`, `design.md`, `exploration.md`, `tasks.md`, `verify-report.md`, `apply-progress.md`, and the four delta specs (`app-launch`, `app-update`, `local-log`, `release-build`).
- Mechanical readback of the move: `diff -r` between the pre-move snapshot and `openspec/changes/archive/2026-12-28-update-engine/` was empty.
- No live document links to the old change path `openspec/changes/update-engine`. Older archives were not touched.
- Older main specs (`app-shell`, `listening-history`, `turntable-playback`, `album-shelf`) already hold "(Previously: ...)" notes from earlier changes. They are not part of this archive and were not changed.
