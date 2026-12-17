// @vitest-environment node
import { readFileSync } from "node:fs";
import { ARCHETYPES, buildArchetype, type Shape } from "./archetypes";
import { mulberry32 } from "./seed";
import { scuffsOf, wearOf, type Grain, type Wear } from "./wear";

/** The ids the bounds are measured over: 1,000, as the orchestrator did on the reference and on `mulberry32`. */
const IDS = Array.from({ length: 1000 }, (_, i) => `album-${i}-${i * 7919}`);

const grainsOf = (id: string) => scuffsOf(id).flat();
const radiusOf = (grain: Grain) => Math.hypot(grain.x, grain.y);
/** A grain is a mark of radius 0.0143 to 0.0299; a speck, of 0.0072 to 0.0117. */
const isSpeck = (grain: Grain) => grain.r < 0.013;

describe("scuffsOf", () => {
  it("over 1,000 ids: 4 scuffs and 4 to 32 grains left, grain radius 0.0143 to 0.0299 and speck radius 0.0072 to 0.0117", () => {
    const radii = { grain: [Infinity, 0], speck: [Infinity, 0] } as Record<string, [number, number]>;
    for (const id of IDS) {
      const scuffs = scuffsOf(id);
      const count = scuffs.flat().length;

      expect(scuffs, id).toHaveLength(4);
      expect(count, id).toBeGreaterThanOrEqual(4);
      expect(count, id).toBeLessThanOrEqual(32);
      for (const grain of scuffs.flat()) {
        const kind = radii[isSpeck(grain) ? "speck" : "grain"]!;
        kind[0] = Math.min(kind[0], grain.r);
        kind[1] = Math.max(kind[1], grain.r);
      }
    }

    expect(radii.grain![0]).toBeGreaterThanOrEqual(0.0143 - 1e-12);
    expect(radii.grain![1]).toBeLessThanOrEqual(0.0299 + 1e-12);
    expect(radii.speck![0]).toBeGreaterThanOrEqual(0.0072);
    expect(radii.speck![1]).toBeLessThanOrEqual(0.0117 + 1e-12);
  });

  it("the sum of grain areas is never above 2 % of the disc and its mean over the ids is 0.6 to 0.9 %", () => {
    const shares = IDS.map((id) => grainsOf(id).reduce((sum, grain) => sum + grain.r ** 2, 0));

    expect(Math.max(...shares)).toBeLessThanOrEqual(0.02);
    const mean = shares.reduce((sum, share) => sum + share, 0) / shares.length;
    expect(mean).toBeGreaterThanOrEqual(0.006);
    expect(mean).toBeLessThanOrEqual(0.009);
  });

  it("the widest sector with no scuff centre is at least 176 degrees", () => {
    for (const id of IDS) {
      // The first grain of a scuff is its centre.
      const angles = scuffsOf(id)
        .map((scuff) => Math.atan2(scuff[0]!.y, scuff[0]!.x))
        .sort((a, b) => a - b);
      const gaps = angles.map((angle, i) => (i === 0 ? angle + 2 * Math.PI - angles.at(-1)! : angle - angles[i - 1]!));

      expect((Math.max(...gaps) * 180) / Math.PI, id).toBeGreaterThanOrEqual(176);
    }
  });

  it("the length of the area-weighted mean direction has a median of at least 0.35 and is at least 0.2 in 90 % of the ids", () => {
    const lengths = IDS.map((id) => {
      const grains = grainsOf(id);
      const area = grains.reduce((sum, grain) => sum + grain.r ** 2, 0);
      const x = grains.reduce((sum, grain) => sum + (grain.r ** 2 * grain.x) / radiusOf(grain), 0) / area;
      const y = grains.reduce((sum, grain) => sum + (grain.r ** 2 * grain.y) / radiusOf(grain), 0) / area;
      return Math.hypot(x, y);
    }).sort((a, b) => a - b);

    expect(lengths[Math.floor(lengths.length / 2)]!).toBeGreaterThanOrEqual(0.35);
    expect(lengths.filter((length) => length >= 0.2).length / lengths.length).toBeGreaterThanOrEqual(0.9);
  });

  it("the first grain of each scuff always stays, and no grain reaches the ring", () => {
    for (const id of IDS) {
      for (const scuff of scuffsOf(id)) {
        expect(scuff.length, id).toBeGreaterThanOrEqual(1);
        // A grain, not a speck, at 0.40 to 0.84 from the centre.
        expect(isSpeck(scuff[0]!), id).toBe(false);
        expect(radiusOf(scuff[0]!), id).toBeGreaterThanOrEqual(0.4 - 1e-12);
        expect(radiusOf(scuff[0]!), id).toBeLessThanOrEqual(0.84 + 1e-12);
        for (const grain of scuff) expect(radiusOf(grain) + grain.r, id).toBeLessThan(0.9);
      }
    }
  });

  it("gathers the scuffs in two groups, so that the wear is uneven", () => {
    // Scuffs 0 and 1 share a base angle and 2 and 3 another, 2.2 radians on: each pair is within one radian.
    for (const id of IDS.slice(0, 200)) {
      const [a, b, c, d] = scuffsOf(id).map((scuff) => Math.atan2(scuff[0]!.y, scuff[0]!.x)) as [number, number, number, number];
      const apart = (p: number, q: number) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));

      expect(apart(a, b), id).toBeLessThanOrEqual(1 + 1e-9);
      expect(apart(c, d), id).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it("the same id gives the same grains on two runs and a different id a different set", () => {
    expect(scuffsOf("4aawyAB9vmqN3uQ7FjRGTy")).toEqual(scuffsOf("4aawyAB9vmqN3uQ7FjRGTy"));
    expect(new Set(IDS.map((id) => JSON.stringify(scuffsOf(id)))).size).toBe(IDS.length);
  });

  it("is deterministic code: no Math.random, no Date and no performance.now", () => {
    const source = readFileSync(new URL("./wear.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    expect(source).not.toMatch(/Math\.random|\bDate\b|performance\.now/);
  });
});

const black = (wear: Wear[]) => wear.find((group) => group.fill === "#000000");
const white = (wear: Wear[]) => wear.find((group) => group.fill === "#ffffff");
const disc = (fill: string): Shape => ({ type: "circle", cx: 0, cy: 0, r: 1, fill });

describe("wearOf (R4-8)", () => {
  it("is option C: black at 7 % and white at 3.15 % on a round design, 4 % and 1.8 % on any other", () => {
    for (const [strength, dark, light] of [
      ["round", 0.07, 0.0315],
      ["other", 0.04, 0.018],
    ] as const) {
      expect(wearOf("a1", [disc("#f2fbff")], strength)).toEqual([
        { fill: "#000000", opacity: dark, grains: grainsOf("a1") },
      ]);
      expect(wearOf("a1", [disc("#101010")], strength)).toEqual([
        { fill: "#ffffff", opacity: light, grains: grainsOf("a1") },
      ]);
    }
  });

  it("a field is dark under a luminance of 32, by the weights 0.299, 0.587 and 0.114", () => {
    // #202020 has a luminance of exactly 32 and #1f1f1f of 31; pure blue, at 29, is dark as well.
    expect(black(wearOf("a1", [disc("#202020")], "round"))).toBeDefined();
    expect(white(wearOf("a1", [disc("#1f1f1f")], "round"))).toBeDefined();
    expect(white(wearOf("a1", [disc("#0000ff")], "round"))).toBeDefined();
  });

  it("every grain is drawn once, in black or white by the colour at its centre, on each of the sixteen designs", () => {
    // One light colour and two dark ones, so that most designs have both kinds of field.
    for (const name of ARCHETYPES) {
      const kinds = new Set<string>();
      for (const id of IDS.slice(0, 60)) {
        const wear = wearOf(id, buildArchetype(name, ["#f2fbff", "#041a1c", "#101010"], mulberry32(7)), "other");
        const drawn = wear.flatMap((group) => group.grains);

        expect(drawn, `${name} ${id}`).toHaveLength(grainsOf(id).length);
        expect(new Set(drawn), `${name} ${id}`).toEqual(new Set(grainsOf(id)));
        for (const group of wear) {
          expect(group.grains.length, `${name} ${id}`).toBeGreaterThan(0);
          kinds.add(group.fill);
        }
      }
      expect([...kinds].sort(), name).toEqual(["#000000", "#ffffff"]);
    }
  });

  it("reads the shape on top: a circle, a polygon and the line of mono", () => {
    // Light over dark in the lower half only: the grains under y 0 are black and those over it white.
    const split = buildArchetype("split", ["#101010", "#f2fbff"], mulberry32(1));
    for (const id of IDS.slice(0, 60)) {
      const wear = wearOf(id, split, "other");
      for (const grain of black(wear)?.grains ?? []) expect(grain.y, id).toBeGreaterThan(0);
      for (const grain of white(wear)?.grains ?? []) expect(grain.y, id).toBeLessThanOrEqual(0);
    }
    const rim = buildArchetype("rim", ["#f2fbff", "#101010"], mulberry32(1));
    for (const id of IDS.slice(0, 60)) {
      const wear = wearOf(id, rim, "round");
      for (const grain of black(wear)?.grains ?? []) expect(radiusOf(grain), id).toBeGreaterThan(0.78);
      for (const grain of white(wear)?.grains ?? []) expect(radiusOf(grain), id).toBeLessThanOrEqual(0.78);
    }
    const mono = buildArchetype("mono", ["#f2fbff", "#101010"], mulberry32(1));
    const onLine = IDS.flatMap((id) => white(wearOf(id, mono, "round"))?.grains ?? []);
    expect(onLine.length).toBeGreaterThan(0);
    for (const grain of onLine) expect(Math.abs(radiusOf(grain) - 0.62)).toBeLessThanOrEqual(0.01 + 1e-12);
  });

  it("the same seed gives the same wear and another one another, and the shapes it reads stay as they are", () => {
    const rings = buildArchetype("rings", ["#c18856", "#111712", "#7c5135"], mulberry32(7));
    const before = JSON.stringify(rings);

    expect(wearOf("one", rings, "round")).toEqual(wearOf("one", rings, "round"));
    expect(wearOf("one", rings, "round")).not.toEqual(wearOf("two", rings, "round"));
    expect(JSON.stringify(rings)).toBe(before);
  });
});
