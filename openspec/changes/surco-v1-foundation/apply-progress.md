# Apply Progress: surco-v1-foundation

## Slice 1: Scaffold + core (PR 1 of 6) - COMPLETE (9/9)

Mode: Strict TDD ordering followed per task (config switched on by task 1.9, once the scaffold built).
Branch: `feat/m1-scaffold-core`. Chain strategy: stacked-to-main.

### Completed tasks

- [x] 1.1 Workspace, `surco-core`, `src-tauri`, `ui/`
- [x] 1.2 CI workflow
- [x] 1.3 RED packing tests
- [x] 1.4 GREEN model, packing, error
- [x] 1.5 proptests with exhaustive oracle
- [x] 1.6 ports and fakes
- [x] 1.7 window spike
- [x] 1.8 tokens generator
- [x] 1.9 strict TDD config

### TDD cycle evidence

| Task | RED | GREEN | REFACTOR |
|------|-----|-------|----------|
| 1.3/1.4 packing | 14 example tests written against a stub: 13 failed, 2 passed (empty + determinism passed vacuously) | real DP: 14/14 pass | split `partition.rs` from `mod.rs`; clippy pedantic clean |
| 1.5 properties | oracle written independently (bitmask enumeration of all cuts) | 4 properties x 512 cases pass first run | none needed |
| 1.6 ports/fakes | fake behaviour tests in `testing/tests.rs` | 10/10 pass | `sort_by_key` per clippy |
| 1.7 shell config | 5 config tests (frameless, transparent default, opaque fallback, CSP, capabilities) | pass | none |
| 1.8 tokens | `matches the committed tokens.css` failed (file missing) | `pnpm tokens` generated it, 5/5 vitest pass | `@vitest-environment node` for fs test |

### Work unit evidence

| Evidence | Value |
|---|---|
| Focused test command | `cargo test -p surco-core`: 28 passed, 0 failed |
| Full command | `cargo test --workspace && pnpm -C ui test`: Rust 28 (core) + 5 (shell config), Vitest 5 passed |
| Runtime harness | Built `surco.exe` and ran it against `pnpm dev`: window opened titled "Surco", responding, frameless (screenshot verified), always-on-top (`WS_EX_TOPMOST` set). Transparency flag accepted; visible transparency not testable until the UI background is transparent |
| Rollback boundary | Whole scaffold: revert the slice-1 commits. `surco-core` can be reverted alone from `crates/surco-core` |

### Deviations from spec/design (decisions needed)

1. **Balanced split objective**: `design.md` says minimise sum of squared side durations; `side-packing/spec.md` says minimise the longest side. Implemented the design (the spec scenarios pass under both). For two sides the objectives coincide; they can differ for 4+ sides. Recommend aligning the spec wording to the design before verify.
2. **`ZeroDuration` error dropped**: design lists `DomainError::ZeroDuration`, but the spec says packing MUST NOT fail on zero-duration tracks. Zero-duration tracks are accepted. `EmptyAlbum` is also not an error (spec: empty list yields no sides).
3. `DomainError` currently holds only `InvalidSideLimit` (zero limit rejected by `PackingPolicy::new`); `InvalidTransition` arrives with the state machine in slice 4a.
4. Blank side is modelled as `Side { blank: true, tracks: n..n }` (design wording).
5. Labels beyond `Z` (more than 13 discs) fall back to the replacement character.
6. Window flag is implemented as a Tauri merge config (`tauri.opaque.conf.json`) instead of a runtime flag.
7. CI excludes the `surco` Tauri package from the generic Rust job and checks it in a separate job (needs webkit libraries and the built UI). CI was not executed (no push, per instructions).
8. `ui/` ships only the idle shell, tokens and lint rule; the `ipc/`, `features/` and `components/` folders are created by later slices.
9. `cargo test --workspace` on a fresh clone needs `pnpm -C ui build` first, because `tauri::generate_context!` embeds `ui/dist` (documented in README).

### Remaining

Slices 2 to 5 (tasks 2.1 onward) not started.
