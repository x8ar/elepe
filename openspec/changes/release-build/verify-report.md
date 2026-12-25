# Verify report: release-build

Date: 2026-12-25. Checked at `41f9124` on `docs/release-build-close` (`main` with PRs #175 to #178, plus one records commit). Mode: Strict TDD.

## Verdict

**Pass with warnings.** 0 critical, 5 warnings, 7 suggestions. Every delta requirement is implemented. The findings are one gap in the notices, one gap in when CI runs, one weak test, and records that no longer match the code.

## Task state

All tasks are ticked except 8.8 (GitHub rule) and 8.9 (hand checks H1 to H13 before 1.1.0). Both belong to the maintainer and are open on purpose.

## Checks run

On this machine, rustc 1.101.0.

| Command | Result |
|---|---|
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | exit 0 |
| `cargo test --workspace --all-features --locked` | exit 0: 1403 passed, 0 failed, 3 ignored |
| `pnpm install --frozen-lockfile` | exit 0 |
| `pnpm -C ui notices:check` (cargo-about 0.9.3) | exit 0 |
| `pnpm -C ui lint`, `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui test`, alone, with `ELEPE_BROWSER` | exit 0: 199 files, 4904 passed, 4 skipped |

The Rust gates embedded the `ui/dist` already in the worktree; it was not rebuilt.

## CI evidence (read with `gh`)

| Run | What it shows |
|---|---|
| 51751744649 | PR 3b, `7ea761a`: all jobs green, `notices` and `installer` included |
| 51757560975 | Manual run on `main`, `4b40036`: green, `installer` ran, 0 artifacts |
| 51756365361 | Temporary branch `proof/uninstall-by-hand`: 0 failures. It uploaded screenshots only |
| 51843821163 | Push to `main`, `688cd06`: all jobs green |
| 51743485655, 51745348349 | PR 1 and PR 2: green |
| 51746242174 | Red proof: `installer`, `windows` and `tauri-shell` failed |

The only release, `v1.0.0`, has no installer.

## Requirements

| Capability and requirement | State | Proof |
|---|---|---|
| release-build: checked on Windows | Met, see W2 | `windows` job, config tests, green runs |
| release-build: one exact compiler | Met | `rust-toolchain.toml`, config tests, local `rustc` |
| release-build: installer built and checked | Met | `installer` job. Wrong count or version is read in code only |
| release-build: install and uninstall in CI | Met | `check-installer.ps1`, green and red runs |
| release-build: texts and conditions in step | Met, see S1 | Generated script check in the `installer` job |
| release-build: notices complete | Partly, see W1 and W3 | Committed file, maintainer's reading (8.7) |
| release-build: notices committed and checked | Met | `notices` job, `notices:check` |
| release-build: new licences and packages | Met | `about.toml`, `--fail`, `notices.test.ts` |
| release-build: licence files installed | Met | `resources` map, script checks presence and hash |
| release-build: supported Windows stated | Met | `README.md`, exact `nsis` keys test |
| uninstall: all requirements | Met, see S3 | Hooks, config tests, seven CI cases, hand and machine checks |
| spotify-auth: secure token storage | Met | Existing tests, hook name test, CI cases |
| app-identity: development copy | Met, see S2 | Existing tests |

## Delta specs against `openspec/specs/`

They apply cleanly. "Secure token storage" and "Development copy has its own identity" exist under exactly those titles. A diff shows all old text and scenarios carried over, with one added exception in each and one added scenario in spotify-auth. No "(Previously: ...)" note. `uninstall` and `release-build` are new capabilities and are written as full specs. No statement in the other main specs is contradicted.

## Findings: what was fixed

Added on 2026-12-25, after the report. The findings below are left as they were written.

| Finding | Fixed in |
|---|---|
| W1 | `68a6744` (the texts), `3f7bb9f` (the part, its guard, spec and design), `8f55747` (the file). The Tauri installer script is listed too |
| W2 | `51b88d8` |
| W3 | `a22d45f` |
| W4, W5 | `9181703` |
| S1, S7 | `07bc46b` |
| S2, S3, S6 | `9181703` |
| S5 | `3f7bb9f` (the Vite row), `07bc46b` (what runs the `windows` job) |
| S4 | Already handled before this work |

The evidence and the gates are in phase 9 of `apply-progress.md`.

## Findings: critical

None.

## Findings: warnings

### W1. A shipped third-party part has no notice

- **Where:** `openspec/changes/release-build/specs/release-build/spec.md:94` against `THIRD-PARTY-NOTICES.txt`, which has no NSIS entry. Decision noted in `proposal.md:126` as an assumption.
- **What:** the installer template of CLI 2.12.1 calls the plugin `nsis_tauri_utils` (`installer.nsi:234,421,752`, `utils.nsh:28-32`, read at tag `tauri-cli-v2.12.1`). It is compiled into the installer, and `utils.nsh` also serves the uninstaller, so it reaches the installed `uninstall.exe`. The requirement says every third-party part that ships. From memory, not checked here: the plugin is MIT or Apache-2.0, so it asks for its notice.
- **Fix:** before 1.1.0, copy the plugin's `LICENSE_MIT` word for word to `ui/scripts/notices/nsis-tauri-utils.txt`, add it as a notice in `build-notices.mjs` with a test, add the row "The installer's plugin" to the table of the requirement, and run `pnpm notices`. If the maintainer decides not to list it, change line 94 to "for every third-party part of the installed program other than the installer's own code".

### W2. A push to `main` can go unchecked

- **Where:** `.github/workflows/ci.yml:10-12`; `specs/release-build/spec.md:13`.
- **What:** all runs of `main` share one concurrency group with `cancel-in-progress: true`. The push run of `cc2494e` (51843785194, the merge of #177) was cancelled by the next push. The filter of the newer run compares only its own push, so a program push followed within minutes by a documents push would leave the program change unchecked on `main`, against "every push to `main` that changes the program".
- **Fix:** give every run outside a pull request its own group (turning off the cancel is not enough, since a waiting run is still replaced):

  `group: ci-${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}`

### W3. "Each kind is there" is proven for headings only

- **Where:** `ui/scripts/notices.test.ts:375-384`; `specs/release-build/spec.md:106-110`.
- **What:** `renderNotices` writes all four headings even when a part is empty, so the test passes on a file with no entries. The content holds today (checked by hand: standard library, WebView2 loader, npm packages, Geist, Atkinson, Unifont).
- **Fix:** add to "the committed file":

```ts
it("holds an entry of each kind", () => {
  const names = ["serde", "Rust standard library", "Microsoft.Web.WebView2", "GNU Unifont",
    ...NPM_PACKAGES.map((p) => p.name)];
  for (const name of names) {
    expect(file.split("\n").some((line) => line.startsWith(`${name} `)), name).toBe(true);
  }
});
```

### W4. `design.md` no longer matches what was built

- **Where and fix:**
  - `design.md:363,368,375`: `no-clearly-defined` does not exist in cargo-about 0.9.3. Delete the line and the two mentions.
  - `design.md:370`: the command also has `--fail` and `--output-file <file>`.
  - `design.md:418`: the command as written installs nothing. Add `--features cli`.
  - `design.md:381-386,526`: add the row for `vite` and `rolldown` (`BUILD_HELPERS`), and the reading of the crates' own licence files.
  - `design.md:392`: the standard library list has 231 crates with 1.101.0, not 141, and the file has about 14,300 lines.
  - `design.md:570-578`: four PRs, not three (PR 3 split into 3a, 741 lines, and 3b, 318).
  - `design.md:617-618`: both open questions are settled (tasks 8.3 and 8.4). Tick them and record the answers.
  - Add one line: the installer check also compares the shipped `English.nsh` (commit `4abd880`) and waits for the uninstall key and the `~nsu` process.

### W5. The state at the top of `apply-progress.md` is stale

- **Where:** `apply-progress.md:3-10`.
- **What:** it says three PRs, PR 2 not pushed, STOP C, next tasks 5.3 to 5.5. A resumed session reads this first.
- **Fix:** replace lines 3 to 10 with: "Mode: Strict TDD. Delivery: four PRs, stacked to `main`. All merged: #175, #176, #177, #178. Open: 8.8 and 8.9, both the maintainer's. Next: verify findings, then archive."

## Findings: suggestions

- **S1.** `src-tauri/windows/check-installer.ps1:135`: a third condition added by a later CLI (`${AndIf} ...` after the second) would still match, though the spec says "exactly the same two conditions". Fix: append `(?!\s*\$\{(?:And|Or)[A-Za-z]*\})` to the pattern.
- **S2.** `specs/app-identity/spec.md:7`: the exception covers only a throwaway machine, while the spotify-auth delta also allows a Windows account made for the test, and checks H1 to H13 plant files there. Fix: end the sentence with "on a throwaway machine or in a Windows account made for the test", and say "the installer and uninstaller checks, in CI or by hand".
- **S3.** `tasks.md:158` (8.5) is ticked, and `apply-progress.md:330-339` records a person's result for H2 (not looked at), H9, H11 and H13 only. The other cases rest on the machine run 51756365361, while both specs say "(by hand)" scenarios can only be proven by a person. Task 8.9 covers it. Fix: add one line under the machine table: "H1, H3 to H8, H10 and H12 are still to be done by a person, in 8.9."
- **S4.** The temporary branch left an Actions cache, `two-installers-1` (12.6 MB, ref `refs/heads/proof/uninstall-by-hand`), that holds the two built installers. It is not an artifact or a release, but the branch is gone. Fix, for the maintainer: `gh cache delete two-installers-1`.
- **S5.** `docs/development.md:261-266`: no row for a build tool that starts to put code into the app, and no test would catch one. Fix: add "| A new Vite major version or build plugin | Look for its code in `ui/dist`; add its package and licence files to `BUILD_HELPERS` |". Also `docs/development.md:32`: add "`about.toml`, `LICENSE`, the notices file" to what runs the `windows` job.
- **S6.** `proposal.md:163-173` still plans three PRs, and `proposal.md:250-260` success criteria are unticked. Fix: add "Delivered as four PRs (#175 to #178)" under line 163, and tick the criteria this report proves, leaving the by-hand ones to 8.9.
- **S7.** `.github/workflows/ci.yml:84-97`: `clippy.toml` and `rustfmt.toml` are not in the `shell` filter, so a change to the lint settings skips the Windows lint. The spec does not list them. Fix: add `- 'clippy.toml'`.

## TDD compliance

| Check | Result |
|---|---|
| Evidence table | Present for all four PRs |
| Test files exist and pass now | `config_tests.rs`, `notices.test.ts`: yes |
| Triangulation | Adequate. Guards are declared as guards |
| Safety net | Recorded for PR 1 and PR 2; the PR 3 tables have no such column |
| Assertion quality | No tautology or loop over an empty list. W3 is the one weak assertion |
| Layers | Unit tests (Rust and Vitest) plus the CI installer checks |
| Coverage | Not measured: no coverage tool is configured |

RED runs are historical and were not repeated.

## Line counts

From the merge commits, without `openspec/`, `Cargo.lock`, the notices file and the copied text: #175 196, #176 731 (728 recorded before its last commit), #177 741, #178 318. All under 800.

## Not checked

- `check-installer.ps1`, `hooks-test.nsi` and any installer or uninstaller were not run, by rule. Their behaviour rests on CI and the recorded hand checks.
- No release copy was built, so the generated installer script was not read; the CLI template was read at its tag.
- The box, the questions and the upgrade pages were not seen on screen here. The screenshots of run 51756365361 were not opened.
- A login that Windows refuses to delete cannot be produced; read in `hooks.nsh` only.
- "A change to documents only is skipped" has no run made for it; the filter was read.
- The licence of each notice entry was not read again.
