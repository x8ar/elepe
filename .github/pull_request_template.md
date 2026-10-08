## What

<!-- What does this PR change? One or two sentences. -->

## Why

<!-- The problem or requirement behind it. -->

## OpenSpec

<!-- Link the change and the specs this implements, e.g. openspec/changes/surco-v1-foundation/specs/side-packing/spec.md -->

- Change:
- Specs:
- Tasks:

## How it was tested

<!-- Commands you ran and what you saw. Include the focused test command and the runtime check. -->

```
cargo test --workspace
pnpm -C ui test
```

## Screenshots

<!-- UI changes only: before / after. Delete this section otherwise. -->

## Checklist

- [ ] Tests written first (or alongside) and passing
- [ ] `cargo fmt --all --check` and `cargo clippy --workspace --all-targets` clean
- [ ] `pnpm -C ui lint && pnpm -C ui typecheck` clean
- [ ] Docs updated where behavior changed
- [ ] Conventional commits, one work unit per commit
