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
  placeholderCover,
  renderMockups,
  textBoxes,
  writeMockups,
} from "./mockup.mjs";
import { MIN_AIR, readLayout } from "./layout.mjs";
import { findViolations, loadPalette } from "./palette.mjs";
import { readPng } from "./png.mjs";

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
    const numbers = all.map(({ id }) => Number(id.slice(0, 2)));
    expect(numbers.sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(SCREENS.map(({ id }: Screen) => id)).toEqual(["04-sleeve", "05-cued", "06-playing"]);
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
      const covers: Rect[] = [bayInside(), layout.layers.label];
      for (const { x, y, w, h } of covers) {
        for (let py = y * SCALE; py < (y + h) * SCALE; py++) {
          for (let px = x * SCALE; px < (x + w) * SCALE; px++) {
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

  it("shows the cover through the label hole of a record on the platter", () => {
    const image = compose("05-cued");
    for (const [dx, dy] of [[-10, -4], [8, 9], [0, -14]] as const) {
      expect(isTone(ringAt(image, dx, dy))).toBe(false);
    }
  });

  it("lets every opaque pixel of the record sheet win over the cover", () => {
    const image = compose("05-cued");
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
    const cued = compose("05-cued");
    const playing = compose("06-playing");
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

describe("renderMockups and writeMockups", () => {
  const scratch = mkdtempSync(join(tmpdir(), "elepe-mockup-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("names one PNG per supported screen", () => {
    const rendered = renderMockups({ sheets, layout, palette }) as Map<string, Image>;
    expect([...rendered.keys()]).toEqual(["04-sleeve.png", "05-cued.png", "06-playing.png"]);
  });

  it("writes them to a folder as 3x PNGs and returns the paths", () => {
    const written = writeMockups(scratch, { sheets, layout, palette }) as string[];
    expect(readdirSync(scratch).sort()).toEqual(["04-sleeve.png", "05-cued.png", "06-playing.png"]);
    expect(written.map((file) => file.replaceAll("\\", "/").split("/").pop())).toEqual(
      readdirSync(scratch).sort(),
    );
    const image = readPng(written[1]!);
    expect([image.width, image.height]).toEqual([600, 900]);
  });
});
