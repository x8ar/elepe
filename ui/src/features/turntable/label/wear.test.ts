// @vitest-environment node
import { readFileSync } from "node:fs";
import { buildArchetype, type Shape } from "./archetypes";
import { mulberry32 } from "./seed";
import { fieldsOf, scuffsOf, wearOf, wornTone, type Grain } from "./wear";

/** The ids the bounds are measured over: 1,000, as the orchestrator did on the reference and on `mulberry32`. */
const IDS = Array.from({ length: 1000 }, (_, i) => `album-${i}-${i * 7919}`);

const grainsOf = (id: string) => scuffsOf(id).flat();
const radiusOf = (grain: Grain) => Math.hypot(grain.x, grain.y);
/** A grain is a mark of radius 0.0143 to 0.0299; a speck, of 0.0072 to 0.0117. */
const isSpeck = (grain: Grain) => grain.r < 0.013;

const ROUND = {
  rim: ["#f2fbff", "#041a5c", "#c8281e"],
  rings: ["#c18856", "#111712", "#7c5135"],
  mono: ["#c8281e", "#7c0000"],
} as const;
const shapesOf = (name: keyof typeof ROUND) => buildArchetype(name, [...ROUND[name]], mulberry32(7));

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

describe("wornTone", () => {
  it.each([
    ["#f2fbff", "#c2c9cc"],
    ["#c8281e", "#a02018"],
    ["#7c0000", "#630000"],
    ["#041a5c", "#11308f"],
    ["#111712", "#232c25"],
    ["#101010", "#222222"],
  ])("the tone of %s is exactly %s", (field, worn) => {
    expect(wornTone(field)).toBe(worn);
  });

  it("darkens by 20 % from a luminance of 32 and lightens below it, by the weights 0.299, 0.587 and 0.114", () => {
    // #202020 has a luminance of exactly 32: 20 % darker. #1f1f1f has 31: lighter.
    expect(0.299 * 0x20 + 0.587 * 0x20 + 0.114 * 0x20).toBeCloseTo(32, 9);
    expect(wornTone("#202020")).toBe("#1a1a1a");
    expect(wornTone("#1f1f1f")).toBe("#383838");
  });

  it("lightens a dark colour in its own hue and caps each channel at 255", () => {
    // Pure blue has a luminance of 29: lighter, with the blue capped and the others lifted by 11.
    expect(wornTone("#0000ff")).toBe("#0b0bff");
  });
});

describe("fieldsOf", () => {
  const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 9);

  it("the fields of rim are 0 to 0.78 and 0.78 to 1", () => {
    const fields = fieldsOf(shapesOf("rim"));

    expect(fields).toHaveLength(2);
    near(fields[0]!.inner, 0);
    near(fields[0]!.outer, 0.78);
    near(fields[1]!.inner, 0.78);
    near(fields[1]!.outer, 1);
    expect(fields.map((field) => field.colour)).toEqual(["#041a5c", "#f2fbff"]);
  });

  it("those of rings are 0, 0.26, 0.5, 0.72 and 1", () => {
    const fields = fieldsOf(shapesOf("rings"));
    const edges = [fields[0]!.inner, ...fields.map((field) => field.outer)];

    expect(edges).toHaveLength(5);
    [0, 0.26, 0.5, 0.72, 1].forEach((edge, i) => near(edges[i]!, edge));
    // Each field starts where the one inside it ends.
    fields.slice(1).forEach((field, i) => near(field.inner, fields[i]!.outer));
    expect(fields.map((field) => field.colour)).toEqual(["#111712", "#7c5135", "#111712", "#c18856"]);
  });

  it("those of mono are 0 to 0.61, the line 0.61 to 0.63 and 0.63 to 1", () => {
    const fields = fieldsOf(shapesOf("mono"));

    expect(fields).toHaveLength(3);
    [0, 0.61, 0.63].forEach((edge, i) => near(fields[i]!.inner, edge));
    [0.61, 0.63, 1].forEach((edge, i) => near(fields[i]!.outer, edge));
    expect(fields.map((field) => field.colour)).toEqual(["#c8281e", "#7c0000", "#c8281e"]);
  });

  it("a circle that is not centred throws", () => {
    const off: Shape[] = [
      { type: "circle", cx: 0, cy: 0, r: 1, fill: "#111111" },
      { type: "circle", cx: 0.05, cy: 0, r: 0.5, fill: "#eeeeee" },
    ];
    const low: Shape[] = [{ type: "circle", cx: 0, cy: -0.02, r: 1, fill: "#111111" }];

    expect(() => fieldsOf(off)).toThrow();
    expect(() => fieldsOf(low)).toThrow();
    expect(() => wearOf("anything", off)).toThrow();
  });

  it("a polygon is not a field of a round design and throws", () => {
    expect(() => fieldsOf(buildArchetype("split", ["#111111", "#eeeeee"], mulberry32(1)))).toThrow();
  });
});

