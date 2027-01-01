<div align="center">

<img src="docs/assets/readme/banner.png" alt="elepé: whole albums, one side at a time. The app's pixel-art turntable with a record on the platter and the tonearm down" width="100%">

<p><em>elepé</em> (Spanish): an LP, the long-playing record with two sides.</p>

<p><strong>A retro desktop record player for Spotify,</strong> without the urge to skip.</p>

<p>
<a href="#getting-started"><strong>Getting started</strong></a>
&nbsp;·&nbsp;
<a href="https://armandoalguera.pages.dev/en#elepe">Watch the demo</a>
&nbsp;·&nbsp;
<a href="#how-it-is-built">How it is built</a>
&nbsp;·&nbsp;
<a href="docs/development.md">Development</a>
&nbsp;·&nbsp;
<a href="openspec/">Specifications</a>
</p>

<p>
<img alt="Rust" src="https://img.shields.io/badge/Rust-core-000000?style=flat-square&logo=rust&logoColor=white">
<img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-React-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="SQLite" src="https://img.shields.io/badge/SQLite-local-003B57?style=flat-square&logo=sqlite&logoColor=white">
<img alt="MIT License" src="https://img.shields.io/badge/license-MIT-555555?style=flat-square">
</p>

</div>

<br>

<p align="center">
<img src="docs/assets/readme/shelf.gif" alt="The shelf: paging through saved albums, one cover at a time" width="32%">
<img src="docs/assets/readme/drop.gif" alt="A record travels from its sleeve to the platter, the needle comes down at the start of side A and the record plays" width="32%">
<img src="docs/assets/readme/flip.gif" alt="Side A runs out, the record is turned over and side B starts playing" width="32%">
</p>

<p align="center"><sub>Pick a record from your shelf, drop the needle, flip it when the side runs out.</sub></p>

## Why

Streaming made music endless and disposable. Elepé puts some friction back, the good kind.

- **Sides, not queues.** Albums are split into sides of about 22 minutes, like a real LP. Long albums become double LPs.
- **Runout groove.** When a side ends, the music stops and waits for you to flip the record.
- **Lifting the needle.** Skipping is possible, but it is a deliberate gesture, never a reflex.
- **Nothing plays on open.** You pick a record from your shelf and drop the needle.

## Features

- Your saved albums as a **crate shelf** of records, cached locally.
- **Side packing** that never reorders tracks and cuts each album at its most balanced point. A track longer than a side gets a side of its own.
- **Turntable playback** with a local clock, runout and needle lift.
- **Animated record handling:** the disc travels from its sleeve to the platter, back out on eject, and swaps over when a double LP moves from A/B to C/D.
- A **centre label** for every record, drawn from its album cover in one of 12 designs, and the side's **tracklist on the back of the sleeve**.
- A **volume fader** on the deck that drives your active Spotify device.
- A **listening history:** every album heard in full, and what you played recently.
- **Songs you hid in Spotify stay off the record**, and so do songs that cannot be played.
- A small, frameless **retro window** drawn in pixel art, at **2x, 3x or 4x**, with an optional always-on-top toggle. The pixel art is always shown at a whole multiple, so it stays sharp at any Windows scaling.
- **Accessible by design:** full keyboard control, an accessible font, and no animations when Windows asks for reduced motion. The CRT effect is on by default and can be turned off.
- **Settings** for the font, the CRT effect, the window size, your Spotify account, your Client ID and updates.
- **Gentle on Spotify's limits:** refreshing the shelf takes about one request for every 50 albums, and if the limit runs out it waits as long as Spotify asks while your saved shelf stays usable.

<p align="center">
<img src="docs/assets/readme/labels.webp" alt="Eight album covers, each with its record sliding out from behind it. Every record has a different centre label in the colours of its cover: horizon, rings, halftone, diagonal, lines, segments, band and rim" width="807">
</p>

<p align="center"><sub>Eight of the twelve label designs. Elepé picks one for every album and takes up to three colours from its cover.</sub></p>

## How it is built

```mermaid
flowchart LR
    UI["UI<br/>React + TypeScript"] <-- IPC --> Shell["Tauri shell"]
    Shell --> Core["elepe-core<br/>domain rules, no I/O"]
    Core -. port .-> Spotify["elepe-spotify<br/>auth + Web API"]
    Core -. port .-> Store["elepe-store<br/>SQLite"]
```

