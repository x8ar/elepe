import { RING_MAX, RING_MIN, ringFrame, ringRadii, ringSquashFrame } from "./rings";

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