describe("wearOf", () => {
  /** The first id over 2,000 with a grain that straddles `edge` and is not dropped. */
  const straddling = (edge: number, slack = 0) => {
    for (let i = 0; i < 2000; i++) {
      const id = `wear-${i}`;
      if (grainsOf(id).some((grain) => Math.abs(radiusOf(grain) - edge) < grain.r - slack)) return id;
    }
    throw new Error(`no grain straddles ${edge}`);
  };
  const tones = (shapes: Shape[]) => new Set(shapes.map((shape) => shape.fill));
  const radii = (shape: Shape) =>
    shape.type === "polygon"
      ? shape.points.map(([x, y]) => Math.hypot(x, y))
      : [Math.hypot(shape.cx, shape.cy) - shape.r, Math.hypot(shape.cx, shape.cy) + shape.r];

  it("draws only opaque fills: circles and polygons of one colour, nothing else", () => {
    for (const id of IDS.slice(0, 100)) {
      for (const name of ["rim", "rings", "mono"] as const) {
        for (const shape of wearOf(id, shapesOf(name))) {
          expect(Object.keys(shape).sort()).toEqual(
            shape.type === "circle" ? ["cx", "cy", "fill", "r", "type"] : ["fill", "points", "type"],
          );
          expect(shape.fill).toMatch(/^#[0-9a-f]{6}$/);
        }
      }
    }
  });

  it("a grain that lies in one field is a circle in that field's tone; one on an edge is a 16-sided polygon", () => {
    const rim = shapesOf("rim");
    const id = straddling(0.78);
    const worn = wearOf(id, rim);

    expect(worn.some((shape) => shape.type === "circle")).toBe(true);
    const polygons = worn.filter((shape) => shape.type === "polygon");
    expect(polygons.length).toBeGreaterThanOrEqual(2);
    for (const polygon of polygons) expect(polygon.type === "polygon" && polygon.points).toHaveLength(16);
  });

  it("a grain on two fields has each field's own tone", () => {
    const id = straddling(0.78);
    const worn = wearOf(id, shapesOf("rim"));
    const [inner, outer] = [wornTone("#041a5c"), wornTone("#f2fbff")];

    // The inner part is in the inner field's tone and stays inside 0.78; the outer part in the outer field's, outside it.
    const inside = worn.filter((shape) => shape.fill === inner && Math.max(...radii(shape)) > 0.77);
    const outside = worn.filter((shape) => shape.fill === outer && Math.min(...radii(shape)) < 0.79);
    expect(inside.length).toBeGreaterThanOrEqual(1);
    expect(outside.length).toBeGreaterThanOrEqual(1);
    for (const shape of inside) expect(Math.max(...radii(shape))).toBeLessThanOrEqual(0.78 + 1e-9);
    for (const shape of outside) expect(Math.min(...radii(shape))).toBeGreaterThanOrEqual(0.78 - 1e-9);
    expect(tones(worn)).toEqual(new Set([inner, outer]));
  });

  it("the mono line is darker under a grain", () => {
    const id = straddling(0.62, 0.01);
    const line = wearOf(id, shapesOf("mono")).filter((shape) => shape.fill === wornTone("#7c0000"));

    expect(wornTone("#7c0000")).toBe("#630000");
    expect(line.length).toBeGreaterThanOrEqual(1);
    // The line keeps its place: what is drawn in its worn tone lies on it, between 0.61 and 0.63.
    for (const shape of line) {
      expect(Math.min(...radii(shape))).toBeGreaterThanOrEqual(0.61 - 1e-9);
      expect(Math.max(...radii(shape))).toBeLessThanOrEqual(0.63 + 1e-9);
    }
  });

  it("no shape of a field leaves that field", () => {
    for (const id of IDS.slice(0, 300)) {
      for (const name of ["rim", "rings", "mono"] as const) {
        const fields = fieldsOf(shapesOf(name));
        for (const shape of wearOf(id, shapesOf(name))) {
          const own = fields.filter((field) => wornTone(field.colour) === shape.fill);
          const inside = own.some(
            (field) =>
              Math.min(...radii(shape)) >= field.inner - 1e-9 && Math.max(...radii(shape)) <= field.outer + 1e-9,
          );
          expect(inside, `${id} ${name}`).toBe(true);
        }
      }
    }
  });

  it("every grain of the scuffs is drawn, on every field it touches, and none is drawn twice on one field", () => {
    for (const id of IDS.slice(0, 100)) {
      const fields = fieldsOf(shapesOf("rings"));
      const expected = grainsOf(id).reduce((sum, grain) => {
        const d = radiusOf(grain);
        return sum + fields.filter((field) => d - grain.r < field.outer && d + grain.r > field.inner).length;
      }, 0);

      expect(wearOf(id, shapesOf("rings")), id).toHaveLength(expected);
    }
  });

  it("stays inside the label: no worn shape reaches the ring", () => {
    for (const id of IDS.slice(0, 300)) {
      for (const name of ["rim", "rings", "mono"] as const) {
        for (const shape of wearOf(id, shapesOf(name))) expect(Math.max(...radii(shape)), id).toBeLessThan(0.9 + 1e-9);
      }
    }
  });

  it("the same id and design give the same wear and another id another", () => {
    const rings = shapesOf("rings");

    expect(wearOf("one", rings)).toEqual(wearOf("one", shapesOf("rings")));
    expect(wearOf("one", rings)).not.toEqual(wearOf("two", rings));
  });

  it("does not change the shapes it is given", () => {
    const rings = shapesOf("rings");
    const before = JSON.stringify(rings);

    wearOf("anything", rings);

    expect(JSON.stringify(rings)).toBe(before);
  });
});
