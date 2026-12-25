# Design: Client ID and setup guide (client-id-setup)

Date: 2026-12-25. Follows the proposal and the five delta specs in `specs/`.

Marks: **[V]** read in this repository or in the locked source of a dependency. **[A]** assumption or arithmetic. **[U]** unknown until a live check. Nothing was built or run for this design. Paths of dependencies are relative to the cargo registry, at the versions in `Cargo.lock`. Names of new types and commands may change in review; what they do may not.

## Corrections to the proposal

| # | The proposal says | The code says | Effect here |
|---|---|---|---|
| C1 | "No connection" stops and "anything else" goes on | `request_tokens` gives the same `Network` error for no connection and for a 429, a 5xx or an odd body (`crates/elepe-spotify/src/auth/mod.rs:458-489`) [V] | The check has its own classification (decision 6) |
| C2 | With no ID the app does not use the stored login | It does not send or clear it, but it reads it before it looks for the ID (`auth/mod.rs:407-408`) [V]. The spec now forbids the read | The ID is looked up first |
| C3 | The pauses are fixed by the ID at start | Only half of it. The limiter also holds pauses and waits in memory (`http/limiter.rs:85-90`), and the saved ones load once only (`http/saved_pauses.rs:46-61`) [V] | Both are cleared when the ID changes (decision 3) |
| C4 | An unknown ID must keep the stored login | It already does (`auth/mod.rs:419-428`) [V]. What is missing is a code and a way out: today it is a general rejection with no key (`src-tauri/src/commands/error.rs:241-243`) | New state and code |
| C5 | An announced change makes the screens agree | Not alone. `authStore` has no guard against a late answer (`ui/src/features/auth/authStore.ts:33-51`) and only the shelf listens (`ShelfContainer.tsx:40-43`) [V] | Revisions, and one listener (decisions 9 and 10) |
| C6 | After the update, the maintainer's copy waits quietly | The background check asks for the session without asking whether there is an ID (`src-tauri/src/runtime/poller.rs:55-65`). With a stored login and no ID it would write a warning every 5 minutes [V] | No ID counts as logged out there, with no line |
| C7 | Cancel does not reach the exchange (exploration) | The specs require it, and it can be done | Decision 7 |
| C8 | 2,500 to 3,700 lines | Agreement between screens, cancel at every moment and the pauses cost more than the table allows | 3,050 to 4,180 lines (see PR Slices) |

What listens for the browser is `tokio::net::TcpListener` (`auth/loopback.rs:11`) [V], not a web server library.

## Technical Approach

- `elepe-spotify` owns the whole connection: check, save, forget, stored login, browser, exchange. One object, `SpotifyAuth`, holds the order and the locks.
- `src-tauri` owns the file, the rule for the variables, the browser and the commands.
- The UI owns the pages. It never decides whether an ID is good.
- `elepe-core` does not change. "Client ID" is a word of Spotify, so it stays out of the domain.

No new dependency. `elepe-spotify` needs the `rt` feature of tokio, today only in its tests (`crates/elepe-spotify/Cargo.toml:16,34`) [V].

## Architecture Decisions

### 1. One shared Client ID, read at each use

`ClientId` is a new type: `parse` trims and accepts exactly 32 hexadecimal characters, and `Debug` prints no value. `ClientIds` is a small shared holder (`Arc`, a std lock inside) with `current()` and `set()`. `AuthConfig` loses its `client_id` field (`auth/mod.rs:116`). `SpotifyAuth` and `SpotifyHttp` receive the same holder.

- **Login:** takes one ID at the start and uses it to the end: check, authorize address and exchange.
- **Refresh:** reads it under `refresh_gate`, before it reads the stored login.
- **Requests:** read it at the start of `send` (decision 3).
- **Races:** the ID is only set under `refresh_gate`, so no refresh can begin with one ID and end after a change to another.

The shape is judged where a text enters (the command, the file, the variable), not in the holder. The adapter's tests can go on using short made-up IDs.

| Alternative | Why not |
|---|---|
| Build the whole Spotify side again on a change | The driver, the shelf, the poller and the volume hold parts of it (`src-tauri/src/lib.rs:243-266`). All would need a swap |
| A `watch` channel | Nobody needs to be woken by the ID, only to read it |
| Read the file at each use | A read of the disk per request, and a held file would break a refresh |

### 2. The order of a change, in one step

A press that connects runs:

1. Judge the shape. Nothing is sent if it fails.
2. Check with Spotify (decision 6).
3. Wait for `refresh_gate`. A refresh under the old ID ends first, so it cannot store a token afterwards.
4. **The step that counts**, with no waiting point inside:
   1. Stop if the connection was cancelled.
   2. Stop if the app became connected meanwhile. The answer is "connected" and nothing is saved (D4, enforced in Rust too).
   3. Save the file, if a new text was given and the file does not already hold it.
   4. Put the ID in the holder and drop the access token if it changed.
   5. Clear the stored login if **the file held a different ID before**.
5. Try the stored login, if there is one (decision 5).
6. Open the browser.

