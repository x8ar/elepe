import { ART_SIZE, bayCover, layers, type Rect } from "../scene/layout";
import { DISC_SIZES, RECORD_SIZE, discSizeFrame } from "./recordSizes";
import {
  CHANGE_DISC_TICKS,
  COVER_TICKS,
  DIM_TICKS,
  GROW_TICKS,
  HOLD_TICKS,
  LAND_TICKS,
  LOAD_TICKS,
  OUT_TICKS,
  SHELF_SHOWN_FROM,
  changeDiscTrip,
  ejectTrip,
  loadTrip,
  type Trip,
} from "./trip";

/**
 * The cover's rect at the crate (`crateCoverRect`, the picture column of the table of R3-9 since 5.70j): 3x in the pixel
 * face, then 2x and 4x pixel, 3x accessible and 2x and 4x accessible. The trip takes the origin as given: it never reads
 * the shelf.
 */
const ORIGIN: Rect = { x: 46, y: 113, w: 108, h: 108 };
const ORIGINS: Rect[] = [
  ORIGIN,
  { x: 56, y: 123, w: 88, h: 88 },
  { x: 48, y: 115, w: 104, h: 104 },
  { x: 58, y: 125, w: 84, h: 84 },
];

const record = layers.record;
/** The record's middle, where the grow ends (78.5, 132.5), and the sleeve-size disc's middle in the bay (145, 250). */
const seat = { x: record.x + record.w / 2, y: record.y + record.h / 2 };
const bayMiddle = { x: bayCover.x + bayCover.w / 2, y: bayCover.y + bayCover.h / 2 };

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** The index of the first tick of each step of a load, from the counts (a floor each). */
const AT = {
  cover: DIM_TICKS,
  hold: DIM_TICKS + COVER_TICKS,
  out: DIM_TICKS + COVER_TICKS + HOLD_TICKS,
  grow: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS,
  land: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS,
  dimOut: DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS,
};
/**
 * The 14 grow ticks of R3-4 (design.md, "G3 round 3 amendments", "Art"), tick by tick: the size and the box's left and
 * top. The table is the contract: the generator's twelve sizes, then the record twice (tick 13 is already 125 but one
 * pixel up and left of its seat, tick 14 lands on it).
 */
const GROW_TABLE: readonly [number, number, number][] = [
  [82, 18, 207],
  [84, 15, 201],
  [87, 13, 193],
  [91, 12, 181],
  [95, 11, 168],
  [99, 11, 154],
  [104, 11, 139],
  [108, 12, 125],
  [112, 13, 111],
  [116, 14, 98],
  [120, 14, 86],
  [123, 15, 78],
  [125, 15, 72],
  [125, 16, 70],
];
/** The dither levels (of 16) of the six dim-in ticks and the six dim-out ticks, and the shelf's cells drawn on the dim-in ticks (R3-3). */
const DIM_IN = [1, 3, 4, 5, 7, 8];
const DIM_OUT = [7, 5, 4, 3, 1, 0];
const SHELF_IN = [13, 11, 8, 5, 3, 0];
/** A cover as a tick draws it: its box and nothing else (R5-8: no ring, on any tick). */
const covering = (box: Rect) => ({ ...box });
const slice = (trip: Trip[], from: number, count: number) => trip.slice(from, from + count);
const equal = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const right = (box: Rect) => box.x + box.w;

describe("the counts of a trip, the floors of the prototype's plan (5.69a)", () => {
  it("are the measured plan: dim 6, cover 8, hold 3, out 8, grow 14, landing 2 (R3-3: six dim levels; R3-4: one smooth line of 14 grow ticks)", () => {
    expect([DIM_TICKS, COVER_TICKS, HOLD_TICKS, OUT_TICKS, GROW_TICKS, LAND_TICKS]).toEqual([6, 8, 3, 8, 14, 2]);
    // The twelve sizes of the sheet, then the record itself on the last two ticks.
    expect(GROW_TICKS).toBe(DISC_SIZES.length + 2);
  });

  it("add up to the 47 ticks of a load and the 60 of a disc change", () => {
    expect(LOAD_TICKS).toBe(47);
    expect(LOAD_TICKS).toBe(DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS + DIM_TICKS);
    expect(CHANGE_DISC_TICKS).toBe(60);
    expect(CHANGE_DISC_TICKS).toBe(2 * (DIM_TICKS + LAND_TICKS + GROW_TICKS + OUT_TICKS));
  });
});

