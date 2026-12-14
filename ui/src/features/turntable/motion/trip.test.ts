import { ART_SIZE, bayCover, layers, type Rect } from "../scene/layout";
import { DISC_SIZES, RECORD_SIZE } from "./recordSizes";
import {
  CHANGE_DISC_TICKS,
  COVER_TICKS,
  DIM_TICKS,
  GROW_TICKS,
  HOLD_TICKS,
  LAND_TICKS,
  LOAD_TICKS,
  OUT_TICKS,
  changeDiscTrip,
  ejectTrip,
  loadTrip,
  type Trip,
} from "./trip";

/**
 * The cover's rect at the crate (`crateCoverRect`, 5.69c): 3x in the pixel face, and the other measured ones. The
 * trip takes the origin as given: it never reads the shelf.
 */
const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
const ORIGINS: Rect[] = [
  ORIGIN,
  { x: 55, y: 84, w: 90, h: 90 },
  { x: 47, y: 80, w: 106, h: 106 },
  { x: 57, y: 85, w: 86, h: 86 },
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
const slice = (trip: Trip[], from: number, count: number) => trip.slice(from, from + count);
const equal = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const right = (box: Rect) => box.x + box.w;

describe("the counts of a trip, the floors of the prototype's plan (5.69a)", () => {
  it("are the measured plan: dim 2, cover 8, hold 3, out 8, grow 6, landing 2", () => {
    expect([DIM_TICKS, COVER_TICKS, HOLD_TICKS, OUT_TICKS, GROW_TICKS, LAND_TICKS]).toEqual([2, 8, 3, 8, 6, 2]);
    expect(GROW_TICKS).toBe(DISC_SIZES.length);
  });

  it("add up to the 31 ticks of a load and the 32 of a disc change", () => {
    expect(LOAD_TICKS).toBe(31);
    expect(LOAD_TICKS).toBe(DIM_TICKS + COVER_TICKS + HOLD_TICKS + OUT_TICKS + GROW_TICKS + LAND_TICKS + DIM_TICKS);
    expect(CHANGE_DISC_TICKS).toBe(32);
    expect(CHANGE_DISC_TICKS).toBe(2 * (LAND_TICKS + GROW_TICKS + OUT_TICKS));
  });
});

describe("a load (R2-D2)", () => {
  const load = loadTrip(ORIGIN);

  it("is 31 ticks: dim in 2, cover 8, hold 3, out 8, grow 6, landing 2 and dim out 2, in that order", () => {
    expect(load).toHaveLength(31);
    const steps = [
      ["dim in", slice(load, 0, DIM_TICKS), (t: Trip) => t.disc === null && equal(t.cover as Rect, ORIGIN)],
      ["cover", slice(load, AT.cover, COVER_TICKS), (t: Trip) => t.disc === null && t.cover !== null],
      ["hold", slice(load, AT.hold, HOLD_TICKS), (t: Trip) => t.disc === null && equal(t.cover as Rect, bayCover)],
      ["out", slice(load, AT.out, OUT_TICKS), (t: Trip) => t.disc?.size === 82 && t.disc.above === false],
      ["grow", slice(load, AT.grow, GROW_TICKS), (t: Trip) => t.disc?.shadow === 2 && t.disc.above],
      ["landing", slice(load, AT.land, LAND_TICKS), (t: Trip) => t.disc?.size === RECORD_SIZE && t.disc.shadow < 2],
      ["dim out", slice(load, AT.dimOut, DIM_TICKS), (t: Trip) => t.disc === null && t.cover === null],
    ] as const;
    expect(steps.map(([, ticks]) => ticks.length)).toEqual([2, 8, 3, 8, 6, 2, 2]);
    for (const [name, ticks, holds] of steps) for (const tick of ticks) expect(holds(tick), name).toBe(true);
  });

  it("the dither is 25 % on the first tick, 50 % from the second through the first dim-out tick and 25 % on the second dim-out tick", () => {
    expect(load.map((t) => t.dim)).toEqual([1, ...Array(LOAD_TICKS - 2).fill(2), 1]);
    expect(load[0]?.dim).toBe(1);
    expect(load[AT.dimOut]?.dim).toBe(2);
    expect(load[AT.dimOut + 1]?.dim).toBe(1);
  });

  it("the cover is on the origin on the dim-in ticks, reaches the bay on the 8th cover tick and stays on it through the hold", () => {
    for (const tick of slice(load, 0, DIM_TICKS)) expect(tick.cover).toEqual(ORIGIN);
    expect(load[AT.hold - 1]?.cover).toEqual(bayCover);
    for (const tick of slice(load, AT.hold, HOLD_TICKS)) expect(tick.cover).toEqual(bayCover);
    // and on it still while the disc comes out, grows and lands: it moves only back to the origin, on an eject
    for (const tick of slice(load, AT.out, AT.dimOut - AT.out)) expect(tick.cover).toEqual(bayCover);
  });

  it("is not drawn by the trip on the dim-out ticks, where the bay's own cover shows", () => {
    for (const tick of slice(load, AT.dimOut, DIM_TICKS)) expect(tick.cover).toBeNull();
    expect(load.filter((t) => t.cover === null)).toHaveLength(DIM_TICKS);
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
    expect(covers[COVER_TICKS - 1]).toEqual(bayCover);
    // The path is not the prototype's one pixel at a time: it starts from the button box, border included (5.69c).
    expect(covers.map((b) => b.w)).toEqual([109, 106, 101, 96, 91, 86, 83, 82]);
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

  it("grows through 85, 93, 104, 114, 122 and 125, the 6th box being the record's rect", () => {
    const grows = slice(load, AT.grow, GROW_TICKS);
    expect(grows.map((t) => t.disc?.size)).toEqual([...DISC_SIZES.slice(1), RECORD_SIZE]);
    expect(grows.map((t) => t.disc?.size)).toEqual([85, 93, 104, 114, 122, 125]);
    expect(grows[GROW_TICKS - 1]?.disc?.box).toEqual(layers.record);
    // The sizes are 82 + 43 x smoothstep(i / 6), rounded: no size without art.
    grows.forEach((tick, k) => expect(tick.disc?.size).toBe(Math.round(82 + 43 * smoothstep((k + 1) / GROW_TICKS))));
  });

  it("moves the centre along the smoothstep from the sleeve side to the platter", () => {
    const grows = slice(load, AT.grow, GROW_TICKS);
    const from = { x: bayMiddle.x - 82, y: bayMiddle.y };
    grows.forEach((tick, k) => {
      const t = smoothstep((k + 1) / GROW_TICKS);
      const want = { x: from.x + (seat.x - from.x) * t, y: from.y + (seat.y - from.y) * t };
      const box = (tick.disc as NonNullable<Trip["disc"]>).box;
      expect(Math.abs(box.x + box.w / 2 - want.x), `x at grow ${k + 1}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.y + box.h / 2 - want.y), `y at grow ${k + 1}`).toBeLessThanOrEqual(0.5);
    });
    // The plan's boxes (5.69a): left and top of the grow ticks.
    expect(grows.map((t) => [t.disc?.box.x, t.disc?.box.y])).toEqual([
      [22, 199],
      [21, 173],
      [19, 139],
      [17, 106],
      [16, 80],
      [16, 70],
    ]);
  });

  it("has the shadow 0 while the disc comes out, 2 on the 6 grow ticks, then 1, then 0", () => {
    expect(slice(load, AT.out, OUT_TICKS).map((t) => t.disc?.shadow)).toEqual(Array(OUT_TICKS).fill(0));
    expect(slice(load, AT.grow, GROW_TICKS).map((t) => t.disc?.shadow)).toEqual(Array(GROW_TICKS).fill(2));
    expect(slice(load, AT.land, LAND_TICKS).map((t) => t.disc?.shadow)).toEqual([1, 0]);
  });

  it("lands on the record's rect, the shadow closing there", () => {
    for (const tick of slice(load, AT.land, LAND_TICKS)) {
      expect(tick.disc?.size).toBe(RECORD_SIZE);
      expect(tick.disc?.box).toEqual(layers.record);
    }
  });

  it("shows the rings on no tick until the landing and on from the first dim-out tick", () => {
    expect(load.map((t) => t.rings)).toEqual([...Array(AT.dimOut).fill(false), true, true]);
  });

  it("is away from the platter from the first dim-in tick to the last landing tick", () => {
    expect(load.map((t) => t.away)).toEqual([...Array(AT.dimOut).fill(true), false, false]);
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
          // The shadow, up to 2 px below the disc, stays inside the device too.
          expect(tick.disc.box.y + tick.disc.box.h + tick.disc.shadow).toBeLessThanOrEqual(ART_SIZE.height);
        }
      }
    }
  });

  it("is pure: the same origin gives the same ticks, and a tick is never shared with an earlier result", () => {
    const [a, b] = [loadTrip(ORIGIN), loadTrip({ ...ORIGIN })];
    expect(a).toEqual(b);
    (a[0] as Trip).dim = 0;
    (a[AT.out]?.disc as NonNullable<Trip["disc"]>).box.x = -1;
    expect(loadTrip(ORIGIN)).toEqual(b);
    expect(bayCover).toEqual({ x: 104, y: 209, w: 82, h: 82 });
    expect(ORIGIN).toEqual({ x: 45, y: 79, w: 110, h: 110 });
  });
});

describe("an eject (R2-D3)", () => {
  const load = loadTrip(ORIGIN);
  const eject = ejectTrip(ORIGIN);

  it("is the load's 31 ticks in reverse, tick for tick: dim, cover, disc, shadow and order included", () => {
    expect(eject).toHaveLength(LOAD_TICKS);
    expect(eject).toEqual([...load].reverse());
    for (const origin of ORIGINS) expect(ejectTrip(origin)).toEqual([...loadTrip(origin)].reverse());
  });

  it("dims the seated record first, 25 % then 50 %, with its rings on and the disc not yet lifted", () => {
    expect(eject.slice(0, DIM_TICKS).map((t) => [t.dim, t.rings, t.disc, t.cover, t.away])).toEqual([
      [1, true, null, null, false],
      [2, true, null, null, false],
    ]);
  });

  it("lifts the plain disc on the next 2 ticks, the shadow 0 then 1, with the rings off from the first lift tick", () => {
    const lift = slice(eject, DIM_TICKS, LAND_TICKS);
    expect(lift.map((t) => t.disc?.shadow)).toEqual([0, 1]);
    expect(lift.map((t) => t.rings)).toEqual([false, false]);
    expect(lift.map((t) => t.disc?.size)).toEqual([RECORD_SIZE, RECORD_SIZE]);
    expect(lift.map((t) => t.away)).toEqual([true, true]);
    expect(eject.slice(DIM_TICKS).some((t) => t.rings)).toBe(false);
  });

  it("shrinks through 125, 122, 114, 104, 93 and 85 at shadow 2, then goes into the sleeve at 82, behind the cover", () => {
    const shrink = slice(eject, DIM_TICKS + LAND_TICKS, GROW_TICKS);
    expect(shrink.map((t) => t.disc?.size)).toEqual([125, 122, 114, 104, 93, 85]);
    expect(shrink.map((t) => t.disc?.shadow)).toEqual(Array(GROW_TICKS).fill(2));
    const into = slice(eject, DIM_TICKS + LAND_TICKS + GROW_TICKS, OUT_TICKS);
    expect(into.map((t) => t.disc?.size)).toEqual(Array(OUT_TICKS).fill(82));
    expect(into.map((t) => t.disc?.above)).toEqual(Array(OUT_TICKS).fill(false));
    expect(into.map((t) => t.disc?.box.x)).toEqual([22, 32, 43, 53, 63, 73, 84, 94]);
  });

  it("brings the cover back over 8 ticks and reaches the origin on the last eject tick", () => {
    expect(eject[LOAD_TICKS - 1]?.cover).toEqual(ORIGIN);
    expect(eject[LOAD_TICKS - 2]?.cover).toEqual(ORIGIN);
    expect(eject.map((t) => t.dim).slice(-DIM_TICKS)).toEqual([2, 1]);
    for (const origin of ORIGINS) expect(ejectTrip(origin).at(-1)?.cover).toEqual(origin);
  });

  it("is pure: the same origin gives the same ticks", () => {
    expect(ejectTrip(ORIGIN)).toEqual(eject);
  });
});

describe("a disc change (R2-D3, 5.69 Q3: built from the approved load and eject parts)", () => {
  const change = changeDiscTrip();
  const lift = slice(change, 0, LAND_TICKS);
  const shrink = slice(change, LAND_TICKS, GROW_TICKS);
  const into = slice(change, LAND_TICKS + GROW_TICKS, OUT_TICKS);
  const out = slice(change, LAND_TICKS + GROW_TICKS + OUT_TICKS, OUT_TICKS);
  const grow = slice(change, LAND_TICKS + GROW_TICKS + 2 * OUT_TICKS, GROW_TICKS);
  const land = slice(change, LAND_TICKS + 2 * GROW_TICKS + 2 * OUT_TICKS, LAND_TICKS);

  it("is 32 ticks: lift 2, shrink 6, into the sleeve 8, out 8, grow 6 and landing 2", () => {
    expect(change).toHaveLength(32);
    expect([lift, shrink, into, out, grow, land].map((part) => part.length)).toEqual([2, 6, 8, 8, 6, 2]);
    expect(lift.length + shrink.length + into.length + out.length + grow.length + land.length).toBe(change.length);
  });

  it("has the dither 0 and the cover on the bay on every tick: no cover trip, no dim", () => {
    for (const tick of change) {
      expect(tick.dim).toBe(0);
      expect(tick.cover).toEqual(bayCover);
    }
  });

  it("has the disc away from the first tick to the last, and no rings while it is away", () => {
    for (const tick of change) {
      expect(tick.away).toBe(true);
      expect(tick.disc).not.toBeNull();
      expect(tick.rings).toBe(false);
    }
  });

  it("lifts, shrinks and goes into the sleeve as an eject does", () => {
    const eject = ejectTrip(ORIGIN);
    const from = DIM_TICKS;
    const same = (a: Trip, b: Trip) => expect({ ...a, dim: 0, cover: bayCover }).toEqual({ ...b, dim: 0, cover: bayCover });
    [...lift, ...shrink, ...into].forEach((tick, k) => same(tick, eject[from + k] as Trip));
    expect(lift.map((t) => t.disc?.shadow)).toEqual([0, 1]);
    expect(shrink.map((t) => t.disc?.size)).toEqual([125, 122, 114, 104, 93, 85]);
    expect(into.map((t) => t.disc?.size)).toEqual(Array(OUT_TICKS).fill(82));
    expect(into.map((t) => t.disc?.above)).toEqual(Array(OUT_TICKS).fill(false));
  });

  it("comes out, grows and lands as a load does", () => {
    const load = loadTrip(ORIGIN);
    const same = (a: Trip, b: Trip) => expect({ ...a, dim: 0, rings: false }).toEqual({ ...b, dim: 0, rings: false });
    [...out, ...grow, ...land].forEach((tick, k) => same(tick, load[AT.out + k] as Trip));
    expect(land.map((t) => t.disc?.shadow)).toEqual([1, 0]);
    expect(grow.map((t) => t.disc?.size)).toEqual([85, 93, 104, 114, 122, 125]);
    expect(land.at(-1)?.disc?.box).toEqual(layers.record);
  });

  it("has no hold: the disc is on the move on every tick but its turn at the sleeve, which repeats one position once", () => {
    const repeats = change.filter((tick, k) => k > 0 && JSON.stringify(tick) === JSON.stringify(change[k - 1]));
    expect(repeats).toHaveLength(1);
    expect(into.at(-1)).toEqual(out[0]);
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
    expect(changeDiscTrip()).toEqual(change);
    expect(changeDiscTrip()).not.toBe(change);
  });
});
