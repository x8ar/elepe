# Exploration: the update engine (1.1, step 6)

Date: 2026-12-25. Marks: **[V]** verified in this repository or on a cited page (web pages were read through a summarizing fetch tool, so recheck exact wording before quoting it). **[A]** assumed or inferred, needs a test.

## 0. Short version

1. The updater does not need to run before the database. A link to the releases page in every failed-start box rescues a copy that cannot open, with no network at start.
2. What 1.1.0 trusts is fixed for that copy: the public key, the address and the identity.
3. In update mode the installer does not run the old uninstaller, so our delete hooks do not run **[V]**.
4. The earlier estimate of 450 to 600 lines is too low. Expect about 1,200 to 1,900 in four PRs **[A]**.

## 1. How the Tauri updater works today (NSIS)

Plugin `tauri-plugin-updater` 2.14.1. This repo uses CLI 2.12.1 (`package.json:15`) **[V]**.

| Topic | Behaviour |
|---|---|
| Manifest | Static JSON: `version`, `platforms.<target>.url`, `platforms.<target>.signature` (the content of the `.sig` file). `notes` and `pub_date` are optional. The whole file is validated before the version is compared **[V]** |
| Target key | `windows-x86_64-nsis`, then `windows-x86_64` **[V]** |
| Signature | Mandatory, cannot be turned off **[V]**. Checked over the downloaded bytes, so `check()` does not verify it; `download()` does **[V]** |
| Signed version | `requireSignedVersion` (default false) rejects a signature that carries no version. A carried version that differs from the manifest is always rejected. The manifest itself is not signed **[V]**. A third party lists a downgrade flaw before 2.12.0 (CVE-2026-95625), not confirmed against a Tauri advisory **[A]** |
| Config | `plugins.updater.pubkey` (key content, not a path), `endpoints`, `windows.installMode`; `bundle.createUpdaterArtifacts` **[V]** |
| Install modes | `passive` (default, progress window, `/P`), `basicUi`, `quiet` (`/S`) **[V]** |
| Running app | Writes the installer to a temp folder, runs `on_before_exit`, calls `ShellExecuteW`. If the launch fails it returns an error and the app keeps running; if it works, `process::exit(0)` **[V]** |
| Installer arguments | Mode flag, `/UPDATE`, restart flags and `/ARGS` **[V]** |
| Wrong signature | The download ends in an error and nothing is run **[V]**. A missing `signature` field makes the manifest invalid **[V]** |
| Version rule | Offered only when the release is greater than the current version (semver). Downgrades need `allowDowngrades` or a custom comparator **[V]** |
| Several endpoints | The next is tried on a non-2xx answer or a network error. A body that is not JSON ends the check at once. 204 means no update **[V]** |
| Time limits | None by default, for check or download. A download timeout covers the whole transfer **[V]** |
| Proxy | System proxy feature on by default; a proxy or `no_proxy` can be set **[V]**. PAC script support is unknown **[A]** |
| TLS | HTTPS enforced in release builds; http only warns in debug builds **[V]** |
| Progress | A callback gets the chunk length and the total length when the server sends it **[V]** |
| Where the file is | Downloaded into memory. It is written to `%TEMP%` only at install and is not removed after a successful exit **[V, the leftover is A]** |
| Asking first | Supported: `check()`, `download()` and `install()` are separate calls **[V]** |

