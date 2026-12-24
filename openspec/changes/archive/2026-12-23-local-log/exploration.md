# Exploration: log, single instance, visible start failure (1.1, item 2)

Date: 2026-12-21. Paths are relative to the repository. Marks: **[V]** verified in code or a cited page, **[I]** inferred, **[U]** unknown, needs a test.

## The short version

1. Elepé has no log today. `src-tauri` installs no `tracing` subscriber, so every log call is dropped. `tracing-subscriber` is only a dev dependency of `elepe-spotify` (`crates/elepe-spotify/Cargo.toml:34`). **[V]**
2. One existing line would put the Windows user name in a log as soon as we turn logging on: the database open error (`src-tauri/src/storage.rs:38`). **[V]**
3. The login loss cannot be proven. Single instance closes only one of the likely paths. A small change to the clearing code closes another.
4. Recommended: our own small rotating writer, a panic hook, `tauri-plugin-single-instance`, and a native message box on start failure.
5. The size is about 900 to 1,200 authored lines, not the 300 to 400 estimated before. It needs four PRs.

## 1. Current `tracing` calls

All **[V]** for location, level and fields. "Safe" means no token, Client ID, account name, user path or title.

| Location | Level | Writes | Verdict |
|---|---|---|---|
| `crates/elepe-spotify/src/auth/mod.rs:253, 293, 302, 389` | debug | fixed text (browser opened, login done, logged out, refreshed) | Safe |
| `auth/mod.rs:264` | warn | unexpected state on redirect | Safe |
| `auth/mod.rs:378` | warn | refresh token rejected, clearing it | Safe |
| `crates/elepe-spotify/src/http/client.rs:227` | debug | method, path, status | **Path holds album IDs** (`library.rs:241`) |
| `client.rs:242, 253` | warn | quota, rate limit wait and retries | Safe |
| `client.rs:306` | warn | error, delay, retries | Safe: transport or 5xx errors, URL removed (`client.rs:344`) |
| `client.rs:336` | trace | method, path, headers | Authorization redacted (`http/redact.rs:55-65`); path holds IDs |
| `crates/elepe-spotify/src/library.rs:257` | debug | **album ID**, count left out | Personal listening data |
| `crates/elepe-spotify/src/playback.rs:327, 346, 366, 391` | debug | full error, player mode | May carry Spotify's own message text **[I]** |
| `src-tauri/src/commands/auth.rs:121` | debug | error kind | Safe |
| `commands/auth.rs:138` | warn | emit error | Safe **[I]** |
| `commands/preferences.rs:89, 95` | warn | window reason, save error | Safe **[I]** |
| `commands/shelf.rs:233` | debug | sync counts | Safe |
| `commands/shelf.rs:238` | warn | error kind | Safe |
| `commands/turntable.rs:254, 255` | debug, warn | put-back on exit | Safe **[I]** |
| `src-tauri/src/lib.rs:83` | error | Spotify client build error | Safe **[I]** |
| `lib.rs:143` | warn | preferences problem (file name only, `preferences.rs:119-129`) | Safe **[I]** |
| `lib.rs:238` | warn | history not written on exit | Safe |
| `src-tauri/src/runtime/driver.rs:256, 284, 316, 325, 343, 351, 395` | warn, debug, info | fixed text and error kind | Safe |
| `driver.rs:363, 371` | warn, info | side letter and track positions | Safe |
| `runtime/history.rs:89, 147, 157` | warn | error kind, status | Safe |
| `runtime/poller.rs:60` | debug | full auth error | Safe today; see the rule below |
| `poller.rs:66, 75` | debug, warn | counts, error kind | Safe |
| `src-tauri/src/storage.rs:38` | error | database open error | **LEAKS USER PATH**: rusqlite 0.40.2 puts the full path in open errors (`inner_connection.rs:93, 104`) |
| `src-tauri/src/turntable_host.rs:34` | warn | emit error | Safe **[I]** |
| `src-tauri/src/window.rs:252, 264, 270, 276, 576` | warn | move, resize, zoom, show, pin errors | Safe **[I]** |
| `ui/.../HistoryContainer.tsx:44`, `ShelfContainer.tsx:51`, `TurntableContainer.tsx:126` | console.warn | fixed text | Never reaches a file |

**Rules for new lines:**

