# Design: A lighter shadow under the record in a flip

## Technical Approach

Delete the `--shadow` custom property and the `transform` that reads it. The `flip-shadow` layer already uses `layers.record` as its box (16, 70, 125 x 125), which is the record's seat, so with no transform it stays there. `--lift` keeps raising the disc layers. No sprite, timing, token or IPC change.

    Squash.lift -> applySquash -> --lift on .scene -> .scene__disc rises
                              \-> --frame on flip-shadow (its width only; no offset)

## Decisions

### Remove the property, do not set it to 0

**Choice**: no `--shadow` anywhere in the production code.
**Rejected**: writing `--shadow: 0`, or keeping the `transform` with a fixed 0.
**Why**: the rule is "the shadow stays still". A property that is always 0 is dead code and lets the offset come back.

### Keep `z-index: 1` on the shadow during a flip

**Choice**: the rule `.scene[data-squash] .scene__flip-shadow { z-index: 1 }` stays.
**Rejected**: dropping it because the still shadow no longer reaches the strobe band.
**Why**: it also keeps the shadow above the spindle. Without it the spindle would show through the raised record's hole, which is a change nobody asked for.

## Stacking without the transform

The order holds, confirmed from the CSS:

- `z-index` needs a positioned box. `.scene__layer` gives every layer `position: absolute`; the transform was never what made it work.
- An absolute box with `z-index: 1` creates its own stacking context, so losing the one from the transform changes nothing. The layer has no children. Outside a flip it is `display: none`.

| Paint order in a flip, bottom to top | Why |
|---|---|
| chassis, bay, mat, spindle, strobe | `z-index: auto`, document order |
| flip shadow, then the disc layers | `z-index: 1`, document order: the shadow comes first |
| arm base, lever, arm shadows, arm, target light | `.scene__over`, `z-index: 2` |

The spindle comes after the shadow in the document only. On screen the shadow is above it during a flip, both before and after this change.

## File Changes

These are all the places that name `--shadow` or describe the offset. Paths are under `ui/`.

| File | Change |
|---|---|
| `src/features/turntable/scene/SceneView.tsx:152` | Delete the write, the only one |
| `SceneView.tsx:141-147` | Comment: the disc layers are raised by whole art pixels; the shadow stays at the seat and only its frame changes |
| `src/features/turntable/scene/scene.css:14` | Delete the default |
| `scene.css:70-73` | Delete the rule, the only reader, and its comment |
| `scene.css:11-12` | Comment: the disc layers rise by `--lift`; the shadow under them does not move |
| `scene.css:75-77` | Comment, see below |
| `src/features/turntable/motion/transitions.ts:41` | Comment on `Squash`: the shadow stays at the record's seat, whatever the lift |
| `scripts/art/sheets/flip.mjs:14` | Header comment: "It is drawn seated, and the scene leaves it there" |
| `scene.css.test.ts:79-83` | Rewrite, test 1 below |
| `SceneView.test.tsx:857-868` | Rewrite, test 2 below |
| `SceneView.test.tsx:920` | Check `--lift` only |
| `SceneView.test.tsx:936, 952-957` | Title, comment and last assertion: the shadow stays seated, with no `--shadow` |
| `SceneView.test.tsx:1074` | Comment: drop "or follow the shadow down" |

No change: `flipFrames.ts`, `flipMat.test.ts` and `flip.test.ts` deal with frames and pixels, not the offset.

**The strobe comment.** The shadow's frames fit inside the record's 125 px circle and the strobe band starts outside it, so a shadow at the seat never touches the band. New text:

> The strobe band is drawn above the record, which fits inside it. A raised record rises into the band, so while it flips the disc is drawn above the strobe, as the prototype's is. Its shadow stays at the seat, inside the band, and never falls on it; it shares the disc's level to stay above the spindle, and is under the disc by document order. What is above the record (the arm and its parts) stays above them.

## Testing Strategy

Strict TDD. Write 1 and 2 first and see both fail against today's code. jsdom does not apply `scene.css`, so it takes both to prove "no offset": one reads the stylesheet, the other the written styles.

1. **`scene.css.test.ts`**: the disc rises by `--lift` alone, with a default of 0. The stylesheet has no `--shadow`, and no rule for `.scene__flip-shadow` declares `transform`, `translate`, `top` or `margin`. Fails today on the `transform` and the default.
2. **`SceneView.test.tsx`**: for each of the nine looks (100 %, 70 %, 35 % and the edge, at lift 1 or 2), `--lift` is the look's lift, `--shadow` is unset on the root and on the shadow layer, and the shadow's `--y` is the record's. The same holds outside a flip, with `--lift` at 0. Fails today on `--shadow`.

The test at `scene.css.test.ts:85` (z-index 1, 1 and 2) stays as it is and must stay green.

The stylesheet test strips comments, so also search for `--shadow` in `ui/src` and `ui/scripts`: only the tests that forbid it may match. Then run `pnpm -C ui test`, `lint`, `typecheck` and `art:check`.

**USER, live check**: in the real app at 2x, with reduced motion off, the maintainer plays one A to B and one B to A flip and compares them with the approved reference `flip-shadow-2x.gif` (option E), which is kept outside the repository. Look at the band under the record at lift 1 and 2, and at the edge frame, where it is 3 art px tall and 2 px wide. Only this check approves the look.

## Threat Matrix

N/A: no routing, shell, subprocess, VCS/PR automation, executable-file classification or process-integration boundary.

## Migration / Rollout

No migration required. Reverting the PR restores today's shadow.

## Open Questions

None.
