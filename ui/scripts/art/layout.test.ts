// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MIN_AIR, centreOf, readLayout, validateLayout } from "./layout.mjs";
import { STYLUS, armCells, armPoses } from "./tonearm.mjs";

type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  size: { width: number; height: number };
  palette: string[];
  layers: Record<string, Rect>;
  anchors: Record<string, { x: number; y: number }>;
  text: Record<string, Rect>;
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

  it("gives the sleeve bay 90 by 90 art pixels, with keys that stay clear of it", () => {
    const { bay, key45 } = readLayout().layers;
    expect([bay.w, bay.h]).toEqual([90, 90]);
    expect(bay.x - (key45.x + key45.w)).toBeGreaterThanOrEqual(MIN_AIR);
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
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 90 }))).toEqual([
      "layer bay overlaps key45",
    ]);
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 185 }))).toEqual([
      "layer bay overlaps platter",
      "layer bay overlaps targetLight",
    ]);
  });

  it("rejects a sleeve bay with less than 3 px of air to a neighbour", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 98 }))).toEqual([
      "layer bay is closer than 3 px to key45",
    ]);
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 203 }))).toEqual([
      "layer bay is closer than 3 px to platter",
    ]);
  });

  it("accepts a bay with exactly 3 px of air", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 99, w: 91 }))).toEqual([]);
  });

  it("rejects keys with less than 3 px of air between them", () => {
    expect(variant((l) => Object.assign(l.layers.key33!, { x: 46 }))).toEqual([
      "layer key33 is closer than 3 px to keyStartStop",
    ]);
    expect(variant((l) => Object.assign(l.layers.key33!, { x: 47 }))).toEqual([]);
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

describe("validateLayout text areas", () => {
  it("rejects a missing text area", () => {
    expect(variant((l) => delete l.text.wordmark)).toEqual(["text wordmark is missing"]);
    expect(variant((l) => delete l.text.progress)).toEqual(["text progress is missing"]);
  });

  it("places the settings button left of the pin, in the top bar, 4 px apart", () => {
    const { settings, pin } = readLayout().text;
    expect([settings.w, settings.h, settings.y]).toEqual([9, 9, pin.y]);
    expect(pin.x - (settings.x + settings.w)).toBe(4);
    expect(variant((l) => delete l.text.settings)).toEqual(["text settings is missing"]);
    expect(variant((l) => Object.assign(l.text.settings!, { x: 159 }))).toEqual([
      "text settings is closer than 3 px to pin",
    ]);
  });

  it("rejects text with less than 3 px of air to the area that holds it", () => {
    expect(variant((l) => Object.assign(l.text.title!, { x: 12 }))).toEqual([
      "text title has less than 3 px of air inside display",
    ]);
    expect(variant((l) => Object.assign(l.text.close!, { x: 188 }))).toEqual([
      "text close has less than 3 px of air inside topBar",
    ]);
    expect(variant((l) => Object.assign(l.text.progress!, { y: 54 }))).toEqual([
      "text progress has less than 3 px of air inside display",
    ]);
  });

  it("accepts text with exactly 3 px of air", () => {
    expect(variant((l) => Object.assign(l.text.title!, { x: 13, w: 174, y: 23, h: 11 }))).toEqual([]);
  });

  it("rejects top-bar buttons and display lines closer than 3 px", () => {
    expect(variant((l) => Object.assign(l.text.minimize!, { x: 172 }))).toEqual([
      "text pin is closer than 3 px to minimize",
    ]);
    expect(variant((l) => Object.assign(l.text.line!, { y: 36 }))).toEqual([
      "text title is closer than 3 px to line",
    ]);
  });

  it("rejects text that is not a whole, positive rectangle", () => {
    expect(variant((l) => Object.assign(l.text.line!, { w: 0 }))).toContain(
      "text line needs whole x, y and a positive whole w, h",
    );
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

describe("validateLayout lever and target light", () => {
  const committed = readLayout();
  const { armPivot } = committed.anchors;
  const poses = armPoses(committed);
  type Pixel = { x: number; y: number };
  /** The device pixels of the arm (body and outline) at a pose, optionally with its 3 px cast shadow. */
  const pixelsAt = (degrees: number, shadow: number) =>
    (armCells(degrees) as Pixel[]).flatMap(({ x, y }) => {
      const arm = { x: armPivot.x + x, y: armPivot.y + y };
      return shadow > 0 ? [arm, { x: arm.x + shadow, y: arm.y + shadow }] : [arm];
    });
  const moving = [poses.rest, ...poses.swing];
  /** Air, in pixels, between a rectangle and the nearest of some pixels (the validator's own measure). */
  const air = (rect: Rect, pixels: Pixel[]) =>
    Math.min(
      ...pixels.map((p) => Math.max(p.x - (rect.x + rect.w), rect.x - (p.x + 1), p.y - (rect.y + rect.h), rect.y - (p.y + 1))),
    );
  const lightAir = (rect: Rect) => air(rect, moving.flatMap((degrees: number) => pixelsAt(degrees, 3)));
  const leverAir = (rect: Rect) => air(rect, pixelsAt(poses.rest, 0));
  const LIGHT_MESSAGE = "the target light is closer than 2 px to the arm or its shadow at rest or while swinging";
  const LEVER_MESSAGE = "the cue lever is closer than 1 px to the arm at rest";

  it("has a cue lever below the arm base's right rim and the target light beside the rest headshell", () => {
    const { cueLever, targetLight, armBase } = committed.layers;
    expect(cueLever).toEqual({ x: 179, y: 90, w: 11, h: 16 });
    expect(targetLight).toEqual({ x: 178, y: 178, w: 8, h: 12 });
    expect(cueLever.x).toBeGreaterThan(armBase.x + armBase.w / 2);
    expect(targetLight.x).toBeGreaterThan(committed.layers.platter.x + committed.layers.platter.w);
  });

  it("rejects a missing cueLever layer", () => {
    expect(variant((l) => delete l.layers.cueLever)).toEqual(["layer cueLever is missing"]);
  });

  it("keeps the target light 2 px from every pixel of the rest and swing poses and of their 3 px shadow", () => {
    const rect = committed.layers.targetLight as Rect;
    expect(lightAir(rect)).toBeGreaterThanOrEqual(2);
    // Slide the light toward the arm one pixel at a time: it is rejected exactly when the air drops under 2.
    const seen = new Set<number>();
    for (let step = 0; step <= 40; step++) {
      const moved = { ...rect, x: rect.x - step };
      const errors = variant((l) => Object.assign(l.layers.targetLight!, moved));
      const near = lightAir(moved) < 2;
      seen.add(Math.max(lightAir(moved), 0));
      expect(errors.includes(LIGHT_MESSAGE), `x ${moved.x}, air ${lightAir(moved)}`).toBe(near);
    }
    expect(seen.has(2)).toBe(true); // the boundary was crossed from exactly 2 px of air
    expect(seen.has(1)).toBe(true);
  });

  it("does not count the grooves, which lie over the record", () => {
    const record = committed.layers.record as Rect;
    const onRecord = pixelsAt(poses.groove[5]!, 0).filter((p) => p.x >= record.x && p.x < record.x + record.w);
    expect(onRecord.length).toBeGreaterThan(100);
    expect(poses.groove.every((degrees: number) => !moving.includes(degrees))).toBe(true);
  });

  it("keeps the vertical centre of the target light within 3 px of the stylus at rest", () => {
    const rect = committed.layers.targetLight as Rect;
    const t = (poses.rest * Math.PI) / 180;
    const stylusY = armPivot.y + Math.cos(t) * STYLUS.s + Math.sin(t) * STYLUS.n;
    const CENTRE_MESSAGE = "the target light's vertical centre is more than 3 px from the stylus at rest";
    expect(stylusY).toBeCloseTo(182.25, 2);
    const centre = (r: Rect) => r.y + (r.h - 1) / 2;
    expect(Math.abs(centre(rect) - stylusY)).toBeLessThanOrEqual(3);
    // Slide it down and up: it is rejected exactly when the centre is more than 3 px off.
    const flagged = new Map<number, boolean>();
    for (let y = rect.y - 8; y <= rect.y + 12; y++) {
      const errors = variant((l) => Object.assign(l.layers.targetLight!, { y }));
      const far = Math.abs(centre({ ...rect, y }) - stylusY) > 3;
      expect(errors.includes(CENTRE_MESSAGE), `y ${y}, centre ${centre({ ...rect, y })}`).toBe(far);
      flagged.set(y, far);
    }
    expect(flagged.get(rect.y)).toBe(false);
    expect([...flagged.values()].some(Boolean)).toBe(true);
    expect([...flagged.values()].some((far) => !far)).toBe(true);
  });

  it("keeps the cue lever 1 px from the arm at rest, and ignores the shadow", () => {
    const rect = committed.layers.cueLever as Rect;
    expect(leverAir(rect)).toBeGreaterThanOrEqual(1);
    const results: Array<[number, boolean]> = [];
    for (let step = 0; step <= 40; step++) {
      const moved = { ...rect, x: rect.x - step };
      const errors = variant((l) => Object.assign(l.layers.cueLever!, moved));
      expect(errors.includes(LEVER_MESSAGE), `x ${moved.x}, air ${leverAir(moved)}`).toBe(leverAir(moved) < 1);
      results.push([leverAir(moved), errors.includes(LEVER_MESSAGE)]);
    }
    expect(results.some(([a, flagged]) => a === 1 && !flagged)).toBe(true);
    expect(results.some(([a, flagged]) => a < 1 && flagged)).toBe(true);
    // At exactly 1 px of air the lever is accepted although the shadow of the arm lies nearer.
    const exactly = results.findIndex(([a]) => a === 1);
    const lever = { ...rect, x: rect.x - exactly };
    expect(air(lever, pixelsAt(poses.rest, 3))).toBeLessThan(1);
  });

  it("keeps both inside the chassis", () => {
    const errors = variant((l) => Object.assign(l.layers.chassis!, { w: 185 }));
    expect(errors).toContain("layer targetLight is outside the chassis");
    expect(errors).toContain("layer cueLever is outside the chassis");
    expect(variant((l) => Object.assign(l.layers.chassis!, { w: 190 }))).toEqual([]);
  });

  it("keeps both 3 px from the platter, and the lever 3 px from the bay", () => {
    const { platter } = committed.layers;
    const right = platter.x + platter.w;
    expect(variant((l) => Object.assign(l.layers.targetLight!, { x: right + 2 }))).toContain("layer targetLight is closer than 3 px to platter");
    expect(variant((l) => Object.assign(l.layers.cueLever!, { x: right + 2, y: 100 }))).toContain("layer cueLever is closer than 3 px to platter");
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 100 }))).toContain("layer bay overlaps cueLever");
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 205, x: 100, w: 90 }))).toEqual([]);
  });

  it("explains a layout whose poses cannot be found", () => {
    const errors = variant((l) => (l.anchors.spindle = { x: 190, y: 290 }));
    expect(errors.some((message) => message.startsWith("the arm poses cannot be found"))).toBe(true);
  });
});