Step 4 compares with the ID that the save read back from the file, as the spec says "differs from a saved one". So the first save keeps the login, which is the maintainer's upgrade. In a development copy whose ID came from the variable, the first save also keeps it; if it belongs to another app, Spotify rejects it in step 5 and it is cleared there.

**Failures between the parts of step 4:**

| What fails | What is left | What heals it |
|---|---|---|
| The file is not saved | Old file, old ID, old login | Nothing to heal |
| The process dies after the save | New ID, old login | Spotify rejects the login, it is cleared, the browser opens |
| The credential store refuses to clear | New ID, old login, and the page about Windows | The next press keeps the new ID and tries the old login: Spotify rejects it, it is cleared, the browser opens |

Clearing first was rejected: a file that cannot be written would then cost the login.

`elepe-spotify` saves through a small trait, `ClientIdFile { fn save(&self, id: &ClientId) -> io::Result<Option<ClientId>> }`, which returns the ID held before. The shell implements it. The adapter keeps the order, and its tests need no disk.

A press on a connect screen gives no text. It uses the ID in force and saves nothing, so an ID from the variable never reaches the file.

### 3. The pauses follow the ID

`SavedPauses` takes the holder instead of a text (`http/saved_pauses.rs:29-41`).

- At the start of **every** `send`, for any priority, the owner is compared with the one in force. If it differs, `RateLimiter::clear_pauses()` (new) forgets the two waits and every pause it holds. The bucket of tokens stays, because it protects the network and not an ID.
- A background request then loads the pauses of that owner, once per owner. The load checks the owner again before it writes into the limiter.
- A request remembers the owner it began with. A refusal that arrives after a change pauses nothing.
- With no ID nothing is loaded.
- The same ID again changes nothing, so a pause holds. After the upgrade the saved pause loads as at any start.

**One wait outside the HTTP client.** The poller sleeps an hour after a used up quota (`poller.rs:89-92`, `runtime/driver.rs:24`) [V]. It must also wake when the session becomes connected, or the history would wait under the new ID. If the pause is still in force, the limiter refuses with no request. The driver has a like wait, which slows its reads and is cleared by the next read that works (`driver.rs:660`); an ID can change only with no record on, so it stays.

### 4. `spotify.json` and a shared file helper

New `src-tauri/src/json_file.rs`, taken out of `preferences.rs`: the read with its two kinds of failure, the 250 ms wait, the write through a temporary file, `sync_all` and the renames (`preferences.rs:138-165,218-224,240-276`) [V]. `PreferencesFile` keeps only what is about choices. Its tests must pass with no change: that is the proof of the move.

New `src-tauri/src/client_id.rs`: `ClientIdStore` over the helper, and the rule for the variables.

| State of the file | At the start | At a save |
|---|---|---|
| Missing | No ID, no line in the log | Written |
| Not JSON, cut short, not an object | No ID, one warning | Kept aside as `spotify.unreadable.json`, then written |
| `clientId` missing or without the shape | No ID | The key is replaced, the rest kept |
| Cannot be read | No ID, one warning | Read again. If it still fails, the save fails and the file is untouched |

It is read after `storage::open` and before `spotify()` (`lib.rs:240-249`), so a start that fails has not touched it.

The save runs with no waiting point and can hold a worker thread for about 250 ms. A blocking task was rejected: it goes on after its caller is dropped, so a cancel could still save.

| Alternative | Why not |
|---|---|
| Copy the code | Two sets of rules for held and broken files, which took a whole change to get right |
| A key in `preferences.json` | D1. A broken preferences file would also cost the ID |

### 5. The stored login is tried by a task of its own

The try is a refresh, and a refresh may bring a replacement token. If a cancel dropped it, the login could be lost. So it runs in a spawned task that always finishes and always stores a replacement. The connection only waits for its answer.

| Answer | The connection |
|---|---|
| Works | Connected, no browser |
| `invalid_grant` | Cleared under the rules of "Refresh", then the browser |
| No connection, 429, 5xx | Stops: "could not reach Spotify". The login stays, no browser |
| `invalid_client` | Stops: Spotify no longer knows the ID. The login stays |
| The credential store fails | Stops: the page about Windows |

**After a cancel here, the app must stay on the page with the key.** But the login is good, and the background check would connect by itself within a minute (`poller.rs:19`). So a cancel at this moment sets `held`: until the next press that connects, or the next start, the session answers "logged out" without reading the store. The task that finishes late stores its replacement, remembers no access token and announces nothing. `held` is cleared only in step 4 of decision 2, under `refresh_gate`, so a late task always sees it.

### 6. The check

One `POST` to the token address with a made-up code, a fresh verifier, the registered address and the ID. It holds no login. It uses the 15 s limit that every call to that address has (`auth/mod.rs:87`).

| Result | Word in the log | Then |
|---|---|---|
| Any failure to send or to receive the whole answer, or 15 s | `no_answer` | Stop |
| 4xx with `invalid_client` | `unknown` | Stop |
| 4xx with `invalid_grant` | `known` | Go on |
| Anything that arrived whole: 5xx, 429, a redirect, another code, a body that is not understood | `other` | Go on |

