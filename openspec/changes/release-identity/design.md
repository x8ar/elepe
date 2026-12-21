# Design: One identity on the machine, before the first installer

Marks: **[V]** verified in this repo, in the Tauri sources in the local cargo registry, or in the installer template inside the CLI binary (2.12.1). **[I]** inferred. **[U]** only a live check can tell.

The CLI's own source is not on this machine. Its installer template and its messages can be read in the binary, so claims about the template are [V] and claims about what the CLI does before that are [I] unless noted.

## Corrections to the proposal

None changes a decision. Items 1, 2 and 5 change work.

1. **The login test it describes proves nothing.** It says "with the mock store, clearing one entry leaves the other". The `keyring` mock keeps each secret inside its own `Entry` **[V]** (`keyring-3.6.3/src/mock.rs`, `CredentialPersistence::EntryOnly`). Two stores never share anything there, so the test would pass even if both used the same name. The design uses a small fake that stores by name.
2. **The local build may stop before it builds.** The CLI refuses to build when the Rust crate and the npm package have different minor versions. It has that message and the flag `--ignore-version-mismatches` **[V]**. This repo has `tauri` 2.11.6 and `@tauri-apps/api` 2.12.1 **[V]**, so the check probably fails **[I]**. See procedure B.
3. **The installer does not show the descriptions or the category.** The NSIS template has no place for them, and its "file description" is the product name **[V]**. So the installer cannot show the crate's text either. The settings are still worth writing, but only the config tests can check them. The spec line "The installer MUST carry these details" should say "The bundle settings MUST carry".
4. **`target\release\elepe.exe` is not always a release copy.** `cargo build --release` writes the same file, and that one is a development copy. In the other direction, `pnpm tauri build --debug` writes a release copy to `target\debug\elepe.exe` **[I]**. The path says nothing about the identity.
5. **PR 2 is bigger than 180 to 240 lines.** The estimate here is 300 to 370. It still fits the budget. Section 8 has a way out.
6. **The leftover registry key is normal.** Every uninstall without the "delete data" box keeps `HKCU\Software\x8ar\<name>` **[V]**, not only a change of name.

One gap from the exploration is now closed: the "Delete the application data" box starts unticked, because the template creates it and never ticks it **[V]**. When it is ticked, it deletes the whole of `%APPDATA%\<identifier>` and `%LOCALAPPDATA%\<identifier>` **[V]**. After the data copy, that is the real shelf.

## Technical Approach

- `tauri.conf.json` holds the release identity. The code never repeats it.
- A small module, `src-tauri/src/identity.rs`, decides between two identities and changes the config of a development copy before Tauri starts.
- One function gives the folder. The database and the preferences both take it.
- The Spotify adapter offers two named logins and no default. The shell chooses one from the identity.
- The version lives in the root `Cargo.toml`. Tests look for any second copy.

```
tauri::is_dev() --> Identity --+--> context(identity) --> Builder::build --> paths, WebView2
                               |
                               +--> login() --> KeyringTokenStore::for_login

app handle --> identity::data_dir --+--> storage::open            (elepe.db)
                                    +--> PreferencesFile::in_dir  (preferences.json)
```

The core crate does not change. `elepe-spotify` learns that two logins exist, but not why, and it does not know Tauri.

## Architecture Decisions

### 1. The identity module

**Choice.** An enum with a pure constructor, so that both values can be tested in one binary.

```rust
/// Who this copy of Elepé is on the machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Identity { Release, Development }

/// What a development copy adds to the identifier in `tauri.conf.json`.
const DEVELOPMENT_SUFFIX: &str = ".dev";

impl Identity {
    /// The identity of this build. Only `tauri build` makes a release copy.
    pub const fn current() -> Self { Self::of_build(tauri::is_dev()) }
    pub const fn of_build(development: bool) -> Self { /* two arms */ }
    /// The login this copy uses.
    pub const fn login(self) -> Login { /* Listener or Development */ }
    /// Puts this identity in force. Call it before the app is built.
    pub fn apply<R: Runtime>(self, context: &mut Context<R>) { /* Development: push the suffix */ }
}

/// The one folder for the listener's files.
pub fn data_dir<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    app.path().app_local_data_dir()
}
```

