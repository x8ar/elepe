// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  SCALE,
  SCREENS,
  SKIPPED,
  composeScreen,
  loadSheets,
  onPlatter,
  placeholderCover,
  platterCircle,
  renderMockups,
  ringRadiiFor,
  sleeveBackBoxes,
  textBoxes,
  writeMockups,
} from "./mockup.mjs";
import { MIN_AIR, capCentre, capRect, readLayout } from "./layout.mjs";
import { findViolations, loadPalette } from "./palette.mjs";
import { readPng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import { armPoses } from "./tonearm.mjs";

const layout = readLayout();
const palette = loadPalette();
const sheets = loadSheets();
const chassis = sheets.get("chassis");
const record = sheets.get("record");

type Image = { width: number; height: number; data: Uint8Array };
type Rect = { x: number; y: number; w: number; h: number };
type Screen = (typeof SCREENS)[number];

const screen = (id: string): Screen => {
  const found = SCREENS.find((candidate: Screen) => candidate.id === id);
  if (!found) throw new Error(`no screen ${id}`);
  return found;
};
const compose = (id: string, scale = SCALE) =>
  composeScreen(screen(id), sheets, layout, palette, scale) as Image;
const pixel = (image: Image, x: number, y: number) => {
  const at = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(at, at + 4));
};
const toneOf = (tone: number) => [...palette[tone]!.rgb, 255];
const isTone = (rgba: number[]) =>
  palette.some(
    ({ rgb }: { rgb: number[] }) => rgb.every((v, i) => v === rgba[i]) && rgba[3] === 255,
  );

/** The art-pixel rectangle that holds a cover: the inside of the sleeve bay. */
const bayInside = (): Rect => {
  const { x, y, w, h } = layout.layers.bay;
  return { x: x + 2, y: y + 2, w: w - 4, h: h - 4 };
};

describe("placeholderCover", () => {
  it("is a square, opaque, full-colour image that is the same every time", () => {
    const cover = placeholderCover(72) as Image;
    expect([cover.width, cover.height]).toEqual([72, 72]);
    expect(cover.data.filter((_, i) => i % 4 === 3).every((a) => a === 255)).toBe(true);
    const inPalette = Array.from({ length: 72 * 72 }, (_, i) =>
      isTone(Array.from(cover.data.subarray(i * 4, i * 4 + 4))),
    ).filter(Boolean).length;
    expect(inPalette).toBe(0);
    expect(placeholderCover(72)).toEqual(cover);
  });

  it("is the same picture at another size, not a crop", () => {
    const small = placeholderCover(36) as Image;
    const large = placeholderCover(72) as Image;
    const [r1] = pixel(small, 18, 18);
    const [r2] = pixel(large, 36, 36);
    expect(Math.abs(r1! - r2!)).toBeLessThan(16);
  });
});