It has its own function that returns these four and nothing else. `request_tokens` keeps its meaning, because "a 5xx does not end the login" depends on it. Each press checks once, also when the ID is already saved: that is how an ID deleted at Spotify is found before the browser opens. If tokens came back by surprise, they are dropped unread.

### 7. The login, moment by moment, with Cancel

```
idle -> checking -> trying -> waiting -> finishing -> connected
          |            |         |           |
          +------------+---------+-----------+--> cancelled, or a failure
```

`login` holds `login_gate` for its whole run and works inside a `select!` with a cancel signal. Dropping the inner future drops the request or the listener at once.

**The exact instant.** An attempt has a std lock with its step and whether it was cancelled. The two steps that keep something, step 4 of decision 2 and the save of a new login, run while holding it and look at the mark first. Cancel takes the same lock to set the mark. So one is always wholly before the other:

- Cancel first: nothing is saved, ever.
- Save first: that moment was already over. For the last one, the connection had ended on the shelf, and there was nothing left to cancel.

| Cancelled while | What is dropped | What stays | Page |
|---|---|---|---|
| Checking | The request | Everything as before | The one it was pressed from, the text still in the box |
| Trying | Nothing: the task finishes | The ID, the login or its replacement | Connect |
| Waiting | The listener | The ID | Connect |
| Finishing | The exchange. A token that Spotify already issued is never read, or is dropped unsaved | The ID | Connect |

`cancel()` sets the mark, then waits for `login_gate`, then answers. When it has answered the port is free and a new press starts. It does nothing when no connection is under way. A cancelled login is an information line, not a failed command.

- **Ten minutes** cover the wait for the browser only. The other moments have their own 15 s.
- **A second press** gets `LoginInProgress`. The UI does not send one, and ignores the code if it comes.
- **Late results of an older attempt** have nowhere to go: their future is gone. The one that lives on is the task of decision 5, covered by `held`.
- **Order of locks:** `login_gate`, `refresh_gate`, the attempt, the session. The first two are async. The last two are plain locks, never held across an `await`; the save of the file can hold the attempt for its 250 ms, and a cancel then waits that long. This extends the order written at `auth/mod.rs:203-208`.

| Alternative | Why not |
|---|---|
| A flag looked at between steps | A cancel would wait up to 15 s for a request |
| Let the exchange finish and then clear the login | For a moment the app holds a login that was refused, and a failed clear would keep it |
| Abort the whole task from outside | It could stop between the save of the file and the clear of the login |

### 8. The port and the page in the browser

**Binding.** Try 8898, or the port of the variable in a development copy. On **any** failure, bind port 0 and use what Windows gives. Not only "in use": Windows can also refuse a reserved port as access denied [A]. The exchange sends the same address as the authorize page. The help pages always show 8898, which is the registered one. Only a failure of both is an error.

On Windows this listener does not share its port: mio leaves `SO_REUSEADDR` off on purpose (`mio-1.2.4/src/net/tcp/listener.rs:74-82`) [V]. A second copy therefore gets another port and completes its own login.

**Requests while waiting:**

| Request | Answer | Effect |
|---|---|---|
| `/callback` with this login's `state` | The page | The wait ends |
| `/callback` with another `state`, or none | The same page | None. One warning per wait |
| Any other path | 404 | None |

An answer with an error but no `state` is also ignored. OAuth requires the state there too [A], and Cancel is on screen.

**After the answer** the listener moves to a task that serves the same static page for 60 seconds and reads nothing from the requests, so a code is never used twice. The task is stopped, and waited for, when a new login is about to bind, on Cancel, and on log out. A failed login leaves it running, so a reload works in that case too. Closing the app ends it.

A new login normally gets 8898 back. If Windows still holds it, the free port covers that.

**Opening the browser.** The opener asks Windows directly with `ShellExecuteExW` and returns at once (`tauri-plugin-opener-2.5.5/src/open.rs:9-15`, its `Cargo.toml:65-67`, `open-5.4.4/src/windows.rs:293-318`) [V]. An error means that Windows refused. "Opened" does not prove that a page showed [A], which is why the waiting page has Cancel and the key for an error.

### 9. One truth about the session, told by one sender

`SpotifyAuth` holds a `tokio::sync::watch` value:

- `revision`: a number that grows with each change
- `session`: `Unchecked`, `NoClientId`, `LoggedOut { ended }`, `LoggedIn`, `ClientIdUnknown`
- `login`: the step under way, or none

It is written where the fact is learned, under the lock that protects it, and only when it differs.

| Found out | `session` becomes |
|---|---|
| Tokens were stored or refreshed | `LoggedIn` |
| `invalid_grant`, and the login was cleared | `LoggedOut { ended: true }` |
| The same, while a connection tries the stored login | `LoggedOut { ended: false }`: it may be a login of another app, not six months |
| Nothing is stored | `LoggedOut { ended: false }`, unless it already is `LoggedOut` |
| `invalid_client` on a refresh, or on a check of the ID in force | `ClientIdUnknown`, login kept |
| Step 4 of decision 2 passed, from `NoClientId` or `ClientIdUnknown` | `LoggedOut { ended: false }`, so a cancel leads to the connect screen |
| No connection, 429, 5xx, a store that cannot be read | No change |

