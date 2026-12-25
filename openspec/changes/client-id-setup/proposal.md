# Proposal: Client ID and setup guide (client-id-setup)

Step 5 of version 1.1. Date: 2026-12-25.

Marks: **[V]** read in this repository, in a live check or in the maintainer's screenshots of the Spotify dashboard, both recorded in section 10 of the exploration. **[A]** assumption or arithmetic. **[U]** unknown, needs a test. **[S]** a Spotify page that no screenshot shows yet. Nothing was built or run for this proposal.

Decisions D1 to D9 (exploration, section 10) are settled and are used here as they stand. The screens and their words are those the maintainer approved on 2026-12-25 (round 2); the full list is `approved-texts.md`.

## Intent

Elepé 1.1 is for people who install it and have never seen a terminal. Today they cannot get past the first screen.

**Problem today [V]:**

- The Client ID comes only from an environment variable, read once at start. The first screen names the variable, sends the listener to the README and has no key (`ui/src/features/auth/AuthView.tsx`).
- A wrong Client ID opens the browser, Spotify shows its error there, and Elepé waits five minutes with no way out (`crates/elepe-spotify/src/auth/mod.rs`).
- Failures marked as not retryable show a message and no key.
- After a login that worked, reloading the browser page shows a refused connection (`auth/loopback.rs`).
- Spotify logins end after six months. When one ends while Elepé is open, the screens do not agree about it, and with a record on the platter there is no key to connect again.

**Success:** a person who has never programmed goes from the first start to their shelf with only what Elepé shows them. The maintainer's own copy keeps its shelf, history and login.

## The rule: the setup is for everyone

The maintainer's rule, as criteria that can be checked. Each becomes a requirement.

| # | Criterion | How it is checked |
|---|---|---|
| R1 | One action per page, told in at most two short sentences. At most one key that acts, plus the keys to move or leave. Only two pages have more: the first help page and step 1 when the browser does not open | A test over the texts and keys, and review of each page against its approved prototype |
| R2 | No technical word, except the labels of Spotify that the listener has to find. A small drawing shows where each one is. "PKCE", "token", "port", "loopback" and "environment variable" never appear in a release copy | A test over every setup text, with the list of words |
| R3 | What must match exactly is copied by a key, and the key says it worked. The listener types only the name and a description of their own | Test, and a live check on Windows |
| R4 | Every failure says what happened and what to do next | A test over every error code: no text without a next step |
| R5 | No dead end: every state has at least one key that works. Waiting always has Cancel | A test over every state |
| R6 | Readable at 2x, 3x and 4x in both faces, with no scrolling and nothing cut off | The bounds tests, with every page and every error |
| R7 | Usable by keyboard and by screen reader: focus goes to the new heading, the step number is read, errors and "Copied" are announced, the field has a name | Tests, and a live check with Narrator |
| R8 | A person who does not program completes it without help | **USER check** before 1.1.0, with one real person if the maintainer can find one |

**Room on a page.** The panel holds 172 x 223 art px [V]. The drawing takes 66 of its height, and the text, the box or the address and the keys share the rest.

**Two things do not fit on one line [A],** by the font tables in `textMetrics.ts`:

- A Client ID of 32 characters needs about 245 art px at 2x and 4x.
- The address `http://127.0.0.1:8898/callback` needs about 187.

A normal text box would scroll sideways, which "No scrolling" forbids. Both take two rows.

## Scope

### In Scope

1. The guide inside the app: a start page and five steps, each with a small drawing of where to act, and a field for the Client ID.
2. The Client ID in its own file, `spotify.json`, in the data folder of each copy (D1).
3. The variable read only by a development copy whose file has no ID (D2).
4. A check of the ID with Spotify before the browser opens (D7, D9).
5. A wait that can be cancelled, lasts ten minutes (D8) and is not ended by an old browser tab.
6. A browser page that survives a reload.
7. A free port when 8898 is busy (D6). Proven: a login on port 8899 worked with only 8898 registered [V].
8. A login that ends, at any moment, is noticed and leads to a key that connects again.
9. A row in Settings to change the ID while not connected (D4). A changed ID forgets the login (D3).
10. A short README, `docs/development.md`, the changelog, the log and its privacy test.

### Out of Scope

- The Spotify logo and links, the user agreement, the privacy page, and deleting data on disconnect (step 9 of the plan).
- Spanish. The texts are kept together so that it can be added.
- A warning before the six months end. Elepé does not know the date today.
- More than one Client ID, and separate shelves for different Spotify accounts.
- Any change to the installer or the uninstaller. The box already removes the whole data folder [V].
- New Spotify permissions. The five in use stay.