`lib.rs` gets one function that `run()` and the tests share:

```rust
/// The build-time context with `identity` in force.
pub fn context<R: Runtime>(identity: Identity) -> Context<R> {
    let mut context = tauri::generate_context!();
    identity.apply(&mut context);
    context
}
```

`run()` calls `Identity::current()` once, passes it to `context`, and gives `identity.login()` to `spotify(...)`. The `expect_used` allowance that `run()` has today may be needed on `context` too, because the macro expands there.

**Why a suffix and not two constants.** The config already has to hold `x8ar.elepe`, because the installer reads it there. A constant in Rust would be a second copy. The suffix also gives the safe failure: if the flag were wrongly on, the app would open the development folder and leave the shelf alone.

**Why it is early enough [V]** (`tauri-2.11.6`):

1. `Context::config_mut` changes the config that `Builder::build` takes. After that the config cannot change.
2. `build` resolves no app path and creates no window.
3. The windows in the config are created in `setup` (`app.rs:2521`), when the event loop is ready. Our own setup closure runs after them.
4. The WebView2 folder comes from the same config when each window is created (`manager/webview.rs:536-552`).

**Who reads the identifier:**

| Reader | Result |
|---|---|
| `app_*_dir` functions | Follow the change **[V]** |
| WebView2 folder | Follows the change **[V]** |
| `tauri-build` | Uses it for the company name only when there is no publisher **[V]**. We set one |
| `tauri-plugin-opener` | Does not read it **[V]** |
| The running process on Windows | Tauri, tao and wry never set an AppUserModelID **[V]** |
| The installer | Reads the config file. It names the data folder it can delete, and the AppUserModelID of the shortcuts **[V]** |

So the installed shortcut carries `x8ar.elepe` for Windows, and a development copy carries nothing. They do not mix.

**What each command gives.** `is_dev()` is `!cfg!(feature = "custom-protocol")` **[V]** (`tauri/src/lib.rs:308`). It does not depend on debug or release. The CLI adds that feature when it builds and not in `dev` (its changelog says so for `dev` **[V]**; for `build`, the name is in the binary **[V]** and the exact rule is **[I]**).

| Command | Identity | Note |
|---|---|---|
| `pnpm tauri build`, with or without `--no-bundle` | Release | Live check in procedure C |
| `pnpm tauri build --debug` | Release **[I]** | Writes `target\debug\elepe.exe` |
| `pnpm tauri dev`, with or without `--release` | Development | |
| `cargo run`, `cargo build`, with or without `--release` | Development | Loads the UI from the dev server **[V]**, so it shows no UI without it |
| `cargo test` | Development | Never opens either folder |
| Any of them with `--config tauri.opaque.conf.json` | The same as without it | The file only replaces the window list **[V]** |

**Rejected:** a second config file (3B, already decided); a `cfg` in each place that needs the answer, because one test binary could then see only one side.

### 2. The token store

**Choice.** `KeyringTokenStore::new()` goes away. Callers must name a login:

```rust
/// Service name of the listener's login. Released copies depend on it: never change it.
pub const KEYRING_SERVICE: &str = "elepe";
/// Service name of the login that development copies and the examples use.
pub const DEVELOPMENT_KEYRING_SERVICE: &str = "elepe-dev";
/// Account name of the Spotify refresh token, in both.
pub const KEYRING_ACCOUNT: &str = "spotify-refresh-token";

/// Whose login to use. There is no default on purpose.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Login { Listener, Development }

impl Login { pub const fn service(self) -> &'static str { /* one of the two */ } }

impl KeyringTokenStore {
    pub fn for_login(login: Login) -> Result<Self, TokenStoreError>
    fn with_names(service: &str, account: &str) -> Result<Self, TokenStoreError>
}
```

- `with_names` becomes private. Only the tests of the module use it today **[V]**, and a private function stops a tool from spelling the listener's name by hand.
- On Windows the entry is named `<account>.<service>` **[V]**, so the two are `spotify-refresh-token.elepe` and `spotify-refresh-token.elepe-dev`.
- The three examples ask for `Login::Development`. They get no flag to reach the listener's login.
- The opt-in round trip against the real system keeps its entry, `elepe-test` / `os-roundtrip`, and its `#[ignore]`.

