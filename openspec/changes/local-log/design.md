# Design: A local log, one running copy and a start failure you can see

Marks: **[V]** verified in this repository or in the source of the crate named. **[I]** inferred. **[U]** unknown until a test or a live check. No test, build or command was run for this document; every [V] comes from reading source.

Tauri line numbers are from 2.11.6, the version in `Cargo.lock`. Section 1 upgrades it, so the points marked **(recheck)** must be read again in 2.12.

## Corrections to the proposal

| Proposal | What the source says | Consequence |
|---|---|---|
| `tauri-plugin-single-instance` 2.5.5 is one more dependency | It needs `tauri` 2.12; the lock has 2.11.6 **[V]** | A Tauri upgrade comes first, as its own PR (section 1) |
| Tauri panics when it cannot create the window | `build()` can return `Ok` for a window that was never created. The error only goes to `log::error!` (tauri-runtime-wry 2.11.4, `lib.rs:235-255`, `301-350`, `4077-4084`) **[V]** | No panic to catch. We create the window ourselves and check it (section 7) |
| Five PRs | The leak rules, the leak test and the writer do not fit in two PRs of 400 lines **[I]** | Six PRs plus the upgrade (see "PR slices") |
| Rows go from 130 to 150 art px "at the largest text" | That is the pixel face. The accessible face goes from 137 to 158, and the failure line adds one more row **[V]** arithmetic | It still fits in 206 (section 9) |

## Technical Approach

The core and the adapters keep calling `tracing` and never learn where the lines go. The shell owns everything else: `src-tauri/src/log/` (rules, writer, panic hook) and `src-tauri/src/start.rs` (what stops a start, and the box).

Personal data is kept out in four layers, so that one mistake is not enough to leak:

| Layer | Stops |
|---|---|
| 1. Each error type has `code() -> &'static str` | Error text: a static string cannot carry data |
| 2. The log layer writes only listed fields, and only values of the right shape | A new field, or an error passed under a listed name |
| 3. A test reads our source and refuses formatted messages and error fields | A `{...}` in a message, which looks like a fixed one at run time |
| 4. The leak test plants secrets, runs the flows and reads the log back | Whatever got past the first three |

## Architecture Decisions

### 1. Single instance, and the Tauri upgrade

**Choice**: `tauri-plugin-single-instance` 2.5.5 with default features (`semver` stays off), after a lock-only upgrade of Tauri to 2.12.1.

| Alternative | Why not |
|---|---|
| Plugin 2.4.5, which accepts Tauri 2.10 and later **[V]** | It has no 10 s limit when the first copy hangs (added in 2.5.3), and lacks the 2.5.5 fix for a second copy that does not exit when it finds the mutex but not yet the window **[V]** changelog. The spec asks for both |
| Our own mutex or lock file | Needs `unsafe`, which the workspace forbids, or cannot wake the first copy |

`Cargo.toml` says `tauri = "2"`, so the upgrade changes the lock only. The npm side is already at 2.12.1 **[V]**. It moves tao and wry too, so it gets its own PR and a USER check of the window.

| Question | Answer |
|---|---|
| Plugin order | Single instance, log, opener. Plugins start in the order they are registered, inside `build` (`app.rs:2440`) **[V] (recheck)** |
| What the second copy does | It finds the mutex, wakes the first copy and calls `process::exit(0)` inside the plugin's own setup **[V]** (`windows.rs:79-160`). The log plugin and our `setup` never run, so it opens no log, database, preferences or login |
| What the callback does | On `MAIN_WINDOW`: `unminimize`, `show`, `set_focus`, then the fixed info line "Elepé was opened again". If the window does not exist yet it only writes the line. It sends no turntable command |
| What it must not log | Its arguments are the second copy's command line and folder, which hold user paths **[V]**. The closure names them `_args` and `_cwd` |
| Why release and development do not collide | The mutex and window names come from the identifier **[V]**, and `Identity::apply` adds `.dev` before the build (`identity.rs:49-53`) **[V]** |
| Another Windows session of the same user | Not covered, as the spec says "within one Windows session" |

### 2. The writer

**Choice**: `log/writer.rs`, our own, over a folder given as a parameter.

```rust
pub const MAX_FILE: u64 = 524_288;
pub const MAX_LINE: usize = 1_024;
pub struct Writer { dir: PathBuf, state: Mutex<State> }
struct State { file: Option<File>, size: u64, lost: u64 }
impl Writer {
    pub fn open(dir: PathBuf) -> Self;            // never fails: logging is off until a write works
    pub fn line(&self, text: &str);               // one whole line, one write_all, no buffer
    pub fn line_from_panic(&self, text: &str);    // try_lock for at most 100 ms, then gives up
}
```

