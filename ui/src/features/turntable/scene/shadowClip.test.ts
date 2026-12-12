// @vitest-environment node
import { onPlatter, platterCircle as scriptCircle } from "../../../../scripts/art/mockup.mjs";
import { readLayout } from "../../../../scripts/art/layout.mjs";
import { platterCircle, onPlatter as inPlatter } from "./layout";
import { SHADOW_BOX, shadowClipPath } from "./shadowClip";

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

describe("the arm shadow clip", () => {
  it("covers the shadow frame: the arm frame plus its 2 px overhang, on the arm pivot", () => {
    expect(SHADOW_BOX).toEqual({ x: 92, y: 62, w: 94 + 2, h: 121 + 2 });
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
});