- **Tauri v2** desktop shell with a **Rust** core and a **React + TypeScript** UI.
- **Hexagonal architecture.** The vinyl rules (side packing, the turntable state machine) live in `elepe-core`, a pure crate with no I/O. Spotify, SQLite and the UI are adapters behind ports, so each one can be tested or replaced on its own.
- **Secure sign-in.** OAuth 2.0 with PKCE on a loopback redirect. The refresh token lives in the operating system's credential store, never on disk.
- **Written down before it is built.** Version 1.0 and the groundwork of 1.1 were proposed, specified and designed in [`openspec/`](openspec/). Since then, each large change keeps its requirements, tasks and log in one document in `odd/tasks/`.
- **Tested at every layer:** `cargo test` and `proptest` for the domain, contract fixtures for the Spotify adapter, and Vitest for the UI.

## Getting started

### Requirements

- Windows 11. Windows 10 is untested: nothing blocks it, but nobody has checked it.
- Spotify Premium, with the official Spotify desktop app running. Elepé controls it through Spotify Connect.
- A Client ID of your own from Spotify. Elepé shows you how to get it.

### Set up Spotify

Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium. Elepé shows these steps the first time you open it: press **I agree**, after the [terms of use](docs/terms-of-use.md) and the [privacy page](docs/privacy.md), and then **Start**. If you already have a Client ID, press **I have a Client ID** and go to step 5.

1. Press **Open the page**, log in and press "Create app". Accept Spotify's terms if it asks.
2. Name it `Elepe`. Any description will do. The name has no accent on purpose.
3. Press **Copy** in Elepé, paste the address in "Redirect URI" and press "Add". The address is `http://127.0.0.1:8898/callback`.
4. Tick the box and press "Save".
5. Copy "Client ID" from Spotify, paste it into Elepé and press **Connect**. Do not paste the "Client secret".

Then approve Elepé in your browser and come back.

If Spotify shows an error instead, press **Spotify shows an error** in Elepé. Check that your app at Spotify has the address of step 3, and use the Spotify account that made the app. Another account has to be added first, under "User Management" in your app's page at Spotify.

If you used Elepé 1.0.0, do this once: press **I have a Client ID** and paste the one you already use. Elepé no longer reads `ELEPE_SPOTIFY_CLIENT_ID`. The [changelog](CHANGELOG.md#if-you-are-coming-from-100) says how to keep your history.

Spotify ends your login every six months. Elepé says so, and you connect again with one key. Your shelf stays. To change your Client ID, log out and press **Spotify Client ID** in Settings.

### Run it

Prerequisites: [Rust](https://rustup.rs) (the exact version in [`rust-toolchain.toml`](rust-toolchain.toml) installs itself), Node 24 and [pnpm](https://pnpm.io).

```bash
pnpm install            # frontend dependencies
pnpm -C ui build        # the Tauri crate embeds the built UI, so build it once
pnpm tauri dev          # run a development copy, with its own shelf and login
```

`pnpm tauri build` makes the release copy and a per-user Windows installer. Your shelf, history and preferences live in `%LOCALAPPDATA%\x8ar.elepe` and stay on your machine. Only your Spotify sign-in is kept elsewhere, in the Windows credential store.

Tests, quality gates, smoke tests against the real Spotify API and the other knobs (another redirect port, the opaque window fallback) are in [docs/development.md](docs/development.md).

## Roadmap

- **1.0 (now):** the turntable. Shelf, sides, runout, needle lift, volume and listening history. It runs from source.
- **1.1 (next):** anyone can use it, their way. First the Spotify setup inside the app and a Windows installer that tells you when a new version is ready. Then Spanish and English, a record that stays on when you close Elepé, jumping through the shelf by letter, a few colour palettes and a label workshop.
- **1.2 (planned, if Spotify's rules allow it):** how it sounds and what it tells. Optional turntable sounds, synced lyrics on an inner sleeve, and sides from the real vinyl edition.
- **2.0 (planned):** your full listening history, and records pressed by Elepé from the favourites you stopped playing.

The full plan is in [docs/roadmap.md](docs/roadmap.md), and what each version brings is in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE), for Elepé's own code and art. Spotify's logo, and the album covers in the pictures above, belong to their owners and are not covered by it.

Using Elepé with Spotify has its [terms of use](docs/terms-of-use.md). What it keeps and who sees it is in [Privacy](docs/privacy.md).

Elepé is built with the work of others. Their copyright lines and licence texts are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). The installer puts that file and the licence (`LICENSE.txt`) beside the program.

Elepé is an independent project. It is not affiliated with or endorsed by Spotify. Spotify is a trademark of Spotify AB.
