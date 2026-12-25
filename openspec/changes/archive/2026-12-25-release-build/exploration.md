# Exploration: release build (1.1, step 4)

Date: 2026-12-24. Scope: Windows CI, licences, uninstall rule.
Marks: **[V]** verified (file, line or URL). **[A]** assumption. **[U]** unknown, needs a test.

"Template" below means [`installer.nsi` at tag `tauri-cli-v2.12.1`](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi), the CLI version this repo locks **[V]** (`pnpm-lock.yaml:874`).

## Current state

- CI runs on Ubuntu only, in four jobs: crates, UI, change detection, Tauri shell **[V]** (`.github/workflows/ci.yml`).
- The bundle is NSIS only, per user, with no resources, hooks, licence file or language settings **[V]** (`src-tauri/tauri.conf.json:32-43`).
- No third-party notices are collected or shipped. The Unifont OFL text is in the repo but nothing imports it **[V]** (`ui/src/assets/fonts/unifont/OFL-1.1.txt`).
- The uninstaller already keeps data by default. The Spotify login survives it **[V]** (release-identity `archive-report.md:64`).

## 1. Windows CI

### Job

One new job, `windows`, gated by the existing `changes` output:

1. `runs-on: windows-2025` (a fixed label is safer than `windows-latest`), timeout about 40 minutes.
2. Checkout, Rust toolchain with clippy, `rust-cache` (save only from `main`).
3. pnpm, Node 24, `pnpm install --frozen-lockfile`, `pnpm -C ui build`.
4. `cargo clippy --workspace --all-targets --all-features --locked -- -D warnings`
5. `cargo test --workspace --all-features --locked`
6. A second job or a conditional step: `pnpm tauri build -- --locked`, then check that exactly one installer exists with the Cargo version in its name.

Keep the Ubuntu jobs. Some tests are `cfg(unix)` only (`crates/elepe-store/src/open/tests.rs:676`) **[V]**. Format, docs, UI checks and bindings do not need repeating on Windows.

### Windows-only tests it would run **[V]**

| File | Test |
|---|---|
| `crates/elepe-store/src/backup/tests.rs:213` | `an_unfinished_copy_held_for_a_moment_is_retried` |
| `crates/elepe-store/src/backup/tests.rs:462` | `a_finished_copy_that_cannot_be_read_does_not_stop_the_update` (partly Windows-only, lines 468-483) |
| `crates/elepe-store/src/open/tests.rs:127` | `a_file_another_program_holds_is_held` |
| `crates/elepe-store/src/open/tests.rs:756-820` (module at 715) | `a_file_another_program_keeps_is_held`, `a_file_held_for_a_moment_opens`, `a_read_only_file_is_no_permission_at_once`, `a_newer_database_that_can_only_be_read_is_newer` |
| `src-tauri/src/log/writer.rs:440` | `a_file_held_without_sharing_blocks_the_rotation_until_it_is_released` |
| `src-tauri/src/log/writer.rs:470` | `when_only_the_first_rename_works_the_next_try_goes_on` |
| `src-tauri/src/start.rs:549` | `the_plain_box_is_shown_once_and_only_when_the_other_cannot_be` |
| `src-tauri/src/start.rs:565` | `without_version_6_of_the_common_controls_there_are_no_links` |

Some other code branches with `cfg!(windows)` and runs on both systems: `log/mod.rs:116` and the IPC origin in `src-tauri/tests/*.rs`. CI also never lints the Windows-only production code today (`start.rs`, `log/mod.rs:85`, `build.rs` link flags).

### Cost, quota, checks

