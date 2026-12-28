# Proposal: Elepé can update itself (update-engine)

Step 6 of version 1.1. Base: [`exploration.md`](exploration.md) and [`first-installer`](../first-installer/exploration.md).

Marks: **[V]** read in this repository. **[E]** taken from the exploration, which cites its source, and not checked again. **[A]** assumption or estimate. **[U]** unknown, needs a test. Nothing was built or run, and no key was created.

## Intent

From 1.1.0 on, Elepé lives on machines we cannot reach. A copy that cannot update stays as it is until its owner downloads a new one by hand. So the first installer must already be able to find, check and install the next version, and must show a way out when it cannot.

**Success:** an installed copy finds a higher version, says so, and installs it only when the listener asks. The shelf, history, settings and login stay. A copy that is broken still shows where to download a good one.

This change builds the engine. Step 7 shows it on the screen and step 8 publishes the releases.

### Closed decisions, not reopened here

- Updates come from GitHub Releases alone.
- Nothing updates on its own: Elepé tells, the listener chooses.
- If the copy of the database fails, the database is not updated and Elepé closes.
- The shelf and the history are never deleted by an update.

## Scope

### In Scope

1. The download address in every box of a failed start.
2. A native box when the window opens but its screen never appears, or stops working (decision 8, new here).
3. The rules: when to look, what to offer, "not now", "skip this version", and what is remembered.
4. The check, the download and the signature check, through the official Tauri updater, in Rust only.
5. The install step: never while a side plays, record put back and history written first, Elepé still usable if the installer does not launch.
6. The commands and state that step 7 needs.
7. Settings for a signed release build, and proof in CI that the signature carries the version.
8. A CI check that installs one version over another and finds the listener's files intact.

### Out of Scope

- The notice, its keys, the progress, the installed version in Settings, "what changed", and their art and words (step 7).
- The release workflow, `latest.json`, publishing, the beta channel, and the rehearsals with real downloads (step 8).
- The privacy page (step 9). It must say that each check shows GitHub the listener's IP address [E].
- Updating from inside a box, returning to an older version by itself, a spare key, code signing.

## Capabilities

### New Capabilities

- `app-update`: when Elepé looks, what it offers and remembers, what it accepts, when it installs, what happens on failure, and that a development copy never looks.

### Modified Capabilities

- `app-launch`: every failed-start box holds the download address. Today only the "newer database" box does, and the other texts are fixed by the spec [V]. A new requirement covers a screen that does not appear.
- `release-build`: the check of the signed version with a throwaway key, and the check of one version over another. CI still uploads nothing.
- `local-log`: the check, download and install leave fixed codes, with no address and no error text.

## Approach

- **Official plugin, Rust only.** The rules are pure code in `elepe-core`, behind a port. The plugin is an adapter in the shell. The webview gets our own commands and no updater permission.
- **Looks in the background**, shortly after the window shows and then once a day. It never delays the start. An automatic check that fails says nothing.
- **Remembers little:** the last check and the skipped version, in `update.json`, through the existing `JsonFile` [V]. It is not in the database.
- **Time limits** on the check and the download. The plugin has none by default [E].
- **A guarded put-back.** Closing Elepé today ejects the record with a plain `Eject` and only logs if that takes too long [V]. An update needs its own step in the driver, which refuses while a side plays and otherwise puts the record back at once, so a needle drop cannot slip between. The history is written before the installer starts, because the updater ends the app without the normal goodbye [E].
- **Passive install:** a small progress window, no questions, and Elepé opens again. Nothing plays.

### When the screen is blank or broken

The notice of step 7 lives on the screen, so a broken screen hides it. It is worse than a blank page: the window is transparent and has no frame [V], so there may be nothing to see at all. The UI has no error handler today [V], so one error while drawing removes everything. Opening Elepé again only brings that same window forward [V].

**Recommendation: cover it in 1.1.0 with a native box** (decision 8).

- The screen tells Rust "I am ready" after it is first drawn, and "I failed" if drawing stops later.
- If "ready" does not come within about 20 s [A], or "I failed" comes, Rust shows a box with the download address. It reuses the native box Elepé already has [V].
- When the box is closed, Elepé closes too, with the normal goodbye, so the next launch is a fresh one. If the screen became ready in the meantime (a slow computer), Elepé stays open.

**Cost:** about 160 to 240 lines by forecast, no new dependency, no art, one text to approve. It needs no internet and does not depend on the updater.

**What it does not cover:** a screen that says it is ready but has a key that does nothing, or a web process that dies later without a word. Those need the download page. The README has no download link today [V]; step 8 must add it.

### Strict signed versions: proof first

`requireSignedVersion` makes a copy refuse any file whose signature does not say which version it is. If our build does not write the version, every update is refused forever. That it does is not proven [E].

