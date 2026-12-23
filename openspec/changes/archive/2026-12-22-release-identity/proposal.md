# Proposal: One identity on the machine, before the first installer

Marks: **[V]** verified in this repo, in the Tauri sources it uses, or in the installer template inside Tauri CLI 2.12.1. **[I]** inferred. **[U]** not verified, needs a test.

## Intent

From 1.1.0 on, strangers install Elepé and it updates itself. The identifier, the data folder, the product name, the publisher and the installer type are then on their machines. Changing any of them later strands their shelf and history, or leaves two copies installed. Today only the maintainer has data, so this is the cheapest moment to settle them.

Three things are wrong today:

- The identifier is `dev.elepe.app` and the data is in the roaming folder. Both were decided otherwise on 2026-12-21 (`openspec/changes/first-installer/exploration.md`, section 6).
- A development copy and an installed copy would share one data folder and one login **[V]**. When Spotify rejects the stored token, `ensure_token` deletes it (`crates/elepe-spotify/src/auth/mod.rs:377-381`) **[V]**, so two Client IDs would log each other out.
- The version is written twice, in `Cargo.toml` and in `src-tauri/tauri.conf.json` **[V]**.

Success means that the identity is final, tests pin it, development cannot touch the listener's data or login, and the maintainer's shelf and history are in the new folder with nothing lost.

### Do the decided items work?

Yes, all of them. Three findings change the plan:

- **No scratch release is needed for this change.** The file name on GitHub is not part of the identity. The release workflow can rename the installer before uploading it, and `latest.json` carries the address of each file **[I]**.
- **The new identifier alone does not move the data to the local folder.** The code asks for the roaming one (`app_data_dir`, `app_config_dir`, `src-tauri/src/lib.rs:163,181`) **[V]**. It must ask for `app_local_data_dir`.
- **`Cargo.lock` also holds the number.** Cargo writes it, so it is not a second source, but the release PR must commit it.

## Scope

### In Scope

1. Identifier `x8ar.elepe`. The database and the preferences in `%LOCALAPPDATA%\x8ar.elepe`.
2. A development identity with its own folder and its own login.
3. The version in one place, the root `Cargo.toml`.
4. The product name, proved with a local installer.
5. Bundle settings: NSIS only, per user, publisher, copyright, descriptions, home page, category.
6. Tests that pin all of the above.
7. The maintainer's data, copied by hand with a backup (USER).
8. Docs that name the old folder or a log that does not exist.

### Out of Scope

| Not here | Its change (exploration, section 7) |
|---|---|
| Log file, single instance, visible start failure | 2, log |
| Database errors, backup before a migration, schema fixtures | 3, database safety |
| Windows CI, licence notices, uninstall page | 4, release build |
| Client ID screen and its texts | 5, setup guide |
| Updater, signing key | 6, update engine |
| Release CI, tag check, file name on GitHub | 8, release workflow |

There is no UI change and no schema change.

## Decisions for the maintainer

**Approved by the maintainer on 2026-12-21, all six as recommended:** 1A, 2A, 3A, 4A, 5A and the texts of decision 6.

**1. Where do the preferences go?**
- **1A (recommended): in the same local folder as the database.** One folder is easier to back up, show and remove, and the window size belongs to one machine.
- 1B: `%APPDATA%\x8ar.elepe`. It needs no code, but it leaves two folders and can roam to other machines.

**2. How does the maintainer's data move?**
- **2A (recommended): a copy by hand, once, with a backup first.** Only one person has old data, and the old folder stays untouched as a way back.
- 2B: code that migrates at start. It would ship to people who never had the old folder, and it needs rules for half-done copies and for data on both sides.

**3. How does a development copy get its own identity?**
- **3A (recommended): in code, from Tauri's own development flag.** Nobody can forget it, because every build that `tauri build` did not make is a development copy.
- 3B: a second config file passed with `--config`. It works too, but a plain `pnpm tauri dev` would open the real data if someone forgot the flag.

