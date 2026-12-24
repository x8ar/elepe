# Design: A local log, one running copy and a start failure you can see

Marks: **[V]** verified in this repository or in the source of the crate named. **[I]** inferred. **[U]** unknown until a test or a live check. No test, build or command was run for this document; every [V] comes from reading source.

Tauri line numbers are from 2.12.1, the version in `Cargo.lock` since PR 0. The points that had to be read again after the upgrade were confirmed; see `apply-progress.md`.

**Refreshed on 2026-12-22**, before Phase 2, against the code after `shelf-refresh-cost`, `panels-over-record` and `player-read-pace`. No approved decision changed. Our own code is now named by function, because line numbers went stale. What the refresh found:

| Found | Where it is handled |
|---|---|
| `QuotaExceeded` carries a wait, as `RateLimited` does | Section 4, codes |
| `HttpError::Token` holds the text of the inner error, so its code could not be read | Section 4, "Three gaps in the codes" |
| The rule against `?` also stops `ErrorCode` and `ErrorKind`, and `DriverError` had no code | The same place |
| An offline start builds an `IpcError` for a command that does not fail | Section 4, "One point for failed commands" |
| Reads of the player have a task of their own, sleeps are noticed, a pause can be owed | Section 4, the line tables |
| The Settings panel is 267 art px high inside, not 206 | Section 9 |
| PR 2 is about 1,160 to 1,430 lines, not 290 to 380 | "PR slices": 2a to 2d, proposed |

## Corrections to the proposal

| Proposal | What the source says | Consequence |
|---|---|---|
| `tauri-plugin-single-instance` 2.5.5 is one more dependency | It needs `tauri` 2.12; the lock has 2.11.6 **[V]** | A Tauri upgrade comes first, as its own PR (section 1) |
| Tauri panics when it cannot create the window | `build()` can return `Ok` for a window that was never created. The error only goes to `log::error!` (tauri-runtime-wry 2.11.4, `lib.rs:235-255`, `301-350`, `4077-4084`) **[V]** | No panic to catch. We create the window ourselves and check it (section 7) |
| Five PRs | The leak rules, the leak test and the writer do not fit in two PRs of 400 lines **[I]** | Six PRs plus the upgrade (see "PR slices") |
| Rows go from 130 to 150 art px "at the largest text" | That is the pixel face. The accessible face goes from 137 to 158, and the failure line adds one more row **[V]** arithmetic | It still fits: the panel now holds 267 (section 9) |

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
| Plugin order | Single instance, log, opener. Plugins start in the order they are registered, inside `build` (`app.rs:2607`) **[V]** |
| What the second copy does | It finds the mutex, wakes the first copy and calls `process::exit(0)` inside the plugin's own setup **[V]** (`windows.rs:79-160`). The log plugin and our `setup` never run, so it opens no log, database, preferences or login |
| What the callback does | On `MAIN_WINDOW`: `unminimize`, `show`, `set_focus`, then the fixed info line "Elepé was opened again". If the window does not exist yet it only writes the line. It sends no turntable command |
| What it must not log | Its arguments are the second copy's command line and folder, which hold user paths **[V]**. The closure names them `_args` and `_cwd` |
| Why release and development do not collide | The mutex and window names come from the identifier **[V]**, and `Identity::apply` adds `.dev` before the build **[V]** |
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

The time is `UtcMillis::to_rfc3339()` (`crates/elepe-core/src/model/time.rs`) over `SystemTime`. **[V]** It already gives this format, so there is no date dependency.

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
- **In the unit tests of `elepe`** there is already one global subscriber, the per-thread `Log` of `runtime/tests/faults.rs`. A second `set_global_default` in that binary panics, so tests that read lines share that one (PR 2d moves it to a common test module), and the layer's tests use a scoped subscriber over lines of their own.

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
| `PortErrorKind` | `crates/elepe-core/src/ports/error.rs` | The variant name. `RateLimited` and `QuotaExceeded` drop their wait, whose debug text would be withheld |
| `DomainError` | `crates/elepe-core/src/error.rs` | The variant name |
| `AuthError` | `crates/elepe-spotify/src/auth/` | The variant name. `Provider` becomes one of the six OAuth codes of RFC 6749 section 5.2, or `provider_other`, so Spotify's text is never copied |
| `HttpError` | `crates/elepe-spotify/src/http/` | The variant name; `Token` gives the inner code. `status` goes in its own field, from `status() -> Option<u16>` |
| `StoreError` | `crates/elepe-store/src/db.rs` | The variant name |