## Capabilities

### New Capabilities

- `spotify-setup`: the guide and its rules R1 to R7, the field and its states, the copy and open keys, the check with Spotify, where the Client ID is kept, and changing it later.

### Modified Capabilities

- `spotify-auth`:
  - "PKCE login": cancel, the ten minutes, another port, the page that reloads. **Its scenario "State mismatch" changes:** today it ends the login. It will be ignored and the wait goes on. No token is stored in either case.
  - "Configurable client ID": rewritten.
  - "Refresh": a rejected login is told to every screen. An ID that Spotify does not know keeps the stored login.
- `app-shell`: the states of the session screen, the row in "Settings panel", and what the display says when a login ends with a record on.
- `local-log`: "Events that are recorded" gains the check, the cancel and a Client ID file that cannot be read or saved. "Privacy is checked by a test" covers them.
- `app-identity`: "One local folder for the listener's files" and "Development copy has its own identity" name the new file.

No change is needed in `album-shelf`: "A pause MUST NOT be carried over to another Client ID" already says it [V]. The code must now keep that promise without a restart. The change `release-build` also has a delta for `spotify-auth`, on another requirement ("Secure token storage"), so archive it first.

## Approach

### Keeping the ID

- `spotify.json` holds `{"clientId": "..."}` and follows the rules of the preferences file: safe replacement, unknown keys kept, never a failed start.
- **Nothing is saved until Spotify has not refused it.** A wrong paste never replaces a good ID and never touches a login.
- Today the ID is fixed when the program starts, in the login and in the saved request pauses [V]. Both will read it from one shared place, so no restart is needed.

### Checking the ID

One request when the listener presses Connect, never while typing. The live checks of 2026-12-25 told a known ID from an unknown one [V].

| Spotify's answer | Elepé does |
|---|---|
| `invalid_client` | Says that Spotify does not know it. Saves nothing, opens nothing |
| `invalid_grant` | The ID is known: saves it and goes on |
| No connection | Says so and stops (D9). The text stays in the box |
| Anything else | Saves it and goes on: Elepé never blocks on a guess |

**The check cannot see a wrong address in the listener's Spotify app [V].** Spotify shows that error in the browser and never tells Elepé. This is why the waiting screen has a key for it.

After saving, Elepé **first tries a login that is already stored**, and opens the browser only if there is none or Spotify rejects it.

**The client secret, pasted by mistake.** It sits right below the Client ID on Spotify's page [V], so this will happen. Whether it has the same shape is [U]. If it has, only the check with Spotify catches it. So:

- The guide never asks for it. The drawing of step 5 lights "Client ID" and dims "Client secret" under it.
- A text that is refused is removed from the box. It is never repeated in a message, saved or logged.
- It could still reach Spotify, and only Spotify, in the check.
- The message for an unknown code says to copy "Client ID" and not "Client secret".

### Links and copying

- One command with no argument opens Spotify's page, as "Open log folder" does [V]. The web view gets no new general permission.
- Step 1 and the first help page open the dashboard, `https://developer.spotify.com/dashboard`. It has another key, "Spotify Soloist API Key", beside "Create app" [V], so step 1 names "Create app" and its drawing shows where it is.
- Only two fixed texts are copied: the address to register and, if the browser does not open, the address of Spotify's page. Whether the web view may copy on a key press is [U]. If not, fixed commands do it.

## First-run path

Words in quotes are Spotify's own labels, read in the screenshots [V]. The word in `[brackets]` is on a page with no screenshot yet **[S]** and must not be built from memory.

| Page | Heading | Text | Keys |
|---|---|---|---|
| Start | Welcome to Elepé | Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium. | Start / I have a Client ID |
| 1 of 5 | Open Spotify | Log in and press "Create app". Accept Spotify's terms if it asks. | Open the page / Back / Next |
| 2 of 5 | Name it | Name it Elepe. Any description will do. | Back / Next |
| 3 of 5 | Add this address | Paste it in "Redirect URI" and press "Add". (The address is shown below.) | Copy / Back / Next |
| 4 of 5 | Save | Tick the box and press "Save". | Back / Next |
| 5 of 5 | Paste your Client ID | Copy "Client ID" from Spotify and paste it here. (The box is below.) | Back / Connect |
| Checking | Checking with Spotify | One moment… | Cancel |
| Waiting | Waiting for you | Approve Elepé in your browser, then come back. | Spotify shows an error / Cancel |
| Done | (none) | The shelf appears. Nothing plays. | |

**Notes on the steps:**