**4. Which copy keeps the current shelf and login?**
- **4A (recommended): the release build.** It is the copy used for listening, and the first installer will continue from it. The development copy starts empty and asks for a login once.
- 4B: the development copy. The installed app would then start from nothing.

**5. What is the product name if the accent fails the local test?**
- **5A (recommended): `Elepé` everywhere if the test passes, and `Elepe` as the installed name if it does not.** With the fallback, the window keeps `Elepé`, but the folder, the Start menu and Windows' list of apps say `Elepe`, because the installer takes all of them from one name **[V]**.
- 5B: `Elepe` from the start. It is safe without a test, but it gives up the real name where Windows shows it.

**6. Are these texts right?** The publisher and the product name form the registry key that holds the install location **[V]**, so the publisher is permanent too. Recommended, because it matches `LICENSE` and the README:

| Field | Value |
|---|---|
| Publisher | `x8ar` |
| Copyright | `Copyright (c) 2026 x8ar` |
| Short description | `A retro desktop record player for Spotify` |
| Long description | `Whole albums from your Spotify library, one side at a time.` |
| Home page | `https://github.com/x8ar/elepe` |
| Category | `Music` |

## Capabilities

### New Capabilities

- `app-identity`: who Elepé is on a machine. Requirements:
  - the identifier, and that it never changes after the first installer;
  - one local folder for the listener's files;
  - a development copy that never touches the listener's data or login;
  - one version number;
  - the installer's type, scope, name and publisher.

### Modified Capabilities

- `spotify-auth`: "Secure token storage". The login of a development copy MUST be stored apart from the listener's, and the name of the listener's entry MUST NOT change. New scenario: a rejected token in one copy leaves the other logged in.

`app-shell` ("Display preferences persist") and `listening-history` ("Persistence and migrations") do not change: they say that data survives a restart, not where it is.

## Approach

### Identity and folders

- `tauri.conf.json` gets `x8ar.elepe`. Tauri builds every app path from the identifier in its loaded config **[V]** (`tauri-2.11.6/src/path/desktop.rs`).
- The database and the preferences both use `app_local_data_dir`.
- WebView2 follows by itself. Tauri already puts it in the local folder under the identifier **[V]** (`src/manager/webview.rs:536-542`), so it will sit next to `elepe.db`. The UI keeps nothing in web storage **[V]**, so nothing there needs copying.
- Tauri's default log folder on Windows is `logs` inside the same folder **[V]**, which suits the later log change.
- The program goes to `%LOCALAPPDATA%\Elepé` **[V]**, a different folder from the data.

### Development copy

An override does change the real paths. Both ways were checked in the Tauri sources **[V]**: `--config` is merged at build time, and `Context::config_mut` lets the app change the identifier before it starts.

With 3A, one small module in `src-tauri` answers "who am I" from `tauri::is_dev()`. That flag is off only when the Tauri CLI builds for production.

| How it runs | Identifier and folder | Login entry |
|---|---|---|
| Installer, `pnpm tauri build`, with or without `--no-bundle` | `x8ar.elepe` | `elepe` (as today) |
| `pnpm tauri dev`, `cargo run` | `x8ar.elepe.dev` | `elepe-dev` |
| Examples `login`, `shelf`, `side` | none, they open no database **[V]** | `elepe-dev` |
| Tests | temporary folders | in memory, a mock, or `elepe-test` (as today) |

- `KeyringTokenStore::new()` uses the real login by default today. Each caller will have to say which login it wants, so no tool reaches the real one by accident.
- The `login` example then logs in the development copy, and `login -- --logout` no longer logs out the listener.
- Each copy keeps its own history. Both import recent plays from Spotify, but an album heard in full is logged only in the copy that played it.

### One version

