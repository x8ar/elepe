# Elepé

Desktop record player for Spotify: whole albums, one side at a time. Tauri v2, Rust core, React + TypeScript UI, SQLite. Windows 11 is the primary target.

## Workflow

Use ODD (Organic Driven Development). `openspec/` is frozen since 2026-12-28: read it for past behavior and decisions, never add to it or update it.

- A large change has one document, `odd/tasks/<feature>.md`, with its specs, tasks and log. Read it before touching code, keep it current, and commit it with the work. Small changes need none.
- What is left of 1.1 is in section 7 of `openspec/changes/first-installer/exploration.md`.
- A pull request stays under 800 authored lines, without counting `odd/`, `Cargo.lock`, generated files and licence texts. Ask before passing it.
- Strict TDD: write the failing test first. Tests ship in the same commit as the code.
- Typos, docs and mechanical fixes that do not change behavior can go direct.
- Tasks marked USER, live checks and art approvals belong to the maintainer. Stop and ask; never tick them yourself.

## Architecture

- `crates/elepe-core`: domain rules and ports. No I/O, and no dependency on Spotify, SQLite, Tauri or the UI.
- `crates/elepe-spotify`, `crates/elepe-store`: adapters behind the core's ports.
- `src-tauri`: shell, IPC commands and runtime.
- `ui/src`: `features/` by domain, container-presentational. All IPC goes through `ui/src/ipc`.

## Commands

- Run: `pnpm install`, `pnpm -C ui build` (needed once, the Tauri crate embeds it), `pnpm tauri dev`
- `pnpm tauri dev` is the development copy, with its own folder and login. `pnpm tauri build` makes the release copy, which opens the real shelf.
- Test: `cargo test --workspace` and `pnpm -C ui test`
- Before calling work done: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -C ui lint`, `pnpm -C ui typecheck`
- After changing tokens or art: `pnpm -C ui tokens:check`, `pnpm -C ui art:check`

The `side` example with `--play` plays real audio on the maintainer's Spotify. Ask before running it. Details in `docs/development.md`.

## Product and design rules

- User-facing text says "shelf", "side", "needle" and "runout", never "playlist".
- No screen scrolls. Page variable content with the device keys.
- Nothing plays on open. Track order is never altered.
- `design/brief/brand.md` is the visual source of truth. Compare UI work with the approved mockups, not only with tests.
- Never edit generated files: `ui/src/styles/tokens.css` (edit `design/tokens/tokens.json`, then run `pnpm tokens`), `ui/src/assets/sprites/` (follow `design/art/README.md`) and `ui/src/ipc/bindings/` (ts-rs exports them from the Rust types on `cargo test`).

## Conventions

- Code, comments, specs, docs and commits in English.
- Conventional commits, with no AI attribution.
- Ideas for later versions go to `docs/v2-ideas.md`, not into the current change. The version plan is `docs/roadmap.md`.