One task in the shell watches the value and is the **only** sender of `auth://changed`. The commands stop sending it (`src-tauri/src/commands/auth.rs:140-172`). On `LoggedIn` it sends at once with the name it has, and again when the name has been read, with the same revision.

- **Found twice:** the second finder reads an empty store and changes nothing. One event, one message.
- **A newer login:** the rules of `ensure_token` for a newer token stay as they are, so an old rejection does not reach `LoggedOut`.
- **`ended` lives in memory.** After a restart the plain connect screen shows. The spec allows it.

| Alternative | Why not |
|---|---|
| Each command and the poller send the event | That is today's fault: whoever forgets leaves a screen behind |
| The UI asks every few seconds | Late, and it wakes the credential store for nothing |
| A port in the core | The domain has no use for it |

### 10. The UI follows revisions

- `authStore` becomes the only listener of the event. It drops a snapshot with an older revision. With an equal one it keeps a name it already knows.
- An error from `auth_status` is shown only if no newer snapshot arrived since it was asked.
- `ShelfContainer` stops listening. `App` tells it when the session becomes connected or stops being so, on the change only, so the second event with the name does not load the shelf twice.
- The gate, Settings, the display and the fader read the same store.
- If the event cannot be heard at all, the answers of the commands still carry the snapshot.

**"Try again" remembers what failed:** a login connects again, a status read asks again. Today it only asks (`AuthContainer.tsx:29`) [V].

### 11. A side in progress

The core needs no change. A lost login raises the needle and gives a fault, a pause without a login is not tried again, and an eject works without one (`crates/elepe-core/src/turntable/types.rs:165-182`, `owed.rs:180-187`, `tests/owed.rs:147-156`) [V]. Music that is playing in Spotify goes on, and the display already says "Pause it in Spotify." once the record is back.

**The display reads the session, not only the fault.** A fault appears only after a refused request, but the spec wants the text also when the needle is up, cued or at the runout. An unknown ID gives the core only `Unexpected` (`http/error.rs:139`) [V]. So `displayLine` gets one more source, above all the others, while a record is on:

| Session | Row 1 (draft) | Row 2 (draft) |
|---|---|---|
| `ended` | Your login ended. | Put the record back. |
| Logged out for another reason | You are logged out. | Put the record back. |
| Unknown ID | Client ID not known. | Put the record back. |

It is announced once per change of session. It never shows while the session is `Unchecked`. With no record on, today's order stays, so a pause that did not arrive is told first. The drafts of `FAULTS.logged_out` and `SESSION_ENDED` (`turntableState.ts:54-57,139-144`) take the same words.

### 12. The guide: where a page lives

A `setupStore`, made once in `App` beside `authStore`, holds: the page, where it was opened from, the text of the box, the failure and the result of a copy. It is memory only. Leaving the window, opening Settings or a panel that is hidden does not touch it. A restart begins at the start page, or at the connect screen if an ID is saved.

One pure function, `screenFor(session, login, setup)`, picks what shows. The first match wins:

1. Connected: nothing, and `setup` is emptied.
2. A connection under way: checking, trying, waiting or finishing.
3. An open page: guide, box, help, or a failure.
4. The session: no ID (start), ended, unknown ID, logged out, or a status error.

A function and not flags, so one test can go through every combination and ask for a key that works.

| From | Key | To |
|---|---|---|
| Start | Start / I have a Client ID | Step 1 / the box |
| Step 7, or the box from Start | Back | Step 6, or Start |
| The box from Settings | Back | The session screen, nothing changed |
| Unknown ID | Set up again | Start, whose Back returns |
| Waiting | Spotify shows an error | Cancel, then help 1 |
| Help 1, help 2 | The other page / Try again / Back | As named |

- **Cancel** follows the answer of `auth_login`, which says at which step it ended. The page is not guessed from the last event.
- **Focus:** a new page puts focus on its heading, as today (`AuthView.tsx:89-94`). The heading holds "Step 3 of 7" for a screen reader; the visible step line is hidden from it. If "Log out" disappears while Settings is open, focus goes to the panel's heading.
- **Announcements:** one polite area for "Copied", one alert for a failure. The failure's text is only in the alert, so it is heard once.
- **Escape** does what Back does. It does **not** cancel a connection: a second Escape after closing Settings would throw away an approval in progress. Settings keeps its own Escape on top (`TopBarContainer.tsx:107-121`).

### 13. The box

The first text field of the app. A `textarea` with two rows.

- It wraps by itself, with the native caret, paste, undo and selection. A one line `input` would scroll sideways, and two inputs would break the paste.
- `overflow: hidden`, breaks anywhere, no resize. A longer text can still push the inner position when the caret moves, so the field puts it back to the top.
- No `maxlength`: it would cut a long paste into something that looks right.
- Spelling, capitals and autocomplete off. Enter connects; a pasted line break is trimmed or refused by the shape rule.
- **The text goes away** when it is refused for its shape or by Spotify. **It stays** offline, on a failed save and on Cancel. Back also empties it.
- The rule for the shape lives in Rust only. The UI sends the text as it is, and the answer has a code. A wrong shape costs one local call and no request.
- `screenFocus` already knows text areas (`ui/src/features/window/screenFocus.ts`) [V].

