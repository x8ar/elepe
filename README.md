# Elepé

> *elepé* (Spanish): an LP, the long-playing record with two sides.

**Elepé doesn't play songs. It presses records.**

A small, retro desktop companion for Spotify that brings back the way records were meant to be heard: whole albums, one side at a time, without the urge to skip.

> **Status:** in development — milestone 1 (foundation and turntable). Not yet usable.

## The idea

Streaming made music endless and disposable. Elepé puts the friction back:

- **Sides, not queues.** Albums are split into sides A and B (about 22 minutes each, like a real LP). Long albums become double LPs.
- **Runout groove.** When a side ends, the music stops and waits for you to flip the record.
- **Lifting the needle.** Skipping is possible, but it is a deliberate gesture, never a reflex.
- **Nothing plays on open.** You pick a record from your shelf and drop the needle.

Planned for later milestones: generated records pressed from your own listening history (a *Graveyard* of forgotten favorites, mood records), synced lyrics on the inner sleeve, and a true shuffle.

## How it is built

- **Tauri v2** desktop shell with a **Rust** core and a **TypeScript** UI.
- **Hexagonal architecture:** the vinyl rules (side packing, turntable state machine) live in a pure domain crate with no I/O. Spotify, SQLite and the UI are adapters.
- **Spec-driven development:** every change is proposed, specified and designed before it is implemented. See [`openspec/`](openspec/).

## Requirements

- Windows 11 (primary target)
- Spotify Premium and the official Spotify desktop app running (Elepé controls it through Spotify Connect)
- Your own Spotify developer client ID (Spotify Development Mode)

## Development

Prerequisites: [Rust](https://rustup.rs) (the pinned stable toolchain installs itself), Node 24 and [pnpm](https://pnpm.io).

```bash
pnpm install            # frontend dependencies
pnpm -C ui build        # the Tauri crate embeds the built UI, so build it once
cargo test --workspace  # Rust: domain rules, ports, shell configuration
pnpm -C ui test         # UI: Vitest
pnpm tauri dev          # run the app (frameless, transparent, always on top)
```

### Spotify login smoke test

Elepé needs your own Spotify application (Development Mode, Premium account):

1. Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard) and register the redirect URI `http://127.0.0.1:8898/callback` (set `ELEPE_SPOTIFY_REDIRECT_PORT` to use another port, and register that one instead).
2. Under **User Management**, add the Spotify account you will log in with. Apps in Development Mode only accept listed users.
3. Export the client ID (it is public, not a secret): `export ELEPE_SPOTIFY_CLIENT_ID=<client id>`.
4. Run `cargo run -p elepe-spotify --example login`. It opens your browser, completes a real PKCE login, keeps the refresh token in the OS credential store and prints only the display name and how long the access token stays valid.
5. `cargo run -p elepe-spotify --example login -- --logout` removes the stored credential.

### Shelf smoke test

After logging in once, `cargo run -p elepe-spotify --example shelf` restores the stored session (it never opens a browser), reads every page of your saved albums and prints only the album count and the side layout of the first three. The desktop app keeps its cached shelf in `elepe.db` under the app data directory (`%APPDATA%\dev.elepe.app` on Windows).

The desktop app reads the same `ELEPE_SPOTIFY_CLIENT_ID`; without it the login screen says so instead of starting a login.

### Turntable smoke test (plays audio)

`cargo run -p elepe --example side -- <ALBUM> [--side A] [--driver [--from-track N]] [--play]` measures what Spotify does after the last track of a side. **It plays real audio on your Spotify desktop app**, so the app must be open (idle is fine, Elepé wakes it) and you must be logged in (run the `login` example first). `<ALBUM>` is the 1-based position in your saved albums; only counts, durations and indices are printed, never names.

- Without `--play` it only prints the side layout and what it would do.
- The default **probe** plays the last 20 seconds of the side's last track straight through the playback adapter, never pausing, and samples the player every second. It reports whether Spotify carried on past the track list (autoplay leak) or stopped by itself.
- `--driver` plays the side through the real turntable driver (use `--from-track N` to start at a later track and shorten the wait), logs when the runout is detected and the pause is issued, then watches for 20 seconds that nothing plays.
- The player is paused before the tool exits. Starting a side turns Spotify's shuffle and repeat off; the tool (like the app, when the record goes back in its sleeve) puts them back as you had them.

Quality gates (also run in CI): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `pnpm -C ui typecheck`.

Design tokens live in [`design/tokens/tokens.json`](design/tokens/tokens.json) and compile to CSS custom properties with `pnpm tokens`.

If the transparent window misbehaves on your system, run the opaque fallback: `pnpm tauri dev --config src-tauri/tauri.opaque.conf.json`.

## License

[MIT](LICENSE)
