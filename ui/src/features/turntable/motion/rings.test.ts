import { DISC_SIZES, RECORD_SIZE } from "./recordSizes";
import { RING_MAX, RING_MIN, flightRings, ringFrame, ringRadii, ringSquashFrame } from "./rings";

const equal = (count: number, ms = 200_000) => Array.from({ length: count }, () => ms);

const gaps = (radii: number[]) => radii.slice(1).map((r, i) => radii[i]! - r);

describe("ringRadii", () => {
  it("has no ring for a single track or no tracks", () => {
    expect(ringRadii([])).toEqual([]);
    expect(ringRadii([240_000])).toEqual([]);
  });

  it("puts one ring at the time fraction of the only boundary of two tracks", () => {
    // Halfway in time is halfway between 58 (the lead-in) and 26.
    expect(ringRadii(equal(2))).toEqual([42]);
    // A quarter of the way in.
    expect(ringRadii([100_000, 300_000])).toEqual([50]);
  });

  it("gives three rings for four tracks, from the outside in", () => {
    expect(ringRadii(equal(4))).toEqual([50, 42, 34]);
  });

  it("follows the real durations, not the track count", () => {
    const radii = ringRadii([300_000, 100_000, 100_000, 100_000]);
    // Boundaries at 3/6, 4/6 and 5/6 of the side: 42, 36.7 and 31.3 rounded.
    expect(radii).toEqual([42, 37, 31]);
  });

  it("keeps every ring within 26 to 58 and at least 2 px from the next", () => {
    const sides = [
      equal(2),
      equal(4),
      equal(9),
      [1_000, 1_000, 1_000, 1_000, 600_000],
      [600_000, 1_000, 1_000, 1_000, 1_000],
      [1, 600_000, 1],
    ];
    for (const durations of sides) {
      const radii = ringRadii(durations);
      expect(radii).toHaveLength(durations.length - 1);
      for (const r of radii) {
        expect(Number.isInteger(r)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(RING_MIN);
        expect(r).toBeLessThanOrEqual(RING_MAX);
      }
      for (const gap of gaps(radii)) expect(gap).toBeGreaterThanOrEqual(2);
    }
  });

  it("nudges crowded boundaries apart at either end of the side", () => {
    expect(ringRadii([1_000, 1_000, 1_000, 1_000, 600_000])).toEqual([58, 56, 54, 52]);
    expect(ringRadii([600_000, 1_000, 1_000, 1_000, 1_000])).toEqual([32, 30, 28, 26]);
  });

  it("merges the closest rings when the side has more than 17 tracks", () => {
    const radii = ringRadii(equal(20));

    expect(radii.length).toBeLessThanOrEqual(17);
    expect(radii.length).toBeGreaterThan(10);
    for (const r of radii) expect(r).toBeGreaterThanOrEqual(RING_MIN);
    for (const gap of gaps(radii)) expect(gap).toBeGreaterThanOrEqual(2);
  });

  it("fills the band exactly with 18 tracks", () => {
    expect(ringRadii(equal(18))).toHaveLength(17);
  });

  it("spaces rings evenly when the durations are unknown", () => {
    expect(ringRadii([0, 0, 0, 0])).toEqual([50, 42, 34]);
  });
});

describe("ringFrame", () => {
  it("is the index of the radius in the rings sheet", () => {
    expect(ringFrame(26)).toBe(0);
    expect(ringFrame(58)).toBe(32);
  });
});

describe("ringSquashFrame", () => {
  it("maps a radius and a width to its frame of `rings-squash`: 33 per width, from radius 26", () => {
    expect(ringSquashFrame(26, 0)).toBe(0);
    expect(ringSquashFrame(58, 0)).toBe(32);
    expect(ringSquashFrame(26, 1)).toBe(33);
    expect(ringSquashFrame(58, 1)).toBe(65);
    expect(ringSquashFrame(42, 1)).toBe(33 + ringFrame(42));
  });
});

describe("flightRings (R3-1: the rings travel with the record)", () => {
  const SIZES = [...DISC_SIZES, RECORD_SIZE];
  /** The diameter of a ring of radius r on a disc of `size`, made the parity of the size: (2r + 1) x size / 125. */
  const rounded = (value: number, size: number) => 2 * Math.round((value - (size % 2)) / 2) + (size % 2);
  const diameter = (r: number, size: number) => rounded(((2 * r + 1) * size) / 125, size);
  /** The band the rings of a disc of `size` can take, as the rings of `rings-size` do: the 26 and the 58 px rings scaled. */
  const band = (size: number) => [diameter(RING_MIN, size), diameter(RING_MAX, size)] as const;
  /** How many rings fit in that band at a diameter gap of 4 (a clear pixel between two lines). */
  const capacity = (size: number) => Math.floor((band(size)[1] - band(size)[0]) / 4) + 1;

  const sparse = ringRadii(equal(4)); // 50, 42, 34: eight apart, so none is ever nudged
  const nine = ringRadii(equal(10)); // nine rings, four apart
  const crowded = ringRadii(equal(18)); // 17 rings, two apart: the band is full at 125
  const eight = ringRadii(equal(9)); // eight rings

  it("gives each ring the diameter (2r + 1) x size / 125 in the parity of the size, at the 13 sizes", () => {
    for (const size of SIZES) {
      expect(flightRings(sparse, size), `size ${size}`).toEqual(sparse.map((r) => diameter(r, size)));
    }
    // A few by hand: the 42 px ring (85 across at 125) is 56 on the disc of 82 (even) and 83 on the disc of 123 (odd) at 85 x 82 / 125 = 55.8 and 83.5.
    expect(flightRings([42], 82)).toEqual([56]);
    expect(flightRings([42], 123)).toEqual([83]);
    expect(flightRings([42], 125)).toEqual([85]);
    for (const size of SIZES) for (const d of flightRings(sparse, size)) expect(d % 2, `size ${size}`).toBe(size % 2);
  });

  it("at 125 the rings are the radii of ringRadii, 2 r + 1 across, whatever the side", () => {
    for (const radii of [sparse, nine, crowded, eight, [], [58], [26]]) {
      expect(flightRings(radii, RECORD_SIZE).map((d) => (d - 1) / 2)).toEqual(radii);
    }
    expect(flightRings(crowded, RECORD_SIZE)).toHaveLength(17);
  });

  it("is empty for a side with no rings, at every size", () => {
    for (const size of SIZES) expect(flightRings([], size)).toEqual([]);
  });

  it("never makes a ring smaller than the same ring had at the previous flight size", () => {
    for (const radii of [sparse, nine, eight, [58, 40, 26]]) {
      SIZES.slice(1).forEach((size, k) => {
        const [before, now] = [flightRings(radii, SIZES[k] as number), flightRings(radii, size)];
        expect(now, `${radii.length} rings, size ${size}`).toHaveLength(before.length);
        now.forEach((d, i) => expect(d, `ring ${i} at ${size}`).toBeGreaterThanOrEqual(before[i] as number));
      });
    }
    // Even through the change of parity between 84 and 87, the ring does not shrink while the disc grows.
    expect(flightRings([30], 87)[0]).toBeGreaterThanOrEqual(flightRings([30], 84)[0] as number);
  });

  it("keeps a diameter gap of 4 between neighbours at every size, so one pixel stays clear between two lines", () => {
    for (const radii of [sparse, nine, eight, crowded]) {
      for (const size of SIZES) {
        const found = flightRings(radii, size);
        for (let i = 1; i < found.length; i++) {
          expect((found[i - 1] as number) - (found[i] as number), `${radii.length} rings, size ${size}, ring ${i}`).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });

  it("stays in the band of its size, outermost first", () => {
    for (const radii of [sparse, nine, eight, crowded]) {
      for (const size of SIZES) {
        const found = flightRings(radii, size);
        expect(found, `size ${size}`).toEqual([...found].sort((a, b) => b - a));
        for (const d of found) {
          expect(d).toBeGreaterThanOrEqual(band(size)[0]);
          expect(d).toBeLessThanOrEqual(band(size)[1]);
        }
      }
    }
  });

  it("nudges crowded rings apart before it drops one: a side whose rings fit keeps every ring at every size", () => {
    for (const size of SIZES) {
      expect(flightRings(nine, size)).toHaveLength(Math.min(9, capacity(size)));
      expect(flightRings(eight, size)).toHaveLength(Math.min(8, capacity(size)));
    }
    // At 82 the band is 34 to 76 across: eleven rings fit at a gap of 4, so nine are all there, nudged apart where scaling squeezed them.
    expect(capacity(82)).toBe(11);
    expect(flightRings(nine, 82)).toHaveLength(9);
    const squeezed = (2 * nine[0]! + 1) * 82 / 125 - (2 * nine[1]! + 1) * 82 / 125;
    expect(squeezed).toBeLessThan(4);
  });

  it("a side of 17 rings loses rings only at the sizes where they do not fit, by the method of ringRadii (the closest merge first)", () => {
    const counts = SIZES.map((size) => flightRings(crowded, size).length);
    expect(counts).toEqual(SIZES.map((size) => Math.min(17, capacity(size))));
    // The band is full at 125 and 11 rings across at 82, so rings are dropped on the small discs and none on the large.
    expect(counts[0]).toBe(11);
    expect(counts.at(-1)).toBe(17);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    // The outermost and the innermost survive: the merge takes the closest pair, never the ends.
    for (const size of SIZES) {
      const found = flightRings(crowded, size);
      expect(found[0]).toBe(band(size)[1]);
      expect(found.at(-1)).toBe(band(size)[0]);
    }
  });

  it("is pure: the same side and size give the same rings, and the input is not changed", () => {
    const radii = [...crowded];
    expect(flightRings(radii, 99)).toEqual(flightRings(radii, 99));
    expect(radii).toEqual(crowded);
  });
});
