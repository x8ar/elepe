<div align="center">

<img src="docs/assets/readme/banner.png" alt="elepé: whole albums, one side at a time. The app's pixel-art turntable with a record on the platter and the tonearm down" width="100%">

<p><em>elepé</em> (Spanish): an LP, the long-playing record with two sides.</p>

<p><strong>A retro desktop record player for Spotify,</strong> without the urge to skip.</p>

<p>
<a href="#getting-started"><strong>Getting started</strong></a>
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
<img src="docs/assets/readme/hero.png" alt="Elepé at two window sizes playing two different albums: at 2x, side B with a teal centre label and the volume low; at 3x, side A halfway through with a yellow centre label. Each shows the record on the platter, the tonearm down and the album cover in its sleeve" width="100%">
</p>

<p align="center"><sub>Two records at 2x and 3x. Each centre label is drawn from its album cover, and the pixel art is always shown at a whole multiple, so it stays sharp at any Windows scaling.</sub></p>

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
- A **centre label** made from the album cover, and the side's **tracklist on the back of the sleeve**.
- A **volume fader** on the deck that drives your active Spotify device.
- A **listening log** of every album heard in full.
- A small, frameless **retro window** drawn in pixel art, at **2x, 3x or 4x**, with an optional always-on-top toggle.
- **Accessible by design:** full keyboard control, an accessible font, reduced motion, and an optional CRT effect for those who want it.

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
- **Spec-driven development.** Every change is proposed, specified and designed before it is implemented. See [`openspec/`](openspec/).
- **Tested at every layer:** `cargo test` and `proptest` for the domain, contract fixtures for the Spotify adapter, and Vitest for the UI.

## Getting started

### Requirements

- Windows 11 (primary target)
- Spotify Premium, with the official Spotify desktop app running. Elepé controls it through Spotify Connect.
- Your own Spotify developer client ID (Development Mode)

### Set up Spotify

1. Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard) and register the redirect URI `http://127.0.0.1:8898/callback`.
2. Under **User Management**, add the Spotify account you will log in with. Apps in Development Mode only accept listed users.
3. Set the client ID. It is public, not a secret:

   ```powershell
   $env:ELEPE_SPOTIFY_CLIENT_ID = "<client id>"     # PowerShell
   ```

   ```bash
   export ELEPE_SPOTIFY_CLIENT_ID=<client id>       # bash
   ```

### Run it

Prerequisites: [Rust](https://rustup.rs) (the pinned stable toolchain installs itself), Node 24 and [pnpm](https://pnpm.io).

```bash
pnpm install            # frontend dependencies
pnpm -C ui build        # the Tauri crate embeds the built UI, so build it once
pnpm tauri dev          # run the app
```

Tests, quality gates, smoke tests against the real Spotify API and the other knobs (another redirect port, the opaque window fallback) are in [docs/development.md](docs/development.md).

## Roadmap

- **1.0 (now):** the turntable. Shelf, sides, runout, needle lift, volume and listening log. It runs from source.
- **1.1 (next):** a Windows installer that keeps itself up to date, and the Spotify setup inside the app.

The full plan is in [docs/roadmap.md](docs/roadmap.md), and what each version brings is in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE)

Elepé is an independent project. It is not affiliated with or endorsed by Spotify. Spotify is a trademark of Spotify AB.