describe("a load (R2-D2)", () => {
  const load = loadTrip(ORIGIN);

  it("is 47 ticks: dim in 6, cover 8, hold 3, out 8, grow 14, landing 2 and dim out 6, in that order", () => {
    expect(load).toHaveLength(47);
    const steps = [
      ["dim in", slice(load, 0, DIM_TICKS), (t: Trip) => t.disc === null && equal(t.cover as Rect, ORIGIN)],
      ["cover", slice(load, AT.cover, COVER_TICKS), (t: Trip) => t.disc === null && t.cover !== null],
      ["hold", slice(load, AT.hold, HOLD_TICKS), (t: Trip) => t.disc === null && equal(t.cover as Rect, bayCover)],
      ["out", slice(load, AT.out, OUT_TICKS), (t: Trip) => t.disc?.size === 82 && t.disc.above === false],
      ["grow", slice(load, AT.grow, GROW_TICKS), (t: Trip) => t.disc?.shadow === 1 && t.disc.above],
      ["landing", slice(load, AT.land, LAND_TICKS), (t: Trip) => t.disc?.size === RECORD_SIZE && t.disc.shadow <= 1],
      ["dim out", slice(load, AT.dimOut, DIM_TICKS), (t: Trip) => t.disc?.size === RECORD_SIZE && t.disc.shadow === 0 && equal(t.cover as Rect, bayCover)],
    ] as const;
    expect(steps.map(([, ticks]) => ticks.length)).toEqual([6, 8, 3, 8, 14, 2, 6]);
    for (const [name, ticks, holds] of steps) for (const tick of ticks) expect(holds(tick), name).toBe(true);
  });

  it("(R3-3) the dither is the table: levels 1, 3, 4, 5, 7 and 8 of 16 on ticks 1 to 6, 8 through tick 41, then 7, 5, 4, 3, 1 and 0 on ticks 42 to 47", () => {
    expect(load.map((t) => t.dim)).toEqual([...DIM_IN, ...Array(41 - 6).fill(8), ...DIM_OUT]);
    expect(load.slice(0, 6).map((t) => t.dim)).toEqual([1, 3, 4, 5, 7, 8]);
    expect(load.slice(41).map((t) => t.dim)).toEqual([7, 5, 4, 3, 1, 0]);
    // Whole numbers of sixteenths, 0 to 16, never a fraction.
    for (const tick of load) expect([Number.isInteger(tick.dim), tick.dim >= 0, tick.dim <= 16]).toEqual([true, true, true]);
  });

  it("(R3-3) the shelf is 13, 11, 8, 5, 3 and 0 on ticks 1 to 6 and 0 on every other tick: it is gone when the cover starts to travel", () => {
    expect(load.map((t) => t.shelf)).toEqual([...SHELF_IN, ...Array(LOAD_TICKS - 6).fill(0)]);
  });

  it("(R5-9) the panel is drawn (shelf from 11) on the first two dim-in ticks, under the lines, and on no other tick: in an eject on the last two", () => {
    expect(SHELF_SHOWN_FROM).toBe(11);
    expect(load.map((t) => t.shelf >= SHELF_SHOWN_FROM)).toEqual([true, true, ...Array(LOAD_TICKS - 2).fill(false)]);
    // Those two ticks have the dim on (level 1, then 3): the panel is under the lines, never under no dim.
    expect(load.slice(0, 2).map((t) => t.dim)).toEqual([1, 3]);
    const eject = ejectTrip(ORIGIN);
    expect(eject.map((t) => t.shelf >= SHELF_SHOWN_FROM)).toEqual([...Array(LOAD_TICKS - 2).fill(false), true, true]);
    expect(eject.slice(-2).map((t) => t.dim)).toEqual([3, 1]);
    expect(changeDiscTrip().some((t) => t.shelf >= SHELF_SHOWN_FROM)).toBe(false);
  });

  it("(R5-8) the cover's box is constant on ticks 1 to 6 and carries no ring on any tick: it is a bare box, as the crate's cover and the bay's are", () => {
    for (const tick of slice(load, 0, 6)) expect(tick.cover).toEqual(covering(ORIGIN));
    for (const tick of slice(load, 41, 6)) expect(tick.cover).toEqual(covering(bayCover));
    for (const trip of [load, ejectTrip(ORIGIN), changeDiscTrip()]) {
      for (const tick of trip) {
        if (tick.cover !== null) expect(Object.keys(tick.cover).sort()).toEqual(["h", "w", "x", "y"]);
      }
    }
    // The trip draws a cover on every tick: the last one is the bay's own, which the scene takes over from it.
    expect(load.filter((t) => t.cover === null)).toHaveLength(0);
  });

  it("the cover is on the origin on the dim-in ticks, reaches the bay on the 8th cover tick and stays on it through the hold", () => {
    for (const tick of slice(load, 0, DIM_TICKS)) expect(tick.cover).toEqual(covering(ORIGIN));
    expect(load[AT.hold - 1]?.cover).toEqual(covering(bayCover));
    for (const tick of slice(load, AT.hold, HOLD_TICKS)) expect(tick.cover).toEqual(covering(bayCover));
    // and on it still while the disc comes out, grows and lands: it moves only back to the origin, on an eject
    for (const tick of slice(load, AT.out, AT.dimOut - AT.out)) expect(tick.cover).toEqual(covering(bayCover));
  });

  it("(b) puts the cover and the disc on whole art pixels on every tick, each square", () => {
    for (const origin of ORIGINS) {
      for (const tick of loadTrip(origin)) {
        for (const box of [tick.cover, tick.disc?.box ?? null]) {
          if (box === null) continue;
          for (const value of [box.x, box.y, box.w, box.h]) expect(Number.isInteger(value), JSON.stringify(box)).toBe(true);
          expect(box.w).toBe(box.h);
        }
      }
    }
  });

  it("the cover's path never overshoots: x, y and side are monotone from the origin to the bay", () => {
    for (const origin of ORIGINS) {
      const path = [origin, ...slice(loadTrip(origin), AT.cover, COVER_TICKS).map((t) => t.cover as Rect)];
      for (const key of ["x", "y", "w"] as const) {
        const direction = Math.sign(bayCover[key] - origin[key]);
        expect(direction, `the cover moves in ${key}`).not.toBe(0);
        path.slice(1).forEach((box, k) => {
          const before = (path[k] as Rect)[key];
          expect(Math.sign(box[key] - before), `${key} at step ${k + 1}`).not.toBe(-direction);
          expect((box[key] - origin[key]) * direction).toBeLessThanOrEqual((bayCover[key] - origin[key]) * direction);
        });
      }
    }
  });

  it("the cover follows the smoothstep of i over 8 on x, y and side, rounded to whole pixels", () => {
    const covers = slice(load, AT.cover, COVER_TICKS).map((t) => t.cover as Rect);
    covers.forEach((box, k) => {
      const t = smoothstep((k + 1) / COVER_TICKS);
      expect(box.x).toBe(Math.round(ORIGIN.x + (bayCover.x - ORIGIN.x) * t));
      expect(box.y).toBe(Math.round(ORIGIN.y + (bayCover.y - ORIGIN.y) * t));
      expect(box.w).toBe(Math.round(ORIGIN.w + (bayCover.w - ORIGIN.w) * t));
    });
    expect(covers[COVER_TICKS - 1]).toMatchObject(bayCover);
    // The path is not the prototype's one pixel at a time: it starts from the crate's picture, 108 px at 3x (R3-7), the
    // ring being outside it on the button's border (5.69c, R3-5).
    expect(covers.map((b) => b.w)).toEqual([107, 104, 100, 95, 90, 86, 83, 82]);
  });

  it("has no disc on the dim-in, cover and hold ticks: it is in the sleeve", () => {
    for (const tick of slice(load, 0, AT.out)) expect(tick.disc).toBeNull();
  });

  it("brings the disc out at size 82 through the sleeve's left edge, its right edge under the cover but on the last tick", () => {
    const outs = slice(load, AT.out, OUT_TICKS);
    outs.forEach((tick, k) => {
      const box = (tick.disc as NonNullable<Trip["disc"]>).box;
      expect([box.w, box.h, box.y]).toEqual([82, 82, bayCover.y]);
      if (k < OUT_TICKS - 1) {
        // under the cover: its right edge lies inside the cover's span
        expect(right(box)).toBeGreaterThan(bayCover.x);
        expect(right(box)).toBeLessThanOrEqual(right(bayCover));
      } else {
        expect(right(box)).toBe(bayCover.x);
      }
    });
    // Linear, from the middle of the bay cover less 82 x i / 8, as the plan's box lefts (5.69a).
    expect(outs.map((t) => t.disc?.box.x)).toEqual([94, 84, 73, 63, 53, 43, 32, 22]);
    outs.forEach((tick, k) => {
      const centre = bayMiddle.x - (82 * (k + 1)) / OUT_TICKS;
      expect(Math.abs((tick.disc?.box.x as number) + 41 - centre)).toBeLessThanOrEqual(0.5);
    });
  });

  it("draws the disc behind the cover on the out ticks and above it from the first grow tick", () => {
    for (const tick of slice(load, AT.out, OUT_TICKS)) expect(tick.disc?.above).toBe(false);
    for (const tick of slice(load, AT.grow, GROW_TICKS + LAND_TICKS)) expect(tick.disc?.above).toBe(true);
  });

  it("(R3-4) grows through the 14 boxes of the table, tick by tick: the twelve sizes, then the record twice", () => {
    const grows = slice(load, AT.grow, GROW_TICKS);
    expect(grows).toHaveLength(14);
    expect(grows.map((t) => [t.disc?.size, t.disc?.box.x, t.disc?.box.y])).toEqual(GROW_TABLE);
    expect(grows.map((t) => t.disc?.size)).toEqual([...DISC_SIZES, RECORD_SIZE, RECORD_SIZE]);
    // Every box is the disc's size square, in whole art pixels (the table's "x, y" is the box's left and top).
    for (const tick of grows) expect([tick.disc?.box.w, tick.disc?.box.h]).toEqual([tick.disc?.size, tick.disc?.size]);
    // The 14th box is the record's rect, the 13th is not: the 125 disc is one pixel up and left of its seat on tick 13.
    expect(grows[GROW_TICKS - 1]?.disc?.box).toEqual(layers.record);
    expect(grows[GROW_TICKS - 2]?.disc?.box).not.toEqual(layers.record);
    expect(grows[GROW_TICKS - 2]?.disc?.box).toEqual({ x: 15, y: 72, w: 125, h: 125 });
  });

  it("(R3-4) is the formula: t = i / 14, h = smoothstep(t), x = 63 + 15.5 h - 62 (t^3 - 2 t^2 + t), y = 250 - 117.5 h", () => {
    const grows = slice(load, AT.grow, GROW_TICKS);
    grows.forEach((tick, k) => {
      const t = (k + 1) / GROW_TICKS;
      const h = smoothstep(t);
      const middle = { x: 63 + 15.5 * h - 62 * (t ** 3 - 2 * t ** 2 + t), y: 250 - 117.5 * h };
      const box = (tick.disc as NonNullable<Trip["disc"]>).box;
      expect(Math.abs(box.x + box.w / 2 - middle.x), `x at grow ${k + 1}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.y + box.h / 2 - middle.y), `y at grow ${k + 1}`).toBeLessThanOrEqual(0.5);
    });
    // The last tick is the seat: the record's own middle, to the half pixel.
    const last = (grows[GROW_TICKS - 1]?.disc as NonNullable<Trip["disc"]>).box;
    expect([last.x + last.w / 2, last.y + last.h / 2]).toEqual([seat.x, seat.y]);
  });

  it("(R3-4) moves the disc's middle by no more than 13.5 px between two ticks, from the end of the exit to the landing", () => {
    const path = slice(load, AT.out + OUT_TICKS - 1, 1 + GROW_TICKS + LAND_TICKS).map((t) => {
      const box = (t.disc as NonNullable<Trip["disc"]>).box;
      return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    });
    expect(path).toHaveLength(1 + GROW_TICKS + LAND_TICKS);
    const steps = path.slice(1).map((p, k) => Math.hypot(p.x - (path[k] as { x: number }).x, p.y - (path[k] as { y: number }).y));
    for (const step of steps) expect(step).toBeLessThanOrEqual(13.5);
    // ...and the line is a line, not a jitter: the box's left falls to 11 and rises with no step back, its top only falls.
    const boxes = slice(load, AT.grow, GROW_TICKS).map((t) => (t.disc as NonNullable<Trip["disc"]>).box);
    const lefts = boxes.map((box) => box.x);
    const valley = lefts.indexOf(Math.min(...lefts));
    expect(Math.min(...lefts)).toBe(11);
    expect(valley).toBeGreaterThan(0);
    expect(valley).toBeLessThan(GROW_TICKS - 1);
    lefts.forEach((left, k) => {
      if (k === 0) return;
      const before = lefts[k - 1] as number;
      if (k <= valley) expect(left, `left at grow ${k + 1} still falls`).toBeLessThanOrEqual(before);
      else expect(left, `left at grow ${k + 1} rises with no step back`).toBeGreaterThanOrEqual(before);
    });
    boxes.forEach((box, k) => {
      if (k > 0) expect(box.y, `top at grow ${k + 1}`).toBeLessThan((boxes[k - 1] as Rect).y);
    });
  });

  it("(R3-4) never shrinks the disc on a load, and draws only sizes that have a frame (or the record)", () => {
    const sizes = load.flatMap((t) => (t.disc === null ? [] : [t.disc.size]));
    // The exit holds 82 and every later tick is as large as the one before.
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    for (const size of sizes) {
      expect(size === RECORD_SIZE || discSizeFrame(size) !== null, `size ${size} has no frame`).toBe(true);
    }
    // Every one of the twelve sizes is drawn, and the sheet's frames are the ones in the table.
    expect(new Set(sizes)).toEqual(new Set([...DISC_SIZES, RECORD_SIZE]));
  });

  it("has the shadow 0 while the disc comes out, 1 on the 14 grow ticks (R5-10), then 1, then 0", () => {
    expect(slice(load, AT.out, OUT_TICKS).map((t) => t.disc?.shadow)).toEqual(Array(OUT_TICKS).fill(0));
    expect(slice(load, AT.grow, GROW_TICKS).map((t) => t.disc?.shadow)).toEqual(Array(GROW_TICKS).fill(1));
    expect(slice(load, AT.land, LAND_TICKS).map((t) => t.disc?.shadow)).toEqual([1, 0]);
  });

  it("lands on the record's rect, the shadow closing there", () => {
    for (const tick of slice(load, AT.land, LAND_TICKS)) {
      expect(tick.disc?.size).toBe(RECORD_SIZE);
      expect(tick.disc?.box).toEqual(layers.record);
    }
  });

  it("(R3-1) has no rings flag: the rings travel with the disc, so a tick is a dither, a shelf, a cover, a disc and whether it is away", () => {
    for (const tick of [...load, ...ejectTrip(ORIGIN), ...changeDiscTrip()]) {
      expect(Object.keys(tick).sort()).toEqual(["away", "cover", "dim", "disc", "shelf"]);
    }
  });

  it("is away from the platter from the first dim-in tick to the last landing tick, and seated on the six dim-out ticks", () => {
    expect(load.map((t) => t.away)).toEqual([...Array(AT.dimOut).fill(true), ...Array(DIM_TICKS).fill(false)]);
  });

  it("(R3-3) draws the record itself on the six dim-out ticks, on its seat with no shadow: the record is never dithered, so the overlay holds it above the dither to the last tick", () => {
    for (const tick of slice(load, AT.dimOut, DIM_TICKS)) {
      expect(tick.disc).toEqual({ size: RECORD_SIZE, box: layers.record, shadow: 0, above: true });
    }
  });

  it("(c) keeps every box inside the device's art rect and the disc off the top bar", () => {
    const bar = layers.topBar;
    for (const origin of ORIGINS) {
      for (const tick of loadTrip(origin)) {
        for (const box of [tick.cover, tick.disc?.box ?? null]) {
          if (box === null) continue;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(right(box)).toBeLessThanOrEqual(ART_SIZE.width);
          expect(box.y + box.h).toBeLessThanOrEqual(ART_SIZE.height);
        }
        if (tick.disc) {
          expect(tick.disc.box.y).toBeGreaterThanOrEqual(layers.record.y);
          expect(tick.disc.box.y).toBeGreaterThanOrEqual(bar.y + bar.h);
          // The shadow, 1 px below the disc at most (R5-10), stays inside the device too.
          expect(tick.disc.box.y + tick.disc.box.h + tick.disc.shadow).toBeLessThanOrEqual(ART_SIZE.height);
        }
      }
    }
  });

  it("is pure: the same origin gives the same ticks, and a tick is never shared with an earlier result", () => {
    const [a, b] = [loadTrip(ORIGIN), loadTrip({ ...ORIGIN })];
    expect(a).toEqual(b);
    (a[0] as Trip).dim = 0;
    (a[0]?.cover as Rect).x = -1;
    (a[AT.out]?.disc as NonNullable<Trip["disc"]>).box.x = -1;
    expect(loadTrip(ORIGIN)).toEqual(b);
    expect(bayCover).toEqual({ x: 104, y: 209, w: 82, h: 82 });
    expect(ORIGIN).toEqual({ x: 46, y: 113, w: 108, h: 108 });
  });
});

describe("an eject (R2-D3)", () => {
  const load = loadTrip(ORIGIN);
  const eject = ejectTrip(ORIGIN);

  it("is the load's 39 ticks in reverse, tick for tick: dim, cover, disc, shadow and order included", () => {
    expect(eject).toHaveLength(LOAD_TICKS);
    expect(eject).toEqual([...load].reverse());
    for (const origin of ORIGINS) expect(ejectTrip(origin)).toEqual([...loadTrip(origin)].reverse());
  });

  it("(R3-3) dims the seated record first through levels 0, 1, 3, 4, 5 and 7 (the load's dim-out in reverse), the shelf as it was, the disc not yet lifted", () => {
    const first = eject.slice(0, DIM_TICKS);
    expect(first.map((t) => t.dim)).toEqual([0, 1, 3, 4, 5, 7]);
    expect(first.map((t) => t.shelf)).toEqual(Array(6).fill(0));
    expect(first.map((t) => t.away)).toEqual(Array(6).fill(false));
    for (const tick of first) {
      expect(tick.disc).toEqual({ size: RECORD_SIZE, box: layers.record, shadow: 0, above: true });
      expect(tick.cover).toEqual(covering(bayCover));
    }
  });

  it("(R3-3) hands the panel back through the shelf in the load's order reversed: 0, 3, 5, 8, 11 and 13 of 16 on the last six ticks, as the dither falls from 8 to 1", () => {
    expect(eject.map((t) => t.shelf)).toEqual([...Array(LOAD_TICKS - 6).fill(0), 0, 3, 5, 8, 11, 13]);
    expect(eject.slice(-6).map((t) => t.dim)).toEqual([8, 7, 5, 4, 3, 1]);
  });

  it("lifts the disc on the next 2 ticks, the shadow 0 then 1", () => {
    const lift = slice(eject, DIM_TICKS, LAND_TICKS);
    expect(lift.map((t) => t.disc?.shadow)).toEqual([0, 1]);
    expect(lift.map((t) => t.disc?.size)).toEqual([RECORD_SIZE, RECORD_SIZE]);
    expect(lift.map((t) => t.away)).toEqual([true, true]);
  });

  it("shrinks through the 14 boxes of the growth in reverse at shadow 1 (R5-10), then goes into the sleeve at 82, behind the cover", () => {
    const shrink = slice(eject, DIM_TICKS + LAND_TICKS, GROW_TICKS);
    expect(shrink.map((t) => t.disc?.size)).toEqual([125, 125, 123, 120, 116, 112, 108, 104, 99, 95, 91, 87, 84, 82]);
    expect(shrink.map((t) => t.disc?.shadow)).toEqual(Array(GROW_TICKS).fill(1));
    const into = slice(eject, DIM_TICKS + LAND_TICKS + GROW_TICKS, OUT_TICKS);
    expect(into.map((t) => t.disc?.size)).toEqual(Array(OUT_TICKS).fill(82));
    expect(into.map((t) => t.disc?.above)).toEqual(Array(OUT_TICKS).fill(false));
    expect(into.map((t) => t.disc?.box.x)).toEqual([22, 32, 43, 53, 63, 73, 84, 94]);
  });

  it("brings the cover back over 8 ticks and reaches the origin on the last eject tick", () => {
    expect(eject[LOAD_TICKS - 1]?.cover).toEqual(covering(ORIGIN));
    expect(eject[LOAD_TICKS - 2]?.cover).toEqual(covering(ORIGIN));
    expect(eject.map((t) => t.dim).slice(-DIM_TICKS)).toEqual([8, 7, 5, 4, 3, 1]);
    for (const origin of ORIGINS) expect(ejectTrip(origin).at(-1)?.cover).toEqual(covering(origin));
  });

  it("is pure: the same origin gives the same ticks", () => {
    expect(ejectTrip(ORIGIN)).toEqual(eject);
  });
});

describe("a disc change (R2-D3, 5.69 Q3: built from the approved load and eject parts)", () => {
  const whole = changeDiscTrip();
  // The dim comes in before the flight and goes out after it, with the record on its seat.
  const [dimIn, change, dimOut] = [whole.slice(0, DIM_TICKS), whole.slice(DIM_TICKS, -DIM_TICKS), whole.slice(-DIM_TICKS)];
  const lift = slice(change, 0, LAND_TICKS);
  const shrink = slice(change, LAND_TICKS, GROW_TICKS);
  const into = slice(change, LAND_TICKS + GROW_TICKS, OUT_TICKS);
  const out = slice(change, LAND_TICKS + GROW_TICKS + OUT_TICKS, OUT_TICKS);
  const grow = slice(change, LAND_TICKS + GROW_TICKS + 2 * OUT_TICKS, GROW_TICKS);
  const land = slice(change, LAND_TICKS + 2 * GROW_TICKS + 2 * OUT_TICKS, LAND_TICKS);

  it("is 60 ticks: dim in 6, lift 2, shrink 14, into the sleeve 8, out 8, grow 14, landing 2 and dim out 6", () => {
    expect(whole).toHaveLength(60);
    expect(change).toHaveLength(48);
    expect([lift, shrink, into, out, grow, land].map((part) => part.length)).toEqual([2, 14, 8, 8, 14, 2]);
    expect(lift.length + shrink.length + into.length + out.length + grow.length + land.length).toBe(change.length);
  });

  it("has the lines whole for the whole flight, in as an eject's and out as a load's, and the cover on the bay with no shelf throughout", () => {
    expect(dimIn).toEqual(ejectTrip(ORIGIN).slice(0, DIM_TICKS));
    expect(dimOut).toEqual(loadTrip(ORIGIN).slice(-DIM_TICKS));
    expect(whole.map((tick) => tick.dim)).toEqual([0, 1, 3, 4, 5, 7, ...Array(48).fill(8), 7, 5, 4, 3, 1, 0]);
    for (const tick of whole) {
      expect(tick.shelf).toBe(0);
      expect(tick.cover).toEqual(covering(bayCover));
    }
  });

  it("has the disc away for the whole flight, and seated while the dim comes and goes", () => {
    expect(whole.map((tick) => tick.away)).toEqual([...Array(6).fill(false), ...Array(48).fill(true), ...Array(6).fill(false)]);
    for (const tick of change) {
      expect(tick.away).toBe(true);
      expect(tick.disc).not.toBeNull();
    }
  });

  it("lifts, shrinks and goes into the sleeve as an eject does", () => {
    const eject = ejectTrip(ORIGIN);
    const from = DIM_TICKS;
    const same = (a: Trip, b: Trip) => expect({ ...a, dim: 0, shelf: 0 }).toEqual({ ...b, dim: 0, shelf: 0 });
    [...lift, ...shrink, ...into].forEach((tick, k) => same(tick, eject[from + k] as Trip));
    expect(lift.map((t) => t.disc?.shadow)).toEqual([0, 1]);
    expect(shrink.map((t) => t.disc?.size)).toEqual([125, 125, 123, 120, 116, 112, 108, 104, 99, 95, 91, 87, 84, 82]);
    expect(into.map((t) => t.disc?.size)).toEqual(Array(OUT_TICKS).fill(82));
    expect(into.map((t) => t.disc?.above)).toEqual(Array(OUT_TICKS).fill(false));
  });

  it("(R3-4) is the reverse of out, grow and landing followed by out, grow and landing: 48 ticks, between the dims", () => {
    const load = loadTrip(ORIGIN);
    const part = slice(load, AT.out, OUT_TICKS + GROW_TICKS + LAND_TICKS);
    expect(part).toHaveLength(24);
    const same = (ticks: Trip[]) => ticks.map((t) => ({ ...t, dim: 0, shelf: 0 }));
    expect(same(change.slice(0, 24))).toEqual(same([...part].reverse()));
    expect(same(change.slice(24))).toEqual(same(part));
  });

  it("comes out, grows and lands as a load does", () => {
    const load = loadTrip(ORIGIN);
    const same = (a: Trip, b: Trip) => expect({ ...a, dim: 0, shelf: 0 }).toEqual({ ...b, dim: 0, shelf: 0 });
    [...out, ...grow, ...land].forEach((tick, k) => same(tick, load[AT.out + k] as Trip));
    expect(land.map((t) => t.disc?.shadow)).toEqual([1, 0]);
    expect(grow.map((t) => [t.disc?.size, t.disc?.box.x, t.disc?.box.y])).toEqual(GROW_TABLE);
    expect(land.at(-1)?.disc?.box).toEqual(layers.record);
  });

  it("has no hold but three repeats: its turn at the sleeve, and (R5-10, shadow 1 for the whole flight) the record on its seat at both ends of the flight, which the shadow no longer tells from the landing's first tick", () => {
    const repeats = change.flatMap((tick, k) => (k > 0 && JSON.stringify(tick) === JSON.stringify(change[k - 1]) ? [k] : []));
    expect(repeats).toEqual([LAND_TICKS, LAND_TICKS + GROW_TICKS + OUT_TICKS, change.length - LAND_TICKS]);
    expect(into.at(-1)).toEqual(out[0]);
    expect(shrink[0]).toEqual(lift[1]);
    expect(grow.at(-1)).toEqual(land[0]);
  });

  it("keeps every disc off the top bar and inside the device", () => {
    for (const tick of change) {
      const box = (tick.disc as NonNullable<Trip["disc"]>).box;
      expect(box.y).toBeGreaterThanOrEqual(layers.record.y);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y + box.h + (tick.disc?.shadow ?? 0)).toBeLessThanOrEqual(ART_SIZE.height);
    }
  });

  it("is pure: it takes nothing and gives the same ticks every time", () => {
    expect(changeDiscTrip()).toEqual(whole);
    expect(changeDiscTrip()).not.toBe(whole);
  });
});