**The fake for the tests.** About 40 lines in the test module: a `CredentialBuilderApi` whose secrets live in one static map, by service and account. Both keyring tests install it through one helper that also returns the store. That way no test can call `for_login(Login::Listener)` without the fake. The helper checks with `Entry::get_credential` that the entry is the fake one before any write. This matters because without the fake, that call would open the maintainer's real login.

**Rejected:** a boolean parameter, because `for_login(true)` says nothing; passing the service name as text, because any caller could then write `"elepe"`.

### 3. The folder

**Choice.** `identity::data_dir` is the only place that asks Tauri for a folder. `run()` calls it once and gives the same value to `storage::open` and to a new `PreferencesFile::in_dir(&dir)`.

Nobody has to create the folder. `storage::open` and `PreferencesFile::save` both do it already **[V]**, and Tauri creates it for WebView2 before our setup runs **[V]**. A side effect: the folder exists even if the database cannot be opened.

**What the tests can isolate:**

| Question | Test | Limit |
|---|---|---|
| Is the folder right for each identity? | Mock app with the real context. Compare `data_dir` with `local_data_dir()` plus the identifier | Compares paths only. It writes nothing, because `build` creates no window or folder **[V]** |
| Do both files land in the folder they are given? | `storage::open` and `PreferencesFile::in_dir` over a temporary folder | Says nothing about the real folder |
| Does `run()` join the two? | None | `run()` needs the real runtime and login. Procedure C and the first `pnpm tauri dev` check it |

A test cannot redirect `%LOCALAPPDATA%`. On Windows the path comes from the system call `SHGetKnownFolderPath`, which ignores environment variables **[V]**, and setting variables is `unsafe` in this edition, which the workspace forbids. So the rule is: a test may ask for the real path, but must never open it.

The mock app tests go in `src-tauri/tests/`, not in the crate. Only the integration tests get the Windows manifest that the mock runtime needs (`src-tauri/build.rs`) **[V]**.

### 4. One version

**Choice.** Remove `version` from `tauri.conf.json`.

- The app takes `CARGO_PKG_VERSION` when the config has none **[V]** (`tauri-codegen/src/context.rs:273`).
- `elepe.exe` takes the same variable **[V]** (`tauri-winres/src/lib.rs:148`).
- The installer's number comes from the CLI. It has code to inherit it from the workspace **[V]** (its error message names that case). That it works here is **[U]**. The file name in procedure B answers it.

**How a second copy is found.** Tests in `config_tests.rs` read the files:

- every `tauri*.conf.json` in `src-tauri`, found by listing the folder, so that a new platform config is covered too: no `version`;
- `package.json` and `ui/package.json`: no `version`;
- `src-tauri/Cargo.toml` and every `crates/*/Cargo.toml`, also by listing: `version.workspace = true` in `[package]`.

One more test compares the built context with `CARGO_PKG_VERSION`.

**Fallback, if the CLI does not inherit it.** `version` returns to `tauri.conf.json`, and the first test changes to "equal to `CARGO_PKG_VERSION`". A release PR would then edit two lines, and a mismatch would fail CI. This needs a change in the spec too ("exactly one place").

### 5. Bundle settings

```json
"bundle": {
  "active": true,
  "targets": ["nsis"],
  "publisher": "x8ar",
  "copyright": "Copyright (c) 2026 x8ar",
  "category": "Music",
  "shortDescription": "A retro desktop record player for Spotify",
  "longDescription": "Whole albums from your Spotify library, one side at a time.",
  "homepage": "https://github.com/x8ar/elepe",
  "icon": ["icons/32x32.png", "icons/128x128.png", "icons/icon.png", "icons/icon.ico"],
  "windows": { "nsis": { "installMode": "currentUser" } }
}
```

Every key is in the schema that ships with CLI 2.12.1 and in `tauri-utils` 2.9.3 **[V]**. `tauri-utils` rejects unknown keys in these sections **[V]**, so a typing mistake stops the build. `currentUser` is already the default. It is written down because it is permanent.

