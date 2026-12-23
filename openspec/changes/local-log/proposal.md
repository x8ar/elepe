# Proposal: A local log, one running copy and a start failure you can see

Marks: **[V]** verified in this repository or in the source of a crate it uses. **[I]** inferred. **[U]** unknown, needs a test. Background and sources are in `exploration.md`.

## Intent

From 1.1.0 on, people install Elepé on their own machines.

- **For the listener:** if Elepé cannot start, nothing appears on screen. If they open it twice, two copies share one login and one database, and one copy can delete the login the other has just renewed.
- **For whoever reads their report:** there is nothing to read. The app installs no log subscriber, so every log line is dropped **[V]**. Nobody can tell a crash from a lost login or a network fault.

Success means that a listener can find a small file, read it and send it without giving away anything personal, and that the file says what went wrong.

## Scope

### In Scope

1. A log on the listener's machine: three files of 512 KB at most, nothing sent anywhere.
2. Existing log lines made safe, missing ones added, and a test that enforces the rules below.
3. A panic hook that leaves a line in the log.
4. One running copy per identity. A second launch brings the first window forward.
5. A native message box when Elepé cannot start.
6. The token clearing fix.
7. A Settings key that opens the log folder.

### Out of Scope

- Messages for a locked, damaged or newer database, and the backup: the database safety change. The app still opens on a bad database, as today.
- Client ID entry and its texts: the setup change.
- UI script errors in the log: later, noted in `docs/v2-ideas.md`.
- The updater, telemetry, and any sending of the log.

## What the log may hold

| May | Never |
|---|---|
| Time (UTC), level, a fixed sentence | Tokens, authorization codes, login `state` |
| Version, release or development copy, Windows version | Client ID, account name |
| Error kinds and codes, HTTP status, waits and retries | User paths, the Windows user name |
| Counts, side letters, track positions | Album or track IDs, titles, artist names |

- An error's own text is never written, only its kind or code. The database open error carries the full path **[V]** (`src-tauri/src/storage.rs:38`), and a decoding error can quote Spotify's reply **[I]**.
- The log writes a field only if its name is on a short list. An unknown field is written without its value.
- Only Elepé's own crates write to it. Library text cannot be held to these rules.
- **A test enforces this.** It plants a known token, Client ID, account name, user path, album ID, title and artist in every error type and in the login, shelf and playback flows. It then reads the log back and fails if any of them appears.

## Capabilities

### New Capabilities

- `local-log`: where the log lives, its size and rotation, what it may and may never hold, which events it must record, that a log failure never stops the app, and opening the folder.
- `app-launch`: one running copy per identity, what a second launch does, and what the listener sees when the start fails.

### Modified Capabilities

- `spotify-auth`:
  - "Refresh": a rejected token is cleared only if the store still holds that same token.
  - "Logout": it waits for a refresh in flight, and no token can come back after it.
- `app-shell`: "Settings panel" gains the log key, reachable by keyboard and with no scrolling.

**Avoiding a conflict with `release-identity`**, archived at `openspec/changes/archive/2026-12-22-release-identity`. Its deltas added `app-identity` and modified only "Secure token storage" in `spotify-auth`, and both are now in the main specs. This change writes no `app-identity` delta and does not touch that requirement. The new specs refer to "the data folder of the running copy" and do not repeat the identifier. `release-identity` was archived first, so this change merges into the specs as they now stand.

## Approach

- **Writer.** Our own small writer in `src-tauri`, rotating by bytes: `logs\elepe.log` and two older files inside the data folder. Writes are not buffered, so the last lines survive a crash. If a rename or a write fails, the app carries on.
- **Subscriber.** `tracing-subscriber` with a fixed `info` level and no override in release. The core and the adapters keep calling `tracing`, so the hexagonal boundaries do not move.
- **Panic hook.** Installed first in `run()`. It writes the place, and the message only when it is a fixed string. The path of a panic inside a dependency comes from the build machine and can hold a user name **[I]**, so only the crate and its `src` part are written.
- **Single instance.** `tauri-plugin-single-instance` goes first, then the log, then the opener. A second copy exits before it opens the log. The plugin uses the identifier, so the release and development copies can run side by side. Its `semver` feature stays off.
- **Message box.** Errors that are returned (building the app, the data folder) show the box and end the app. The panic hook covers the main thread until the window has been shown. Tauri panics by itself when it cannot create the window **[V]** (`app.rs:1425` in 2.11.6). If a box from inside that panic misbehaves, the window is created in our own setup code, so the failure becomes a normal error.
- **Token fix.** All of it uses the existing refresh lock (`crates/elepe-spotify/src/auth/mod.rs`):
  - After `invalid_grant`, read the store again. Clear it only if the token is the rejected one. If it is another one, try that one once.
  - Logout takes the lock before it clears.
  - Login takes it while it saves. Today it does not, so an old refresh can overwrite or clear a new login **[V]** in code.
