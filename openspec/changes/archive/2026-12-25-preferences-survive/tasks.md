# Tasks: Display choices that survive versions

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,100 to 1,200 authored, outside `openspec/`, generated files apart (first estimate: 495 to 650) |
| 400-line budget risk | High against 400; each PR stays under the limit of 800 set by the maintainer |
| Chained PRs recommended | Yes |
| Suggested split | PR 1: phases 1 and 2 (713 lines). PR 2: phases 3 to 6 (about 425) |
| Delivery strategy | ask-on-risk, resolved on 2026-12-24: two PRs, after the count passed the estimate |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

Two PRs, each under 800 authored lines. 1.1.0 is not released between them. No decision is needed before apply.

### Suggested Work Units

| Unit | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 | A choice changes only when the listener changes it (phases 1 and 2) | 1 | `cargo test -p elepe` | USER 8.2, development copy | Revert the PR; the file keeps its name and format, so the old code reads it |
| 2 | A broken or held file is never lost, and the log says so (phases 3 to 7) | 2 | `cargo test -p elepe` | USER 8.2, development copy | Revert the PR; a kept file stays where it is and nothing reads it |

## How every phase works

- Tasks run in order with one writer; none runs in parallel. Push, the pull request and the merge are the maintainer's.
- TDD: write the tests, run them, see them fail (RED), write the code until they pass (GREEN), then tidy. Record RED and GREEN output in `apply-progress.md`. A case marked "guard" already passes: record that it does.
- One commit per phase from 1 to 6, tests included, Conventional Commits, no AI attribution. Each commit passes `cargo test --workspace` and clippy by itself.
- Tests use temporary folders and invented content. No task opens a real data folder; only task 8.2 touches the development copy.
- Every failure has a real cause. No feature, `cfg(test)` branch or public function is added for tests.
- Windows-only tests (`#[cfg(windows)]`) are run on a Windows machine, with command and result in `apply-progress.md`, because CI is Ubuntu only. A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- Line count: added plus deleted from `git diff --numstat main...HEAD`, without `openspec/`, `Cargo.lock` and generated files. For PR 2 count from the merge of PR 1. Over 800: stop and report. Never cut tests or comments to fit.

## Phase 1: Reading by key

Serves: app-shell "Display preferences persist". Design decisions 1 and 7.

- [x] 1.1 RED: in `src-tauri/src/preferences/tests.rs`: for each of the four choices alone, a value not understood gives its default, keeps the other three and is listed in `not_understood`; a test builds `Preferences` with every choice unlike its default, without `..`, and checks each key; `windowScale` of 1, 7, -1, 4294967296 and 1e30 written as digits reads as none with nothing listed; a text or a fraction there is listed; a list, a number and a text in place of the object give the defaults with a problem (include a list of four values of the right types); bytes that are not UTF-8 give `InvalidData`; a missing key, an unknown key and a missing file list nothing (guard). Replace the two pinned tests (`a_file_with_the_wrong_types_gives_the_defaults_and_a_warning`, `a_window_size_the_file_cannot_hold_is_a_broken_file`). In `src-tauri/tests/preferences.rs`, a start with one value not understood answers the other three. See them fail with `cargo test -p elepe --lib preferences` and `cargo test -p elepe --test preferences` (a missing `not_understood` field is a build failure; record it).
- [x] 1.2 GREEN: in `src-tauri/src/preferences.rs`, read bytes, parse a JSON object, read each key of the struct alone, bring a whole number in `windowScale` to the nearest `u32` (a number too large for 64 bits counts as whole), add `Loaded::not_understood`, and extend the comment of `Preferences` and of the module. Run `cargo test -p elepe`, which writes `ui/src/ipc/bindings/Preferences.ts` again; never edit it by hand, and check that only its comment changed. Done when 1.1 passes; commit code, tests and binding together.

## Phase 2: Saving by difference

Serves: app-shell "A save keeps what the listener did not change", and "Cannot be read" of "A preferences file that is broken or cannot be read". Design decisions 2 and 3.

