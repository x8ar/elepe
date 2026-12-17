// @vitest-environment node
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import { spindleDiameter } from "../../../../scripts/art/sheets/label-ring.mjs";
import recordSize, {
  DISC_SIZES as GENERATOR_SIZES,
  RECORD_SIZE_FRAMES,
  labelSize as generatorLabelSize,
} from "../../../../scripts/art/sheets/record-size.mjs";
import ringsSize, {
  RINGS_SIZE_FIRST,
  RINGS_SIZE_LAST,
  ringsSizeFrame as generatorRingsFrame,
} from "../../../../scripts/art/sheets/rings-size.mjs";
import manifest from "../../../assets/sprites/manifest.json";
import { bayCover, layers } from "../scene/layout";
import {
  DISC_SIZES,
  RECORD_SIZE,
  cellOffset,
  discBox,
  discSizeFrame,
  holeSize,
  labelSize,
  ringSizeFrame,
  ringsSizeFrame,
} from "./recordSizes";

const CELL = layers.record.w;

/** The built `record-size` sprite: what the browser draws, twenty-four cells of 125 x 125 side by side. */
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

describe("the size table equals the generator's (5.69e, widened to twelve sizes by 5.72b)", () => {
  it("has the generator's twelve sizes, in the generator's order", () => {
    expect([...DISC_SIZES]).toEqual(GENERATOR_SIZES);
    expect([...DISC_SIZES]).toEqual([82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123]);
  });

  it("the first size is the bay cover's width and the record is the last step, not in the table", () => {
    expect(DISC_SIZES[0]).toBe(bayCover.w);
    expect(RECORD_SIZE).toBe(layers.record.w);
    expect(DISC_SIZES).not.toContain(RECORD_SIZE);
  });

  it("gives the label of each size the generator's, 39 for the record, and they never shrink", () => {
    for (const size of DISC_SIZES) expect(labelSize(size), `size ${size}`).toBe(generatorLabelSize(size));
    expect(DISC_SIZES.map(labelSize)).toEqual([26, 26, 27, 29, 29, 31, 32, 34, 34, 36, 38, 39]);
    expect(labelSize(RECORD_SIZE)).toBe(layers.label.w);
    expect(labelSize(RECORD_SIZE)).toBe(generatorLabelSize(RECORD_SIZE));
    const labels = [...DISC_SIZES, RECORD_SIZE].map(labelSize);
    expect(labels).toEqual([...labels].sort((a, b) => a - b));
  });

  it("gives the hole of the spindle at each size: 4 at 82 and 84, 3 at 87 to 99, 4 at 104 to 120, 5 at 123 and 125", () => {
    expect(DISC_SIZES.map(holeSize)).toEqual([4, 4, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5]);
    expect(holeSize(RECORD_SIZE)).toBe(5);
    // The generator's own rule: the spindle's share of the label, in the label's parity.
    for (const size of [...DISC_SIZES, RECORD_SIZE]) expect(holeSize(size), `size ${size}`).toBe(spindleDiameter(generatorLabelSize(size)));
    // A hole and the ring round it share one middle: the same parity.
    for (const size of [...DISC_SIZES, RECORD_SIZE]) expect(holeSize(size) % 2, `size ${size}`).toBe(labelSize(size) % 2);
  });

  it("puts the discs in frames 0 to 11 and the rings in frames 12 to 23, as the generator lays them out", () => {
    expect(DISC_SIZES.map(discSizeFrame)).toEqual(DISC_SIZES.map((_, k) => RECORD_SIZE_FRAMES.disc + k));
    expect(DISC_SIZES.map(ringSizeFrame)).toEqual(DISC_SIZES.map((_, k) => RECORD_SIZE_FRAMES.ring + k));
    expect(DISC_SIZES.map(discSizeFrame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(DISC_SIZES.map(ringSizeFrame)).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
  });

  it("names every frame of the built sheet once, and the sheet has the generator's frame count", () => {
    const named = [...DISC_SIZES.map(discSizeFrame), ...DISC_SIZES.map(ringSizeFrame)] as number[];
    expect(new Set(named).size).toBe(named.length);
    expect(named.length).toBe(24);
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

describe("a size outside the twelve has no frame (5.69e, 5.72b)", () => {
  it("is null for the record, which is the `record` sprite and not a `record-size` frame", () => {
    expect(discSizeFrame(RECORD_SIZE)).toBeNull();
    expect(ringSizeFrame(RECORD_SIZE)).toBeNull();
  });

  it.each([0, 1, 39, 81, 83, 85, 86, 93, 114, 122, 124, 126, 250, -82, 82.5, Number.NaN])("is null for %s", (size) => {
    expect(discSizeFrame(size)).toBeNull();
    expect(ringSizeFrame(size)).toBeNull();
  });
});

describe("the frame of a flight ring in the `rings-size` sheet (5.72b)", () => {
  it("is the diameter less 34, the generator's rule, for every diameter the sheet draws", () => {
    expect(RINGS_SIZE_FIRST).toBe(34);
    expect(RINGS_SIZE_LAST).toBe(115);
    for (let diameter = RINGS_SIZE_FIRST; diameter <= RINGS_SIZE_LAST; diameter++) {
      expect(ringsSizeFrame(diameter), `diameter ${diameter}`).toBe(generatorRingsFrame(diameter));
      expect(ringsSizeFrame(diameter)).toBe(diameter - 34);
    }
    expect(ringsSizeFrame(34)).toBe(0);
    expect(ringsSizeFrame(115)).toBe(81);
    expect((ringsSizeFrame(115) as number) + 1).toBe(ringsSize.count);
    expect(manifest.sheets["rings-size"].count).toBe(82);
  });

  it("is null for a diameter the sheet has no circle for", () => {
    for (const diameter of [0, 33, 116, 125, 34.5, -1, Number.NaN]) expect(ringsSizeFrame(diameter), `diameter ${diameter}`).toBeNull();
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
    // A ring and the disc it belongs to have the parity of the same size, so they share one middle.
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

  it("is the record's rect for the record at its seat, and the boxes the round 3 table gives elsewhere", () => {
    expect(discBox(RECORD_SIZE, seat)).toEqual(layers.record);
    // R3-4: the boxes of ticks 1, 2, 7 and 12 of the growth, from the table's middles (59.41, 248.29), (57.35, 243.49),
    // (63.00, 191.25) and (76.56, 139.01).
    expect(discBox(82, { x: 59.41, y: 248.29 })).toEqual({ x: 18, y: 207, w: 82, h: 82 });
    expect(discBox(84, { x: 57.35, y: 243.49 })).toEqual({ x: 15, y: 201, w: 84, h: 84 });
    expect(discBox(104, { x: 63, y: 191.25 })).toEqual({ x: 11, y: 139, w: 104, h: 104 });
    expect(discBox(123, { x: 76.56, y: 139.01 })).toEqual({ x: 15, y: 78, w: 123, h: 123 });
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
