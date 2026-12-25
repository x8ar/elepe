# Tasks: A Windows build ready for other people

## SAFETY, read before any task

Every release build shares the listener's real Spotify login, whatever its folder.

- On a developer machine, **never** run `check-installer.ps1`, `hooks-test.nsi` (or a program built from it), an installer or an uninstaller. `check-installer.ps1` has no allowed local run at all. Its refusal is proven in CI.
- Never set `GITHUB_ACTIONS` or `RUNNER_ENVIRONMENT` by hand to get past a refusal.
- `pnpm tauri build` writes `target/release/elepe.exe` and an installer in the worktree. Run it only when a task needs it, and never open or install what it makes. Prefer CI.
- `cargo test` must never read, write or remove the release login, and never touch the folder of either identity.
- Installers are run only by the maintainer, only in a second local Windows account or Windows Sandbox (phase 8). Never in the maintainer's own account.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 970 to 1,380 authored (design), outside `openspec/`, `Cargo.lock`, generated notices and licence texts copied word for word |
| 400-line budget risk | High against 400; each PR stays under the limit of 800 set by the maintainer |
| Chained PRs recommended | Yes |
| Suggested split | PR 1: phases 1 and 2 (110 to 200). PR 2: phases 3 to 5 (430 to 580). PR 3a: phase 6, 7.1 and 7.2 (741). PR 3b: 7.3 to 7.7 (about 110 to 150) |
| Delivery strategy | ask-on-risk, settled: four PRs in the design's order. PR 3 was split on 2026-12-25, because all of it would pass 800 |
| Chain strategy | stacked-to-main |

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High

Four PRs, each under 800 authored lines, additions plus deletions. No decision is needed before apply.

### Suggested Work Units

| Unit | Goal | PR | Focused test command | Runtime harness | Rollback boundary |
|---|---|---|---|---|---|
| 1 | Windows changes are checked with one exact Rust version (phases 1 and 2) | 1 | `cargo test -p elepe --lib config_tests` | CI: `windows` job | Revert the PR; CI and docs only |
| 2 | The uninstaller says what it deletes, asks, and removes the login (phases 3 to 5) | 2 | `cargo test -p elepe --lib config_tests` | CI: `installer` job; USER 8.5 | Revert the PR; nothing stored changes format |
| 3 | The notices and the licence ship beside the program (phases 6 and 7) | 3 | `pnpm -C ui test` | CI: `notices` and `installer` jobs | Revert the PR; it only adds files and settings |

## How every phase works

- Tasks run in order with one writer. None runs in parallel.
- TDD: write the test, see it fail (RED), write the code until it passes (GREEN), tidy. Record both outputs in `apply-progress.md`. A case marked "guard" already passes: record that. For the workflow and the installer files, the RED test is a config test.
- Commits are Conventional Commits with no AI attribution, tests with their code. Each commit passes `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings` by itself.
- UI tests (`pnpm -C ui test`) run alone, never beside a cargo command.
- A new worktree needs `pnpm install` and `pnpm -C ui build` once.
- Line count before each handover: added plus deleted from `git diff --numstat <base>...HEAD`, without `openspec/`, `Cargo.lock`, `THIRD-PARTY-NOTICES.txt` and licence texts copied word for word. The base is `main` for PR 1, then `main` after the previous merge. Over 800: stop and report. Never cut tests or comments to fit.
- Marks: **CI** = only a CI run can prove it. **USER** = the maintainer's task; an agent never ticks it.
- Push, pull request and merge are the maintainer's. Apply stops at each **STOP** line, says what to push, and resumes when the maintainer gives the CI result (run links and job logs, or leave to read them).
- PR 1 goes from `feat/release-build`. PR 2 and PR 3 each start from `main` after the earlier PR is merged.

## Phase 1: Exact Rust and the Windows job (PR 1)

Serves: release-build "Program changes are checked on Windows", "One exact compiler version", "Supported Windows is stated". Design decisions 1, 2, 11.

