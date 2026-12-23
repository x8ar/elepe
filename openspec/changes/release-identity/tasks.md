# Tasks: One identity on the machine, before the first installer

Change: `release-identity`. Artifact store: openspec. Sources: `proposal.md`, `design.md` (sections 7 and 8), `specs/app-identity/spec.md`, `specs/spotify-auth/spec.md`.

Scenario IDs used below (A = app-identity, S = spotify-auth) are listed in "Spec scenario map".

## Ground rules

- Strict TDD: write the test first, watch it fail for the stated reason, then write the code. A "guard" passes from the start. A compile error is an accepted red only where the task says so. Record the failure text in `openspec/changes/release-identity/apply-progress.md`.
- Tests and docs ship in the commit of the behavior they cover. Conventional commits, English, no AI attribution. The orchestrator commits.
- **Gate set G**, run before every code commit:
  1. `cargo fmt --all --check`
  2. `cargo clippy --workspace --all-targets -- -D warnings`
  3. `cargo test --workspace`
  4. `RUSTDOCFLAGS='-D warnings' cargo doc --workspace --exclude elepe --no-deps --all-features` (PowerShell: set `$env:RUSTDOCFLAGS='-D warnings'` first)
- `ui/` should not change. If it does, also run `pnpm -C ui lint`, `pnpm -C ui typecheck` and `pnpm -C ui test`, and report why it changed.
- Agents do not run `pnpm tauri dev`, `pnpm tauri build` or any built `elepe.exe`. Those runs belong to the USER tasks. In PR 1 a dev run would still open the real data.
- The `side` example with `--play` is not needed by this change.
- Never stage or delete the untracked `design/art/elepe.lnk` (read-only). Stage by explicit path.
- USER tasks are ticked only on the maintainer's word. Pushing, opening and merging pull requests wait for the maintainer's OK.
- Live results go to `apply-progress.md` as counts, dates, versions, hashes and pass or fail. No titles and no user paths. Do not paste command output that contains paths.
- Live procedures A to E are written in `design.md` section 7. Run their setup block first, in the same window.

## Phase 0: Before any build

- [x] 0.1 USER (procedure A, WRITE): set the 1.0.0 program aside before the first `pnpm tauri build`, which happens in task 1.5.
  - Run the setup block and procedure A. Then open the copy once and see the shelf.
  - If the copy shows a connection error or an unwanted version, build tag `v1.0.0` in a separate worktree and set that program aside.
  - Listen with this copy until task 5.3 is done.
  - Covers: protects A5 and the rollback.
  - Done when: the hash check of procedure A passed, the copy opened and showed the shelf, and the maintainer confirmed it.
- [x] 0.2 Record a green baseline on the current branch before any code change.
  - Run gate set G. Record pass counts in `openspec/changes/release-identity/apply-progress.md`. A red baseline stops apply.
  - Covers: none (precondition).
  - Done when: the counts are recorded.

## Phase 1: PR 1, one version, name and bundle

Branch: the current one (`feat/release-identity`). Base: `main`. About 130 to 170 authored lines outside `openspec/`. The app keeps the old identifier and folder, so nothing changes for the listener. The planning commits (`docs(sdd)`) ride this PR.

- [x] 1.1 Commit `build: take the version from Cargo only`.
  - Tests first:
    - In `src-tauri/src/config_tests.rs`, "no Tauri config holds a version": list every `tauri*.conf.json` in `src-tauri` and assert none has `version`. Red: `tauri.conf.json` has `1.0.0`.
    - In the same file, "no package manifest holds a version and every crate inherits it": `package.json` (read-only) and `ui/package.json` (read-only) have no `version`; `src-tauri/Cargo.toml` (read-only) and every manifest under `crates`, found by listing, have `version.workspace = true` in `[package]`. Guard.
    - New `src-tauri/tests/identity.rs`, "the built context reports the Cargo version": compare the context version with `CARGO_PKG_VERSION`. Red: does not compile, `context` does not exist. Run the config tests (`cargo test -p elepe --lib config_tests`) before adding this file, so the first red is seen as a failed assertion.
  - Code: remove `version` from `src-tauri/tauri.conf.json`. In `src-tauri/src/lib.rs` add `pub fn context<R: Runtime>()` with no argument, built on `tauri::generate_context!()`, and use it in `run()`. Move or add the `expect_used` allowance only if clippy asks.
  - Focused run: `cargo test -p elepe --lib config_tests` and `cargo test -p elepe --test identity`.
  - Gates before commit: G.
  - Covers: A10, A11.
  - Done when: both focused runs pass, G passes, and no Tauri config has a `version` key.