### 14. Copy and open, with the least permission

**Open.** Two commands with no argument, `spotify_form_open` and `spotify_dashboard_open`, over the `SystemBrowser` that the login uses. The addresses are constants in Rust. The web view gets no `opener:` permission, which `config_tests.rs` already forbids [V].

**Copy.** `navigator.clipboard.writeText` inside the key press, behind `ui/src/features/auth/clipboard.ts`. It needs no permission, command or dependency in the app.

- The page is served from `http://tauri.localhost`, and from `http://localhost:1420` in development. Chromium treats `localhost` names as secure, which this call needs [A].
- WebView2 has a permission for reading the clipboard and none for writing: its list, as wry maps it, has only `CLIPBOARD_READ` (`wry-0.57.4/src/webview2/mod.rs:586-602`) [V]. The app does not turn reading on, and pasting with Ctrl and V does not need it [A].
- That a write works in the real window is **[U]**. It is a live check at the start of slice 6, in a development copy and in a release build.
- If the check fails: one command per fixed text, in Rust, with the smallest Windows call that does it. That adds about 80 to 120 lines.
- A refused write is an ordinary result: the page says so and that the shown text can be copied by hand. So the shown texts must be selectable.

### 15. The variables

`client_id.rs` decides, from `Identity`, what `AuthConfig` may look up. The adapter never reads the environment by itself in the app.

| | Release copy | Development copy |
|---|---|---|
| `ELEPE_SPOTIFY_CLIENT_ID` | Never | Only when the file gives no ID, and only with the accepted shape |
| `ELEPE_SPOTIFY_REDIRECT_PORT` | Never | 1 to 65535. Anything else counts as unset |

`AuthConfig::from_lookup` can then no longer fail (`auth/mod.rs:154-172`). This removes a start with no way out, and `0` stops being a value, since the free port is now automatic. The examples go on reading both variables: `from_env` gives them the settings and the ID side by side, with the lenient port.

**Until slice 6 every copy keeps the rule of the development column**, so that `main` stays usable.

### 16. Texts together, for a later Spanish

All texts of the guide, the connection and its failures live in `ui/src/features/auth/setupTexts.ts`, keyed by page and by error code. No sentence is built from pieces. Spotify's own labels are constants of that file, each used by name, so a change at Spotify is one line. The messages from Rust stay as a last resort and for the log's code; the setup never shows them. The banned words and the "explained beside it" rule are one test over that file.

## Data Flow

```
box or connect key
  -> auth_login { clientId? }
       SpotifyAuth: shape -> check -> [refresh_gate] save, swap, forget -> stored login -> browser -> exchange
          |                                                                                   |
          +---- watch { revision, session, login } ----> one task ----> auth://changed        |
                                                                            |                 v
  gate, Settings, display, fader, shelf  <----  authStore  <----------------+        TokenStore, spotify.json
```

At the start: `storage::open`, then `spotify.json`, then the variables if allowed, then `SpotifyAuth`, then the task that sends the event, then the poller.

## File Changes

| File | Action | PR | What |
|---|---|---|---|
| `crates/elepe-spotify/src/auth/loopback.rs` | Modify | 1, 4 | The wait takes a `state`; the page task; the free port |
| `crates/elepe-spotify/src/auth/mod.rs` | Modify | 1 to 4 | Attempt and cancel; the watch value; the holder; the order of decision 2 |
| `crates/elepe-spotify/src/auth/attempt.rs` | Create | 1 | The attempt, its lock and signal |
| `crates/elepe-spotify/src/auth/client_id.rs` | Create | 3 | `ClientId`, `ClientIds`, `ClientIdFile` |
| `crates/elepe-spotify/src/auth/check.rs` | Create | 4 | The check and its four answers |
| `crates/elepe-spotify/src/auth/error.rs` | Modify | 1, 4 | `Cancelled`, `ClientIdShape`, `ClientIdEmpty`, `ClientIdUnknown`, `ClientIdNotSaved` |
| `crates/elepe-spotify/src/http/{saved_pauses,limiter,client}.rs` | Modify | 3 | The pauses follow the ID |
| `crates/elepe-spotify/Cargo.toml` | Modify | 1 | tokio `rt` |
| `src-tauri/src/json_file.rs` | Create | 3 | The shared file rules |
| `src-tauri/src/preferences.rs` | Modify | 3 | Uses it |
| `src-tauri/src/client_id.rs` | Create | 3, 6 | The file and the variables |
| `src-tauri/src/{lib,auth_backend}.rs` | Modify | 1 to 6 | Wiring |
| `src-tauri/src/commands/{auth,error}.rs` | Modify | 1 to 5 | Commands, snapshot, codes |
| `src-tauri/src/commands/spotify_pages.rs` | Create | 6 | The two open commands |
| `src-tauri/src/runtime/poller.rs` | Modify | 2 | No ID is quiet; wakes on a login |
| `src-tauri/build.rs`, `capabilities/default.json`, `src/config_tests.rs` | Modify | 1, 6 | Each new command by name |
| `src-tauri/tests/log_leaks.rs` | Modify | 1 to 5 | New flows and lines |
| `ui/src/ipc/{client,errors,events}.ts`, `bindings/` | Modify, generated | 1 to 6 | The contract |
| `ui/src/features/auth/{authStore,authState,AuthView,AuthContainer}` | Modify | 1, 2, 5 | Revisions, screens |
| `ui/src/features/auth/{setupStore,screenFor,setupTexts}.ts`, `ClientIdBox.tsx` | Create | 5 | The model, the texts and the box |
| `ui/src/features/auth/{GuideView,HelpView}.tsx`, `clipboard.ts` | Create | 6 | The guide, help and copy |
| `ui/src/App.tsx`, `features/shelf/ShelfContainer.tsx` | Modify | 2, 5 | One listener; `setupStore` |
| `ui/src/features/turntable/{displayLine,turntableState}.ts`, `TurntableContainer.tsx` | Modify | 2 | The two rows |
| `ui/src/features/window/{SettingsView,TopBarContainer}.tsx`, `settingsLayout.ts` | Modify | 2, 7 | Focus; the row |
| `ui/src/bounds.test.ts` | Modify | 1, 2, 5 to 7 | Every page |
| `README.md`, `docs/development.md`, `CHANGELOG.md` | Modify | 6, 7 | The short guide, the variables, the new file |