- Standard runners are free in public repositories **[V]** ([billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).
- Windows runner for public repos: 4 cores, 16 GB, 14 GB disk **[V]** ([runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)).
- Cache: 10 GB per repository **[V]**. A Windows debug cache of 1 to 2 GB is my guess **[A]**.
- Time: recent full runs on `main` took about 2.5 to 8 minutes **[V]** (Actions API). Windows: 15 to 25 minutes cold, 6 to 10 warm; the release bundle adds about 10 **[A]**.
- `main` has no branch protection and no required checks; the only ruleset is "Version tags" **[V]** (GitHub API).
- Path filter: add `rust-toolchain.toml`. It is missing today **[V]** (`ci.yml:83-92`). A job-level `if` reports "skipped", which works with required checks.

### NSIS build in every PR?

| Option | For | Against |
|---|---|---|
| Every PR | Breaks are found at once | About 10 more minutes each time |
| `main` and manual dispatch only | Fast PRs | A broken hook is found after merge |
| **`main`, dispatch and PRs that touch packaging** | Catches what matters | One more path filter |

Recommended: the third. Packaging means `tauri.conf.json`, the hook files, the workflow and the two lockfiles.

### What the runner lacks, and real services

- NSIS is not in the image list **[V]** ([image readme](https://raw.githubusercontent.com/actions/runner-images/main/images/windows/Windows2025-Readme.md)). The Tauri CLI downloads NSIS 3.11 and checks its hash **[V]** (release-identity `apply-progress.md:77`), so the bundle step needs the network.
- WebView2: the tests use Tauri's mock runtime and should not need it **[A]**.
- Credential store: not used by default. The only test on the real store is `#[ignore]` (`token_store.rs:334`) **[V]**; the other login tests use a fake.
- No default test opens real message boxes (`tests/start_box.rs:17` is ignored) **[V]**.
- Examples are compiled, not run. `side` has `test = true`, so only its unit tests run (`src-tauri/Cargo.toml:14`) **[V]**. The runner has no Client ID and no login, so nothing should reach Spotify **[A]**.

### Possible breaks **[U]**

- `aws-lc-sys` needs a C toolchain and may want NASM.
- The runner's temp folder can be a short 8.3 path, which can break path comparisons.
- Timing tests that hold files could be flaky with antivirus scanning.
- The runner is an administrator with UAC off **[V]**, so CI cannot prove "installs without a prompt".

### Line endings and bindings

- `.gitattributes` forces LF in the working tree (`* text=auto eol=lf`) **[V]**, so CRLF checkouts should not happen.
- The bindings check stays on Ubuntu. ts-rs output is the same on both **[A]**.

## 2. Licences

### What ships

| Thing | Licence | Notice needed |
|---|---|---|
| Rust crates in the Windows release build | Mostly MIT or Apache-2.0, plus those below | Yes |
| Rust standard library | MIT or Apache-2.0 | Yes; `cargo metadata` does not list it **[A]** |
| WebView2 loader, linked statically | BSD-3-Clause text from the Microsoft SDK | Yes |
| SQLite (bundled by `libsqlite3-sys`) | Public domain; the crate is MIT | Only the crate's **[A]** |
| Visual C++ runtime, linked statically | Microsoft redistributable terms | No **[A]** |
| npm: `react`, `react-dom`, `scheduler` | MIT | Yes |
| npm: `@tauri-apps/api` | MIT or Apache-2.0 | Yes |
| Font: Atkinson Hyperlegible | OFL-1.1, Braille Institute | Yes |
| Font: Geist Pixel Square | OFL-1.1, Vercel | Yes |
| Font: Unifont 18.0.01 | OFL-1.1 (dual) | Yes |
| Font: Plate Digits | Own, generated | No |
| Art and icons | Own | No |
| Sounds | None exist | No |
| Album covers | Loaded at run time, not shipped | No (Spotify rules are step 9) |
| NSIS stub, plugins, LZMA | zlib; LZMA under CPL with a linking exception | Not required as I read it; credit it anyway **[A]** |
| WebView2 bootstrapper | Not shipped: downloaded at install time **[V]** (template, WebView2 section) | No |

Evidence: the loader is `WebView2LoaderStatic.lib` (`webview2-com-sys` 0.39.1 `build.rs:43`; linking it statically on MSVC is **[A]**), and its terms are on [NuGet](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3595.46/License) **[V]**. Static VC runtime is Tauri's default **[V]** (`tauri-utils` 2.10.1 `config.rs:3923`). Font licences: `ui/src/assets/fonts/*/README.md` and the package `LICENSE` files **[V]**. [NSIS licence](https://nsis.sourceforge.io/License).

### The Rust list

I could not run `cargo metadata`. I searched licence fields in the local registry cache, which holds more than this project, and matched names against `Cargo.lock` (579 entries, all platforms, dev and build included).

Seen in the lock and not plain MIT or Apache **[V]**:
- ISC: `rustls-webpki`, `untrusted`, `libloading`, `aws-lc-rs`, `aws-lc-sys` (also BSD-3 and MIT), `ring` (with Apache-2.0).
- BSD-3-Clause: `subtle`, `alloc-no-stdlib`, `alloc-stdlib`, `brotli` (with MIT).
- Unicode-3.0: the ICU4X crates, `unicode-ident`.
- MPL-2.0: `option-ext` (through `dirs`, so it ships), `cssparser`, `selectors`, `dtoa-short` (through `tauri-utils`; whether they are in the binary or only build tools is **[U]**).
- Zlib: `zlib-rs`, `foldhash`.
- CDLA-Permissive-2.0: `webpki-root-certs`. `rustls-platform-verifier` uses it only for wasm and tests **[V]**, so it should not ship.

The real Windows list must come from the tool in PR 3.

### What each licence asks

- MIT, BSD, ISC: reproduce the copyright and licence text.
- Apache-2.0: include the text, and any NOTICE file. I found no `NOTICE` file in any crate of the local registry (one `NOTICES.md`, in `cfg_aliases`) **[V]**.
- MPL-2.0: say where the source of those files can be got ([FAQ Q8](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)) **[V]**. A link per crate is enough.
- Unicode-3.0: keep the copyright and permission notice **[A]**.
- OFL-1.1: copyright, licence notice and text ([FAQ 1.20](https://openfontlicense.org/ofl-faq/)) **[V]**. The vendored Unifont text has no copyright line **[V]**, so the notices must add it from the font itself **[U]**.
- Zlib: no notice required in binaries **[A]**.

### Tools

| Tool | Workspace and targets | Missing texts | CI | Note |
|---|---|---|---|---|
| [cargo-about](https://github.com/EmbarkStudios/cargo-about) | Yes; `targets`, ignore dev and build ([config](https://raw.githubusercontent.com/EmbarkStudios/cargo-about/main/docs/src/cli/generate/config.md)) **[V]** | `clarify` and built-in workarounds (`ring`, `rustls`) **[V]**; generic SPDX text otherwise **[A]** | Pin the version | Rust only. Fails on a licence not accepted |
| cargo-deny | Yes **[A]** | Not a generator | Good | A policy check, not a notices file |
| [cargo-bundle-licenses](https://lib.rs/crates/cargo-bundle-licenses) | Weak target control **[A]** | Filled by hand; `--check-previous` **[V]** | Good | More manual work |
| `pnpm licenses list --prod` | npm only | Uses package files **[A]** | Good | Would include `next`, a peer of `geist` that is locked but not shipped **[V]** |
| Own script | What we write | What we write | Good | One place, but we own the parsing |

Recommended: cargo-about for Rust, plus a small Node script that adds a fixed list of npm packages, fonts, the WebView2 loader and std, writes one file and has a `--check` mode like `tokens:check`. A test should fail if `ui/package.json` gains a runtime dependency that is not on the list. None of the Rust tools covers the fonts, npm or the loader.

### Where the file goes

- Ship `THIRD-PARTY-NOTICES.txt` and Elepé's `LICENSE` as `bundle.resources`. They land beside `elepe.exe` and the uninstaller removes them **[V]** (template resource loops). Yes, ship the MIT licence: it asks to be in all copies.
- **Commit the file and check it for staleness.** `tauri-build` copies resources during every cargo build (`tauri-build` 2.7.2 `lib.rs:758-763`) **[V]**, so a file generated only at bundle time would break `cargo test` and clippy **[A]**. For the same reason `--no-bundle` also places it beside the exe.
- How the listener finds it: in the program folder, and on the download page later. A Settings key that opens it would need visuals from the maintainer; leave it for step 9.
- No installer licence page. MIT needs no acceptance, and the template shows a page only when a licence file is set **[V]**. A user agreement, if wanted, belongs to step 9.
- SBOM: nothing asks for one.

## 3. Uninstall rule

### What the template does **[V]**

| Point | Behaviour |
|---|---|
| Box | "Delete the application data", on the confirm page |
| Default | Unticked (created, never checked) |
| Passive `/P` | Confirm page skipped, box never read, data kept |
| Silent `/S` | No pages, data kept |
| Update `/UPDATE` | Never deletes; also keeps shortcuts |
| Ticked | Removes `%APPDATA%\x8ar.elepe` and `%LOCALAPPDATA%\x8ar.elepe`, and `HKCU\Software\x8ar\Elepé` |
| Always (not update) | Program, resources, shortcuts, uninstall entry, any `Run` value |
| Login | Not touched in any case |
| Hooks | `NSIS_HOOK_PREINSTALL`, `POSTINSTALL`, `PREUNINSTALL`, `POSTUNINSTALL` |

The data folder holds the database, preferences, `backups`, `logs` and the WebView2 profile (`EBWebView`, with its cache) **[V]** (release-identity `design.md:154`, database-safety, local-log). One tick removes all of it.

### Running the installer again

- Same version: the default choice is "add or reinstall", and the old uninstaller does not run.
- Newer version run by hand: the default choice is **"uninstall before installing"**. It runs the old uninstaller with its pages, **so the box appears during an upgrade** **[V]** (template, `PageReinstall` and `PageLeaveReinstall`).
- With `/UPDATE` (the future updater) the old uninstaller is skipped.

### If Elepé is running

The template asks to close it, then forces it through the Windows Restart Manager; in passive mode it does not ask **[V]** (summary of `utils.nsh`). Elepé's normal goodbye (shuffle, repeat, pending history) is probably skipped **[U]**. Files held by WebView2 may be left behind **[U]**.

### Data outside the folder

- Credential Manager entry `spotify-refresh-token.elepe` **[V]** (`keyring` 3.6.3 `windows.rs:378`; release-identity `apply-progress.md:223`).
- `HKCU\Software\x8ar\Elepé` (install folder), kept when unticked.
- The `ELEPE_SPOTIFY_CLIENT_ID` user variable, which the listener set. Not Elepé's to remove.
- Development copy folder and login: never touched. The old `dev.elepe.app` folder exists only for the maintainer.

### Already done, and what must change

| Decision | State |
|---|---|
| Keep shelf and history | Done |
| Unticked box removes them | Done |
| Backups, logs, preferences go with the box | Done |
| Box also removes the login | **Missing** (roadmap says "still to decide") |
| Box says what it removes | Generic text today |

### Change

No custom template is needed. Set `bundle.windows.nsis.installerHooks` and, in `NSIS_HOOK_POSTUNINSTALL`, only when the box is ticked and not updating:

```nsis
${If} $DeleteAppDataCheckboxState = 1
${AndIf} $UpdateMode <> 1
  System::Call 'advapi32::CredDeleteW(w "spotify-refresh-token.elepe", i 1, i 0) i .r0'
${EndIf}
```

Use `POSTUNINSTALL`: `PREUNINSTALL` runs before the running-app check, where the listener can still cancel **[V]**. That the snippet compiles and deletes is **[U]**.

### Texts and languages

- English only by default; no language selector **[V]** ([config](https://v2.tauri.app/reference/config/)).
- Changing the box text needs `customLanguageFiles` with a full copy of [`English.nsh`](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-bundler/src/bundle/windows/nsis/languages/English.nsh) (27 strings) **[V]**. It must be rechecked on each CLI upgrade.
- The box is about 400 units wide, so the text must be one short line **[A]**. Suggested: "Also delete my shelf, history, settings and Spotify sign-in".
- Spanish installer texts belong with the languages part.

## 4. The release build

- **Profile:** there is no `[profile.release]`; Cargo defaults apply **[V]** (`Cargo.toml`). Keep them. Do not set `panic = "abort"` without checking the panic log and box.
- **WebView2:** default `downloadBootstrapper`, downloads only when missing **[V]** ([docs](https://v2.tauri.app/distribute/windows-installer/)). Windows 11 includes the runtime **[A]**. Keep it.
- **Toolchain:** `rust-toolchain.toml` says `channel = "stable"`, which is not pinned **[V]**, although `README.md:111` calls it pinned. Pin an exact version.
- **Reproducible enough:** both lockfiles are committed, pnpm is pinned (`package.json:16`); add `--locked` for cargo. Node is pinned by major only. Bit-for-bit builds are not a goal.
- **Versions:** one source is already tested (app-identity spec). Tag against Cargo belongs to step 8.
- **Paths in the binary:** release builds can carry build-machine paths, which include the user name **[A]**. Publish only CI builds, as the roadmap already says.
- **Minimum Windows:** Rust needs Windows 10 ([announcement](https://blog.rust-lang.org/2024/02/26/Windows-7/)) **[V]**. The template checks no version. Windows 10 and Arm are untested **[U]**.
- **File name:** GitHub renames assets with special or non-alphanumeric characters **[V]** ([docs](https://docs.github.com/en/rest/releases/assets)). The official [`tauri-action`](https://raw.githubusercontent.com/tauri-apps/tauri-action/dev/src/utils.ts) models this as replacing them with a dot **[V]**, so expect `Elep._1.1.0_x64-setup.exe` **[A]**. This is cosmetic: the installed app depends on the update address, not on the file name. Settle it in step 8.

### One-way doors

This step adds almost none. Identifier, name, publisher, scope, data folder and login name are already fixed. WebView2 mode, texts, hooks and runtime linking can change in any later release. The one thing with a long life: a copy that is never updated keeps the 1.1.0 uninstaller.

## 5. Testing without touching real data

**Warning:** every installed release build uses the real login `elepe`, even with a scratch identifier or product name (`identity.rs:41-44`) **[V]**. The hook also names that entry directly. Never test the ticked box in the maintainer's Windows account.

| Piece | How |
|---|---|
| Hook rules | Rust config test: hooks are set, the target name matches the login constants, both conditions are present (test first) |
| Hook compiles | The bundle job in CI |
| Silent install and uninstall | CI runner: plant a dummy `spotify-refresh-token.elepe` and a marker file, run `/S`, check both survive |
| Ticked box, upgrade path, running app | By hand in a second local Windows account or Windows Sandbox (USER task). Sandbox may lack WebView2 **[U]** |
| Notices | `--check` in CI; a test for the npm and font list; check the file is in the installed folder |
| Windows CI | A draft PR; nothing local |

## 6. Plan

### Affected files

- `.github/workflows/ci.yml`: Windows job, bundle step, notices check, filter.
- `rust-toolchain.toml`: exact version.
- `src-tauri/tauri.conf.json`: resources, hooks, language file.
- `src-tauri/windows/` (new): `hooks.nsh`, `English.nsh`.
- `src-tauri/src/config_tests.rs`: new guards.
- `about.toml`, a template, a notices script and its tests, vendored licence texts, `THIRD-PARTY-NOTICES.txt` (generated).
- `docs/development.md` (box text at line 181, notices, CI), `docs/roadmap.md` (login decision), `README.md`, `.gitattributes` if needed.

### Forecast and split (limit 800 per PR)

| PR | Content | Authored lines |
|---|---|---|
| 1 | Windows CI, pinned toolchain, any fixes it finds | 80-200 |
| 2 | Uninstall hook, box text, tests, docs, bundle job | 150-220 |
| 3 | Notices tool, resources, staleness check | 450-700 |

Total about 700 to 1,100, well above the earlier 250 to 350. PR 3 is the risk; vendored third-party texts make up much of it. Order 1, 2, 3, because CI then checks the other two.

### Risks

- Windows CI may show real failures of unknown size.
- A wrong or missing notice is a legal gap that no test catches by itself.
- The upgrade path shows the delete box.
- The custom language file can fall behind the CLI.
- cargo-about output may differ between machines **[U]**, which would make the staleness check noisy.

### Decisions for the maintainer

1. **Does the box remove the Spotify login?** Recommended: yes. "Delete my data" that keeps a sign-in token would surprise people.
2. **Box text.** Recommended: replace it with a line that names what goes, since it now removes the login too.
3. **Where the notices live.** Recommended: beside the exe, committed and checked, with no interface change now.
4. **Licence tool.** Recommended: cargo-about plus a small script.
5. **Installer licence page.** Recommended: none.
6. **When to build the installer in CI.** Recommended: on `main`, on demand, and on PRs that touch packaging.
7. **Pin the Rust version.** Recommended: yes, and raise it on purpose.
8. **Require checks on `main`.** Recommended: yes, a ruleset now that others will run these builds.
9. **Supported Windows.** Recommended: state Windows 11, say Windows 10 is untested, block nothing.
10. **Installer file name.** Recommended: decide in step 8, most likely an ASCII `Elepe_...` asset name with `Elepé` everywhere else.
11. **Where to test the ticked box.** Recommended: a second local Windows account, so the real shelf and login are out of reach.

### Still unknown

- Whether the whole test suite passes on a Windows runner, and how long it takes.
- The exact Rust list that ships, including whether the MPL crates from `tauri-utils` are in it.
- The Unifont copyright line.
- How the hook behaves in practice, and what is left behind when Elepé is running.
- The exact asset name GitHub gives.

### Ready for proposal

Yes. Decisions 1, 2, 6 and 8 should be taken first; the others can follow the recommendation unless the maintainer objects.
