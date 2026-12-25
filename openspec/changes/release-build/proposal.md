# Proposal: A Windows build ready for other people (release-build)

Step 4 of version 1.1. Base: [`exploration.md`](exploration.md).

Marks: **[V]** read in this repository, in the source of the locked packages, or in an installer script that the locked CLI generated for Elepé 1.0.0 ("the generated script"). **[E]** taken from the exploration, which cites its source, and not checked again. **[A]** assumption or estimate. **[U]** unknown, needs a test. Nothing was built, installed or run for this proposal.

This is a developer's reading of the licences, not legal advice.

## Intent

From 1.1.0 on, people install a program we built, on machines we cannot see. Three things are not ready:

- **Windows is never checked by CI.** Every job runs on Ubuntu (`.github/workflows/ci.yml`) [V]. The Windows tests, the Windows code and the installer are only checked by hand.
- **The program ships without the licence texts it owes.** Nothing collects them [E].
- **The uninstaller does not say what it deletes, and does not delete all of it.** The box says "Delete the application data" [V]. Ticking it removes the shelf and the history, and leaves the Spotify login behind [V].

**Success:** each change that can break Windows is tested on Windows before merge. The installed folder holds the licence texts. Nobody loses their shelf without having clearly asked for it, and someone who asks for everything to go gets that.

## What a manual upgrade does today

This is the main risk of the step, so it comes first. All [V] in the generated script.

1. Someone with 1.1.0 downloads 1.1.1 and runs it by hand.
2. The installer says "It's recommended that you uninstall the current version before installing", with "Uninstall before installing" already chosen. Going back to an older version does the same.
3. That runs the **old** uninstaller, with its page and the box.
4. Someone who ticks it, thinking they are cleaning up the old version, loses the shelf, the whole history and the `backups` folder. The new version then opens empty. Spotify only gives back the last 50 plays.

The updater will skip all this, because `/UPDATE` never runs the old uninstaller. But people will also upgrade by hand, for example when Elepé cannot open and so cannot update itself.

**Does this break "Elepé never deletes the shelf or the history unless the listener asks"?** In the letter, no: the box is unticked. In spirit, yes. The installer sends people to that page with its own advice, and the box does not say what goes.

**Two different versions speak here**, and that decides what is urgent:

| Text | Comes from | Can a later release fix it? |
|---|---|---|
| The advice to uninstall first | The new installer | Yes |
| The box, and anything asked after it | The **old** uninstaller, already on the machine | No. What 1.1.0 ships is what everyone leaving 1.1.0 by hand will meet |

## Scope

### In Scope

1. A Windows job in CI: lint and all tests.
2. An installer built in CI, and a silent install and uninstall on the runner.
3. An exact Rust version.
4. The uninstall box also removes the Spotify login, with a text that names what goes.
5. A second question before anything is deleted. New here, not in the exploration (decision 12).
6. Calmer advice on the installer's upgrade page.
7. `THIRD-PARTY-NOTICES.txt` and Elepé's licence beside the program, with a check that they are up to date.
8. Docs: supported Windows, the box, the notices, the roadmap line on the login, a changelog line.

### Out of Scope

- Publishing, signing, tags against `Cargo.toml`, the GitHub file name (step 8). **CI does not upload the installer either:** a copy without the updater can never be updated except by hand, so none should leave the runner.
- The updater (step 6), and what an update does while a record plays.
- A key in Settings that opens the notices, the privacy page, a user agreement (step 9).
- Installer texts in Spanish (languages part).
- Windows 10 and Arm.
- A custom installer template, an SBOM, `cargo-deny`, bit-for-bit builds, changes to the release profile.
- The rule that requires checks on `main`. It is a GitHub setting, not code (decision 8).

## Capabilities

### New Capabilities

- `uninstall`: what is kept, what the box removes, when it can never remove anything, and what is asked first.
- `release-build`: what is checked on Windows, the pinned compiler, the installer built in CI, and the licence texts that ship with the program.

### Modified Capabilities

- `spotify-auth`: only the released app may remove the listener's login today. The uninstaller becomes an exception, and so do the checks on a throwaway machine or test account, with a made-up value.
- `app-identity`: tests never use the folder of either identity. The installer check on a throwaway machine becomes the one exception.