- [x] 1.1 RED: in `src-tauri/src/config_tests.rs`: `rust-toolchain.toml` (read-only) names a version as `X.Y.Z` in digits; no file in `.github/workflows/` (read-only) holds `rust-toolchain@` or `toolchain:`, and every job that runs cargo (also through `tauri build`) runs `rustup toolchain install` first; the `shell` filter of `ci.yml` (read-only) names `rust-toolchain.toml` (read-only). Read the files as text; add no YAML crate. Run `cargo test -p elepe --lib config_tests` and see them fail.
- [x] 1.2 GREEN: choose X.Y.Z from `[pkg.rust]` in `https://static.rust-lang.org/dist/channel-rust-stable.toml` (read-only) on the day, at least 1.95. Set it in `rust-toolchain.toml` (rustup downloads that toolchain on this machine; components and profile stay). In `.github/workflows/ci.yml` replace both `dtolnay/rust-toolchain@stable` steps with `rustup toolchain install`, and add `rust-toolchain.toml` to the `shell` filter. Run the two commit gates. **Fallback:** if X.Y.Z needs more than small lint fixes, use `1.99.0` and record why. In `README.md` and `docs/development.md`, say the exact version installs itself (today they say "pinned stable"). Commit `ci: pin the exact Rust version`.
- [x] 1.3 RED: in `src-tauri/src/config_tests.rs`: `ci.yml` has a `windows` job on `windows-2025`, and no job uses `windows-latest`. See it fail.
- [x] 1.4 GREEN: add the `windows` job to `.github/workflows/ci.yml` exactly as design decision 2 writes it. The Ubuntu jobs keep their commands. In `docs/development.md` describe the Windows job and how to raise the Rust version; in `README.md` say Windows 11 is supported and Windows 10 is untested. Commit `ci: check Windows`.
- [x] 1.5 Gates on this Windows machine: `cargo fmt --all --check`, clippy, `cargo test --workspace --all-features --locked`, then alone `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck`. Record results and the line count.

**STOP A.** Ask the maintainer to push `feat/release-build` and open PR 1 (USER 8.1).

## Phase 2: What the first Windows run shows (PR 1)

- [x] 2.1 **CI** Record from the run in `apply-progress.md`: run link; `windows`, `rust`, `ui` and `tauri-shell` results; the compiler version each cargo job installed (must be X.Y.Z, and the same as local `rustc --version`); Windows test counts and duration.
- [x] 2.2 (not needed: rustup read the file on both runners) **CI** Unknown "rustup reads the file": if `rustup toolchain install` fails on either runner, use `rustup show` in every job, change the config test to match, commit.
- [x] 2.3 (not needed: nothing failed) **CI** Unknown "the suite passes on Windows": fix the test or the code, test first. If `aws-lc-sys` does not build, add a step that installs NASM. If short temporary paths break a test, set `TEMP` to `RUNNER_TEMP` in the job. If the fixes would take PR 1 over 800 lines, stop: they get a PR of their own before PR 1. Done when a run is green and recorded.

**STOP B.** The maintainer merges PR 1 (USER 8.1) before PR 2 starts.

## Phase 3: The box, the question, the login and the texts (PR 2)

Serves: uninstall (all requirements), app-identity and spotify-auth deltas, release-build "The installer's own texts and conditions stay in step". Design decisions 4, 5, 6, 11. SAFETY applies to every task here.

- [x] 3.1 RED: in `src-tauri/src/config_tests.rs`, the rows of design decision 11 marked 2 for settings, hooks and texts: the keys of `nsis` are exactly `installMode`, `installerHooks`, `languages`, `customLanguageFiles` with the design's values; `CredDeleteW` appears once, with the name built from `elepe_spotify::auth::KEYRING_ACCOUNT` and `KEYRING_SERVICE` (adjust the path to the public re-export), and `elepe-dev` never appears; each of the two macros holds both condition lines; the question has the approved words, `MB_DEFBUTTON2` and the `IDNO` default; the refusal message has its words; `English.nsh` has 27 names, none twice, the three changed texts, and `$R4` in the older or unknown text; `hooks.nsh` and `English.nsh` are ASCII (the words with an accent use `${PRODUCTNAME}`). See them fail.
- [x] 3.2 GREEN: create `src-tauri/windows/hooks.nsh` with the two macros of design decisions 4 and 5, word for word. Commit with 3.3 and 3.4.
- [x] 3.3 GREEN: create `src-tauri/windows/English.nsh` as a full copy of the CLI's 27 strings with the three of design decision 6 changed. Take the source from tag `tauri-cli-v2.12.1` (`crates/tauri-bundler/src/bundle/windows/nsis/languages/English.nsh` (read-only)), downloaded into a scratch folder.
- [x] 3.4 GREEN: in `src-tauri/tauri.conf.json` set the `nsis` block of the design's "Interfaces". Run the focused command and both commit gates. Commit `feat(installer): ask before deleting and remove the Spotify login` (3.1 to 3.4 together).