describe("the screens", () => {
  it("account for every screen of the brief exactly once, supported or skipped", () => {
    const all: { id: string }[] = [...SCREENS, ...SKIPPED];
    // Extra screens (04b) are variants of a brief screen and carry a letter.
    const numbered = all.filter(({ id }) => /^\d\d-/.test(id));
    const numbers = numbered.map(({ id }) => Number(id.slice(0, 2)));
    expect(numbers.sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(SCREENS.map(({ id }: Screen) => id)).toEqual([
      "04-sleeve",
      "04b-sleeve-back",
      "05-cued",
      "06-playing",
      "07-needle-up",
      "08-runout",
    ]);
    for (const { reason } of SKIPPED as { reason: string }[]) {
      expect(reason.length).toBeGreaterThan(10);
    }
  });

  it("are composed at the base size times the scale", () => {
    for (const { id } of SCREENS as Screen[]) {
      const image = compose(id);
      expect([image.width, image.height]).toEqual([200 * SCALE, 300 * SCALE]);
    }
    const one = compose("05-cued", 1);
    expect([one.width, one.height]).toEqual([200, 300]);
  });

  it("use only the four tones outside the cover areas", () => {
    expect(SCREENS.length).toBeGreaterThan(0);
    for (const { id } of SCREENS as Screen[]) {
      const image = compose(id);
      const back = sleeveBackBoxes(layout).label;
      const backLabel = { x: back.x - back.r, y: back.y - back.r, w: 2 * back.r + 1, h: 2 * back.r + 1 };
      const covers: Rect[] = [bayInside(), layout.layers.label, backLabel];
      for (const { x, y, w, h } of covers) {
        for (let py = Math.floor(y * SCALE); py < Math.ceil((y + h) * SCALE); py++) {
          for (let px = Math.floor(x * SCALE); px < Math.ceil((x + w) * SCALE); px++) {
            image.data[(py * image.width + px) * 4 + 3] = 0;
          }
        }
      }
      expect(findViolations(image, palette)).toEqual([]);
    }
  });

  it("keep the chassis and the transparent corners of the body", () => {
    const image = compose("05-cued", 1);
    expect(pixel(image, 0, 0)[3]).toBe(0);
    expect(pixel(image, 5, 150)).toEqual(pixel(chassis as Image, 5, 150));
  });
});

describe("the cover in the sleeve bay", () => {
  it("fills the inside of the bay with the cover at full resolution on every screen", () => {
    const { x, y, w } = bayInside();
    const cover = placeholderCover(w * SCALE) as Image;
    for (const id of ["04-sleeve", "05-cued", "06-playing"]) {
      const image = compose(id);
      const last = w * SCALE - 1;
      for (const [dx, dy] of [[0, 0], [last, 5], [30, last], [100, 100]] as const) {
        expect(pixel(image, x * SCALE + dx, y * SCALE + dy)).toEqual(pixel(cover, dx, dy));
      }
    }
  });
});

describe("the record and its label", () => {
  const spindle = layout.anchors.spindle;
  const ringAt = (image: Image, dx: number, dy: number) =>
    pixel(image, (spindle.x + dx) * SCALE + 1, (spindle.y + dy) * SCALE + 1);

  it("shows the stand-in label, not the cover, through the hole of a record on the platter", () => {
    const image = compose("05-cued");
    expect(ringAt(image, -10, 0)).toEqual([240, 140, 70, 255]);
    expect(ringAt(image, 10, 0)).toEqual([120, 50, 130, 255]);
    expect(ringAt(image, 0, 19)).toEqual([250, 244, 232, 255]);
    expect(ringAt(image, 2, 0)).toEqual([250, 225, 110, 255]);
  });

  it("draws the label with hard edges: only its own few colours, no gradient", () => {
    const image = compose("05-cued");
    const colours = new Set<string>();
    for (let dy = -19; dy <= 19; dy++) {
      for (let dx = -19; dx <= 19; dx++) {
        if (Math.hypot(dx, dy) > 19 || (Math.abs(dx) <= 1 && Math.abs(dy) <= 1)) continue;
        colours.add(ringAt(image, dx, dy).join());
      }
    }
    expect([...colours].sort()).toEqual(
      ["120,50,130,255", "240,140,70,255", "250,225,110,255", "250,244,232,255"].sort(),
    );
  });

  it("lets every opaque pixel of the record sheet win over the label", () => {
    const image = composeScreen(
      { ...screen("05-cued"), tracks: [] },
      sheets,
      layout,
      palette,
      SCALE,
    ) as Image;
    const { x, y } = layout.layers.record;
    let opaque = 0;
    for (let ry = 0; ry < (record as Image).height; ry++) {
      for (let rx = 0; rx < (record as Image).width; rx++) {
        const source = pixel(record as Image, rx, ry);
        if (source[3] === 0) continue;
        opaque++;
        expect(pixel(image, (x + rx) * SCALE + 1, (y + ry) * SCALE + 1)).toEqual(source);
      }
    }
    expect(opaque).toBeGreaterThan(9000);
  });

  it("leaves the platter empty when the record is in its sleeve", () => {
    const sleeve = compose("04-sleeve");
    expect(isTone(ringAt(sleeve, -10, -4))).toBe(true);
    const cued = compose("05-cued");
    // A sheen pixel of the record (upper right wedge, even parity) is bare well in the sleeve screen.
    expect(ringAt(cued, 30, -26)).toEqual(toneOf(1));
    expect(ringAt(sleeve, 30, -26)).toEqual(toneOf(0));
  });

  it("turns only the label while playing", () => {
    // The arm and the lamp differ between the two screens (see the tonearm tests); here only the platter is compared.
    const bare = (id: string) =>
      composeScreen({ ...screen(id), arm: undefined, lever: undefined, light: undefined }, sheets, layout, palette, SCALE) as Image;
    const cued = bare("05-cued");
    const playing = bare("06-playing");
    const { x, y, w } = layout.layers.label;
    const platter = layout.layers.platter;
    let insideLabel = 0;
    let elsewhere = 0;
    for (let py = platter.y * SCALE; py < (platter.y + platter.h) * SCALE; py++) {
      for (let px = platter.x * SCALE; px < (platter.x + platter.w) * SCALE; px++) {
        const same = pixel(cued, px, py).join() === pixel(playing, px, py).join();
        const inLabel =
          px >= x * SCALE && px < (x + w) * SCALE && py >= y * SCALE && py < (y + w) * SCALE;
        if (inLabel && !same) insideLabel++;
        if (!inLabel && !same) elsewhere++;
      }
    }
    expect(insideLabel).toBeGreaterThan(500);
    expect(elsewhere).toBe(0);
  });
});

describe("the track-gap rings", () => {
  const spindle = layout.anchors.spindle;
  const at = (image: Image, radius: number) =>
    pixel(image, (spindle.x + radius) * SCALE + 1, spindle.y * SCALE + 1);
  const sage = toneOf(2);

  it("place one ring per track boundary, by playing time, outermost first", () => {
    const radii = ringRadiiFor([330, 290, 410, 250]) as number[];
    expect(radii).toHaveLength(3);
    expect(radii).toEqual([...radii].sort((a, b) => b - a));
    expect(radii[0]).toBeLessThanOrEqual(58);
    expect(radii.at(-1)).toBeGreaterThanOrEqual(26);
    expect(ringRadiiFor([100, 100])).toEqual([42]);
    expect(ringRadiiFor([600])).toEqual([]);
  });

  it("are stacked on the record of a cued side, one frame per boundary", () => {
    const cued = compose("05-cued");
    const radii = ringRadiiFor([330, 290, 410, 250]) as number[];
    for (const radius of radii) expect([radius, at(cued, radius)]).toEqual([radius, sage]);
    const onAxis = Array.from({ length: 33 }, (_, i) => 26 + i).filter((r) =>
      at(cued, r).join() === sage.join(),
    );
    expect(onAxis).toEqual([...radii].sort((a, b) => a - b));
  });

  it("are absent when no side is on the platter", () => {
    const sleeve = compose("04-sleeve");
    for (const radius of ringRadiiFor([330, 290, 410, 250]) as number[]) {
      expect(at(sleeve, radius)).not.toEqual(sage);
    }
  });
});

describe("platterCircle and onPlatter (the shade shadow is clipped outside the platter, the ink one inside)", () => {
  it("is the circle inscribed in the platter rect of the layout: centre and radius from the rect", () => {
    expect(platterCircle(layout)).toEqual({ x: 78.5, y: 132.5, r: 68.5 });
    const moved = structuredClone(layout);
    Object.assign(moved.layers.platter, { x: 20, y: 70, w: 100, h: 100 });
    expect(platterCircle(moved)).toEqual({ x: 70, y: 120, r: 50 });
  });

  it("tells an art pixel by its centre: on the platter when the centre is inside the circle or on its edge", () => {
    const circle = { x: 10, y: 10, r: 5 };
    expect(onPlatter(circle, 10, 10)).toBe(true);
    expect(onPlatter(circle, 14, 10)).toBe(true); // centre (14.5, 10.5): inside
    expect(onPlatter(circle, 15, 10)).toBe(false); // centre (15.5, 10.5): outside
    expect(onPlatter(circle, 10, 15)).toBe(false);
    expect(onPlatter(circle, 5, 5)).toBe(false); // the corner of the square
    expect(onPlatter(circle, 7, 7)).toBe(true);
  });
});

describe("the tonearm, its base, the lever, the B2 shadow and the target light", () => {
  type Sheet = { name: string; frame: (l: unknown) => { w: number; h: number }; anchor: (l: unknown) => { x: number; y: number } };
  type Tuple = { index: number; lever: "down" | "up"; light: "on" | "off" };
  const pivot = layout.anchors.armPivot as { x: number; y: number };
  const lamp = layout.layers.targetLight as Rect;
  const cue = layout.layers.cueLever as Rect;
  const poses = armPoses(layout) as { all: number[]; rest: number; runout: number; groove: number[] };
  const def = (name: string) => (SHEETS as Sheet[]).find((sheet) => sheet.name === name)!;
  /** The arm tuple of a screen: the pose, the lever and the light (the shadow is the pose's own B2 frame). */
  const tupleOf = (id: string): Tuple => {
    const { arm, lever, light } = screen(id);
    return { ...(arm as { index: number }), lever: lever as "down" | "up", light: light as "on" | "off" };
  };
  const at = (image: Image, x: number, y: number) => pixel(image, x * SCALE + 1, y * SCALE + 1);
  /** The pixel (fx, fy) of frame `index` of a sheet. */
  const framePixel = (name: string, index: number, fx: number, fy: number) => {
    const { w } = def(name).frame(layout);
    return pixel(sheets.get(name) as Image, index * w + fx, fy);
  };
  /** Every opaque pixel of a frame as [device x, device y, rgba], with the anchor on `place` and a shift. */
  const opaque = (name: string, index: number, place: { x: number; y: number }, shift = 0) => {
    const { w, h } = def(name).frame(layout);
    const anchor = def(name).anchor(layout);
    const found: Array<[number, number, number[]]> = [];
    for (let fy = 0; fy < h; fy++) {
      for (let fx = 0; fx < w; fx++) {
        const rgba = framePixel(name, index, fx, fy);
        if (rgba[3] !== 0) found.push([place.x - anchor.x + fx + shift, place.y - anchor.y + fy + shift, rgba]);
      }
    }
    return found;
  };
  /** The pixels of the shadow a tuple draws: the B2 frame of its pose, with the anchor on the pivot and no offset. */
  const shadowOf = (tuple: Tuple) => opaque("arm-shadow", tuple.index, pivot);
  const ARM_SCREENS = ["05-cued", "06-playing", "07-needle-up", "08-runout"];
  const LEVER = { down: 0, up: 1 };
  /** Groove 14 puts the stylus on radius 44, about the middle of the record. */
  const GROOVE = 14;

  it("shows the arm tuple of each state: cued is rest, lever up, light on; playing is groove 14, lever down, light off", () => {
    expect(tupleOf("05-cued")).toEqual({ index: poses.all.indexOf(poses.rest), lever: "up", light: "on" });
    expect(tupleOf("06-playing")).toEqual({ index: GROOVE, lever: "down", light: "off" });
    expect(tupleOf("07-needle-up")).toEqual({ index: GROOVE, lever: "up", light: "on" });
    expect(tupleOf("08-runout")).toEqual({ index: poses.all.indexOf(poses.runout), lever: "down", light: "off" });
    expect(poses.all.indexOf(poses.rest)).toBe(34);
    expect(poses.all.indexOf(poses.runout)).toBe(33);
    for (const id of ARM_SCREENS) expect(Object.keys(screen(id).arm as object), id).toEqual(["index"]);
  });

  it("no longer uses the rotsprite arm sheets", () => {
    expect(JSON.stringify(SCREENS)).not.toMatch(/arm-down|arm-up/);
  });

  it.each(ARM_SCREENS)("puts the anchor of the arm frame on the armPivot in %s", (id) => {
    const { index } = tupleOf(id);
    const { x, y } = def("arm").anchor(layout);
    const expected = framePixel("arm", index, x, y);
    expect(expected[3]).toBe(255);
    expect(at(compose(id), pivot.x, pivot.y)).toEqual(expected);
  });

  it.each(ARM_SCREENS)("draws every opaque pixel of the arm frame on top of everything else in %s", (id) => {
    const image = compose(id);
    const found = opaque("arm", tupleOf(id).index, pivot);
    expect(found.length).toBeGreaterThan(700);
    for (const [x, y, rgba] of found) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, rgba]);
  });

  it.each(ARM_SCREENS)("draws the arm base over the chassis, under the lever, the arm and its shadow, in %s", (id) => {
    const tuple = tupleOf(id);
    const image = compose(id);
    const covered = new Set(opaque("arm", tuple.index, pivot).map(([x, y]) => `${x},${y}`));
    const shadow = new Set(shadowOf(tuple).map(([x, y]) => `${x},${y}`));
    const lever = new Set(opaque("cue-lever", LEVER[tuple.lever], cue).map(([x, y]) => `${x},${y}`));
    const base = opaque("arm-base", 0, pivot);
    const visible = base.filter(([x, y]) => ![covered, shadow, lever].some((over) => over.has(`${x},${y}`)));
    expect(visible.length).toBeGreaterThan(300);
    for (const [x, y, rgba] of visible) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, rgba]);
    // The base is not in the chassis: the chassis alone has something else where the dial is.
    expect(at(image, pivot.x + 15, pivot.y + 1)).not.toEqual(pixel(chassis as Image, pivot.x + 15, pivot.y + 1));
  });

  it("draws the arm base on the sleeve screens too, without an arm", () => {
    const image = compose("04-sleeve");
    const base = opaque("arm-base", 0, pivot);
    expect(base.length).toBeGreaterThan(900);
    for (const [x, y, rgba] of base) expect([x, y, at(image, x, y)]).toEqual([x, y, rgba]);
  });

  it.each(ARM_SCREENS)("draws the cueing lever in the frame the state asks for in %s", (id) => {
    const image = compose(id);
    const found = opaque("cue-lever", LEVER[tupleOf(id).lever], cue);
    expect(found.length).toBeGreaterThan(40);
    for (const [x, y, rgba] of found) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, rgba]);
  });

  it("shows the lever up while cued or with the needle up and down while playing and at the runout", () => {
    const [down, up] = [opaque("cue-lever", 0, cue), opaque("cue-lever", 1, cue)];
    const onlyUp = up.filter(([x, y]) => !down.some(([dx, dy]) => dx === x && dy === y));
    expect(onlyUp.length).toBeGreaterThan(10);
    const [x, y, rgba] = onlyUp[0]!;
    expect(at(compose("05-cued"), x, y)).toEqual(rgba);
    expect(at(compose("06-playing"), x, y)).not.toEqual(rgba);
    expect(at(compose("07-needle-up"), x, y)).toEqual(rgba);
    expect(at(compose("08-runout"), x, y)).not.toEqual(rgba);
  });

  it("shows the same shadow in every state: no shadow level in any screen's arm", () => {
    for (const id of ARM_SCREENS) expect(screen(id).arm, id).toEqual({ index: tupleOf(id).index });
  });

  it.each(ARM_SCREENS)("casts the shadow touching the arm, swept from offset 1 to 2 with no gap, in %s", (id) => {
    const tuple = tupleOf(id);
    const image = compose(id);
    const covered = new Set(opaque("arm", tuple.index, pivot).map(([x, y]) => `${x},${y}`));
    // Over the bare chassis, right of the record and below the base.
    const cast = shadowOf(tuple).filter(([x, y]) => x >= 150 && y >= 108 && !covered.has(`${x},${y}`));
    expect(cast.length).toBeGreaterThan(id === "08-runout" ? 5 : 20);
    for (const [x, y, rgba] of cast) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, rgba]);
    // Every shadow pixel touches the arm or another shadow pixel that does: no clear line between them.
    const castSet = new Set(shadowOf(tuple).map(([x, y]) => `${x},${y}`));
    for (const [x, y] of shadowOf(tuple)) {
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(
        ([dx, dy]) => covered.has(`${x + dx!},${y + dy!}`) || castSet.has(`${x + dx!},${y + dy!}`),
      );
      expect([id, x, y, near]).toEqual([id, x, y, true]);
    }
  });

  it("lights the target light while the needle is up and darkens it otherwise", () => {
    const differing: Array<[number, number]> = [];
    for (let y = 0; y < lamp.h; y++) {
      for (let x = 0; x < lamp.w; x++) {
        if (framePixel("target-light", 0, x, y).join() !== framePixel("target-light", 1, x, y).join()) {
          differing.push([x, y]);
        }
      }
    }
    expect(differing.length).toBeGreaterThan(5);
    const lit = { "05-cued": 1, "06-playing": 0, "07-needle-up": 1, "08-runout": 0 } as const;
    for (const [id, frame] of Object.entries(lit)) {
      const image = compose(id);
      for (const [x, y] of differing) {
        expect([id, x, y, at(image, lamp.x + x, lamp.y + y)]).toEqual([
          id,
          x,
          y,
          framePixel("target-light", frame, x, y),
        ]);
      }
    }
  });

  it("casts the shadow in shade, never in ink", () => {
    const shade = toneOf(1);
    const sheet = sheets.get("arm-shadow") as Image;
    const tones = new Set<string>();
    for (let i = 0; i < sheet.data.length; i += 4) if (sheet.data[i + 3] !== 0) tones.add(Array.from(sheet.data.subarray(i, i + 4)).join());
    expect([...tones]).toEqual([shade.join()]);
  });

  it.each(["05-cued", "07-needle-up", "06-playing"])("inside the platter the shadow is drawn in ink and outside in shade, in %s (a shadow is one tone darker than what it falls on)", (id) => {
    const tuple = tupleOf(id);
    const circle = platterCircle(layout);
    const bare = composeScreen({ ...screen(id), arm: undefined, lever: tuple.lever, light: tuple.light }, sheets, layout, palette, SCALE) as Image;
    const image = compose(id);
    const covered = new Set(opaque("arm", tuple.index, pivot).map(([x, y]) => `${x},${y}`));
    const cast = shadowOf(tuple).filter(([x, y]) => !covered.has(`${x},${y}`));
    const [inside, outside] = [cast.filter(([x, y]) => onPlatter(circle, x, y)), cast.filter(([x, y]) => !onPlatter(circle, x, y))];
    expect(outside.length, id).toBeGreaterThan(20);
    // Off the platter the shadow keeps the sheet's own tone, shade.
    for (const [x, y, rgba] of outside) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, rgba]);
    for (const [x, y] of outside) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, toneOf(1)]);
    // The needle-up arm lies over the record, so some of its shadow falls on the platter; the playing and cued ones fall partly there too.
    expect(inside.length, id).toBeGreaterThanOrEqual(id === "07-needle-up" ? 20 : 0);
    // On the platter it is drawn in ink, the shadow's own pixels replacing whatever the platter had there...
    for (const [x, y] of inside) expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, toneOf(0)]);
    // ...and nothing else changes: every pixel the arm and its shadow do not cover is what the bare screen shows.
    const shadowed = new Set(cast.map(([x, y]) => `${x},${y}`));
    for (let y = 0; y < layout.size.height; y++) {
      for (let x = 0; x < layout.size.width; x++) {
        if (covered.has(`${x},${y}`) || shadowed.has(`${x},${y}`)) continue;
        expect([id, x, y, at(image, x, y)]).toEqual([id, x, y, at(bare, x, y)]);
      }
    }
  });

  it("draws the ink shadow through the same frame of the sheet as the shade one: one sheet, shade pixels only", () => {
    // The ink is the arm-shadow sheet used as a mask, not a second sheet: 20 sheets, none of them an ink variant.
    expect((SHEETS as Sheet[]).map((sheet) => sheet.name).filter((name) => /shadow/.test(name))).toEqual(["arm-shadow"]);
    expect((SHEETS as Sheet[]).length).toBe(20);
  });

  it("leaves the sleeve screens without an arm, a lever or a shadow", () => {
    expect(screen("04-sleeve").arm).toBeUndefined();
    expect(screen("04b-sleeve-back").arm).toBeUndefined();
    expect(screen("04-sleeve").lever).toBeUndefined();
    const sleeve = compose("04-sleeve");
    let same = 0;
    for (const [x, y] of opaque("arm", 34, pivot)) {
      if (x >= 150 && y >= 110 && y < layout.layers.bay.y && at(sleeve, x, y).join() === pixel(chassis as Image, x, y).join()) same++;
    }
    expect(same).toBeGreaterThan(100);
  });
});