- Never log `AuthError::Browser` text. The opener error may contain the authorize URL, which carries the Client ID and `state`. **[I]**
- Never log `HttpError::Decode` text. A serde error can quote values from Spotify's reply, such as a title (`client.rs:207`). **[I]**
- Never use `?error` on keyring errors. `BadEncoding` holds the raw secret bytes. Its display text is safe (keyring 3.6.3 `error.rs:42, 69`). **[V]**
- A panic message can quote data, for example a bad string slice. The panic hook should write the location, and the message only when it is a fixed string. **[I]**
- Album IDs are never written. Use counts and positions, in line with section 1.5 of the first installer exploration.

### Errors that are swallowed or never written

All **[V]** unless marked.

| Where | What is lost | Line needed |
|---|---|---|
| `lib.rs:93-99` | Bad config or credential store failure at start. No log call at all | error |
| `auth/mod.rs:365` | No stored login reads as "logged out" in silence. This is key for observation 1 | info |
| `auth/mod.rs:383` | Refresh failed for another reason | warn, with safe code |
| `auth/mod.rs:291, 380, 386` | Saving or clearing the token failed | error |
| `auth/mod.rs:300-302` | Logout is debug only | info |
| `commands/auth.rs:42, 56, 64` | Login, status and logout errors go only to the screen | warn, with error code |
| Shelf, history, volume and turntable commands | Errors go only to the screen **[I]** | warn with code, at one shared point (`commands/error.rs`) |
| `http/client.rs:231-236` | A 401, the forced refresh, a second 401 | info, warn |
| `runtime/poller.rs:60` | Session cannot be read | raise to warn |
| `runtime/history.rs:195` | Events dropped if the recorder task died | the panic hook covers the cause |
| Panics in spawned tasks | Release has no console (`main.rs:4`) | panic hook |

Also useful: one start line with version, identity and Windows version, and one exit line. A missing exit line then shows a crash or a kill.

## 2. Where the stored token is cleared or replaced

**[V]** for all code sites.

| Site | Action | Trigger |
|---|---|---|
| `auth/mod.rs:291` | replace | successful login |
| `auth/mod.rs:385-387` | replace | a refresh returned a new token |
| `auth/mod.rs:299-304` | clear | the "Log out" key (`SettingsView.tsx:148`, command at `lib.rs:204`), or `examples/login.rs:73` with `--logout` (development login only) |
| `auth/mod.rs:377-381` | clear | Spotify answered `invalid_grant` to a refresh |

A refresh is triggered by any API call with an expired cached token (within 60 s, `mod.rs:139`), by a 401 (`client.rs:236`), by `auth_status`, and by the poller.