## Phase 4: The installer job and its checks (PR 2)

Serves: release-build "The installer is built and checked in CI", "Install and uninstall are checked in CI", "stay in step". Design decisions 3, 7, 8. SAFETY applies to every task here: these files are written and read, never run.

- [x] 4.1 RED: in `src-tauri/src/config_tests.rs`: all four installer files are ASCII; in `check-installer.ps1` the refusal is the first statement; in `hooks-test.nsi` the `GITHUB_ACTIONS` check comes before both `!insertmacro` lines; no workflow holds `upload-artifact` or `gh release`; `ci.yml` has an `installer` job on `windows-2025`, `workflow_dispatch`, and a `packaging` filter with the paths of design decision 3. See them fail.
- [x] 4.2 GREEN: create `src-tauri/windows/hooks-test.nsi` as design decision 7 writes it.
- [x] 4.3 GREEN: create `src-tauri/windows/check-installer.ps1` as design decision 8: refusal first (exit 3); the second lock (stop if the install folder, the data folder or the login exist); names and version; exactly one installer; the generated script (order, `ELEPE_SILENT_ANSWER` absent, set of `$(name)` references equal to our `LangString` names); marker and dummy logins; the `/S` then `/P` cycles; the seven cases of decision 7, built with `-V2 -WX`; a 60 second wait for the folder and a 5 minute limit per process. Print each case's `result.txt` line, the makensis path and each step, so the CI log is the evidence. A parse check that runs nothing is allowed: `[System.Management.Automation.Language.Parser]::ParseFile()`.
- [x] 4.4 To write the script's checks against real lines, read the CLI template at tag `tauri-cli-v2.12.1` (`installer.nsi` (read-only), `utils.nsh` (read-only)) in a scratch folder. If that is not enough, `pnpm tauri build` in the worktree and only read `target/release/nsis/x64/installer.nsi` (read-only).
- [x] 4.5 GREEN: in `.github/workflows/ci.yml` add `workflow_dispatch:`, the `packaging` output and filter (without the two PR 3 paths) and the `installer` job of design decision 3, with no upload step. Run the focused command and both commit gates. Commit `ci: build, install and uninstall the installer on Windows` (4.1 to 4.5 together).

## Phase 5: Docs, gates and the CI proof (PR 2)

- [x] 5.1 In `docs/development.md`, replace the "delete the application data" paragraph: the box, the question, what each kind of uninstall keeps, `src-tauri/windows/`, and comparing `English.nsh` by hand after a CLI upgrade. In `docs/roadmap.md`, change the "still to decide" sentence: the box also removes the login. In `CHANGELOG.md` under 1.1.0, say what uninstalling keeps and what the box deletes, in plain words, with no "playlist". Commit `docs: what uninstalling keeps and deletes`.
- [x] 5.2 Gates as in 1.5, plus the line count. Then make the temporary red proof on a local branch `proof/installer-red` from the PR 2 head: one commit `test: temporary red proof, do not merge` that removes `${AndIf} $UpdateMode <> 1` from `NSIS_HOOK_POSTUNINSTALL` in `src-tauri/windows/hooks.nsh`. The config test fails on it on purpose, so it is exempt from the commit gates and must never be in the PR history. Return the worktree to the PR 2 branch.

**STOP C.** The maintainer pushes PR 2 and opens it (USER 8.2). Do not push the proof commit until the first run is done: a new push cancels the run.

