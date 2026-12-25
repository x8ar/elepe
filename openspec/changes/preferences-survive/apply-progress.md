# Apply progress: preferences-survive

Mode: Strict TDD. Stopped after phase 2 on the line limit: see "Blocker".

## Status

| Tasks | State | Commit |
|---|---|---|
| 1.1, 1.2 | Done | `a051e1f` fix(shell): read each display preference on its own |
| 2.1, 2.2 | Done | `cc90348` fix(shell): save only the display choices the listener changed |
| 3.1 to 7.2 | Not started | none |
| 8.1, 8.2 | The maintainer's | none |

## Blocker: the limit of 800 authored lines

Counted with `git diff --numstat origin/main...HEAD`, without `openspec/`, `Cargo.lock` and the generated binding: 617 added, 96 deleted, **713** in total. Tests are 589 of them.

The remaining phases are estimated at 390 to 460 lines (phase 3 about 100, phase 4 about 165, phase 5 about 145, phase 6 about 15), so the change would end near 1,100 to 1,200. No test was cut or shortened to fit. A decision of the maintainer is needed: a higher limit for one PR, or a split.

Do not release the branch as it is. A file that is not understood at all is still replaced by the next save, as on `main`, and nothing waits for a held file or flushes the new one.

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

## Deviations from the design

- A whole number is one whose `as_f64()` has no fraction, so `2.0` reads as 2x. A number too large for `f64` (`1e400`) is refused by the JSON reader, so the whole file is not understood.
- The comment of `Preferences` got its reading sentence in phase 1 and its saving sentence in phase 2, so each commit says only what it does.
