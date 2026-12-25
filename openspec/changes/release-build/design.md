# Design: A Windows build ready for other people (release-build)

Marks: **[V]** read in this repository, in the source of the locked packages, in the locked Tauri CLI 2.12.1 (its installer template is readable inside the binary), or in the installer script that CLI generated for 1.0.0 ("the generated script"). **[E]** taken from [`exploration.md`](exploration.md), not checked again. **[A]** assumption, estimate or memory. **[U]** unknown, needs a test. Nothing was built, installed or run for this design.

## Corrections to the proposal

| Proposal | What the source shows | Effect |
|---|---|---|
| Two settings are enough: `installerHooks` and `customLanguageFiles` | A custom language file only counts for a language in `languages` [V: `tauri-utils` 2.10.1 `config.rs:891`] | Three settings. `languages: ["English"]` is today's default, so no selector appears |
| Compare our text names with the ones in the generated script | A custom file replaces the CLI's one, so the generated `English.nsh` would be ours | Compare with the `$(name)` references in `installer.nsi` and `utils.nsh`. Today that set and the 27 names are equal [V] |
| `cargo-about` leaves our crates out | It skips private crates by `publish = false` [A], and none of our four manifests has it [V] | Our script leaves them out by name |
| A `cargo-about` template | It can write JSON [A], and our script renders everything | No template (fallback in decision 9) |
| "Rust's own notices" are one text to include | `COPYRIGHT-library.html` has 29,357 lines and 141 crates when read for this design (231 with Rust 1.101.0), most of them full copies of the same licence [V] | Every entry is kept, each different text is printed once |
| Only the upgrade text changes | The downgrade text also recommends uninstalling first [V] | It changes too, as the spec now says |
| Nothing is said about a store that refuses to delete the login | The box would promise something that did not happen | A short message (decision 5). **Its words need USER approval** |

**Specs.** No conflict found. The case of a login that Windows refuses to delete was added to the uninstall spec after this design.

## Technical Approach

Three layers, each proving what the one before cannot:

1. **Rust config tests** read the settings, `hooks.nsh`, `English.nsh` and the workflow as text. They run on every machine and touch nothing.
2. **One PowerShell script**, only on a CI runner, checks the installer that was really built, installs and uninstalls it, and runs our hook code in a small test program.
3. **A person** checks what must be seen: the box, the question and the upgrade by hand.

Notices are one committed text file, written by a Node script in the style of `build-tokens.mjs`. No app code, core, IPC, database or UI changes.

## Architecture Decisions

### 1. The exact Rust version

`rust-toolchain.toml` gets `channel = "X.Y.Z"`. Components and profile stay.

**How X.Y.Z is chosen:** on the day PR 1 is written, the version under `[pkg.rust]` in `https://static.rust-lang.org/dist/channel-rust-stable.toml`. If that version needs code changes beyond small lint fixes, use `1.99.0`, the version the code passes with today (installed locally, 2026-09-28 [V]), and raise it later in its own PR. It must be at least the workspace `rust-version`, 1.95.

**In CI**, `dtolnay/rust-toolchain@stable` goes away. Each job runs:

```yaml
      - name: Rust, as rust-toolchain.toml says
        run: rustup toolchain install
```

With no name, rustup installs the version and components of the file [A: rustup 1.28 or later]. Fallback: `rustup show`, which installs it in older versions.

| Alternative | Why not |
|---|---|
| `dtolnay/rust-toolchain@master` with `toolchain: X.Y.Z` | The version is written twice, and the spec forbids a workflow that asks for another |
| Keep `@stable` and let cargo fetch the pinned one | Downloads two compilers, and the caches are keyed on the wrong one |

### 2. The Windows job

```yaml
  windows:
    name: Windows (clippy, test)
    needs: changes
    if: needs.changes.outputs.shell == 'true'
    runs-on: windows-2025
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v4
      - name: Rust, as rust-toolchain.toml says
        run: rustup toolchain install
      - uses: Swatinem/rust-cache@v2
        with:
          shared-key: windows
          save-if: ${{ github.ref == 'refs/heads/main' }}
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      # tauri::generate_context! embeds the built frontend.
      - run: pnpm -C ui build
      - run: cargo clippy --workspace --all-targets --all-features --locked -- -D warnings
      - run: cargo test --workspace --all-features --locked
```

- The Ubuntu jobs keep their commands. The bindings check stays there only.
- The `shell` filter gains `rust-toolchain.toml` in PR 1, `about.toml`, `LICENSE` and `THIRD-PARTY-NOTICES.txt` in PR 3, and `clippy.toml` after the verify report.
- **Concurrency:** only a newer push to a pull request cancels a run. Every other run, a push to `main` or one started by hand, has a group of its own (`github.run_id`), so it is neither cancelled nor replaced while it waits. The path filter of a push only sees that push.
- **Actions:** the file uses major tags, and this change adds no new action, so that stays. The release workflow of step 8 will hold the signing key and should pin by commit.
- **Permissions:** `contents: read` at the top is enough for every new job. No secret is used.