- [x] 5.3 **CI** Record from the green run: run link; `installer` job result and duration; the one installer's name; the seven case lines; the `/S` and `/P` cycles; the refusal step; the run's artifact list and the releases page (no installer in either).
- [x] 5.4 **CI** Fix what the run shows, with these fallbacks only, then commit:
  - makensis not found: take the `NSIS` folder from `ADDITIONALPLUGINSPATH` in the generated script.
  - `-WX` fails only on NSIS's own files: drop `-WX`. `?e` does not give 1168: call `kernel32::GetLastError` through `System::Call`.
  - `cmdkey` fails: use `CredWriteW` and `CredReadW` through `Add-Type`. If the credential store itself is closed, take the seven cases out of CI and add them to USER 8.5 (test account only).
  - `/P` shows no window or does not end: keep only `/S` in CI and add a passive install and uninstall to USER 8.5.
- [x] 5.5 **CI** Red proof: the maintainer pushes the proof commit to the PR 2 branch (USER 8.2). Record the red run link: the `installer` job must fail at the case `/TICKED /UPDATE` of the build that answers Yes (`deleted=1`). If it is green, the check is broken: fix it and repeat. The maintainer then removes the commit from the branch (not a revert), and the run is green again. Record it and delete the local proof branch.

**STOP D.** USER 8.3, 8.4 and the items of 8.5 marked "blocks PR 2" come before the merge of PR 2.

- [x] 5.6 (not needed: 8.5 found nothing to change) Only if 8.5 finds a text cut off: use the short newer-version text of design decision 6 in `src-tauri/windows/English.nsh`, or for the box "Also delete my shelf, history and Spotify login"; change the config test first, then the spec and the design. The maintainer approves the new words. Commit.
- [x] 5.7 (not needed: 8.5 found nothing to change) Only if 8.5 finds files left after closing a running Elepé: in `src-tauri/windows/hooks.nsh`, at the start of the `NSIS_HOOK_POSTUNINSTALL` block, up to five more tries to remove the data folder (the RMDir line of design decision 5), one second apart, then an OK box with `/SD IDOK` and these words (USER approval): "Some files could not be deleted. They are in %LOCALAPPDATA%\x8ar.elepe. You can delete that folder yourself." `hooks-test.nsi` must then `!define BUNDLEID "x8ar.elepe.hookcheck"`, so it never deletes a real folder. Config test first. Commit, wait for a green run, and the maintainer repeats checks H6, H9 and H10. If nothing is left, add nothing and mark this task not needed.

## Phase 6: The notices generator (PR 3)

Serves: release-build "Third-party notices are complete", "committed and checked", "New licences and packages". Design decision 9.

- [x] 6.1 Trial first, before any code. Take the current `cargo-about` version, install it with `cargo install cargo-about --version <it> --locked` (add the feature it asks for), write a trial `about.toml` in a scratch folder as in design decision 9, run `cargo fetch --locked`, then `cargo about generate --frozen --format json` for `src-tauri/Cargo.toml` (read-only). Record in `apply-progress.md`: version, install command, exact flags, JSON shape, licences named. **Fallbacks:** no JSON output: a small Handlebars template that prints the same fields with fixed separator lines; `--frozen` fails: `--locked` after `cargo fetch --locked`, with `no-clearly-defined` on. A licence outside the list is read, then added, and the PR says so. `clarify` or `workarounds` only if the tool asks.
- [x] 6.2 Get the WebView2 loader licence from the NuGet package of the SDK version that `webview2-com-sys` 0.39.1 carries (read the crate source; if it does not say, 1.0.3595.46). Download into a scratch folder and copy it word for word to `ui/scripts/notices/webview2-loader.txt`. Commit alone, `chore: add the WebView2 loader licence text`, with source and line count for the PR.
- [x] 6.3 RED: create `ui/scripts/notices.test.ts` with small made-up inputs, no cargo and no network: crates named `elepe*` are left out, whatever their version; every crate has its `https://crates.io/crates/<name>/<version>` link; equal texts are grouped; order by code unit; CRLF becomes LF, no spaces at line ends, one final newline, no date or path; HTML entities are read; a lost standard library entry throws; a crate with no text; each entry of `dependencies` in `ui/package.json` (read-only), and each of their dependencies, is in `NPM_PACKAGES`; an empty Unifont copyright line stops; another `webview2-com-sys` version stops. Run `pnpm -C ui test` and see them fail.
- [x] 6.4 GREEN: create `ui/scripts/notices.mjs` (pure, the interface of the design) and `ui/scripts/build-notices.mjs` (reads, writes, `--check`, checks `cargo about --version` against a constant, argument lists and no shell). **Fallback:** if `fontkit` gives no copyright field for Unifont, use `opentype.js`. If neither does, stop and report. Find `scheduler` beside the real folder of `react-dom`. Add `about.toml`, the scripts `notices` and `notices:check` in `ui/package.json`, and `notices` in `package.json`. Done when `pnpm -C ui test`, lint, typecheck and both commit gates pass. Commit `feat: write the third-party notices`.