describe("the back of the sleeve", () => {
  type Box = Rect & { kind: string };
  const { label, boxes } = sleeveBackBoxes(layout) as { label: { x: number; y: number; r: number }; boxes: Box[] };
  const sleeve = layout.layers.sleeveBack as Rect;
  const gap = (a: Rect, b: Rect) =>
    Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
  const kind = (name: string) => boxes.filter((box) => box.kind === name);

  it("lists four sides of four tracks, grouped by disc", () => {
    expect(kind("track")).toHaveLength(16);
    expect(kind("side")).toHaveLength(4);
    expect(kind("time")).toHaveLength(4);
    expect(kind("disc")).toHaveLength(2);
    expect([kind("title"), kind("artist"), kind("close")].map((list) => list.length)).toEqual([1, 1, 1]);
    const middle = sleeve.x + sleeve.w / 2;
    const [first, second] = kind("disc");
    expect(first!.x + first!.w).toBeLessThan(middle);
    expect(second!.x).toBeGreaterThan(middle);
    const columns = [kind("side").filter((b) => b.x < middle), kind("side").filter((b) => b.x > middle)];
    expect(columns.map((list) => list.length)).toEqual([2, 2]);
    for (const list of columns) expect(list[0]!.y).toBeLessThan(list[1]!.y);
  });

  it("keeps every box 3 px from the sleeve edge and from every other box", () => {
    boxes.forEach((box, i) => {
      expect(box.x - sleeve.x).toBeGreaterThanOrEqual(MIN_AIR);
      expect(box.y - sleeve.y).toBeGreaterThanOrEqual(MIN_AIR);
      expect(sleeve.x + sleeve.w - (box.x + box.w)).toBeGreaterThanOrEqual(MIN_AIR);
      expect(sleeve.y + sleeve.h - (box.y + box.h)).toBeGreaterThanOrEqual(MIN_AIR);
      for (const other of boxes.slice(i + 1)) expect(gap(box, other)).toBeGreaterThanOrEqual(MIN_AIR);
    });
    const [title] = kind("title");
    expect(title!.x - (label.x + label.r)).toBeGreaterThanOrEqual(MIN_AIR);
  });

  it("is composed over the device with the bay empty and the paper in `mist`", () => {
    const image = compose("04b-sleeve-back");
    const bay = layout.layers.bay;
    expect(isTone(pixel(image, (bay.x + 10) * SCALE, (bay.y + 80) * SCALE))).toBe(true);
    expect(pixel(image, (sleeve.x + 90) * SCALE, (sleeve.y + 3) * SCALE)).toEqual(toneOf(3));
    expect(pixel(image, sleeve.x * SCALE, (sleeve.y + 50) * SCALE)).toEqual(toneOf(0));
    expect(pixel(compose("04b-sleeve-back", 1), 5, 150)).toEqual(pixel(chassis as Image, 5, 150));
  });

  it("outlines each box in ink and shows the label stand-in on the paper", () => {
    const image = compose("04b-sleeve-back");
    const [track] = kind("track");
    expect(pixel(image, track!.x * SCALE, track!.y * SCALE)).toEqual(toneOf(0));
    expect(pixel(image, (track!.x + 20) * SCALE + 1, (track!.y + 3) * SCALE + 1)).toEqual(toneOf(3));
    expect(pixel(image, Math.round((label.x - 4) * SCALE + 1.5), Math.round((label.y + 0.5) * SCALE))).toEqual([
      240, 140, 70, 255,
    ]);
  });
});