### 3. The installer job

`on:` gains `workflow_dispatch:`. The `changes` job gains the output `packaging`:

```yaml
            packaging:
              - 'src-tauri/tauri*.conf.json'
              - 'src-tauri/windows/**'
              - 'src-tauri/icons/**'
              - 'src-tauri/build.rs'
              - 'Cargo.toml'
              - 'Cargo.lock'
              - 'pnpm-lock.yaml'
              - 'rust-toolchain.toml'
              - '.github/workflows/ci.yml'
              # PR 3:
              - 'LICENSE'
              - 'THIRD-PARTY-NOTICES.txt'
```

```yaml
  installer:
    name: Installer (build, install, uninstall)
    needs: changes
    if: github.event_name != 'pull_request' || needs.changes.outputs.packaging == 'true'
    runs-on: windows-2025
    timeout-minutes: 45
    steps:
      # checkout, Rust, rust-cache with shared-key: installer, pnpm, Node and
      # pnpm install, as in the `windows` job.
      - name: Build the installer
        # bash: pnpm's PowerShell shim can swallow the `--`.
        shell: bash
        run: |
          rm -rf target/release/bundle
          pnpm tauri build --ci -- --locked
      - name: The installer check refuses to run anywhere else
        run: |
          $env:GITHUB_ACTIONS = ''
          ./src-tauri/windows/check-installer.ps1
          if ($LASTEXITCODE -ne 3) { exit 1 }
          exit 0
      - name: Install, uninstall and the deletion step
        run: ./src-tauri/windows/check-installer.ps1
```

The build step runs `beforeBuildCommand`, so the UI needs no step of its own. There is no upload step, and a config test keeps it so. A manual run shares the concurrency group of its branch, so it cancels a run already going there. That is accepted.

| Alternative | Why not |
|---|---|
| Build it inside the `windows` job | A debug and a release tree in one cache, and every PR pays for both |
| Hand the installer to a second job | That uploads an artifact, which the spec forbids |

### 4. `hooks.nsh`: the question

The CLI includes the hook file right after `LogicLib` and before any variable or `PRODUCTNAME` exists [V: template and generated script lines 28 to 33]. That is fine: a macro body is only read where it is inserted, and by then all of them are defined.

```nsis
; Read by the installer that Tauri generates. ASCII only: makensis would read
; any other letter in the machine's own code page. The name of the app comes
; from ${PRODUCTNAME}.

; The answer when nobody can be asked. Only hooks-test.nsi sets another one.
!define /ifndef ELEPE_SILENT_ANSWER IDNO

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
      "Delete your shelf, listening history, settings and Spotify login from this computer?$\r$\n$\r$\nThis cannot be undone. Your library in Spotify does not change.$\r$\n$\r$\nChoose No to uninstall ${PRODUCTNAME} and keep them." \
      /SD ${ELEPE_SILENT_ANSWER} IDYES elepe_delete_confirmed
    ; No: untick the box, so that the template itself keeps everything.
    StrCpy $DeleteAppDataCheckboxState 0
    elepe_delete_confirmed:
  ${EndIf}
!macroend
```

**Where it sits** [V, generated script]:

```
confirm page (box) -> un.ConfirmLeave reads the box
Section Uninstall
  PREUNINSTALL        our question; No sets the variable to 0
  app running?        Cancel, or it cannot be closed: Abort, nothing was touched
  program, shortcuts, registry
  data, only if box = 1 and not an update
  POSTUNINSTALL       our login deletion
```

- The page has already written the variable and nothing writes it again, so our 0 stands.
- An Abort in the running-app check ends the section before the data and before our second hook. This matches the spec: Yes, then a refused close, keeps everything.
- `MB_DEFBUTTON2` puts the focus on No. A Yes/No box has no close button and Escape does nothing, so the only way to Yes is to choose it.
- `/SD` only acts in a silent run. There the box can never be ticked, so it is a second lock.
- **Update mode:** `/UPDATE` without `/P` still shows the page, so the box can be ticked. The second condition covers that case, as the spec asks.
- **Passive mode:** the page is skipped, so the variable stays empty, and `"" = 1` is false in `LogicLib`.

| Alternative | Why not |
|---|---|
| Ask when leaving the page | Needs a custom template |
| Ask after the running-app check | No hook there, and the program would be closed before the listener decides |
| MessageBox and then Abort on No | The spec says No still uninstalls |

### 5. `hooks.nsh`: the login

```nsis
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ; The released app's entry, a generic credential (1).
    System::Call 'advapi32::CredDeleteW(w "spotify-refresh-token.elepe", i 1, i 0) i .r0 ?e'
    Pop $1
    ; 1168: there was no login. That is fine.
    ${If} $0 = 0
    ${AndIf} $1 <> 1168
      MessageBox MB_OK|MB_ICONEXCLAMATION \
        "${PRODUCTNAME} was uninstalled, but Windows did not let it delete your Spotify login.$\r$\n$\r$\nTo delete it yourself, open Credential Manager in Windows and remove spotify-refresh-token.elepe." \
        /SD IDOK
    ${EndIf}
  ${EndIf}
!macroend
```