## Approach

### Windows in CI

- One job on a fixed Windows image, behind the same change filter as the Tauri job: clippy and tests for the whole workspace. The Ubuntu jobs stay, because some tests only run on Unix [E].
- **Rust version:** `rust-toolchain.toml` says `stable` [V], so today a new Rust release can turn CI red with no change of ours. It becomes an exact version, the stable one of the day the PR is written. The workflow must stop asking for `stable` too, and the file joins the change filter.
- **Installer job:** on `main`, on demand, and in PRs that touch packaging. It builds, checks that there is one installer with the right version, installs it silently, and checks that the two text files are there. Then it uninstalls silently and checks that a planted marker file and a planted dummy login are still there.

### The box and the login

Two settings, no custom template: `installerHooks` and `customLanguageFiles` [V: both exist].

- **When the login goes:** in the hook that runs after the data is deleted, under exactly the template's own two conditions: the box is ticked, and this is not an update [V]. Silent and passive runs never show the page, so the box is never ticked there [V].
- **The entry:** `spotify-refresh-token.elepe`, a generic credential. This matches what the `keyring` crate writes [V]. The development login is never named.
- **If the listener cancels,** or Elepé cannot be closed, the uninstall stops before both the deletion and the hook [V]. The login stays.
- **If some files could not be deleted,** the login goes anyway. The template does not check whether its deletion worked [V], and WebView2 may still hold a cache file for a moment [U]. Keeping a key to someone's Spotify account because a cache file was busy would be the worse mistake, and a login can be made again. If the manual test finds files left behind, the design adds a line that says so and names the folder.
- **If a later Tauri renames its variables,** the hook would stop deleting the login without a word [A]. That fails on the safe side, but it breaks what the box says. The installer job therefore checks that the generated script still has the two conditions.

**Box text (USER approval):**

> Also delete my shelf, history, settings and Spotify login

One line of 57 characters. The space is 400 by 25 units, not adjustable [V]. That it fits is [A]; the manual test shows it.

### The second question (decision 12)

When the box is ticked, and before anything is touched, the uninstaller asks. **No** is the default.

> Delete your shelf, listening history, settings and Spotify login from this computer?
>
> This cannot be undone. Your library in Spotify does not change.
>
> Choose No to uninstall Elepé and keep them.

It goes in the hook that runs before the uninstall. Choosing No unticks the box, so the template itself keeps the data. That is a few lines, with no new page and no template of our own [A: to be proven in PR 2].

A clearer box alone is not enough, because people tick boxes while cleaning up. This deletion cannot be undone and it takes the backups with it. It must be in 1.1.0 to protect the people who leave 1.1.0 by hand.

### The upgrade page

The language file must hold all 27 texts [E], so changing one more costs one line. Which option is chosen by default cannot change without a template of our own. The proposed text for `olderOrUnknownVersionInstalled` (USER approval; `$R4` is "older" or "unknown"):

> An $R4 version of Elepé is installed. You do not need to uninstall it first. Either way, your shelf and history are kept unless you ask to delete them.

Going back to an older version shows another text, `newerVersionInstalled`, with the same advice. It changes too (USER approval):

> A newer version of Elepé is installed. This older one may not be able to open your shelf. You do not need to uninstall first. Either way, your shelf and history are kept unless you ask to delete them.

### Licence texts

**What is really needed.** MIT, BSD, ISC and Apache-2.0 ask for their text, and the copyright line, to travel with copies. MPL-2.0 asks to say where the source is. The OFL asks for its notice with the fonts [E]. One text file covers all of it.

**What is not needed:** a licence page in the installer (nothing asks for acceptance), a screen in the app, an SBOM, or a credit for NSIS [A]. When it is unclear whether a crate ends up in the program, it is listed. A name too many does no harm, and it saves the research on the MPL crates.