describe("the text placeholders", () => {
  const rectsOverlap = (a: Rect, b: Rect) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each([
    ["sleeve", 2],
    ["cued", 3],
    ["playing", 4],
  ])("sit inside the display with 3 px of air all round: %s", (kind, count) => {
    const boxes = textBoxes(layout, kind) as Rect[];
    const display = layout.layers.display;
    expect(boxes).toHaveLength(count);
    boxes.forEach((box, i) => {
      expect(box.x - display.x).toBeGreaterThanOrEqual(MIN_AIR);
      expect(box.y - display.y).toBeGreaterThanOrEqual(MIN_AIR);
      expect(display.x + display.w - (box.x + box.w)).toBeGreaterThanOrEqual(MIN_AIR);
      expect(display.y + display.h - (box.y + box.h)).toBeGreaterThanOrEqual(MIN_AIR);
      boxes.slice(i + 1).forEach((other) => expect(rectsOverlap(box, other)).toBe(false));
    });
  });

  it("differ by screen: the playing display adds a progress bar", () => {
    expect((textBoxes(layout, "playing") as Rect[]).length).toBeGreaterThan(
      (textBoxes(layout, "cued") as Rect[]).length,
    );
  });

  it("are one-pixel outlines in the lightest tone, not fills", () => {
    const image = compose("05-cued");
    const [title] = textBoxes(layout, "cued") as Rect[];
    const { x, y, w, h } = title!;
    const corner = pixel(image, x * SCALE, y * SCALE);
    expect(corner).toEqual(toneOf(3));
    expect(pixel(image, (x + w - 1) * SCALE + 2, (y + h - 1) * SCALE + 2)).toEqual(toneOf(3));
    const inside = pixel(image, (x + 2) * SCALE + 1, (y + 2) * SCALE + 1);
    expect(inside).toEqual(pixel(chassis as Image, x + 2, y + 2));
    expect(inside).not.toEqual(toneOf(3));
  });

  it("mark the wordmark and the window controls in the top bar, 3 px apart", () => {
    const boxes = textBoxes(layout, "topBar") as Rect[];
    const bar = layout.layers.topBar;
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
      expect(box.x - bar.x).toBeGreaterThanOrEqual(MIN_AIR);
      expect(box.y - bar.y).toBeGreaterThanOrEqual(MIN_AIR);
      expect(bar.y + bar.h - (box.y + box.h)).toBeGreaterThanOrEqual(MIN_AIR);
      expect(bar.x + bar.w - (box.x + box.w)).toBeGreaterThanOrEqual(MIN_AIR);
    }
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]!.x - (boxes[i - 1]!.x + boxes[i - 1]!.w)).toBeGreaterThanOrEqual(MIN_AIR);
    }
  });
});