- `keyring` 3.6.3 names the entry `{user}.{service}`, calls `CredDeleteW` with the generic type and flags 0, and treats "not found" as "no entry" [V: `windows.rs:161-163`, `378`]. Ours is the same call.
- **If Windows refuses:** the program and the data are already gone, so stopping would help nobody. The uninstall ends normally and the box says what is left and how to remove it. This is rare, but the 1.1.0 uninstaller cannot be corrected later, and a login left in silence breaks the words on the box.
- Nothing after this hook reads `$0` or `$1` [V].
- **Files left behind:** the login goes anyway, as the spec says. If the manual test with Elepé open leaves files, one more commit goes in before 1.1.0. It adds this at the start of the block: up to five more tries of `RMDir /r "$LOCALAPPDATA\${BUNDLEID}"`, one second apart, and then a box that names `%LOCALAPPDATA%\x8ar.elepe`. If nothing is left, nothing is added.

| Alternative | Why not |
|---|---|
| Say nothing on a refusal | See above |
| A line in the details list | The list is closed by default, so nobody reads it |
| `cmdkey /delete` | Another process, and its answers are translated |

### 6. `English.nsh` and the texts

A **full copy** of the CLI's 27 strings with three changed. A partial file is not possible: it replaces the CLI's file, and a missing name would only be a makensis warning and an empty text on screen [A].

| Name | Text in the file |
|---|---|
| `deleteAppData` | `Also delete my shelf, history, settings and Spotify login` |
| `olderOrUnknownVersionInstalled` | `An $R4 version of ${PRODUCTNAME} is installed. You do not need to uninstall it first. Either way, your shelf and history are kept unless you ask to delete them.` |
| `newerVersionInstalled` | `A newer version of ${PRODUCTNAME} is installed. This older one may not be able to open your shelf. You do not need to uninstall first. Either way, your shelf and history are kept unless you ask to delete them.` |

- **Encoding:** ASCII only, so with or without a byte order mark it reads the same. The accent comes from `${PRODUCTNAME}`, which the generated script defines before it includes this file [V: lines 36 and 466]. This is why no file of ours needs the letter.
- **`$R4`** is read when the text is used, after the page has set it to "older" or "unknown" [V: lines 220 to 238]. `{{product_name}}` is replaced by the installer at run time [V: `utils.nsh:28`], so it stays as it is.
- **Going stale:** the installer check (decision 8) compares the set of names. It cannot see that the CLI changed the words of a string we only copied. `docs/development.md` says to compare the file by hand when the CLI is upgraded.

**Do they fit?** The label is the full width of the page and 24u high, which is three lines [V: line 269]. The page is about 300u wide, so a line holds at least about 75 letters [A].

| Text | Letters, about | Lines [A] | CLI's own text |
|---|---|---|---|
| Older or unknown | 155 | 3 at most | 196 |
| Newer | 200 | 3 | 272, which may already be cut |

Both should fit. The second has the least room, so the manual test looks at it. **If it is cut**, use this shorter form, about 170 letters, and change the spec with it:

> A newer version of Elepé is installed. This older one may not open your shelf. You need not uninstall first: your shelf and history are kept unless you ask to delete them.

### 7. `hooks-test.nsi`: the deletion step without the real uninstaller

A small silent program that includes the shipped `hooks.nsh`, sets the two variables from its command line and inserts both macros one after the other.

```nsis
Unicode true
Name "Elepe hook check"
OutFile "${OUT}"
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh
!include FileFunc.nsh
!define PRODUCTNAME "the hook check"
!include "hooks.nsh"
Var UpdateMode
Var DeleteAppDataCheckboxState

Section
  ; It deletes the released app's login: never outside a CI runner.
  ReadEnvStr $0 GITHUB_ACTIONS
  ${If} $0 != "true"
    SetErrorLevel 3
    Quit
  ${EndIf}
  StrCpy $DeleteAppDataCheckboxState 0
  ${GetOptions} $CMDLINE "/TICKED" $0
  ${IfNot} ${Errors}
    StrCpy $DeleteAppDataCheckboxState 1
  ${EndIf}
  ${GetOptions} $CMDLINE "/UPDATE" $0
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}
  StrCpy $0 ""
  StrCpy $1 ""
  !insertmacro NSIS_HOOK_PREUNINSTALL
  !insertmacro NSIS_HOOK_POSTUNINSTALL
  FileOpen $2 "$EXEDIR\result.txt" w
  FileWrite $2 "state=$DeleteAppDataCheckboxState deleted=$0 error=$1"
  FileClose $2
SectionEnd
```