`license` stays out. Tauri takes it from `Cargo.toml` **[V]**. With no `licenseFile`, the installer shows no licence page **[I]**.

**What becomes permanent through these settings [V]:**

| From | On the machine |
|---|---|
| Publisher and product name | `HKCU\Software\x8ar\Elepé`: the install folder, read by every later installer |
| Product name | `HKCU\...\Uninstall\Elepé`, the shortcut `Elepé.lnk`, the default folder `%LOCALAPPDATA%\Elepé` |
| Identifier | The data folder, the AppUserModelID of the shortcuts, what the uninstaller can delete |
| `installMode` | Which registry branch later installers look in |
| No `startMenuFolder` | Where the shortcut is. An update does not create shortcuts again |

Not permanent: the texts, the home page, the languages, the compression, how WebView2 is installed, and the program's file name (the template handles a change).

### 6. The name

- `Elepé` is written with `é` as one character (U+00E9) in both configs today **[V]**. Windows does not treat the one-character and two-character forms as the same name, so a change of form would create a second folder and a second registry key. The test compares with `"Elep\u{e9}"`, which an editor cannot change by accident.
- The product name goes to the installer, and to "Product name" and "File description" of `elepe.exe` **[V]**. Task Manager shows the second one **[I]**.
- The window title is a separate setting, in both `tauri.conf.json` and `tauri.opaque.conf.json` **[V]**.
- The program stays `elepe.exe`, from Cargo's package name.

**Fallback.** `productName` becomes `Elepe`. Both window titles stay. The name test splits into two expectations. In the details of the program file, Windows then says `Elepe` too.

## File Changes

| File | Action | PR | Description |
|---|---|---|---|
| `src-tauri/tauri.conf.json` | Modify | 1, 2 | No version and the bundle settings (1). Identifier (2) |
| `src-tauri/src/config_tests.rs` | Modify | 1, 2 | Version sources, name, bundle (1). Identifier (2) |
| `src-tauri/src/lib.rs` | Modify | 1, 2 | `context()` (1). Identity, folder, login (2) |
| `src-tauri/tests/identity.rs` | Create | 1, 2 | Version of the built context (1). Folders of both identities (2) |
| `src-tauri/src/identity.rs` | Create | 2 | Section 1 |
| `src-tauri/src/preferences.rs`, `preferences/tests.rs` | Modify | 2 | `in_dir`, comments, one test |
| `src-tauri/src/storage.rs` | Modify | 2 | One comment about the folder |
| `crates/elepe-spotify/src/auth/token_store.rs`, `auth/mod.rs` | Modify | 2 | `Login`, exports, tests |
| `crates/elepe-spotify/examples/login.rs`, `shelf.rs`, `src-tauri/examples/side.rs` | Modify | 2 | `Login::Development` and their header text |
| `docs/development.md` | Modify | 1, 2 | Section 8 |
| `docs/roadmap.md`, `CLAUDE.md` | Modify | 2 | Section 8 |

`Cargo.toml`, `build.rs` and `ci.yml` do not change.

## 7. Live procedures

For PowerShell 5.1 or 7. Someone runs each one only with the maintainer's permission for that procedure.

Marks: **READ** changes nothing. **WRITE** creates or changes files, but not the listener's data. **DATA** touches the listener's data.

Rules:

- Run the setup block first, in the same window. It stops at the first error.
- Do not paste the output into the repo: the paths contain the user name.
- Never print titles. Only counts, sizes, dates and hashes.
- Nothing here deletes data. Things are set aside.

### Setup (READ)