Sources: [plugin docs](https://v2.tauri.app/plugin/updater/), [updater.rs](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs), [config.rs](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/config.rs), [changelog](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/CHANGELOG.md).

The CLI writes `version:` into the signature only when a version is passed to the signer ([source](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-cli/src/helpers/updater_signature.rs)) **[V]**. That `tauri build` passes it is **[A]**. It must be proven before `requireSignedVersion` ships, or every update is refused.

## 2. Must Elepé check before it opens the database?

### The start today **[V]**

1. `start::watch_panics` (`src-tauri/src/lib.rs:216`).
2. Plugins: single instance, log, opener (`lib.rs:221-226`).
3. In `setup`: data folder (`:230`), window, still hidden (`:237`), `storage::open` (`:241`), which can end in `start::fail`.
4. Then Spotify and the poller (`:246-259`), preferences (`:273-275`), `window_shown` (`:277`), after which no box appears.
5. `start::fail` shows one box with an OK button and exits (`start.rs:322-326`). Only the "newer database" box has the releases link (`start.rs:83-87`, `:173`), and a test fixes that (`start.rs:620-634`).

### What can close a copy

Database newer, locked, held, damaged, no permission, disk full, copy failed, update failed, other (`start.rs:81-113`); no data folder, no WebView2, window failure, panic.

### Where a check could go

| Place | Needs | Cost with no internet |
|---|---|---|
| A. Before `storage::open` on every start | App handle (exists in `setup`), an async runtime blocked on the main thread, a timeout, a native prompt with buttons and progress, and a second update UI | Every start waits for the network failure. Offline usually fails fast, but a captive portal or a dead route waits the full timeout **[A]** |
| B. Only on the failure path, inside the box | A button and progress in the Win32 dialog (`start/dialog.rs`), download code that works while the start is failing, an app handle (missing when the build itself fails) | None on healthy starts |
| C. No check: a releases link in every box | One text change and its spec | None |
| Background check after `window_shown` | A spawned Rust task | None visible |

**Answer: no.** Use the background check plus C. A manual download and install over the old copy keeps the data (`English.nsh:15`) **[V]**. C does not depend on the updater working, which matters because the updater may be the broken part.

C does not cover a copy that starts but shows a broken or blank screen, or panics after the window shows. The listener then needs the download page from the README. B can be added in a later version, but only protects copies that already took it.

## 3. The signing key (no key was created)

- **Made** by the maintainer with `pnpm tauri signer generate -w <path outside the repo>`, with a password **[V]** ([docs](https://v2.tauri.app/plugin/updater/#signing-updates)).
- **Lives** in two offline copies, the password stored apart, plus a GitHub environment secret with required approval, read only by the release job as `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. `.env` files are not read **[V]**.
- **Embedded** as the content of the `.pub` file in `tauri.conf.json`.
- **Lost** (or password lost): no installed copy accepts another update **[V]**. Recovery is asking listeners to download and install by hand.
- **Leaked:** alone it is not enough; the attacker also needs to control what the address serves (the GitHub account). Both together run code on every machine.
- **Rotation:** no official procedure. A transition version embeds the new public key and is signed with the old one **[A, rehearse it]**. A copy that skips it is stranded if `latest.json` moves on. Fix: after a rotation, new builds use a new manifest name, and every later release still carries the old `latest.json` pointing at the transition version.
- **Key mismatch:** the signer does not compare the private key with the embedded public key **[V]**. Whether the bundler does is unknown **[A]**. Step 8 must verify each signature against the committed public key before publishing.

### One way door: what 1.1.0 copies trust

These can only be changed by an update the copy successfully accepts, so a mistake in any of them cannot be repaired remotely:

1. The public key.
2. The endpoint: `https://github.com/x8ar/elepe/releases/latest/download/latest.json`, including owner, repository and file name.
3. The manifest format (Tauri static JSON) and the target key.
4. The signature format, and with `requireSignedVersion`, a version in every future signature.
5. The version rule: semver, only higher.
6. The update code itself: if 1.1.0 cannot check, download or launch, it never updates.

Fixed for other reasons: identifier `x8ar.elepe`, per user NSIS, the data folder, the login entry name, the product name.

## 4. The manifest address

| Address | Verdict |
|---|---|
| `releases/latest/download/latest.json` | Recommended. No API, no token. "Latest" excludes drafts and prereleases **[V]** ([API](https://docs.github.com/en/rest/releases/releases), [links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)) |
| A fixed tag such as `releases/download/stable/latest.json` | Full control, but the asset is replaced on each release, which immutable releases forbid |
| GitHub REST API | Rate limited, another format, needs custom code |
| Raw file in the repository | Not "Releases alone" |

- **A release without `latest.json`** that becomes latest makes every check fail. Rule for step 8: every non-prerelease release carries it.
- **Latest is ordered by commit date** and can be set by hand with `make_latest` **[V]**.
- **Renamed files:** GitHub renames assets with special characters ([docs](https://docs.github.com/en/rest/releases/assets)). What it does with `é` is unconfirmed **[A]**. Upload the installer under an ASCII name (`Elepe_1.1.0_x64-setup.exe`) and write that URL in the manifest. The signature covers the bytes, so this is safe **[A, test]**. Not a one way door.
- **Limits:** under 2 GiB per file, no stated bandwidth limit **[V]** ([about releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)). Web download limits are not documented **[A]**.
- **Outage:** the check fails quietly and is tried later.
- **Privacy:** GitHub receives the IP address, date and time, and browser or device data ([privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)) **[V]**. The default user agent names the updater and its version **[V]**. Elepé's own version is not sent unless `{{current_version}}` is in the address. No identifier is needed. The privacy page (step 9) must say this.
- **Broken release:** mark it prerelease or delete it, so "latest" falls back. That protects only copies that have not updated. The others need a higher number.
- **Immutable releases** (recommended for step 8): assets and tag cannot change; the release can still be deleted, the prerelease or latest flag changed, and notes edited. A deleted release's tag name cannot be reused **[V]** ([docs](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)). Publish as draft with all assets first.
- **Beta:** publish as prerelease; the maintainer's copy gets a local override pointing at that tag's `latest.json`; promote by clearing the flag. Same file, no fixed beta address.

## 5. When to look, and what is remembered

- **Look:** shortly after the window shows, then when 24 hours of wall clock time have passed while open (survives sleep), and by hand in Settings (step 7).
- **Timeouts:** about 15 s for the check, a generous one (about 10 min) for the download **[A]**.
- **Failures:** silent for automatic checks, shown for a manual one. Log fixed codes only, never URLs or error text.
- **Remember** in a small `update.json` using `JsonFile` (`json_file.rs`, which preserves unknown keys **[V]**): last check and skipped version. Not in the database, so it does not depend on a schema.
- **"Not now":** kept in memory, asked again at the next start. **"Skip this version":** that number only; a manual check still shows it.
- **Side playing:** checking and downloading are fine. Install is refused by the driver, in the same step that would eject, so a needle drop cannot slip between. A paused record is put back first. `process::exit` skips `RunEvent::Exit` (`lib.rs:309-326`), so call `put_back_for_exit` and `flush_within` before `install`, not only in the hook. If the launch then fails, the app is still open and must remain usable.
- **Already updating:** one state in Rust; a second request is refused. A second launch only focuses the first copy (`instance.rs:49-54`).
- **Launch during the installer:** passive mode force closes a running copy **[V]**, **[A]** for the narrow window after that check.
- **Two Windows sessions:** another user has their own install. The same user in two sessions may get two copies, depending on how the single instance lock is scoped **[A]**; the installer would try to close both or abort.
- **Development copy:** never checks. Decide by `Identity::Development` (`identity.rs:28-38`), do not register the plugin there, and guard it with a test.
- **Webview:** use our own IPC commands and grant no `updater:*` permission (`capabilities/default.json`). The CSP stays as it is because Rust does the traffic.

## 6. The updater and our NSIS setup

- **Old uninstaller:** not run in update mode **[V]** ([installer.nsi 2.12.1](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi)). Files are overwritten in place.
- **Delete box:** not reached. Our hooks also require `$UpdateMode <> 1` (`hooks.nsh:8-10, 21-22`) **[V]**. A manual reinstall may run the uninstaller, where the box and confirmation apply.
- **Data:** shelf, history, preferences and login are not touched **[V by the template, prove it in CI]**.
- **Desktop shortcut:** not created in update mode, so a deleted one does not come back **[V]**.
- **Running app:** passive and silent modes close it through Restart Manager without asking **[V]** ([utils.nsh](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-bundler/src/bundle/windows/nsis/utils.nsh)).
- **Bug 16809** (open, updated 2026-12-25): in silent update mode, if closing fails the installer aborts and the app stays closed; the reporter sees 1 to 2 % ([issue](https://github.com/tauri-apps/tauri/issues/16809)) **[V]**. Passive uses the same close step but should show an error box instead of failing silently **[A, inferred from the macro]**. The old version stays installed.
- **SmartScreen:** a file written by the app should carry no downloaded-from-internet mark, so no prompt is expected **[A]**. Smart App Control may block the unsigned installer or, worse, the installed program **[A]** ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview)).
- **Antivirus:** a blocked launch returns an error and the app stays open **[V for the error path]**. A quarantine after install needs a manual reinstall **[A]**.
- **Disk full:** memory download, then the temp write fails with the app still running. Full during file copy can leave a broken program **[A]**.
- **Power cut:** NSIS is not atomic and does not restore the old copy **[A]**. Recovery is the installer from the releases page; the data folder is separate. A schema change after the update is already protected by the checked copy (`backup.rs:38-74`) **[V]**.

## 7. Testing without the maintainer's machine

| What | How |
|---|---|
| Offer, skip, not now, daily clock, refusal while playing | Unit tests in `elepe-core` and the shell with a fake source and clock |
| Manifest, timeouts, 404, bad JSON, wrong or missing signature, version mismatch | `wiremock` (already a dev dependency) in a debug build, where http is allowed, with a throwaway key made only for tests |
| Never in development | A test on the identity |
| Config | `config_tests.rs`: endpoint, pubkey present, `requireSignedVersion`, passive, no dangerous flags |
| Install over an old version | Extend `check-installer.ps1` in the CI installer job (`ci.yml:211-245`): install A, plant a shortcut state, preferences and a made-up login, run B with `/P /R /UPDATE`, check all of them. B gets its version through a build-time `--config` |
| Real chain with a real release | Step 8: a scratch repository and a test key, in a virtual machine or Windows Sandbox |
| SmartScreen, Smart App Control, antivirus, proxy | By hand (USER) on a clean virtual machine. A second Windows account isolates the files and login but not machine-wide protection |

`createUpdaterArtifacts` in the main config would make builds need the private key **[A]**. Put it in a release-only overlay so CI and local builds keep working. The CI installer is still never uploaded (`release-build/spec.md:46`).

## 8. What must be in 1.1.0

1. The real public key, the final address, `requireSignedVersion`, a current plugin version.
2. A working chain (check, download, verify, launch, restart), proven from one build to the next before release.
3. A way to tell the listener and let them choose (part of step 7).
4. A releases-page link that needs no updater: in every failed-start box and in Settings, and offered whenever an update fails.
5. Timeouts, so a check or download cannot hang forever.
6. The safety rules: never during a side, never in development, no downgrade.

The rest (skip, daily timer, texts, beta override) can arrive later.

## 9. Approaches

| Approach | Pros | Cons | Effort |
|---|---|---|---|
| 1. Official plugin, Rust only, background check, link in every box | No network wait, one update UI, small surface, rescue independent of the updater | A broken version needs a manual download | Medium |
| 2. As 1, plus install from inside the failure box | Failed starts repair themselves | Native buttons and progress, a second path that is rarely exercised | High |
| 3. Check before the database on every start | Updates even a copy that cannot open | Cost on every start, blocks the main thread, a second UI, conflicts with a quiet open | High |
| 4. Own updater or JavaScript plugin | Control, or less Rust | Own one is security code we would have to get right; the JS one gives the webview update permissions and splits the rules | High / Low |

## 10. Recommendation

**Approach 1.** A port in `elepe-core` for the update source, the rules (what to offer, what to remember) as pure code, the plugin as an adapter in the shell. Check in the background; one choice downloads, installs in passive mode and restarts; refused while a side plays; never in development; `requireSignedVersion` on; releases link everywhere a listener can get stuck.

## 11. Scope and PR split (each under 800 authored lines, estimates **[A]**)

| PR | Content | Lines | Needs |
|---|---|---|---|
| 1 | Releases link in every failed-start box, spec and tests | 100-200 | Text approval |
| 2 | Port and rules: offer, skip, not now, daily clock, refuse while playing; `update.json` | 300-450 | nothing |
| 3 | Plugin adapter, config, development guard, log codes, IPC commands and bindings, `wiremock` tests | 500-750 | USER: public key |
| 4 | Install step (put back, flush, launch, failure), release config overlay, update-over-old check in CI, regenerated notices | 350-550 | 3 |

The total of about 1,250 to 1,950 passes the review budget, so chaining must be agreed (`ask-on-risk`). New dependencies may need licence entries in `about.toml` **[A]**. PR 1 changes `app-launch`; `release-build` may need a delta.

## 12. What belongs to steps 7 and 8

- **Step 7:** the notice, the buttons, progress, the Settings key and installed version, "what changed" per language, all words and art approval.
- **Step 8:** the release workflow, secrets and environment, asset renaming, `latest.json`, signature verification against the committed key, tag and version check, draft then publish, immutable releases, beta promotion, rehearsals (real update, key change, bug 16809, Smart App Control, `é`).

## 13. Risks

- Key loss or a wrong embedded key: every copy is stranded.
- `requireSignedVersion` with a build that signs without a version: every update is refused.
- Smart App Control blocks the unsigned new program after a successful install.
- A broken screen after start leaves no way to press "update".
- A failed installer can leave the app closed or half written, with no automatic return to the old one.
- Engine and display are separate steps, so 1.1.0 must not ship with only one of them.

## 14. Decisions for the maintainer (recommended option first)

1. **A copy that cannot start: how does it get fixed?** (a) Every error box links to the download page. (b) Also update from inside the box. (c) Check before every start.
2. **Does Elepé look by itself?** (a) Yes, at start and once a day, and only tells you. (b) Only when you ask.
3. **When you say yes, what happens?** (a) Download, install and restart at once, never while a side plays. (b) Download now, install when you close.
4. **Should Elepé refuse a download whose signed version does not match?** (a) Yes, strict from the first installer, proven in rehearsal first. (b) No.
5. **A spare signing key?** (a) No: one key, two offline copies, and the download page as the escape. (b) Yes, a second key kept apart, with extra code.
6. **Which choices do you get about a new version?** (a) Update, not now, skip this version. (b) Update or not now.
7. **The words in the error boxes:** (a) Add one short download line to all of them, for your approval. (b) Keep the link only for the "newer version" case.

### Ready for Proposal
Yes, once decisions 1 to 4 are taken. No key is needed for the proposal or for PRs 1 and 2.