- [x] 1.2 Commit `build: settle the installer and its details`.
  - Tests first, in `src-tauri/src/config_tests.rs`:
    - The only bundle target is `nsis`; the NSIS install mode is `currentUser`; publisher, copyright, short description, long description, home page and category equal the texts of the spec. Red: none of them is set and `targets` is `all`.
    - Product name and both window titles (`tauri.conf.json`, `tauri.opaque.conf.json`) equal `"Elep\u{e9}"`, written with the escape. Guard.
  - Code: replace the `bundle` block of `src-tauri/tauri.conf.json` with the block in `design.md` section 5. Do not add `license`.
  - Focused run: `cargo test -p elepe --lib config_tests`.
  - Gates before commit: G.
  - Covers: A13, A16, A19.
  - Done when: the tests failed first on the missing settings, then pass, and G passes.
- [x] 1.3 Commit `docs: say where the version is and that there is no log yet`.
  - In `docs/development.md`: the crossfade bullet says Elepé pauses a stuck player 1.5 s after the side's end and writes nothing, because there is no log yet. Add a short note that the version is written only in the root `Cargo.toml`, and that `Cargo.lock` follows it.
  - No test (docs only).
  - Gates before commit: G.
  - Covers: supports A10.
  - Done when: `rg "info line" docs/development.md` finds nothing and the version note is there.
- [x] 1.4 PR 1 size and gate check.
  - Run G on the tip. Confirm `git diff --stat main...HEAD -- ui` is empty. Count with `git diff --numstat main...HEAD -- . ':!openspec'` and record it.
  - Covers: none (gate).
  - Done when: G is green and the count is recorded. Above 400, stop and report.
- [x] 1.5 USER (procedure B, WRITE, needs the internet): build the installer once, read the version and file name, and do NOT run that installer. It still has the old identifier.
  - Build from the PR 1 tip, after task 0.1. If the build stops on mismatched Tauri package versions, use `pnpm tauri build --ignore-version-mismatches` and update no dependency.
  - Read the installer file name and the version details of `elepe.exe` and of the installer, as procedure B shows.
  - Covers: A12 (file name and program file; the entry in the list of apps is task 3.3), A17 (early read of the name).
  - Done when: exactly one installer carries the version of the root `Cargo.toml` in its file name, both version details show that number, and the result is recorded. If not, go to 1.6.
- [x] 1.6 N/A (task 1.5 shows the workspace version is taken). CONDITIONAL, only if 1.5 shows that the CLI does not take the workspace version. Commit `fix(build): keep a matching version in the Tauri config`. Mark N/A otherwise.
  - Ask the maintainer first, because this changes a spec requirement.
  - Test first: in `src-tauri/src/config_tests.rs` change "no Tauri config holds a version" to "`tauri.conf.json` holds a version equal to `CARGO_PKG_VERSION`, and no other Tauri config holds one". Red: the key is missing.
  - Code: put `version` back in `src-tauri/tauri.conf.json`.
  - Spec change (by the orchestrator or `sdd-spec`): in `openspec/changes/release-identity/specs/app-identity/spec.md`, "One version number" says the number is written in the root `Cargo.toml` and repeated in `tauri.conf.json`, held equal by a test; scenario "No second source" says the same. Note it in `design.md` section 4 and in the proposal's success criterion.
  - Docs: correct the version note of 1.3 in `docs/development.md` (a release edits two lines).
  - Gates before commit: G. Then repeat 1.5.
  - Covers: A10 (amended), A12.
  - Done when: the repeated 1.5 shows the right number in all places it reads, or this task is marked N/A.
- [x] 1.7 ORCHESTRATOR: with the maintainer's OK, push and open PR 1 against `main`, with the chain context (stacked to main, PR 1 marked current, follow-up PR 2, out of scope: identifier and folders), code lines stated apart from planning documents.
  - Done when: the PR is open and its CI is green.