```powershell
$ErrorActionPreference = 'Stop'
$repo    = 'C:\elepe'
$name    = "Elep$([char]0x00E9)"      # safe in any file encoding
$local   = [Environment]::GetFolderPath('LocalApplicationData')
$roaming = [Environment]::GetFolderPath('ApplicationData')
$old     = Join-Path $roaming 'dev.elepe.app'
$new     = Join-Path $local 'x8ar.elepe'
$aside   = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'elepe-aside'
$stamp   = Get-Date -Format 'yyyyMMdd-HHmmss'
$unKey   = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name"
$pubKey  = "HKCU:\Software\x8ar\$name"

function Assert-ElepeClosed {
  $running = Get-Process -Name 'elepe' -ErrorAction SilentlyContinue
  if ($running) { $running | Select-Object Id, Path | Out-Host; throw 'Elepe is running. Close it first.' }
}
function Assert-DatabaseFree([string]$folder) {
  Get-ChildItem -LiteralPath $folder -File -Filter 'elepe.db*' | ForEach-Object {
    $handle = [IO.File]::Open($_.FullName, 'Open', 'Read', 'None'); $handle.Dispose()
  }
}
function Get-FolderHashes([string]$folder) {
  Get-ChildItem -LiteralPath $folder -File -Recurse | Sort-Object FullName | ForEach-Object {
    '{0} {1}' -f (Get-FileHash -LiteralPath $_.FullName).Hash, $_.FullName.Substring($folder.Length)
  }
}
```

`Get-Process` finds every copy, because all of them are called `elepe.exe`. Keep that name when setting one aside. `Assert-DatabaseFree` fails if any program still has the database open.

### A. Set the 1.0.0 program aside

Do this **before the first `pnpm tauri build` of PR 1**, not only of PR 2. PR 1's build already replaces the file.

```powershell
# READ
Assert-ElepeClosed
$program = Join-Path $repo 'target\release\elepe.exe'
if (-not (Test-Path -LiteralPath $program -PathType Leaf)) { throw 'There is no release program.' }
$program | Get-Item | Select-Object Length, LastWriteTime, @{n='Version';e={$_.VersionInfo.ProductVersion}}

# WRITE
$keep = Join-Path $aside "program-1.0.0-$stamp"
if (Test-Path -LiteralPath $keep) { throw 'The target already exists.' }
New-Item -ItemType Directory -Path $keep | Out-Null
Copy-Item -LiteralPath $program -Destination $keep
$copy = Join-Path $keep 'elepe.exe'
if ((Get-FileHash -LiteralPath $program).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { throw 'The copy differs.' }
```

Then the maintainer opens the copy once and sees their shelf. That proves it is a `tauri build` program (correction 4). If it shows a connection error, or the version is not one they accept, build the tag `v1.0.0` in a separate worktree and set that aside.

From here until procedure D, listen with this copy. Any shortcut to `target\release` will open the new build.

### B. Build the installer (WRITE, needs the internet)

```powershell
Assert-ElepeClosed
Set-Location -LiteralPath $repo
git status --short; git rev-parse --short HEAD
pnpm tauri build
```

- If it stops with "Found version mismatched Tauri packages", run `pnpm tauri build --ignore-version-mismatches`. Do not update dependencies in this change. The release build change (4) must line them up.
- The first run downloads the NSIS tools **[I]**.

```powershell
# READ
$version = (Select-String -LiteralPath "$repo\Cargo.toml" -Pattern '^version = "(.+)"$').Matches[0].Groups[1].Value
$setup = @(Get-ChildItem -LiteralPath "$repo\target\release\bundle\nsis" -Filter "*_${version}_x64-setup.exe")
if ($setup.Count -ne 1) { throw "Expected one installer for $version, found $($setup.Count)." }
$setup[0].Name
Get-Item "$repo\target\release\elepe.exe", $setup[0].FullName | ForEach-Object { $_.VersionInfo } |
  Format-List ProductName, FileDescription, CompanyName, LegalCopyright, FileVersion, ProductVersion
```

Run B once at the end of PR 1, only to read the version and the file name. **Do not run that installer:** it still has the old identifier. An early answer leaves time for the version fallback.

### C. Test the installer (after PR 2, before the data copy)

```powershell
# READ. Everything must be False, and the old folder is recorded.
Assert-ElepeClosed
Test-Path $new; Test-Path (Join-Path $local $name); Test-Path $unKey; Test-Path $pubKey
[bool][Environment]::GetEnvironmentVariable('ELEPE_SPOTIFY_CLIENT_ID', 'User')   # must be True
$oldBefore = Get-FolderHashes $old
```

