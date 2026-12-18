# Roadmap

Decided by the maintainer on 2026-12-17. A whole number marks a change to what Elepé is. A decimal makes the same product better. Each version gets its own exploration, proposal and design before anyone builds it. The research notes behind several items are in [`v2-ideas.md`](v2-ideas.md).

## 1.0: the turntable

Whole albums, one side at a time, from your Spotify library. It closes with the final live check (the demo), the documentation and the archive of the `surco-v1-foundation` change.

## 1.1: anyone can use it, their way

- **Spotify setup in Settings.** A step-by-step guide to register your own Spotify app, with the redirect URI to copy and a field for the Client ID, so no environment variable is needed.
- **A Windows installer.** It will not be code-signed at first, because signing is paid, so Windows warns on the first run.
- **Updates that keep everyone current.** The official Tauri updater (`tauri-plugin-updater`) ships in the very first installer, because an installed copy without it can never be updated except by hand. Each release is published on GitHub Releases with a signed `latest.json`. Elepé checks it when it opens and downloads a new version quietly. The display then says a new pressing is ready, and it installs on the next start or with one key. It never installs in the middle of a record, and nothing plays on open. Installation uses the passive mode: a small progress bar, no questions, and Elepé opens again on its own.
- **Spanish and English.** Translated text changes width, so each language needs a layout pass.
- **The record stays on.** Elepé remembers the record on the platter when it closes.
- **Jump by letter on the shelf.** Typing a letter moves the crate to the first album that starts with it, like the letter dividers in a record shop crate. It is keyboard only: no new keys on the shelf, which stays as clean as it is.
- **Dark mode and a few fixed palettes**, chosen in Settings. They change only the colours of the interface: no files to load and no art redrawn. This is not Winamp-style skinning, which the brand rules out (`design/brief/brand.md`).
- **The label workshop.** Choose the design and the colours of a record's centre label, or use your own image.

It ships in parts, in this order: the Spotify setup, the installer and the updater, then the languages, the remembered record and the letter jump, and last the colours and the label workshop.

### Decided once, before the first installer

From 1.1 on, Elepé is distributed: every change reaches people's machines and their data, and a mistake cannot be taken back by fixing the code. Some choices can only be made well before the first installer goes out. Each one is settled in the 1.1 exploration and design, and none is left to chance.

- **The update signing key.** Updates are signed with a private key (`pnpm tauri signer generate`). It is free and unrelated to Windows code signing. If the key is lost, no installed copy can ever be updated again. It lives outside the repository with a backup, it is never committed, and the release workflow reads it from a secret.
- **The app identifier.** `identifier` (today `dev.elepe.app`) names the data folder, the credential entries and the installed app. Changing it later strands everyone's shelf, history and login, so the final one is chosen before 1.1.
- **The version number.** `tauri.conf.json` says `0.1.0` today. The updater compares versions, so releases follow semantic versioning from 1.1 on, and the number is set by the release workflow, never by hand.
- **Install for the user, not the machine.** A per-user install needs no administrator rights, and neither do its updates. The installer also brings the WebView2 runtime when Windows lacks it.
- **Database migrations that never lose data.** Migrations only go forward. Before migrating, Elepé copies the database next to itself, and it keeps the copy until the new version has opened once. Every release is tested by migrating a real database from every earlier released schema (kept as fixtures), not only from the previous one. A database newer than the app (after a downgrade) is left untouched and the app says so instead of breaking it.
- **Settings that survive versions.** The preferences file ignores keys it does not know and fills in missing ones, so an older or newer file never resets someone's choices. The Spotify tokens stay in the Windows credential store under a name that does not change.
- **A beta channel.** Every release goes first to a beta endpoint that only the maintainer's copy follows, and reaches everyone after it has been used for real. A broken release is fixed forward with a new version, because the updater never goes back.
- **What changed, in Elepé's words.** After an update the display says what is new, once, in the brand's vocabulary. Settings shows the installed version.
- **A local log for bug reports.** A small, rotating log file on the user's machine (no telemetry and nothing sent anywhere), with a key in Settings to find it, so a problem on someone else's machine can be understood. It never holds tokens or personal data.
- **Uninstalling.** Decide whether uninstalling keeps the shelf and history (for a reinstall) or offers to remove them, and say so in the installer.
- **Spotify's limits.** A Spotify app in development mode only works for users added by hand to its dashboard. Each user registering their own app (the Spotify setup above) avoids that, and the guide has to say why it is needed.
- **The release workflow.** A GitHub Actions workflow builds, signs and publishes the installer and `latest.json` with every CI gate passing first, plus a written release checklist. Nothing is published from a developer's machine.

## 1.2: how it sounds and what it tells

- Quiet turntable sounds for the keys, the cue lever and the knobs, and optional crackle in the silences. Off by default, with their own volume.
- Synced lyrics on an inner sleeve that slides out of the sleeve (LRCLIB).
- Sides from the real vinyl edition, when the data is complete (MusicBrainz).

## 2.0: the Graveyard and Elepé's own pressings

- Import your full Spotify listening history (Extended Streaming History) and press records from the favourites you stopped playing.
- Every pressing is a numbered, dated edition that never changes, with your real listening figures on the back of the sleeve.
- Elepé's own records: pressings with their own detailed designs (vinyl colour, labels and sleeves) that read clearly as different from the albums in your library.
- Later, in 2.x: mood records from Last.fm tags, producer records from MusicBrainz, and a true shuffle.

Spotify can take up to 30 days to send the full history, so ask for it well before this version starts.

## 3.0: no Spotify app needed

- Elepé's own player (librespot), so the official Spotify app no longer has to be running. Playback still needs Premium.
- An equalizer drawn as turntable and amplifier knobs. It depends on the own player, because the Web API has no equalizer.
- Before starting, check that Spotify's Developer Terms allow it.