- [x] 1.8 USER: review and merge PR 1. PR 2 does not start before this.
  - Done when: `main` holds PR 1.

## Phase 2: PR 2, the identity

Branch: a new one from `main` after PR 1 merges. About 300 to 370 authored lines outside `openspec/`. Escape hatch: if the running count passes 400, the commit of task 2.1 ships first as its own PR (it is green alone), then 2.2 and 2.3 stack on it.

- [x] 2.1 Commit `feat(auth): make every caller name its login`.
  - Tests first, in the test module of `crates/elepe-spotify/src/auth/token_store.rs`:
    - Add the fake credential builder that stores by service and account (about 40 lines) and one helper that installs it, checks with `Entry::get_credential` that the entry is the fake one before any write, and returns the store. Both keyring tests use the helper. The `keyring` mock is not enough: it keeps each secret inside its own entry.
    - `Login::Listener` is service `elepe`, account `spotify-refresh-token`, written out as literals. Red: does not compile, no `Login`.
    - `Login::Development` is service `elepe-dev`, same account. Red: same.
    - Clearing one login leaves the other, both ways. Red: same.
    - The store contract over the fake. Guard.
    - The ignored operating system round trip keeps `elepe-test` and `os-roundtrip`.
  - Code: add `DEVELOPMENT_KEYRING_SERVICE`, `Login`, `Login::service`, `KeyringTokenStore::for_login`; remove `new()`; make `with_names` private. Export from `crates/elepe-spotify/src/auth/mod.rs`. In `src-tauri/src/lib.rs` `run()` passes `Login::Listener`, so the app behaves as today. In `crates/elepe-spotify/examples/login.rs`, `crates/elepe-spotify/examples/shelf.rs` and `src-tauri/examples/side.rs` use `Login::Development` and correct their header text.
  - Existing tests in `crates/elepe-spotify/tests/auth.rs` (read-only) stay as they are: a revoked token calls `clear()` on its own store, and a restart refreshes from the stored token.
  - Focused run: `cargo test -p elepe-spotify`, then `cargo build -p elepe --example side`.
  - Gates before commit: G.
  - Covers: S1, S2, S3, S4, S5, S6, A6 (login entries).
  - Done when: G passes, `rg "KeyringTokenStore::new" crates src-tauri` finds nothing, and `rg "Login::Listener" crates/elepe-spotify/examples src-tauri/examples` finds nothing.
- [x] 2.2 Commit `feat: give Elepé its final identifier and a separate development copy`. It cannot be split: the new identifier without the development copy would let a dev run create the listener's folder.
  - Tests first:
    - `src-tauri/src/config_tests.rs`: the identifier is `x8ar.elepe`. Red: it is the old one. Run this alone before the next tests, which do not compile.
    - `of_build(false)` and `of_build(true)` give the two identities and their logins. Red: does not compile, no `identity` module.
    - `current()` is `Development` in a test build. Red: same.
    - `src-tauri/tests/identity.rs`, mock app with the real context: `data_dir` equals `local_data_dir()` plus `x8ar.elepe` for release and plus `x8ar.elepe.dev` for development, and the two differ. Compare paths only, never open them. Red: same.
    - `src-tauri/src/preferences/tests.rs`: preferences saved through `PreferencesFile::in_dir` on a temporary folder land in that folder. Red: does not compile, no `in_dir`. The database side is already pinned by the restart test in `src-tauri/src/storage.rs` (read-only for the test).
  - Code: set the identifier in `src-tauri/tauri.conf.json`. Create `src-tauri/src/identity.rs` as in `design.md` section 1 (`Identity`, `of_build`, `current`, `login`, `apply`, `data_dir` over `app_local_data_dir`). In `src-tauri/src/lib.rs`: `context(identity)` applies it; `run()` calls `Identity::current()` once, passes `identity.login()` to `spotify`, calls `data_dir` once and gives it to `storage::open` and `PreferencesFile::in_dir`. Add `in_dir` and fix comments in `src-tauri/src/preferences.rs`; fix the folder comment in `src-tauri/src/storage.rs`. Update the version test of 1.1 for the new `context` argument.
  - No code reads the old folder, and no migration is written.
  - Focused run: `cargo test -p elepe`.
  - Gates before commit: G. Also check `git status` shows no change under `ui/`.
  - Covers: A1, A2, A3, A5 (by the absence of any reader of the old folder; observed in 3.3), A6, A7 (by identity; observed in 5.4), A8 (by identity; observed in 3.3 and 3.6).
  - Done when: G passes and `rg "app_data_dir|app_config_dir" src-tauri/src` finds nothing.
