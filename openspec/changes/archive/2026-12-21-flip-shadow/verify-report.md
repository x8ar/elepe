# Verify report: flip-shadow

2026-12-21, branch `fix/flip-shadow`, code commit `054d3c9`, compared with `origin/main`. Strict TDD.

Verdict: the change does what its delta says. CRITICAL 0, WARNING 1, SUGGESTION 2.

## Task state

13 of 16 done (1.1 to 3.1; 3.1 is the maintainer's live approval of 2026-12-21). 4.1 to 4.3 are delivery and close, still to come.

## Checks

| Command | Result |
|---|---|
| `pnpm -C ui lint` | exit 0 |
| `pnpm -C ui typecheck` | exit 0 |
| `pnpm -C ui art:check` | exit 0, `art:check: ok` |
| `pnpm -C ui tokens:check` | exit 0 |
| `pnpm -C ui test` (alone, `ELEPE_BROWSER` set to Chrome) | exit 0: 192 files passed, 4592 tests passed, 4 skipped, 0 failed; no rerun needed |

The first four ran at the same time.

## Spec

| Flip scenario line | Result | Evidence |
|---|---|---|
| New: the shadow is `ink` and stays at the seat on every tick; what shows below the record is the lift, plus one row on the edge frame | Met | No transform on `.scene__flip-shadow`; `SceneView.test.tsx` checks all nine looks; `flip.test.ts` checks solid `ink` frames. Pixel count of the built sheets: at 100, 70 and 35 % every column shows exactly 1 or 2 rows below the record. On the edge the two middle columns show 2 or 3 rows and the two outer ones none, as the design states (3 px tall, 2 px wide). |
| Lift 2 px in 2 frames, squash widths, 2 tick holds, drop, about 1.3 s | Met | Flip looks and `transitions.test.ts` (15 ticks, unchanged) |
| Rings of side A before the edge, side B after | Met | `SceneView.test.tsx`, passing |
| Vector label squashed, clipped, hidden on the edge | Met | `SceneView.test.tsx`, passing |
| Whole art pixels, four tones | Met | `SceneView.test.tsx`, `flip.test.ts`, `art:check` |
| Hole squashes, spindle behind it drawn and unchanged | Partly, see W1 | The layer is drawn and never changes, but the shadow paints over it |
| Arm and lever unchanged; another disc is never a flip | Met | `SceneView.test.tsx`, `transitions.test.ts` |

The delta's requirement block is the main spec's plus that one line, so archiving drops no text. The reduced motion scenario is untouched and its tests pass.

## Other checks

- `--shadow` in `ui/src` and `ui/scripts`: only in the two test files that forbid it.
- In a flip the shadow keeps `z-index: 1` and comes before the disc layers in the document, so it stays under them.
- No change in tokens, styles, assets (sprites) or IPC bindings.
- No AI attribution in any author, committer or message of `origin/main..HEAD`.

## Strict TDD

| Check | Result |
|---|---|
| Evidence table in apply-progress | Present |
| Test files exist and pass now | 2 of 2 |
| RED | Reported (both new tests failed); not replayed here. By reading the diff, both would fail on the old code |
| Triangulation | Nine looks, before and after a flip |
| Safety net | Reported 105 of 105 |

Test layers: one stylesheet unit test and component tests (Testing Library, jsdom). No E2E. Coverage skipped: no coverage tool installed. Assertion audit of the two changed test files: no tautology or empty loop (the shadow rule loop checks its own length first).

## Findings

### WARNING

W1. During a flip the spindle does not show through the record's hole. `.scene[data-squash] .scene__flip-shadow` has `z-index: 1`, the spindle has none, and the shadow frames are solid at the centre, so the shadow paints over the spindle. The app-shell spec says the spindle behind the hole is drawn on every frame and that the hole shows the spindle, also while squashed; the v1 design (R3-2) says the same. This is not new: `origin/main` has the same rule and sheet. The design of this change keeps it on purpose and calls showing the spindle "a change nobody asked for". Seen from the stylesheet and sheet pixels, not in the running app. It does not block this change; the maintainer can decide whether to fix it later or amend the spec text.

### SUGGESTION

S1. The "stays still" rule is proven by reading the stylesheet text, since jsdom does not apply it. A move through another property or selector could pass the tests. The live check covers today's look.

S2. The first lines of `apply-progress.md` still say 3.1 is open and 12 of 16 are done; its last section and `tasks.md` show 3.1 done.

## Not run

The app (the live check is the maintainer's), `cargo test` and the Rust build (no Rust file changed), `pnpm -C ui build` (recorded as exit 0 at apply).

Next: task 4.1 on the maintainer's word, then archive.
