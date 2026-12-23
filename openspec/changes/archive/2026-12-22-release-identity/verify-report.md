# Verify report: release-identity

Date: 2026-12-22. Source: merged `main` (branch `docs/release-identity-close` at `facb0a9`). Artifact store: openspec. Strict TDD project.

## Verdict

**PASS WITH WARNINGS.** No CRITICAL finding, 4 WARNING, 5 SUGGESTION. Every gate passes and the code does what the change decided.

**Task 6.1 is left unticked.** Its "done when" asks for a passing test or a confirmed live result for every scenario. Two scenarios do not meet that as written: "Data only in the old folder" (W1) and "The accent fails the local test" (W2). Both are wording problems in the delta, not faults in the code. Once the maintainer settles the two texts, 6.1 holds.

## Gates

All run on this tree, in a new worktree after `pnpm install --frozen-lockfile` and `pnpm -C ui build`.

| Gate | Exit | Result |
|------|------|--------|
| `cargo fmt --all --check` | 0 | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | pass |
| `cargo test --workspace` | 0 | 1139 passed, 0 failed, 1 ignored (28 result lines). The ignored test is the opt-in round trip on the real credential store |
| `cargo doc --workspace --exclude elepe --no-deps --all-features`, `RUSTDOCFLAGS='-D warnings'` | 0 | pass |
| `cargo build --workspace` | 0 | pass |
| `pnpm -C ui build` | 0 | pass |
| `pnpm -C ui lint` | 0 | pass |
| `pnpm -C ui typecheck` | 0 | pass |
| `pnpm -C ui test` (browser tests with a local Chrome) | 0 | 198 files passed; 4844 tests passed, 4 skipped |

The working tree was clean after the builds and tests, so no generated binding changed. No installer was built, and neither the app nor any example was run.

The text searches of tasks 2.1 and 2.2 still find nothing: no `KeyringTokenStore::new`, no `Login::Listener` in the examples, and no `app_data_dir` or `app_config_dir` in `src-tauri/src`.

## Scenarios: app-identity

Test files are named from the code. "Live" results are those recorded in `apply-progress.md` and `tasks.md`; they were not repeated here.

| Scenario | Automated test (passing) | Live result | State |
|----------|--------------------------|-------------|-------|
| The release identity | `src-tauri/src/config_tests.rs`: `the_identifier_is_the_released_one`. `src-tauri/tests/identity.rs`: `each_identity_keeps_its_files_in_its_own_local_folder` | 3.3: Start menu entry has AppID `x8ar.elepe` | Covered |
| A change is caught | `config_tests.rs`: `the_identifier_is_the_released_one` | none | Covered |
| Database and preferences share the folder | `tests/identity.rs`: `each_identity_keeps_its_files_in_its_own_local_folder`; `src-tauri/src/preferences/tests.rs`: `preferences_land_in_the_folder_they_are_given`; `src-tauri/src/storage.rs`: `the_shelf_is_stored_in_a_file_that_survives_a_restart` | 3.3: database and `preferences.json` in the release folder | Covered. No test drives `run()`, which joins the two; the live check does |
| Nothing in the roaming folder | none | 3.3: nothing named for Elepé in the roaming folder, with preferences saved and recent plays imported | Covered (live only) |
| Data only in the old folder | none for this scenario; no code names the old folder | 3.3: default settings, no album heard in full, the 4 old files unchanged. Recent plays came in from Spotify and the shelf refills | Partly covered: "the shelf and the history are empty" was not observed (W1) |
| Two identities differ | `tests/identity.rs`: `each_identity_keeps_its_files_in_its_own_local_folder`; `src-tauri/src/identity.rs`: `a_production_build_is_the_release_copy_with_the_listeners_login`, `any_other_build_is_a_development_copy_with_its_own_login`; `crates/elepe-spotify/src/auth/token_store.rs`: `the_listener_login_keeps_its_entry_names`, `a_development_copy_has_an_entry_of_its_own` | none | Covered |
| Development run opens its own folder | `identity.rs`: `a_test_build_is_a_development_copy`; `tests/identity.rs`: folder test | 5.4: database and preferences of the development copy in `x8ar.elepe.dev`; the 368 files of the release folder kept their hashes | Covered. Hashes show "not written"; "not read" rests on the code |
| A release build made locally is a release copy | `identity.rs`: `a_production_build_is_the_release_copy_with_the_listeners_login` (the mapping only) | 3.1, 3.3 (bundled), 3.6 (`--no-bundle`) | Covered (the real build is live only) |
| Development copy starts empty | none | 5.4: opened empty and asked for a login | Covered (live only), see S2 |
| No second source | `config_tests.rs`: `no_tauri_config_holds_a_version`, `no_package_manifest_holds_a_version_and_every_crate_inherits_it` | none | Covered |
| The app reports the number | `tests/identity.rs`: `the_built_context_reports_the_cargo_version` | none | Covered |
| The installer reports the number | none | 1.5, 3.1, 3.3: file name, `elepe.exe` and the list of apps say 1.0.0 | Covered (live only) |
| Only NSIS, per user | `config_tests.rs`: `the_only_installer_is_nsis_for_the_current_user` | none | Covered |
| Install without administrator rights | none | 3.2: no administrator prompt, session not elevated. 3.3: program folder of its own, apart from the data folder | Covered (live only), account type not recorded (W3) |
| Install again, then uninstall | none | 3.4 (default folder), 3.5 (custom folder) | Covered (live only) |
| Name and publisher in the settings | `config_tests.rs`: `the_product_and_both_windows_are_named_with_the_accent`, `the_bundle_carries_the_publisher_and_product_details` | none | Covered |
| The accent passes the local test | none | 3.3, 3.4, 3.5 | Covered (live only) |
| The accent fails the local test | none | none: the accent passed, so tasks 4.1 to 4.3 are N/A | Not covered, its condition never occurred (W2) |
| Details in the settings | `config_tests.rs`: `the_bundle_carries_the_publisher_and_product_details` | none | Covered |

