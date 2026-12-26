# Exploration: Client ID and setup guide (1.1, step 5)

Date: 2026-12-25. Change: `client-id-setup`. Paths are relative to `C:\elepe`.

Marks: **[V]** verified in the code or on the cited page. **[I]** inferred. **[U]** unknown, needs a test.

Web pages were read on 2026-12-25 through a tool that summarizes them. Recheck any quoted wording before it becomes guide text.

Not reopened: one Client ID per listener as Spotifast does, identifier `x8ar.elepe`, updates by notice only, English texts in 1.1 ready for Spanish, no scrolling, the brand vocabulary, nothing plays on open, the login in Windows Credential Manager, and prototypes before visual work.

## The short version

1. The Client ID is read once, at start, from `ELEPE_SPOTIFY_CLIENT_ID`. There is no field, file or check.
2. Several states are dead ends: a wrong ID (five minute wait), and any failure that is not retryable (no key at all).
3. Spotify's documentation says a PKCE app may use any port on a registered loopback path. If a live test confirms it, a busy port 8898 stops being a failure.
4. Refresh tokens now last six months, so every listener connects again twice a year. The reconnect path is part of this step.
5. The size is larger than the earlier estimate of 850 to 1,150 lines.

## 1. Today

### 1.1 Where the Client ID comes from [V]

- Variables: `ELEPE_SPOTIFY_CLIENT_ID` and `ELEPE_SPOTIFY_REDIRECT_PORT`, default port 8898 (`crates/elepe-spotify/src/auth/mod.rs:58-66`).
- Read once, during Tauri `setup`, by `AuthConfig::from_env()` (`src-tauri/src/lib.rs:80-89`, called at `:245`). Values are trimmed and blank counts as unset (`auth/mod.rs:154-172`).
- It is copied into `SpotifyAuth` and into `SpotifyBackend.client_id` (`src-tauri/src/auth_backend.rs:60-77`). The saved quota pauses belong to a hash of it (`crates/elepe-spotify/src/http/saved_pauses.rs:96-107`).
- A change needs a restart.

### 1.2 Missing, wrong, changed

