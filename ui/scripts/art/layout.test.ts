// @vitest-environment node
import { describe, expect, it } from "vitest";

import { centreOf, readLayout, validateLayout } from "./layout.mjs";

type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  size: { width: number; height: number };
  palette: string[];
  layers: Record<string, Rect>;
  anchors: Record<string, { x: number; y: number }>;
};

/** A deep copy of the committed layout, changed by `edit`. */
const variant = (edit: (layout: Layout) => void) => {
  const layout: Layout = structuredClone(readLayout());
  edit(layout);
  return validateLayout(layout);
};

describe("the committed design/art/layout.json", () => {
  it("is valid and declares the 200 by 300 base size", () => {
    const layout = readLayout();
    expect(validateLayout(layout)).toEqual([]);
    expect(layout.size).toEqual({ width: 200, height: 300 });
  });

  it("keeps the platter, record and label concentric on the spindle", () => {
    const layout = readLayout();
    for (const name of ["platter", "record", "label"]) {
      expect([name, centreOf(layout.layers[name])]).toEqual([name, layout.anchors.spindle]);
    }
  });
});

describe("validateLayout", () => {
  it("rejects a missing layer", () => {
    expect(variant((l) => delete l.layers.bay)).toEqual(["layer bay is missing"]);
    expect(variant((l) => delete l.layers.display)).toEqual(["layer display is missing"]);
  });

  it("rejects a sleeve bay that overlaps another layer", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 100 }))).toEqual([
      "layer bay overlaps key45",
    ]);
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 190 }))).toEqual([
      "layer bay overlaps platter",
      "layer bay overlaps targetLight",
    ]);
  });

  it("accepts a bay right next to the keys", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 104, w: 86 }))).toEqual([]);
  });

  it("rejects an anchor outside the base size", () => {
    expect(variant((l) => (l.anchors.armPivot = { x: 200, y: 84 }))).toEqual([
      "anchor armPivot is outside the 200x300 base size",
    ]);
    expect(variant((l) => (l.anchors.armPivot = { x: 169, y: -1 }))).toEqual([
      "anchor armPivot is outside the 200x300 base size",
    ]);
  });

  it("rejects a missing anchor", () => {
    expect(variant((l) => delete l.anchors.spindle)).toEqual(["anchor spindle is missing"]);
  });

  it("rejects a layer that leaves the base size", () => {
    expect(variant((l) => Object.assign(l.layers.display!, { w: 195 }))).toEqual([
      "layer display is outside the 200x300 base size",
    ]);
  });

  it("rejects a layer with no area or fractional values", () => {
    expect(variant((l) => Object.assign(l.layers.label!, { w: 0 }))).toContain(
      "layer label needs whole x, y and a positive whole w, h",
    );
    expect(variant((l) => Object.assign(l.layers.key33!, { x: 56.5 }))).toContain(
      "layer key33 needs whole x, y and a positive whole w, h",
    );
  });

  it("rejects a record outside the platter and a label outside the record", () => {
    expect(variant((l) => Object.assign(l.layers.record!, { x: 8 }))).toContain(
      "layer record is not inside platter",
    );
    expect(variant((l) => Object.assign(l.layers.label!, { x: 0, w: 41 }))).toContain(
      "layer label is not inside record",
    );
  });

  it("rejects round layers that are not on the spindle", () => {
    expect(variant((l) => (l.anchors.spindle = { x: 79, y: 132 }))).toContain(
      "layer record is not centred on the spindle",
    );
  });

  it("rejects a palette that is not the four tones", () => {
    expect(variant((l) => (l.palette = ["ink", "shade", "sage"]))).toEqual([
      "palette must list ink, shade, sage, mist",
    ]);
  });
});

describe("centreOf", () => {
  it("is the middle pixel of an odd sized rectangle", () => {
    expect(centreOf({ x: 16, y: 70, w: 125, h: 125 })).toEqual({ x: 78, y: 132 });
    expect(centreOf({ x: 0, y: 0, w: 3, h: 1 })).toEqual({ x: 1, y: 0 });
  });

  it("refuses an even size, which has no middle pixel", () => {
    expect(() => centreOf({ x: 0, y: 0, w: 4, h: 5 })).toThrow(/odd/);
  });
});