If the Client ID is not set for the user, the installed app opens but says that it is missing. If `$new` exists, a release build of PR 2 already ran. Look at it before going on.

**C1. Install (WRITE).** `Start-Process -FilePath $setup[0].FullName`. Keep the suggested folder and tick "Run". No administrator prompt may appear.

**In the installed app, do not log out.** It uses the listener's real login, the same as the 1.0.0 program. It should open logged in, with a shelf that it fills from Spotify.

**C2. Check (READ).**

```powershell
$app = Join-Path $local $name
Get-ChildItem -LiteralPath $app | Select-Object Name                 # elepe.exe, uninstall.exe
Get-ItemProperty $unKey | Format-List DisplayName, DisplayVersion, Publisher, InstallLocation, UninstallString, URLInfoAbout
(Get-ItemProperty $pubKey).'(default)' -eq $app                      # True
Get-StartApps | Where-Object AppID -eq 'x8ar.elepe'                  # one line, named with the accent
$link = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
(New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath -eq (Join-Path $app 'elepe.exe')
Test-Path (Join-Path $new 'elepe.db')                                # True
Test-Path (Join-Path $roaming 'x8ar.elepe')                          # False
-not (Compare-Object $oldBefore (Get-FolderHashes $old))             # True
```

The last line needs the 1.0.0 program closed since the first block. By eye: name, version and publisher in Settings, Apps; and the Start menu opens the app. Change one setting, close, open again: it stays, and `$new\preferences.json` exists.

**C3. Reinstall (WRITE).** Close the app and run the installer again. It must notice the installed version. Choose to reinstall. Windows still lists one Elepé, in the same folder.

**C4. Uninstall (WRITE).** From Settings, Apps. **Leave "Delete the application data" unticked.** Then `$app`, `$link` and `$unKey` are gone, and `$new` and `$pubKey` remain. All as expected.

**C5. Does a later installer read the accent back? (WRITE)** With the default folder, C3 would pass even if the key could not be read. So: install into `"$local\$name-check"`, run the installer again, and see that it suggests that folder by itself. Uninstall it as in C4.

**C6. Remove the test's registry key (WRITE).** Without this, the real install would suggest the folder of C5.

```powershell
if (Test-Path $unKey) { throw 'Elepe is still installed.' }
Get-ItemProperty $pubKey | Format-List                                # look at it first
Remove-Item -LiteralPath $pubKey
```

If any check about the name fails, stop. PR 3 applies the fallback, and C runs again with `$name = 'Elepe'`.

### D. Copy the data (DATA)

**D1. Write down three numbers** from the 1.0.0 program: the total in the shelf counter ("Album 1 of N"), the pages of albums in the history, and the window size. Close it.

**D2. Check the source and back it up.**

```powershell
Assert-ElepeClosed
if (-not (Test-Path -LiteralPath "$old\elepe.db" -PathType Leaf)) { throw 'The old database is not there.' }
Assert-DatabaseFree $old
Get-ChildItem -LiteralPath $old -File | Select-Object Name, Length, LastWriteTime
$backup = Join-Path $aside "data-backup-$stamp"
if (Test-Path -LiteralPath $backup) { throw 'The backup folder already exists.' }
New-Item -ItemType Directory -Path $aside -Force | Out-Null
Copy-Item -LiteralPath $old -Destination $backup -Recurse
if (Compare-Object (Get-FolderHashes $old) (Get-FolderHashes $backup)) { throw 'The backup differs.' }
```

**D3. Set the test's folder aside.** The installer test made its own database in `$new`. A `-wal` file from it could damage the copied one. The whole folder moves, so nothing is left behind.

```powershell
if (Test-Path -LiteralPath $new) {
  Assert-DatabaseFree $new
  Get-ChildItem -LiteralPath $new -File | Select-Object Name, Length, CreationTime, LastWriteTime | Out-Host
  # The dates must be those of the installer test. Later ones may be real listening: stop and ask.
  if ((Read-Host 'Type ASIDE to move this folder') -cne 'ASIDE') { throw 'Stopped.' }
  Move-Item -LiteralPath $new -Destination (Join-Path $aside "installer-test-$stamp")
}
if (Test-Path -LiteralPath $new) { throw 'The target is not clean.' }
```