- **Rust:** `cargo-about`, pinned, for the Windows target only. Its list of accepted licences makes the check fail when a new kind of licence arrives. It must work offline from the locked packages, or the check could change by itself [U].
- **The rest:** a small Node script with a `--check` mode, like `tokens:check`. It adds the npm packages, the fonts, the WebView2 loader and Rust's own library.
- **Few texts to copy by hand.** The npm packages and two of the fonts already carry theirs in `node_modules`, and the Unifont text is in the repository [V]. Missing are the WebView2 loader (its crate has none) and the Unifont copyright line [V]. Rust's own notices come with the compiler (`COPYRIGHT-library.html`) [V]; the design chooses how to include them.
- **Elepé's own crates stay out of the file.** Otherwise each new version number would make it stale.
- **The file is committed**, because Tauri copies it on every build, tests included [E]. A test fails if `ui/package.json` gains a dependency that is not on the list.
- **Names:** `THIRD-PARTY-NOTICES.txt` and `LICENSE.txt`, copied from `LICENSE`. Windows does not know how to open a file without an extension.

### Testing without touching a real shelf

**Every release build shares the listener's real login, whatever its folder** [E]. So the ticked box is never tried in the maintainer's own Windows account.

| What | Where |
|---|---|
| Settings, entry name against the login constants, both conditions | Rust test, written first |
| The hook really deletes the login, and only when it should | On the CI runner: a tiny test installer that includes our hook file, with a dummy login. The four combinations of ticked and updating |
| Silent install and uninstall keep everything | On the CI runner |
| Box, question, upgrade by hand, Elepé running | USER, in a second local account or Windows Sandbox (decision 11) |

The tiny test installer is new here. It proves the dangerous part with no real login near it, and leaves only the visible part for the manual test. The design confirms that it can use the NSIS that Tauri downloads [U]. The CI checks only run on the throwaway runner, never as part of `cargo test`.

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `.github/workflows/ci.yml` | Modified | Windows job, installer job, notices check, filters, Rust version |
| `rust-toolchain.toml` | Modified | Exact version |
| `src-tauri/tauri.conf.json` | Modified | Hooks, language file, the two text files |
| `src-tauri/windows/` | New | `hooks.nsh`, `English.nsh`, the test installer |
| `src-tauri/src/config_tests.rs` | Modified | Guards for the above |
| `about.toml`, its template, a script and its tests | New | The notices |
| `THIRD-PARTY-NOTICES.txt` | New | Generated and committed |
| `docs/`, `README.md`, `CHANGELOG.md` | Modified | Supported Windows, the box, the notices, the login decision |

No change to the app's screens, IPC, database or preferences.

## Pull requests