- Remove `version` from `tauri.conf.json`. The app's own version and the version details of `elepe.exe` then come from Cargo's build variables **[V]** (`tauri-codegen`, `tauri-winres`), and Cargo fills them from the workspace.
- The installer's version is read by the CLI. It has code to inherit a workspace version **[V]**, but the result is **[U]**. The local installer proves it: its file name, `elepe.exe` and Windows' list of apps must all say the number in `Cargo.toml`.
- If that fails, `version` stays in the config and a test requires both numbers to match.

### Name and bundle

- `targets` becomes `["nsis"]` and the install mode `currentUser`.
- Without a publisher, Tauri would use `elepe`, the second part of the identifier **[V]**.
- Without a short description, the installer may show the crate's text, which is written for developers **[I]**.
- The licence stays in `Cargo.toml` only, because Tauri reads it from there **[V]**.
- The program file stays `elepe.exe`, with no accent, because it takes Cargo's name **[V]**.
- The installer script is Unicode **[V]**. That makes the accent likely to work, but it is not proof.

What must be settled here: the product name, the publisher, the installer type and the scope. What can wait for the release changes: the file name on GitHub, the uninstall page, licence notices and how WebView2 is installed.

### The maintainer's data (USER)

The database uses WAL mode **[V]**. Recent rows can be only in `elepe.db-wal`, and Tauri ends the process without closing the database cleanly **[I]**, so that file is normal and must travel with the others.

1. Note the album count on the shelf and the page count in the history. No titles are needed.
2. Close every Elepé, and check that no `elepe.exe` is running.
3. Back up `%APPDATA%\dev.elepe.app` whole, to a dated folder outside both locations.
4. Make sure the new folder has no `elepe.db`, `elepe.db-wal` or `elepe.db-shm`. A `-wal` file from another database can damage the copied one.
5. Copy `elepe.db`, its `-wal` and `-shm` if present, and `preferences.json` to `%LOCALAPPDATA%\x8ar.elepe`. Copy, do not move.
6. Open the release build and compare both counts and the settings.
7. Keep the old folder until 1.1.0 has been used for real. Deleting it is a separate step for the maintainer.