## Interfaces

```ts
// Generated from Rust. The fields of the session stay flat, so today's shape only grows.
type AuthSnapshot = {
  revision: number;
  login: "checking" | "trying" | "waiting" | "finishing" | null;
} & (
  | { state: "missing_client_id" }
  | { state: "logged_out"; ended: boolean }
  | { state: "client_id_unknown" }
  | { state: "logged_in"; account: string | null }
);

type LoginAnswer =
  | { outcome: "connected"; auth: AuthSnapshot }
  | { outcome: "cancelled"; at: "checking" | "trying" | "waiting" | "finishing" };
```

| Command | Takes | Answers |
|---|---|---|
| `auth_status` | Nothing | `AuthSnapshot` |
| `auth_login` | `{ clientId?: string }`; without it, the ID in force | `LoginAnswer` |
| `auth_login_cancel` | Nothing | Nothing, once the port is free. Never fails |
| `auth_logout` | Nothing | `AuthSnapshot` |
| `spotify_form_open`, `spotify_dashboard_open` | Nothing | Nothing, or `BROWSER_UNAVAILABLE` |

`Unchecked` never crosses: `auth_status` asks first, and the task sends nothing for it.

| New code | When | Page |
|---|---|---|
| `CLIENT_ID_EMPTY` | Nothing but spaces | The box |
| `CLIENT_ID_SHAPE` | Not 32 hexadecimal characters | The box |
| `CLIENT_ID_UNKNOWN` | `invalid_client` | The box if a text was sent, else "Set up again" |
| `CLIENT_ID_NOT_SAVED` | The file | The box |

The codes for the network, the browser, the port, a refusal, ten minutes and the credential store exist (`commands/error.rs:200-252`) [V]. All others share the general text. `KNOWN_CODES` in the UI is a `Record`, so a code without a text does not compile.

No error carries the text that was sent. The argument type has no `Debug`.

## Logs

Fixed sentences, and values only under names the log already allows (`src-tauri/src/log/fields.rs:42-61`) [V]. No new name.

| Line | Level | Field |
|---|---|---|
| a Client ID was checked with Spotify | info | `outcome`: `known`, `unknown`, `no_answer`, `other` |
| the listener cancelled a connection | info | None |
| the Client ID changed; the stored login was forgotten | info | None |
| the Client ID file was not read | warning | `kind` |
| the Client ID file was not understood and was kept aside | warning | None |
| the Client ID could not be saved | warning | `kind` |
| port 8898 could not be used; using another | info | None |
| the port variable is not a port and is not used | warning | None |

The existing line about an unexpected `state` stays, once per wait.

## Migration of the maintainer's copy

No file is converted and the database does not change.

1. First start with slice 6: the release copy ignores the variable and has no file. The session is `NoClientId`. The login entry is not even read. The start page shows and nothing plays.
2. "I have a Client ID", the same ID, Connect. The check says it is known.
3. The file held none before, so the login is kept. It is tried and works: the shelf, with no browser.
4. A saved pause belongs to the same owner and holds.

Before slice 6 nothing changes for that copy: the file is looked at first, then the variable.

Going back to an older build works while the variable is still set. Keep it until 1.1.0 has been used for a while.

## Testing Strategy

Strict TDD: each row starts as a failing test. The first one of slice 2 reproduces the fault that was only read: a rejection found by the poller leaves the gate and Settings "connected".