## Phase 7: The file, its check and the installer (7.1 and 7.2 in PR 3a, the rest in PR 3b)

Serves: release-build "committed and checked", "Licence files are installed beside the program", "New licences". Design decisions 9, 10, 11, 12.

- [x] 7.1 Run `pnpm notices` and commit `THIRD-PARTY-NOTICES.txt` alone, `chore: generate the third-party notices`, with its source and size for the PR. It must come before 7.3, because a missing resource stops every build. Run `pnpm -C ui notices:check`: exit 0.
- [x] 7.2 Prove locally that the check can fail, and restore after each: remove one entry from `THIRD-PARTY-NOTICES.txt` (stale, exit 1, with the design's message); remove one used licence from `about.toml` (fails). Record both; `git status` shows no change after.
- [x] 7.3 RED: in `src-tauri/src/config_tests.rs`, the `resources` map is exactly the two entries of design decision 10, and `LICENSE` (read-only) exists. In `ui/scripts/notices.test.ts`, the committed file has all four parts and no Elepé crate, and `ci.yml` installs the script's `cargo-about` version. See them fail.
- [x] 7.4 GREEN: in `src-tauri/tauri.conf.json` add the `resources` map. In `.github/workflows/ci.yml` add the `notices` job of design decision 9 (the version of 6.1), add `about.toml`, `LICENSE` and `THIRD-PARTY-NOTICES.txt` to the `shell` filter, and the last two to `packaging`. In `src-tauri/windows/check-installer.ps1` (never run here), after each install check both files are beside the program and `LICENSE.txt` has the hash of `LICENSE`; after each uninstall they are gone. Run `cargo test -p elepe`, then alone `pnpm -C ui test`. Commit `feat(installer): ship the notices and the licence`.
- [x] 7.5 In `README.md` point to the notices under License; in `docs/development.md` add `pnpm notices`, how to install the tool, and what to do for a new licence, package or font. Commit `docs: third-party notices`.
- [x] 7.6 Gates as in 1.5 plus `pnpm -C ui notices:check` and the line count. Check every row of the coverage table against its test or item.

**STOP E.** The maintainer pushes PR 3b (USER 8.6).

- [x] 7.7 **CI** Record from the run: `notices` job on Ubuntu passes on the file written on Windows; `installer` job passes with the two files; `windows` job green. **Fallback:** if the file differs and the cause is not a path or a line ending we can normalise, set `runs-on: windows-2025` for `notices` only, record why, commit.

**STOP F.** USER 8.7 comes before the merge of PR 3.

## Phase 8: The maintainer

What blocks what:

| Tasks | Blocks |
|---|---|
| 8.1 | PR 1, then the start of PR 2 |
| 8.2, 8.3, 8.4, checks H2, H9, H11, H13 of 8.5 | Merge of PR 2 |
| 8.6, 8.7 | Merge of PR 3 |
| The other checks of 8.5, and 8.9 | Only the release of 1.1.0 |
| 8.8 | Nothing |

- [x] 8.1 USER: push `feat/release-build`, open PR 1, give apply the run result, merge when green.
- [x] 8.2 USER: push PR 2 and give the run result. When apply asks, push the red proof with `git push origin proof/installer-red:<PR 2 branch>`, wait for the red run to end, then restore with `git push --force-with-lease origin <PR 2 branch>`. After the merge, start the CI workflow once by hand (Actions, "Run workflow") and check that the `installer` job runs.
- [x] 8.3 USER: approve the five texts (or give new words):
  1. Box: "Also delete my shelf, history, settings and Spotify login"
  2. Question: "Delete your shelf, listening history, settings and Spotify login from this computer? / This cannot be undone. Your library in Spotify does not change. / Choose No to uninstall Elepé and keep them."
  3. Older or unknown: "An older version of Elepé is installed. You do not need to uninstall it first. Either way, your shelf and history are kept unless you ask to delete them." (the second word is "older" or "unknown")
  4. Newer: "A newer version of Elepé is installed. This older one may not be able to open your shelf. You do not need to uninstall first. Either way, your shelf and history are kept unless you ask to delete them."
  5. Login not deleted: "Elepé was uninstalled, but Windows did not let it delete your Spotify login. / To delete it yourself, open Credential Manager in Windows and remove spotify-refresh-token.elepe."
  - Also the changelog lines.
- [x] 8.4 USER (confirmed on 2026-12-25, with a second local account for decision 11): confirm decisions 1, 2, 3, 4, 5, 6, 7, 9, 10 and 12 of the proposal, taken on the recommendation on 2026-12-24. Choose decision 11 (second account or Sandbox).
- [x] 8.5 USER: checks by hand, as written below. Record pass or fail for each in `apply-progress.md`.
- [x] 8.6 USER: push PR 3 and give the run result.
- [x] 8.7 USER: read `THIRD-PARTY-NOTICES.txt` (read-only) in full: every entry has a plausible licence text and copyright line, and no Elepé crate. Then merge PR 3.
- [ ] 8.8 USER: once the Windows job has been green for a few days, add the GitHub rule that `main` needs the checks to pass (decision 8).
- [ ] 8.9 USER: before 1.1.0, all checks H1 to H13 pass on a build whose `hooks.nsh` and `English.nsh` are the ones being released. Repeat the ones a later change touches.

### Checks by hand

**Get two installers (your account, PR 2 branch).** This builds only. Do not run what it makes.

1. `pnpm -C ui build`, then `pnpm tauri build`.
2. Copy the file from `target\release\bundle\nsis\` to `C:\Users\Public\elepe-check\A.exe`.
3. In the root `Cargo.toml`, change `version` under `[workspace.package]` to `1.0.1`. Run `pnpm tauri build` again and copy the new installer to `C:\Users\Public\elepe-check\B.exe`.
4. Run `git restore Cargo.toml Cargo.lock`. Never commit that change.

CI uploads nothing, so this local build is the only way. For Sandbox, copy the two files into it.

**Prepare the test place (once).**

1. Windows Settings, Accounts, Other users: add a local account with no Microsoft account. Sign in to it. Or start Windows Sandbox (it forgets everything when closed; the first install needs the network for WebView2).
2. In PowerShell, run `whoami` and check it is not your own account. Run `cmdkey /list | findstr spotify-refresh-token`: it must print nothing. If it prints something, stop.

**Make data without a real shelf.** Install the version the check names, open Elepé once and close it (with no Client ID set there, it asks for one and never talks to Spotify). Then run:

```powershell
$d = "$env:LOCALAPPDATA\x8ar.elepe"
New-Item -ItemType Directory -Force "$d\backups" | Out-Null
Set-Content "$d\marker.txt" 'keep'
Set-Content "$d\backups\marker.db" 'copy'
cmdkey /generic:spotify-refresh-token.elepe /user:spotify-refresh-token /pass:dummy
```

**Look (before and after every check).**

```powershell
Test-Path "$d\marker.txt", "$d\backups\marker.db", "$env:LOCALAPPDATA\Elepé\elepe.exe"
Get-ChildItem $d -Recurse -File -ErrorAction SilentlyContinue | Measure-Object
cmdkey /list | findstr spotify-refresh-token
```

"Kept" means both markers are True, the files are there and the login line is printed. If the program is not in that folder, find it from the Start menu shortcut. To start again, run the "Make data" lines.

| Check | Do | Expect |
|---|---|---|
| H1 Same version | With A installed and data made, run A again and keep the choice shown | No uninstaller page. Kept |
| H2 Box unticked (blocks PR 2) | Uninstall from Windows' list of apps. Read the box. Leave it unticked | Box starts unticked and shows text 1 on one line, not cut. No question. Program gone. Kept |
| H3 Install again | After H2, run A and open Elepé | Same files as before; no new empty folder. Optional, to see it on screen: set up your own Client ID there, log in, change a setting, repeat H2 and H3: same shelf, history, settings, still logged in. Log out afterwards |
| H4 Cancel | Start the uninstall, tick the box, press Cancel | No question. Nothing removed |
| H5 Enter means No | Tick the box, continue, and on the question press Enter without moving | Question shows text 2 with the focus on No. Program gone. Kept |
| H6 Yes | First also make: `%APPDATA%\x8ar.elepe\marker.txt`; `%LOCALAPPDATA%\x8ar.elepe.dev\marker.txt`; `%APPDATA%\dev.elepe.app\marker.txt`; `cmdkey /generic:spotify-refresh-token.elepe-dev /user:spotify-refresh-token /pass:dummy`; `setx ELEPE_SPOTIFY_CLIENT_ID made-up`. Tick the box, choose Yes | Both `x8ar.elepe` folders with the backups are gone, the released login is gone, `Test-Path HKCU:\Software\x8ar\Elepé` is False, no error. The `.dev` folder and login, the `dev.elepe.app` folder, the variable and your Spotify library are unchanged. Then remove them: `setx ELEPE_SPOTIFY_CLIENT_ID ""` |
| H7 No login | Make data, then `cmdkey /delete:spotify-refresh-token.elepe`. Tick, Yes | Ends as usual, no error |
| H8 Close refused | Open Elepé. Uninstall, tick, Yes. When asked to close Elepé, refuse | Uninstall stops. Program there. Kept |
| H9 Close accepted (blocks PR 2) | Open Elepé. Uninstall, tick, Yes, let it close Elepé | Login gone. Write down every file left in `%LOCALAPPDATA%\x8ar.elepe`, or "none". Files left: task 5.7 |
| H10 File in use | Make data. In another PowerShell: `$f = [IO.File]::Open("$env:LOCALAPPDATA\x8ar.elepe\marker.txt",'Open','Read','None')`. Uninstall, tick, Yes. Then `$f.Close()` | Uninstall ends. Login gone. That file is still there |
| H11 Upgrade, unticked (blocks PR 2) | With A installed and data made, run B. Read the page, keep "Uninstall before installing", leave the box unticked, finish | Text 3, whole, with no advice to uninstall first. Box text 1. Kept |
| H12 Upgrade, ticked and No | Uninstall, install A, make data, run B, keep the default, tick the box, choose No | The install goes on to the end. Kept |
| H13 Older over newer (blocks PR 2) | With B installed and data made, run A. Read the page, leave the box unticked | Text 4, whole and not cut. Kept |

When done, delete `C:\Users\Public\elepe-check` and the test account.

## Phase 9: The findings of the verify report

Approved by the maintainer on 2026-12-25: warnings 1 to 5 and suggestions 1, 2, 3, 5, 6 and 7. Suggestion 4 was already handled.

- [x] 9.1 Warning 1: the notices list NSIS with its stock plugins, `nsis_tauri_utils` and the Tauri installer script. The licence texts in a commit of their own; the generator and a test stop on another `@tauri-apps/cli` version. RED then GREEN in `ui/scripts/notices.test.ts`; regenerate in its own commit. Spec, design and `docs/development.md`.
- [x] 9.2 Warning 2: only a newer push to a pull request cancels a run. Config test first.
- [x] 9.3 Warning 3: the test of the committed file holds an entry of each kind.
- [x] 9.4 Suggestions 1 and 7: no third deletion condition in the installer check, and `clippy.toml` in the `shell` filter. Config tests first. `check-installer.ps1` is not run.
- [x] 9.5 Warnings 4 and 5, suggestions 2, 3, 5 and 6: design, apply progress, app-identity delta, development docs and proposal.

## Spec coverage

"CFG" = a config test. "CI" = a step of the `installer`, `notices` or `windows` job. "Existing" = already in the repository and must stay green.

### release-build

| Scenario | Proof |
|---|---|
| A change that breaks Windows only | 1.4; CI 2.1 |
| A change to the compiler version | CFG 1.2 (filter) |
| A change to documents only | Unchanged job `if`; no automated proof |
| CI and a local build agree | CFG 1.1; CI 2.1 (read the log) |
| A new Rust release | CFG 1.1 |
| A broken packaging change | CFG 4.1; CI 5.3, 5.5 |
| The wrong number of installers or version | 4.3; CI 5.3 (only the passing case runs) |
| Nothing leaves the runner | CFG 4.1; CI 5.3 |
| Silent install and uninstall keep everything | CI 5.3, both files from 7.7 |
| The deletion step is wrong | CI 5.3, 5.5 |
| A local test run | CFG 4.1 (refusals), SAFETY rules |
| The packaging tool changes its names | 4.3 check of the generated script; CI 5.3 |
| Each kind is there | 7.3, 9.3 |
| A new version of the packaging tool | 9.1 |
| The first file is read (by hand) | USER 8.7 |
| A dependency without a refresh | CI 7.7; local proof 7.2 |
| Only the version changes | 6.3 |
| An unknown licence | CI 7.7; local proof 7.2 |
| An unlisted npm dependency | 6.3 |
| Installed and removed | CI 7.7 |
| The statement | 1.4 (read) |
| No version gate | CFG 3.1 |

### uninstall

| Scenario | Proof |
|---|---|
| Uninstall with the box unticked | H2 |
| Install again after keeping | CI 5.3 (marker and login after a reinstall); H3 |
| The words and the fit | CFG 3.1; H2 |
| Ticked and Yes | H6 |
| Ticked and No | H5 |
| Enter keeps everything | CFG 3.1; H5 |
| Backups go too | H6 |
| Only the right login is removed | CFG 3.1; CI 5.3 |
| No login to remove | CI 5.3; H7 |
| Windows refuses (checked by reading the code) | CFG 3.1 (words); read `hooks.nsh` in review |
| A file is still in use | H10 |
| Cancel on the uninstaller's page | H4 |
| Elepé is running and the close is refused | H8 |
| Silent uninstall | CI 5.3 |
| Passive uninstall | CI 5.3 (or H by 5.4) |
| Update mode | CI 5.3 (hook cases), CFG 3.1 |
| The deletion step in every combination | CI 5.3 |
| Newer installer run by hand | H11 |
| Older installer run by hand | H13 |
| Manual upgrade with the box unticked | H11 |
| Manual upgrade, ticked and No | H12 |
| Going back to an older version | H13; database part existing (database-safety) |
| Same version | H1 |
| Silent or passive install over an existing copy | CI 5.3 |
| A confirmed deletion stays inside Elepé | H6 |

### app-identity (delta)

| Scenario | Proof |
|---|---|
| Two identities differ | Existing |
| Development run opens its own folder | Existing |
| A release build made locally is a release copy | Existing |
| Development copy starts empty | Existing |

### spotify-auth (delta)

| Scenario | Proof |
|---|---|
| Restart | Existing |
| The listener's entry keeps its name | Existing; CFG 3.1 |
| A development copy has its own entry | Existing |
| A rejected token in one copy leaves the other logged in | Existing |
| Logging out in one copy leaves the other logged in | Existing |
| Repository tools use the development login | Existing |
| The uninstaller removes the listener's entry only when asked | CI 5.3; H6 |

### MUST statements without full automated proof

- The box starts unticked, fits on one line, and No keeps everything on screen: H2, H5.
- Yes removes the data folder, `%APPDATA%\x8ar.elepe` and the install record: the packaging tool's template, H6 only. CI checks only the order of the lines around the local folder.
- The message when Windows refuses to delete the login: words tested, behavior read in the code. No refusal can be produced.
- The login goes when files stay, and a stopped uninstall deletes nothing: H8, H10 (CI checks the order).
- A real uninstaller in update mode is never run: hook cases and the generated script check only.
- The upgrade pages and every replacement by hand with a question: H11 to H13.
- The development and old folders and the variable are never touched: H6.
- The Windows job runs on every program change and on `main`, documents only are skipped, the Linux checks keep running: read the workflow and the runs.
- The installer check fails on a wrong count or version, or on changed text names: only the passing case runs.
- Every shipped part has its copyright line and licence text: USER 8.7.
