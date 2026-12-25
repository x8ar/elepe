# Exploration: the first installer (1.1, part 1)

Date: 2026-12-21. Status: complete. The maintainer took the five decisions of section 9 on 2026-12-21. Anything else is a recommendation.

Scope: what must be true before strangers can install Elepé, how updates and versions work, and which choices cannot be taken back. It covers the first part of 1.1 in [`docs/roadmap.md`](../../../docs/roadmap.md): the Spotify setup, the installer and the updater.

Marks: **[V]** verified in the code or on the cited page. **[I]** inferred. **[U]** not verified, needs a test.

## The short version

1. **Spotify's new terms are in the way of the public plan.** They forbid more than one Client ID per app, and a shared Client ID reaches the owner and five more people. The maintainer decided to bring your own Client ID anyway, as Spotifast does, knowing the risk (section 1.7).
2. **The code is not ready for a stranger's machine.** A failed start shows nothing, there is no log, and a mistyped Client ID waits five minutes with no way out.
3. **Six choices are baked into every installed copy:** the signing key, the update address, the app identifier, the product name, the installer type and scope, and the data folder.
4. **Most of the work is the same whichever way the Spotify question goes:** identity, log, single instance, database safety, release build, updater and release workflow.

## 1. Spotify's terms

Read on 2026-12-21 at [Developer Terms](https://developer.spotify.com/terms), [Developer Policy](https://developer.spotify.com/policy), [Access tiers](https://developer.spotify.com/documentation/web-api/concepts/access-tiers), [Design guidelines](https://developer.spotify.com/documentation/design) and the [announcement of 2026-12-08](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers). They bind new developers at once and existing ones from **2027-01-07**: "All your new and existing applications must be compliant as of this date." This is a reading by a developer, not legal advice.

### 1.1 Who can use one Client ID [V]

| Tier | Who can use the app | What it needs |
|---|---|---|
| Personal | "The app owner and up to five other Spotify users you add in User Management" | The owner has Premium; non-commercial use |
| Business | All Spotify users | "A registered business, business verification, and approval" |

### 1.2 Each user bringing their own Client ID

This is the roadmap's plan. The Terms (VI) and the Policy (VII) say:

> "You must use a separate Security Code for each SDA. You may not use more than one Security Code for each SDA."

The Policy defines the Client ID as a Security Code, and an SDA is any application that uses the Spotify Platform. Read plainly, one Elepé running with many Client IDs is what the second sentence forbids. **[I]** The other reading is that each person who registers an app is the developer of their own copy. No text from Spotify supports or rejects that reading. Enforcement can be "revoking your Security Codes" and "disabling your SDA", at any time and possibly without notice, and it could fall on the users' own accounts.

### 1.3 Rules that reach the product itself

These apply at any scale, including the maintainer's own copy.

| Rule | Elepé today | Reading |
|---|---|---|
| Content must carry the Spotify logo, and metadata and covers "must be accompanied by a link back" | No logo and no link in the UI **[V]** | Gap. Fixable, needs design and art approval |
| No storing "indefinitely"; only temporary caching of metadata and covers | `elepe.db` keeps the shelf and the plays, with titles and artists **[V]** | Conflict for the history; the shelf cache is easier to defend |
| Delete the user's personal data within five days of disconnecting | Log out clears the session; no code deletes the plays or listens **[V]** | Gap. Fixable |
| Show a privacy policy before install; users must agree to an end user agreement | Neither exists | Gap. Fixable, text only |
| Covers: no cropping, overlays, animation or distortion | Covers move, flip and slide; the centre label is built from at most three cover colours | Needs a careful check, piece by piece |
| Progress must not suggest the user can seek | The needle can be dropped on a track | Needs a check |
| Do not "mimic, or replicate or attempt to replace a core user experience"; add "independent value" | Whole albums, sides, a turntable | Defensible, but it is Spotify's judgement |

### 1.4 Rules that reach later versions

| Roadmap item | Rule |
|---|---|
| 1.2 synced lyrics | Policy III: no product "integrated with streams or any other content from another service, including but not limited to song lyrics" |
| 1.2 turntable sounds and crackle | Policy III: do not "overlap any Spotify Content with any other audio content". Sounds only while nothing plays may be fine |
| 2.0 Graveyard, listening figures | Policy III: do not analyse Spotify Content, including "new or derived listenership metrics" and "usage statistics" |
| 3.0 own player | Already marked "check the Terms first" in the roadmap |

### 1.5 A rule about how we work

Terms IV forbid entering Spotify Content other than documentation and APIs into an AI-assisted development tool. Live probes that show track names, or reading the local database with an assistant, fall under it. From now on, probes and logs should show positions and counts, not titles.

### 1.6 Ways forward

| Way | Reach | For | Against |
|---|---|---|---|
| **A. Invited listeners** with the maintainer's Client ID inside the app | Owner + 5 | Fits the Personal tier; no setup for the user; a real beta | Not public |
| **B. Bring your own Client ID**, as in the roadmap | Anyone with Premium | The original plan; common in open source clients | Collides with "not more than one Security Code for each SDA" |
| **C. Business tier** | Everyone | The proper public way | Needs a registered business and approval |
| **D. Source only** | People who can build it | Least exposure | No installer, which is the point of 1.1 |

The first recommendation here was A plus a written question to Spotify. The maintainer chose B.

### 1.7 Decision: B, following Spotifast

Decided by the maintainer on 2026-12-21. Elepé is a non-commercial portfolio piece, expected to reach about ten people, and Spotifast is its reference for how to work with Spotify.

**What Spotifast does [V]** ([repository](https://github.com/crmne/spotifast), read on 2026-12-21):

- Open source (MIT), first commit in August 2026, about 12,400 stars. Its Windows builds are signed by a registered company, [PlentyLabs](https://github.com/crmne/spotifast/pull/1062). That company does not give it Business access: its docs say Spotify "no longer extends an app beyond Development Mode's five accounts for a project like this one".
- Each listener registers their own Client ID [since 0.14.2](https://github.com/crmne/spotifast/releases/tag/v0.14.2). Before, it borrowed the one of another open source client, until that client's developer closed it.
- It does not follow the terms to the letter: lyrics from another service, private Spotify endpoints, a long local history and a name that starts with "Spot".
- No takedown or legal action was found, and its docs know of "no confirmed bans from normal Premium listening". It did suffer request limits and refused audio keys. The keys belong to librespot, which Elepé does not use.

**What this does not prove.** The new terms bind existing developers from 2027-01-07, so Spotifast has not lived under them yet. Watch what happens to it.

**Why Elepé is less exposed [V].** It uses only the public Web API and controls the official Spotify app. It has no librespot, no private endpoints and no lyrics today.

**What to copy from it:**

- Check the Client ID against Spotify's token endpoint before opening the browser. This answers the open question about a cheap check.
- Show the steps beside the field, with the exact redirect address and a Copy key.
- While waiting, explain Spotify's "Invalid redirect URI" page, which never comes back to the app, and offer Cancel.
- A privacy page: what is stored, what is sent and to whom. A line saying the project is independent of Spotify.
- Download an update, then let the listener choose when to install; a failed install puts the old copy back.
- CI refuses to release without written notes for that version.

**Cheap parts of the terms still worth doing:** the Spotify logo and links, the privacy page, and deleting the user's data on disconnect.

## 2. Versions and labels

**Today [V]:** `0.1.0` in `Cargo.toml` and in `src-tauri/tauri.conf.json`. No git tag, no GitHub release, and nothing in the app reads or shows the version. The roadmap says 1.0 is finished, so the label and the product disagree.

**Rule, decided by the maintainer on 2026-12-21:**

| Number | Meaning in Elepé | Example |
|---|---|---|
| First | What Elepé is changes (as the roadmap already says) | 2.0.0, the Graveyard |
| Second | A roadmap version starts | 1.1.0, the first installer |
| Third | Every release after that inside the version: a later part or a fix | 1.1.1, 1.1.2 |

- **One place.** The number lives in `Cargo.toml`. `tauri.conf.json` drops its own, and Tauri then takes it from Cargo **[V]** in the docs; with an inherited workspace version **[U]**.
- **Tags.** Annotated `vX.Y.Z` tags, protected by a repository rule. A tag starts the release workflow, which stops if the tag and `Cargo.toml` disagree. The roadmap says the number is "set by the release workflow, never by hand". Committing it in a release PR and checking it keeps that intent, and the build then matches the tagged commit exactly.
- **Mark 1.0.** A small PR sets `1.0.0`, and that commit gets the tag `v1.0.0` with written notes and no installer. The updater is not affected, because nobody has it installed.
- **The first installer is `1.1.0`.** The updater only offers a higher number, so a number can never be reused or lowered. Rehearsals happen in a scratch repository.
- **Changelog.** `CHANGELOG.md` written by hand for people, in the brand's words. It is a repository document, so it stays in English.
- **What the app says after an update.** A short text of its own, not the changelog, because the app will speak Spanish and English. Recommended for the design: it ships inside each version with the rest of the interface text, one entry per language. Before the update the display only needs the version number, so no text has to come from the network. 1.1.0 starts with English in that structure, Spanish joins with the languages part, and from then on a release stops if a language is missing its text.

## 3. Updates

**How the official plugin works [V]** ([docs](https://v2.tauri.app/plugin/updater/), [source](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs)):

- The app asks a fixed address for `latest.json`, compares versions, downloads, checks the signature against the public key inside the app, and runs the installer.
- The address and the public key are inside every installed copy.
- **Lose the private key and no installed copy can be updated.** Changing the key needs a transition release signed with the old one. There is no official procedure.
- The download is kept in memory only. It does not survive closing the app.
- On Windows, installing ends the app at once with `process::exit(0)`. The only chance to clean up is the `on_before_exit` hook.

**What this means for Elepé:**

- **The normal goodbye is skipped.** On exit Elepé puts shuffle and repeat back and saves pending history (`src-tauri/src/lib.rs`, `RunEvent::Exit`) **[V]**. The update must do this first, or Spotify keeps playing with changed settings.
- **Never during a record.** The driver must refuse the install while a side plays, in the same step that ejects the record, so a needle drop cannot slip in between. Hiding the key in the UI is not enough.
- **"Installs on the next start" needs a choice.** Either Elepé downloads again at start, stores the installer and checks it again, or installs when the listener presses the key or closes the app. Recommended: the last one. To be settled in the design.
- **Keep passive mode.** The roadmap already chose it. [Tauri bug 16809](https://github.com/tauri-apps/tauri/issues/16809), open since 2026-12-15, makes some updates in quiet mode fail and leaves the app closed; its reporter sees 1 to 2 %. It started in CLI 2.12, and this repo uses 2.12.1 **[V]**. Whether passive mode is affected is **[U]**.
- **A bad release is fixed with a higher number.** Withdrawing it only protects people who have not updated yet.

**Beta and stable.** The same signed file goes first to the beta address and, once used for real, to the stable one. It is not rebuilt, so what was tested is what ships. GitHub's "latest release" ignores pre-releases **[V]**, so beta needs its own address. The maintainer's copy chooses beta through a local setting.

**The update address.** GitHub alone is free, but a renamed or moved repository may break old copies: GitHub redirects web and git traffic, and its docs do not mention release downloads **[U]**. A domain owned by the maintainer survives any move. The plugin accepts several addresses and tries the next one only when the first fails.

**Decided on 2026-12-21: GitHub alone.** The maintainer commits to never renaming the repository `elepe` or the account `x8ar`. A later release can still change the address for the copies that install it.

## 4. Windows

- **Unsigned means a warning on every version [V].** SmartScreen starts each unsigned file "with zero reputation" ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)).
- **On some machines it means blocked [V].** Smart App Control, when it is on, blocks "unknown, unsigned code" ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview)). The roadmap only expects a warning.
- **Free signing exists for open source.** [SignPath Foundation](https://signpath.org/terms) signs projects with an OSI licence, automated builds, a privacy statement and an already released build. The publisher shown is the foundation. Microsoft's Artifact Signing takes individuals only from the US and Canada.
- **Recommendation:** start unsigned, explain the warning on the download page, and apply to SignPath once a release exists.

## 5. What the code lacks today

| Gap | Evidence | Why it matters |
|---|---|---|
| A failed start shows nothing | Release hides the console (`main.rs`); `.expect` in `lib.rs` | A stranger sees an app that does not open |
| No log at all | No `tracing` subscriber in `src-tauri`; every log call is dropped | Nothing to look at when someone reports a problem. `docs/development.md` wrongly says a line is written |
| Two copies can run | No single-instance guard | Shared database and login port; an update relaunch can cause it |
| Dev and installed copies share data and login | One data folder; fixed credential name `elepe` (`token_store.rs`) | With different Client IDs, one deletes the other's login on `invalid_grant` (`auth/mod.rs`) |
| Vague database errors | Newer, locked and corrupt all look the same (`storage.rs`) | A downgrade looks like lost data. The file itself is left untouched |
| No backup before a migration | `crates/elepe-store/src/db.rs` | WAL mode: copying only `elepe.db` can lose recent rows. Use `VACUUM INTO` |
| One bad value resets all preferences | `preferences.rs`, tested on purpose | The roadmap promises choices are never reset |
| Wrong Client ID waits five minutes | `connecting` has no key (`AuthView.tsx`) | A dead end for anyone who mistypes it |
| Texts for developers | `ELEPE_SPOTIFY_CLIENT_ID` in `AuthView.tsx` and `commands/error.rs` | A stranger cannot act on them |
| No Windows job in CI | `ci.yml` runs on Ubuntu only | The main platform is only tested on the maintainer's machine |
| No licence notices | Font and dependency licences are not collected | Needed once binaries are distributed |

## 6. Choices that cannot be taken back

| Choice | Today | Recommendation | Settle |
|---|---|---|---|
| Signing key | None | Made once by the maintainer, with a password, two offline copies and a protected GitHub secret. Rehearse a key change before 1.1.0 | Before the updater |
| Update address | None | **Decided on 2026-12-21: GitHub alone.** The repository and the account keep their names forever | Before the updater |
| Identifier | `dev.elepe.app` | **Decided on 2026-12-21: `x8ar.elepe`.** Tauri accepts it without a warning **[V]**, it implies no domain, and it follows the `CompanyName.ProductName` form Windows asks for **[V]**. The old one ends in `.app`, which Tauri advises against. It names the data folder, not the login (the roadmap says both). Set the publisher by hand, because Tauri would take it from the identifier | First change |
| Product name | `Elepé` | Test the accent in a scratch release first. Installer files, folder and registry use it, and GitHub may rewrite the file name **[U]**. If anything breaks, use `Elepe` for files and keep `Elepé` on screen | First change |
| Installer | `all` | NSIS only, per user | First change |
| Data folder | Roaming | **Decided on 2026-12-21: Local**, `%LOCALAPPDATA%\x8ar.elepe`, so a growing file is not synced on managed machines **[I]** | First change |
| Oldest schema | 3 | Freeze a schema 3 database as a test fixture | Before the first build |
| Uninstall | Not set | **Decided on 2026-12-21:** keep the shelf and history; a box, unticked, offers to remove them | Before the first build |

Moving the maintainer's own data is one manual step today, with a backup first and their word before touching it. After the first installer it would need code forever.

## 7. Suggested order

Rough authored lines outside `openspec/`, tests included. Larger changes become stacked PRs.

| # | Change | Lines | Needs |
|---|---|---|---|
| 0 | Mark 1.0: version `1.0.0`, `CHANGELOG.md`, tag | under 100 | nothing |
| 1 | Release identity: identifier, folders, name, NSIS, separate dev copy, one version source | 150-250 | 0 |
| 2 | Log, single instance, visible start failure | 300-400 | 1 |
| 3 | Database safety: clear errors, backup, fixtures of each schema | 350-500 | 1, 2 |
| 4 | Release build: Windows CI, licences, uninstall rule | 250-350 | 1 |
| 5 | Client ID and setup guide | 850-1,150 | 1, art approval |
| 6 | Update engine | 450-600 | 2, 4 |
| 7 | Update display and "what changed" | 300-450 | 6, art approval |
| 8 | Release workflow and full rehearsal | 150-250 | 4, 6 |
| 9 | Logo and links, privacy page, delete on disconnect | to estimate | 5, art approval |

The roadmap has the Spotify setup first. Here the base goes before it, because the setup needs the final folders and a log. All of it lands before 1.1.0.

## 8. Tests to run before designing

Each one publishes something or uses the maintainer's account, so each needs their word.

1. A scratch repository: a release with `Elepé` in the file name, the `latest.json` address, a repository rename.
2. An update from one version to the next on a clean Windows 11, with Smart App Control on.
3. A signing key change through a transition release.

## 9. Decisions for the maintainer

One at a time, in this order:

1. ~~Which way forward with Spotify~~ Decided: bring your own Client ID, like Spotifast (section 1.7).
2. ~~The version rule and marking 1.0~~ Decided: `v1.0.0` without an installer, first installer `1.1.0`, then `1.1.N` (section 2).
3. ~~The identifier and the data folder~~ Decided: `x8ar.elepe`, in Local (section 6).
4. ~~The update address~~ Decided: GitHub alone (section 3).
5. ~~Uninstall and a damaged database~~ Decided: Elepé never deletes the shelf or the history unless the listener asks. Uninstalling keeps them, with an unticked box to remove them. A database that cannot be opened gets a clear message with its folder; it is not deleted or replaced. A "start again" option can come later.

## 10. Gaps

- Spotify's position on way B, and how strictly it enforces its rules after 2027-01-07.
- GitHub and `é` in file names; release downloads after a rename.
- Passive mode and Tauri bug 16809.
- The default state of the "delete app data" box in the NSIS uninstaller.
- Whether the Tauri version works with `version.workspace = true` when the config field is removed.

## 11. Carried over from release-build

The change `release-build` was archived on 2026-12-25 with two USER tasks still open. Both are carried here; the archived `tasks.md` is `openspec/changes/archive/2026-12-25-release-build/tasks.md`, phase 8.

- 8.8 (open): once the Windows job has been green for a few days, add the GitHub rule that `main` needs the checks to pass (decision 8). Steps: phase 8 of the archived `tasks.md`.
- 8.9 (open): before 1.1.0, all checks H1 to H13 pass on a build whose `hooks.nsh` and `English.nsh` are the ones being released; repeat the ones a later change touches. Steps: phase 8 and "Checks by hand" in the archived `tasks.md`.

Checks still to be done by a person, as `openspec/changes/archive/2026-12-25-release-build/apply-progress.md` states them (section "Checks by hand (8.3 and 8.5, 2026-12-25)"):

- H1, H3, H4, H5, H7, H8, H10 and H12.
- H6, in part only: the plain case is not done, and `%APPDATA%\x8ar.elepe` and the install record were not checked.
- H2: what was left after the uninstall was not looked at; to be looked at in 8.9.

H9, H11 and H13 passed by hand on 2026-12-25. `apply-progress.md` also records a machine run on a throwaway runner; the list above is what it leaves for a person. The text for a login that Windows does not delete was only read, never run.