- **Settings key.** One key and one IPC command with no arguments. Rust knows the path, and the webview gets no file permission. The rows go from 130 to 150 art pixels at the largest text; the panel holds 267 since `panels-over-record`.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src-tauri/src/` (new log and start failure modules) | New | Writer, subscriber, panic hook, box |
| `src-tauri/src/lib.rs` | Modified | Plugin order, hook, no `.expect`, new command |
| `src-tauri/src/storage.rs`, `commands/`, `runtime/` | Modified | Safe and missing lines |
| `src-tauri/src/auth_backend.rs`, `commands/auth.rs` | Modified | Logout becomes async |
| `crates/elepe-spotify/src/` (`auth/mod.rs`, `http/client.rs`, `library.rs`, `playback.rs`), `examples/login.rs` | Modified | Token fix, safe lines |
| `src-tauri/build.rs`, `capabilities/default.json` | Modified | One command, one permission |
| `ui/src/features/window/`, `ui/src/ipc/` | Modified | The Settings key |
| `docs/development.md`, `docs/roadmap.md`, `docs/v2-ideas.md` | Modified | The log exists; the idea left for later |

## Dependencies

| Crate | Version | Why |
|---|---|---|
| `tracing-subscriber` | 0.3.23, already in `Cargo.lock` for tests **[V]** | Receives the `tracing` calls. Default features off, which leaves out colours and the bridge that would bring in library lines |
| `tauri-plugin-single-instance` | 2.5.5, from the exploration | Finds the first copy and wakes it. Doing it ourselves needs `unsafe`, which the workspace forbids |
| `rfd`, Windows only | 0.18.0, looked up on 2026-12-21 (needs Rust 1.92); pin it in the design | A native box without a window or WebView2. Calling Windows directly needs `unsafe` |

`rfd` should use the plain message box. The newer Windows dialog needs a manifest that our unit tests do not have (see `src-tauri/build.rs`) **[I]**.

## Slices

Authored lines outside `openspec/`, tests included. These are estimates.

| PR | Content | Lines | Why it stands alone | Rollback |
|---|---|---|---|---|
| 1 | Single instance and the token fix | 220-320 | Closes the known ways to lose a login | Revert. No stored format changes |
| 2 | Safe lines, missing lines, the leak test | 230-340 | The rules hold before anything is written to disk | Revert, but only after reverting PR 3 |
| 3 | Writer, subscriber, panic hook, start and exit lines, docs | 300-390 | The log exists | Revert. Files already written are harmless |
| 4 | Start failure box | 150-240 | A failed start is visible | Revert. The log still records it |
| 5 | Settings key, command, permission | 150-220 | A listener can find the log | Revert. The folder can be opened by hand |

The total is about 1,050 to 1,500 lines, more than the exploration's 900 to 1,200. The leak test now comes before the log is turned on, and the async logout reaches two implementations and three test fakes. If PR 3 passes 400 lines, the panic hook moves to PR 4.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Personal data reaches the file | Low | Rules above, field list, leak test, PR 2 before PR 3 |
| The box fails or hangs inside a panic | Medium **[U]** | Live test; create the window in our own code |
| Logging from the hook panics again | Low | The hook never unwraps and ignores write errors |
| Logout waits on a slow network, up to 15 s for one refresh | Low | The access token in memory is dropped at once. See open decision 2 |
| The first copy hangs, so a second launch seems to do nothing | Low | The plugin gives up after 10 s |
| The login loss has another cause | Medium | The log now records every clear, failed save and rejected refresh |

**One-way doors, once the first installer is out:**

- A copy published without the single instance guard, or with another instance name, can run next to a newer one.
- A leaked detail may already be in someone's report.
- A copy that cannot start cannot update itself.

The log's folder, names and size can change later.

## Rollback Plan

Each PR reverts as in the table, newest first. No database, preference or credential format changes, so an older build reads everything. After 1.1.0 is published, a fault is fixed forward with a new version, because the updater never goes back.

## USER checks and approvals

**Approvals:**

- The Settings key's label and place, seen over the platter and over the shelf.
- The box's text. Suggestion: show the folder as `%LOCALAPPDATA%\x8ar.elepe\logs`, which Explorer accepts and which keeps the user name out of a screenshot.

**Live checks:**

1. The box appears when WebView2 cannot start, and when the data folder cannot be used.
2. A second launch brings the window forward, also when it is minimised, and nothing plays.
3. The release and development copies run side by side, each with its own log.
4. The key opens the right folder.
5. The maintainer reads a real log after a day of use and finds nothing personal.

## Success Criteria

- [ ] The leak test passes, and putting the path back in the database line makes it fail.
- [ ] The log never holds more than three files of 512 KB, and the app starts even if the folder cannot be written.
- [ ] A log shows the start, the exit, each login, logout, token clear and failed refresh, and each failed command by its code.
- [ ] A panic in a background task leaves a line in the log.
- [ ] Tests show that a newer token survives the rejection of an older one, and that no token comes back after logout.
- [ ] Only one copy per identity runs, and a second launch brings it forward.
- [ ] A failed start shows the box and never ends in silence.
- [ ] The Settings panel fits without scrolling at 2x, 3x and 4x, in both faces.
- [ ] All commands in `CLAUDE.md` for tests, format, lint and types pass.

## Decisions taken after the exploration

The seven decisions of 2026-12-21 stand. These two came up while checking them against the code, and both are now decided.

1. **Where does the listener see that the log folder could not be opened?** The exploration said the display, but the open Settings panel covers it.
   - **a (DECIDED by the maintainer, 2026-12-21):** a short line inside the panel, in a place kept for it so that no key moves.
   - b: close the panel and show it on the display.
2. **What does the listener see while logout waits for a refresh?** Today the panel closes and the screen changes when the logout ends. The wait is usually short **[I]**, but can reach 15 s or more on a bad network.
   - **a (DECIDED by the maintainer, 2026-12-21):** nothing new. It is rare, and the screen never says "logged out" before it is true.
   - b: a "Logging out" line on the display.

For the tasks phase, not a product decision: the change is over 400 lines, so `ask-on-risk` needs a chain strategy. Recommended: stacked to main, as in `release-identity`.
