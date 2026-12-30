# Roadmap

Decided by the maintainer on 2026-12-17. A whole number marks a change to what Elepé is. A decimal makes the same product better. Each version gets its own exploration, proposal and design before anyone builds it. The research notes behind several items are in [`v2-ideas.md`](v2-ideas.md).

Releases follow the same numbers. A version of this roadmap starts at `X.Y.0`, and every release inside it, a later part or a fix, raises the last number: `1.1.0`, `1.1.1`, `1.1.2`. Each release has a `vX.Y.Z` tag and an entry in the changelog.

## 1.0: the turntable

Whole albums, one side at a time, from your Spotify library. It closes with the final live check (the demo), the documentation and the archive of the `surco-v1-foundation` change. It is tagged `v1.0.0` and has no installer: it runs from source.

## 1.1: anyone can use it, their way

- **Spotify setup in Settings.** A step-by-step guide to register your own Spotify app, with the redirect URI to copy and a field for the Client ID, so no environment variable is needed. Elepé checks the ID before it opens the browser, and the wait can be cancelled. The page the browser shows after the login must also survive a second load: today it can end in a refused connection although the login worked.
- **A Windows installer.** It will not be code-signed at first, because signing is paid, so Windows warns on the first run.
- **Updates that keep everyone current.** The official Tauri updater (`tauri-plugin-updater`) ships in the very first installer, because an installed copy without it can never be updated except by hand. Each release is published on GitHub Releases with a signed `latest.json`. Elepé checks it when it opens. The display then says a new pressing is ready, and the listener chooses when to update: nothing updates on its own. It never installs in the middle of a record, and nothing plays on open. Installation uses the passive mode: a small progress bar, no questions, and Elepé opens again on its own.
- **Spanish and English.** Translated text changes width, so each language needs a layout pass.
- **The record stays on.** Elepé remembers the record on the platter when it closes.
- **Jump by letter on the shelf.** Typing a letter moves the crate to the first album that starts with it, like the letter dividers in a record shop crate. It is keyboard only: no new keys on the shelf, which stays as clean as it is.
- **Dark mode and a few fixed palettes**, chosen in Settings. They change only the colours of the interface: no files to load and no art redrawn. This is not Winamp-style skinning, which the brand rules out (`design/brief/brand.md`).
- **The label workshop.** Choose the design and the colours of a record's centre label, or use your own image.

It ships in parts, in this order: the Spotify setup, the installer and the updater (`1.1.0`), then the languages, the remembered record and the letter jump, and last the colours and the label workshop. Inside the first part the groundwork goes first: the final identity, a log, database safety and the release build. The exploration is in [`openspec/changes/first-installer/`](../openspec/changes/first-installer/exploration.md).

### Decided once, before the first installer

From 1.1 on, Elepé is distributed: every change reaches people's machines and their data, and a mistake cannot be taken back by fixing the code. Some choices can only be made well before the first installer goes out. Each one is settled in the 1.1 exploration and design, and none is left to chance. The ones marked **decided** were settled by the maintainer on 2026-12-21.

