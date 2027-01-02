# Development

Everything you need to build, test and poke at Elepé locally. For the short version, see [Getting started](../README.md#getting-started).

## Build and test

Prerequisites: [Rust](https://rustup.rs) (the exact version in [`rust-toolchain.toml`](../rust-toolchain.toml) installs itself), Node 24 and [pnpm](https://pnpm.io). On Windows also [Strawberry Perl](https://strawberryperl.com), which builds OpenSSL for the [encryption of the database](#the-encryption-of-the-database). The Perl of Git lacks modules for it, and it comes first in Git Bash, so name the other one there:

```bash
export OPENSSL_SRC_PERL=C:/Strawberry/perl/bin/perl.exe
```

The first build of each profile takes about 10 minutes more for that. Later ones do not repeat it, until `target/` is cleared.

```bash
pnpm install            # frontend dependencies
pnpm -C ui build        # the Tauri crate embeds the built UI, so build it once
cargo test --workspace  # Rust: domain rules, ports, shell configuration
pnpm -C ui test         # UI: Vitest
pnpm tauri dev          # run the development copy (frameless and transparent)
```

The version is written only in the root `Cargo.toml`. Every crate inherits it, no Tauri config or `package.json` holds one, and `Cargo.lock` follows it.

### Quality gates

These also run in CI:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
pnpm -C ui lint
pnpm -C ui typecheck
```

### Windows in CI

The `windows` job runs clippy and every test of the workspace on `windows-2025`, a fixed image and not `windows-latest`. In a pull request it runs when the change touches the program: the shell, the crates, the UI, a manifest or lockfile, `rust-toolchain.toml`, `clippy.toml`, `about.toml`, `LICENSE`, the notices file or the workflow. For other changes it is reported as skipped. In `main` it always runs, because a release trusts that run. The Ubuntu jobs run too, because some tests only run on Unix.

To run the same two commands locally:

```bash
pnpm -C ui build   # once, as above
cargo clippy --workspace --all-targets --all-features --locked -- -D warnings
cargo test --workspace --all-features --locked
```

### Raising the Rust version

[`rust-toolchain.toml`](../rust-toolchain.toml) names one exact version, so a new Rust release changes nothing until we say so. CI and local builds both read that file, and no workflow asks for a version of its own. To raise it:

1. Take the number under `[pkg.rust]` in <https://static.rust-lang.org/dist/channel-rust-stable.toml>.
2. Write it as `channel` in `rust-toolchain.toml`. The next `cargo` or `rustup toolchain install` in the repository downloads it.
3. Run the quality gates and the tests, fix what the new lints find, and open a PR with only that.

`rust-version` in the root `Cargo.toml` is something else: the oldest Rust the code is meant to build with.

### Disk space

`target/` holds every Rust build and is git-ignored. The dev profile turns off incremental compilation and skips debug info for third-party crates to slow its growth. Old artifacts still pile up in `target/debug/deps`, so clear it now and then:

```bash
pnpm clean   # runs cargo clean; the next build starts from scratch
```

### Opaque window fallback

If the transparent window misbehaves on your system, run the opaque build:

```bash
pnpm tauri dev --config src-tauri/tauri.opaque.conf.json
```

## Spotify setup

Elepé needs your own Spotify application (Development Mode, Premium account). The app walks you through making it, and takes its Client ID in a box; see the [README](../README.md#set-up-spotify). Both copies of the desktop app keep it in `spotify.json` in their own folder (see [Two copies](#two-copies-of-elepé)), under the key `clientId`, 32 letters and numbers. A key that Elepé does not know is kept by a save. A file that is not a JSON object is renamed to `spotify.unreadable.json` before a save writes a new one. No state of the file stops the start.

A release copy takes the Client ID from that file only. It reads neither of the variables below, whether they are set or not.

"Spotify Client ID" in Settings changes it, once logged out and with no record on the platter. Spotify ends every login six months after it was made, for both copies. Elepé then shows "Connect again", and the Client ID in the file stays.

### Coming from 1.0.0

1.0.0 took the Client ID from `ELEPE_SPOTIFY_CLIENT_ID`. A release copy of 1.1.0 does not read it, so it starts with the guide: "I have a Client ID" takes the same one, once. The `elepe` login of 1.0.0 is still in the credential store, and it is tried before any browser opens. The shelf and history are a separate matter, see [Two copies](#two-copies-of-elepé).

### Variables, for a development copy and the examples

```bash
export ELEPE_SPOTIFY_CLIENT_ID=<client id>       # bash
```

```powershell
$env:ELEPE_SPOTIFY_CLIENT_ID = "<client id>"     # PowerShell
```

- `ELEPE_SPOTIFY_CLIENT_ID`: a development copy uses it only when its file holds no Client ID, only with that shape, and never writes it to the file. The examples read it and have no file.
- `ELEPE_SPOTIFY_REDIRECT_PORT`: the port a development copy or an example tries first, instead of 8898. Register the address with that port in your Spotify app. A value that is not a number from 1 to 65535 counts as unset; a development copy writes a warning in its log.

When the port cannot be used, Elepé takes a free one.

## Two copies of Elepé

The released app and a development copy are separate. Each has its own folder for the database (`elepe.db`), the preferences (`preferences.json`) and the [log](#the-log), and its own login in the OS credential store.

| Copy | Folder on Windows | Login |
| --- | --- | --- |
| Release | `%LOCALAPPDATA%\x8ar.elepe` | `elepe` |
| Development | `%LOCALAPPDATA%\x8ar.elepe.dev` | `elepe-dev` |

A new development copy starts with an empty shelf and asks for a login. The command that builds a program decides which copy it is:

| Command | Copy |
| --- | --- |
| `pnpm tauri build`, with or without `--no-bundle` | Release |
| `pnpm tauri dev`, with or without `--release` | Development |
| `cargo run` or `cargo build`, with or without `--release` | Development |
| `cargo test` | Development. Tests never open either folder |

Adding `--config src-tauri/tauri.opaque.conf.json` changes only the window, not the copy.

Do not guess the copy from the path of a program. `cargo build --release` writes `target/release/elepe.exe`, the same path as `pnpm tauri build`, and that program is a **development** copy. It loads the UI from the dev server, so it shows no UI without it.

Both copies drive the same Spotify player, so do not play from both at once.

Elepé 1.0.0 kept its files in `%APPDATA%\dev.elepe.app`. Newer builds do not read, move or delete that folder.

## Logging out and deleting everything

"Log out" in Settings asks what to do. "Keep my shelf" deletes the login and nothing else. "Delete everything" asks again, and then, in this order:

1. The record goes back in its sleeve, also while a side plays, and the history still waiting is written.
2. Elepé waits up to 10 seconds for the reads of Spotify that would be stored, and holds the next ones back (`StoreGate`).
3. The copies in `backups` go, then every row of the shelf and the history. The file is rewritten, so that no deleted row can be read in it. A file in `backups` that Elepé did not make stays.
4. The web view forgets the covers it kept.
5. The login goes, last. After a failure, or a close half way, the listener is still connected and can ask again.

The Client ID, the display preferences, the update choices, the log and the quota pauses stay. None of them says what was listened to. The folder of 1.0.0 is not touched. A login that Spotify ends deletes nothing.

## The display preferences

`preferences.json` holds four choices: always on top, the accessible font, the CRT effect and the window size. Each copy of Elepé has its own, in its own folder.

- Each choice is read on its own. A missing key, or a value that is not understood, gives the default of that choice only.
- A save reads the file again and writes only the choices the listener changed, plus any key the file lacks. Other keys and values stay, also those of another version. The order of the keys and the spacing may change.
- A file that exists and cannot be read is never replaced. When another program holds it, Elepé tries again for 250 ms at most.
- A file that is not a JSON object at all, for example after a hand edit with one comma too many, gives the defaults. Before the next save writes a new one, it is renamed to `preferences.unreadable.json` in the same folder. Elepé never reads that copy. Only one is kept: a later one replaces it.

To get a kept file back, close Elepé, repair it and rename it to `preferences.json`. The [log](#the-log) says when a file or a choice was not understood.

## The log

Each copy keeps a small log in the `logs` folder of its own folder, to be read and sent with a bug report. Nothing sends it anywhere.

| Copy | Log on Windows |
| --- | --- |
| Release | `%LOCALAPPDATA%\x8ar.elepe\logs\elepe.log` |
| Development | `%LOCALAPPDATA%\x8ar.elepe.dev\logs\elepe.log` |

"Open log folder" in Settings opens the folder of the copy you are in, and says so there when it cannot. If the app does not start, paste the folder into the address bar of Explorer. `elepe.1.log` and `elepe.2.log` beside it are older, the second one the oldest. No file is larger than 512 KB.

A line is the time in UTC, the level, a fixed sentence and a few fields:

```text
2026-10-08T12:34:56.789Z INFO Elepé started version=1.1.0 copy=release windows=10.0.26100.4652
2026-10-08T12:35:10.012Z WARN shelf sync failed kind=Network
2026-10-08T12:41:02.345Z INFO Elepé closed
```

A run that has a start line and no exit line ended in a crash or was forced to close. A panic leaves a line of level `ERROR` with the place it happened at, cut to the crate and the path inside its `src` folder:

```text
2026-10-08T12:40:00.000Z ERROR panic at tauri-2.12.1/src/app.rs:1444
```

The message follows the place only when it is a fixed string: a message built from values could quote any of them.

It holds what failed and why, as kinds and codes: logins and logouts, refused requests, the shelf, the player and the start of the app. It never holds tokens, the Client ID, the account name, user paths, album or track IDs, titles or artists, or the text of an error. Lines of third-party libraries never reach it. The level is information and above, and no setting or environment variable changes it.

A log that cannot be written never stops the app. The lines are lost, and the next line that can be written says how many.

In code, write lines with `tracing` as usual, with a fixed sentence. A field is written only when its name and the shape of its value are on the list in `src-tauri/src/log/fields.rs`, and `src-tauri/tests/log_lines.rs` and `log_leaks.rs` guard the rest.

## Released database schemas

The listener's database outlives the program that made it, so a database of any released schema, from schema 3 on, must open with every row and end up like a new one. `crates/elepe-store/tests/released_schemas.rs` guards this.

- A **released script is never edited**, not even a comment. Every schema change goes in a new script in `crates/elepe-store/src/migrations/`, which raises the schema number. The test keeps the SHA-256 of every script, and a value may change only if that script was never released.
- A **fixture**, `crates/elepe-store/tests/fixtures/schema-<n>.sql`, is a frozen database of one released schema: its `CREATE` texts as SQLite stored them, invented rows in every table and `PRAGMA user_version`. The tests need one for each schema from 3 up to the one before the newest, and never edit one.

To add a script, first make the fixture of the schema it replaces:

1. Make a throwaway worktree at the tag that released that schema, outside the repository: `git worktree add --detach <folder> <tag>`.
2. In it, write a temporary test in `crates/elepe-store/tests/` that calls `Database::open` on a path in a temporary folder and writes out the `sql` column of `sqlite_schema`, in `rowid` order, skipping the rows that have none.
3. Copy those texts unchanged into the new fixture. Write the rows by hand, with invented names, and end with `PRAGMA user_version = <n>;`. Never take anything from a real database. Keep LF line endings.
4. Delete the temporary test and run `git worktree remove <folder>`.

Then add the new script and its fingerprint. A failing test prints the value to add.

## The encryption of the database

`elepe.db`, its write log and the copies in `backups` are encrypted with SQLCipher, under a random key that each copy of Elepé makes on its first start. The key is in the OS credential store, as `database-key.elepe` for the release copy and `database-key.elepe-dev` for a development one. **Without it nobody can read the files**, so a folder copied to another computer does not open there.

- A start with a database and no key, or with a credential store that does not answer, fails with `code=NoKey` and changes no file. `kind` says which it was: `Missing`, `Store`, `Shape` (the entry holds something else), or `Random` and `NotKept` on a first start.
- SQLite gives the same answer for a broken file, one of another key and one with no encryption. All three are `Damaged`.
- To look inside one by hand, open it with SQLCipher 4 and give the key first: `PRAGMA key = "x'<the 64 digits>'";`. Never write the key in a file, a command or an issue.
- To begin again without the old key, close Elepé, move `elepe.db`, `elepe.db-wal`, `elepe.db-shm` and `backups` to another folder, and open it. With `kind=Shape`, also remove the entry in Credential Manager.
- Windows keeps the entry in the user's profile. On a work account whose credentials roam, two computers would share one entry, and the key of one could replace the key of the other. Accepted: the library for credentials offers no other way.

A database made by a build before the encryption does not open. Close Elepé and convert it, naming the copy:

```bash
cargo run -p elepe --example encrypt -- development   # or: release
```

The old file stays beside the new one as `elepe.db-plain`, with its working files. Delete them once you have seen your shelf and history. Copies in `backups` are not converted, and "Delete everything" does not know the `-plain` files.

If the tool is cut short, nothing is lost: every row is in the `-plain` files, or still in the old ones. If there is no `elepe.db`, do not open Elepé. Give each `elepe.db-plain`, `elepe.db-plain-wal` and `elepe.db-plain-shm` its name without `-plain`, delete `elepe.db-encrypted`, and run the tool again.

## Copies of the database

Before a schema change on an existing database, Elepé puts a copy of it in `backups`, inside the [folder of that copy](#two-copies-of-elepé), and only then changes it. A new or current database makes none.

- A copy is named `elepe-schema-<n>-<UTC time>.db`, with `-2`, `-3` and so on when the name is taken. `<n>` is the schema it holds.
- It gets that name only after it was read back, checked and saved to disk. `elepe-unfinished.db` is a copy that was cut short: Elepé removes it before the next one.
- **All copies are kept.** Elepé never deletes one. An update that fails on every start keeps one copy, not one for each start: a new one that holds the same as another is removed. Their bytes always differ, so their rows are compared.
- Each holds the shelf and the listening history.

To go back after an update that went wrong:

1. Close Elepé.
2. Move `elepe.db`, `elepe.db-wal` and `elepe.db-shm`, those that are there, to another folder. **Move all of them together, and do not delete them.** A `-wal` left behind would be read as part of the file you put back.
3. Copy the file you want from `backups` into the data folder, and name the copy `elepe.db`. The one in `backups` stays.
4. Open a version that reads that schema, on the same computer, where the key is. A newer one updates it again.

The copy holds what was there before the update, so what was played after it is only in the files you moved. 1.0.0 looks in its own old folder, so these steps are for 1.1.0 and later.

To delete your shelf and history, close Elepé and delete `elepe.db`, `elepe.db-wal`, `elepe.db-shm` and the `backups` folder. The preferences and the log are other files, and they stay.

## A start that fails

A release copy has no console, so a start that cannot go on shows the system's own dialog and ends: when the app cannot be built, there is no data folder, the window cannot be created, the database cannot be opened or brought up to date, or something panics on the main thread before the window is shown. The box says why in plain words, gives the releases address so that the newest version can always be downloaded, and names one folder, with `%LOCALAPPDATA%` in place of the user's folder. That folder and the address are links in Windows' task dialog; `build.rs` delays the loading of the common controls, so that a binary with no version 6 of them still starts and shows the same words in a plain message box.

- For a database, it says that Elepé did not delete anything and names the data folder, where the database is. No window is shown and Spotify is not set up. The log has the case, such as `code=Newer`, and then `Elepé could not start code=Database`.
- For the other failures it names the log folder. With no data folder there is no log, so that box gives only the reason and the address.

Spotify settings that cannot be used show no box: the window opens and says so. So does a database that fails later, with the window already open.

A screen that stays blank or breaks has a box of its own, with the same links: "Elepé could not show its screen.", what to do, and the releases address. The screen says when it has been drawn and when it fails. A release copy shows the box when it has heard nothing 20 seconds after its window was shown, or as soon as it hears of a failure, and never twice in a run. Closing the box closes Elepé as a normal close does, unless the box was for the wait and the screen has arrived since. The log has `the screen was not ready in time` or `the screen reported that it failed`. With "always on top" chosen, the window is taken out of the topmost ones when the box opens: it is transparent, and over a blank screen it would cover the box unseen. If Elepé stays open, the window gets the choice as it is by then. The saved choice is never written for this. A development copy writes what the screen says and shows no box, because a stop in a debugger or a slow build server would look the same. Nothing notices a web process that dies later without a word, or a screen that is drawn and does not answer.

`cargo test -p elepe --test start_box -- --ignored` shows each box, one after another, the screen's first.

For this, both Tauri config files set `"create": false` and `src-tauri/src/lib.rs` creates the window itself.

## Updates

A release copy can update itself, with a yes from the listener.

- **What shows:** with a new version, a key left of the gear in the top bar, and "Updates" in Settings lights up. The word beside the key shows for 8 seconds, the first time in a run. Nothing opens by itself.
- **Before each version:** write its news in `NEWS` of `ui/src/features/update/updateTexts.ts`, at most four short points. A version without them offers no "What's new".
- **Full notes:** the key on that page opens `https://github.com/x8ar/elepe/releases/tag/v` and the installed version. Every release has to be tagged `vX.Y.Z` and carry its part of the changelog.

- **When:** 10 seconds after the window is shown, then once 24 hours have passed since the last look.
- **Where:** `https://github.com/x8ar/elepe/releases/latest/download/latest.json`, and no other address. While nothing is published there, the address answers "not found": the look fails, the log has `a look for an update failed code=BadAnswer`, and Elepé does nothing else.
- **What is sent:** a plain request. GitHub sees the listener's IP address and the time, as with any request, and a user agent that names the updater library. Nothing about the listener or the copy goes with it.
- **What is run:** nothing without a yes. The whole file must pass the signature check, and the signature must carry the offered version.
- **A development copy** never looks. It has no source of updates, no timer and no updater plugin, so `pnpm tauri dev` and the tests cannot reach the address.
- **What is kept:** `update.json` in the folder of the copy, with the time of the last look, the skipped version, and the version whose news were seen. A first install writes its own version there, so that only an update has news to tell.

The settings are in `plugins.updater` of `src-tauri/tauri.conf.json`. `src-tauri/src/config_tests.rs` fails when anything in that section differs, because installed copies can never be told another address or key.

### The signing key

Updates are signed with a key made once with `pnpm tauri signer generate`, with a password. The private half is kept in two places, with the password apart from both. It is never in the repository, and nobody but the maintainer handles it. **Without the key or the password, installed copies can never be updated again.**

The public half is in the settings, and a copy of it is in `src-tauri/tests/fixtures/release-key.pub`. Beside it, `release-key-check.txt.sig` is a signature of `release-key-check.txt` made with the real key, so a test can tell that the settings hold that key and no other. That signature carries no version, so no copy would take it as an update.

Only the `sign` job of the release workflow uses the private key, on the finished installer (see [Making a release](#making-a-release)). `pnpm tauri build`, `pnpm tauri dev` and the tests do not. The `installer` job of CI signs while it builds (`--config src-tauri/tauri.release.conf.json`), with a key made for the run, whose public half replaces the real one for that build.

### Changing the key

It needs the old key: if that one is lost, no installed copy can be reached. A copy only sees the latest release and only trusts the key inside it, so one that misses the change would refuse every later update. The way out is a **bridge**, a release with another address:

1. **The bridge** has the new public key and a new address (`latest-2.json`) in `plugins.updater`, and is signed with the **old** key. It carries `latest.json` and `latest-2.json`, both of the bridge.
2. **Every release after it, forever,** is signed with the new key and has its own `latest-2.json`. Its `latest.json` is a copy of the one of the bridge, so an old copy goes through the bridge first.

The script takes one key and writes one address today, so both steps need a change in `ui/scripts/release/cli.mjs` and in the files of the draft. The tags `v1.3.0` and `v1.4.0` of `x8ar/elepe-rehearsal` have it done, and an installed 1.1.0 went through both. The bridge, and its files, can never be deleted.

### Signed versions

`requireSignedVersion` is on: a copy refuses a file whose signature does not carry the version on offer, so an old release cannot be offered again as a new one. CI checks that the build writes it, and the release workflow checks the one of the file it publishes.

If the final release turns out not to carry it, the approved fallback is to ship with the option off. That is the maintainer's decision, and it changes the spec, the setting and its test together. Files must still be signed with our key.

### Accepted and open

- **The temporary file.** The updater checks the file in memory, writes it to the temporary folder and starts it. Something that replaces it in between could replace Elepé itself, which is installed for the user, so this is accepted.
- **The installer stays behind.** Each update leaves one installer in the user's temporary folder. Windows cleans it in its own time.
- **Proxy, to decide before the first installer.** The updater does not read the proxy settings of Windows, and neither do the calls to Spotify. Only the proxy environment variables are read. Copies already given out cannot be changed.
- **TLS.** The first look makes `ring` the default TLS provider of the process. The Spotify clients are built at start, before that, and keep their own. One built later would use `ring`.

### Still to prove by hand

No test starts a real update. On 2026-12-29 one was done by hand from `x8ar/elepe-rehearsal`, on a clean Windows: 1.1.0 updated to 1.2.0 with a real download and opened again by itself, and the first screen was ready in 6 of the 20 seconds. With a full disk, and with the installer blocked by a denied permission, Elepé said so and went on; closing it right after the yes ended in the new version. A real antivirus, Smart App Control and a slow disk were not tried. Before 1.1.0 ships:

- **While a side plays:** the update is refused. The tests cover it, and nobody has seen it on a release copy with Spotify playing. After an update there, nothing plays.
- **Step 9, the privacy page:** it must say that each look shows GitHub the listener's IP address.

## Making a release

`.github/workflows/release.yml` does the work when a tag `vX.Y.Z` is pushed. It checks the tag, builds the installer without any secret, signs the finished file in a job of its own, checks that signature with the key of the settings, and leaves a **draft**. Nothing is published from a developer's machine.

GitHub takes the accent off file names, so the installer is published as `Elepe_X.Y.Z_x64-setup.exe`, the name `latest.json` gives.

### Once, by the maintainer

In the settings of the repository. All three are in place since 2026-12-30:

1. An environment called `release`, with the maintainer as required reviewer, limited by a rule of type **Tag** to `v*`. Leave "Prevent self-review" off, or nobody could approve, and do not let administrators skip the rules.
2. In that environment, not in the repository, the secrets `TAURI_SIGNING_PRIVATE_KEY` (the content of the key file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
   In a terminal of your own, and never by writing the password in the command. The second one asks for it and does not show it:

   ```powershell
   Get-Content -Raw "<path of the key file>" | gh secret set TAURI_SIGNING_PRIVATE_KEY --env release --repo x8ar/elepe
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env release --repo x8ar/elepe
   gh secret list --env release --repo x8ar/elepe   # names only
   ```

3. Immutable releases, so that the files of a published release cannot be changed.

### Each release

1. In a pull request: the version in `Cargo.toml` and `Cargo.lock`, the date of its part of `CHANGELOG.md` (`## X.Y.Z (YYYY-MM-DD)`), and its news in `updateTexts.ts`.
2. Merge it, and wait for CI to pass on `main`.
3. On that commit, run `node ui/scripts/release/cli.mjs check vX.Y.Z`. **A tag cannot be moved or deleted**, so a wrong one costs its number.
4. `git tag -a vX.Y.Z -m "Elepé X.Y.Z"` and push the tag.
5. Approve the `release` environment when GitHub asks, only for your own tag and only if "The tag can be released" passed in that run. **The approval gives the key to the workflow of that tag**, and a tag on another branch would bring its own workflow. If a job fails for a reason outside the code, run it again. If "Leave a draft" failed, first delete the draft it may have left, never the tag.
6. Read the draft: the notes, the installer, its `.sig` and `latest.json`. Do not publish it with a file missing. Publish it **as a pre-release**. Installed copies are not offered it.
7. Install it from there and use it.
8. Take the pre-release mark off and set it as the latest release. From then on every copy is offered it.

A release that went wrong is fixed with a higher number. Marking it as a pre-release again only protects the copies that have not updated. The latest release must always carry `latest.json`, or every look fails.

## Building the installer

```bash
pnpm -C ui build   # once, as above
pnpm tauri build
```

The installer is written to `target/release/bundle/nsis/`, with the version in its file name. It installs for the current user and needs no administrator rights. The installed app is a release copy: it asks for your Client ID the first time and reads no variable.

### What uninstalling keeps and deletes

The uninstaller's page has one box, "Also delete my shelf, history, settings and Spotify login", unticked by default. When it is ticked, a second question comes before anything is touched, with No as the answer of the Enter key.

| Uninstall | The shelf folder and the Spotify login |
| --- | --- |
| Box unticked | Kept |
| Box ticked, then No | Kept. The program is still removed |
| Box ticked, then Yes | **Deleted**: the shelf, the listening history, the preferences, the log, the copies in `backups` and the `elepe` login |
| Silent (`/S`), passive (`/P`) or during an update (`/UPDATE`) | Kept, and nothing is asked |

Installing over an existing copy keeps both too, unless you let the old uninstaller run, tick its box and choose Yes. The development copy's folder and login, the old `%APPDATA%\dev.elepe.app` folder and your environment variables are never touched.

### The installer's own files

They are in `src-tauri/windows/`, and all of them are plain ASCII:

| File | What it is |
| --- | --- |
| `hooks.nsh` | The second question, and the removal of the login and the key of the database |
| `English.nsh` | Every text of the installer. It replaces the file of the Tauri CLI, so it holds all of them |
| `check-installer.ps1` | The `installer` job in CI: installs the built installer, installs a higher version over it as an update does, uninstalls it and checks the hooks |
| `hooks-test.nsi` | A small program the check builds, to run the hooks without the uninstaller |

**Never run `check-installer.ps1` or `hooks-test.nsi` on your own machine**, and do not work around their refusal. Every release build shares the released app's login and the key of its database, and both delete them. They are meant for a CI runner that is thrown away afterwards. Try an installer you built yourself only in a second Windows account or in Windows Sandbox.

The `installer` job runs on `main`, when started by hand, and in a pull request that changes packaging. It uploads nothing.

**After upgrading the Tauri CLI**, compare `English.nsh` with `crates/tauri-bundler/src/bundle/windows/nsis/languages/English.nsh` in the Tauri repository, at the tag of the new CLI version. CI fails when a text is added, removed or renamed, but it cannot see that the words of a text we only copied have changed. Three texts are ours on purpose: `deleteAppData`, `olderOrUnknownVersionInstalled` and `newerVersionInstalled`.

## Third-party notices

`THIRD-PARTY-NOTICES.txt` holds the copyright lines and licence texts of everything that ships: the Rust crates of the Windows build, SQLCipher and OpenSSL, the Rust standard library, the WebView2 loader, the npm packages of the UI, the build tools that put code into it, the fonts, and what the installer and `uninstall.exe` carry of others: NSIS with its plugins, `nsis_tauri_utils` and the Tauri installer script. It is generated and committed. Never edit it by hand. The installer ships it beside the program, with `LICENSE` as `LICENSE.txt`.

Run this after any change of `Cargo.lock`, the UI packages, a font, the Rust version or the Tauri CLI:

```bash
cargo install cargo-about --version 0.9.3 --locked --features cli   # once
pnpm install
cargo fetch --locked                                                # the generator uses no network
pnpm notices                                                        # writes the file
pnpm -C ui notices:check                                            # fails if the file is stale
```

The `notices` job in CI runs the last command on Ubuntu, in every pull request that changes the program.

| When the generator or a test stops | Do this |
| --- | --- |
| A licence that is not on the list in `about.toml` | Read it. Add it only if it asks for no more than to keep its notice. For a copyleft or unclear licence, do not add it: drop the crate or ask |
| A new package in `ui/package.json` | Add it, and its own dependencies, to `NPM_PACKAGES` in `ui/scripts/notices.mjs`, each with its licence file |
| A new version of `webview2-com-sys` | Find the SDK it carries, copy `LICENSE.txt` of that NuGet package to `ui/scripts/notices/webview2-loader.txt`, and change the two versions in `notices.mjs` |
| A new version of `libsqlite3-sys` or `openssl-src` | Copy the licence file of the SQLCipher or OpenSSL it carries to `ui/scripts/notices/`, and change the versions in `notices.mjs` |
| A new font | Add it in `uiNotices` of `ui/scripts/build-notices.mjs`, with its copyright line and licence text |
| A new version of `@tauri-apps/cli` | Look again at what the installer carries, as below, then change the versions in `notices.mjs` |
| A new Vite major version or build plugin | Look for its code in `ui/dist`; add its package and licence files to `BUILD_HELPERS` |
| A new version of cargo-about | Change `CARGO_ABOUT_VERSION` in `notices.mjs`, the command in the workflow and the one above |

The installer is built by the Tauri CLI, which downloads NSIS and its own plugin. After an upgrade of the CLI:

1. In `crates/tauri-bundler/src/bundle/windows/nsis/mod.rs` of the Tauri repository, at the tag of the new CLI, read the versions of NSIS and `nsis_tauri_utils` it downloads.
2. Copy each licence text word for word into `ui/scripts/notices/`, in a commit of its own that says where it is from:

   | File | Source |
   | --- | --- |
   | `nsis.txt` | `COPYING` of that NSIS, in `%LOCALAPPDATA%\tauri\NSIS` after a build |
   | `nsis-tauri-utils.txt` | `LICENSE_MIT` of `tauri-apps/nsis-tauri-utils` at the tag of that version |
   | `tauri-installer-template.txt` | `crates/tauri-bundler/License-MIT.md` of the Tauri repository at the tag of the CLI |

3. In the generated `target/release/nsis/x64/installer.nsi` and `utils.nsh`, look for the plugins they call (`name::function`) and for new files that go into the installer. NSIS's own headers add the calls to `StartMenu` and `LangDLL`. The text above the last part of the notices names the plugins, in `renderNotices`.

After an upgrade of Rust, cargo-about or a crate, read the changes of the file. A crate that ships no licence file gets the standard text and a line that says so.

## Smoke tests

These examples talk to the real Spotify Web API and use the development login (`elepe-dev`), the same one as a development copy of the app. They never touch the released app's login, and they print no titles or artists.

### Login

1. Run `cargo run -p elepe-spotify --example login`. It opens your browser, completes a real PKCE login, keeps the refresh token of the development login in the OS credential store and prints only the display name and how long the access token stays valid.
2. `cargo run -p elepe-spotify --example login -- --logout` removes that credential. The development copy of the app is logged out too, and the released app stays logged in.

### Shelf

After logging in once, `cargo run -p elepe-spotify --example shelf` restores the development session (it never opens a browser), reads every page of your saved albums and prints only the album count and the side layout of the first three.

Each copy of the desktop app keeps its own cached shelf in `elepe.db`, in the folder listed under [Two copies of Elepé](#two-copies-of-elepé).

### Player

`cargo run -p elepe-spotify --example player` restores the development session (it never opens a browser), reads the player once and prints only "no player", or whether it plays, whether it has an item and the progress in milliseconds. It changes nothing on the player.

### Turntable (plays audio)

```bash
cargo run -p elepe --example side -- <ALBUM> [--side A] [--driver [--from-track N]] [--play]
```

This measures what Spotify does after the last track of a side. **It plays real audio on your Spotify desktop app**, so the app must be open (idle is fine, Elepé wakes it) and the development login must exist (run the `login` example first). `<ALBUM>` is the 1-based position in your saved albums.

- Without `--play` it only prints the side layout and what it would do.
- The default **probe** plays the last 20 seconds of the side's last track straight through the playback adapter, never pausing, and samples the player every second. It reports whether Spotify carried on past the track list (autoplay leak) or stopped by itself.
- `--driver` plays the side through the real turntable driver (use `--from-track N` to start at a later track and shorten the wait), logs when the runout is detected and every pause the driver sends (`PAUSE requested`), then watches for 20 seconds that nothing plays. A side that ends by itself reaches the runout with no pause line before the tool's own final one; a pause line at the end means the player did not stop (see Crossfade below). The summary then says whether the player stopped by itself or the driver paused it, and one read-only `GET me/player/recently-played` after the watch says whether the side's last track is listed (yes with how many seconds after the drop, or no), never printing names or URIs; Spotify can list a play late, so a no is worth checking again after about 30 s.
- After each start the driver reads the player once, about 300 ms later, to check that the requested track plays. If Spotify started another track of the side, the driver primes the requested one through the album and sends the side again, once. With `--driver`, the timeline of a corrected drop shows a `play side` line, a `poll` line, a `PRIME` line, more `poll` lines and a second `play side` line; a right start shows one `play side` line and one `poll` line. The maintainer's live check of this correction is task 5.1 of `openspec/changes/side-start-reliability/tasks.md`.
- The player is paused before the tool exits. Starting a side turns Spotify's shuffle and repeat off; the tool (like the app, when the record goes back in its sleeve) puts them back as you had them.
- **Crossfade.** Spotify normally stops by itself after a side's last track (it reports the side's first track, paused at 0:00). Elepé reaches the runout without sending a pause, and Spotify lists the last track in recently played, so it reaches the History panel. This was seen with "Crossfade songs" off and on, on consecutive tracks of one album. With crossfade on the player can get stuck instead: it keeps reporting the last track as playing, frozen about a second before its end. That was seen twice, both times on tracks that do not follow each other on their album. Elepé then pauses it 1.5 s after the side's end and writes nothing, because there is no log yet, and Spotify leaves that last track out of recently played. The Web API does not expose the setting, so Elepé cannot read it. A record does not crossfade either.

## Design tokens

Design tokens live in [`design/tokens/tokens.json`](../design/tokens/tokens.json) and compile to CSS custom properties with `pnpm -C ui tokens`.
