import { PANEL_EDGE, textMetrics, type Face } from "../window/textMetrics";
import { panelRects } from "../turntable/scene/layout";
import { crateCoverRect, crateLayout, KEY_GAP, PANEL_INNER_WIDTH, SLEEVE_AIR, sleeveCapacity } from "./crateLayout";

const SCALES = [2, 3, 4];
const FACES: Face[] = ["pixel", "accessible"];

/**
 * The table of `design.md` R3-9 (variant A: two lines), as literals: one row per set of metrics. Rects are in art pixels
 * on the device. The face is 229 px high (65 to 294), the cover keeps `146 - 4L`, the counter and the title with the
 * artists are two lines of L with a gap of 3, the farthest sleeve is 7 px under the second line and the first key row's outline 8 px under the ledge (they read as equal), and the lowest space is
 * the largest. What is left, r, is 37 at every set, so the spaces are 13, 7, 8 and 24 at all six. The rule is in the
 * code; this table is the check of it.
 */
const TABLE = [
  {
    name: "3x pixel",
    scales: [3],
    face: "pixel",
    linesY: [78, 90],
    button: { x: 45, y: 112, w: 110, h: 110 },
    picture: { x: 46, y: 113, w: 108, h: 108 },
    spaces: [13, 7, 8, 24],
    ledgeY: 222,
    keyRowsY: [235, 256],
    statusY: 277,
  },
  {
    name: "3x accessible",
    scales: [3],
    face: "accessible",
    linesY: [78, 91],
    button: { x: 47, y: 114, w: 106, h: 106 },
    picture: { x: 48, y: 115, w: 104, h: 104 },
    spaces: [13, 7, 8, 24],
    ledgeY: 220,
    keyRowsY: [233, 255],
    statusY: 277,
  },
  {
    name: "2x and 4x pixel",
    scales: [2, 4],
    face: "pixel",
    linesY: [78, 95],
    button: { x: 55, y: 122, w: 90, h: 90 },
    picture: { x: 56, y: 123, w: 88, h: 88 },
    spaces: [13, 7, 8, 24],
    ledgeY: 212,
    keyRowsY: [225, 251],
    statusY: 275,
  },
  {
    name: "2x and 4x accessible",
    scales: [2, 4],
    face: "accessible",
    linesY: [78, 96],
    button: { x: 57, y: 124, w: 86, h: 86 },
    picture: { x: 58, y: 125, w: 84, h: 84 },
    spaces: [13, 7, 8, 24],
    ledgeY: 210,
    keyRowsY: [223, 250],
    statusY: 274,
  },
] as const;