- [x] 2.1 RED: in `src-tauri/src/preferences/tests.rs` (`save(chosen, saved)`): an unknown key, a value not understood and a size of 7 stay when another choice changes; each of the last two is replaced when that choice changes; a missing key is added; no file at the save writes the four; a folder in place of the file makes the save fail with nothing written; no temporary file is left (guard). In `src-tauri/src/commands/preferences/tests.rs`: every row of the table of design decision 2, with what is in force after each, including a failed save that goes out with the next one, a file not read at start and readable at the save (the folder replaced by a good file), a second save after it, and a file still unreadable at the save. See them fail with `cargo test -p elepe --lib preferences` (the new signature is a build failure; record it).
- [x] 2.2 GREEN: in `src-tauri/src/preferences.rs`, add the private `read` and the merge of the design's "heart of the save"; a file not understood counts as an empty object until phase 3. In `src-tauri/src/commands/preferences.rs`, hold `Choices { current, saved }` behind the lock and move `saved` only after a save that worked; `PreferencesService::new` keeps its signature. Pass the new argument in the calls of `src-tauri/tests/preferences.rs`. Done when 2.1 and all earlier tests pass; commit.

## Phase 3: A broken file is kept aside

Serves: app-shell "Not understood at all". Design decision 5.

- [x] 3.1 RED: in `src-tauri/src/preferences/tests.rs`: a start leaves a broken file unchanged (guard); a save over a file that is not JSON, is cut short or is not an object puts the old bytes in preferences.unreadable.json and the four choices in force in the new file; a second broken file replaces the kept one; with a folder that holds a file under the kept name, the save fails and the broken file is unchanged. In `src-tauri/src/commands/preferences/tests.rs`: after that failure the choice holds and the error is reported. Run `cargo test -p elepe --lib preferences` and see them fail.
- [x] 3.2 GREEN: in `src-tauri/src/preferences.rs`, in the order of design decision 5: write the temporary file, then rename the file not understood aside, then rename the temporary file into place. Done when 3.1 passes; commit.

## Phase 4: A held file, the wait and the flush

Serves: app-shell "Held for a moment", "No permission to read", and the flush. Design decisions 4 and 5.

- [x] 4.1 RED: in `src-tauri/src/storage.rs` tests: 32 and 33 give `InUse` on Windows and do not elsewhere. In `src-tauri/src/preferences/tests.rs`, under `#[cfg(windows)]`, with `share_mode` and a thread as in `crates/elepe-store/src/backup/tests.rs` (read-only): a file held and let go after 100 ms is read, and is saved; held longer than the wait, load gives the defaults with `InUse`, and save gives `InUse` with the same bytes after; a file that may be read but not replaced (shared for reading and writing, not for deleting) is saved when let go, and fails with the old bytes when not; a folder in place of the file (error 5 on a read) returns under 250 ms, as the proof that no permission is not waited for (guard). Run `cargo test -p elepe --lib` on Windows, see them fail and record which error numbers the refused rename gives. A number other than 5, 32 or 33: stop and report.
- [x] 4.2 GREEN: in `src-tauri/src/storage.rs`, add `in_use` (Windows only, `cfg!(windows)`) and have `io_code` answer `InUse`; the log folder line gains the same word. In `src-tauri/src/preferences.rs`, add one deadline of 250 ms for each load or save, a try every 25 ms and none after the deadline, for 32 and 33 on reading, the temporary file and the renames, and for 5 on the renames only; write the temporary file and call `sync_all` before any rename. No automated test can show the flush: check it by reading the code. Done when 4.1 passes, with the Windows result recorded; commit.

## Phase 5: The log and the leak test

Serves: local-log "Events that are recorded". Design decision 6.

- [x] 5.1 RED: in `src-tauri/tests/log_leaks.rs`, add a preferences flow through `manage_preferences` and `PreferencesService` on a mock app, under a folder named like the listener, with a planted marker as an unknown key name and as values not understood in `crt` and `windowScale`: exact lines for `kind=InvalidData`, `code=crt`, `code=windowScale`, kept aside and a failed save; under `cfg(windows)`, a held file gives `kind=InUse`; a file that lacks a key, has an unknown key and a size of 7 adds no line; the marker, the file names, the paths and the user name are not in the log. Update the header comment. Run `cargo test -p elepe --test log_leaks` and see it fail on the missing lines.
- [x] 5.2 GREEN: in `src-tauri/src/lib.rs`, write one warning for each choice not understood, with our own key as `code`; in `src-tauri/src/preferences.rs`, write the kept aside warning right after that rename. The other two lines stay as they are, and `src-tauri/src/log/fields.rs` (read-only) needs no change. Done when 5.1 and `src-tauri/tests/log_lines.rs` (read-only) pass; commit.

