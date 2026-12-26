# Verify report: client-id-setup

Date: 2026-12-25. Branch `feat/client-id-settings`, tip `df06dae`. Strict TDD project.

## Verdict

PASS WITH WARNINGS: 0 CRITICAL, 4 WARNING, 5 SUGGESTION.

All full checks pass on the tip. The one-way doors hold in code and tests. Three delta spec sentences or main spec sentences do not match what was built and approved, and should be corrected before archive.

## Checks run on `df06dae`

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1549 passed, 0 failed, 3 ignored (34 suites) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, Chrome) | 207 files passed; 5389 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | Pass |
| `pnpm -C ui tokens:check`, `art:check`, `notices:check` | Pass |

The Spotify variables were removed from the environment of the Rust run. The tree was clean after the runs.

## Findings

### CRITICAL

None.

### WARNING

**W1. The merged specs would contradict themselves on text colours.** `openspec/specs/app-shell/spec.md:254` says text MUST use only four pairs. "Client secret" is drawn in `sage` on `ink` (`ui/src/features/auth/auth.css:112-114`), allowed by `design/brief/brand.md:70` and `ui/src/styles/legibility.test.ts:19`. No delta modifies "Legibility". Failure: after archive the main spec forbids what the app ships, and a later change that follows it removes the approved dimming or fails verification. Fix: a MODIFIED "Legibility" in the app-shell delta.

**W2. "Set up again" leads to a page with no way back.** `specs/spotify-setup/spec.md:424` says every page the listener opens from another MUST have a key that leaves it without changing anything. The start page reached from "Set up again" has only Start and "I have a Client ID" (`ui/src/features/auth/screenFor.ts`, case `start`; `setupStore.ts` `openStart`). Failure: the listener presses "Set up again" and cannot return to the page that said why, short of a restart. Apply progress records it as approved (no Back in the pictures), but the spec was not amended. Fix: one sentence in the delta.

**W3. The first read of the session waits with no key.** Same line: every state MUST have a key and every state that waits MUST have Cancel. The `loading` page ("Checking your Spotify session…", `screenFor.ts`, case `loading`) has neither, and the test that proves the requirement filters it out (`screenFor.test.ts:97-98`). Failure: at a start with a stored login and a slow Spotify, nothing can be pressed on the session screen until the refresh answers or times out (15 s for each request). Recorded in apply progress (phase 6), not in the spec. Fix: except it in the delta, or add the key.

**W4. A failed log out says the wrong thing.** When the credential store refuses to delete, `authStore.logout` produces a `CREDENTIAL_STORE` failure, shown as "Your login was not kept. Windows did not keep your login." (`ui/src/features/auth/setupTexts.ts`, `FAILURES.CREDENTIAL_STORE`). The opposite happened: the login is still stored. "Try again" only reads the status, so it does not do again what failed (`spec.md:377`). Recorded in apply progress (phase 6) with no approved text. It needs a maintainer decision.

### SUGGESTION

- **S1.** A save while another program holds `spotify.json` can wait about 500 ms, not 250: `ClientIdStore::save` loads first with its own wait (`src-tauri/src/client_id.rs:88`), then `JsonFile::save` takes a second one (`src-tauri/src/json_file.rs:99`). `spec.md:463` says at most 250 ms. Read in the code, not measured.
- **S2.** A client secret of the accepted shape would be saved in `spotify.json` and sent in the authorize address if the check is inconclusive (429, 5xx, unreadable answer), since "anything else" saves and goes on. This follows the spec and design; the spec protects only a refused text.
- **S3.** Records: apply progress names `a_rejection_found_twice_publishes_one_change`, the test is `..._that_has_ended` (`crates/elepe-spotify/tests/auth.rs:1998`); the drawing fix `40b4358` has no RED and GREEN record.
- **S4.** `docs/v2-ideas.md:28-37` still lists this work as an idea, with the "Web API" step the form does not have.
- **S5.** `specs/app-shell/spec.md` lacks a blank line before "#### Scenario: During a side".

## One-way doors

| Item | Result | Proof |
|---|---|---|
| `spotify.json`: shape and unknown keys | Holds | `a_saved_id_is_read_by_a_new_store`, `a_save_answers_the_id_held_before_and_keeps_an_unknown_key`, `a_key_that_is_missing_or_misshapen_is_no_id_and_is_replaced` |
| Broken file kept aside, failed save | Holds | `a_file_that_is_not_understood_gives_no_id_and_is_kept_aside_at_the_save`, `a_file_that_cannot_be_read_is_left_as_it_is`, `a_write_that_fails_leaves_the_old_file` |
| Order of a change | Holds: check, `refresh_gate`, save, swap, forget, try, browser (`crates/elepe-spotify/src/auth/mod.rs` `connect`, `take_over`) | `a_different_saved_id_forgets_the_login_before_the_browser_opens`, `the_same_id_and_the_first_save_keep_the_stored_login` |
| Release copy reads no Spotify variable | Holds. The app's only product read of the environment goes through `read_settings` | `a_release_copy_never_looks_a_variable_up` (the lookup panics) |
| No Client ID or token in logs, errors, files | Holds | `nothing_planted_reaches_the_log` (four check answers, cancel, change, both refused texts); `ClientId` and the argument type print nothing |
| No Client ID committed | Holds. The value of the variable on this machine, never printed, is in 0 tracked files, 0 commits of the history and 0 commit messages. The change adds no picture | git search |
| Stored login survives an update | Holds | `an_update_with_no_file_keeps_the_login_until_the_id_is_entered`, `a_release_start_with_no_client_id_file_changes_nothing_in_the_folder` |
| Cancel at every moment | Holds (`auth/attempt.rs`) | `cancel_while_checking_saves_nothing`, `cancel_while_trying_still_stores_the_replacement`, `cancel_while_waiting_stores_nothing_and_frees_the_port`, `cancel_while_finishing_stores_no_token` |
| Another port | Holds | `a_taken_port_uses_another`, `only_both_failing_is_bind`; live check 5.13 |