- [x] 2.3 Commit `docs: explain the two copies`.
  - `docs/development.md`: the new data folder; a section on the two copies with the command table of `design.md` section 1 and its two traps (a `cargo build --release` program is a development copy; `tauri build --debug` writes a release copy under `target/debug`); examples use the development login, so `login -- --logout` leaves the listener logged in; how to build the installer, and that its "delete the application data" box deletes the shelf; both copies drive the same Spotify player.
  - `docs/roadmap.md`: the identifier and the folder are in place.
  - `CLAUDE.md`: under Commands, `pnpm tauri dev` is the development copy and `pnpm tauri build` opens the real shelf.
  - No test (docs only). Gates before commit: G.
  - Covers: supports A7, A8, S6.
  - Done when: `rg "dev\.elepe\.app" README.md CLAUDE.md docs` shows no line that names the old folder as current.
- [x] 2.4 PR 2 size and gate check.
  - Run G on the tip. Confirm `git diff --stat main...HEAD -- ui` is empty. Count with `git diff --numstat main...HEAD -- . ':!openspec'` after each commit and record it. Above 400, use the escape hatch. Do not shrink code, tests or docs.
  - Done when: G is green and each PR is at or under 400, or the overage is reported.
  - Result: the escape hatch applies, stacked to main. PR 2a is `main` up to `00e90d2` (219 lines). PR 2b is everything after `00e90d2` (245 lines).
- [x] 2.5 ORCHESTRATOR: with the maintainer's OK, push and open PR 2 (or its two PRs) with the chain context.
  - Done when: the PR is open and its CI is green.
- [x] 2.6 USER: review and merge PR 2. Do it close to tasks 3.1 to 5.3, and keep listening with the 1.0.0 program meanwhile.
  - Done when: `main` holds PR 2.

## Phase 3: Installer test (USER, before any data is copied)

- [x] 3.1 USER (procedure B, WRITE): build the installer from `main` after PR 2 and record the commit. This one is installed.
  - Covers: A12, A8.
  - Done when: one installer carries the Cargo version in its file name, and `elepe.exe` reports the same number.
- [x] 3.2 USER (procedure C, first block, then C1, WRITE): check the machine is clean, hash the old folder, install.
  - All four existence checks are False and the Client ID is set for the user. Keep the suggested folder. No administrator prompt may appear; a standard account is the strongest proof, so note which kind of account ran it. Do not log out in the installed app.
  - Covers: A14.
  - Done when: it installed with no administrator prompt and the app opened.
- [x] 3.3 USER (procedure C2, READ): check the installed result.
  - Program folder, Start menu shortcut and list of apps say Elepé; publisher `x8ar`; version equals Cargo; identifier of the Start menu entry is x8ar.elepe; database and preferences are in the new local folder; nothing is in the roaming folder; the old folder's hashes are unchanged.
  - The roaming check counts only after the app saved a preference and recorded a play: change a setting, let it import recent plays or play a side, close, then check.
  - Old folder check: nothing was carried over. Preferences start at the defaults and no album is listed as heard in full. The shelf fills again from Spotify, so an empty shelf cannot be seen after login.
  - Covers: A1, A3, A4, A5, A8, A12, A14, A17.
  - Done when: every line of C2 gave the expected value and the by-eye checks passed.
- [x] 3.4 USER (procedures C3 and C4, WRITE): reinstall, then uninstall with "Delete the application data" unticked.
  - Covers: A15, A17.
  - Done when: the reinstall noticed the installed version and kept one entry in the same folder; after uninstall the program, shortcut and uninstall key are gone, and the data folder remains.