- Each step has a small drawing of Spotify's page with the place to act lit. It is a help for the eye only: the text alone is enough, and a screen reader does not hear it.
- There is no "Web API" box to tick. The exploration took that step from Spotifast, and the form does not have it [V].
- **"Elepe" has no accent in step 2, and only there.** The listener types it, and a US keyboard cannot type the accent. Spotify's terms do not allow its marks in the name, so "Spotify" must never be in it.
- "Add" is easy to miss, so step 3 names it and its drawing lights it.

**Still without a screenshot [S]:** how the address of an app that already exists is edited.

**The page in the browser:** "You can close this page and go back to Elepé." It is true whether the login worked or not, and after a reload.

### When something fails

| What happened | Heading | Text | Keys |
|---|---|---|---|
| The box is empty | Paste your Client ID | Paste your Client ID here first. | Back / Connect |
| Not the right shape | The same | That is not a Client ID. Copy it again from Spotify. | Back / Connect |
| Spotify does not know it | The same | Spotify does not know this code. Copy "Client ID", not "Client secret". | Back / Connect |
| No connection, in the box | The same | No connection to Spotify. Check your internet and try again. | Back / Connect |
| It could not be saved | The same | Elepé could not save it. Try again. | Back / Connect |
| The browser did not open in step 1 | Open Spotify | Your browser did not open. Paste this address in it. | Copy / Try again / Back / Next |
| No connection, elsewhere | No answer from Spotify | Check your internet and try again. | Try again |
| The browser did not open to connect | Your browser did not open | Open your browser, then try again. | Try again |
| No way to hear back | Elepé is not ready | Restart your computer and try again. | Try again |
| The listener said no | Not connected | You did not approve Elepé. Try again when you like. | Try again |
| Ten minutes passed | Spotify did not answer | Ten minutes passed. Try again when you are ready. | Try again |
| Windows did not keep the login | Your login was not kept | Windows did not keep your login. Restart your computer and try again. | Try again |
| The saved ID is no longer known | Set up again | Spotify no longer knows your Client ID. Your shelf is safe. | Set up again |
| Anything else | Something went wrong | Elepé could not connect. Try again. | Try again |

- **A failure on a page that stays takes the place of its text**, on a dark band. So does a copy that failed: "Not copied. Select it and press Ctrl and C."
- **"Spotify shows an error"** cancels the wait and opens two help pages, linked by Next and Back. "Check the address", 1 of 2: "Your app at Spotify needs this address. Press `[Edit]`, add it and save.", with Copy, Open the page and Try again. "Check your account", 2 of 2: "Use the Spotify account that made the app. It needs Premium.", with Try again.
- **"Try again" really tries again.** Today it only reads the state, so the listener has to press twice [V].
- **An account that the app does not allow.** Probably the login works and the shelf is then refused [U]. Its text waits for a check with a second account. Until then the general shelf error must also say what to do.

## The path of an existing listener

This is the maintainer's release copy, connected today through the variable.

1. The new version opens. A release copy no longer reads the variable, and there is no `spotify.json` yet, so the Start page shows. **Shelf, history, preferences and login are untouched:** with no ID, the app does not use or clear the stored login [V].
2. The maintainer presses "I have a Client ID", pastes the same one and presses Connect.
3. Spotify knows it, Elepé saves it, tries the stored login and shows the shelf. **No browser and no second login.** A request pause already in force still counts, because it belongs to the same ID [V].

**What could go wrong:**

| Case | Result |
|---|---|
| A code that Spotify does not know | Nothing is saved and the login stays |
| The ID of another of their Spotify apps | Spotify rejects the login and it is cleared. They connect again. Shelf and history stay |
| No internet on that first start | The shelf stays hidden until the ID can be checked. Nothing is lost |
| Going back to the build before | It still reads the variable. **Keep the variable until 1.1.0 has been used for a while** |

The changelog tells people who come from 1.0.0 the same thing.

## A login that ends after six months

Spotify's page says "Refresh token lifetime: 180 days" [V]. It will happen to every listener, about twice a year, so it is a normal screen and not an error.

- **Today [V]:** a rejected login is cleared, but only the login and logout commands announce a change, and only the shelf listens. The session screen and Settings can go on saying "connected". This was read in the code and not reproduced: the first task is a test that fails.
- **After:** whoever finds out first, the shelf, the player or the check that runs every few minutes, every screen agrees at once.

