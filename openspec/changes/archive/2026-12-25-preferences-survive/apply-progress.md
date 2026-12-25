# Apply progress: preferences-survive

Mode: Strict TDD. Phases 1 and 2 are PR 1; the rest is PR 2.

## Status

| Tasks | State | Commit |
|---|---|---|
| 1.1, 1.2 | Done | `a051e1f` fix(shell): read each display preference on its own |
| 2.1, 2.2 | Done | `cc90348` fix(shell): save only the display choices the listener changed |
| 3.1, 3.2 | Done | `92b25f5` fix(shell): keep a preferences file that is not understood aside |
| 4.1, 4.2 | Done | `bde34d7` fix(shell): wait a moment for a held preferences file and flush the new one |
| 5.1, 5.2 | Done | `a825410` feat(shell): log preference choices not understood and files kept aside |
| 6.1, 6.2 | Done | `127fd03` docs: say how display preferences survive versions |
| 7.1, 7.2 | Done | gates below |
| 8.1, 8.2 | The maintainer's | none |

## The split: the limit of 800 authored lines

Counted with `git diff --numstat origin/main...HEAD`, without `openspec/`, `Cargo.lock` and the generated binding: 617 added, 96 deleted, **713** in total. Tests are 589 of them.

The remaining phases are estimated at 390 to 460 lines (phase 3 about 100, phase 4 about 165, phase 5 about 145, phase 6 about 15), so the change would end near 1,100 to 1,200. No test was cut or shortened to fit. Settled on 2026-12-24: two PRs, split here.

PR 2 is complete. Counted with `git diff --numstat 5b0bb46..HEAD`, same exclusions: 529 added, 22 deleted, **551** in total, under 800. The estimate was 425; most of the difference is the Windows tests and the leak flow.

## TDD cycle evidence

| Task | Safety net | RED | GREEN | Refactor |
|---|---|---|---|---|
| 1.1, 1.2 | `cargo test -p elepe`: lib 581 passed, `preferences` 10 passed | Lib tests did not build (7 errors E0609, no field `not_understood`). With only the empty field added, 5 failed: not an object, window size not whole, number in place of a switch, value not understood costs only its own choice, whole number that is no size. `--test preferences`: `a_launch_over_one_value_not_understood_reads_the_other_three` failed | `cargo test -p elepe`: lib 585, `preferences` 11 | Clippy: one unused import and `assert_is_empty` in the tests; fixed |
| 2.1 service | 585 and 11 | Old code: 7 failed (value not understood stays; size out of range stays; file not read at start; missing or broken at start; change by hand; going back after a failed save; still unreadable) | lib 599, `preferences` 11 | `cargo fmt` |
| 2.1 file, 2.2 | Same | New `save(chosen, saved)`: lib tests did not build (13 errors E0061) | Same run | None needed |

Guards, which passed before the code: a file that is not UTF-8 gives `InvalidData`; a missing file, a missing key and an unknown key list nothing; a failed save goes out with the next one; a file gone at the save is written with the four choices (the old code wrote everything, so both held).

## Work unit evidence

| Evidence | Result |
|---|---|
| Focused tests | `cargo test -p elepe`: passed (lib 599) |
| Workspace after `cc90348` | `cargo test --workspace`: 1371 passed, 0 failed, 3 ignored. Clippy with `-D warnings` and `cargo fmt --all --check` clean |
| Runtime harness | Mock app through `manage_preferences` in `src-tauri/tests/preferences.rs`. The app was not started |
| Rollback boundary | Revert `cc90348`, then `a051e1f`. The file keeps its name and format |

UI gates (7.2) were not run. Under `ui/` only the comment of `Preferences.ts` changed.

## TDD cycle evidence, phases 3 to 6

