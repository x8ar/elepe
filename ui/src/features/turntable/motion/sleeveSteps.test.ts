import type { Rect } from "../scene/layout";
import { FRAME_MS } from "./transitions";
import { closingSteps, linesFor, sleeveSteps, type SleeveStep } from "./sleeveSteps";

const cover: Rect = { x: 104, y: 209, w: 82, h: 82 };
const overlay: Rect = { x: 10, y: 64, w: 180, h: 170 };
/** An odd size on both sides, so a half pixel would show if a step did not round. */
const smallCover: Rect = { x: 51, y: 33, w: 29, h: 31 };
const smallOverlay: Rect = { x: 7, y: 11, w: 101, h: 97 };

const cases: [string, Rect, Rect][] = [
  ["the bay and the sleeve back", cover, overlay],
  ["odd sizes", smallCover, smallOverlay],
];

const phases = (steps: SleeveStep[]) => steps.map((step) => step.phase);
const numbers = (step: SleeveStep) => [step.rect.x, step.rect.y, step.rect.w, step.rect.h];

describe("sleeveSteps", () => {
  it.each(cases)("every step is whole art pixels (%s)", (_, from, to) => {
    for (const step of sleeveSteps(from, to)) {
      expect(numbers(step).every(Number.isInteger)).toBe(true);
    }
  });

  it.each(cases)("goes grow, then turn, then show, in that order (%s)", (_, from, to) => {
    const order = phases(sleeveSteps(from, to));
    const firstTurn = order.indexOf("turn");
    const show = order.indexOf("show");

    expect(order.slice(0, firstTurn).every((phase) => phase === "grow")).toBe(true);
    expect(order.slice(firstTurn, show).every((phase) => phase === "turn")).toBe(true);
    expect(order.slice(show)).toEqual(["show"]);
    expect(firstTurn).toBeGreaterThan(0);
  });

  it.each(cases)("grows from the front of the bay to the whole overlay (%s)", (_, from, to) => {
    const grow = sleeveSteps(from, to).filter((step) => step.phase === "grow");

    expect(grow.every((step) => step.face === "front")).toBe(true);
    for (const [index, step] of grow.entries()) {
      const before = grow[index - 1]?.rect ?? from;
      // Each step is at least as wide and as tall as the one before, and inside the overlay.
      expect(step.rect.w).toBeGreaterThanOrEqual(before.w);
      expect(step.rect.h).toBeGreaterThanOrEqual(before.h);
      expect(step.rect.w).toBeLessThanOrEqual(to.w);
      expect(step.rect.h).toBeLessThanOrEqual(to.h);
    }
    expect(grow.at(-1)?.rect).toEqual(to);
    expect(grow[0]?.rect).not.toEqual(from);
  });

  it.each(cases)("turns on the spot: squeezes the front, then widens the back (%s)", (_, from, to) => {
    const turn = sleeveSteps(from, to).filter((step) => step.phase === "turn");
    const faces = turn.map((step) => step.face);
    const narrowest = Math.min(...turn.map((step) => step.rect.w));

    expect(faces).toEqual([...faces].sort((a, b) => (a === b ? 0 : a === "front" ? -1 : 1)));
    expect(new Set(faces)).toEqual(new Set(["front", "back"]));
    // It reaches the edge: a sliver, never nothing, and the height does not change.
    expect(narrowest).toBeGreaterThanOrEqual(2);
    expect(narrowest).toBeLessThan(to.w / 4);
    expect(turn.every((step) => step.rect.h === to.h && step.rect.y === to.y)).toBe(true);
    // The sliver and the widths on both sides of it are centred on the overlay.
    for (const step of turn) {
      expect(Math.abs(step.rect.x + step.rect.w / 2 - (to.x + to.w / 2))).toBeLessThanOrEqual(0.5);
    }
    // The squeeze only narrows and the widening only widens.
    const widths = turn.map((step) => step.rect.w);
    const bottom = widths.indexOf(narrowest);
    expect(widths.slice(0, bottom + 1)).toEqual([...widths.slice(0, bottom + 1)].sort((a, b) => b - a));
    expect(widths.slice(bottom)).toEqual([...widths.slice(bottom)].sort((a, b) => a - b));
  });

  it.each(cases)("ends showing the back at the overlay's own rectangle (%s)", (_, from, to) => {
    expect(sleeveSteps(from, to).at(-1)).toEqual({ rect: to, face: "back", phase: "show", index: 8 });
  });

  it("plays in under a second at 12 frames a second", () => {
    const length = sleeveSteps(cover, overlay).length;

    expect(length * FRAME_MS).toBeLessThan(1000);
    expect(length).toBeGreaterThan(4);
  });
});

describe("closingSteps", () => {
  it.each(cases)("is the opening played backwards: show, turn, grow back (%s)", (_, from, to) => {
    const opening = sleeveSteps(from, to);
    const closing = closingSteps(from, to);

    expect(closing).toEqual([...opening].reverse());
    expect(closing[0]).toEqual({ rect: to, face: "back", phase: "show", index: 8 });
    expect(phases(closing)).toEqual([...phases(opening)].reverse());
    // Whole pixels both ways, so reversing never invents a fraction.
    expect(closing.every((step) => numbers(step).every(Number.isInteger))).toBe(true);
  });

  it("does not change the opening when it is asked for", () => {
    const opening = sleeveSteps(cover, overlay);
    closingSteps(cover, overlay);

    expect(sleeveSteps(cover, overlay)).toEqual(opening);
  });
});

describe("linesFor", () => {
  const out = sleeveSteps(cover, overlay);
  const levels = (steps: SleeveStep[]) => steps.map((step) => linesFor(step.index, true));

  it("each step carries its place on the way out, and keeps it on the way back", () => {
    expect(out.map((step) => step.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(closingSteps(cover, overlay).map((step) => step.index)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
  });

  it("is interlaced on the first step out and whole on every other one", () => {
    expect(levels(out)).toEqual(["half", ...Array(8).fill("whole")]);
  });

  it("goes back through the same levels: whole, then interlaced on the last step", () => {
    expect(levels(closingSteps(cover, overlay))).toEqual([...Array(8).fill("whole"), "half"]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("reversed at step %i, it follows the steps left, down to the interlaced one", (at) => {
    expect(levels(out.slice(0, at).reverse())).toEqual([...Array(at - 1).fill("whole"), "half"]);
  });

  it("is whole at rest, where there is no step", () => {
    expect(linesFor(null, true)).toBe("whole");
  });

  it.each([null, 0, 4, 8])("is none with the sleeve in the bay (step %s)", (step) => {
    expect(linesFor(step, false)).toBe("none");
  });
});