## Scenarios: spotify-auth

| Scenario | Automated test (passing) | Live result | State |
|----------|--------------------------|-------------|-------|
| Restart | `crates/elepe-spotify/tests/auth.rs`: `a_restart_gets_a_new_access_token_from_the_stored_refresh_token` | 5.4: the release copy came up logged in | Covered |
| The listener's entry keeps its name | `token_store.rs`: `the_listener_login_keeps_its_entry_names` | 5.3: the listener's entry exists after login | Covered |
| A development copy has its own entry | `token_store.rs`: `a_development_copy_has_an_entry_of_its_own`, `clearing_one_login_leaves_the_other_logged_in` | 5.4 | Covered |
| A rejected token in one copy leaves the other logged in | `tests/auth.rs`: `a_revoked_refresh_token_is_cleared_and_login_is_required` with `token_store.rs`: `clearing_one_login_leaves_the_other_logged_in` | none, no rejection was forced | Covered by two tests together |
| Logging out in one copy leaves the other logged in | `token_store.rs`: `clearing_one_login_leaves_the_other_logged_in` (both directions); `tests/auth.rs`: `logout_removes_the_stored_and_in_memory_tokens` | 5.4: development side only | Covered |
| Repository tools use the development login | none runs an example | 5.4: `login` and `login --logout`, release copy stayed logged in | Covered (live only). The `shelf`, `player` and `side` examples also ask for `Login::Development` (source reading) |

## Delta checks

- The MODIFIED requirement "Secure token storage" keeps the three sentences and the only scenario ("Restart") of `openspec/specs/spotify-auth/spec.md`, word for word, and adds to them. Nothing is dropped.
- `openspec/specs/app-identity` does not exist yet.
- The open change `local-log` modifies "Refresh" and "Logout" of `spotify-auth`, not "Secure token storage", so the two deltas do not overlap.

## Findings

### CRITICAL

None.

### WARNING

**W1. The old-folder wording promises an empty shelf and history that the app does not show.** After login, the shelf and the recent plays fill from Spotify. Task 3.3 already says an empty shelf cannot be seen.

- Now: "On a machine that has data only in that folder, the app MUST start with an empty shelf and an empty history."
- Proposed: "On a machine that has data only in that folder, the app MUST start from an empty database and default preferences, and MUST carry nothing over from the old folder. What it shows after login comes from Spotify."
- Now: "THEN the shelf and the history are empty"
- Proposed: "THEN nothing from the old folder appears: no album is listed as heard in full, and the shelf and the recent plays hold only what Spotify gives after login"