- [x] 3.5 USER (procedures C5 and C6, WRITE): prove a later installer reads the accented folder back, then remove the test's registry key.
  - Covers: A15, A17.
  - Done when: the second installer run suggested the custom folder by itself, it was uninstalled with the box unticked, and the publisher registry key is removed. If any name check failed here or in 3.3 or 3.4, go to Phase 4.
- [x] 3.6 USER (added to design: `--no-bundle` check, WRITE): run `pnpm tauri build --no-bundle`, open the program once and close it.
  - Covers: A8.
  - Done when: it wrote in the x8ar.elepe folder and did not create or change the x8ar.elepe.dev folder.

## Phase 4: PR 3, CONDITIONAL, only if the accent fails in Phase 3

Branch: new, from `main` after PR 2. Under 20 authored lines. Mark all three N/A if Phase 3 passes.

- [x] N/A (the accent passed in Phase 3). 4.1 Commit `fix(build): install as Elepe without the accent`.
  - Test first, in `src-tauri/src/config_tests.rs`: split the name test, so the product name is `Elepe` and both window titles stay `"Elep\u{e9}"`. Red: the product name still has the accent.
  - Code: `productName` in `src-tauri/tauri.conf.json`. Docs: one line in `docs/development.md`.
  - Gates before commit: G.
  - Covers: A18.
  - Done when: the test failed first, then G passes.
- [x] N/A (the accent passed in Phase 3). 4.2 USER (procedures B and C again, with `$name = 'Elepe'`): set the data folder of the first test aside first (as in procedure D3), so the clean checks can be True again. Remove the accented registry key if it is still there.
  - Covers: A14, A15, A18.
  - Done when: tasks 3.1 to 3.6 pass with `Elepe` in the folder, shortcut and list of apps, and the window title says Elepé.
- [x] N/A (the accent passed in Phase 3). 4.3 ORCHESTRATOR opens PR 3 with the maintainer's OK; USER merges it.
  - Done when: `main` holds PR 3, before task 5.1.

## Phase 5: Data copy and two logins (USER)

Each step of the data copy is DATA and needs the maintainer's word before it runs. Nothing is deleted.

- [x] 5.1 USER, DATA (procedures D1 and D2): write down the shelf total, history pages and window size from the 1.0.0 program, close it, check the source and back it up.
  - Done when: the three numbers are noted and the backup hashes equal the source.
- [x] 5.2 USER, DATA (procedures D3 and D4): set the test's folder aside, after reading its dates, then copy the files as one set. Ask before each of the two blocks.
  - Done when: every copied file has the hash of its source and the target has no extra file.
- [x] 5.3 USER, DATA (procedures D5 and D6): open the release build, compare, and keep the old folder, the backup and the 1.0.0 program.
  - Covers: proposal success criterion on the data.
  - Done when: shelf total, history pages and settings match (small differences as D5 explains), the old folder still equals the backup, and the maintainer confirms.
- [x] 5.4 USER (procedure E, WRITE: the development login only): two logins side by side, plus two added checks.
  - Added first: with the release copy closed, hash the listener's new folder (`Get-FolderHashes $new`).
  - Run E steps 1 to 3: `pnpm tauri dev` opens empty and asks for a login; after login, and again after logout in dev, the restarted release copy stays logged in.
  - Added: before restarting the release copy the first time, close the dev copy and compare the hashes. Database and preferences of the dev copy are in the x8ar.elepe.dev folder.
  - Added: run `cargo run -p elepe-spotify --example login`, then the same with `-- --logout`, and restart the release copy. It stays logged in.
  - If the release copy is logged out after the dev login, stop: Spotify keeps one login per person and Client ID, and development needs its own Client ID. Report it.
  - Covers: A7, A9, S1, S3, S4 (live part), S5, S6.
  - Done when: all checks above passed and the maintainer confirms.
  - Result (2026-12-22): the development copy opened empty and asked for a login; the 368 files of the listener's folder kept their hashes; the release copy stayed logged in after the login and the logout of the development copy, and after the console login and its `--logout`. The maintainer confirmed that the shelf came up without a login.

## Phase 6: Verify and archive