describe("the volume fader in the mockups (5.34w)", () => {
  const volume = layout.layers.volume as Rect;
  const volumeSlot = layout.layers.volumeSlot as Rect;
  const FADER_SCREENS = ["05-cued", "06-playing", "07-needle-up", "08-runout"];
  const at = (image: Image, x: number, y: number) => pixel(image, x * SCALE + 1, y * SCALE + 1);
  const cap = sheets.get("fader-cap") as Image;
  /** Pixel (fx, fy) of the idle cap frame. */
  const capPixel = (fx: number, fy: number) => pixel(cap, fx, fy);

  it("shows the fader at 40 on the four device screens and leaves the sleeve screens alone", () => {
    for (const id of FADER_SCREENS) expect(screen(id).volume, id).toBe(40);
    for (const id of ["04-sleeve", "04b-sleeve-back"]) expect(screen(id).volume, id).toBeUndefined();
  });

  it("puts the cap's centre column at x 44 (slot.x + round(40 * 62 / 100)) with its top at y 239", () => {
    expect(capCentre(layout, 40)).toBe(44);
    expect(capRect(layout, 40)).toEqual({ x: 40, y: 239, w: 9, h: 13 });
  });

  it.each(FADER_SCREENS)("draws the idle cap frame pixel for pixel on the slot in %s", (id) => {
    const image = compose(id);
    for (let fy = 0; fy < 13; fy++) {
      for (let fx = 0; fx < 9; fx++) expect([id, fx, fy, at(image, 40 + fx, 239 + fy)]).toEqual([id, fx, fy, capPixel(fx, fy)]);
    }
    // The mist line marks the value: its middle pixel is the centre column on the channel's middle row.
    expect(at(image, 44, 245)).toEqual(toneOf(3));
  });

  it("draws the same fader in all four, and the bare slot where the cap is not", () => {
    const [first, ...others] = FADER_SCREENS.map((id) => compose(id));
    for (const other of others) {
      for (let y = 238; y <= 252; y++) for (let x = 10; x < 96; x++) expect([x, y, at(other, x, y)]).toEqual([x, y, at(first!, x, y)]);
    }
    const sleeve = compose("04-sleeve");
    // Outside the cap the fader is the chassis; with no cap on the sleeve screens the whole slot shows.
    for (const [x, y] of [[20, 245], [60, 245], [30, 248], [81, 244]] as const) {
      expect([x, y, at(first!, x, y)]).toEqual([x, y, pixel(chassis as Image, x, y)]);
    }
    for (let y = 239; y < 252; y++) for (let x = 40; x < 49; x++) expect([x, y, at(sleeve, x, y)]).toEqual([x, y, pixel(chassis as Image, x, y)]);
  });

  it("keeps the cap inside the slot's travel plus its clearance, and inside the volume block", () => {
    const rect = capRect(layout, 40) as Rect;
    expect(rect.x).toBeGreaterThanOrEqual(volumeSlot.x - 4);
    expect(rect.x + rect.w).toBeLessThanOrEqual(volumeSlot.x + volumeSlot.w + 4);
    expect(capCentre(layout, 40)).toBeGreaterThanOrEqual(volumeSlot.x);
    expect(capCentre(layout, 40)).toBeLessThanOrEqual(volumeSlot.x + volumeSlot.w - 1);
    expect(rect.y).toBeLessThan(volumeSlot.y);
    expect(rect.y + rect.h).toBeGreaterThan(volumeSlot.y + volumeSlot.h);
    expect(rect.x).toBeGreaterThanOrEqual(volume.x);
    expect(rect.x + rect.w).toBeLessThanOrEqual(volume.x + volume.w);
    expect(rect.y).toBeGreaterThanOrEqual(volume.y);
    expect(rect.y + rect.h).toBeLessThanOrEqual(volume.y + volume.h);
  });

  it("needs no new draft sheet: the mockups use the sheets that art:build already lists", () => {
    expect((SHEETS as Array<{ name: string }>).map(({ name }) => name)).toContain("fader-cap");
    expect(SHEETS).toHaveLength(20);
  });
});

describe("renderMockups and writeMockups", () => {
  const scratch = mkdtempSync(join(tmpdir(), "elepe-mockup-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("names one PNG per supported screen", () => {
    const rendered = renderMockups({ sheets, layout, palette }) as Map<string, Image>;
    expect([...rendered.keys()]).toEqual([
      "04-sleeve.png",
      "04b-sleeve-back.png",
      "05-cued.png",
      "06-playing.png",
      "07-needle-up.png",
      "08-runout.png",
    ]);
  });

  it("writes them to a folder as 3x PNGs and returns the paths", () => {
    const written = writeMockups(scratch, { sheets, layout, palette }) as string[];
    expect(readdirSync(scratch).sort()).toEqual([
      "04-sleeve.png",
      "04b-sleeve-back.png",
      "05-cued.png",
      "06-playing.png",
      "07-needle-up.png",
      "08-runout.png",
    ]);
    expect(written.map((file) => file.replaceAll("\\", "/").split("/").pop())).toEqual(
      readdirSync(scratch).sort(),
    );
    const image = readPng(written[2]!);
    expect([image.width, image.height]).toEqual([600, 900]);
  });
});