## Phase 6: Docs

- [x] 6.1 Update the "Settings that survive versions" line in `docs/roadmap.md` (read value by value, what a save keeps, the file stays a JSON object and a key never changes meaning), and add to `docs/development.md` what the app does with preferences.json and what preferences.unreadable.json is.
- [x] 6.2 Add one line for listeners to `CHANGELOG.md` under 1.1.0, in plain words, with no "playlist". Done when 6.1 and 6.2 are committed together.

## Phase 7: Gates

- [x] 7.1 Run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `cargo doc --workspace --exclude elepe --no-deps --all-features` with `RUSTDOCFLAGS='-D warnings'`, and the line count. On Windows, run `cargo test -p elepe` and record the Windows-only results in `apply-progress.md`. Check every row of the coverage table against its test, and `git status` shows no binding left changed. Done when all pass and the count is recorded.
- [x] 7.2 Run the UI gates once, because the binding changed: `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`; confirm that the only change under `ui/` is the comment of the binding. Done when all pass and are recorded.

## Phase 8: The maintainer

- [x] 8.1 USER: approve the changelog line. Approved on 2026-12-25.
- [x] 8.2 USER: live check on the development copy only. Give the word, close it and back up its data folder first (the database files and preferences.json). Put in preferences.json: the accessible font on, window size 2, "crt": "soft". Start with `pnpm tauri dev`: the accessible font and 2x are in force and the CRT effect is on. Change another choice in Settings, close, and check that the file holds that change and still holds "crt": "soft". Restore the backup. An agent may only prepare the invented file in a temporary folder.

## Spec coverage

"Existing" means a test or line already in the repository, which must stay green. "W" means proven only by a Windows test, which CI does not run.

### app-shell

| Scenario | Task |
|---|---|
| Restart | Existing (`a_choice_survives_a_restart`), 2.2 |
| Window size restart | Existing (`src-tauri/tests/preferences.rs`), 1.1 |
| Always on top is not understood | 1.1 |
| The accessible font is not understood | 1.1 |
| The CRT choice is not understood | 1.1 |
| The window size is not understood | 1.1 |
| A whole number that is no window size | 1.1 |
| A key is missing | 1.1 (guard) |
| A first launch | Existing, 1.1 |
| An unknown key is kept | 2.1 |
| A value not understood is kept when another choice changes | 2.1 |
| A value not understood is replaced when that choice changes | 2.1 |
| A window size out of range is kept when another choice changes | 2.1 |
| A window size out of range is replaced when the size changes | 2.1 |
| A missing key is added | 2.1 |
| The file is gone at the save | 2.1 |
| A failed save goes out with the next one | 2.1 |
| A failed write leaves the old file | Existing (`a_failed_write_leaves_the_previous_file_untouched`), 2.2 |
| A save replaces the whole file | Existing, 2.1 |
| A broken file gives the defaults | 1.1, 3.1 |
| A broken file is kept aside | 3.1 |
| Keeping aside fails | 3.1 |
| A second broken file | 3.1 |
| A good file that could not be read at start | 2.1 |
| A later save after a failed start read | 2.1 |
| Still unreadable at the save | 2.1 |
| A file held for a moment at start | 4.1 (W) |
| A file held for a moment at a save | 4.1 (W) |
| A file held longer than the wait | 4.1 (W) |
| No permission to read | 4.1 (W, by proxy; see below) |

### local-log

| Scenario | Task |
|---|---|
| Start and exit | Existing |
| Login, logout and lost login | Existing |
| A failed command | Existing |
| A token that cannot be saved | Existing |
| A database failure names its case | Existing |
| A schema change is recorded | Existing |
| Preferences that are not read | 5.1 (the `InUse` half is W) |
| A saved choice that is not understood | 5.1 |
| A broken file kept aside | 5.1 |
| Preferences that are not saved | 5.1 |
| Nothing from the file reaches the log | 5.1 |
| Normal differences between versions | 5.1 |

### Without full automated proof

- "A file held for a moment at start", "at a save" and "held longer than the wait", and the `InUse` line: Windows tests only.
- "No permission to read": no test takes the permission away. The Windows folder case shows that error 5 on a read is not waited for.
- "Start and exit" rests on the existing behavior: `log_leaks.rs` says nothing public leads to the exit line.
- Not scenarios, but MUST statements with no test: the flush before the rename (read the code), and what a crash during a save leaves.