/** The box gap of the keys of a row (R3-9): 2 px of panel show between their outlines, which were touching at a gap of 2. */
const KEY_ROW_GAP = 4;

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

  it.each(EVERY_SET)("every rect is the row of the table of R3-9 at $name ($scale x)", (row) => {
    const layout = crateLayout(row.m);

    expect(layout.linesY).toEqual(row.linesY);
    expect(layout.button).toEqual(row.button);
    expect(layout.picture).toEqual(row.picture);
    expect(layout.spaces).toEqual(row.spaces);
    expect(layout.ledge.y).toBe(row.ledgeY);
    expect(layout.keyRowsY).toEqual(row.keyRowsY);
    expect(layout.statusY).toBe(row.statusY);
  });

  it.each(EVERY_SET)("the counter and the title with the artists are two lines of L with a gap of 3 ($name, $scale x)", ({ m }) => {
    const { linesY } = crateLayout(m);

    expect(linesY).toHaveLength(2);
    expect(linesY[1] - (linesY[0] + m.line)).toBe(3);
  });

  it.each(EVERY_SET)("the spaces are 13, 7, 8 and 24 at every set: what is left is 37, the same at all six ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);
    const left = 229 - 2 * m.line - 3 - (6 + layout.cover + 4) - (2 * m.key + KEY_GAP + 2) - 7 - 8;

    expect(left).toBe(37);
    expect(layout.spaces).toEqual([13, 7, 8, 24]);
  });

  it.each(EVERY_SET)("the first key row's outline is 8 px under the ledge, and the spaces add up to the face ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);

    // 1 px of the key's own outline lies above its box
    expect(layout.keyRowsY[0] - 1 - (layout.ledge.y + layout.ledge.h)).toBe(8);
    expect(layout.spaces[2]).toBe(8);
    // the rows are the two lines (L each, with their gap of 3), the sleeves behind (6), the cover, the ledge (4)
    // and both key rows with their outlines (an 8 gap between the boxes)
    const lines = 2 * m.line + 3;
    const cover = 6 + layout.cover + 4;
    const keys = 2 * m.key + KEY_GAP + 2;
    expect(layout.spaces.reduce((a, b) => a + b, 0) + lines + cover + keys).toBe(229);
  });

  it.each(EVERY_SET)("the cover group sits 7 px under the lines and 8 over the keys, and the lowest space is the largest and at least L + 3 ($name, $scale x)", ({ m }) => {
    const [top, overCover, underLedge, lowest] = crateLayout(m).spaces;

    expect(lowest).toBeGreaterThanOrEqual(m.line + 3);
    expect(lowest).toBeGreaterThanOrEqual(Math.max(...crateLayout(m).spaces));
    expect(top).toBe(13);
    // a letter ends a pixel or two over the bottom of its line, so 7 over the sleeves reads as the 8 under the ledge
    expect([overCover, underLedge]).toEqual([7, 8]);
  });

  it.each(EVERY_SET)("the rows run in order down the face and the rects are whole art pixels inside it ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);
    const rects = [layout.button, layout.picture, layout.ledge, ...layout.behind];
    const lines = [
      ...layout.linesY.map((y) => ({ y, h: m.line })),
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
    // the counter and the title with the artists, then the sleeves behind and the cover, the ledge, the two key rows and the status line
    expect(layout.linesY[0] + m.line).toBeLessThan(layout.linesY[1]);
    expect(layout.linesY[1] + m.line).toBeLessThan(layout.behind[1]!.y);
    expect(layout.ledge.y).toBe(layout.button.y + layout.button.h);
    expect(layout.ledge.y + layout.ledge.h).toBeLessThan(layout.keyRowsY[0]);
    expect(layout.keyRowsY[0] + m.key).toBeLessThan(layout.keyRowsY[1]);
    // the keys' outer outline (1 px) lies under the second row, and the status line under that, in the lowest space
    expect(layout.keyRowsY[1] + m.key + 1).toBeLessThanOrEqual(layout.statusY);
    expect(layout.statusY + m.line).toBeLessThanOrEqual(FACE.y + FACE.h);
  });

  it.each(EVERY_SET)("the status line fits in the lowest space with at least 1 px over and under it, centred ($name, $scale x)", ({ m }) => {
    const layout = crateLayout(m);
    const top = layout.keyRowsY[1] + m.key + 1;
    const above = layout.statusY - top;
    const below = layout.spaces[3] - above - m.line;

    expect(layout.spaces[3]).toBeGreaterThanOrEqual(m.line + 2);
    expect(above).toBeGreaterThanOrEqual(1);
    expect(below).toBeGreaterThanOrEqual(1);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
    expect(above).toBeLessThanOrEqual(below);
    // and the space ends on the face's last row
    expect(top + layout.spaces[3]).toBe(FACE.y + FACE.h);
  });

  it.each(EVERY_SET)("the sleeves behind are 3 and 6 px up and in on each side, and the ledge is 10 px wider on each side and 4 high ($name, $scale x)", ({ m }) => {
    const { button, behind, ledge } = crateLayout(m);

    expect(behind).toHaveLength(2);
    expect(behind[0]).toEqual({ x: button.x + 3, y: button.y - 3, w: button.w - 6, h: 8 });
    expect(behind[1]).toEqual({ x: button.x + 6, y: button.y - 6, w: button.w - 12, h: 8 });
    expect(ledge).toEqual({ x: button.x - 10, y: button.y + button.h, w: button.w + 20, h: 4 });
  });

  it("the first key row with Try again fits the 172 px at the six sets with the new gap of 4, and the cover and the keys are inside the panel", () => {
    for (const { m, name } of EVERY_SET) {
      const layout = crateLayout(m);
      // row 1 is the widest: < > History Try again; row 2 is the turntable key
      const widest = Math.max(
        m.width("<") + 6 + m.width(">") + 6 + m.width("History") + 6 + m.width("Try again") + 6 + 3 * KEY_ROW_GAP,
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

      for (const n of [...layout.linesY, layout.statusY, ...layout.keyRowsY, ...layout.spaces, ...Object.values(layout.button)]) {
        expect(Number.isInteger(n)).toBe(true);
      }
    }
  });
});

describe("sleeveCapacity", () => {
  it("is what is left of the panel for the sides and tracks under the title, artists, pager row and one key row, with the air under the page (R5-4)", () => {
    const m = textMetrics(2, "pixel");

    // 223 (R3-7) less the title and the artists (14 each), the pager row and the one key row (18 each), the four gaps
    // (title to artists, artists to pager, the page to its pager row, pager to keys: 2 each) and the two air rows of
    // R5-2 (the pager row to the key row, and the key row to the bottom: 2 each).
    // 223 - 28 - 36 - 8 - 4 = 147; it was 131 with a second key row and a fifth gap and no air.
    expect(sleeveCapacity(m)).toBe(223 - 2 * 14 - 2 * 18 - 4 * 2 - 2 * 2);
    expect(sleeveCapacity(m)).toBe(147);
    expect(SLEEVE_AIR).toBe(2);
  });

  it("is 203 - 4L at every scale and face: the panel less two lines, two keys, four gaps and two air rows", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const m = textMetrics(scale, face);

        expect(sleeveCapacity(m), `${scale}x ${face}`).toBe(203 - 4 * m.line);
      }
    }
  });
});

describe("crateCoverRect", () => {
  // (R3-5, R3-7) the moving cover is the crate's PICTURE: the cover button's box less its 1 px border on each side, which is
  // the picture column of the table. The overlay's 1 px `ink` ring sits outside it, on the button's own border.
  it.each(EVERY_SET)("is the picture column of the table of R3-9 at $name ($scale x)", (row) => {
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