- [ ] 6.1 ORCHESTRATOR: run `sdd-verify` on the merged result: `cargo test --workspace`, `pnpm -C ui test`, `pnpm -C ui build`, `cargo build --workspace`, gate set G, `pnpm -C ui lint`, `pnpm -C ui typecheck`. Write `openspec/changes/release-identity/verify-report.md` with the scenario map and the live results.
  - Done when: every scenario has a passing test or a confirmed live result, and no USER task is open (N/A counts as closed).
- [ ] 6.2 ORCHESTRATOR: run `sdd-archive`, move the change under `openspec/changes/archive/` with the date prefix, and commit as `docs(sdd)`.
  - `app-identity` is a new spec and `spotify-auth` changes one requirement without dropping a scenario.
  - Done when: the specs are merged and the change folder is archived.

## Spec scenario map

| ID | Spec scenario | Automated | Live |
|----|---------------|-----------|------|
| A1 | The release identity | 2.2 | 3.3 |
| A2 | A change is caught | 2.2 | |
| A3 | Database and preferences share the folder | 2.2 | 3.3 |
| A4 | Nothing in the roaming folder | | 3.3 |
| A5 | Data only in the old folder | 2.2 (no reader of the old folder) | 3.3 |
| A6 | Two identities differ | 2.1, 2.2 | |
| A7 | Development run opens its own folder | 2.2 | 5.4 |
| A8 | A release build made locally is a release copy | 2.2 | 3.1, 3.3, 3.6 |
| A9 | Development copy starts empty | | 5.4 |
| A10 | No second source | 1.1 (1.6) | |
| A11 | The app reports the number | 1.1 | |
| A12 | The installer reports the number | | 1.5, 3.1, 3.3 |
| A13 | Only NSIS, per user | 1.2 | |
| A14 | Install without administrator rights | | 3.2, 3.3 |
| A15 | Install again, then uninstall | | 3.4, 3.5 |
| A16 | Name and publisher in the settings | 1.2 | |
| A17 | The accent passes the local test | | 3.3, 3.4, 3.5 |
| A18 | The accent fails the local test | 4.1 | 4.2 |
| A19 | Details in the settings | 1.2 | |
| S1 | Restart | existing test, kept in 2.1 | 5.4 |
| S2 | The listener's entry keeps its name | 2.1 | |
| S3 | A development copy has its own entry | 2.1 | 5.4 |
| S4 | A rejected token in one copy leaves the other logged in | 2.1 (existing revoked-token test plus the clearing test) | 5.4 (no live rejection is forced) |
| S5 | Logging out in one copy leaves the other logged in | 2.1 (both ways) | 5.4 (development side only) |
| S6 | Repository tools use the development login | 2.1 | 5.4 |

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated authored lines, outside `openspec/`, tests included | PR 1: 130 to 170 (about 10 more if 1.6 runs). PR 2: 300 to 370. PR 3: under 20, only if needed. Total: 430 to 560 |
| 400-line budget risk | High as one change. Per slice: PR 1 Low, PR 2 Medium, PR 3 Low |
| Chained PRs recommended | Yes |
| Suggested split | PR 1 (version, name, bundle), then PR 2 (identity), then PR 3 only if the accent fails. If PR 2 passes 400, its login commit goes first as its own PR |
| Delivery strategy | ask-on-risk, fixed by the maintainer's side as one PR per slice |
| Chain strategy | stacked-to-main, each PR merges before the next starts |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

### Suggested Work Units

| Unit | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|------|------|----|----------------------|-----------------|-------------------|
| 1 | One version, settled bundle | PR 1, base `main` | `cargo test -p elepe --lib config_tests` and `cargo test -p elepe --test identity` | USER procedure B (build only) | Revert PR 1. Same identifier and folder, no data touched |
| 2 | Final identifier, local folder, development copy, two logins | PR 2, base `main` after PR 1 | `cargo test -p elepe-spotify` and `cargo test -p elepe` | USER procedures C, D, E | Revert PR 2 and use the 1.0.0 program. The old folder is untouched. After the data copy, follow the rollback in `design.md` |
| 3 | Installed name without the accent | PR 3, conditional | `cargo test -p elepe --lib config_tests` | USER procedures B and C again | Revert PR 3 |