## Requirements and scenarios

The coverage list of apply progress was checked by name: 131 of 132 test names exist, the other is the typo of S3. Names existing is not proof that each asserts its whole scenario; the one-way doors and the findings above were read in the code.

Weak or missing proof:

- Another copy's port: by construction (the copied address is a UI constant); no test connects on a second port and then copies.
- The app closed while waiting: proven in parts only.
- Two copies at once: two instances in one process, not two programs.
- Back on the shelf with one paste and no browser: tests only. In live check 8.9 the browser opened once, because access had been removed at Spotify.
- Nothing in the roaming folder: the note of 8.9 does not record that `%APPDATA%` was looked at.
- "Every state has a key" and "No dead end": not true for the loading page (W3) and the start page's way back (W2).
- Narrator, the real clipboard in a release build, and R8: USER tasks.

## Design

The 17 decisions are followed. Deviations are recorded in apply progress, not in `design.md`: no `HelpView.tsx`; help opens under the waiting page before the cancel; a session with no stored login keeps `ClientIdUnknown`; a 429 is "no answer" for every refresh; `screenFor` shows a failure before the session and uses `neverWorked`; a log out with no Client ID still clears the login. The double wait of S1 departs from decision 4.

## Listener texts

The headings, texts, keys, lines and page in the browser of `approved-texts.md` were matched mechanically against the sources: all present. The three display rows are at `ui/src/features/turntable/displayLine.ts:34-36`. Exception without an approved text: W4. The 1.1.0 changelog lines await 9.7.

## Contradictions and old sentences

Only W1 was found between the merged specs. The old sentences on state mismatch, one-shot loopback and "the error names the missing setting" in `openspec/specs/spotify-auth/spec.md` are all replaced by the delta. `README.md`, `docs/development.md` and `CHANGELOG.md` describe the variable correctly. `openspec/specs/uninstall/spec.md:203` names the variable and stays true. No delta drops an existing scenario.

## TDD compliance

RED and GREEN evidence is recorded for every code phase, and the listed test files exist and pass now. Historical RED runs cannot be re-proven. No coverage tool. A search for tautological assertions in the changed test files found none; this was not a line by line audit.

## Open tasks

| Task | State |
|---|---|
| 7.1 (release build part) | Open, moved to the hand checks before 1.1.0 |
| 9.7 | Open. `tasks.md` says it blocks the merge of PR #209 |
| 10.1 to 10.4 | Open (10.3 and 10.4 optional) |

No box was changed.

## Not proven here

The app was not started and nothing was sent to Spotify. Real Spotify answers, a real browser, the real clipboard, Narrator, the installer and the upgrade of a real release copy rest on the maintainer's recorded checks. When PR #209 was queried once, its "Windows (clippy, test)" job had no conclusion yet.

## Archive

It can be archived after #209 merges. Correct W1, W2 and W3 in the delta specs first, because archive makes them the main specs, and decide W4. Task 9.7 comes before the merge.

## Corrections after this report

Branch `fix/failed-logout`, from `main`, on 2026-12-25. The report above is left as it was written. Commits 008512d (code and tests) and 0bba443 (specs and records). The findings below were not verified again by a separate verify run.

| Finding | State |
|---|---|
| W1 | Corrected: MODIFIED "Legibility" in the `app-shell` delta, with `sage` on `ink` (5.5:1) for the dimmed word of the drawings |
| W2 | Corrected: "No dead end" excepts the start page |
| W3 | Corrected: "No dead end" and "Every state has a key" except the first read of the session; the test that filters it out says so |
| W4 | Corrected: a failed log out says "Still logged in", "Elepé could not log you out. Try again.", and one press logs out again. **The text waits for the maintainer and blocks the merge** |
| S1 | Spec sentence and scenario corrected: 250 ms in a read, about half a second in a save. The code is unchanged and the wait was not measured |
| S2 | Not changed: it follows the spec and design |
| S3 | Corrected: the test name, and the record of 40b4358 |
| S4 | Corrected: the done idea is removed from `docs/v2-ideas.md` |
| S5 | Corrected |

Task 9.7 is ticked on the maintainer's approval. No evidence was found in the record that the Settings row was pressed while logged out; the note of the task says so.

### Checks on 0bba443

| Check | Result |
|---|---|
| `cargo fmt --all --check` | Pass |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | Pass |
| `cargo test --workspace --all-features --locked` | 1549 passed, 0 failed, 3 ignored (34 suites) |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | Pass |
| `pnpm -C ui test` (alone, Chrome) | 207 files passed; 5401 tests passed, 4 skipped |
| `pnpm -C ui lint`, `typecheck` | Pass |
| `pnpm -C ui tokens:check`, `art:check`, `notices:check` | Pass |

The Spotify variables were removed from the environment of the Rust run. The app was not started.