Delivered as four PRs (#175 to #178): PR 3 was split into two. The table below is the plan.

Limit: 800 authored lines each, additions plus deletions, tests included. Stacked to `main`, in this order. All figures [A].

| PR | Content | Lines | Stands alone because | Rollback |
|---|---|---|---|---|
| 1 | Windows job, exact Rust version, the fixes it needs, supported Windows in the docs | 80-200 | CI only | Revert |
| 2 | Box, login, second question, upgrade text, installer job and its tests | 280-420 | Nothing is published yet | Revert |
| 3 | Notices, their check, and the two files in the installer | 380-560 | Adds files only | Revert |

**Total: 740 to 1,180.** The first estimate, 250 to 350, left out the notices tool and the installer tests.

**What counts:**

| Counts | Does not count |
|---|---|
| Scripts, templates, tests, workflow, docs, `about.toml`, `hooks.nsh`, all of `English.nsh` | `THIRD-PARTY-NOTICES.txt` (generated) |
| Any line we write around a licence text | Licence texts copied word for word from their source |
| | `openspec/`, `Cargo.lock` |

What does not count goes in its own commit, with its source and size in the PR, so nobody mistakes it for reviewed code. If the Windows job of PR 1 finds real failures, their fixes get a PR of their own when they would pass the limit.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Someone deletes their shelf while upgrading by hand | Medium without the question, low with it | Box text, second question, calmer advice |
| The Windows job finds failures of unknown size | Medium | It is the first PR. Its fixes can be split |
| A notice is missing or wrong | Low | Fails on unknown licences and unlisted packages. A person reads the first file in full |
| The notices check changes by itself, or differs between machines | Medium [U] | Pinned tool, offline, LF. If it still does, it runs in one CI job only |
| Our copy of the installer texts falls behind the CLI | Low | The installer job compares the names of the texts with the ones in the generated script |
| Files left behind when Elepé was open | Medium [U] | Manual test, then a message if needed |
| Uninstalling in the middle of a record | Low | Windows is asked to close Elepé first and then to force it [V]. Whether the normal goodbye runs is [U]. Noted for step 6 |
| `aws-lc-sys` or short temporary paths on the runner | Medium [U] | Seen in PR 1 |

**What lasts, once 1.1.0 is out:**

- **Its uninstaller.** A copy that is never updated keeps it forever, and it also runs when 1.1.0 is replaced by hand. The box, the question and what they delete must be right the first time.
- **Its notices.** A mistake is fixed in the next version, but old copies keep the old file.

Everything else here can change in any release: CI, the compiler, the tool, the upgrade text.

## Rollback Plan

Before 1.1.0: revert the PRs, newest first. Nothing the listener has stored changes format. Reverting PR 2 brings back the generic box, which keeps the login.

After 1.1.0: fix forward with a higher version. That repairs copies that update by themselves. It does not change the uninstaller already on a machine, and nothing brings back a shelf deleted with its backups. If the second question ever fails, the next release can take the login out of the hook, but not from copies already installed.

## Dependencies

- None on other open changes. `preferences-survive` may touch the same docs.
- No new crate or npm package in the program. `cargo-about` is a tool for CI and for whoever refreshes the file.
- **USER:** the five texts (the box, the second question, the two upgrade pages, and the message when Windows refuses to delete the login), reading the first notices file, and the manual test.

## Decisions for the maintainer

Numbers follow the exploration. **Taken on the recommendation on 2026-12-24 and confirmed by the maintainer on 2026-12-25:**

| # | Decision | State |
|---|---|---|
| 1 | The box also removes the Spotify login. Unticked, and never in silent, passive or update mode | Confirmed |
| 2 | The box text is one short line that names what goes | Confirmed. **The words need USER approval** |
| 3 | The notices and the licence ship beside the program, committed and checked. Nothing on screen now | Confirmed |
| 4 | `cargo-about`, pinned, plus a small Node script | Confirmed |
| 5 | No licence page in the installer | Confirmed |
| 6 | The installer is built on `main`, on demand, and in PRs that touch packaging | Confirmed |
| 7 | An exact Rust version, raised on purpose | Confirmed |
| 9 | Windows 11 is supported, Windows 10 is untested, nothing is blocked | Confirmed |
| 10 | The file name on GitHub is settled in step 8 | Confirmed |
| 12 | The uninstaller asks a second time before deleting, with No as the default. New here. Without it, someone who ticks the box during a manual upgrade loses everything | Confirmed. **The words need USER approval** |

**Settled, still to be done:**

| # | Question | Recommendation | What waits for it |
|---|---|---|---|
| 11 | Where is the ticked box tested by hand? Settled on 2026-12-25 as recommended | A second local Windows account. Sandbox also works if it can run WebView2 [U]. Never the maintainer's own account | The manual test, not the code |
| 8 | Does `main` require the checks to pass? Settled on 2026-12-25 as recommended | Yes, a rule on GitHub, once the Windows job has been green for a few days | Nothing |

## Open questions

- Does the whole test suite pass on a Windows runner, and how long does it take?
- Which exact copyright line does the Unifont file carry?
- What stays behind when Elepé is open during an uninstall?
- Does `cargo-about` give the same file on Windows and on Ubuntu, with no network?

## Success Criteria

- [x] All workspace tests and clippy pass on Windows in CI, in every PR that touches the program.
- [x] CI and a local build use the same exact Rust version.
- [x] A PR that breaks the hook or the packaging settings fails before merge.
- [x] After a silent install and uninstall, the marker file and the dummy login are still there.
- [x] The hook deletes the dummy login only when the box is ticked and it is not an update. The development login is never touched.
- [ ] By hand, outside the maintainer's account: unticked keeps everything. Ticked and Yes removes the data and the login. Ticked and No keeps both.
- [ ] By hand: a manual upgrade with the box unticked keeps the shelf, the history and the login.
- [x] The installed folder has `THIRD-PARTY-NOTICES.txt` and `LICENSE.txt`, and the uninstaller removes them.
- [x] The notices check fails when a dependency is added without refreshing the file, and does not fail when only Elepé's version changes.
- [x] The five texts are approved by the maintainer.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