- **The update signing key.** Updates are signed with a private key (`pnpm tauri signer generate`). It is free and unrelated to Windows code signing. If the key is lost, no installed copy can ever be updated again. It lives outside the repository with a backup, it is never committed, and the release workflow reads it from a secret.
- **The app identifier (decided).** It is `x8ar.elepe`, and it is in place. It names the data folder and the installed app, so changing it later strands everyone's shelf and history. The installed name `Elepé`, the publisher `x8ar` and the install for one user become permanent with it. The login does not depend on it. A development copy adds `.dev` to it.
- **The data folder (decided).** The shelf, the history and the preferences live in `%LOCALAPPDATA%\x8ar.elepe`, and so does the log, in `logs`. They are not in the roaming folder, which some managed machines sync over the network. This is in place.
- **The update address (decided).** Updates come from this repository's GitHub Releases, and the address is inside every installed copy. The repository and its owner's account keep their names forever.
- **The version number (decided).** The updater only offers a higher number, so a published one is never reused or lowered. It is written in one place, in a release pull request, and the release workflow stops if the tag does not match it.
- **Install for the user, not the machine.** A per-user install needs no administrator rights, and neither do its updates. The installer also brings the WebView2 runtime when Windows lacks it.
- **Database migrations that never lose data.** Migrations only go forward. Before migrating, Elepé puts a checked copy of the database in `backups`, inside the data folder, and it keeps every copy. Every release is tested by migrating a database of every earlier released schema (kept as fixtures, with invented rows), not only of the previous one. A database newer than the app (after a downgrade) is left untouched and the app says so instead of breaking it.
- **Settings that survive versions.** The preferences file is read value by value, so a key that is missing or a value that is not understood costs only that choice. A save writes what the listener changed over what the file holds, so the keys and values of another version stay. The file stays a JSON object and a key never changes its meaning: a new meaning gets a new key. This is in place. The Spotify tokens stay in the Windows credential store under a name that does not change.
- **A beta first (decided).** Every release is published first as a pre-release, which no installed copy is offered. The maintainer installs it by hand from GitHub, and it reaches everyone after it has been used for real. No copy has a setting that changes where its updates come from. A broken release is fixed forward with a new version, because the updater never goes back.
- **What changed, in Elepé's words.** After an update the display says what is new, once, in the brand's vocabulary and in the language chosen in Settings. This is a short text of its own that ships inside the app, not the changelog, which stays in English in the repository. Settings shows the installed version.
- **A local log for bug reports (decided).** A small, rotating log file on the user's machine (no telemetry and nothing sent anywhere), with a key in Settings to find it, so a problem on someone else's machine can be understood. It never holds tokens or personal data. The file and the key are in place (see [The log](development.md#the-log)).
- **The listener's data (decided).** Elepé never deletes the shelf or the history unless the listener asks. Uninstalling keeps them and offers an unticked box to remove them. The Spotify login stays in the Windows credential store too, and the same box removes it. If the database cannot be opened, Elepé says so and shows its folder; it never deletes or replaces it on its own.
- **Spotify's limits (decided).** A personal Spotify app works for its owner and up to five users added by hand, so each listener registers their own, as other open source clients do, and the guide says why. Spotify's [terms](https://developer.spotify.com/terms) that apply from 2027-01-07 ask for one Client ID per app and do not address this case. The exploration records the reading and the risk.
- **The release workflow.** A GitHub Actions workflow builds, signs and publishes the installer and `latest.json` with every CI gate passing first, plus a written release checklist. Nothing is published from a developer's machine.

## 1.2: how it sounds and what it tells

Before starting, check the turntable sounds and the lyrics against Spotify's [developer policy](https://developer.spotify.com/policy), which restricts overlapping its audio with other audio and integrating lyrics from another service.

- Quiet turntable sounds for the keys, the cue lever and the knobs, and optional crackle in the silences. Off by default, with their own volume.
- Synced lyrics on an inner sleeve that slides out of the sleeve (LRCLIB).
- Sides from the real vinyl edition, when the data is complete (MusicBrainz).

## 2.0: the Graveyard and Elepé's own pressings

Before starting, check the listening figures against the same policy, which restricts new listening metrics made from Spotify's data.

- Import your full Spotify listening history (Extended Streaming History) and press records from the favourites you stopped playing.
- Every pressing is a numbered, dated edition that never changes, with your real listening figures on the back of the sleeve.
- Elepé's own records: pressings with their own detailed designs (vinyl colour, labels and sleeves) that read clearly as different from the albums in your library.
- Later, in 2.x: mood records from Last.fm tags, producer records from MusicBrainz, and a true shuffle.

Spotify can take up to 30 days to send the full history, so ask for it well before this version starts.

## 3.0: no Spotify app needed

- Elepé's own player (librespot), so the official Spotify app no longer has to be running. Playback still needs Premium.
- An equalizer drawn as turntable and amplifier knobs. It depends on the own player, because the Web API has no equalizer.
- Before starting, check that Spotify's Developer Terms allow it.
