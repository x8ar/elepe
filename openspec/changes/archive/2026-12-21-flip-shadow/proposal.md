# Proposal: A lighter shadow under the record in a flip

## Intent

The maintainer sees a heavier shadow under the record in a same-disc flip than under the record that leaves or enters its sleeve.

The cause is a doubled offset. The disc layers rise by `--lift`, and the shadow also moves down by `--shadow`, which `SceneView.tsx` sets to the same number. At full lift (2) the solid `ink` band under the record is 4 art px tall. The shadow of a trip is `shade` and 1 art px (R5-9 and R5-10 of the v1 design).

Success: the flip's shadow reads as light as the lift that casts it, and the maintainer approves it live.

## Decision

Taken by the maintainer on 2026-12-21, from an animated prototype at 2x: **option E**. The shadow stays `ink` and stays still at the record's seat. Only the record rises, so the band is as tall as the lift: 1 art px at lift 1 and 2 at lift 2.

The shadow stays `ink` because it falls on the `shade` platter mat, and a shadow is one tone darker than what it falls on.

| Rejected | Why |
|----------|-----|
| A: today's 4 px | Too heavy; it is the report |
| B: `shade` | Vanishes on the mat |
| C: `ink` checker | `brand.md` rules out live dithering on moving surfaces, and R5-5 already dropped the ink checker because it blotted against the record's ink edge |
| D: `ink`, 1 px, following the record | Not chosen from the prototype |

## Scope

### In Scope

- The flip's shadow has no downward offset, at any width or lift.
- The comments that describe the old offset, and the tests that pin it.
- One modified scenario in `app-shell`.

### Out of Scope

- The shadows of the trips and of the arm, and the mat.
- The flip's timing, ticks and widths.
- The sprite sheets: frames 3 to 6 of `flip` are reused as they are.
- Reduced motion, which shows no flip.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-shell`: in "Turntable motion reflects state", the scenario "A same-disc side change flips the record in place" says only "lifts 2 px with a shadow". It will also say that the shadow is `ink` and stays still at the record's seat while the record rises and drops.

## Approach

Remove the `--shadow` property: its write in `applySquash`, its default in `.scene` and the `transform` that reads it. The shadow layer is already placed at the record's seat, so nothing replaces it. `--lift` does not change. The shadow keeps its frames and its place in the stack.

Tests first: change the tests that pin `--shadow` so that they require a still shadow, see them fail, then change the code.

**Edge frame.** The edge's body ends one row above its shadow (row 123 against row 124 of the sheet). With the shadow still, the band there is 3 art px tall and 2 px wide, not 2 px tall (today it is 5). At 100 %, 70 % and 35 % it is exactly the lift. The rule "the shadow stays still" is what this change builds. The spec should state that rule, not 2 px at every width.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `ui/src/features/turntable/scene/SceneView.tsx` | Modified | No `--shadow` write; comment on `applySquash` |
| `ui/src/features/turntable/scene/scene.css` | Modified | No `--shadow` default or shadow `transform`; comments, including the one that says the shadow falls on the strobe band |
| `ui/src/features/turntable/motion/transitions.ts` | Modified | Comment on `Squash` only |
| `ui/scripts/art/sheets/flip.mjs` | Modified | Header comment only ("the scene moves it down"); the sheet's pixels do not change |
| `SceneView.test.tsx`, `scene.css.test.ts` (in `scene/`) | Modified | Pin the still shadow |
| `openspec/specs/app-shell/spec.md` | Modified (delta) | One scenario |

Size: about 30 to 60 authored lines, one PR. 400-line budget risk: Low.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| The 3 px band on the edge frame reads heavier than its neighbours | Low | It is 2 px wide and held for 2 ticks; the maintainer looks at it in the live check |
| Tests pass but the look is wrong | Low | Only the maintainer's live check approves the change |

## Rollback Plan

Revert the PR. There are no data, IPC, token or sprite changes, so the revert restores today's shadow exactly.

## Dependencies

None.

## Success Criteria

- [ ] The shadow has no offset on any look of the flip, and the record still rises 1 and 2 art px.
- [ ] `pnpm -C ui test`, `pnpm -C ui lint`, `pnpm -C ui typecheck` and `pnpm -C ui art:check` pass, with no sprite changed.
- [ ] USER: the maintainer approves an A to B and a B to A flip live at 2x.