If the move says that a file is in use, WebView2 is still closing. Wait and run the block again.

**D4. Copy the files as one set.** `elepe.db`, `elepe.db-wal` and `elepe.db-shm` belong together. The last two may be missing, which is normal after a clean close.

```powershell
Assert-ElepeClosed; Assert-DatabaseFree $old
$set = 'elepe.db', 'elepe.db-wal', 'elepe.db-shm', 'preferences.json' |
  Where-Object { Test-Path -LiteralPath (Join-Path $old $_) -PathType Leaf }
New-Item -ItemType Directory -Path $new | Out-Null
$set | ForEach-Object { Copy-Item -LiteralPath (Join-Path $old $_) -Destination $new }
$set | ForEach-Object {
  if ((Get-FileHash -LiteralPath (Join-Path $old $_)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $new $_)).Hash) { throw "$_ differs." }
}
if ((Get-ChildItem -LiteralPath $new -File).Count -ne @($set).Count) { throw 'There are extra files in the target.' }
```

Equal hashes are the strong proof: the new set is the old one, byte for byte. If a step fails here, move `$new` aside as in D3 and start D4 again.

**D5. Open and compare.** Start the release build of PR 2 (`$repo\target\release\elepe.exe`, or the installed app).

- The shelf total and the pages of albums heard match, and so do the settings.
- The list of recent plays may differ. It shows the last 50, and the app imports new ones when it opens.
- A small change in the shelf total is right if albums were saved or removed in Spotify, because the app refreshes the shelf.

```powershell
# READ, after closing the app
-not (Compare-Object (Get-FolderHashes $old) (Get-FolderHashes $backup))   # True: the old folder is untouched
```

**D6. Keep** the old folder, the backup and the 1.0.0 program until 1.1.0 has been used for real. From now on, never tick "Delete the application data" when uninstalling a test: it would delete the real shelf.

### E. Two logins side by side (WRITE: the development login only)

1. With the release copy logged in, run `pnpm tauri dev`. It must open with an empty shelf and ask for a login. Log in.
2. Restart the release copy. It must still be logged in. If it is not, Spotify keeps one login per person and Client ID, and development needs its own Client ID.
3. Log out in the development copy and restart the release copy again. It must still be logged in.
4. Optional, READ: `cmdkey /list | Select-String 'spotify-refresh-token'` lists entry names, never secrets.

Close one copy before pressing play in the other: both drive the same Spotify player.

## 8. Testing Strategy and slices

Strict TDD. "Red" says why the test fails first. A **guard** passes from the start, and it is there to catch a later change.

### PR 1: one version, name and bundle. About 130 to 170 lines

| Commit | Tests | First run |
|---|---|---|
| `build: take the version from Cargo only` | No Tauri config holds a version | Red: `tauri.conf.json` has one |
| | No `package.json` holds a version; every crate inherits it | Guard |
| | The built context reports `CARGO_PKG_VERSION` (`tests/identity.rs`) | Red: `context()` does not exist |
| `build: settle the installer and its details` | NSIS only; `currentUser`; publisher; copyright; both descriptions; home page; category | Red: not set |
| | Product name and both window titles are `Elep\u{e9}` | Guard |
| `docs: say where the version is and that there is no log yet` | | |

`context()` takes no argument in this PR.

Docs: in `docs/development.md`, the crossfade paragraph now says that Elepé pauses a stuck player 1.5 s after the side's end and that nothing is written, because there is no log yet. A short note says that the version is written only in the root `Cargo.toml`, and that `Cargo.lock` follows it.

Green on its own: the app still uses the old identifier and folder, so nothing changes for the listener.

### PR 2: the identity. About 300 to 370 lines