| When | What | If it fails |
|---|---|---|
| PR 5, before the updater is added | CI builds with a throwaway key made on the runner, then reads the version in the signature | Try signing as a separate step that is given the version [U], or a newer Tauri tool |
| Step 8, before the `v1.1.0` tag | A full rehearsal, with the option on and the final build steps, updates one version to the next | 1.1.0 does not ship until it passes or the fallback is chosen |

**Fallback:** ship 1.1.0 with the option off. Files must still be signed with our key. What is lost: someone who took over the release page could offer an old Elepé, signed by us, as if it were new. A later version can turn it on for the copies that install it. **The maintainer decides this with the result of PR 5, and the last moment is the step 8 rehearsal.** The option is never turned off quietly: a test fixes its value.

## Decisions for the maintainer

The maintainer approved the recommended option of all nine on 2026-12-25. They are not reopened here.

| # | Question | Recommended option | State |
|---|---|---|---|
| 1 | How does a copy that cannot start get fixed? | (a) Every error box links to the download page | Approved, 2026-12-25 |
| 2 | Does Elepé look for updates by itself? | (a) Yes, at start and once a day. It only tells you | Approved, 2026-12-25 |
| 3 | What happens when you say yes? | (a) It downloads, installs and opens again at once, never while a side plays | Approved, 2026-12-25 |
| 4 | Does it refuse a file whose signed version is missing or different? | (a) Yes, from the first installer, after the proof above | Approved, 2026-12-25 |
| 5 | Is there a spare signing key? | (a) No. One key, two copies in different places, and the download page as the way out | Approved, 2026-12-25; where the copies live changed 2026-12-28 (below) |
| 6 | Which choices do you get? | (a) Update, not now, skip this version | Approved, 2026-12-25 |
| 7 | Do all the error boxes get a download line? | (a) Yes, one short line, once you approve the words | Approved, 2026-12-25 |
| 8 | New: is there a box for a blank or broken screen in 1.1.0? | (a) Yes, as described above. (b) No, only the download page | (a) approved, 2026-12-25 |
| 9 | New: how are the pull requests delivered? | (a) One after another into `main`, as in earlier steps | Approved, 2026-12-25 |

### One way doors

Once people have 1.1.0, these cannot be changed from here for the copies already installed.

- **The signing key.** Every installed Elepé trusts only updates sealed with this key, so if it is lost, everyone has to download Elepé again by hand.
- **The address.** Every installed Elepé looks for updates in one fixed place, so the account `x8ar`, the repository `elepe` and the file name `latest.json` must stay the same forever.
- **Strict signed versions.** Every installed Elepé will refuse an update that does not carry its version number inside the seal, so every future release must carry it.

A fourth follows from them: if the updater inside 1.1.0 does not work, no release can repair it. That is why the gate below exists.

### Texts, approved on 2026-12-25

**Every failed-start box**, after the reason and before the folder. The "newer database" box keeps its approved text, which already has the address:

> You can download the newest version here:
> https://github.com/x8ar/elepe/releases

**The box for a blank or broken screen** (heading, text, address):

> Elepé could not show its screen.
>
> Download the newest version and install it over this one. Your shelf and history are kept.
> https://github.com/x8ar/elepe/releases

The texts on the display belong to step 7.

## What the maintainer does by hand

Only the maintainer makes the key and sees it. No secret value goes into a file of the repository, a log or a chat. An assistant only ever receives the public half, which is not secret.

| When | What |
|---|---|
| Before PR 6 | Make the key with a password, on their own computer and outside the repository. The exact command is given then |
| The same day | Keep one copy in a private cloud folder, in an account with two-step verification, and one on a phone, moved by cable. The password only on paper, twice, in two places. Check that each copy really opens by signing a test file with it. Decided by the maintainer on 2026-12-28 in place of two offline copies: the file is encrypted with the password, so a long random password carries the weight of the copy that is online |
| Before PR 6 | Hand over the public half, which goes into `src-tauri/tauri.conf.json` |
| Start of step 8 | Create the GitHub environment that asks for their approval, and type the key and its password into its two secrets, on GitHub's own page |
| Before the `v1.1.0` tag | Approve the gate below |

PRs 1 to 5 need no key.

## Gate: the 1.1.0 full chain gate

**The tag `v1.1.0` is not created, and no installer is given to anyone, until all of this is true:**

1. Steps 6, 7 and 8 are merged: the engine, the notice and the release workflow.
2. A rehearsal in a scratch repository, with a test key, took an installed copy to the next version through the real notice, download and install.
3. The rehearsal also covered strict signed versions, a wrong signature, a side playing, a key change and a failed install.
4. The release build's signature matches the public key in the repository.

