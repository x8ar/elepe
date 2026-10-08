# Surco

> *surco* (Spanish): the groove of a vinyl record.

**Surco doesn't play songs. It presses records.**

A small, retro desktop companion for Spotify that brings back the way records were meant to be heard: whole albums, one side at a time, without the urge to skip.

> **Status:** in development — milestone 1 (foundation and turntable). Not yet usable.

## The idea

Streaming made music endless and disposable. Surco puts the friction back:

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
- Spotify Premium and the official Spotify desktop app running (Surco controls it through Spotify Connect)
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

Quality gates (also run in CI): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `pnpm -C ui typecheck`.

Design tokens live in [`design/tokens/tokens.json`](design/tokens/tokens.json) and compile to CSS custom properties with `pnpm tokens`.

If the transparent window misbehaves on your system, run the opaque fallback: `pnpm tauri dev --config src-tauri/tauri.opaque.conf.json`.

## License

[MIT](LICENSE)