| Task | RED | GREEN | Refactor |
|---|---|---|---|
| 3.1, 3.2 | `cargo test -p elepe --lib preferences`: 56 passed, 4 failed (kept aside twice with "file not found", keeping aside fails twice with an `Ok`). Guard: a start leaves a broken file unchanged | `cargo test --workspace` passed (lib 604), clippy clean | `cargo fmt` |
| 4.1, 4.2 | `--lib -- preferences storage`: 73 passed, 5 failed (`Uncategorized` for `InUse` twice, the three "let go in time" cases with error 32). Guards: refused rename keeps the old bytes, a refused read is not waited for | `cargo test --workspace`: 1383 passed, 0 failed, 3 ignored; lib 611. Clippy clean | Test setup changed, see below |
| 5.1, 5.2 | `--test log_leaks` failed: the first run wrote `kind=InvalidData` and no kept aside line | `log_leaks` passed 15 times in a row, `log_lines` 5 passed. Workspace 1383 passed | The failed save also writes the usual `a command failed code=Storage`; the test names it |
| 6.1, 6.2 | Docs only | n/a | n/a |

## Windows results (tasks 4.1 and 7.1)

Windows 11, rustc and cargo 1.99.0. All `held` tests pass under `cargo test -p elepe`.

| Case | Error number |
|---|---|
| Rename over a file shared for reading and writing, not for deleting | **5** |
| Rename of a broken file aside while it is shared the same way | **32** |
| Read of a file that nobody else may open | 32 |
| Read of a folder in place of the file | 5 |

No number outside 5, 32 and 33 was seen.

**Why the "let go in time" tests set themselves up again.** In repeated full runs of the `elepe` library tests, those three cases failed now and then (seen at runs 1, 80 and 84 of such loops) with `InUse`. Temporary timing lines, since removed, showed that the holding thread woke at 100 ms, but closing its handle returned only at 224 to 482 ms. So the file was really held longer than the wait, and the code did what it should. The tests now set the case up again when the holder did not let go within 200 ms, at most 20 times. Why the close is that slow was not proven (a virus scanner or the disk flushes of other tests are guesses).

Repeated runs: the ten `held` tests 15 times in a row; after the change above, the full library tests 250 times and, on the final code, 100 times, with no failure in a preferences test.

One run of the 250 failed in six log capture tests of `commands::error`, `commands::log` and `commands::shelf`, which read an empty log. This change does not touch them or their capture. Whether it happens without this change was not checked.

## Gates (7.1, 7.2)

| Gate | Result |
|---|---|
| `cargo fmt --all --check` | Clean |
| `cargo clippy --workspace --all-targets -- -D warnings` | Clean |
| `cargo test --workspace` | 1383 passed, 0 failed, 3 ignored |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | Clean |
| `cargo test -p elepe` | Passed; lib 611, `preferences` 11, `log_leaks` 1, `log_lines` 5 |
| `pnpm -C ui test` (alone) | 198 files, 4873 passed, 4 skipped |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | Clean |

Under `ui/` the only change of the whole change is the comment of `Preferences.ts`, and no binding is left modified.

## Work unit evidence, PR 2

| Evidence | Result |
|---|---|
| Focused tests | `cargo test -p elepe`: passed |
| Runtime harness | Mock app through `manage_preferences` and `PreferencesService` in `log_leaks.rs` and `tests/preferences.rs`. The app was not started |
| Rollback boundary | Revert `127fd03`, `a825410`, `bde34d7` and `92b25f5`. A kept file stays and nothing reads it |

## Not proven

- The flush before the rename (`sync_all`) was checked by reading the code.
- Nothing was run on Linux; the Windows-only code is behind `cfg`.
- The 250 ms limit covers the waiting. The file calls themselves, closing a handle included, are not bounded by it.

## Deviations from the design

- A held temporary file and a held broken file have their own Windows tests, beyond the list of task 4.1.
- A whole number is one whose `as_f64()` has no fraction, so `2.0` reads as 2x. A number too large for `f64` (`1e400`) is refused by the JSON reader, so the whole file is not understood.
- The comment of `Preferences` got its reading sentence in phase 1 and its saving sentence in phase 2, so each commit says only what it does.

## Live check (8.2, 2026-12-25)

On the development copy built from `main` at `688cd06`, with its data backed up first. `preferences.json` held the accessible font on, window size 2 and `"crt": "soft"`.

- The maintainer saw the accessible font, the 2x window and the CRT effect at start.
- The maintainer changed the window size in Settings and closed the copy. The file then held `"windowScale": null` (the automatic size), and still held `"crt": "soft"` and the other choices.
- The log had one line, `a saved display choice was not understood code=crt`.
- The data was restored and compared byte by byte with the backup.