| Case | What happens | Mark |
|---|---|---|
| Missing | `status` answers `MissingClientId` without reading the session (`src-tauri/src/commands/auth.rs:35-38`). The gate names the variable and has no key | [V] |
| Malformed or unknown | No local or remote check. The browser opens, Spotify shows its own error there and never redirects ([authorization docs](https://developer.spotify.com/documentation/web-api/concepts/authorization)). Elepé waits 5 minutes (`auth/mod.rs:140`) | [V] |
| Unknown ID with a stored login | The refresh probably gets `invalid_client`, which maps to "Spotify rejected the request.", not retryable, so no key (`src-tauri/src/commands/error.rs:241-243`) | [I] |
| Changed to another valid ID with a stored login | The refresh probably gets `invalid_grant`, so the login is deleted and the listener is logged out | [I] |
| Bad port variable | `UnavailableBackend`: every command fails with `INVALID_CONFIG` (`lib.rs:110-118`, `auth_backend.rs:135-168`) | [V] |

### 1.3 Connection screen [V]

The gate takes the place of the shelf (`ui/src/features/auth/AuthView.tsx:27-71`, `ui/src/App.tsx:143-151`).

| State | Heading | Body | Key |
|---|---|---|---|
| loading | Spotify | "Checking your Spotify session…" | none |
| logged_out | Connect to Spotify | "Elepé needs your Spotify account to show your shelf." | Connect to Spotify |
| connecting | Waiting for your browser | "Approve Elepé in the Spotify page that just opened. This can take a few minutes." | none |
| denied | Access not granted | "Spotify access was not granted, so nothing was changed. You can try again whenever you like." | Try again |
| missing_client_id | Spotify client ID needed | "Set ELEPE_SPOTIFY_CLIENT_ID to the client ID of your Spotify app, then restart Elepé. The README explains how to create the app." | none |
| error | Spotify problem | the message from Rust | Try again, only if retryable |
| connected | (no gate) | account name and "Log out" in Settings (`SettingsView.tsx:146-153`) | |

The display also says "Connect to Spotify first." in every checked state that is not connected (`App.tsx:86-89`, app-shell spec).

Error messages (`commands/error.rs:195-262`):

| Message | Retryable |
|---|---|
| "Spotify client ID is not configured: set ELEPE_SPOTIFY_CLIENT_ID." | no |
| "A Spotify setting is invalid. Check ELEPE_SPOTIFY_CLIENT_ID and ELEPE_SPOTIFY_REDIRECT_PORT." | no |
| "A login is already waiting for the browser." | no |
| "Elepé could not listen for the Spotify redirect. Another program may be using the port." | yes |
| "The system browser could not be opened." | yes |
| "The login timed out before the browser returned." | yes |
| "The browser response did not belong to this login. Please try again." | yes |
| "Access was not granted in the browser." (shown as the denied state) | yes |
| "Spotify rejected the request." | no |
| "There is no valid Spotify session. Log in again." | no |
| "Spotify could not be reached." | yes |
| "The system credential store failed." | no |
| "Something went wrong while talking to Spotify." | no |

**Found:** "Try again" on the error state runs `onRetry`, which only reads the status again (`AuthContainer.tsx:27-29`). After a timeout or a busy port it goes back to "Connect to Spotify" and needs a second press.

### 1.4 The wait and the callback page [V]

- No cancel exists in the UI, the store, the commands or `SpotifyAuth`. A second login is refused while one runs (`auth/mod.rs:242-245`).
- The listener binds `127.0.0.1:8898`, answers the first `GET /callback` and is dropped (`auth/loopback.rs:64-90`). **A reload finds nothing listening**, so the browser shows a refused connection although the login worked.
- The page says "You can close this tab and return to Elepé." It is sent before `state`, the error parameter or the code exchange are checked (`loopback.rs:27-30,86-89`; `auth/mod.rs:266-296`), so it says the same on failure.
- Any request on `/callback` ends the wait. A stale tab from an earlier attempt therefore fails the current one with a state mismatch [I].

### 1.5 `invalid_grant` [V]

`auth/mod.rs:419-448`: the stored token is deleted only if it is still the rejected one. A newer stored token is kept and tried once. Network errors, 429 and 5xx never delete it.

**Gap [I]:** the auth store reads the status on mount and on retry only, `auth://changed` is emitted only by login and logout, and only `ShelfContainer` listens to it. A token rejected during a run probably leaves the gate and Settings saying "connected" while the shelf and fader say logged out.

### 1.6 Development and release copies [V]

| | Release | Development |
|---|---|---|
| Folder | `%LOCALAPPDATA%\x8ar.elepe` | `%LOCALAPPDATA%\x8ar.elepe.dev` |
| Keyring service (account `spotify-refresh-token`) | `elepe` | `elepe-dev` |
| Client ID variable and port | shared | shared |

Sources: `identity.rs:25-54`, `token_store.rs:11-37`, `docs/development.md:86-108`. Two copies waiting for a login at once collide on port 8898 [I].

## 2. What Spotify asks of a new app today

| Topic | Finding | Source |
|---|---|---|
| Create | "Create app", then App name, App description, at least one Redirect URI, accept the Developer Terms of Service and Design Guidelines, Save. Client ID is on the app page [V] | [Apps](https://developer.spotify.com/documentation/web-api/concepts/apps), [Getting started](https://developer.spotify.com/documentation/web-api/tutorials/getting-started) |
| API to tick | **Web API** according to [Spotifast](https://spotifast.rocks/getting-started/). The official pages read do not mention the checkbox. Exact dashboard labels and any Website field are [U]: a screenshot from the maintainer settles it | |
| Redirect URI | HTTP allowed on loopback IP, `localhost` not allowed, "The Dashboard doesn't accept a loopback address without a port" [V] | [Redirect URIs](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri) |
| Port | "In a PKCE request, Spotify accepts any port on a loopback address, as long as the path matches a registered loopback URI" [V on the page, U live] | same |
| Premium | "The app owner needs Spotify Premium" [V] | [Access tiers](https://developer.spotify.com/documentation/web-api/concepts/access-tiers) |
| Users | Personal tier: "The app owner and up to five other Spotify users you add in User Management". The owner does not need to add themselves [I]; the current README says to add the account you log in with | same |
| Tier | Development Mode is now the Personal tier, Extended Quota is now Business [V] | [Announcement, 2026-12-08](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers) |
| Apps per account | Up to 25 [V] | [Apps](https://developer.spotify.com/documentation/web-api/concepts/apps) |
| Quota | Account-level quotas shared across a person's Personal apps, plus rate limits [V] | [Access tiers](https://developer.spotify.com/documentation/web-api/concepts/access-tiers) |
| 2027-01-07 | New terms and policy bind existing developers. "You must use a separate Security Code for each SDA" [V] | [Terms](https://developer.spotify.com/terms) (updated 2026-12-08), [Policy](https://developer.spotify.com/policy), announcement |
| Also required | A disconnect mechanism, deletion of personal data within five days of it, a privacy policy [V] (step 9) | [Policy](https://developer.spotify.com/policy) |
| Refresh token | "6 months (180 days)" from authorization; refreshing does not extend it; then `400 invalid_grant`. Announced 2026-06-18, existing apps from 2026-07-20 [V] | [Announcement](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration), [Refreshing tokens](https://developer.spotify.com/documentation/web-api/tutorials/refreshing-tokens) |

## 3. How Spotifast does it

| Point | Spotifast | Mark and source |
|---|---|---|
| Screen | The sign-in screen itself: create the app, redirect URI with a Copy button, tick Web API, accept terms, save, paste the Client ID, "Sign in with Spotify". It says it takes about two minutes and that Premium is needed to register | [V] [Getting started](https://spotifast.rocks/getting-started/) |
| Redirect | `http://127.0.0.1:8989/login`; the browser opens only once the port is free, else "Try again" | [V] same, [How it connects](https://spotifast.rocks/how-it-connects/) |
| Format check | Exactly 32 hex characters, trimmed | [V] [src/auth.rs](https://github.com/crmne/spotifast/blob/main/src/auth.rs) |
| Pre-check | Posts a deliberately invalid code to the token endpoint. `invalid_client` means unknown, `invalid_grant` means known, anything else (also offline) is undecided and it goes on to the browser | [V] same |
| Cancel and timeout | The source has a cancel signal and a 10 minute limit. The documentation does not describe a cancel control | [V] source |
| Callback server | Keeps listening until a request with the right path, `state` and code arrives; others get an error page | [V] source |
| Help with errors | "Invalid redirect URI" (address differs), unknown Client ID, account not under User Management or no Premium. The waiting screen explains that the redirect error never reaches the app | [V] documentation |
| Storage | `web_client_id` in plain `settings.json`; tokens in the OS credential store | [V] [settings and files](https://github.com/crmne/spotifast/blob/main/docs/_reference/settings-and-files.md) |
| Sign out | Keeps the Client ID | [V] same |
| Change of ID | "Changing the personal Client ID clears that app's old grant" | [V] same |

## 4. A cheap check of the Client ID

**Request** (one, when the listener presses Connect or saves an ID):

```
POST https://accounts.spotify.com/api/token
grant_type=authorization_code
code=elepe-client-check
redirect_uri=http://127.0.0.1:8898/callback
client_id=<the ID>
code_verifier=<fresh random verifier>
```

| Answer | Meaning | Elepé does |
|---|---|---|
| 400 `invalid_client` | Unknown ID | Says so, opens nothing |
| 400 `invalid_grant` | ID known, the fake code refused | Opens the browser |
| Request not sent | Offline | Says Spotify could not be reached, offers to try again |
| Anything else | Undecided | Opens the browser; never block on a guess |

- **Documented:** the two error codes are ([authorization](https://developer.spotify.com/documentation/web-api/concepts/authorization)). Using them as a probe is not. Third parties report `400 invalid_client` for an unknown ID ([tape-craft issue 17](https://github.com/robert-nagy/tape-craft/issues/17)) [U for Elepé].
- **It cannot check** the redirect URI, the Web API tick, the user list or Premium [I].
- **Quota and terms:** the token endpoint is not the Web API, and one call per press is small. Terms IV forbid "excessive service calls that are not strictly required", so no checking while typing or on a timer [I]. Spotify may change the answer order, which is why only `invalid_client` blocks.

**Proposed probe for the maintainer** (USER task, not run). Run it with the real ID, then with 32 zeros, then with the real ID and an unregistered path. Note only the status and the `error` field.

```powershell
$verifier = -join ('a'..'z' + 'a'..'z' | Get-Random -Count 50)
curl.exe -s -w " %{http_code}" https://accounts.spotify.com/api/token -d grant_type=authorization_code -d code=elepe-client-check -d redirect_uri=http://127.0.0.1:8898/callback -d client_id=YOUR_ID -d "code_verifier=$verifier"
```

A second live check: with 8898 registered, log in on another port and see whether Spotify accepts it.

## 5. Options and recommendations

### 5.1 Where the Client ID lives

| Option | For | Against |
|---|---|---|
| `preferences.json` | Exists, tolerant read and save | `Preferences` is `Copy` and travels to the UI whole (`preferences.rs:46-62`); an unreadable file is set aside, taking the ID with it |
| **Own file `spotify.json`** | Separate life from display choices; per copy; removed with the data folder | A second small reader and writer |
| Database | Backed up | A migration for one string; unreadable when the database is |

**Recommended:** `spotify.json` as `{"clientId": "..."}`, with the preferences rules (atomic save, unknown keys kept, never a failed start).

**The variable afterwards:** (a) ignored everywhere; (b) overrides the file; (c) **used only by a development copy when the file has no ID** (recommended). The release copy then behaves the same on every machine, and the repository examples keep using the variable. The maintainer pastes the ID once in the release copy.

### 5.2 The login when the ID changes

| Option | For | Against |
|---|---|---|
| One keyring name per ID | Switching back keeps the login | The spec forbids renaming the entry; the uninstaller deletes one fixed name (`src-tauri/windows/hooks.nsh:23-30`); orphaned tokens |
| **One entry, drop the token when the ID changes** | No installer or spec change to the name | Switching back means connecting again |

**Recommended:** the second. Clear only when a different ID replaces a saved one. On the first save over an existing login (the maintainer's upgrade), keep it; a mismatch clears itself through `invalid_grant`.

Changing the ID at run time needs more than a setter. `SpotifyAuth.config` and the quota pause owner are fixed at construction. Recommended: a shared Client ID source read on each use, and allow the change **only while not connected**. Restarting the app instead is simpler but runs the exit and single instance paths [U].

### 5.3 Cancelling a connection

**Recommended:** a `auth_login_cancel` command. `login` races the callback wait against a cancel signal, releases the port and the gate, and the screen returns to "Connect to Spotify" with no error. Cancel applies while waiting for the browser only; once the code is being exchanged the login finishes. Keep the 5 minute limit as a backstop.

With it, in the same PR: ignore requests whose `state` does not match and keep waiting, and keep serving the static page for about a minute after the callback so a reload works. The port must be freed when a new login or a cancel starts.

### 5.4 Where the guide lives and how it opens links

| Option | For | Against |
|---|---|---|
| **In the app, mirrored briefly in the README** | Where the listener is stuck; works with the installer alone | Needs prototypes and translated text |
| Web page | Room for screenshots | Something more to publish and keep current |
| README only | Cheap | Installed users never see it |

**Links:** follow the log folder pattern (`commands/log.rs`). A Rust command with **no argument** opens `https://developer.spotify.com/dashboard`. The webview gets no opener permission (`capabilities/default.json`).

**Copy:** first try `navigator.clipboard.writeText` on the key press [U in this window]; fall back to a fixed Rust command.

**The field:** `ui/src` appears to have no text input today (a search for `<input` and clipboard use found none). Paste by keyboard and mouse, focus, Escape and the focus ring are new work.

### 5.5 Changing it later

A row in Settings, "Spotify Client ID", shown connected or not. Not connected: opens the guide at the paste page. Connected: says to log out first. Settings is 180 x 275 art px (`design/art/layout.json:22`) and already counts its rows (`settingsLayout.ts:15-19`); whether one more fits at 2x accessible is [U].

### 5.6 Disconnect and uninstall

- **Log out:** remove the token, keep the Client ID, as Spotifast does. Deleting the listener's plays on disconnect stays in step 9.
- **Uninstall, box ticked:** the data folder goes, so `spotify.json` goes. The box already says "settings". No installer change [I from the uninstall spec].
- **Box unticked:** kept. The variable is never touched.

### 5.7 Logs

The log MUST NOT hold the Client ID (local-log spec, `openspec/specs/local-log/spec.md:71`). Keep the fixed IPC messages, add no log field for it, never log the request body or authorize URL, and extend `src-tauri/tests/log_leaks.rs` to the file read, the save, the probe and the cancel. The ID is public, but it identifies the listener's account.

## 6. One-way doors in 1.1.0

| Choice | Fixed as | Leaves room by |
|---|---|---|
| Registered redirect URI | `http://127.0.0.1:8898/callback`, typed by each listener into their own dashboard | The **path** is the real door. If any port is accepted, fall back to a free one when 8898 is busy. Changing the path means every listener edits their app |
| File name and format | `spotify.json`, key `clientId` | A JSON object, unknown keys kept, a key never changes meaning |
| Credential | service `elepe`, account `spotify-refresh-token`, raw token (already fixed) | A new format would need a new entry and uninstaller support |
| Variable | Ignored by release copies | Easy to add back, hard to remove once someone relies on it |
| Scopes | Five (`auth/mod.rs:69-75`) | Adding one later means connecting again [I]; add it only when a feature needs it |

The older copy risk is low: 1.0.0 has no installer and reads neither this file nor these folders.

## 7. Impact

### Files

- `crates/elepe-spotify/src/auth/{mod,loopback,error}.rs`, `tests/auth.rs`
- `crates/elepe-spotify/src/http/{client,saved_pauses}.rs` (pause owner follows the ID)
- `src-tauri/src/{lib,auth_backend}.rs`, new `client_id.rs`, `commands/{auth,error}.rs`, `build.rs` and `capabilities/default.json` for the new commands [I], `tests/log_leaks.rs`
- `ui/src/features/auth/*`, a new guide view, `features/window/{SettingsView,TopBarContainer,settingsLayout}`, `ui/src/ipc/{client,errors}.ts`, `App.tsx`, `bounds.test.ts`
- `README.md`, `docs/development.md`, `CHANGELOG.md`

### Specs

- `spotify-auth`: "Configurable client ID" rewritten; add check, cancel, change of ID, callback reload, six month reconnect. The open `release-build` change also modifies this spec ("Secure token storage").
- `app-shell`: gate states, guide paging, Settings row, air around text, no scrolling.
- `local-log`: cancel and probe lines, leak test.
- `app-identity`: the new file in each copy's folder, if stated there.

### Size and PR split (estimates, tests included) [I]

| PR | Content | Authored lines | Art approval |
|---|---|---|---|
| 1 | Cancel, callback reload, stray `state`, gate notices an expired login | 400-600 | no |
| 2 | `spotify.json`, live Client ID source, variable rule, commands | 500-700 | no |
| 3 | Format check, token probe, `invalid_client`, messages | 250-350 | no |
| 4 | Guide pages, field, Copy, dashboard link, Cancel key | 600-750 | yes |
| 5 | Settings row, change flow, docs | 250-400 | yes |

Total about 2,000 lines (range 1,600 to 2,300 allowing overlap), well above the earlier 850 to 1,150. PRs 1 and 2 are near the 800 limit and may need a further cut. PR 2 keeps the variable fallback in all copies until PR 4 gives a field, so no merge leaves the app unusable.

### Screens that need a prototype

1. Guide pages in the shelf panel (180 x 231 art px, `layout.json:21`), at 2x to 4x and both faces:
   - 1: why your own Client ID, Premium, open the dashboard
   - 2: create the app, redirect URI with Copy
   - 3: tick Web API, accept terms, save
   - 4: paste the Client ID, Connect
2. Field states: empty, not a Client ID, checking, unknown to Spotify, offline.
3. Waiting screen with Cancel and the "Invalid redirect URI" explanation.
4. Settings with the new row.
5. Connect again after six months.
6. Optional: the callback page in the browser.

## 8. Decisions

### The code already answers

- Nothing checks or stores an ID today, and no cancel exists.
- One keyring entry per copy, fixed by spec and by the uninstaller.
- The uninstaller box already covers a file in the data folder.
- Each copy has its own folder, so each can hold its own ID.
- Links and folders are opened from Rust with no argument from the UI.

### For the maintainer, one at a time

| # | Question | Options and consequences | Recommended |
|---|---|---|---|
| D1 | Where does Elepé keep your Client ID? | Its own small file: clean, one more file. With the display settings: less code, can be lost with a damaged settings file | **Its own file** |
| D2 | What happens to the old environment variable? | Ignored: simplest to explain. Still wins: confusing support. Development copy only: convenient for you, one rule to remember | **Development copy only** |
| D3 | If the ID changes, what happens to the login? | Forget it and connect again. Keep one per ID: more code and uninstaller changes | **Forget it** |
| D4 | May the ID be changed while connected? | No, log out first: simple and safe. Yes: one step fewer, more cases around a playing side | **Log out first** |
| D5 | Where is the guide? | In the app plus a short README; a web page; README only | **In the app** |
| D6 | If port 8898 is busy? | Use another port automatically (needs the live test). Keep failing with a message | **Another port, if the test passes** |
| D7 | How strict is the Client ID format? | Exactly 32 hex characters: catches paste mistakes, breaks if Spotify changes the shape. Only letters and digits, no spaces: looser, relies on the probe | **32 hex**, as Spotifast, after you confirm yours matches |
| D8 | How long may the browser wait, now with Cancel? | 5 minutes as today; 10 as Spotifast, friendlier for a first-time setup | **10 minutes** |
| D9 | What if Elepé cannot check the ID (offline)? | Say so and stop; open the browser anyway | **Say so and stop** (offline, the browser cannot work either) |

## 9. Gaps and risks

- **[U]** The probe's real answers, and whether `invalid_client` comes before other checks.
- **[U]** Whether Spotify really accepts another port with PKCE.
- **[U]** Exact dashboard labels, the Website field, whether "Elepé" with the accent is accepted as an app name.
- **[U]** What an account missing from User Management sees. Probably the login succeeds and the Web API then answers 403 [I], which Elepé may show as a generic failure. The guide and the error copy should cover it; it needs a second account to test.
- **[I]** A login expiring during a run does not bring the gate back. Reproduce it with a failing test first.
- **[I]** A different Spotify account on the same copy shares the local shelf and history. Not checked; out of scope unless the maintainer wants it.
- **Terms:** from 2027-01-07 one app serving many Client IDs may be read as forbidden (first-installer exploration 1.2 and 1.7). Known and accepted.
- **Friction:** every listener needs Premium, a developer app, and a reconnect every six months.
- **Privacy:** prototypes, fixtures and screenshots must use a made-up Client ID.
- **Coordination:** `release-build` is still open and touches `spotify-auth`. `openspec/changes/preferences-survive/` was listed at the start of this exploration and not at the end, so another session is probably archiving it.

## 10. Decisions and live checks (2026-12-25)

The maintainer approved D1 to D9 as recommended, and added one rule: **the setup is for everyone, not only for people who know programming.** One step at a time, plain words, nothing technical that is not explained or copied by a key, in the way Spotify writes for its listeners.

**Token endpoint** (section 4), with the maintainer's leave, printing only the status and the error:

| Client ID | Redirect URI | Answer |
|---|---|---|
| Real | registered | 400 `invalid_grant`, "Invalid authorization code" |
| 32 zeros | registered | 400 `invalid_client`, "Failed to get client" |
| Real | path not registered | 400 `invalid_grant`, "Invalid authorization code" |

So the check tells a known ID from an unknown one, and it does not tell whether the redirect URI is right. The maintainer's ID has 32 lowercase hexadecimal characters.

**Another port:** a development copy started with port 8899 logged in and loaded the shelf (51 albums). The maintainer's app has only `http://127.0.0.1:8898/callback` registered (screenshots of 2026-12-25), so **this proves D6: Spotify accepts another port.**

**The Spotify dashboard**, from the maintainer's screenshots of 2026-12-25. This replaces what sections 2, 5, 7 and 9 say about its labels:

- **Terms first.** A listener may first meet the Spotify Developer Terms (updated 2026-12-08) and must accept them before the dashboard shows.
- **Dashboard.** Heading "Dashboard", key "Create app" at the top right. Beside it is "Spotify Soloist API Key", which is not ours and is a possible wrong turn. With apps already there, also "Create another app". The form has its own address: `https://developer.spotify.com/dashboard/create`.
- **Form "Create app"**, in this order: "App name" (required), "App description" (required), "Website" (optional), "Redirect URIs" (required) with one field "Redirect URI" and an "Add" key beside it, the check box "I understand and agree with Spotify's Developer Terms of Service and Design Guidelines", then "Save" and "Cancel". "Add" is easy to miss.
- **There is no API to tick.** The "tick Web API" step came from Spotifast and is dropped.
- **Page of an app.** Tabs "Basic Information", "User Management" and "Metrics". Under "Credentials": "Client ID" with a copy icon, and right below it "Client secret", hidden behind "View client secret". Copying the secret by mistake is a real risk. Whether it has the same 32 character shape is **[U]**. If it has, only the token check catches it.
- The page also says "Web API tier: Personal" and "Refresh token lifetime: 180 days".
- **Name.** "Elepé", with its accent, is accepted. The terms do not allow Spotify's marks in an app's name, so a suggested name must not contain "Spotify".

**Size:** the maintainer was told about 2,000 lines in five PRs.

## 11. Spotify's approval page (screenshot of 2026-12-25)

- The page is in the listener's own language, so Elepé never quotes its key.
- It shows the name the listener gave the app ("Allow Spotify to connect to ..."), the account, a "Not you?" link, what the app may do, and the keys to cancel and accept.
- After the access was removed in the Spotify account, the stored login was rejected at the next start and cleared, and the connect screen showed.
- To change the address of an existing app: open the app in the dashboard; under "Basic Information", the block "App details" has the key "Edit" at its right. It opens "App name", "App description", "Website" and "Redirect URIs", where a saved address has "Remove" and the empty field has "Add". The keys "Save", "Cancel" and "Delete app" are at the bottom.
- Still without a screenshot: the wrong address error. No text depends on it.