| Commit | Tests | First run |
|---|---|---|
| `feat(auth): make every caller name its login` | `Login::Listener` is `elepe` / `spotify-refresh-token`, written out in the test | Red: no `Login` |
| | `Login::Development` is `elepe-dev`, same account | Red |
| | With the fake that stores by name: clearing one login leaves the other, both ways | Red |
| | The store contract, now over that fake | Guard |
| `feat: give Elepé its final identifier and a separate development copy` | The config's identifier is `x8ar.elepe` | Red |
| | `of_build(false)` and `of_build(true)` give the two identities and their logins | Red |
| | `current()` is `Development` in a test build | Red |
| | Mock app: the folder is `local_data_dir()` plus `x8ar.elepe`, or `x8ar.elepe.dev` | Red |
| | The database and the preferences land in the folder they are given | Red: no `in_dir` |
| `docs: explain the two copies` | | |

- In the first commit, `run()` passes `Login::Listener`, so the app behaves as today.
- The second commit cannot be split. The new identifier without the development copy would let `pnpm tauri dev` create the listener's folder.
- "A rejected token leaves the other logged in" is covered in two parts. An existing test shows that a rejected token calls `clear()` on its own store **[V]** (`crates/elepe-spotify/tests/auth.rs:411`), and the new one shows that `clear()` stays inside its login. Procedure E checks the whole.
- **If the count passes 400:** the first commit becomes its own PR before the rest. It is green alone.

Docs:

- `docs/development.md`: the new folder; a section on the two copies with the command table of section 1, including the two traps of correction 4; the examples use the development login, so `login -- --logout` does not log out the listener; how to build the installer, and that its uninstall box deletes the shelf.
- `docs/roadmap.md`: the identifier and the folder are in place.
- `CLAUDE.md`: under Commands, `pnpm tauri dev` is the development copy and `pnpm tauri build` opens the real shelf.

### PR 3, only if the accent fails. Under 20 lines

`productName`, the name test and one line in the docs.

### Order

1. Procedure A.
2. PR 1, then procedure B without installing.
3. PR 2, then B, C, D and E. Merge PR 2 and do the copy close together.

Each PR runs every gate of `openspec/config.yaml`, plus `cargo fmt`, `clippy`, `lint` and `typecheck`.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS automation, executable-file classification or process integration in the code. The commands in section 7 are run by hand and carry their own checks.

## Migration / Rollout

No migration code. The data moves once, by hand (procedure D).

**Rollback:**

- **Before D:** revert the PRs, or just keep using the 1.0.0 program from procedure A. The old folder was never touched.
- **After D:** the 1.0.0 program opens the old folder as it was on the day of the copy. To keep later plays: close Elepé, back up both folders, move the old set of database files aside, and copy the new set there with the checks of D4. The schema is the same.
- **Login:** the listener's entry never changed its name, so both directions work.
- **Installed test copy:** uninstall it with the box unticked, then C6.
- **After 1.1.0 is published there is no rollback** of the identifier, the name, the publisher or the scope.

## 9. Risks and open questions

| Risk | Answer |
|---|---|
| The CLI stops on mismatched versions | The flag in procedure B. The release build change must line up the versions |
| A test opens the listener's real login | The fake is installed by the only helper that builds such a store, and it checks itself |
| Someone ticks the uninstall box after the copy | Warned in D6 and in the docs. The backup stays |
| Someone runs a program from `target` thinking it is the other identity | The table in the docs. The path proves nothing |
| The installed app has no Client ID | Checked before C. The setup guide change removes the variable |

Only a live check answers these:

- [ ] Does the CLI inherit the workspace version? (B, in PR 1)
- [ ] Does `pnpm tauri build` give the release identity? (C2)
- [ ] Does the accent work in the folder, the shortcut, the registry and a reinstall? (C2, C3, C5)
- [ ] Does Spotify keep two logins for one person and one Client ID? (E)

**What this means for the later changes.** Nothing here blocks them.

- **Log:** Tauri's log folder is `logs` inside the same folder **[V]**, so each copy gets its own.
- **Single instance:** two identifiers should count as two apps **[I]**. To check in that change.
- **Uninstall page:** the template already has the unticked box, and it deletes the right folder. It does not delete the login entry `elepe`. That change must decide about it.
- **Updater:** it installs over the same registry key, so the name and the publisher must not change. `Identity` is the place to stop a development copy from updating itself.
- **Setup guide:** a saved Client ID belongs in `identity::data_dir`, so each copy keeps its own.