`std::io::Error` uses the debug name of `ErrorKind`. `ErrorCode` has no data, so its debug name is already safe **[V]**.

**Three gaps in the codes**, found on 2026-12-22:

| Gap | Answer |
|---|---|
| `HttpError::Token` and `TokenError::Unavailable` hold a `String` with the inner error's text **[V]** | Both hold a `&'static str`, the inner `AuthError::code()`. The text is dropped where it is made, in `From<AuthError> for TokenError` |
| `code = ?self.code` breaks the source test, which refuses `?` | `ErrorCode::code()` and `io_code(&io::Error)` (in `storage.rs`, also used by `preferences.rs`) return the debug name as a `String`, and the line gets `.as_str()`. Nothing else may turn a debug text into a word |
| `DriverError` (`src-tauri/src/runtime/driver.rs`) is logged and is not in the table | `DriverError::code()`: the inner `DomainError` code, or `Stopped` |

Some comments say that an error's text is safe to log (`StoreError`, `PortError`). PR 2a corrects them.

**Waits** are written as `wait_ms`, a `u64`. An `Option` with no value writes no field **[V]** (`tracing-core` 0.1.36, `field.rs:791`).

**One point for failed commands**: `IpcError::new` (`commands/error.rs`). Every `IpcError` goes through it **[V]**, so it writes one warning, "a command failed", with `code`. The command's name is not written, because the spec's list of allowed values does not hold it; the more exact lines beside it give the context.

One place builds an `IpcError` and drops it: `ShelfService::session` maps a network error to "unknown", and the cached shelf is shown **[V]**. With the line in `new`, every offline start would record a failure that did not happen. `session` will ask the backend itself and build an `IpcError` only for an error it returns. Its answers do not change.

#### Existing lines that change

The level does not change unless the table says so. A debug line is never in the shipped log, but the rules hold for it too.

| Location | Change |
|---|---|
| `crates/elepe-spotify/src/auth/mod.rs`, end of `login` and of `logout` | debug to info |
| `http/client.rs`, `send`, "spotify response" | Drop `path` (album IDs) and `method` |
| `http/client.rs`, `send`, "Spotify rate limit; waiting" | `?wait` to `wait_ms` |
| `http/client.rs`, `back_off` | `%error, ?delay` to `code`, `status`, `wait_ms` |
| `http/client.rs`, `pause`, both quota lines | Add `wait_ms`: the pause that starts, or the wait Spotify gave, if any |
| `http/client.rs`, `transmit` (trace) | Drop `path`. The redacted headers stay for `tests/redaction.rs` |
| `library.rs`, `playable` | Drop `album` |
| `playback.rs`, `listed_devices`, `reset_modes`, `read_modes`, `restore` | `%error` to `code`; drop `mode` |
| `src-tauri/src/lib.rs`, `spotify`, "the Spotify client could not be built" | `%error` to `code` |
| `lib.rs`, `manage_preferences`; `preferences.rs`, `load` and `unusable` | `problem` holds `io_code`, not text; the field is `kind`. A file that is not valid JSON gives the kind `serde_json` converts to |
| `storage.rs`, `open` and `open_database` | `open_database` returns a typed error (the folder, or `StoreError`); the line holds its `code`. **This is the known path leak** |
| `commands/auth.rs`, `announce`; `turntable_host.rs`, `broadcast` | Drop `%error` |
| `commands/preferences.rs`, `set`, the refused pin | Drop `%reason` |
| `commands/preferences.rs`, `set`, the failed save | `%error` to `kind`, from `io_code` |
| `commands/shelf.rs`, `sync`, "shelf synced" | `?report` to `total`, `added`, `removed`. The new `waiting` is not on the short list and is left out |
| `commands/turntable.rs`, `put_back_for_exit`, "nothing to put back on exit" | `%error` to `code` |
| `runtime/poller.rs`, `poll_once`, the session that cannot be read | debug `%error` to warn with `code` |
| `runtime/history.rs`, `finish` | `?status` to `outcome` |
| `window.rs`, `set_position`, `set_inner_size`, `set_zoom`, `show`, `open` | Drop the error text |
| `commands/auth.rs`, `named`; `commands/shelf.rs`, `sync`; `album_check.rs`, `store` and `run`; `runtime/driver.rs`, `take_landing`, `take_owed`, `execute` (play, pause, prime), `hand_back`; `runtime/history.rs`, `side_listened`, `listen_for`, `finish`; `runtime/poller.rs`, `poll_once` | `kind = ?error.kind` or `?kind` to `kind.code()` |

These stay as they are:

| Line | Why |
|---|---|
| `auth/mod.rs`: the browser is opened, the wrong `state`, the access token refreshed | Fixed text. The first and last stay at debug |
| `auth/mod.rs`, `ensure_token`: the three lines of a rejected refresh | Written in PR 1a, with no fields |
| `http/saved_pauses.rs`: saved pauses not read, a pause not saved | Fixed text; the first at most once in each run |
| `runtime/driver.rs`, `finished`: a read did not finish | Fixed text. Only a read task that panicked |
| `driver.rs`, `on_timer`: the side is given up | Fixed text, at most once for each side |
| `driver.rs`, `notice_sleep`: the computer slept | Fixed text, once for each sleep |
| `driver.rs`, `take_poll`: quota exhausted | Fixed text. Adaptive polling then stops for an hour (`QUOTA_SUSPENSION`) |
| `driver.rs`, `execute`: priming, mislanded, stuck at the end | `side`, `requested` and `found` are on the short list |
| `commands/turntable.rs`: closed before it was done with the player | Fixed text |
| `lib.rs`: the history was not written | Fixed text |
| `runtime/poller.rs`, "recently-played polled" | Counts only, at debug |
| `instance.rs`: opened again | Written in PR 1c |

#### New lines

| Event | Where | Level |
|---|---|---|
| Spotify setup failed at start | `lib.rs`, `spotify`, the outer `Err` | error, `code` |
| No stored login | `ensure_token`, when the store is empty | info, **once** until a login is stored again |
| A rejected refresh that finds the store empty | `ensure_token`, the `None` arm, silent today | warn |
| Refresh failed for another reason | `ensure_token`, `Err(other)` | warn, `code` |
| The login could not be saved, or cleared | `login`, `logout`, and both places in `ensure_token` | error |
| 401 and the refresh that follows | `client.rs`, `send` | info |
| Second 401 | `client.rs`, `send` | warn |
| A 429 that is not repeated | `client.rs`, `send`, before it returns `RateLimited` | warn, `wait_ms`. The sentence says who waits: "presses and reads" after a press, "reads" after anything else |
| The player could not be read | `driver.rs`, `take_poll` | warn, `kind`, **once** until a read succeeds. A quota refusal keeps its own line instead |
| The player can be read again | `take_poll`, the first good read after that | info |
| A failed pause will not be tried again | `driver.rs`, `run`, when `unpaused()` becomes `GivenUp` | warn |
| A failed pause is no longer owed | The same place, when `WillRetry` becomes nothing | info |
| A command failed | `commands/error.rs`, `IpcError::new` | warn, `code` |
| Start: `version`, `copy`, `windows` | Log plugin | info |
| Exit | `lib.rs`, `run`, on `RunEvent::Exit`, after the put-back and the history, also when there is no turntable | info |
| Elepé was opened again | Single instance callback (done in PR 1c) | info |
| The log folder did not open | `commands/log.rs` | warn |
| The start failed | `start.rs` | error, `code` |
| Panic | Hook, straight to the writer | `ERROR` |

"Once" matters: the poller asks for the session every minute while logged out (`LOGGED_OUT_RECHECK`) **[V]**, so a line each time would push the useful ones out of the file.

**Why the player lines are here.** The log exists to tell a network fault from a lost login. Today the driver writes nothing when a poll fails, except for a quota refusal, until the side is given up, up to 5 minutes after its end **[V]**. A network or server fault leaves only the client's "retrying Spotify call", which does not say that the player was not read. A lost login leaves nothing, and neither does a 429 to a read or a press in the client **[V]**. "The music did not stop" is the report an owed pause will cause. These lines use only names on the short list and none is written for each read. The class of a refused request is told by the sentence, so the list needs no new name. Refusals made locally during a wait write nothing: nothing was sent.

**How they are kept few.** `DriverTask` keeps two values: whether reads are failing, and the last `unpaused()`. The second is compared once per turn of the loop, so every path (an answer, a deadline, a sleep, a command) is covered by one place.

#### Lines per hour

Arithmetic **[I]**, information level and above, for sides of 22 minutes.

| An hour of | Lines |
|---|---|
| Listening with nothing wrong | 0 to 3: one for each side stopped by Elepé (crossfade), one for a start that had to be corrected |
| Listening with the computer asleep once | 1 more |
| No network, from the start of a side | Up to about 220, then about 50 an hour. Nearly all are "retrying Spotify call": three for each of about 57 reads and for each try of the history poller |
| Every player read refused with no wait given | Up to 120 |
| A pause that never arrives | Up to about 45 for that side: "the player did not pause" at each try |

A line is about 100 bytes, so the three files hold about 15,000 lines: some 70 hours of the worst case. With the decision about repeats of 2026-12-22 that case is about 85 lines, then 25 an hour.

**While the login cannot be refreshed** (added in slice 2d). An access token lasts an hour. After that, with Spotify accounts out of reach, every request asks for a new token first, fails there and writes one warning, "the login could not be refreshed". Nothing is sent to the API, so no "Spotify call failed" line follows. The warning is not written once. With the figures used above, the first hour of a side is about 85 lines: 57 reads of the player, 12 tries of the history poller (one each 5 minutes), 12 lines of the poller's own "the session could not be read", and the two lines of the player ("could not be read" and the side given up). An hour with no side playing is 24, plus up to two for each command from the screen that needs the login. This is the size of the case above, so no rule was added. Check G judges it.

### 5. The leak test

`src-tauri/tests/log_leaks.rs`, a test binary of its own with one test function. `tracing` caches which lines are on for the whole process, and Tauri uses other threads, so it needs a global subscriber.

| Part | Content |
|---|---|
| Planted | Access and refresh token, authorization code, `state`, Client ID, account name, a Windows path with a user name, album ID, track ID, title, artist |
| Errors | Every variant that holds text, for all five types, through the lines that log them |
| Login flow | The real `SpotifyAuth` over `wiremock`: login, wrong `state`, browser that does not open (its error holds the address), refresh rejected, refresh failed, store that refuses to save, logout |
| Shelf flow | The real `SpotifyHttp` over `wiremock`: a sync, a reply that cannot be decoded and holds a title, a failed request whose path holds the album ID |
| Playback flow | Load, drop, a refused start, an error message from Spotify that holds the track, a refused read, a lift whose pause fails and is tried again. Reads run in a task of their own, so the test waits for `DriverHandle::settled` before it reads the log back |
| Database | A path that cannot be opened, with the planted user name in it |
| Level | Debug, so the lines below the shipped level are checked too. The only trace line (`client.rs`, `transmit`) prints redacted headers, which the layer would withhold; `crates/elepe-spotify/tests/redaction.rs` covers it. The shipped level has its own unit test |

It reads the log back and fails if:

1. a planted value is there, as written, with `/` for `\`, or URL-encoded;
2. **`(withheld)` is there.** One of our own lines should never need the safety net;
3. a line it expects is missing. An empty log must not pass.

**Why it would catch the known leak**: if `storage.rs` logs `%reason` again, the layer withholds it, and rule 2 fails. If the path goes into the message, rule 1 fails. The implementer makes both changes once, sees both fail, and records it in `apply-progress.md`.

`src-tauri/tests/log_lines.rs` reads the `.rs` files in the `src` folders of our crates, not the examples, which print to a terminal. It fails on a `{` in a `tracing` message, and on `%` or `?` in a field other than `side`, `method` and `headers`.

`wiremock` 0.6.5 is already in the lock **[V]**; it becomes a dev-dependency of `elepe`. In PR 3 the test reads an in-memory sink. PR 4 points it at the real files.

### 6. The panic hook

**Choice**: `log/panic.rs`, installed in the first line of `run()`.

| Question | Answer |
|---|---|
| Order in `run()` | Hook, builder, single instance, log, opener, `setup`. Before the log opens, the hook has no writer and writes nothing |
| How it reaches the file | A static `OnceLock<Arc<Writer>>`. It does not go through `tracing`, which may be in the middle of a line |
| Message | Only when the payload is a `&'static str`. A formatted message arrives as `String` and is not written. Cut at 200 bytes, new lines replaced |
| Place | The component before the last `src`, and what follows: `tauri-2.12.1/src/app.rs:1444`. No `src` in the path: `unknown` |
| No second panic | No `unwrap`, no indexing; write errors ignored; `try_lock` with a limit, so a panic while the writer is locked cannot hang |
| Spawned tasks | The hook runs in every thread, before tokio catches the panic **[I]**; a test proves it |
| Who sees the box | Only a panic on the main thread before the window has been shown |
| The hook that was there | Called after ours, so the development terminal still shows the panic |

### 7. The start failure box

**After the upgrade (2026-12-21)**: in 2.12.1 `build()` does return an error when the window or the webview cannot be created (tauri-runtime-wry 2.12.1, `lib.rs:319-335`, `3980-3990`) **[V]**. The design below does not change: step 3 now catches most failures, and step 4 stays as a second check. `"create": false` is still needed, because with `true` that error becomes Tauri's own panic.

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
| 2. `tauri::webview_version()` (public, `tauri/src/lib.rs:209`) **[V]** | `WebRuntime`. In release builds tauri-runtime-wry shows its own box when the runtime is missing (`lib.rs:4678-4693`) **[V]**; asking first keeps it to one box |
| 3. `WebviewWindowBuilder::from_config(..).build()` | `Window` |
| 4. `window.inner_size()` | `Window`. For a window that was never created the reply channel closes and this returns an error (`lib.rs:195-210`, `3214-3234`) **[V]** |
| 5. The rest, in today's order: `storage::open`, then `spotify(..)`, which needs the saved quota pauses, then the services and the window's place | Logged; the app opens |

The database, the login and the poller start at step 5, so a failed start touches none of them.

From each failure to the box:

| Failure today | Path | Reason shown |
|---|---|---|
| `builder.build` returns an error (`run`) | `match` instead of `.expect`, then `start::fail(App)` | Something went wrong while it was starting |
| Data folder (`identity::data_dir` in `setup`) | `start::fail(DataFolder)` instead of `?` | The folder for its data could not be found |
| WebView2 missing or broken | Step 2, 3 or 4, then `start::fail` | Its window could not be opened. The Microsoft Edge WebView2 Runtime may be missing or damaged |
| Panic on the main thread before the window shows | The hook, then the same function | Same as the first row |
| Spotify settings, database, preferences | Logged | No box |

`start::fail(failure) -> !` writes the line, shows the box and calls `process::exit(1)`. `setup` never returns an error to Tauri, so Tauri's own panic (`app.rs:1444`) does not follow. One atomic flag, taken with `swap`, allows one box, and `setup` clears it once the window is shown.

If `build` fails before the log plugin, nothing is recorded: until the single instance check has passed, this process does not know that it may write.

Suggested text (USER approval):

```
Elepé could not start.

<reason>.

The log is in this folder:
%LOCALAPPDATA%\x8ar.elepe\logs
```

The folder is built from the identifier in force, so a development copy shows `x8ar.elepe.dev`. With no data folder there is no log, so that box ends after the reason (maintainer, 2026-12-23). No system error text is included.

### 8. The token fix

Built and merged in PR 1a and 1b; "before" is the code they replaced. Everything uses the existing `refresh_gate` in `crates/elepe-spotify/src/auth/mod.rs`.

| Operation | Before | Now |
|---|---|---|
| Login (`login`) | Saves with no lock | The code exchange stays outside the lock. It takes the gate for `save` and `remember` only |
| Logout (`logout`) | Synchronous, no lock | `async`. Empties the memory at once, waits for the gate, empties it again, clears the store |
| Rejected refresh (`ensure_token`) | Always clears | Reads the store again, see below |

| The store after `invalid_grant` | Action |
|---|---|
| Holds the rejected token | Clear it, `LoggedOut` |
| Is empty | `LoggedOut` |
| Holds another token, first time | Keep it, write the line, try that one once |
| Holds another token, second time | Keep it, `LoggedOut` for this request, no third try |

Network errors, timeouts, 429 and 5xx never reach this table: only `Provider("invalid_grant")` does **[V]**.

| Order of events | Result |
|---|---|
| Old refresh in flight, login finishes, refresh succeeds | The refresh saves first and the login overwrites it. The login wins |
| Old refresh in flight, login finishes, refresh rejected | The refresh clears the old token, then the login saves |
| Refresh in flight, logout | Logout waits, then deletes whatever the refresh saved |
| A request queued behind the logout | Finds an empty store, `LoggedOut` |

**No deadlock**: the order is always `login_gate`, then `refresh_gate`. Refresh and logout never take `login_gate`. The `session` lock is a plain mutex, never held across an `await`. `AuthService` takes its `account` lock only after the backend's logout returns (`AuthService::logout`) **[V]**.

**Longest wait**: a refresh is at most two requests of 15 s. Logout waits for that, and for any refresh queued before it.

**On exit**: the app does not wait for a pending logout. The login then stays stored, the next start is logged in, and the screen never said otherwise. Waiting would hold the window open for up to 30 s. Since `player-read-pace` the close does wait, inside its 3 s, for a read of the player under way, which may be renewing the login (`DriverHandle::settled`). That does not change this.

`logout` is async in the `AuthBackend` trait, its two implementations, `commands/auth.rs` and the test fakes. `src-tauri/tests/logout.rs` tests the command with a held backend: it needs a mock app, which only integration tests can start on Windows (`build.rs`).

### 9. The Settings key

**Decided by the maintainer, 2026-12-23**: the key and its kept failure row sit at the bottom of the panel, right above "Close", away from "Log out", which acts on one press.

**Choice**: the last key before "Close", with the kept row for the failure line between the two. The key, that row and "Close" rest on the bottom of the panel, and all the free space is above the key: it holds the one `margin-top: auto`, which "Close" had before.

| Piece | Design |
|---|---|
| Command | `log_folder_open`, no arguments, `Result<(), IpcError>`, in `commands/log.rs` |
| What it does | Takes the folder from managed state, creates it if missing, then `app.opener().open_path(..)`. That method does not check that the folder exists **[V]** |
| Error | A fixed sentence with the existing code `UNEXPECTED`, so the bindings do not change |
| Permission | `allow-log-folder-open` in `capabilities/default.json`, the command in `build.rs` and `generate_handler!`, and the pinned list in `config_tests.rs` (`the_webview_may_call_exactly_the_app_commands_besides_window_controls`). The webview gets no opener permission, which `no_plugin_command_is_exposed_to_the_webview` already checks |
| UI | `logApi.openFolder` in `ui/src/ipc/client.ts`; the state in `TopBarContainer`; `SettingsView` gets `logFolderFailed` and `onOpenLogFolder` |
| Failure line | A `role="status"` paragraph, always there, one line high even when empty. Cleared by the next press and by closing the panel |
| Tab order | Accessible font, CRT effect, Window size, Log out, Open log folder, Close |

Suggested text (USER approval): "Open log folder" and "Log folder did not open". The second is about 149 art px wide in the pixel face and 147 in the accessible one **[I]**, in 172.

Heights with a session, in art px. The box holds 267 since `panels-over-record` gave the panel one size, with or without a record (`settingsInner`). It held 206 when this was first written, and the rows did not change. `settingsRows` always counts the kept row.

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
| `src-tauri/src/lib.rs` | Modify | 1c, 2b, 2d, 3, 4, 5, 6 |
| `src-tauri/src/instance.rs`, `src-tauri/tests/second_launch.rs` | Create: the callback and its test | 1c |
| `crates/elepe-spotify/src/auth/mod.rs`, `examples/login.rs`, `tests/auth.rs` | Modify | 1a, 1b, 2a to 2c |
| `src-tauri/src/auth_backend.rs`, `commands/auth.rs` and three test fakes | Modify | 1b, 2b |
| `src-tauri/tests/logout.rs` | Create | 1b |
| `crates/elepe-core/src/error.rs`, `ports/error.rs`; `crates/elepe-store/src/db.rs`; `crates/elepe-spotify/src/auth/error.rs`, `http/error.rs`, `http/token.rs` | Modify | 2a |
| `crates/elepe-spotify/src/http/client.rs`, `library.rs`, `playback.rs` | Modify | 2b, 2c |
| `crates/elepe-spotify/tests/common/mod.rs`, `tests/http.rs` | Modify: a log the tests can read | 2c |
| `src-tauri/src/storage.rs`, `preferences.rs`, `window.rs`, `turntable_host.rs`, `album_check.rs`, `commands/`, `runtime/` | Modify | 2b, 2d |
| `src-tauri/tests/log_lines.rs` | Create | 2b |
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
| Unit, integration | New lines | One global subscriber per test binary that writes to a per-thread buffer, as `runtime/tests/faults.rs` does today. A scoped one can miss a line that another thread reached first |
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
| 1a | A rejected refresh keeps a newer login | 308 | Newer token survives a rejection; it is tried once; no third try; a network error keeps the login | Revert. No stored format changes |
| 1b | Login and logout wait for a refresh; async logout | 246 | Login beats an old refresh, accepted and rejected; logout during a refresh leaves nothing; memory is empty at once; no logged-out event early | Revert. No stored format changes |
| 1c | Single instance | 199 | The callback writes only the fixed line and sends no command; unminimise, show, focus | Revert |
| 2a | Codes of the five error types; no error text inside `Token` | 230-290 | Code tables | Revert, after 2b and later |
| 2b | Source test, every existing line made safe, typed database error | 330-400 | The source test (it fails on today's lines) | Revert, after 2c and later |
| 2c | New lines of the login and the HTTP client | 300-370 | "No stored login" written once; failed save and clear; 401; a 429 not repeated | Revert, after 2d and later |
| 2d | New lines of the shell and the player | 300-370 | A failed command; no line for an offline start; reads failing written once; a pause given up | Revert, after PR 3 and later |
| 3 | Field rules, layer, leak test | 320-390 | Unknown field withheld; error under a listed name withheld; library line dropped; leak test | Revert, after PR 4. Nothing is installed yet |
| 4 | Writer, start and exit lines, docs. **The log is turned on** | 310-390 | Rotation, blocked rename, folder cases, restart, long line; leak test over real files | Revert. Files left behind are harmless |
| 5 | Panic hook, box, our own window | 310-390 | Place and message; panic in a task; no hang with the writer locked; box text without paths; window steps; one box; `create` is false in both configs | Revert. The log still works |
| 6 | Settings key | 160-230 | The command, the permission list, rows at every scale and face, tab order, failure line moves nothing | Revert. The folder can be opened by hand |

If PR 5 passes 400 lines, the hook becomes its own PR before it.

PR 2 was one PR of 290 to 380 lines in the first plan. That count left out most of the tests, and the code has grown since. The cut keeps each test with its code: 2a adds names that nothing writes yet, 2b changes lines and adds none, 2c and 2d add lines. If 2b passes 400, the typed database and preferences errors go first, on their own.

## Migration / Rollout

No data migration: no database, preference or credential format changes, and an older build ignores the `logs` folder. All twelve PRs must be merged before the first installer is published, because a copy without the single instance guard can run beside a newer one.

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

The data folder comes from Windows itself, not from a variable **[V]** (`dirs` 7.0.0), so that failure cannot be caused without touching the system. A test shows the boxes instead.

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
| WebView2 hangs instead of failing | Low **[U]** | Not covered: no box appears |
| The box opens behind other windows | Low **[U]** | `rfd` does not ask to be in front **[V]**. Check D |
| The same warning repeats and fills the log | Medium **[I]** | "No stored login" and "the player could not be read" are written once. "Lines per hour" gives the worst case, and check G shows whether others need it |
| A plain word passes under a listed name | Low | Codes are static; the source test and the leak test |

## Open Questions

Five are decided. The last two wait for the live checks of PR 5 and PR 6.

- [x] **Cut PR 2 in four, 2a to 2d?** DECIDED by the maintainer, 2026-12-22: yes, stacked to main, because the work is 1,160 to 1,430 lines. One PR would be about three times the 400-line budget.
- [x] **Should each repeat of a failed request be in the log?** DECIDED by the maintainer, 2026-12-22: no. This replaces what the table of existing lines says of "retrying Spotify call": write each repeat at debug, and one warning when the repeats run out, with `code`, `status` and `retries`. It takes the worst hour from about 220 lines to about 85 and still tells a dead network from a Spotify failure. What is lost: a request that works on the second try leaves no line.
- [x] **Upgrade Tauri to 2.12.1 as a separate first PR?** DECIDED by the maintainer, 2026-12-21: yes. Not 2.13, which is newer than what the npm side uses and came out on 2026-11-28. The alternative is plugin 2.4.5 with the two gaps in section 1.
- [x] **Split PR 1 in three?** DECIDED by the maintainer, 2026-12-21: yes, 1a, 1b and 1c, because the token work alone passed 400 lines.
- [x] **Six PRs plus the upgrade, instead of five?** DECIDED by the maintainer, 2026-12-21: yes, stacked to main. Five would put about 700 lines in one of them.
- [x] **The text of the box** (section 7). APPROVED by the maintainer, 2026-12-23, from captures of the real boxes, with one change: the box for a missing data folder names no log.
- [ ] **The key's label, its place and the failure line** (section 9). Decided 2026-12-23: at the bottom, right above "Close"; built, checked live and approved with both texts. Recommended: "Open log folder", above "Close", and "Log folder did not open". Approve in check F.
