// @vitest-environment node
import { onPlatter, platterCircle as scriptCircle } from "../../../../scripts/art/mockup.mjs";
import { CLEAR } from "../../../../scripts/art/draw.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import armShadowSheet from "../../../../scripts/art/sheets/arm-shadow.mjs";
import { platterCircle, onPlatter as inPlatter } from "./layout";
import { inkShadowClipPath, SHADOW_BOX, shadowClipPath } from "./shadowClip";

describe("the platter circle", () => {
  it("is the one the mockup clips the shadow with, pixel for pixel", () => {
    const layout = readLayout();
    expect(platterCircle()).toEqual(scriptCircle(layout));
    const circle = scriptCircle(layout);
    for (let y = 0; y < 300; y++) {
      for (let x = 0; x < 200; x++) {
        expect(inPlatter(x, y), `${x},${y}`).toBe(onPlatter(circle, x, y));
      }
    }
  });
});

/** The art pixels a clip path cuts out: the rectangles after its outer rectangle. */
function cutPixels(path: string): Set<string> {
  const { x, y, w, h } = SHADOW_BOX;
  const cut = new Set<string>();
  for (const m of path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H[\d.]+Z/g)) {
    const [x0, y0, x1, y1] = [m[1], m[2], m[3], m[4]].map(Number) as [
      number,
      number,
      number,
      number,
    ];
    if (x0 === 0 && y0 === 0 && x1 === 1 && y1 === 1) continue;
    for (let row = Math.round(y0 * h); row < Math.round(y1 * h); row++) {
      for (let col = Math.round(x0 * w); col < Math.round(x1 * w); col++) {
        cut.add(`${x + col},${y + row}`);
      }
    }
  }
  return cut;
}

/** How many rectangles of a clip path cover each art pixel of the shadow box (an even-odd fill keeps the odd ones). */
function coverage(path: string): Map<string, number> {
  const { x, y, w, h } = SHADOW_BOX;
  const covers = new Map<string, number>();
  for (const m of path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H[\d.]+Z/g)) {
    const [x0, y0, x1, y1] = [m[1], m[2], m[3], m[4]].map(Number) as [number, number, number, number];
    for (let row = Math.round(y0 * h); row < Math.round(y1 * h); row++) {
      for (let col = Math.round(x0 * w); col < Math.round(x1 * w); col++) {
        const key = `${x + col},${y + row}`;
        covers.set(key, (covers.get(key) ?? 0) + 1);
      }
    }
  }
  return covers;
}

describe("the arm shadow clip", () => {
  it("covers the shadow frame: the arm frame plus its 3 px overhang (the lifted frames reach offset 3), on the arm pivot", () => {
    expect(SHADOW_BOX).toEqual({ x: 92, y: 62, w: 97, h: 124 });
    expect(SHADOW_BOX).toEqual({ x: 92, y: 62, w: 94 + 3, h: 121 + 3 });
  });

  it("holds every pixel of every frame of the sheet, the lifted ones too, and each is drawn by exactly one of the two clips (shade off the platter, ink on it)", () => {
    const layout = readLayout();
    const { w, h } = armShadowSheet.frame(layout);
    expect([w, h]).toEqual([SHADOW_BOX.w, SHADOW_BOX.h]);
    const sheet = armShadowSheet.draw(layout);
    const [outside, inside] = [coverage(shadowClipPath()), coverage(inkShadowClipPath())];
    let lifted = 0;
    for (let index = 0; index < armShadowSheet.count; index++) {
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          if (sheet.px[row * sheet.width + index * w + col] === CLEAR) continue;
          const [x, y] = [SHADOW_BOX.x + col, SHADOW_BOX.y + row];
          const [shade, ink] = [(outside.get(`${x},${y}`) ?? 0) % 2 === 1, (inside.get(`${x},${y}`) ?? 0) % 2 === 1];
          expect([index, x, y, shade !== ink]).toEqual([index, x, y, true]);
          if (index >= 38) lifted++;
        }
      }
    }
    expect(lifted).toBeGreaterThan(0);
  });

  it("cuts exactly the art pixels on the platter out of the shadow box", () => {
    const cut = cutPixels(shadowClipPath());
    expect(cut.size).toBeGreaterThan(0);
    for (let row = 0; row < SHADOW_BOX.h; row++) {
      for (let col = 0; col < SHADOW_BOX.w; col++) {
        const x = SHADOW_BOX.x + col;
        const y = SHADOW_BOX.y + row;
        expect(cut.has(`${x},${y}`), `${x},${y}`).toBe(inPlatter(x, y));
      }
    }
  });

  it("is even-odd: an outer unit square with the platter rows cut from it", () => {
    expect(shadowClipPath().startsWith("M0 0H1V1H0Z")).toBe(true);
  });

  it("keeps the ink shadow on the platter only: the same pixel rows, without the outer square", () => {
    const ink = inkShadowClipPath();
    expect(ink.startsWith("M0 0H1V1H0Z")).toBe(false);
    expect(shadowClipPath()).toBe(`M0 0H1V1H0Z${ink}`);
  });

  it("the two shadow clips are complementary and cover the shadow box exactly once", () => {
    const [outside, inside] = [coverage(shadowClipPath()), coverage(inkShadowClipPath())];
    let onTheDisc = 0;
    for (let row = 0; row < SHADOW_BOX.h; row++) {
      for (let col = 0; col < SHADOW_BOX.w; col++) {
        const [x, y] = [SHADOW_BOX.x + col, SHADOW_BOX.y + row];
        const [shade, ink] = [(outside.get(`${x},${y}`) ?? 0) % 2 === 1, (inside.get(`${x},${y}`) ?? 0) % 2 === 1];
        // Exactly one of the two layers draws each pixel of the box: shade off the platter, ink on it.
        expect([x, y, shade !== ink]).toEqual([x, y, true]);
        expect([x, y, ink]).toEqual([x, y, inPlatter(x, y)]);
        if (ink) onTheDisc++;
      }
    }
    expect(onTheDisc).toBeGreaterThan(0);
  });
});