Files: `elepe.log`, `elepe.1.log` (newer), `elepe.2.log` (oldest).

| Case | Behaviour |
|---|---|
| A line would cross the limit | Rotate first, then write it whole. No file passes 524,288 bytes and no line is split |
| A very long line | Cut at 1,024 bytes on a character boundary |
| Rotation | `.1` to `.2` (replaces it), current to `.1`, then a new current file |
| A rename is blocked | Stop there, lose the line, count it, try the whole rotation again at the next line. Nothing grows and nothing newer is overwritten. After the first success it writes "log lines were lost" with the count |
| Only the first rename worked | The next try finds no `.1`, which counts as done, and goes on |
| Folder missing | Created at open, and again at a failed write |
| Folder read-only, or a file where the folder should be | `file` stays `None`; every line is lost in silence; the app is not told |
| Disk full | The write error is ignored and `size` is read again from the file |
| Restart | Opens for append and takes `size` from the file |
| Someone deletes the file while Elepé runs | Lines may be lost until the next start **[I]**. Accepted |

**Why lose new lines and not old ones when a rename is blocked**: truncating the full file would erase up to 512 KB at once because of a lock that usually lasts a moment. Losing lines ends as soon as the lock does.

**Thread safety**: one `Mutex`; a poisoned lock is taken with `into_inner`. A write reaches Windows before `line` returns, so it survives a killed process, though not a power cut **[I]**.

**Line format**: `2026-10-08T12:34:56.789Z WARN shelf sync failed kind=Network`

The time is `UtcMillis::to_rfc3339()` (`crates/elepe-core/src/model/time.rs:68`) over `SystemTime`. **[V]** It already gives this format, so there is no date dependency.

**Tests**: `tempfile` folders only. Nothing in `cargo test` resolves the real data folder for writing.

### 3. The subscriber

**Choice**: `tracing-subscriber = { version = "0.3.23", default-features = false, features = ["registry", "std"] }`, with our own `Layer` in `log/layer.rs`.

| Feature left out | Why |
|---|---|
| `tracing-log` | The bridge that would bring in library lines **[V]** |
| `env-filter` | The only way an environment variable could change the level **[V]** |
| `fmt`, `ansi` | We format the line, because the rules live there |

- **Own crates only**: `Targets::new().with_target("elepe", Level::INFO)`. Targets match by prefix (`filter/directive.rs:250`) **[V]**, so it covers `elepe_lib`, `elepe_core`, `elepe_spotify` and `elepe_store`.
- **Fixed level**: a constant, in both copies.
- **Installed** by the log plugin with `set_global_default`, so tests that build a mock app are not affected.

The short list, one constant in `log/fields.rs`:

| Names | Value must be |
|---|---|
| `kind`, `code`, `outcome`, `copy` | ASCII letters and `_`, 32 at most |
| `status`, `count`, `retries`, `wait_ms`, `requested`, `found`, `total`, `added`, `removed`, `fetched`, `left_out` | A number |
| `side` | One letter |
| `version`, `windows` | Digits, letters, `.`, `+` and `-`, 32 at most |

Anything else is written as `name=(withheld)`. The visitor sends strings, debug values and errors through the same check, so an error passed as `kind = %error` is withheld too: its text has spaces or punctuation. A single plain word would pass; layers 1, 3 and 4 cover that. No digits are allowed in a word because Spotify IDs nearly always hold one.

### 4. Safe error codes

**Choice**: `pub const fn code(&self) -> &'static str` beside each error type, with an exhaustive `match`, so a new variant does not compile without a code. One rule in five places, because the core cannot know the adapters' errors.

| Type | File | Codes |
|---|---|---|
| `PortErrorKind` | `crates/elepe-core/src/ports/error.rs` | The variant name. `RateLimited` drops its wait, whose debug text would be withheld |
| `DomainError` | `crates/elepe-core/src/error.rs` | The variant name |
| `AuthError` | `crates/elepe-spotify/src/auth/` | The variant name. `Provider` becomes one of the six OAuth codes of RFC 6749 section 5.2, or `provider_other`, so Spotify's text is never copied |
| `HttpError` | `crates/elepe-spotify/src/http/` | The variant name; `Token` gives the inner code. `status` goes in its own field |
| `StoreError` | `crates/elepe-store/src/db.rs` | The variant name |

`std::io::Error` uses the debug name of `ErrorKind`. `ErrorCode` has no data, so its debug name is already safe **[V]**.

**One point for failed commands**: `IpcError::new` (`commands/error.rs:82`). Every `IpcError` goes through it **[V]**, so it writes one warning, "a command failed", with `code`. The command's name is not written, because the spec's list of allowed values does not hold it; the more exact lines beside it give the context.