| Moment | What shows |
|---|---|
| On the shelf, or at start | **Connect again.** Spotify ends your login every six months. Your shelf is safe. Key: Connect to Spotify |
| With a record on the platter | Display: "Your login ended." and "Put the record back." |
| Not connected, for any other reason | **Connect to Spotify.** Connect your account to see your shelf. Key: Connect to Spotify |
| Logged out by hand with a record on | Display: "You are logged out." and "Put the record back." |
| The Client ID is no longer known, with a record on | Display: "Set up Spotify again." and "Put the record back." |

**With a record on, the display says "Connect again." today and there is no key for it [V]:** the connect screen is in the panel that the record hides. The new text names the step that brings it back.

Connecting again never asks for the Client ID.

## Changing the ID later

A row in Settings, "Spotify Client ID", always there:

- **Not connected:** it closes Settings and opens the page with the box, headed "Change your Client ID": "Paste the new one here. Your shelf stays."
- **Connected:** it does nothing and a line says "Log out first to change it."
- **Not connected, with a record on:** a line says "Put the record back first."
- The ID itself is not shown, so that a screenshot does not give it away.

**The row fits [A]:** the rows take 175 art px at worst today and 213 with the row and its line. The panel holds 267 [V].

## Affected Areas

| Area | Impact | Description |
|---|---|---|
| `crates/elepe-spotify/src/auth/` | Modified | Cancel, the wait, the reload, the port, the check, a shared Client ID |
| `crates/elepe-spotify/src/http/` | Modified | Request pauses follow the ID while the app runs |
| `src-tauri/src/client_id.rs` | New | `spotify.json` and the rule for the variable |
| `src-tauri/src/{lib,auth_backend}.rs`, `commands/{auth,error}.rs` | Modified | New commands, messages, and the news that a login ended |
| `src-tauri/build.rs`, `capabilities/default.json` | Modified | Each new command, named one by one |
| `src-tauri/tests/log_leaks.rs` | Modified | The file, the check, the save and the cancel |
| `ui/src/features/auth/` | Modified | The guide, its drawings, the field and the states |
| `design/brief/brand.md` | Modified | The contrast table allows `sage` on `ink` for dimmed words |
| `ui/src/features/window/` | Modified | The row in Settings |
| `ui/src/features/turntable/turntableState.ts` | Modified | The text of an ended login |
| `ui/src/bounds.test.ts` | Modified | Every page and every error, in all sizes |
| `README.md`, `docs/development.md`, `CHANGELOG.md` | Modified | The short guide, the variable and the new file |

No database change.

## One-way doors, once 1.1.0 is out

| Choice | Why it is fixed | What keeps it open |
|---|---|---|
| The address `http://127.0.0.1:8898/callback` | Every listener has it in their own Spotify app. Changing it means each of them edits it | Only the port may vary when Elepé connects (D6). The path never changes |
| `spotify.json` and `clientId` | Later versions must read it | Unknown keys are kept, and a key never changes its meaning |
| Release copies ignore the variable | Easy to add back, hard to take away | Nothing to do |
| The five permissions | A new one probably makes every listener connect again [A] | Add one only with a feature that needs it |

The texts, the pages, the shape accepted and the ten minutes can change later.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Spotify changes its page and the guide goes stale in installed copies | High over time | Few labels, each in one place in the code, and drawings with no detail. An update fixes them. The README can be corrected at once |
| The guide is still too hard for someone who does not program | Medium | R1 to R8, a prototype first, and a try with a real person |
| Spotify stops accepting another port | Low | 8898 is always tried first. Another one is used only when it is busy |
| The client secret is pasted by mistake | High | The drawing lights "Client ID" and dims the secret, and the message for an unknown code names both. A refused text is removed from the box and never saved, repeated or logged |
| Spotify changes how it answers the check | Low | Only `invalid_client` blocks. Everything else goes on to the browser |
| A saved ID goes with a login of another app | Low | Spotify rejects it, and the listener connects again |
| An ended login is noticed twice, or while a new one starts | Medium | The existing rules for a newer login stay, with their tests |
| The Client ID reaches the log or a screenshot | Low | Privacy test, no new log field, made-up IDs in every prototype and test |
| Spotify reads its 2027 terms against one app with many Client IDs | Known | Accepted by the maintainer (first-installer exploration, 1.7) |

## Rollback Plan

- **Before 1.1.0:** revert the slices, newest first. `spotify.json` can stay: older builds do not read it. Before slice 6 the variable still works in every copy. Reverting slice 6 brings that back.
- **After 1.1.0:** fix forward with a higher version. The guide can change without touching what is saved. The file, its key and the address stay.
- The database, the preferences and the name of the login entry do not change, so no rollback can lose them.

## Slices