**What Spotify says [V]** ([refreshing tokens](https://developer.spotify.com/documentation/web-api/tutorials/refreshing-tokens)): a replaced refresh token stops working and returns `invalid_grant`. Tokens of Dashboard apps also expire **180 days** after the user authorized, and refreshing does not extend that. So every listener will be logged out about twice a year. The log should say when it happened.

### Observation 1: the login disappeared

Cause **[U]**. Possible paths, all **[I]**:

- **Two copies overlapped.** Both load token T. One gets T2 and saves it. The other sends T, gets `invalid_grant`, and clears the store, which deletes the good T2 (`mod.rs:365-381`).
- **One copy at a time.** A copy was closed or killed after Spotify issued the new token and before `save` ran, or the reply was lost (15 s timeout, `mod.rs:85`). The next copy sends the old token.
- **Save failed** (`mod.rs:386`). The `?` returns before the new token is kept anywhere.
- **A copy ran with another Client ID.**

Two more gaps in the same code **[V]** from the code, effect **[I]**:

- The clear at `mod.rs:380` does not check that the store still holds the rejected token.
- `logout` does not take `refresh_gate`. A refresh in flight can save a token again after logout (`mod.rs:299-304` and `358-387`).

### Observation 2: nothing stops two copies

**[V]** No single instance guard exists (`lib.rs:173-224`). The refresh lock is per process (`mod.rs:202`).

## 3. What happens today when the start fails

| Step | Failure | What happens | What the listener sees |
|---|---|---|---|
| 1. `builder.build` (`lib.rs:224-225`) | Runtime or plugin setup | `.expect` panics | Nothing. No console in release (`main.rs:4`) **[V]** |
| 2. Window creation, inside `app.run` | WebView2 missing or broken | Tauri 2.11.6 creates config windows in `setup` at `Ready` (`app.rs:2524-2526`) and panics "Failed to setup app" (`app.rs:1425`). It does not reach the `.expect` | Nothing **[V]** code, real WebView2 behaviour **[U]** |
| 3. `spotify()` (`lib.rs:67-101`) | Bad redirect port, credential store | Stand-in services, no log | The window opens and shows a Spotify error (`commands/error.rs:165-212`) **[V]** |
| 4. No Client ID | Not a failure at start | Normal start | A panel naming `ELEPE_SPOTIFY_CLIENT_ID` (`AuthView.tsx:57-62`), no action key **[V]** |
| 5. Data folder (`lib.rs:177`) | Path cannot be resolved | `?` fails setup, then the panic of step 2 | Nothing **[V]** |
| 6. Database (`storage.rs:30-45`) | Cannot create, open or migrate | Log dropped, stand-ins that fail every call | The window opens; calls say "The local shelf could not be read or written." (`error.rs:248-251`). No folder, no reason. The file is not touched **[V]** |
| 7. Preferences (`lib.rs:141-144`) | Unreadable or bad | Defaults in memory, log dropped | Choices look reset **[V]** |
| 8. Show window (`window.rs:276`) | Fails | Log dropped | A process with no window **[I]** |
| 9. UI does not load | Script error | The window is shown from Rust and is transparent with no frame (`tauri.conf.json:19-22`) | Probably an invisible window **[I]**, **[U]** |

**WebView2 at install [V]:** the generated installer downloads the runtime when it is missing, and aborts with a message if that fails. It skips this during an update (`target/release/nsis/x64/installer.nsi:537-597`, from the last local build).

## 4. Log options

| Option | Size limit and rotation | On a crash | Extra dependencies | Hexagonal fit | Verdict |
|---|---|---|---|---|---|
| **Own writer + `tracing-subscriber`** | Exact: rotate by bytes, keep N | Unbuffered writes survive a panic or kill, not a power cut **[I]** | `tracing-subscriber` only | Shell only; core and adapters keep calling `tracing` | **Recommended** |
| `file-rotate` + `tracing-subscriber` | By size or lines, numbered files **[V]** | Same if unbuffered **[I]** | two crates | Same | Good second choice |
| `tracing-appender` | **Time based only** (`NEVER` default, hourly, daily) plus a file count **[V]** | Its non-blocking writer flushes on guard drop and can drop lines when full. Docs say nothing about `process::exit` **[V]** | two crates | Same | Rejected: a busy day has no size limit |
| `tauri-plugin-log` 2.10.2 | `KeepOne`, `KeepSome(n)`, `KeepAll`; default 40,000 bytes **[V]** | Writes are buffered; size is checked at flush **[V]**, so a crash may lose lines **[I]** | `log`, `fern`, `time`, a JS command | Built on `log`, we use `tracing`; structured fields would be flattened **[I]** | Rejected |

Sources: [tracing-appender builder](https://docs.rs/tracing-appender/latest/tracing_appender/rolling/struct.Builder.html), [non_blocking](https://docs.rs/tracing-appender/latest/tracing_appender/non_blocking/index.html), [tauri-plugin-log source](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/log/src/lib.rs) and [manifest](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/log/Cargo.toml), [file-rotate](https://docs.rs/file-rotate/latest/file_rotate/).

**Proposed shape:**

- Files in `<data folder>\logs\`: `elepe.log` and two older ones, 512 KB each. A subfolder keeps them apart from the database and WebView2's files.
- Fixed filter: `info` for Elepé crates, `warn` for everything else. No environment override in release, so nobody turns on library tracing by accident.
- Start the log in a tiny Elepé plugin registered right after single instance. Plugins start during `build()` (`app.rs:2440`), before windows and `setup` **[V]**. So a second copy exits before it opens the log, and there is one writer.
- Panic hook installed first thing in `run()`. No `[profile.release]` sets `panic`, so it unwinds **[V]**.
- A test that feeds known secrets and a user path through every error type and checks none reach the file.

## 5. Single instance

**`tauri-plugin-single-instance` 2.5.5** ([docs](https://v2.tauri.app/plugin/single-instance/), [Windows source](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/single-instance/src/platform_impl/windows.rs), [manifest](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/single-instance/Cargo.toml)):

- **What identifies an instance [V]:** a named mutex `{identifier}-sim` (window `{identifier}-siw`). With the `semver` feature the version is added.
- **Scope [I]:** the name has no `Global\` prefix, so it is per Windows session. Two users on one PC can each run Elepé.
- **Release and development side by side:** yes. `Identity::apply` changes the identifier before the build (`identity.rs:49-53`) and the plugin reads it from the config, giving `x8ar.elepe-sim` and `x8ar.elepe.dev-sim`. **[V]** code, live check **[U]**.
- **Second launch [V]:** finds the first window, sends its arguments and folder, then calls `cleanup_before_exit` and `exit(0)`. It waits at most 10 s for a hung first copy.
- **Our callback:** show, unminimize and focus the main window, and write one log line. Without a callback nothing happens.
- **Order [V]:** it must be the first plugin, before `tauri_plugin_opener` (`lib.rs:174`).
- **Tests:** register it only in `run()`, so `cargo test` is unaffected.

**Updater:** installing ends the app with `process::exit(0)`. Windows then frees the mutex, and the installer relaunches it (`/P /R` path in `installer.nsi`), so the new copy starts clean **[I]**, **[U]** until rehearsed. A recent plugin release also frees the lock in `cleanup_before_exit` ([changelog](https://v2.tauri.app/release/single-instance/all-versions/)) **[I]**.

**NSIS:** the installer has its own check. It asks to close a running app, then force closes it through the Windows Restart Manager; passive mode does not ask (`target/release/nsis/x64/utils.nsh:39-48`) **[V]**. A forced close can skip the put-back of shuffle and repeat **[I]**. Unbuffered log writes keep the last lines.

**Alternatives:**

| Option | For | Against |
|---|---|---|
| **Plugin** | Official, small, brings the first window forward | One more plugin |
| Lock file with `File::try_lock` in the data folder | No dependency, no `unsafe` | Cannot bring the first window forward without our own messaging |
| Own named mutex | Full control | Needs `unsafe`, which the workspace forbids (`Cargo.toml:20`) |

**Not covered:** single instance does not stop the examples and the development app from sharing `elepe-dev`, or a 1.0.0 source copy, which uses `elepe` and has no guard. **[I]**

## 6. Showing a start failure without a window

| Option | Notes |
|---|---|
| **`rfd::MessageDialog`** (Windows only target) | Native box, no webview or parent window needed **[I]** from [docs](https://docs.rs/rfd/latest/rfd/struct.MessageDialog.html); confirm live **[U]**. New dependency |
| `tauri-plugin-dialog` | Needs a running app handle, which steps 1 and 2 may not have. Its blocking call is unsafe on the main thread **[I]** |
| Direct Win32 `MessageBoxW` | Needs `unsafe`, forbidden |
| Text page in the webview | Useless when WebView2 is the failure |

**Recommendation:** two nets.

- Handle what returns an error (build, data folder): log it, show the box, exit. This replaces the `.expect` and the `?`.
- The panic hook covers everything else until the window has been shown, including step 2.

Showing a box from inside a panic on the event loop thread needs a live test **[U]**. If it misbehaves, set `"create": false` on the window in `tauri.conf.json` and create it in `setup`, which turns WebView2 failure into a normal error.

The box says that Elepé could not start, gives a short reason without internal text, and shows the log folder. The Settings key cannot help here, because there is no window. A bad database stays as it is today (the app opens); its clear message belongs to the database safety change.

## 7. The Settings key

- **UI:** one key in `ui/src/features/window/SettingsView.tsx`, wired in `TopBarContainer.tsx`, plus one row in `settingsRows` (`settingsLayout.ts:15-18`).
- **It fits [V]:** rows take 130 of 206 art pixels at the largest text (`settingsLayout.test.ts:11, 21`). One key adds 20.
- **IPC:** one command with no arguments, for example `log_folder_open`, through `ui/src/ipc`. The path is fixed in Rust, which calls the opener plugin.
- **Capability:** add the command to `build.rs:11-33`, `generate_handler!` (`lib.rs:201-223`) and `allow-log-folder-open` in `capabilities/default.json`. No filesystem or opener permission for the webview **[I]**. "No filesystem access" in that file stays true.
- **Failure:** a short message on the display.
- **Maintainer approval:** key label, position, and how it looks over the platter and over the shelf. No new sprite is needed **[I]**. The box wording is also worth approving.

## 8. Later changes

| Change | Interaction |
|---|---|
| Database safety | Uses this log and box for "newer", "locked", "corrupt" and the backup. It should log schema versions and error codes, never the raw error text with its path |
| Client ID setup | Never log the ID. The token store key will not change, so log "Client ID changed" without the value. A wrong ID returns `invalid_client`, which should not clear the login (today it does not) |
| Updater | Log check, download, verify and install. Call the put-back before install; `process::exit` skips `RunEvent::Exit`. Do not enable `semver` |
| Uninstall box | Logs are in the data folder, so the box removes them too and the default keeps them **[I]**. The stored login is in the Windows credential store and probably survives either way **[U]** |
| Docs | `docs/development.md:129` ("there is no log yet") needs updating. It is now accurate, so item 154 of the first exploration is out of date on that point **[V]** |

## 9. Size and PR split

Authored lines outside `openspec/`, tests included. Estimates **[I]**.

| PR | Contents | Lines |
|---|---|---|
| 1 | Log writer with rotation, log plugin, filter, panic hook, fix of the path leak | 300-380 |
| 2 | Single instance, focus on second launch, start failure box | 200-300 |
| 3 | The missing log lines, safe error formatting, secret leak test, login hardening | 250-350 |
| 4 | Settings key, command, capability, docs | 150-220 |

Total about 900 to 1,200. Strict TDD covers the writer, the formatting, the login logic and the UI. The box, the second launch and the development plus release case need live checks by the maintainer.

## 10. Risks and one-way doors

**Hard to take back after the first installer:**

- **A copy without single instance.** The guard must be in 1.1.0.
- **The instance name** (identifier, no `semver`). Changing it lets an old and a new copy run together.
- **A leak in a log.** A user may already have sent the file in a bug report.
- **A start failure nobody can see.** The updater cannot repair a copy that never starts.

The log folder, file names and size can change later.

**Other risks:** logging from the panic hook must never panic; a rename during rotation can fail if another program holds the file, so the writer must carry on; a hung first copy makes new launches seem to do nothing; a UI script error stays invisible unless UI errors reach the log.

## 11. Decisions for the maintainer

1. **Harden token clearing in this change?** Options: (a) clear only if the store still holds the rejected token, and make logout wait for a running refresh; (b) log only and wait for evidence. **Recommended: a.** It is small and the fault is in the code whatever caused the observation.
2. **What may the log say about music?** (a) counts and positions only; (b) also album IDs. **Recommended: a.**
3. **Log size.** (a) three files of 512 KB; (b) three of 1 MB; (c) one of 1 MB. **Recommended: a.**
4. **What the Settings key does.** (a) open the log folder; (b) open Explorer with the current file selected. **Recommended: a**, since a report may need the older files too.
5. **Second launch.** (a) bring the running window forward; (b) exit silently. **Recommended: a.**
6. **Start failure.** (a) native box; (b) log only. **Recommended: a.**
7. **UI script errors in the log.** (a) later; (b) now, with one more command. **Recommended: a**, noted in `docs/v2-ideas.md` or a later 1.1.x.

## Checked afterwards (2026-12-21)

- Spotify's 180 days are confirmed: they count from the authorization, refreshing does not extend them, and an expired, revoked or replaced token returns `invalid_grant` ([announcement, 2026-06-18](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration); existing apps since 2026-07-20).
- When a refresh returns a new token, the old one stops working. A refresh does not always return one, and the docs do not mention a grace period.
- After a network error, a timeout, a 429 or a 5xx the token may still be valid, so it must not be cleared (today it is not).

## Decisions (maintainer, 2026-12-21)

All seven approved as recommended:

1. Harden the token clearing in this change: clear only when the store still holds the rejected token, and make logout wait for a refresh in flight.
2. The log holds counts and positions only, never album IDs, titles or names.
3. Three files of 512 KB.
4. The Settings key opens the log folder.
5. A second launch brings the running window forward.
6. A start failure shows a native message box, with a short reason and the log folder.
7. UI script errors stay out of the log for now.