**Answering with nobody there.** A silent program takes the `/SD` answer. It is a define with `IDNO` as its value. The test is built twice: as shipped, and with `-DELEPE_SILENT_ANSWER=IDYES`. The shipped code has no test branch: the define only names a constant it needs anyway, and two checks prove that nobody else sets it.

| Alternative | Why not |
|---|---|
| Press the button by automation | Depends on the desktop of the runner, and is slow and flaky |
| Another entry name for the test | Then the shipped name is not what was tested |
| A real uninstaller in the test | The macros are plain section code, so it adds nothing. The real one runs silently in the same job |

**makensis** is `%LOCALAPPDATA%\tauri\NSIS\makensis.exe`, downloaded by the CLI in the build step before [V: that layout on a developer machine; the generated script uses its plugin folder]. If it is not there the script fails and says so. It never downloads one. Flags: `-V2 -WX -DOUT=...`, output in `RUNNER_TEMP`.

**Cases.** Before each one, a dummy login and a dummy development login are planted. After each one, the development login must be there.

| Build | Flags | `result.txt` | Login |
|---|---|---|---|
| Yes | `/TICKED` | `state=1 deleted=1 ...` | Gone |
| Yes | `/TICKED /UPDATE` | `state=1 deleted= error=` | Kept |
| Yes | none | `state=0 deleted= error=` | Kept |
| Yes | `/UPDATE` | `state=0 deleted= error=` | Kept |
| Yes | `/TICKED`, no login planted | `state=1 deleted=0 error=1168` | Still none |
| Shipped (No) | `/TICKED` | `state=0 deleted= error=` | Kept |
| Shipped (No) | `/TICKED /UPDATE` | `state=1 deleted= error=` | Kept. State 1 proves that **the question was not asked** |

A refusal by Windows cannot be produced on purpose. That branch is only compiled and read.

### 8. `check-installer.ps1`

PowerShell 7, the default shell of a Windows runner. ASCII only: names come from `tauri.conf.json`, read as UTF-8.

**The refusal comes first**, before any function, path or read:

```powershell
# Installs and uninstalls Elepe and deletes the released app's login.
# Every release build shares that login, so this runs on a CI runner only.
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted') {
    Write-Host 'Refusing to run: this check is only for a throwaway CI runner.'
    exit 3
}
$ErrorActionPreference = 'Stop'
```

**The second lock:** before planting anything, it stops if the install folder, the data folder or the login already exists. On a listener's machine at least one does, even if someone sets both variables by hand.

**Steps and assertions:**

