// @vitest-environment node
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import recordSize, {
  DISC_SIZES as GENERATOR_SIZES,
  RECORD_SIZE_FRAMES,
  labelSize as generatorLabelSize,
} from "../../../../scripts/art/sheets/record-size.mjs";
import manifest from "../../../assets/sprites/manifest.json";
import { bayCover, layers } from "../scene/layout";
import { DISC_SIZES, RECORD_SIZE, cellOffset, discBox, discSizeFrame, labelSize, ringSizeFrame } from "./recordSizes";

const CELL = layers.record.w;

/** The built `record-size` sprite: what the browser draws, twelve cells of 125 x 125 side by side. */
const sheet = readPng(fileURLToPath(new URL("../../../assets/sprites/record-size.png", import.meta.url)));

/** The opaque bounding box of a frame of the built sprite, or null for an empty frame. */
function extent(frame: number) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let y = 0; y < sheet.height; y++) {
    for (let x = 0; x < CELL; x++) {
      if (sheet.data[(y * sheet.width + frame * CELL + x) * 4 + 3] === 0) continue;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

describe("the size table equals the generator's (5.69e)", () => {
  it("has the generator's six sizes, in the generator's order", () => {
    expect([...DISC_SIZES]).toEqual(GENERATOR_SIZES);
    expect([...DISC_SIZES]).toEqual([82, 85, 93, 104, 114, 122]);
  });

  it("the first size is the bay cover's width and the record is the sixth step, not in the table", () => {
    expect(DISC_SIZES[0]).toBe(bayCover.w);
    expect(RECORD_SIZE).toBe(layers.record.w);
    expect(DISC_SIZES).not.toContain(RECORD_SIZE);
  });

  it("gives the label of each size the generator's, 39 for the record", () => {
    for (const size of DISC_SIZES) expect(labelSize(size), `size ${size}`).toBe(generatorLabelSize(size));
    expect(DISC_SIZES.map(labelSize)).toEqual([26, 27, 29, 32, 36, 38]);
    expect(labelSize(RECORD_SIZE)).toBe(layers.label.w);
    expect(labelSize(RECORD_SIZE)).toBe(generatorLabelSize(RECORD_SIZE));
  });

  it("puts the discs in frames 0 to 5 and the rings in frames 6 to 11, as the generator lays them out", () => {
    expect(DISC_SIZES.map(discSizeFrame)).toEqual(DISC_SIZES.map((_, k) => RECORD_SIZE_FRAMES.disc + k));
    expect(DISC_SIZES.map(ringSizeFrame)).toEqual(DISC_SIZES.map((_, k) => RECORD_SIZE_FRAMES.ring + k));
    expect(DISC_SIZES.map(discSizeFrame)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(DISC_SIZES.map(ringSizeFrame)).toEqual([6, 7, 8, 9, 10, 11]);
  });

  it("names every frame of the built sheet once, and the sheet has the generator's frame count", () => {
    const named = [...DISC_SIZES.map(discSizeFrame), ...DISC_SIZES.map(ringSizeFrame)] as number[];
    expect(new Set(named).size).toBe(named.length);
    expect(named.length).toBe(manifest.sheets["record-size"].count);
    expect(named.length).toBe(recordSize.count);
    expect(Math.max(...named)).toBe(manifest.sheets["record-size"].count - 1);
    expect(sheet.width).toBe(named.length * CELL);
    expect(manifest.sheets["record-size"].frame).toEqual({ w: CELL, h: CELL });
  });

  it("the generator's cell is the record's rect, so a frame is placed by the record's own corner", () => {
    expect(recordSize.frame(layout)).toEqual({ w: layers.record.w, h: layers.record.h });
    expect(layers.record.w).toBe(layers.record.h);
  });
});

describe("a size outside the six has no frame (5.69e)", () => {
  it("is null for the record, which is the `record` sprite and not a `record-size` frame", () => {
    expect(discSizeFrame(RECORD_SIZE)).toBeNull();
    expect(ringSizeFrame(RECORD_SIZE)).toBeNull();
  });

  it.each([0, 1, 39, 81, 83, 86, 124, 126, 250, -82, 82.5, Number.NaN])("is null for %s", (size) => {
    expect(discSizeFrame(size)).toBeNull();
    expect(ringSizeFrame(size)).toBeNull();
  });
});

describe("the frames are where the table says in the built sprite (5.69e)", () => {
  it.each([...DISC_SIZES])("the disc frame of %i is a disc of that size, centred as the sheet draws it", (size) => {
    const frame = discSizeFrame(size) as number;
    expect(extent(frame)).toEqual({ x: cellOffset(size), y: cellOffset(size), w: size, h: size });
  });

  it.each([...DISC_SIZES])("the ring frame of %i is a ring as wide as that size's label, on the same middle", (size) => {
    const frame = ringSizeFrame(size) as number;
    const n = labelSize(size);
    expect(extent(frame)).toEqual({ x: cellOffset(n), y: cellOffset(n), w: n, h: n });
    // A ring and the disc it belongs to have the parity of the same size, so one middle.
    expect(cellOffset(n) + (n - 1) / 2).toBe(cellOffset(size) + (size - 1) / 2);
  });
});

describe("the disc box (5.69e)", () => {
  const seat = { x: layers.record.x + (CELL - 1) / 2 + 0.5, y: layers.record.y + (CELL - 1) / 2 + 0.5 };

  it("is `size` square, in whole art pixels, on its centre to within half a pixel", () => {
    for (const size of DISC_SIZES) {
      for (const [cx, cy] of [[134.75, 250], [124.5, 250], [83.5, 250], [64.15, 241.3], [77.35, 141.2], [seat.x, seat.y]] as const) {
        const box = discBox(size, { x: cx, y: cy });
        expect([box.w, box.h], `size ${size}`).toEqual([size, size]);
        expect(Number.isInteger(box.x) && Number.isInteger(box.y), `size ${size} at ${cx},${cy}`).toBe(true);
        expect(Math.abs(box.x + size / 2 - cx), `x of size ${size} at ${cx}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(box.y + size / 2 - cy), `y of size ${size} at ${cy}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it("is the record's rect for the record at its seat, and the same box the prototype's plan measured elsewhere", () => {
    expect(discBox(RECORD_SIZE, seat)).toEqual(layers.record);
    // 5.69a: box left and top of the sizes the grow ticks pass through, from the plan's centres.
    expect(discBox(85, { x: 64.15, y: 241.3 })).toEqual({ x: 22, y: 199, w: 85, h: 85 });
    expect(discBox(93, { x: 67.02, y: 219.54 })).toEqual({ x: 21, y: 173, w: 93, h: 93 });
    expect(discBox(104, { x: 70.75, y: 191.25 })).toEqual({ x: 19, y: 139, w: 104, h: 104 });
    expect(discBox(114, { x: 74.48, y: 162.96 })).toEqual({ x: 17, y: 106, w: 114, h: 114 });
    expect(discBox(122, { x: 77.35, y: 141.2 })).toEqual({ x: 16, y: 80, w: 122, h: 122 });
    // The sleeve-size disc on its way out of the bay.
    expect(discBox(82, { x: 134.75, y: 250 })).toEqual({ x: 94, y: 209, w: 82, h: 82 });
    expect(discBox(82, { x: 63, y: 250 })).toEqual({ x: 22, y: 209, w: 82, h: 82 });
  });

  it("sits an even size half a pixel off the cell's middle, as the sheet draws it: the cell's offset is floor((125 - size) / 2)", () => {
    for (const size of DISC_SIZES) {
      expect(cellOffset(size), `size ${size}`).toBe(Math.floor((CELL - size) / 2));
      // Odd sizes land on the cell's middle pixel (62), even sizes on the line between 61 and 62 (61.5).
      expect(cellOffset(size) + (size - 1) / 2).toBe(size % 2 === 1 ? (CELL - 1) / 2 : (CELL - 1) / 2 - 0.5);
    }
    expect(cellOffset(RECORD_SIZE)).toBe(0);
  });

  it("puts the cell of a frame so that the drawn disc lands exactly on the disc's box", () => {
    for (const size of DISC_SIZES) {
      const box = discBox(size, { x: 70.75, y: 191.25 });
      const cell = { x: box.x - cellOffset(size), y: box.y - cellOffset(size) };
      const drawn = extent(discSizeFrame(size) as number) as { x: number; y: number; w: number; h: number };
      expect({ x: cell.x + drawn.x, y: cell.y + drawn.y, w: drawn.w, h: drawn.h }).toEqual(box);
    }
  });
});
