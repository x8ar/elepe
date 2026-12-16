import { PANEL_EDGE, textMetrics, type Face } from "../window/textMetrics";
import { panelRects } from "../turntable/scene/layout";
import { crateCoverRect, crateLayout, KEY_GAP, PANEL_INNER_WIDTH, sleeveCapacity } from "./crateLayout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

/**
 * The table of `design.md` R3-7, as literals: one row per set of metrics. Rects are in art pixels on the device. The face
 * is 229 px high (65 to 294), the cover keeps `146 - 4L`, and the four spaces share what is left, the spare pixels going to
 * the lowest ones.
 */
const TABLE = [
  {
    name: "3x pixel",
    scales: [3],
    face: "pixel",
    button: { x: 45, y: 112, w: 110, h: 110 },
    picture: { x: 46, y: 113, w: 108, h: 108 },
    spaces: [16, 16, 16, 16],
    announceY: 81,
    ledgeY: 222,
    keyRowsY: [243, 264],
  },
  {
    name: "3x accessible",
    scales: [3],
    face: "accessible",
    button: { x: 47, y: 113, w: 106, h: 106 },
    picture: { x: 48, y: 114, w: 104, h: 104 },
    spaces: [16, 16, 16, 17],
    announceY: 81,
    ledgeY: 219,
    keyRowsY: [240, 262],
  },
  {
    name: "2x and 4x pixel",
    scales: [2, 4],
    face: "pixel",
    button: { x: 55, y: 119, w: 90, h: 90 },
    picture: { x: 56, y: 120, w: 88, h: 88 },
    spaces: [17, 17, 17, 18],
    announceY: 82,
    ledgeY: 209,
    keyRowsY: [231, 257],
  },
  {
    name: "2x and 4x accessible",
    scales: [2, 4],
    face: "accessible",
    button: { x: 57, y: 120, w: 86, h: 86 },
    picture: { x: 58, y: 121, w: 84, h: 84 },
    spaces: [17, 17, 18, 18],
    announceY: 82,
    ledgeY: 206,
    keyRowsY: [229, 256],
  },
] as const;

const EVERY_SET = TABLE.flatMap((row) => row.scales.map((scale) => ({ ...row, scale, m: textMetrics(scale, row.face) })));

/** The face of the panel, between its borders: the 229 rows the layout shares out. */
const FACE = { x: panelRects.shelf.x + 1, y: panelRects.shelf.y + 1, w: panelRects.shelf.w - 2, h: panelRects.shelf.h - 2 };