1. **Names.** `productName` and `identifier` from `tauri.conf.json`. The version from `cargo metadata --no-deps --locked --format-version 1`, package `elepe`.
2. **One installer.** `target/release/bundle/nsis/*.exe` gives exactly one file, named exactly `<productName>_<version>_x64-setup.exe` (today's pattern [V]). The accent comes from the JSON file, so it is never typed.
3. **The generated script**, `target/release/nsis/x64/`:
   - `installer.nsi` includes `hooks.nsh`, and does not mention `ELEPE_SILENT_ANSWER`.
   - These appear once each and in this order: the read of the box into `$DeleteAppDataCheckboxState`; `NSIS_HOOK_PREUNINSTALL` inserted; `CheckIfAppIsRunning` in the uninstall section; `${If} $DeleteAppDataCheckboxState = 1` followed by `${AndIf} $UpdateMode <> 1`; `RmDir /r "$LOCALAPPDATA\${BUNDLEID}"`; `NSIS_HOOK_POSTUNINSTALL` inserted.
   - The names in `$(name)` in `installer.nsi` and `utils.nsh`, without NSIS's own `$(^...)`, equal the `LangString` names of our `English.nsh`.
   - The `English.nsh` beside the generated script says the same as ours. No third condition follows the two of the deletion.
4. **Plant** `marker.txt` in `%LOCALAPPDATA%\<identifier>`, and both dummy logins with `cmdkey /generic:<name> /user:spotify-refresh-token /pass:dummy`. `cmdkey /list` tells whether one is there, matched to the end of the line so that `elepe` is not found in `elepe-dev`.
5. **For `/S` and then `/P`:** install, install again over it, uninstall. After each install: exit code 0, `elepe.exe` and `uninstall.exe` are there. From PR 3 on, so are both text files, `LICENSE.txt` with the same hash as `LICENSE`. After the uninstall, which the script waits for until the install folder, the uninstall key and the `~nsu` process are gone: the install folder and the uninstall key are gone. After every step: the marker and both logins are there.
6. **The deletion step:** the seven cases of decision 7.

**Waiting.** An NSIS uninstaller copies itself to the temporary folder and the first process ends at once, so its exit code says nothing. The script waits up to 60 seconds for the install folder to go. Every process started has a limit of 5 minutes and is then closed with a failure, so a box that waits for an answer fails and does not hang.

**A detail of the template** [V]: a passive install over the **same** version runs the old uninstaller with `/P`, because no choice was made on the page that was skipped. It shows no box and keeps the data. Step 5 covers it.

| Alternative | Why not |
|---|---|
| Rust tests marked `#[ignore]` | `cargo test -- --ignored` is a documented habit here, and it would reach a real login |
| Bash | Credentials, registry and Windows processes are easier in PowerShell |
| Only the environment check | One variable set by hand would be enough to delete a real login |

### 9. Notices

**Files.** `about.toml` (root), `ui/scripts/notices.mjs` (pure: data in, text out), `ui/scripts/build-notices.mjs` (reads, writes, `--check`), `ui/scripts/notices.test.ts`, and `ui/scripts/notices/webview2-loader.txt`. They live in `ui/scripts` because Vitest, ESLint and the npm packages are already there. Commands: `pnpm notices` at the root, `pnpm -C ui notices` and `pnpm -C ui notices:check`.

**`about.toml`:**

```toml
# Licences we accept in the shipped program. A new one stops the check on purpose.
accepted = ["MIT", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "ISC", "BSD-3-Clause", "Unicode-3.0", "Zlib", "MPL-2.0"]
targets = ["x86_64-pc-windows-msvc"]
ignore-build-dependencies = true
ignore-dev-dependencies = true
```

- If the first run names another licence, it is added only after it is read, and the PR says so. `clarify` or `workarounds` entries are added only when the tool asks for them. `aws-lc-sys` is a likely one, because it carries several licences [V].
- Ordinary dependencies of procedural macros stay in the list. This follows the rule "when unclear, list it" and covers the MPL crates of `tauri-utils`.

**The command**, run by the script with an argument list and no shell: `cargo about generate --frozen --fail --format json --config about.toml --manifest-path src-tauri/Cargo.toml --output-file <file>`, with a temporary file [V: cargo-about 0.9.3]. The script first compares `cargo about --version` with a constant and stops with the install command if it differs.

| If the first run shows | Then |
|---|---|
| No JSON output | A small Handlebars template that prints the same fields with fixed separator lines. The rest does not change |
| `--frozen` does not work | `--locked`, after `cargo fetch --locked` |

**Where each text comes from:**

| Part | Source | Guard |
|---|---|---|
| Rust crates | `cargo-about` JSON: name, version, licence, text. Where it only has the standard text, or took a source file for the licence, the crate's own licence files are read; its `NOTICE` and `COPYRIGHT` files are added | Names that start with `elepe` are left out. A crate with no text stops the script |
| `vite`, `rolldown` | Their licence files: they put a little code into the app (`BUILD_HELPERS`) | Fixed list, a test below |
| Rust standard library | `share/doc/rust/COPYRIGHT-library.html` under `rustc --print sysroot`. It belongs to the `rustc` component, so the minimal profile has it [V] | The number of entries read must equal the number of headings |
| WebView2 loader | `ui/scripts/notices/webview2-loader.txt`, copied word for word from the NuGet package of the SDK version that the crate carries | A constant holds the `webview2-com-sys` version it was read for (0.39.1). Another version stops the script |
| `react`, `react-dom`, `scheduler`, `@tauri-apps/api` | The licence file in each package [V]. For the Tauri one, `LICENSE-MIT` | Fixed list, tests below |
| Atkinson Hyperlegible, Geist | The licence file of `@fontsource/atkinson-hyperlegible` and `geist`. Both have the copyright line and the OFL [V] | Same list |
| Unifont | The copyright line read from the font's own name table, plus `OFL-1.1.txt` [V: it has no copyright line] | An empty line stops the script |
| NSIS 3.11 and its plugins | `ui/scripts/notices/nsis.txt`, the `COPYING` file of the NSIS the CLI downloads [V] | A constant holds the `@tauri-apps/cli` version the three installer texts were read for (2.12.1). Another version in `pnpm-lock.yaml` stops the script and a test |
| `nsis_tauri_utils` 0.5.3 | `ui/scripts/notices/nsis-tauri-utils.txt`, `LICENSE_MIT` at tag `nsis_tauri_utils-v0.5.3` [V] | Same constant |
| The Tauri installer script | `ui/scripts/notices/tauri-installer-template.txt`, `crates/tauri-bundler/License-MIT.md` at tag `tauri-cli-v2.12.1` [V] | Same constant |

`scheduler` is not a direct dependency, so pnpm does not link it in `ui/node_modules`. The script finds it beside the real folder of `react-dom`.

**What the installer and `uninstall.exe` carry** [V: the generated `installer.nsi` and `utils.nsh` of CLI 2.12.1, its `bundler/nsis/mod.rs`, and the Modern UI headers of NSIS 3.11]: the NSIS program with LZMA compression, its graphics and header macros, and the plugins `System`, `nsDialogs`, `NSISdl`, `StartMenu` (called by the start menu page header) and `LangDLL` (reserved by the language header). `nsis_tauri_utils.dll` is the only plugin that is not from NSIS; it is built with the crates `semver` and `windows-sys`, which the Rust crates part already lists. The script itself is Tauri's template, which starts from cargo-bundle. The WebView2 bootstrapper is downloaded while installing, so it is not carried. `FileAssociation.nsh` is included, and none of its macros is used.

**The font line** is read with `fontkit`, already a dev dependency. If it does not give that field, `opentype.js`, also there, does.

**Rust's own library: all of it, each text once.** The script takes name, licence and notices of each entry (231 with Rust 1.101.0) and removes the HTML. Equal texts are grouped, with the names above them. An entry with no text gets its licence name and its link. The library itself is listed under Apache-2.0, whose text is already in the file. The whole notices file has about 14,500 lines, most of them of this part.

| Alternative | Why not |
|---|---|
| Ship the HTML too | 1 MB or more of repeated licences, and a third file |
| Only the crates that really end up in the program | Someone must work out that list for each compiler version |
| A link to rust-lang.org | The licences ask for the text to travel with the copy |

**Format.** Plain text, UTF-8, LF, one newline at the end. A short header, then four parts: Rust crates, the Rust standard library, the WebView2 loader, the UI packages and fonts. Each group is the list of `name version (licence) source link`, then the text.

- **Source links:** each crate has `https://crates.io/crates/<name>/<version>`, where its source can be got. That is what MPL-2.0 asks for, with no special case.
- **Same bytes every time:** CRLF becomes LF, spaces at line ends go, and groups and names are sorted by code unit, not by the language of the machine. No date, no path and no Elepé version is written.

**Where the check runs: one Ubuntu job**, with the `shell` filter:

```yaml
  notices:
    name: Third-party notices
    needs: changes
    if: needs.changes.outputs.shell == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      # checkout, Rust, rust-cache with shared-key: notices, pnpm, Node and
      # pnpm install, as in the `windows` job.
      - name: cargo-about
        run: cargo install cargo-about --version 0.9.3 --locked --features cli
        env:
          RUSTFLAGS: ''
      - run: cargo fetch --locked
      - run: pnpm -C ui notices:check
```

`rust-cache` keeps installed programs, so the tool is only built when its version changes [A]. The file will be written on Windows and checked on Ubuntu, which also proves that it does not depend on the machine. **If the two differ** and the cause is not a path or a line ending we can normalise, `runs-on` becomes `windows-2025` and nothing else changes.

| Alternative | Why not |
|---|---|
| A ready-made install action | One more third party, for a tool that is cached |
| Generate the file during the build | `cargo test` needs it on every machine |

### 10. The two files beside the program

```json
"resources": {
  "../THIRD-PARTY-NOTICES.txt": "THIRD-PARTY-NOTICES.txt",
  "../LICENSE": "LICENSE.txt"
}
```

- With a map, a single file goes to exactly the target name [V: `tauri-utils` `resources.rs:229-242`]. So `LICENSE.txt` is made from `LICENSE`, and the repository keeps one copy. A list would put both under `_up_/` [V].
- The template copies each resource into the install folder and deletes it on uninstall, before and whatever the box says [V: template].
- `tauri-build` also copies them beside the program in every build [V: 2.7.2 `lib.rs:172-191`]. They appear in `target/debug` after `cargo test`, and beside the program with `--no-bundle`. A missing file stops every build, so the file is committed in the same commit as this setting.

### 11. Rust config tests

In `src-tauri/src/config_tests.rs`. They only read text.

| Test | Guards | PR |
|---|---|---|
| The toolchain file names an exact version | `X.Y.Z` in digits, not `stable` | 1 |
| No workflow asks for a Rust version | No `rust-toolchain@`, no `toolchain:`. Every job that calls `cargo` runs `rustup toolchain install` first | 1 |
| The Windows job uses a fixed image | `windows-2025`, never `windows-latest` | 1 |
| The installer settings are exactly ours | The keys of `nsis` are `installMode`, `installerHooks`, `languages` and `customLanguageFiles`, with their values. So no template and no rule that refuses a Windows version | 2 |
| The hook deletes the released login and no other | `CredDeleteW` appears once, with the name built from `KEYRING_ACCOUNT` and `KEYRING_SERVICE`. The development service is never named | 2 |
| Both hooks have both conditions | The two lines, in each macro | 2 |
| The question says the approved words, with No as the default | Text, `MB_DEFBUTTON2`, `IDNO` | 2 |
| The installer texts are complete | 27 names, none twice, the three approved texts, `$R4` in the first of the upgrade texts | 2 |
| Our installer files are ASCII | `hooks.nsh`, `English.nsh`, `hooks-test.nsi`, `check-installer.ps1` | 2 |
| Both dangerous files refuse to run outside CI | The refusal is the first statement of the script, and comes before the macros in the test program | 2 |
| The workflow uploads nothing | No `upload-artifact`, no `gh release` | 2 |
| The two text files ship under their names | The `resources` map, and `LICENSE` exists | 3 |

`KEYRING_ACCOUNT` and `KEYRING_SERVICE` are already public in `elepe-spotify` [V], so the name in the hook cannot drift from the app.

### 12. Docs

| File | Change | PR |
|---|---|---|
| `README.md` | Windows 11 supported, Windows 10 untested. Exact Rust version (1). The notices under License (3) | 1, 3 |
| `docs/development.md` | Raising the Rust version, the Windows job (1). The box, the question, what each kind of uninstall keeps, `src-tauri/windows/`, comparing `English.nsh` after a CLI upgrade (2). `pnpm notices`, installing the tool, a new licence or font (3) | 1, 2, 3 |
| `docs/roadmap.md` | The box also removes the login | 2 |
| `CHANGELOG.md` | 1.1.0: what uninstalling keeps and what the box deletes | 2 |

## Data Flow

```
Cargo.lock -> cargo-about --+
rustc sysroot (HTML) -------+
node_modules, fonts --------+-> build-notices.mjs -> THIRD-PARTY-NOTICES.txt (committed)
webview2-loader.txt --------+          |                      |
                                 --check in CI          bundle.resources, with LICENSE
                                                              |
hooks.nsh, English.nsh -> tauri build -> installer.nsi -> installer
     |                                        |               |
hooks-test.nsi                                +---------------+
     |                                                |
     +-----------------> check-installer.ps1 <--------+   (CI runner only)
```

## File Changes

| File | Action | PR |
|---|---|---|
| `.github/workflows/ci.yml` | Modify | 1, 2, 3 |
| `rust-toolchain.toml` | Modify | 1 |
| `src-tauri/src/config_tests.rs` | Modify | 1, 2, 3 |
| `src-tauri/tauri.conf.json` | Modify | 2, 3 |
| `src-tauri/windows/hooks.nsh` | Create | 2 |
| `src-tauri/windows/English.nsh` | Create | 2 |
| `src-tauri/windows/hooks-test.nsi` | Create | 2 |
| `src-tauri/windows/check-installer.ps1` | Create, then modify for the two text files | 2, 3 |
| `about.toml` | Create | 3 |
| `ui/scripts/notices.mjs`, `build-notices.mjs`, `notices.test.ts` | Create | 3 |
| `ui/scripts/notices/webview2-loader.txt` | Create, word for word | 3 |
| `THIRD-PARTY-NOTICES.txt` | Create, generated | 3 |
| `package.json`, `ui/package.json` | Modify: `notices` scripts | 3 |
| `README.md`, `docs/development.md`, `docs/roadmap.md`, `CHANGELOG.md` | Modify | as above |

`.gitattributes` does not change: it already gives LF to every text file [V].

## Interfaces / Contracts

```json
"nsis": {
  "installMode": "currentUser",
  "installerHooks": "windows/hooks.nsh",
  "languages": ["English"],
  "customLanguageFiles": { "English": "windows/English.nsh" }
}
```

```js
// ui/scripts/notices.mjs, pure
/** @typedef {{ name: string, version: string, licence: string, url: string, text: string }} Notice */
export const NPM_PACKAGES;                 // [{ name, file }], fixed list
export const BUILD_HELPERS;                // [{ name, files }], fixed list
export function crateNotices(aboutJson, ownFiles); // -> Notice[], without Elepé's crates
export function installerNotices(texts);   // -> Notice[], NSIS, its plugin, the template
export function checkTauriCli(lockfile);   // throws on another CLI version
export function stdNotices(html);          // -> Notice[], throws if an entry is lost
export function renderNotices(parts);      // -> string, sorted, LF
```

`build-notices.mjs` exits 1 with "THIRD-PARTY-NOTICES.txt is stale. Run `pnpm notices`." when the file differs.

## Testing Strategy

Strict TDD: each test fails first and ships with its code. For the workflow and the installer files, the failing test is the config test. The script is proven on the PR's own run.

| Layer | What | How |
|---|---|---|
| Unit, everywhere | Settings, hook text, installer texts, refusals, toolchain | `cargo test`, decision 11 |
| Unit, everywhere | Notices: Elepé left out, equal texts grouped, order, LF, CRLF input, HTML entities, a lost entry throws, a crate with no text | Vitest with small made-up inputs. No cargo and no network |
| Unit, everywhere | Each entry of `dependencies` in `ui/package.json`, and each dependency of those packages, is on the list | Vitest |
| Unit, everywhere | The committed file has every part, no Elepé crate, and a version of `cargo-about` in `ci.yml` equal to the script's | Vitest |
| CI, Windows | Clippy and every workspace test | `windows` job |
| CI, runner only | Decision 8 | `installer` job |
| CI | The file is up to date and every licence is accepted | `notices` job |
| USER | The scenarios marked "(by hand)" in the uninstall spec, outside the maintainer's account | Checklist in the tasks |
| USER | The first notices file, read in full | PR 3 |

**Proof that the installer check can fail:** in PR 2, one temporary commit drops the update condition from the second hook. The run must be red. The commit is removed before review.

## Threat Matrix

| Boundary | Applicability | Design response | Planned RED tests |
|---|---|---|---|
| Documentation-like paths | N/A: no file is classified or run by its name | None | None |
| Git repository selection | N/A: no git command is added | None | None |
| Commit state | N/A: same | None | None |
| Push state | N/A: nothing is pushed or published | None | None |
| PR commands | N/A: no PR automation | None | None |
| A CI script run on a real machine | Applicable | Refusal as the first statement, then a stop if Elepé, its folder or its login exist. The test program refuses too | Refusal in both files; the CI step that expects exit code 3 |
| Deleting the wrong login | Applicable | One fixed name, no pattern | Name built from the constants; development login still there after every case |
| Deleting without a clear Yes | Applicable | Two conditions, No as the default, No when silent | The seven cases; `/S` and `/P` cycles |
| A template change that turns the hook off | Applicable | Check of the generated script, `-WX` | Order and names in decision 8 |
| Code from outside in CI | Applicable | No new action, `--locked`, exact tool version, read-only token, no secrets | No upload in the workflow |
| Running tools from the notices script | Applicable | Argument lists, no shell, fixed programs | None beyond the check itself |

## PR Slices

Stacked to `main`, in this order. Authored lines by the rules of the proposal, additions plus deletions [A].

**Delivered as four PRs** (#175 to #178): PR 3 was split into 3a (the generator and the file, 741 lines) and 3b (the check, the two files and the docs, 318 lines). The table is the plan.

| PR | Content | Lines | Tests that fail first | Rollback |
|---|---|---|---|---|
| 1 | Exact Rust, Windows job, supported Windows | 110-200 | Exact version, no workflow version | Revert |
| 2 | Hooks, texts, installer job and its script, docs | 430-580 | Settings, hook, texts, refusals | Revert |
| 3 | Notices, their check, the two files | 430-600 | Renderer, npm list, `resources` | Revert |

Total: 970 to 1,380, above the proposal's 740 to 1,180, mostly because of the PowerShell script and its two locks. Each PR stays under 800. If the Windows job finds failures that would take PR 1 over the limit, the fixes get a PR before it. Generated and copied licence texts go in their own commit, with source and size in the PR.

## Migration / Rollout

No data changes format. Nothing reaches a listener until 1.1.0. Before that, revert the PRs, newest first.

After 1.1.0, the uninstaller and the notices of installed copies cannot be changed, only replaced by a newer version. So before 1.1.0: all by-hand scenarios, the approved texts and the first notices file must be done.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| The Windows job finds real failures | Medium | First PR; fixes can be split |
| Files stay behind when Elepé was open | Medium [U] | Manual test; the exact fix is in decision 5 |
| The runner has no usable credential store or desktop | Low [U] | Table below |
| `cargo-about` gives other bytes on Ubuntu | Medium [U] | The job moves to Windows |
| A licence text is wrong, though the check is green | Low | A person reads the first file |
| Someone changes a string we copied in a later CLI | Low | Names are checked; the words are a step in the docs |

## Unknowns

| Unknown | First task that answers it | If the answer is no |
|---|---|---|
| `rustup toolchain install` reads the file on both runners | PR 1, first run | `rustup show` |
| The suite passes on Windows, `aws-lc-sys` builds, short temporary paths work | PR 1, first run | Fix the test or the code. For `aws-lc-sys`, a step that installs NASM. For paths, set `TEMP` to `RUNNER_TEMP` in the job |
| makensis is where the CLI leaves it on a clean runner | PR 2, first installer run | Take the `NSIS` folder from `ADDITIONALPLUGINSPATH` in the generated script |
| The hook compiles with `-WX` and `?e` gives 1168 | PR 2, hook cases | Drop `-WX` if only NSIS's own files warn. If the number is wrong, call `kernel32::GetLastError` in the same way |
| `cmdkey` works on the runner | PR 2, planting | `CredWriteW` and `CredReadW` through `Add-Type` in the script. If the store itself is closed, the seven cases move to the USER's test account |
| `/P` shows its window and ends on the runner | PR 2, second cycle | Only `/S` in CI, and passive becomes a by-hand check |
| `cargo-about`: JSON, `--frozen`, `no-clearly-defined`, install flags | PR 3, first task, before any code | Table in decision 9. If it asks for a feature at install, add it to the command |
| The same file on Windows and Ubuntu | PR 3, first `notices` run | The job runs on Windows |
| The Unifont copyright line can be read | PR 3, font test | `opentype.js` |
| Both upgrade texts and the box fit | USER, before PR 2 is merged | The short text of decision 6. For the box: "Also delete my shelf, history and Spotify login" |
| What stays when Elepé is open | USER, same session | Decision 5 |

## Open Questions

For the maintainer:

- [x] **The words of the message when Windows refuses to delete the login** (decision 5). Approved by the maintainer on 2026-12-25, with the other texts (task 8.3).
- [x] Decision 11 of the proposal: a second local Windows account for the checks by hand (task 8.4, 2026-12-25).