| Layer | What | How |
|---|---|---|
| Adapter, attempt | Cancel at each of the four moments; cancel against a save in both orders; a second login right after; a late answer beside a new login | Paused tokio clock, wiremock with delays, `MemoryTokenStore` |
| Adapter, stored login | Replacement stored after a cancel; `held` until the next press; each answer of decision 5 | Same |
| Adapter, loopback | Wrong and missing `state`; reload within 60 s; closed after it; port free after cancel; busy 8898 gives another; both fail; 9:59 and 10:00 | Real sockets on 127.0.0.1, always starting from a free port and never 8898 |
| Adapter, check | The four answers, 429, 500, a broken body, silence; the form holds no login | wiremock |
| Adapter, change | Different, same and first ID; failed save; failed clear; connected meanwhile; a refresh in flight | Fake `ClientIdFile` that records the order |
| Adapter, pauses | Each kind after a change; the same ID; a late refusal of the old ID; none with no ID | `InMemoryQuotaPauses` |
| Shell, file | Every row of decision 4; unknown keys; a held file | Temporary folders |
| Shell, rules | Both variables in both copies | A lookup function, never the real environment |
| Shell, event | One sender, found twice, name later, order of revisions; poller with no ID writes nothing | Mock runtime |
| Shell, permissions | Exact list of commands; still no `opener:` | `config_tests.rs` |
| Privacy | A planted 32 character ID, a refused text (twice), a code; the file, the check, a cancel and a change | `log_leaks.rs` |
| UI, model | Every combination of `screenFor` has a key that works; no older revision wins | Pure tests |
| UI, texts | Banned words, explained terms, every code has a text | Over `setupTexts.ts` |
| UI, views | Focus, step number, announced once, keyboard path, text kept or removed, no ID in Settings | Testing Library |
| UI, bounds | Every page, state and failure at 2x, 3x, 4x in both faces | `bounds.test.ts` |

**Tests that must change, because the behaviour does:** in `crates/elepe-spotify/tests/auth.rs`, `a_state_mismatch_rejects_the_login_and_stores_nothing` (now keeps waiting), `a_taken_port_is_reported_instead_of_hanging` (now uses another) and `a_missing_client_id_stops_before_anything_starts` (slice 6). In `loopback.rs`, `the_port_is_released_once_the_callback_arrived` (now after 60 s or a cancel). In `auth/mod.rs`, `config_rejects_a_port_that_is_not_a_number`. In `log_leaks.rs`, the wrong `state` flow must be followed by a right one, or it would wait out its 5 s limit.

**Only a live check can prove** (USER):

1. Copy works in the window, development and release.
2. A login on a port other than 8898, approved, with 8898 held. It was proven once before this code.
3. The page reloads in the default browser.
4. The browser opens on both of Spotify's pages.
5. Narrator reads the step, a failure and "Copied", once each.
6. The maintainer's release copy is back on its shelf with one paste and no browser.
7. An unknown ID and a real one get the answers of decision 6.

## Threat Matrix

The change opens the browser from two new places and keeps a loopback port open for longer. It runs no shell.

| Boundary | Applicability | Design response | Planned RED tests |
|---|---|---|---|
| Documentation-like paths | N/A: no file is classified or run | None | None |
| Git repository selection | N/A: no git | None | None |
| Commit state | N/A: no git | None | None |
| Push state | N/A: no git | None | None |
| PR commands | N/A: no PR automation | None | None |
| Opening the browser | Applicable | The web view passes no address. Two constants and the authorize address, https only | The commands take no argument; the opened address is exact; no `opener:` permission |
| Requests on the loopback port | Applicable | Only 127.0.0.1, only this login's `state`, a static page, 8 KB and 2 s per connection. PKCE makes a stolen code useless | Wrong, missing and repeated `state`; a silent connection; another path |
| How long the port is held | Applicable | At most ten minutes and 60 seconds. Cancel and a new login close it first | Port free after each end |
| The client secret pasted by mistake | Applicable | Sent only to Spotify in the check. Removed from the box, never saved, logged or repeated | Planted text in every flow; the file unchanged |
| The user's file | Applicable | Written whole or not at all; a broken one kept aside | Rows of decision 4 |
| Values in the log | Applicable | Fixed words only | `log_leaks` |

## What the prototypes must show

Drawn on the art grid, at 2x, 3x and 4x, in both faces, with a made-up ID such as `0123456789abcdef0123456789abcdef`. The **accessible face at 2x and 4x is the tightest** and must be drawn first.

**Measures** (from `textMetrics.ts` and `textSize.ts`) [V]. The panel gives 172 x 223 art px inside; a display row 171; the inside of Settings 172 x 267.

| Scale | Line, pixel / accessible | Key height, pixel / accessible |
|---|---|---|
| 2x and 4x | 14 / 15 | 18 / 19 |
| 3x | 9 / 10 | 13 / 14 |

Gaps are 2.

**Room for text** at 2x accessible, about 22 characters a line [A]:

| Page | Fixed parts | Left for the text |
|---|---|---|
| A step with two rows of keys | Heading, step line, keys, gaps: about 80 | About 9 lines |
| A step that shows the address | The same and two lines | About 7 lines |
| The box | The same and a field of about 36 | About 7 lines, 150 characters |