Authored lines outside `openspec/`, additions plus deletions, tests included [A]. Each stays under 800 and leaves `main` usable. Stacked to main, in this order.

| PR | Content | Lines | Prototype | `main` after it |
|---|---|---|---|---|
| 1 | The wait: Cancel, ten minutes, old tabs ignored, the page that reloads, "Try again" that tries | 400-550 | Not needed, words approved | A wrong ID no longer traps anyone |
| 2 | A login that ends is noticed everywhere | 200-300 | Words approved, except the shelf errors | Works as before, with one truth |
| 3 | `spotify.json`, an ID that can change without a restart, forgetting the login, the pauses | 500-700 | No | Every copy reads the file first and then the variable |
| 4 | The check with Spotify and its messages. Another port when 8898 is busy | 250-400 | No | A wrong ID is told before the browser opens |
| 5 | The paste page, the field with all its states, the waiting screen | 450-650 | Approved | An ID can be pasted. The variable still works |
| 6 | The pages of the guide and their drawings, Copy, Open the page, the help pages. **Release copies stop reading the variable** | 650-900, in two PRs | Approved | The first run is complete |
| 7 | The row in Settings, README, docs, changelog | 250-400 | Approved | Finished |

**Total: 2,700 to 3,900 lines.** The design measures it again and gives 3,150 to 4,330. The maintainer was told about 2,000 in five (see N2). The rows of the exploration already add up to 2,000 to 2,800. The rest is one action per page, a text and a next step for every failure, and the login that ends with a record on.

If slice 3 passes 700 lines, the file and the live change are split.

## The approved prototype

Version B, round 2, approved by the maintainer on 2026-12-25, at 2x, 3x and 4x in both faces, with a made-up Client ID. It shows:

1. The Start page and the five steps with their drawings, and the address on two rows.
2. The field: empty, focused, filled on two rows, and each of its five failures. Also as opened from Settings.
3. Checking, waiting and the two help pages.
4. "Connect to Spotify", "Connect again", "Set up again" and every failure of a connection.
5. Settings with the new row, connected and not, and the display with a record on.

It is the floor. Its texts and amendments become tests.

## Dependencies

- **USER, before the first help page is final:** a screenshot of the page marked [S], with the Client ID and the account name covered.
- **USER, if possible:** say whether the client secret also has 32 letters and numbers. Only yes or no, never the secret.
- **USER, if possible:** one login with a second account that is not on the list, to see what Spotify answers.
- No new runtime dependency is expected.

## Decisions for the maintainer

Only two are new. **The maintainer chose N1a and N2a on 2026-12-25.**

**N1. The other old variable, the one that changes the port.** D2 speaks only of the Client ID. `ELEPE_SPOTIFY_REDIRECT_PORT` is read by every copy today, and a bad value there leaves the app with an error and no key [V].

- a. The same rule: only a development copy reads it. **(Recommended)** A release copy then behaves the same on every computer.
- b. Every copy keeps reading it. Nothing changes for someone who uses it, and a dead end stays for them.

**N2. Is the larger size all right?** Seven slices and 2,500 to 3,700 lines when it was asked, not five and about 2,000.

- a. Yes, as in the table. **(Recommended)** It is the cost of a setup that anyone can follow.
- b. Smaller: leave the two help pages for 1.1.1. It saves perhaps 200 to 300 lines [A]. A wrong address, which Elepé cannot detect, would then have no explanation.

## Success Criteria

- [ ] With no variable, no terminal and no README, a new listener goes from the first start to the shelf.
- [ ] R1 to R7 pass for every page, every error and every state. R8 is done, or the maintainer has decided to skip it.
- [ ] An ID that Spotify does not know is told before the browser opens, and nothing is saved.
- [ ] Cancel ends the wait at once, and a new login can start right away.
- [ ] An old browser tab does not end a new login, and reloading the browser page shows the page again.
- [ ] The maintainer's release copy is back on its shelf after one paste, with its history, its preferences and no browser login.
- [ ] A login that ends, on the shelf or with a record on, leads to a key that connects again. The ID is not asked for.
- [ ] A changed ID forgets the login, and keeps the shelf, the history and the preferences.
- [ ] A release copy does the same with and without the variable set. A development copy still works with it.
- [ ] No Client ID, code, address with a code or refused text reaches the log. A refused text is not saved, not repeated in a message and gone from the box.
- [ ] With 8898 held by another program, a login still works.
- [ ] Every Spotify label in the guide matches a screenshot from the maintainer.
- [ ] All test, format, lint and type checks in `CLAUDE.md` pass.