**W2. The accent fallback would enter the main spec as a rule that can no longer happen.** The accent passed, and the same requirement forbids changing the installed name after the first installer.

- Now: "The installed name, which names the install folder, the Start menu shortcut and the entry in Windows' list of apps, MUST be `Elepé`. If the local installer test shows that the accent breaks the install, the installed name MUST be `Elepe` and the app window MUST still be titled `Elepé`."
- Proposed: "The installed name, which names the install folder, the Start menu shortcut and the entry in Windows' list of apps, MUST be `Elepé`."
- Remove the scenario "The accent fails the local test".
- Now: "#### Scenario: The accent passes the local test" and "GIVEN the local installer is built with the name `Elepé`"
- Proposed: "#### Scenario: The accented name installs" and "GIVEN a local installer built with the name `Elepé`"

**W3. The administrator scenario was not shown for a standard account.** The scenario starts "GIVEN a standard Windows account". The record says the session token was not elevated, which an administrator account under UAC also gives, and task 3.2 asked for the account type. Either the maintainer confirms the account was a standard one, or:

- Now: "GIVEN a standard Windows account"
- Proposed: "GIVEN a Windows session without elevated rights"

**W4. Follow-ups that live only in this change would be hard to find after the archive.** Neither is in `docs/roadmap.md` or an open change:

- the browser showed a refused connection at `/callback` although the login succeeded (`apply-progress.md`, tasks 5.1 to 5.3), meant for the Client ID and setup guide change;
- uninstalling leaves the login entry `elepe` behind (`design.md`, section 9), meant for the uninstall page work.

Proposed: add both to `docs/roadmap.md` before or with the archive.

### SUGGESTION

**S1. One sentence of the spotify-auth delta is hard to read as a rule.**

- Now: "No program MUST use the listener's entry unless it is the released app: every caller MUST say which entry it wants, and the examples and tools that run from the repository MUST use the development entry."
- Proposed: "A program other than the released app MUST NOT read, write or remove the listener's entry. Every caller MUST say which entry it wants, and the examples and tools that run from the repository MUST use the development entry."

**S2. "Development copy starts empty" holds only until login.**

- Now: "THEN its shelf and history are empty"
- Proposed: "THEN its shelf and history are empty until it logs in"

**S3. The scenario map of `tasks.md` claims more than the tests do.** It lists task 2.2 as automated cover for "Data only in the old folder" and task 2.1 for "Repository tools use the development login". No test checks either; the tables above give the real cover. No change needed beyond this note.

**S4. The app-identity delta has no `## Purpose` heading.** The archive should write the new main spec with a title, `## Purpose` (the delta's one-line description) and `## Requirements`, like the other main specs.

**S5. The live results predate later changes.** They were taken on `main` at `df3be8c`. Since then other changes touched `src-tauri/src/lib.rs` and the auth module (single instance, refresh handling, quota pauses). The tests of this change still pass; the live checks were not repeated.

## Tasks not ticked

| Task | State |
|------|-------|
| 6.1 Verify | Pending: gates and this report are done; its "done when" waits for W1 and W2 |
| 6.2 Archive | Pending |

No USER task is open. 1.6 and 4.1 to 4.3 are ticked as N/A.

## What the archive keeps and what it does not

The change folder moves whole, so no file is lost. Only the two delta specs reach `openspec/specs/`. These stay in the archived folder only: the data rollback after the copy (`design.md`, Migration), the list of what becomes permanent on a machine (`design.md`, section 5), the advice to keep the old folder, the backup and the 1.0.0 program until 1.1.0 has been used for real (task 5.3 and procedure D6), the unchecked inference that `tauri build --debug` makes a release copy, and the two follow-ups of W4.

## Limitations

- No live check was repeated. No installer was built, and no app data folder or credential entry was read.
- Apply-progress records RED and GREEN for tasks 1.1, 1.2, 2.1 and 2.2. That history is taken as recorded and was not replayed.

## After the report

The orchestrating session settled the warnings without changing code. W1, W2, W3, S1, S2 and S4 are corrected in the deltas with the wording proposed here. The scenario "The accent fails the local test" is gone, because the accent passed and the case cannot happen. W4: both follow-ups are in `docs/roadmap.md`, with the names that become permanent. The roadmap also said that updates download quietly; it now says what the maintainer decided, that the listener chooses when to update. With that, 6.1 is complete.