describe("crateLayout", () => {
  it.each([
    [2, "pixel", 90],
    [3, "pixel", 110],
    [4, "pixel", 90],
    [2, "accessible", 86],
    [3, "accessible", 106],
    [4, "accessible", 86],
  ] as const)("C is %s x, %s face: %s art pixels, the cover's own formula 146 - 4L", (scale, face, cover) => {
    const m = textMetrics(scale, face);

    expect(crateLayout(m).cover).toBe(cover);
    expect(cover).toBe(146 - 4 * m.line);
  });

  it.each(EVERY_SET)("every rect is the row of the table of R3-7 at $name ($scale x)", (row) => {
    const layout = crateLayout(row.m);

    expect(layout.button).toEqual(row.button);
    expect(layout.picture).toEqual(row.picture);
    expect(layout.spaces).toEqual(row.spaces);
    expect(layout.announceY).toBe(row.announceY);
    expect(layout.ledge.y).toBe(row.ledgeY);
    expect(layout.keyRowsY).toEqual(row.keyRowsY);
  });

  it.each(EVERY_SET)("the spaces differ by at most 1 art px, the spare ones go to the lowest, and the keys' gap is smaller than each ($name, $scale x)", ({ m }) => {
    const { spaces } = crateLayout(m);
    const [first, last] = [spaces[0], spaces[3]];

    expect(Math.max(...spaces) - Math.min(...spaces)).toBeLessThanOrEqual(1);
    // never a bigger space above a smaller one: the extras are at the bottom
    expect([...spaces]).toEqual([...spaces].sort((a, b) => a - b));
    expect(last).toBeGreaterThanOrEqual(first);
    // the gap between the two key boxes (8; 6 px of it visible between their outlines) is the smallest gap on the face
    expect(KEY_GAP).toBeLessThan(Math.min(...spaces));
    // 229 less the announce line, the sleeves behind (6), the cover, the ledge (4) and both key rows with their outlines
    expect(spaces.reduce((a, b) => a + b, 0)).toBe(229 - m.line - (6 + crateLayout(m).cover + 4) - (2 * m.key + KEY_GAP + 2));
  });

  it.each(EVERY_SET)("the rows run in order down the face and the rects are whole art pixels inside it ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);
    const rects = [layout.button, layout.picture, layout.ledge, ...layout.behind];
    const lines = [
      { y: layout.announceY, h: m.line },
      { y: layout.keyRowsY[0], h: m.key },
      { y: layout.keyRowsY[1], h: m.key },
      { y: layout.statusY, h: m.line },
    ];

    for (const n of [...rects.flatMap((r) => [r.x, r.y, r.w, r.h]), ...lines.flatMap((l) => [l.y, l.h]), ...layout.spaces]) {
      expect(Number.isInteger(n)).toBe(true);
    }
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(FACE.x);
      expect(r.y).toBeGreaterThanOrEqual(FACE.y);
      expect(r.x + r.w).toBeLessThanOrEqual(FACE.x + FACE.w);
      expect(r.y + r.h).toBeLessThanOrEqual(FACE.y + FACE.h);
    }
    for (const l of lines) {
      expect(l.y).toBeGreaterThanOrEqual(FACE.y);
      expect(l.y + l.h).toBeLessThanOrEqual(FACE.y + FACE.h);
    }
    // announce, then the sleeves behind and the cover, the ledge, the two key rows and the status line
    expect(layout.announceY + m.line).toBeLessThan(layout.behind[1]!.y);
    expect(layout.ledge.y).toBe(layout.button.y + layout.button.h);
    expect(layout.ledge.y + layout.ledge.h).toBeLessThan(layout.keyRowsY[0]);
    expect(layout.keyRowsY[0] + m.key).toBeLessThan(layout.keyRowsY[1]);
    // the keys' outer outline (1 px) lies under the second row, and the status line under that, in the lowest space
    expect(layout.keyRowsY[1] + m.key + 1).toBeLessThanOrEqual(layout.statusY);
    expect(layout.statusY + m.line).toBeLessThanOrEqual(FACE.y + FACE.h);
  });

  it.each(EVERY_SET)("the status line is centred in the lowest space and the space holds it ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);
    const top = layout.keyRowsY[1] + m.key + 1;
    const space = layout.spaces[3];
    const above = layout.statusY - top;
    const below = space - above - m.line;

    expect(space).toBeGreaterThanOrEqual(m.line);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
    expect(above).toBeLessThanOrEqual(below);
  });

  it.each(EVERY_SET)("the sleeves behind are 3 and 6 px up and in on each side, and the ledge is 10 px wider on each side and 4 high ($name, $scale x)", ({ m }) => {
    const { button, behind, ledge } = crateLayout(m);

    expect(behind).toHaveLength(2);
    expect(behind[0]).toEqual({ x: button.x + 3, y: button.y - 3, w: button.w - 6, h: 8 });
    expect(behind[1]).toEqual({ x: button.x + 6, y: button.y - 6, w: button.w - 12, h: 8 });
    expect(ledge).toEqual({ x: button.x - 10, y: button.y + button.h, w: button.w + 20, h: 4 });
  });

  it("the cover, the flip keys, History and Put on the turntable are fully inside the panel at 2x to 4x, in both faces", () => {
    for (const { m, name } of EVERY_SET) {
      const layout = crateLayout(m);
      // row 1 is the widest: < > History Try again; row 2 is the turntable key
      const widest = Math.max(
        m.width("<") + 6 + m.width(">") + 6 + m.width("History") + 6 + m.width("Try again") + 6 + 3 * m.gap,
        m.width("Put on the turntable") + 6,
      );

      expect(widest, name).toBeLessThanOrEqual(PANEL_INNER_WIDTH);
      expect(layout.button.x, name).toBeGreaterThanOrEqual(FACE.x);
      expect(layout.button.x + layout.button.w, name).toBeLessThanOrEqual(FACE.x + FACE.w);
      expect(layout.keyRowsY[1] + m.key + 1, name).toBeLessThanOrEqual(FACE.y + FACE.h);
    }
  });

  it("is pure and reads no DOM: the same metrics give the same layout, and a new object each time", () => {
    const m = textMetrics(3, "pixel");

    expect(crateLayout(m)).toEqual(crateLayout(m));
    expect(crateLayout(m)).not.toBe(crateLayout(m));
    expect(crateLayout.length).toBe(1);
    expect(sleeveCapacity.length).toBe(1);
  });

  it("is whole art pixels at 1x as well, where the text is large and the cover is small", () => {
    for (const face of FACES) {
      const layout = crateLayout(textMetrics(1, face));

      for (const n of [layout.announceY, layout.statusY, ...layout.keyRowsY, ...layout.spaces, ...Object.values(layout.button)]) {
        expect(Number.isInteger(n)).toBe(true);
      }
    }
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
  // (R3-5, R3-7) the moving cover is the crate's PICTURE: the cover button's box less its 1 px border on each side, which is
  // the picture column of the table. The overlay's 1 px `ink` ring sits outside it, on the button's own border.
  it.each(EVERY_SET)("is the picture column of the table of R3-7 at $name ($scale x)", (row) => {
    expect(crateCoverRect(row.m)).toEqual(row.picture);
  });

  it("is the cover button's box less 1 px on each side, at every scale and face: the ring is outside it, on the button's border", () => {
    for (const { m } of EVERY_SET) {
      const { button } = crateLayout(m);
      const picture = crateCoverRect(m);

      expect(picture).toEqual({ x: button.x + 1, y: button.y + 1, w: button.w - 2, h: button.h - 2 });
      // the ring's box, one pixel out on every side, is the button's own border box
      expect({ x: picture.x - 1, y: picture.y - 1, w: picture.w + 2, h: picture.h + 2 }).toEqual(button);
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
