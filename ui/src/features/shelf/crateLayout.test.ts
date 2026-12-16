import { PANEL_EDGE, textMetrics, type Face } from "../window/textMetrics";
import { panelRects } from "../turntable/scene/layout";
import { crateCoverRect, crateLayout, PANEL_INNER_WIDTH, sleeveCapacity } from "./crateLayout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

describe("crateLayout", () => {
  it.each([
    [2, "pixel", 90],
    [3, "pixel", 110],
    [4, "pixel", 90],
    [2, "accessible", 86],
    [3, "accessible", 106],
    [4, "accessible", 86],
  ] as const)("C is %s x, %s face: %s art pixels", (scale, face, cover) => {
    expect(crateLayout(textMetrics(scale, face)).cover).toBe(cover);
  });

  it("the rows sum to at most 162, the panel's inner height, at every scale and face", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        const { cover } = crateLayout(m);
        // announce, cover, two key rows, status line and the four gaps between them
        expect(2 * m.line + 2 * m.key + 4 * m.gap + cover).toBeLessThanOrEqual(162);
        expect(cover).toBeLessThanOrEqual(172);
      }
    }
  });

  it("takes nothing off the panel for a session block: it lives in the settings panel", () => {
    // the whole inner height goes to the five rows and the cover
    expect(crateLayout.length).toBe(1);
    expect(sleeveCapacity.length).toBe(1);
  });
});

describe("sleeveCapacity", () => {
  it("is what is left of the panel for the sides and tracks under the title, artists and three key rows", () => {
    const m = textMetrics(2, "pixel");

    // 223 (R3-7) less title, artists, pager row and two key rows, and the five gaps (one of them
    // between the page and its pager, G3 F18)
    expect(sleeveCapacity(m)).toBe(223 - 2 * 14 - 3 * 18 - 5 * 2);
    expect(sleeveCapacity(m)).toBe(131);
  });
});

describe("crateCoverRect", () => {
  // The cover button's box in art pixels, read in 5.69b from the app's own source and layout: the panel's
  // inner box is (14, 68, 172 x 162) and the cover is the second row, under the announce line and one gap.
  const BUTTON = {
    "2x pixel": { x: 55, y: 84, w: 90, h: 90 },
    "3x pixel": { x: 45, y: 79, w: 110, h: 110 },
    "4x pixel": { x: 55, y: 84, w: 90, h: 90 },
    "2x accessible": { x: 57, y: 85, w: 86, h: 86 },
    "3x accessible": { x: 47, y: 80, w: 106, h: 106 },
    "4x accessible": { x: 57, y: 85, w: 86, h: 86 },
  };

  // (R3-5) the moving cover is the crate's PICTURE: the button's box less its 1 px border on each side. The overlay's
  // 1 px `ink` ring sits outside it, on the button's own border, so neither end of the trip has a step of 1 px.
  it.each([
    [2, "pixel", { x: 56, y: 85, w: 88, h: 88 }],
    [3, "pixel", { x: 46, y: 80, w: 108, h: 108 }],
    [4, "pixel", { x: 56, y: 85, w: 88, h: 88 }],
    [2, "accessible", { x: 58, y: 86, w: 84, h: 84 }],
    [3, "accessible", { x: 48, y: 81, w: 104, h: 104 }],
    [4, "accessible", { x: 58, y: 86, w: 84, h: 84 }],
  ] as const)("is the cover's picture at the measured numbers less 1 px, %sx, %s face", (scale, face, rect) => {
    expect(crateCoverRect(textMetrics(scale, face))).toEqual(rect);
  });

  it("is the cover button's box less 1 px on each side, at every scale and face: the ring is outside it, on the button's border", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const button = BUTTON[`${scale}x ${face}` as keyof typeof BUTTON];
        const picture = crateCoverRect(textMetrics(scale, face));

        expect(picture).toEqual({ x: button.x + 1, y: button.y + 1, w: button.w - 2, h: button.h - 2 });
        // the ring's box, one pixel out on every side, is the button's own border box
        expect({ x: picture.x - 1, y: picture.y - 1, w: picture.w + 2, h: picture.h + 2 }).toEqual(button);
      }
    }
  });

  it("is square, and 2 px less than the side crateLayout gives the cover button", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        const rect = crateCoverRect(m);
        expect(rect.w).toBe(crateLayout(m).cover - 2);
        expect(rect.h).toBe(rect.w);
      }
    }
  });

  it("lies inside the shelf panel's inner box and clear of the key rows", () => {
    const inner = {
      x: panelRects.shelf.x + PANEL_EDGE,
      y: panelRects.shelf.y + PANEL_EDGE,
      w: PANEL_INNER_WIDTH,
      h: panelRects.shelf.h - 2 * PANEL_EDGE,
    };
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);
        const r = crateCoverRect(m);
        expect(r.x).toBeGreaterThanOrEqual(inner.x);
        expect(r.x + r.w).toBeLessThanOrEqual(inner.x + inner.w);
        // the announce line and its gap sit above the cover button, whose border is the pixel above the picture
        expect(r.y).toBe(inner.y + m.line + m.gap + 1);
        // the two key rows and the status line, each after a gap, sit under it and end inside the panel
        const below = m.gap + m.key + m.gap + m.key + m.gap + m.line;
        expect(r.y + r.h + 1 + below).toBeLessThanOrEqual(inner.y + inner.h);
      }
    }
  });

  it("is centred on the panel's inner width", () => {
    const centre = panelRects.shelf.x + PANEL_EDGE + PANEL_INNER_WIDTH / 2;
    for (const scale of SCALES) {
      for (const face of FACES) {
        const r = crateCoverRect(textMetrics(scale, face));
        expect(r.x + r.w / 2).toBe(centre);
      }
    }
  });

  it("is made of whole art pixels at every scale and face, 1x to 4x", () => {
    for (const scale of [1, 2, 3, 4]) {
      for (const face of FACES) {
        const r = crateCoverRect(textMetrics(scale, face));
        for (const n of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(n)).toBe(true);
      }
    }
  });

  it("follows the metrics: the accessible face moves it as it moves the cover", () => {
    const pixel = crateCoverRect(textMetrics(3, "pixel"));
    const accessible = crateCoverRect(textMetrics(3, "accessible"));

    expect(accessible).not.toEqual(pixel);
    expect(accessible.w).toBeLessThan(pixel.w);
    expect(accessible.y).toBeGreaterThan(pixel.y);
    expect(crateCoverRect(textMetrics(2, "pixel"))).not.toEqual(pixel);
  });

  it("is pure: the same metrics give the same rect, and it owns no state", () => {
    const m = textMetrics(3, "pixel");

    expect(crateCoverRect(m)).toEqual(crateCoverRect(m));
    expect(crateCoverRect(m)).not.toBe(crateCoverRect(m));
    expect(crateCoverRect.length).toBe(1);
  });
});
