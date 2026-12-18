# Roadmap

Decided by the maintainer on 2026-12-17. A whole number marks a change to what Elepé is. A decimal makes the same product better. Each version gets its own exploration, proposal and design before anyone builds it. The research notes behind several items are in [`v2-ideas.md`](v2-ideas.md).

## 1.0: the turntable

Whole albums, one side at a time, from your Spotify library. It closes with the final live check (the demo), the documentation and the archive of the `surco-v1-foundation` change.

## 1.1: anyone can use it, their way

- **Spotify setup in Settings.** A step-by-step guide to register your own Spotify app, with the redirect URI to copy and a field for the Client ID, so no environment variable is needed.
- **A Windows installer.** It will not be code-signed at first, because signing is paid, so Windows warns on the first run.
- **Spanish and English.** Translated text changes width, so each language needs a layout pass.
- **The record stays on.** Elepé remembers the record on the platter when it closes.
- **Jump by letter on the shelf.** Typing a letter moves the crate to the first album that starts with it, like the letter dividers in a record shop crate. It is keyboard only: no new keys on the shelf, which stays as clean as it is.
- **Dark mode and a few fixed palettes**, chosen in Settings. They change only the colours of the interface: no files to load and no art redrawn. This is not Winamp-style skinning, which the brand rules out (`design/brief/brand.md`).
- **The label workshop.** Choose the design and the colours of a record's centre label, or use your own image.

It ships in parts, in this order: the Spotify setup and the installer, then the languages, the remembered record and the letter jump, and last the colours and the label workshop.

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