#### Existing lines that change

| Location | Change |
|---|---|
| `crates/elepe-spotify/src/auth/mod.rs:293`, `:302` | debug to info |
| `auth/mod.rs:378` | Rewritten in section 8 |
| `http/client.rs:227` | Drop `path` (album IDs) and `method` |
| `http/client.rs:253` | `?wait` to `wait_ms` |
| `http/client.rs:306` | `%error, ?delay` to `code`, `wait_ms` |
| `http/client.rs:336` (trace) | Drop `path`. The redacted headers stay for `tests/redaction.rs` |
| `library.rs:257` | Drop `album` |
| `playback.rs:327, 346, 366, 391` | `%error` to `code`; drop `mode` |
| `src-tauri/src/lib.rs:83` | `%error` to `code` |
| `lib.rs:143`, `preferences.rs:119-129` | `problem` becomes a kind, not text |
| `storage.rs:38, 48-51` | `open_database` returns a typed error; the line holds its `code`. **This is the known path leak** |
| `commands/auth.rs:138`, `turntable_host.rs:34` | Drop `%error` |
| `commands/preferences.rs:89` | Drop `%reason` |
| `commands/preferences.rs:95` | `%error` to `kind` |
| `commands/shelf.rs:233` | `?report` to `total`, `added`, `removed` |
| `commands/turntable.rs:254` | `%error` to `code` |
| `runtime/poller.rs:60` | debug `%error` to warn with `code` |
| `runtime/history.rs:157` | `?status` to `outcome` |
| `window.rs:252, 264, 270, 276, 576` | Drop the error text |
| `commands/auth.rs:121`, `commands/shelf.rs:238`, `runtime/driver.rs:284, 316, 325, 351, 395`, `runtime/history.rs:89, 147, 157`, `runtime/poller.rs:75` | `kind = ?error.kind` to `kind = error.kind.code()` |

These stay as they are: `auth/mod.rs:253, 264, 389`, `client.rs:242`, `commands/turntable.rs:255`, `lib.rs:238`, `driver.rs:256, 343, 363, 371`, `poller.rs:66`.

#### New lines

| Event | Where | Level |
|---|---|---|
| Spotify setup failed at start | `lib.rs:93-99` | error, `code` |
| No stored login | `auth/mod.rs:365` | info, **once** until a login is stored again |
| Rejected refresh: cleared, or kept because a newer login is stored | `auth/mod.rs:377` | warn |
| Refresh failed for another reason | `auth/mod.rs:383` | warn, `code` |
| The login could not be saved, or cleared | `auth/mod.rs:291, 301, 380, 386` | error |
| 401 and the refresh that follows | `client.rs:231` | info |
| Second 401 | `client.rs:232` | warn |
| A command failed | `commands/error.rs:82` | warn, `code` |
| Start: `version`, `copy`, `windows` | Log plugin | info |
| Exit | `lib.rs:227-241`, after the put-back and the history | info |
| Elepé was opened again | Single instance callback | info |
| The log folder did not open | `commands/log.rs` | warn |
| The start failed | `start.rs` | error, `code` |
| Panic | Hook, straight to the writer | `ERROR` |

"Once" matters: the poller asks for the session every minute while logged out (`poller.rs:19, 58`) **[V]**, so a line each time would push the useful ones out of the file.

### 5. The leak test

`src-tauri/tests/log_leaks.rs`, a test binary of its own with one test function. `tracing` caches which lines are on for the whole process, and Tauri uses other threads, so it needs a global subscriber.

| Part | Content |
|---|---|
| Planted | Access and refresh token, authorization code, `state`, Client ID, account name, a Windows path with a user name, album ID, track ID, title, artist |
| Errors | Every variant that holds text, for all five types, through the lines that log them |
| Login flow | The real `SpotifyAuth` over `wiremock`: login, wrong `state`, browser that does not open (its error holds the address), refresh rejected, refresh failed, store that refuses to save, logout |
| Shelf flow | The real `SpotifyHttp` over `wiremock`: a sync, a reply that cannot be decoded and holds a title, a failed request whose path holds the album ID |
| Playback flow | Load, drop, a refused start, an error message from Spotify that holds the track |
| Database | A path that cannot be opened, with the planted user name in it |
| Level | Debug, so the lines below the shipped level are checked too. The only trace line (`client.rs:336`) prints redacted headers, which the layer would withhold; `crates/elepe-spotify/tests/redaction.rs` covers it. The shipped level has its own unit test |

It reads the log back and fails if:

1. a planted value is there, as written, with `/` for `\`, or URL-encoded;
2. **`(withheld)` is there.** One of our own lines should never need the safety net;
3. a line it expects is missing. An empty log must not pass.

**Why it would catch the known leak**: if `storage.rs` logs `%reason` again, the layer withholds it, and rule 2 fails. If the path goes into the message, rule 1 fails. The implementer makes both changes once, sees both fail, and records it in `apply-progress.md`.

`src-tauri/tests/log_lines.rs` reads the `.rs` files of our crates. It fails on a `{` in a `tracing` message, and on `%` or `?` in a field other than `side`, `method` and `headers`.

`wiremock` 0.6.5 is already in the lock **[V]**; it becomes a dev-dependency of `elepe`. In PR 3 the test reads an in-memory sink. PR 4 points it at the real files.

### 6. The panic hook

**Choice**: `log/panic.rs`, installed in the first line of `run()`.

| Question | Answer |
|---|---|
| Order in `run()` | Hook, builder, single instance, log, opener, `setup`. Before the log opens, the hook has no writer and writes nothing |
| How it reaches the file | A static `OnceLock<Arc<Writer>>`. It does not go through `tracing`, which may be in the middle of a line |
| Message | Only when the payload is a `&'static str`. A formatted message arrives as `String` and is not written. Cut at 200 bytes, new lines replaced |
| Place | The component before the last `src`, and what follows: `tauri-2.11.6/src/app.rs:1425`. No `src` in the path: `unknown` |
| No second panic | No `unwrap`, no indexing; write errors ignored; `try_lock` with a limit, so a panic while the writer is locked cannot hang |
| Spawned tasks | The hook runs in every thread, before tokio catches the panic **[I]**; a test proves it |
| Who sees the box | Only a panic on the main thread before the window has been shown |
| The hook that was there | Called after ours, so the development terminal still shows the panic |

### 7. The start failure box

**After the upgrade (2026-12-21)**: in 2.12.1 `build()` does return an error when the window or the webview cannot be created (tauri-runtime-wry 2.12.1, `lib.rs:319-335`, `3980-3990`) **[V]**. The design below does not change: step 3 now catches most failures, and step 4 stays as a second check. `"create": false` is still needed, because with `true` that error becomes Tauri's own panic. The three points marked (recheck) were confirmed; see `apply-progress.md`.

**Choice 1**: `rfd = { version = "0.18.0", default-features = false }`, under `[target.'cfg(windows)'.dependencies]`.

| Question | Answer |
|---|---|
| Rust | It needs 1.92; the workspace has 1.95 **[V]** |
| Manifest | Without `common-controls-v6` it calls `MessageBoxW` (`message_dialog.rs:204-213`) **[V]**, which needs none. `src-tauri/build.rs` does not change for it |
| New crates | It uses `windows-sys` 0.61, already in the lock **[V]** |
| Thread | A new thread shows it and the main thread waits. A message box runs a message loop, which on the main thread could enter Tauri's window code again **[I]**. If the thread cannot start, it is shown directly |
| Other systems | Nothing is shown. CI builds the shell on Ubuntu **[V]** |

**Choice 2**: create the window in our own `setup`. This was the proposal's fallback, and it is chosen now because the error of the normal path never reaches us (see "Corrections").

`tauri.conf.json` and `tauri.opaque.conf.json` get `"create": false`, which Tauri documents for this use (`tauri-utils` `config.rs:1928-1936`) **[V]**. Then, in this order:

| Step in `setup` | Failure |
|---|---|
| 1. `identity::data_dir` | `DataFolder` |
| 2. `tauri::webview_version()` (public, `tauri/src/lib.rs:200`) **[V] (recheck)** | `WebRuntime`. In release builds wry shows its own box when the runtime is missing (`lib.rs:4757-4766`) **[V]**; asking first keeps it to one box |
| 3. `WebviewWindowBuilder::from_config(..).build()` | `Window` |
| 4. `window.inner_size()` | `Window`. For a window that was never created the reply channel closes and this returns an error (`lib.rs:197-211`, `3367-3376`) **[V] (recheck)** |
| 5. The rest, as today | Logged; the app opens |

The database, the login and the poller start at step 5, so a failed start touches none of them.

From each failure to the box:

| Failure today | Path | Reason shown |
|---|---|---|
| `builder.build` returns an error (`lib.rs:224`) | `match` instead of `.expect`, then `start::fail(App)` | Something went wrong while it was starting |
| Data folder (`lib.rs:177`) | `start::fail(DataFolder)` instead of `?` | The folder for its data could not be found |
| WebView2 missing or broken | Step 2, 3 or 4, then `start::fail` | Its window could not be opened. The Microsoft Edge WebView2 Runtime may be missing or damaged |
| Panic on the main thread before the window shows | The hook, then the same function | Same as the first row |
| Spotify settings, database, preferences | Logged | No box |

`start::fail(failure) -> !` writes the line, shows the box and calls `process::exit(1)`. `setup` never returns an error to Tauri, so Tauri's own panic (`app.rs:1425`) does not follow. One atomic flag, taken with `swap`, allows one box, and `setup` clears it once the window is shown.

If `build` fails before the log plugin, nothing is recorded: until the single instance check has passed, this process does not know that it may write.

Suggested text (USER approval):

```
Elepé could not start.

<reason>.

The log is in this folder:
%LOCALAPPDATA%\x8ar.elepe\logs
```

The folder is built from the identifier in force, so a development copy shows `x8ar.elepe.dev`. No system error text is included.

### 8. The token fix

Everything uses the existing `refresh_gate` in `crates/elepe-spotify/src/auth/mod.rs`.

| Operation | Today | New |
|---|---|---|
| Login (`:232-295`) | Saves with no lock | The code exchange stays outside the lock. It takes the gate for `save` and `remember` only |
| Logout (`:299-304`) | Synchronous, no lock | `async`. Empties the memory at once, waits for the gate, empties it again, clears the store |
| Rejected refresh (`:377-382`) | Always clears | Reads the store again, see below |

| The store after `invalid_grant` | Action |
|---|---|
| Holds the rejected token | Clear it, `LoggedOut` |
| Is empty | `LoggedOut` |
| Holds another token, first time | Keep it, write the line, try that one once |
| Holds another token, second time | Keep it, `LoggedOut` for this request, no third try |

Network errors, timeouts, 429 and 5xx never reach this table: only `Provider("invalid_grant")` does **[V]** (`:377`).

| Order of events | Result |
|---|---|
| Old refresh in flight, login finishes, refresh succeeds | The refresh saves first and the login overwrites it. The login wins |
| Old refresh in flight, login finishes, refresh rejected | The refresh clears the old token, then the login saves |
| Refresh in flight, logout | Logout waits, then deletes whatever the refresh saved |
| A request queued behind the logout | Finds an empty store, `LoggedOut` |

**No deadlock**: the order is always `login_gate`, then `refresh_gate`. Refresh and logout never take `login_gate`. The `session` lock is a plain mutex, never held across an `await`. `AuthService` takes its `account` lock only after the backend's logout returns (`commands/auth.rs:102-103`) **[V]**.

**Longest wait**: a refresh is at most two requests of 15 s. Logout waits for that, and for any refresh queued before it.

**On exit**: the app does not wait for a pending logout. The login then stays stored, the next start is logged in, and the screen never said otherwise. Waiting would hold the window open for up to 30 s.

`logout` becomes async in:

| File | Place |
|---|---|
| `src-tauri/src/auth_backend.rs` | Trait `:32`, `SpotifyBackend` `:118`, `UnavailableBackend` `:153`, test `:358` |
| `src-tauri/src/commands/auth.rs` | `:60-65`, `:102` |
| Test fakes | `commands/auth/tests.rs:88`, `commands/shelf/tests.rs:65`, `runtime/poller/tests.rs:75` |
| New test | `src-tauri/tests/logout.rs`: the command with a held backend. It needs a mock app, which only integration tests can start on Windows (`build.rs`) |
| `crates/elepe-spotify` | `examples/login.rs:73`, `tests/auth.rs:493, 499, 518` |

### 9. The Settings key

**Choice**: the last key before "Close", under the session block. The kept row for the failure line then falls in the free space above "Close" and does not look like a hole.

| Piece | Design |
|---|---|
| Command | `log_folder_open`, no arguments, `Result<(), IpcError>`, in `commands/log.rs` |
| What it does | Takes the folder from managed state, creates it if missing, then `app.opener().open_path(..)`. That method does not check that the folder exists **[V]** |
| Error | A fixed sentence with the existing code `UNEXPECTED`, so the bindings do not change |
| Permission | `allow-log-folder-open` in `capabilities/default.json`, the command in `build.rs` and `generate_handler!`, and the pinned list in `config_tests.rs:87-112`. The webview gets no opener permission, which `config_tests.rs:140` already checks |
| UI | `logApi.openFolder` in `ui/src/ipc/client.ts`; the state in `TopBarContainer`; `SettingsView` gets `logFolderFailed` and `onOpenLogFolder` |
| Failure line | A `role="status"` paragraph, always there, one line high even when empty. Cleared by the next press and by closing the panel |
| Tab order | Accessible font, CRT effect, Window size, Log out, Open log folder, Close |

Suggested text (USER approval): "Open log folder" and "Log folder did not open". The second is about 149 art px wide in the pixel face and 147 in the accessible one **[I]**, in 172.

Heights with a session, in art px. The box holds 206. `settingsRows` always counts the kept row.

| Scale | Face | Line / key | Today | With the key | With the kept row |
|---|---|---|---|---|---|
| 2x and 4x | Pixel | 14 / 18 | 130 | 150 | **166** |
| 2x and 4x | Accessible | 15 / 19 | 137 | 158 | **175** |
| 3x | Pixel | 9 / 13 | 95 | 110 | **121** |
| 3x | Accessible | 10 / 14 | 102 | 118 | **130** |

### 10. The Windows version

**Choice**: `windows-version` 0.1.7 as a direct Windows dependency. It is already in the lock through tao and wry **[V]**, and its API is safe: `OsVersion::current()` and `revision()`. The line shows `windows=10.0.26100.4652`. The spec requires the version. Running a command to read it would be slower and is not needed.

## Data Flow

```
 elepe-core   elepe-spotify   elepe-store   commands, runtime
      \             |              |              /
       +--------- tracing::warn!(code = ...) ----+
                          |
              Targets: "elepe*", info and above
                          |
              log/layer.rs: short list and shapes
                          |
 panic hook ------> log/writer.rs ------> logs\elepe.log, .1, .2
     |
     +-- main thread, window not shown --> start.rs --> box --> exit(1)
                                              ^
 build error, data folder, WebView2 ----------+
```

## File Changes

| File | Action | PR |
|---|---|---|
| `Cargo.lock` | Modify: Tauri 2.12.1 and its family | 0 |
| `src-tauri/Cargo.toml` | Modify: the plugin and `tracing-subscriber` for tests (1c); `wiremock` and `tracing-subscriber` (3); `windows-version` (4); `rfd` (5) | 1c, 3, 4, 5 |
| `src-tauri/src/lib.rs` | Modify | 1c, 2, 4, 5, 6 |
| `src-tauri/src/instance.rs`, `src-tauri/tests/second_launch.rs` | Create: the callback and its test | 1c |
| `crates/elepe-spotify/src/auth/mod.rs`, `examples/login.rs`, `tests/auth.rs` | Modify | 1a, 1b, 2 |
| `src-tauri/src/auth_backend.rs`, `commands/auth.rs` and three test fakes | Modify | 1b, 2 |
| `src-tauri/tests/logout.rs` | Create | 1b |
| `crates/elepe-core/src/error.rs`, `ports/error.rs`; `crates/elepe-store/src/db.rs`; `crates/elepe-spotify/src/http/`, `library.rs`, `playback.rs` | Modify | 2 |
| `src-tauri/src/storage.rs`, `preferences.rs`, `window.rs`, `turntable_host.rs`, `commands/`, `runtime/` | Modify | 2 |
| `src-tauri/tests/log_lines.rs` | Create | 2 |
| `src-tauri/src/log/mod.rs`, `fields.rs`, `layer.rs` | Create | 3 |
| `src-tauri/tests/log_leaks.rs` | Create | 3, 4 |
| `src-tauri/src/log/writer.rs` | Create | 4 |
| `docs/development.md`, `docs/roadmap.md`, `docs/v2-ideas.md` | Modify | 4 |
| `src-tauri/src/log/panic.rs`, `src-tauri/src/start.rs`, `src-tauri/tests/start_box.rs` | Create | 5 |
| `src-tauri/tauri.conf.json`, `tauri.opaque.conf.json`, `src/config_tests.rs` | Modify | 5, 6 |
| `src-tauri/src/commands/log.rs` | Create | 6 |
| `src-tauri/build.rs`, `capabilities/default.json` | Modify | 6 |
| `ui/src/ipc/client.ts`, `ui/src/features/window/` and tests | Modify | 6 |

## Interfaces / Contracts

```rust
// start.rs
pub enum StartFailure { App, DataFolder, WebRuntime, Window, Panic }
pub trait Notice: Send + Sync { fn show(&self, title: &str, text: &str); }
pub fn text(failure: StartFailure, identifier: &str) -> String;           // pure, tested
pub fn fail(failure: StartFailure, identifier: &str) -> !;

/// The window steps, apart from Tauri so that each failure can be tested.
pub fn open_window<W>(
    runtime_found: impl FnOnce() -> bool,
    create: impl FnOnce() -> Option<W>,
    exists: impl FnOnce(&W) -> bool,
) -> Result<W, StartFailure>;
```

```ts
export const logApi = { openFolder: () => call<void>("log_folder_open") }; // same wrapper as the other commands
```

## Testing Strategy

| Layer | What | How |
|---|---|---|
| Unit | Rotation, blocked rename, missing and read-only folder, restart, long line | `tempfile`. A directory named `elepe.2.log` that is not empty blocks the first rename on every system. On Windows, also a file held open without sharing |
| Unit | Field list, shapes, levels, own crates only | The layer over an in-memory sink, with a scoped subscriber |
| Unit | Codes | One table per type |
| Unit | Panic place and message | Pure functions, with registry, workspace and standard library paths |
| Unit | Box text and the window steps | A fake `Notice`; closures for `open_window` |
| Integration | Token fix | The existing `wiremock` tools in `tests/auth.rs`; a delayed answer holds a refresh in flight |
| Integration | Leaks, sources | Section 5 |
| Integration | Panic in a spawned task, killed process | A child process of the test binary, with its log in a temporary folder |
| UI | Rows, tab order, failure line, focus | Vitest: `settingsLayout`, `SettingsView`, `TopBarContainer`, `client` |
| Live | Window, box, second launch, two copies, key, real log | USER procedures below |

CI has no Windows job **[V]**, so the plugin and the box are only checked on the maintainer's machine. The full gates run there before each PR.

## Threat Matrix

The change starts no shell, git or publishing command. It does touch process start, a second process and Explorer, so the real cases follow the required rows.

| Boundary | Applicability | Design response | Planned RED tests |
|---|---|---|---|
| Documentation-like paths | N/A: no path decides what is run | None | None |
| Git repository selection | N/A: no git call | None | None |
| Commit state | N/A: no git call | None | None |
| Push state | N/A: no git call | None | None |
| PR commands | N/A: no such command | None | None |
| Second launch with hostile arguments | Applicable | Arguments and folder are ignored and never logged | The callback with planted paths writes only the fixed line, and sends no turntable command |
| Opening Explorer | Applicable | The path comes from Rust; the command takes no arguments; the opener is not open to the webview | Extra arguments change nothing; the capability test lists exactly one new permission; a failure returns a fixed sentence |
| Exit from the start failure | Applicable | One flag, one box, exit code 1, nothing opened before the window exists | Two failures show one box; a panic after the window is shown shows none |
| Reading the log as an attacker | Applicable | Sections 3 to 5 | The leak test |

## PR slices

Stacked to main. Lines are authored lines outside `openspec/`, tests included, and are estimates **[I]**. Each PR runs every command in `CLAUDE.md` under "Commands".

| PR | Content | Lines | Tests that fail first | Rollback |
|---|---|---|---|---|
| 0 | Tauri 2.12.1, lock only. Recheck the marked points | 0-10 | None; existing tests, plus the USER window check | Revert the lock. Only before PR 1 |
| 1a | A rejected refresh keeps a newer login | about 310 | Newer token survives a rejection; it is tried once; no third try; a network error keeps the login | Revert. No stored format changes |
| 1b | Login and logout wait for a refresh; async logout | about 290 | Login beats an old refresh, accepted and rejected; logout during a refresh leaves nothing; memory is empty at once; no logged-out event early | Revert. No stored format changes |
| 1c | Single instance | 120-180 | The callback writes only the fixed line and sends no command; unminimise, show, focus | Revert |
| 2 | Codes, safe lines, new lines, source test | 290-380 | The source test (it fails on today's lines); code tables; "no stored login" written once | Revert, after PR 3 and later |
| 3 | Field rules, layer, leak test | 320-390 | Unknown field withheld; error under a listed name withheld; library line dropped; leak test | Revert, after PR 4. Nothing is installed yet |
| 4 | Writer, start and exit lines, docs. **The log is turned on** | 310-390 | Rotation, blocked rename, folder cases, restart, long line; leak test over real files | Revert. Files left behind are harmless |
| 5 | Panic hook, box, our own window | 310-390 | Place and message; panic in a task; no hang with the writer locked; box text without paths; window steps; one box; `create` is false in both configs | Revert. The log still works |
| 6 | Settings key | 160-230 | The command, the permission list, rows at every scale and face, tab order, failure line moves nothing | Revert. The folder can be opened by hand |

If PR 5 passes 400 lines, the hook becomes its own PR before it.

## Migration / Rollout

No data migration: no database, preference or credential format changes, and an older build ignores the `logs` folder. All nine PRs must be merged before the first installer is published, because a copy without the single instance guard can run beside a newer one.

## Live procedures

All are **USER**. Run them in the worktree, with PowerShell. The failure tests use only the development copy, never the real data folder.

**A. The window after the Tauri upgrade (PR 0). USER**

1. Close Elepé. Run `pnpm tauri dev`.
2. Check: the corners are transparent, edges are crisp, dragging works, minimise and restore keep the size.
3. In Settings, go through every window size. Turn always on top on and off.
4. If there is a second monitor or another Windows scale, move the window there and back.

**B. Second launch (PR 1c). USER**

Warning: end or close test copies only through their window. A close sent to tao's internal window leaves the process running, with no window and still holding the single instance lock.

1. Close Elepé. Run `pnpm tauri build --no-bundle`, then start `target\release\elepe.exe`. This is the released identity and shows your real shelf; nothing here is a failure test.
2. Cover its window with another one. Start the same file again: the window comes to the front and nothing plays.
3. Minimise it. Start it again: it is restored.
4. In Task Manager there is one `elepe.exe`.
5. A first copy that hangs, with the development copy only: run `pnpm tauri dev`, then start `target\debug\elepe.exe` by hand after suspending the first one in Resource Monitor (CPU, right click on `elepe.exe`, Suspend process). The second one ends by itself in about 10 seconds. Resume the first one: it works as before.

**C. Both copies side by side (PR 1b, again in PR 4). USER**

1. With the released copy open, run `pnpm tauri dev`. Both windows are open.
2. From PR 4 on: each has its own `elepe.log`, in `%LOCALAPPDATA%\x8ar.elepe\logs` and `%LOCALAPPDATA%\x8ar.elepe.dev\logs`, with one start line for each start.
3. Close both. Each log ends with an exit line.

**D. The box when WebView2 fails (PR 5). USER**

This points one terminal at an empty folder. It changes nothing in Windows and uninstalls nothing. That WebView2 obeys this variable is **[I]**; if the window opens as usual, stop and report it.

1. Close Elepé. Open a new terminal.
2. Run `$env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = (New-Item -ItemType Directory -Force "$env:TEMP\elepe-no-webview").FullName`
3. Run `pnpm tauri dev`. One box appears, in front of the other windows, with the reason about WebView2 and the folder of the development copy.
4. Paste that folder into Explorer: it opens. The last line of the log says that the start failed.
5. Close the box. No `elepe.exe` is left in Task Manager.
6. Close that terminal and delete the empty folder. Run `pnpm tauri dev` in a new one: it opens normally.

**E. The texts of the box (PR 5). USER**

The data folder comes from Windows itself, not from a variable **[V]** (`dirs` 6.0.0), so that failure cannot be caused without touching the system. A test shows the boxes instead.

1. Run `cargo test -p elepe --test start_box -- --ignored`.
2. The boxes appear one after another. Read and approve each text.

**F. The Settings key (PR 6). USER**

1. In the development copy, open Settings with no record and press "Open log folder". Explorer shows the `x8ar.elepe.dev\logs` folder, the panel stays open and nothing plays.
2. Repeat with a record on the platter, and with the keyboard only.
3. Approve the label, its place and the failure line at 2x, 3x and 4x, in both faces. The implementer provides captures of the failure line.

**G. Reading a real log (after PR 6). USER**

1. Use Elepé for a day: play a side, change sides, log out and in, close it, turn the network off for a while.
2. Open the folder with the key and read `elepe.log`.
3. Search it for your name, your Windows user name, an album you played, an artist, and `spotify:`. None may be there.
4. Say whether the lines let you tell what happened.

## Risks

| Risk | Likelihood | Response |
|---|---|---|
| Tauri 2.12 changes the window or a **(recheck)** point | Medium **[U]** | Its own PR and check A. If it fails, stop before PR 1 and decide again |
| WebView2 hangs instead of failing | Low **[U]** | Not covered: no box appears |
| The box opens behind other windows | Low **[U]** | `rfd` does not ask to be in front **[V]**. Check D |
| The same warning repeats and fills the log | Medium **[I]** | "No stored login" is written once. Check G shows whether others need it |
| A plain word passes under a listed name | Low | Codes are static; the source test and the leak test |

## Open Questions

The first three are decided. The other two wait for the live checks of PR 5 and PR 6.

- [x] **Upgrade Tauri to 2.12.1 as a separate first PR?** DECIDED by the maintainer, 2026-12-21: yes. Not 2.13, which is newer than what the npm side uses and came out on 2026-11-28. The alternative is plugin 2.4.5 with the two gaps in section 1.
- [x] **Split PR 1 in three?** DECIDED by the maintainer, 2026-12-21: yes, 1a, 1b and 1c, because the token work alone passed 400 lines.
- [x] **Six PRs plus the upgrade, instead of five?** DECIDED by the maintainer, 2026-12-21: yes, stacked to main. Five would put about 700 lines in one of them.
- [ ] **The text of the box** (section 7). Recommended: as suggested. Approve in check E.
- [ ] **The key's label, its place and the failure line** (section 9). Recommended: "Open log folder", above "Close", and "Log folder did not open". Approve in check F.