- **A failure on the box takes the place of its text.** There is no room for both. The draft for an unknown code has about 125 characters, so it fits.
- **The ID on two rows.** The widest hexadecimal digits need about 9.2 art px each at 2x accessible: about 18 per row in a field 166 wide. Two rows always, also at 3x, so nothing jumps.
- **The address on two rows**, cut at a fixed place: `http://127.0.0.1:8898` and `/callback`. The clipboard gets one line.
- **Rows of keys** must be drawn with the final words. "I have a Client ID" and "Spotify shows an error" are long: each needs a row of its own [A].

**States to draw:**

1. Start, and the seven steps, with "Copied" and "Not copied". Step 1 also with a browser that did not open.
2. The box: empty, focused with the caret, full on two rows, and each of its five failures. Also as opened from Settings.
3. Checking, trying the login, waiting and finishing. "Trying" and "finishing" may share the look of "checking"; each has Cancel.
4. The two help pages.
5. Connect, Connect again, and "Set up again".
6. The longest failure with "Try again".
7. Settings with the row, without its line and with each of its two lines. The space for the line is always kept.
8. The display with the three pairs of rows of decision 11.
9. The page in the browser: its one text, for approval.

The approved words go into `setupTexts.ts` and into tests.

## PR Slices

Authored lines outside `openspec/` and the generated bindings, additions plus deletions, tests included [A]. Stacked to main, in this order. Each compiles, passes clippy and leaves `main` usable.

| PR | Content | Main files | Lines | `main` after it |
|---|---|---|---|---|
| 1 | Attempt and Cancel, also while the exchange runs; ten minutes; old tabs ignored; the page that reloads; "Try again" that connects | `auth/{mod,attempt,loopback,error}.rs`, `commands/auth.rs`, permissions, `authStore`, `AuthView` | 450-600 | A wrong ID traps nobody |
| 2 | The watch value, one sender, revisions, the screen of an ended login, the display rows, the poller | `auth/mod.rs`, `commands/auth.rs`, `poller.rs`, `authStore`, `App`, `ShelfContainer`, `displayLine` | 350-450 | Every screen agrees |
| 3 | `json_file.rs`, `spotify.json`, the holder, the pauses | `json_file.rs`, `client_id.rs`, `preferences.rs`, `auth/client_id.rs`, `http/*` | 600-780 | The file first, then the variable, in every copy |
| 4 | The check, the order of a change, the stored login first, `held`, the free port, the codes | `auth/{mod,check,loopback,error}.rs`, `commands/error.rs` | 350-500 | A wrong ID is told before the browser opens |
| 5 | `setupStore`, `screenFor`, the box, the pages of a connection | `ui/src/features/auth/*`, `App`, `bounds.test.ts` | 500-700 | An ID can be pasted. The variable still works |
| 6 | The guide, Copy, Open, help. Release copies stop reading the variables | `GuideView`, `HelpView`, `clipboard.ts`, `spotify_pages.rs`, `client_id.rs` | 550-750 | The first run is complete |
| 7 | The row in Settings, README, docs, changelog | `SettingsView`, `settingsLayout.ts`, docs | 250-400 | Finished |

**Total: 3,050 to 4,180.** All are likely to pass 400 lines or come near it; the maintainer raised the limit to 800 on 2026-12-24. Slices 3 and 6 can come close to 800:

- Slice 3 splits cleanly into 3a (the file helper, with no change of behaviour) and 3b (the holder, the file and the pauses). Split it if 3a and 3b together pass 700.
- Slice 6 splits into 6a (guide and copy) and 6b (help, and the change of the variable rule). The rule must come last.

**Order that must hold:**

- Until slice 5 the text for a missing ID still names the variable, because there is no other way in. The test of banned words starts in slice 5 for the new texts and covers everything in slice 6.
- `auth_login` takes the ID in Rust in slice 4, but the UI sends one only from slice 5.
- Slices 1 to 4 do not wait for the art. The new texts of 1 and 2 need approval.

## Migration / Rollout

Before 1.1.0, revert the slices newest first. An older build ignores `spotify.json`. Reverting slice 6 brings the variable back in release copies. After 1.1.0, fix forward: the file, its key and the registered address stay.

## Risks

| Risk | Likelihood | Response |
|---|---|---|
| Copy does not work in the real window | Low | Live check first in slice 6, with a fallback ready (decision 14) |
| A lock taken out of order stops the app | Low | One written order, no `await` under a plain lock, tests with every pair |
| Moving the file code breaks the preferences | Low | Its tests stay unchanged; 3a alone if it grows |
| The bigger total tires the review | Medium | Clean splits for 3 and 6 |
| A stored login that Spotify refuses with another code than `invalid_grant` never opens the browser | Very low | The spec asks for it. The listener can enter another ID. The log has the code |
| Spotify answers a refusal without `state` | Very low | Cancel and ten minutes |
| "Opened" and no page shows | Low | The waiting page has two ways out |
| Spotify pages with no screenshot | Known | Those words are not written until the maintainer sends them |

## Open Questions

None blocks the tasks. The three missing screenshots block only the final texts of slices 5 and 6.