The installer test comes **before** this copy. No install or uninstall option can then reach the real shelf. Until the copy is done, the maintainer keeps listening with the 1.0.0 build. Every release build writes to the same `target/release/elepe.exe` **[V]**, so the 1.0.0 program must be copied to a dated folder before PR 2 is built for the first time. That copy is also the old build the rollback needs.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src-tauri/tauri.conf.json` | Modified | Identifier, no `version`, bundle settings |
| `src-tauri/src/identity.rs` | New | The two identities and which one applies |
| `src-tauri/src/lib.rs` | Modified | Applies the identity, local folder, login entry |
| `src-tauri/src/preferences.rs` | Modified | Comments that name the config folder |
| `src-tauri/src/config_tests.rs` | Modified | Pins identity, version source and bundle |
| `crates/elepe-spotify/src/auth/token_store.rs`, `auth/mod.rs` | Modified | A second entry name, no silent default |
| `crates/elepe-spotify/examples/login.rs`, `shelf.rs`, `src-tauri/examples/side.rs` | Modified | Use the development login |
| `docs/development.md` | Modified | New folder, the two copies, local installer, log statement |
| `docs/roadmap.md`, `CLAUDE.md` | Modified | The identifier is in place; which copy each command runs |

`docs/development.md` says that Elepé "writes one info line to its log" after a stuck end. That is false: the app installs no log subscriber, so every log call is dropped **[V]**. The text will say that there is no log yet.

`src-tauri/build.rs`, `src-tauri/src/storage.rs`, `ci.yml` and `README.md` need no change.

## Slices

Authored lines outside `openspec/`, tests included.

| PR | Content | Lines | Data risk |
|---|---|---|---|
| 1 | One version, product name, bundle settings, their tests, the log statement | 110-150 | None. Its installer must not be run, because it still has the old identifier |
| 2 | Identifier, local folder, development copy, login entries, examples, docs | 180-240 | A new release build opens an empty folder until the copy |
| USER | Installer test, then the data copy | 0 | The only step near real data |
| 3, only if the accent fails | `Elepe` as the installed name | under 20 | None |

The total is 290 to 390 lines, and each PR fits the 400-line budget. PR 1 goes first so that the time between the new identifier and the data copy is short.

## Testing

Strict TDD: each test below fails first.

**Automatic:**
- Config: identifier, product name (with `é` as one character), NSIS only, `currentUser`, and the texts of decision 6.
- Version: no `version` in either Tauri config or in the two `package.json` files, every crate inherits it, and the built context reports Cargo's number.
- Identity: production and development give different folders and login entries, and the production entry is still `elepe`.
- Folders: with a mock app, the database and the preferences resolve inside the local folder of the active identifier.
- Login: with the mock store, clearing one entry leaves the other.

**Live only:** the installer itself, that a real `tauri build` picks the production identity, the two logins side by side, and the data copy.

## USER tasks

1. Allow copying the 1.0.0 program aside, then the local installer build. The first one downloads the NSIS tools from the internet **[I]**.
2. Install it, before any data is copied. Check:
   - the folder, the Start menu shortcut, the name, publisher and version in Windows' list of apps, and that the app opens;
   - that installing again finds the same folder;
   - that uninstalling removes the program.
3. Copy the data, with the steps above.
4. Log in once in the development copy, then restart the release build. Both must stay logged in.

If the name changes to `Elepe` after the test, the registry key left by the first try is removed by hand.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Rows lost or a damaged database in the copy | Low | App closed, all files as one set, backup, clean target, counts compared, old folder kept |
| The accent breaks the shortcut, the folder or a reinstall | Low | Local test before anyone installs; fallback in decision 5 |
| Spotify keeps only one login per person and Client ID | Low **[U]** | USER task 4. If so, the development copy uses a second Client ID |
| The CLI does not read the workspace version | Low | Local installer check; fallback with a matching test |
| Someone runs `tauri build` to try something and opens the real data | Medium | Documented; `pnpm tauri dev` is the way to try things |
| A new build replaces the 1.0.0 program in `target/release` | High without the step | Copy the 1.0.0 program aside before building PR 2 |
| Plays made between PR 2 and the copy stay in a database that is then replaced | Low | Listen with the 1.0.0 build until the copy |
| Both copies open at once drive the same Spotify player | Medium | Already true today; documented. The single instance change treats them as two apps |

## Rollback Plan

- **Before the data copy:** revert the PRs. The old build reads the old folder, which nothing has touched.
- **After the data copy:** revert the PRs and open the old build. It shows the shelf and history as they were on the day of the copy. To keep later plays, close Elepé, back up both folders, remove the three database files from the old folder and copy the new set there. The schema is the same, so the old build can read it.
- **Login:** the listener's entry keeps its name, so it works in both directions.
- **Leftovers:** `%LOCALAPPDATA%\x8ar.elepe.dev` and the `elepe-dev` entry are harmless and can be deleted by hand.
- **After 1.1.0 is published there is no rollback** of the identity. That is why it is tested now.

## Dependencies

- The six decisions above (approved).
- For the USER tasks: Windows 11, the Spotify app, a Client ID and an internet connection.

## Success Criteria

- [ ] The release build reads and writes only in `%LOCALAPPDATA%\x8ar.elepe`, and creates nothing in `%APPDATA%`.
- [ ] `pnpm tauri dev` uses `x8ar.elepe.dev` and its own login. Logging out there leaves the release build logged in.
- [ ] The version is written by hand only in the root `Cargo.toml`. The app, `elepe.exe` and the installer all report it.
- [ ] Changing the identifier, name, publisher, installer type or scope breaks a test.
- [ ] The local installer passes USER task 2 with `Elepé`, or the fallback is in place.
- [ ] The maintainer's album count, history pages and settings match after the copy, and the backup exists.
- [ ] No document names the old folder as current or claims that a log is written.
- [ ] `cargo test --workspace`, `pnpm -C ui test`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint` and `pnpm -C ui typecheck` pass.
