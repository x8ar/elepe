// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  CAP,
  MIN_AIR,
  PANEL_BOTTOM,
  capCentre,
  capRect,
  centreOf,
  readLayout,
  speakerSpots,
  validateLayout,
} from "./layout.mjs";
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

  it("gives the sleeve bay 90 by 90 art pixels, with a speed plate that stays clear of it", () => {
    const { bay, speedPlate } = readLayout().layers;
    expect([bay.w, bay.h]).toEqual([90, 90]);
    expect(bay.x - (speedPlate.x + speedPlate.w)).toBeGreaterThanOrEqual(MIN_AIR);
  });

  it("speedPlate passes the key spacing and bay-clear rules and key33 and key45 are gone", () => {
    const layout = readLayout();
    const { speedPlate, keyStartStop, bay, volume } = layout.layers;
    expect(speedPlate).toEqual({ x: 49, y: 262, w: 46, h: 16 });
    expect(Object.keys(layout.layers)).not.toContain("key33");
    expect(Object.keys(layout.layers)).not.toContain("key45");
    expect(validateLayout(layout)).toEqual([]);
    // 5 px to the start/stop key, 5 px to the bay (R2-D4: equal air), 9 px to the fader row, and the plate is centred on the key.
    expect(speedPlate.x - (keyStartStop.x + keyStartStop.w)).toBe(5);
    expect(bay.x - (speedPlate.x + speedPlate.w)).toBe(5);
    expect(speedPlate.y - (volume.y + volume.h)).toBe(9);
    expect(speedPlate.y + speedPlate.h / 2).toBe(keyStartStop.y + keyStartStop.h / 2);
    // The rules are live: a plate too close to the key, or to the bay, is refused; a layout without one is refused.
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { x: 46 }))).toEqual(["layer speedPlate is closer than 3 px to keyStartStop"]);
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { x: 52 }))).toEqual(["layer bay is closer than 3 px to speedPlate"]);
    expect(variant((l) => delete l.layers.speedPlate)).toEqual(["layer speedPlate is missing"]);
  });

  it("the settings rect passes: it runs from the display top to the sleeve back bottom", () => {
    const { settings, display, sleeveBack } = readLayout().layers;
    expect(settings).toEqual({ x: 10, y: 20, w: 180, h: 214 });
    expect(settings!.y).toBe(display!.y);
    expect(settings!.y + settings!.h).toBe(sleeveBack!.y + sleeveBack!.h);
  });

  it("sleeveBack is 180 x 170 and settings is 214 high", () => {
    const { settings, sleeveBack } = readLayout().layers;
    expect(sleeveBack).toEqual({ x: 10, y: 64, w: 180, h: 170 });
    expect(settings!.h).toBe(214);
  });

  it("every panel rect ends at art y 234 and keeps 4 px above the volume fader", () => {
    const { settings, sleeveBack, volume } = readLayout().layers;
    for (const panel of [settings!, sleeveBack!]) {
      expect(panel.y + panel.h).toBeLessThanOrEqual(PANEL_BOTTOM);
      expect(volume!.y - (panel.y + panel.h)).toBeGreaterThanOrEqual(MIN_AIR);
    }
  });

  it("the shelf layer is {10, 64, 180, 231} and ends at row 295, with the bay (R3-7)", () => {
    const { shelf, bay, sleeveBack } = readLayout().layers;
    expect(shelf).toEqual({ x: 10, y: 64, w: 180, h: 231 });
    expect(shelf!.y + shelf!.h).toBe(295);
    expect(shelf!.y + shelf!.h).toBe(bay!.y + bay!.h);
    // it starts where the sleeve back does and is as wide, so the panel never shifts sideways between the two
    expect([shelf!.x, shelf!.y, shelf!.w]).toEqual([sleeveBack!.x, sleeveBack!.y, sleeveBack!.w]);
  });

  it("only shelf is exempt from the end at row 234 and from the air and overlap checks against the deck it covers", () => {
    // the shelf lies over the volume fader, the key, the plate and the bay, and that is the point of it
    expect(variant((l) => Object.assign(l.layers.shelf!, { h: 231 }))).toEqual([]);
    expect(variant((l) => Object.assign(l.layers.shelf!, { h: 100 }))).toEqual([]);
    // the same rect under another name is refused: the sleeve back and settings keep both rules
    for (const name of ["sleeveBack", "settings"]) {
      const errors = variant((l) => Object.assign(l.layers[name]!, { y: 64, h: 231 }));
      expect(errors, name).toContain(`layer ${name} ends below art y 234`);
      expect(errors, name).toContain(`layer ${name} overlaps volume`);
    }
    // a layout without the layer is refused, and so is one whose shelf is not a whole rect
    expect(variant((l) => delete l.layers.shelf)).toEqual(["layer shelf is missing"]);
    expect(variant((l) => Object.assign(l.layers.shelf!, { h: 0 }))).toEqual([
      "layer shelf needs whole x, y and a positive whole w, h",
    ]);
  });

  it("sleeveBack and settings are as they were: the shelf layer moves neither", () => {
    const { sleeveBack, settings } = readLayout().layers;
    expect(sleeveBack).toEqual({ x: 10, y: 64, w: 180, h: 170 });
    expect(settings).toEqual({ x: 10, y: 20, w: 180, h: 214 });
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
    expect(variant((l) => delete l.layers.settings)).toEqual(["layer settings is missing"]);
  });

  it("a settings rect outside the device or short of the display top or the sleeve back bottom fails", () => {
    expect(variant((l) => Object.assign(l.layers.settings!, { x: 30 }))).toEqual([
      "layer settings is outside the 200x300 base size",
    ]);
    expect(variant((l) => Object.assign(l.layers.settings!, { y: 24, h: 210 }))).toEqual([
      "layer settings is short of the top of display",
    ]);
    expect(variant((l) => Object.assign(l.layers.settings!, { h: 210 }))).toEqual([
      "layer settings is short of the bottom of sleeveBack",
    ]);
    // Taller than the back of the sleeve is fine in itself; the panel rules below bound it.
    expect(variant((l) => Object.assign(l.layers.settings!, { y: 20, h: 214 }))).toEqual([]);
  });

  it("a panel rect ending below art y 234 fails", () => {
    expect(variant((l) => Object.assign(l.layers.sleeveBack!, { h: 171 }))).toContain(
      "layer sleeveBack ends below art y 234",
    );
    expect(variant((l) => Object.assign(l.layers.settings!, { h: 215 }))).toContain(
      "layer settings ends below art y 234",
    );
    // the rule is the end, not the size: a panel ending at 234 passes
    expect(variant((l) => Object.assign(l.layers.sleeveBack!, { h: 170 }))).toEqual([]);
  });

  it("a panel less than 3 art px above the volume rect fails", () => {
    // keep the panels' own end at 234 and move the fader up instead
    const raised = (top: number) =>
      variant((l) => {
        Object.assign(l.layers.volume!, { y: top });
        Object.assign(l.layers.volumeSlot!, { y: top + 6 });
      });

    expect(raised(236)).toContain("layer sleeveBack is closer than 3 px to volume");
    expect(raised(236)).toContain("layer settings is closer than 3 px to volume");
    // exactly 3 px of air is accepted
    expect(raised(237)).toEqual([]);
  });

  it("rejects a sleeve bay that overlaps another layer", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 90 }))).toEqual([
      "layer bay overlaps speedPlate",
      "layer bay overlaps volume",
    ]);
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 185 }))).toEqual([
      "layer bay overlaps platter",
      "layer bay overlaps targetLight",
    ]);
  });

  it("rejects a sleeve bay with less than 3 px of air to a neighbour", () => {
    // The plate ends at x 94 (R2-D4), so the bay is 2 px from it at x 97.
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 97 }))).toEqual([
      "layer bay is closer than 3 px to speedPlate",
      "layer bay is closer than 3 px to volume",
    ]);
    expect(variant((l) => Object.assign(l.layers.bay!, { y: 203 }))).toEqual([
      "layer bay is closer than 3 px to platter",
    ]);
  });

  it("accepts a bay with exactly 3 px of air", () => {
    expect(variant((l) => Object.assign(l.layers.bay!, { x: 99, w: 91 }))).toEqual([]);
  });

  it("rejects a key and a plate with less than 3 px of air between them", () => {
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { x: 46 }))).toEqual([
      "layer speedPlate is closer than 3 px to keyStartStop",
    ]);
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { x: 47 }))).toEqual([]);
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
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { x: 56.5 }))).toContain(
      "layer speedPlate needs whole x, y and a positive whole w, h",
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
  /** The device pixels of the arm (body and outline) at a pose, optionally with its B2 cast shadow (swept to 2 px). */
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
  const lightAir = (rect: Rect) => air(rect, moving.flatMap((degrees: number) => pixelsAt(degrees, 2)));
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

  it("keeps the target light 2 px from every pixel of the rest and swing poses and of their B2 shadow, which reaches 2 px", () => {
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
    expect(stylusY).toBeCloseTo(181.48, 2);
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

describe("validateLayout volume fader (G2 round 2)", () => {
  const committed = readLayout();
  const { volume, volumeSlot, keyStartStop, speedPlate, bay, platter } = committed.layers;
  const air = (a: Rect, b: Rect) =>
    Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

  it("has the volume block above the keys, inside the bay's vertical span", () => {
    expect(volume).toEqual({ x: 10, y: 238, w: 86, h: 15 });
    expect(volumeSlot).toEqual({ x: 19, y: 244, w: 63, h: 3 });
    expect(keyStartStop).toEqual({ x: 10, y: 256, w: 34, h: 28 });
    expect(speedPlate).toEqual({ x: 49, y: 262, w: 46, h: 16 });
    expect(volume.y).toBeGreaterThanOrEqual(bay.y);
    expect(volume.y + volume.h).toBeLessThanOrEqual(bay.y + bay.h);
  });

  it("keeps 3 px to the start/stop key, 4 px to the bay and 37 px to the platter", () => {
    expect(air(volume, keyStartStop)).toBe(3);
    expect(air(volume, bay)).toBe(4);
    expect(air(volume, platter)).toBe(37);
    expect(air(volume, speedPlate)).toBeGreaterThanOrEqual(MIN_AIR);
  });

  it("rejects a missing volume or volumeSlot layer", () => {
    expect(variant((l) => delete l.layers.volume)).toEqual(["layer volume is missing"]);
    expect(variant((l) => delete l.layers.volumeSlot)).toEqual(["layer volumeSlot is missing"]);
  });

  it("rejects a volume block closer than 3 px to a key, and accepts exactly 3", () => {
    expect(variant((l) => Object.assign(l.layers.volume!, { y: 239 }))).toEqual([
      "layer volume is closer than 3 px to keyStartStop",
    ]);
    expect(variant((l) => Object.assign(l.layers.volume!, { y: 237, h: 16 }))).toEqual([]);
    expect(variant((l) => Object.assign(l.layers.speedPlate!, { y: 255 }))).toEqual([
      "layer volume is closer than 3 px to speedPlate",
    ]);
  });

  it("rejects a volume block closer than 3 px to the bay", () => {
    expect(variant((l) => Object.assign(l.layers.volume!, { w: 89 }))).toEqual([
      "layer bay is closer than 3 px to volume",
    ]);
    expect(variant((l) => Object.assign(l.layers.volume!, { w: 87 }))).toEqual([]);
  });

  it("rejects a slot that is not inside the volume block", () => {
    expect(variant((l) => Object.assign(l.layers.volumeSlot!, { x: 8 }))).toContain(
      "layer volumeSlot is not inside volume",
    );
    expect(variant((l) => Object.assign(l.layers.volumeSlot!, { y: 251 }))).toContain(
      "layer volumeSlot is not inside volume",
    );
  });

  it("places the cap by its anchor: cx = slot.x + round(v * (w - 1) / 100), centre row on the channel", () => {
    expect(CAP).toEqual({ w: 9, h: 13, anchor: { x: 4, y: 6 } });
    expect([0, 40, 100].map((v) => capCentre(committed, v))).toEqual([19, 44, 81]);
    expect(capCentre(committed, 50)).toBe(19 + 31);
    expect(capRect(committed, 40)).toEqual({ x: 40, y: 239, w: 9, h: 13 });
    expect(capRect(committed, 0)).toEqual({ x: 15, y: 239, w: 9, h: 13 });
    expect(capRect(committed, 100)).toEqual({ x: 77, y: 239, w: 9, h: 13 });
  });

  it("puts the speaker glyphs at the block's two ends, centred on the channel row", () => {
    expect(speakerSpots(committed)).toEqual({ quiet: { x: 10, y: 242 }, loud: { x: 87, y: 242 } });
  });

  it("keeps the cap inside the block and 1 px from the glyphs at 0 and at 100", () => {
    // Left end: the slot one pixel left puts the cap against the quiet speaker.
    expect(variant((l) => Object.assign(l.layers.volumeSlot!, { x: 18 }))).toEqual([
      "the fader cap at 0 is closer than 1 px to a speaker glyph",
    ]);
    expect(variant((l) => Object.assign(l.layers.volumeSlot!, { x: 20 }))).toEqual([
      "the fader cap at 100 is closer than 1 px to a speaker glyph",
    ]);
    // A block too short for the 13 px cap.
    const short = variant((l) => Object.assign(l.layers.volume!, { y: 240, h: 13 }));
    expect(short).toContain("the fader cap at 0 leaves volume");
    expect(short).toContain("the fader cap at 100 leaves volume");
  });
});