Step 8 owns the checklist and its workflow must refuse to publish without it. The maintainer opens the gate. Until then nothing can leave by accident: CI uploads no installer [V].

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-core/` | New, modified | Update rules and port; the guarded put-back in the turntable |
| `src-tauri/src/` (update module) | New | Adapter, `update.json`, daily clock, install step |
| `src-tauri/src/start.rs`, `start/dialog.rs`, `lib.rs` | Modified | Download address, the new box, wiring |
| `src-tauri/src/commands/`, `ui/src/ipc/` | New, modified | Commands, state, generated bindings |
| `ui/src/main.tsx` | Modified | "I am ready" and "I failed". No visual change |
| `src-tauri/tauri.conf.json`, a release overlay, `config_tests.rs` | Modified, new | Address, public key, strict option, passive mode |
| `.github/workflows/ci.yml`, `src-tauri/windows/check-installer.ps1` | Modified | Signed version, one version over another |
| `Cargo.toml` files, `about.toml`, `THIRD-PARTY-NOTICES.txt` | Modified | The plugin and its licences |
| `docs/`, `CHANGELOG.md` | Modified | How updates work, the key, the fallback |

No change to the database or its schema.

## Pull requests

Limit: 800 authored lines each, additions plus deletions, tests included. `openspec/`, generated files and `Cargo.lock` do not count. All figures [A].

**Earlier changes took two to three times their forecast.** So no forecast here goes above 260: at three times that, a PR is still under 800. One that is heading past the limit is split, or the maintainer is asked.

| PR | Content | Forecast | At 3 times | Needs |
|---|---|---|---|---|
| 1 | Download address in every failed-start box | 100-160 | 480 | Decisions 1 and 7, the text |
| 2 | Box for a blank or broken screen | 160-240 | 720 | Decision 8, the text |
| 3 | Rules and port in `elepe-core` | 200-260 | 780 | Decisions 2 and 6 |
| 4 | `update.json` and the daily clock, with a fake source | 150-230 | 690 | 3 |
| 5 | Release overlay, and proof of the signed version with a throwaway key | 120-200 | 600 | nothing |
| 6 | Plugin adapter, real settings, never in development, tests of bad answers and signatures | 200-260 | 780 | 4, 5, decisions 4 and 5, the public key |
| 7 | Commands, state and bindings for step 7 | 150-230 | 690 | 6 |
| 8 | Guarded put-back, install, and what happens when it fails | 200-260 | 780 | 7, decision 3 |
| 9 | One version over another in CI, docs, changelog | 150-230 | 690 | 5, 8 |

**Total: 1,430 to 2,070 by forecast, so about 2,900 to 6,200 in practice.** Each PR can merge alone: before PR 6 nothing contacts GitHub, and before step 7 nothing is shown.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| The key is lost, or the wrong public key ships | Low, very high cost | Two checked copies; step 8 compares signature and public key before publishing |
| Every update is refused because the version is not signed | Medium [U] | PR 5, the rehearsal, the fallback |
| Only part of the chain ships | Low | The gate |
| The installer fails and Elepé stays closed or half written | Low. Tauri bug 16809 is open [E] | Passive mode, rehearsal, the old installer or the download page. The shelf is in another folder |
| Smart App Control or an antivirus blocks the new unsigned version | Medium [A] | Tested by hand in step 8 on a clean virtual machine, explained on the download page |
| The blank screen box appears on a slow computer | Low | Generous wait, and Elepé stays open if the screen arrives |
| A put-back that Spotify does not answer | Low | The design decides whether to stop the update; the driver never waits forever |
| Building twice makes the installer job too slow (limit 45 minutes [V]) | Medium [U] | Measured in PR 5; the second build may run on `main` only |

## Rollback Plan

**Before 1.1.0:** revert the PRs, newest first. No stored data changes format, and a leftover `update.json` does no harm.

**After 1.1.0:**

- A bad release is marked as a prerelease, so other copies stop being offered it. Copies that took it need a release with a higher number.
- A copy whose updater does not work needs a download by hand, over the old one. The shelf and the history are kept.
- A leaked key needs a transition release, signed with the old key, that carries the new one. This is rehearsed in step 8.
- A lost key has no repair except a download by hand for everyone.

## Dependencies

- `client-id-setup` (step 5) also edits `lib.rs`, the commands and the bindings. Its open PRs go first.
- Step 7 needs PR 7. Step 8 needs PR 5 and the key. 1.1.0 needs all three steps.
- New crate: `tauri-plugin-updater`. Its licences must pass the notices check.

## Success Criteria

- [ ] Every failed-start box shows the download address, and it opens in the browser.
- [ ] A screen that never appears, or stops, ends in one native box, with no internet needed.
- [ ] A start with no internet is as fast as today, and says nothing about updates.
- [ ] Only a higher version is offered. "Not now" returns at the next start, and a skipped version does not.
- [ ] A file with a wrong or missing signature, or another version, is never run.
- [ ] With a side playing, an install is refused and the music goes on.
- [ ] With the needle up, the record is put back and the history written before the installer starts.
- [ ] If the installer does not launch, Elepé stays open and usable.
- [ ] A development copy never contacts the update address.
- [ ] CI proves that the signature carries the version, or the maintainer has chosen the fallback.
- [ ] In CI, one version over another keeps the marker file, the settings and the made-up login.
- [ ] No secret, address or error text reaches the log or the repository's CI output.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
