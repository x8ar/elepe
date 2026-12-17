// @vitest-environment node
import { readFileSync } from "node:fs";
import { ARCHETYPES, THREE, TWO, buildArchetype, labelFor, type ArchetypeName, type Label, type Shape } from "./archetypes";
import type { Palette } from "./palette";
import { hashSeed, mulberry32 } from "./seed";
import { wornTone } from "./wear";

/** Every generator made while a test runs, with how many numbers were drawn from it. */
const generators = vi.hoisted(() => ({ made: [] as { seed: number; draws: number }[] }));
vi.mock("./seed", async (importOriginal) => {
  const real = await importOriginal<typeof import("./seed")>();
  return {
    ...real,
    mulberry32: (seed: number) => {
      const next = real.mulberry32(seed);
      const entry = { seed, draws: 0 };
      generators.made.push(entry);
      return () => {
        entry.draws += 1;
        return next();
      };
    },
  };
});

const palette = (colors: string[], families: number, monochrome = false): Palette => ({
  colors,
  monochrome,
  families,
});

/** Three colours of one family. */
const FOREST = palette(["#2f5d3a", "#ddcfa0", "#9c7a3c"], 1);
/** Two colours. */
const OCEAN = palette(["#ebe3cf", "#284d8f"], 2);
/** Near-monochrome. */
const YELLOW = palette(["#eecd3b", "#b49a28"], 1, true);
/** Three colours in three families. */
const PRIMARY = palette(["#c8281e", "#2c5fa8", "#e8c22a"], 3);
/** Three colours in two families. */
const WARM_COOL = palette(["#c8281e", "#2c5fa8", "#e07a5a"], 2);
/** Three greys: no family. */
const GREYS = palette(["#222222", "#888888", "#eeeeee"], 0);

/** Every kind of palette, in the order the 200 ids cycle through them. */
const KINDS = [YELLOW, OCEAN, FOREST, GREYS, WARM_COOL, PRIMARY];

const ids = (count: number) => Array.from({ length: count }, (_, i) => `album-${i}-${i * 7919}`);

const paletteFor = (index: number): Palette => KINDS[index % KINDS.length]!;

const usedColors = (shapes: Shape[]) =>
  shapes.flatMap((shape) =>
    shape.type === "circle" ? [shape.fill, shape.stroke] : [shape.fill],
  );

/** The colours a label is drawn in, each once, in the order they first appear (the "roles" of the hand-over). */
const rolesOf = (shapes: Shape[]) => {
  const roles: string[] = [];
  for (const color of usedColors(shapes)) {
    if (color !== undefined && color !== null && !roles.includes(color)) roles.push(color);
  }
  return roles;
};

const insideDisc = (shape: Shape) =>
  shape.type === "circle"
    ? Math.hypot(shape.cx, shape.cy) + shape.r + (shape.strokeWidth ?? 0) / 2 <= 1 + 1e-9
    : shape.points.every(([x, y]) => Math.hypot(x, y) <= 1 + 1e-9);

/** The designs with a wear (R4-4): the fully round ones. */
const ROUND: readonly ArchetypeName[] = ["rim", "rings", "mono"];
const isRound = (name: ArchetypeName) => ROUND.includes(name);

/** How many shapes a design has without its wear: the same for any colours and any generator. */
const designSize = (name: ArchetypeName) =>
  buildArchetype(name, ["#000000", "#111111", "#222222"], mulberry32(1)).length;
/** The shapes of a label that are its design: the wear, when there is one, is drawn after them. */
const designOf = (label: Label) => label.shapes.slice(0, designSize(label.archetype));

const isThree = (name: ArchetypeName) => (THREE as readonly string[]).includes(name);
const isTwo = (name: ArchetypeName) => (TWO as readonly string[]).includes(name);

interface HandOver {
  id: string;
  colors: string[];
  monochrome: boolean;
  families: number;
  design: string;
  roles: string[];
}
const handOver = JSON.parse(
  readFileSync(new URL("./fixtures/expected-30.json", import.meta.url), "utf8"),
) as HandOver[];

describe("labelFor", () => {
  it("gives deeply equal labels for the same id and palette, from two separate calls", () => {
    const first = labelFor("4aawyAB9vmqN3uQ7FjRGTy", { ...FOREST, colors: [...FOREST.colors] });
    const second = labelFor("4aawyAB9vmqN3uQ7FjRGTy", { ...FOREST, colors: [...FOREST.colors] });

    expect(second).toEqual(first);
  });

  it("gives different labels for different ids", () => {
    const labels = new Set(ids(20).map((id) => JSON.stringify(labelFor(id, FOREST))));

    expect(labels.size).toBeGreaterThan(10);
  });

  it("reaches all sixteen designs over the ids, none above 25 percent", () => {
    // Equal shares of the three kinds of palette that are not monochrome; mono is every monochrome palette and is checked apart.
    const counts = new Map<string, number>();
    let labels = 0;
    for (const kind of [OCEAN, FOREST, PRIMARY]) {
      for (const id of ids(200)) {
        const { archetype } = labelFor(id, kind);
        counts.set(archetype, (counts.get(archetype) ?? 0) + 1);
        labels += 1;
      }
    }

    expect(ARCHETYPES).toHaveLength(16);
    expect([...counts.keys()].sort()).toEqual(ARCHETYPES.filter((name) => name !== "mono").sort());
    for (const count of counts.values()) expect(count / labels).toBeLessThanOrEqual(0.25);
    expect(new Set(ids(200).map((id) => labelFor(id, YELLOW).archetype))).toEqual(new Set(["mono"]));
  });

  it("uses mono for near-monochrome palettes and for nothing else", () => {
    ids(200).forEach((id, index) => {
      const kind = paletteFor(index);
      expect(labelFor(id, kind).archetype === "mono").toBe(kind.monochrome);
    });
  });

  it("uses only colours of the palette or, on a round design only, their worn tone", () => {
    ids(200).forEach((id, index) => {
      const kind = paletteFor(index);
      const { archetype, shapes } = labelFor(id, kind);
      const allowed = isRound(archetype) ? [...kind.colors, ...kind.colors.map(wornTone)] : kind.colors;
      for (const color of usedColors(shapes)) {
        if (color !== undefined && color !== null) expect(allowed, `${id} ${archetype}`).toContain(color);
      }
    });
  });

  it("the leading colour is on every label, as that colour (200 ids, each kind of palette)", () => {
    for (const kind of KINDS) {
      for (const id of ids(200)) {
        const { archetype, shapes } = labelFor(id, kind);
        expect(usedColors(shapes), `${id} ${archetype}`).toContain(kind.colors[0]);
      }
    }
  });

  it("a two-colour design uses the first two colours of the palette and no other", () => {
    let seen = 0;
    for (const kind of [FOREST, GREYS, OCEAN]) {
      for (const id of ids(200)) {
        const label = labelFor(id, kind);
        if (!isTwo(label.archetype)) continue;
        seen += 1;
        expect(new Set(rolesOf(designOf(label))), `${id} ${label.archetype}`).toEqual(
          new Set(kind.colors.slice(0, 2)),
        );
      }
    }

    expect(seen).toBeGreaterThan(100);
  });

  it("a three-colour design shows all three colours of the palette", () => {
    let seen = 0;
    for (const kind of [FOREST, GREYS, WARM_COOL, PRIMARY]) {
      for (const id of ids(200)) {
        const label = labelFor(id, kind);
        if (!isThree(label.archetype)) continue;
        seen += 1;
        expect(new Set(rolesOf(designOf(label))), `${id} ${label.archetype}`).toEqual(new Set(kind.colors));
      }
    }

    expect(seen).toBeGreaterThan(300);
  });

  it("three colours in two families, or in three, only get a three-colour design", () => {
    for (const kind of [WARM_COOL, PRIMARY]) {
      for (const id of ids(200)) expect(isThree(labelFor(id, kind).archetype), id).toBe(true);
    }
  });

  it("three colours in one family or none take a three-colour or a two-colour design", () => {
    const seen = new Set<boolean>();
    for (const kind of [FOREST, GREYS]) {
      for (const id of ids(200)) seen.add(isThree(labelFor(id, kind).archetype));
    }

    expect(seen).toEqual(new Set([true, false]));
  });

  it("fewer than three colours only get a two-colour design", () => {
    for (const id of ids(200)) expect(isTwo(labelFor(id, OCEAN).archetype), id).toBe(true);
  });

  it("on the 30 shelf covers the design and the colour roles equal expected-30.json", () => {
    // 27 covers keep their hexes and 3 change; the hand-over is exact, never a tolerance.
    expect(handOver).toHaveLength(30);
    for (const entry of handOver) {
      const label = labelFor(entry.id, {
        colors: entry.colors,
        monochrome: entry.monochrome,
        families: entry.families,
      });

      expect(label.archetype, entry.id).toBe(entry.design);
      // The roles are those of the design: the wear of a round one is drawn after it, in worn tones.
      expect(rolesOf(designOf(label)), entry.id).toEqual(entry.roles);
    }
  });

  it("starts with the full disc and carries no text", () => {
    for (const id of ids(30)) {
      const { shapes } = labelFor(id, FOREST);
      expect(shapes[0]).toMatchObject({ type: "circle", cx: 0, cy: 0, r: 1 });
      expect(shapes.every((shape) => shape.type === "circle" || shape.type === "polygon")).toBe(true);
    }
  });

  it("keeps every shape inside the disc", () => {
    ids(200).forEach((id, index) => {
      for (const shape of labelFor(id, paletteFor(index)).shapes) expect(insideDisc(shape)).toBe(true);
    });
  });

  it("copes with a palette of a single colour", () => {
    const label = labelFor("a1", palette(["#444444"], 1));

    expect(label.shapes.length).toBeGreaterThan(0);
  });

  // The wear of the round designs (R4-4, 5.73e).
  const roundLabels = () => {
    const found: { id: string; kind: Palette; label: Label }[] = [];
    // The kinds alternate from one id to the next, so that any slice of the list holds every round design.
    for (const id of ids(200)) {
      for (const kind of [YELLOW, OCEAN, FOREST, PRIMARY]) {
        const label = labelFor(id, kind);
        if (isRound(label.archetype)) found.push({ id, kind, label });
      }
    }
    return found;
  };

  it("only rim, rings and mono are worn: every other design is its design alone", () => {
    const worn = new Set<string>();
    for (const kind of KINDS) {
      for (const id of ids(200)) {
        const { archetype, shapes } = labelFor(id, kind);
        const plain = designSize(archetype);
        if (shapes.length > plain) worn.add(archetype);
        else expect(shapes, `${id} ${archetype}`).toHaveLength(plain);
      }
    }

    expect([...worn].sort()).toEqual(["mono", "rim", "rings"]);
  });

  it("every round label is worn: more shapes than its design, all in a palette colour or its worn tone", () => {
    const found = roundLabels();

    expect(new Set(found.map((entry) => entry.label.archetype))).toEqual(new Set(ROUND));
    for (const { id, kind, label } of found) {
      expect(label.shapes.length, id).toBeGreaterThan(designSize(label.archetype));
      const tones = kind.colors.map(wornTone);
      expect(label.shapes.slice(designSize(label.archetype)).every((shape) => tones.includes(shape.fill as string)), id).toBe(true);
    }
  });

  it("the wear changes no design and no role: the design shapes of labelFor equal buildArchetype for the same id and palette", () => {
    for (const { id, label } of roundLabels()) {
      const design = designOf(label);

      // The round builders take no draw, so any generator gives the same shapes; the roles are read back from the label.
      expect(design, id).toEqual(buildArchetype(label.archetype, rolesOf(design), mulberry32(1)));
      expect(design.every((shape) => shape.type === "circle" && shape.cx === 0 && shape.cy === 0), id).toBe(true);
    }
  });

  it("the same id and cover give deeply equal labels, wear included", () => {
    for (const { id, kind, label } of roundLabels().slice(0, 60)) {
      const again = labelFor(id, { ...kind, colors: [...kind.colors] });

      expect(again, id).toEqual(label);
      expect(again.shapes.length, id).toBeGreaterThan(designSize(label.archetype));
    }
  });

  it("the wear takes nothing from the generator of the design: it has a generator of its own", () => {
    // A design draws once for itself and once for each swap of the shuffle: rim has two colours and makes 2 draws, rings three and 3.
    const checked = roundLabels().filter((entry) => entry.label.archetype !== "mono").slice(0, 40);
    expect(checked).toHaveLength(40);
    for (const { id, kind, label } of checked) {
      generators.made.length = 0;

      labelFor(id, kind);

      const [design, wear] = [hashSeed(id), hashSeed(`${id}:wear`)].map((seed) =>
        generators.made.filter((entry) => entry.seed === seed).reduce((sum, entry) => sum + entry.draws, 0),
      );
      expect(design, id).toBe(label.archetype === "rings" ? 3 : 2);
      expect(wear, id).toBeGreaterThan(0);
    }
  });

  // Pin, green from the start (a label without wear is smaller still): at most 32 grains, so a label has fewer than
  // about 70 shapes, and none has a filter, a mask, a blend mode or an opacity.
  it("a label has fewer than about 70 shapes, and none has a filter, a mask, a blend mode or an opacity", () => {
    const keys = new Set(["type", "cx", "cy", "r", "fill", "stroke", "strokeWidth", "points"]);
    for (const kind of KINDS) {
      for (const id of ids(200)) {
        const { archetype, shapes } = labelFor(id, kind);
        expect(shapes.length, `${id} ${archetype}`).toBeLessThan(70);
        for (const shape of shapes) for (const key of Object.keys(shape)) expect(keys.has(key), key).toBe(true);
      }
    }
  });

  // Pin, green from the start: a monochrome cover has one design and nothing about it is drawn at random.
  it("a monochrome palette gives mono and draws nothing from the generator of the id", () => {
    for (const id of ids(20)) {
      generators.made.length = 0;

      const label = labelFor(id, YELLOW);

      expect(label.archetype).toBe("mono");
      expect(designOf(label)).toEqual(buildArchetype("mono", YELLOW.colors, mulberry32(1)));
      const own = generators.made.filter((entry) => entry.seed === hashSeed(id));
      expect(own.reduce((sum, entry) => sum + entry.draws, 0), id).toBe(0);
    }
  });
});

/** Whether the unit-disc point (x, y) is painted by a shape. */
function paints(shape: Shape, x: number, y: number): boolean {
  if (shape.type === "circle") {
    const d = Math.hypot(x - shape.cx, y - shape.cy);
    return shape.fill !== null ? d <= shape.r : Math.abs(d - shape.r) <= (shape.strokeWidth ?? 0) / 2;
  }
  let inside = false;
  const points = shape.points;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [points[i] as [number, number], points[j] as [number, number]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The points a label is compared at: a grid over the unit disc, less the hole and the rim (as the measurement of the design did). */
const GRID = (() => {
  const n = 41;
  const points: [number, number][] = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const [x, y] = [((col + 0.5) / n) * 2 - 1, ((row + 0.5) / n) * 2 - 1];
      if (Math.hypot(x, y) > 0.16 && Math.hypot(x, y) < 0.87) points.push([x, y]);
    }
  }
  return points;
})();

/** The colour painted at each grid point when the label is turned by `degrees` (the last shape over a point wins). */
function raster(shapes: Shape[], degrees = 0): (string | null)[] {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return GRID.map(([gx, gy]) => {
    const [x, y] = [gx * cos + gy * sin, -gx * sin + gy * cos];
    let colour: string | null = null;
    for (const shape of shapes) if (paints(shape, x, y)) colour = (shape.fill ?? (shape as { stroke?: string }).stroke) as string;
    return colour;
  });
}

/** The share of the label that still differs from `first` at the best matching turn of `second`, in steps of 3 degrees. */
function bestMatch(first: Shape[], second: Shape[]): number {
  const base = raster(first);
  let best = 1;
  for (let degrees = 0; degrees < 360; degrees += 3) {
    const turned = raster(second, degrees);
    best = Math.min(best, base.filter((colour, i) => colour !== turned[i]).length / base.length);
  }
  return best;
}

/** The first label, over the ids, that has the design `name`: the kind of palette each design is chosen for. */
function labelOf(name: ArchetypeName, record: 1 | 2 = 1): { id: string; kind: Palette; label: Label } {
  const kind = name === "mono" ? YELLOW : isThree(name) ? PRIMARY : OCEAN;
  for (const id of ids(400)) {
    if (labelFor(id, kind).archetype === name) return { id, kind, label: labelFor(id, kind, record) };
  }
  throw new Error(`no id gives ${name}`);
}

/** The colour a shape is drawn in. */
const colourOf = (shape: Shape): string => (shape.fill ?? (shape as { stroke?: string }).stroke) as string;
const geometryOf = (shape: Shape) => ({ ...shape, fill: undefined, stroke: undefined });

/**
 * Whether `two` is `one` with the builder's colours moved by one role: the same shapes, each in the colour of the next
 * pick (the first pick's shapes in the second pick's colour, the last pick's in the first's). Which pick a shape takes
 * is read from the design built with named picks, so it does not depend on the order the shapes show them in.
 */
function movedByOneRole(name: ArchetypeName, one: Shape[], two: Shape[]): boolean {
  const named = ["pick0", "pick1", "pick2"];
  const picks = buildArchetype(name, named, mulberry32(1)).map((shape) => named.indexOf(colourOf(shape)));
  const count = Math.max(...picks) + 1;
  const colours: string[] = [];
  picks.forEach((pick, k) => (colours[pick] = colourOf(one[k]!)));
  return (
    one.length === two.length &&
    two.every(
      (shape, k) =>
        colourOf(shape) === colours[(picks[k]! + 1) % count] &&
        JSON.stringify(geometryOf(shape)) === JSON.stringify(geometryOf(one[k]!)),
    )
  );
}

describe("the second record of an album (R4-7)", () => {
  const OTHER: Record<string, ArchetypeName> = { split: "rim", rays: "stripes", thirds: "diagonal" };

  it("record 2 differs from record 1 at every turn, for each of the sixteen designs: at least 25 % of the label at the best matching turn", () => {
    for (const name of ARCHETYPES) {
      const first = labelOf(name, 1);
      const second = labelFor(first.id, first.kind, 2);

      expect(bestMatch(first.label.shapes, second.shapes), name).toBeGreaterThanOrEqual(0.25);
    }
  }, 30_000);

  it("moving the colours is used for thirteen designs and another design for split, rays and thirds only: rim, stripes and diagonal", () => {
    expect(Object.entries(OTHER)).toEqual([
      ["split", "rim"],
      ["rays", "stripes"],
      ["thirds", "diagonal"],
    ]);
    for (const name of ARCHETYPES) {
      const first = labelOf(name, 1);
      const second = labelFor(first.id, first.kind, 2);
      const [one, two] = [designOf(first.label), designOf(second)];
      const roles = rolesOf(one);

      expect(second.archetype, name).toBe(OTHER[name] ?? name);
      if (name in OTHER) {
        // Another design, with the colours of record 1 where they were.
        expect(rolesOf(two), name).toEqual(roles);
        expect(two, name).not.toEqual(one);
      } else {
        // The same design, the builder's colours moved by one role.
        expect(movedByOneRole(name, one, two), name).toBe(true);
      }
    }
  });

  // A control: the three designs that take another design are the ones whose colours, moved, give the same label turned.
  it.each([
    ["split", ["#aa3333", "#3333aa"]],
    ["rays", ["#aa3333", "#3333aa"]],
    ["thirds", ["#aa3333", "#3333aa", "#33aa33"]],
  ] as const)("a control: moving the colours of %s gives the same label turned, so the exception is proved and not assumed", (name, colours) => {
    const [one, two] = [
      buildArchetype(name, [...colours], mulberry32(7)),
      buildArchetype(name, [...colours.slice(1), colours[0]], mulberry32(7)),
    ];

    expect(bestMatch(one, two)).toBeLessThan(0.03);
  });

  it("record 2 uses the colours of record 1 and always the leading one (200 ids, each kind of palette)", () => {
    for (const kind of KINDS) {
      for (const id of ids(200)) {
        const [one, two] = [labelFor(id, kind, 1), labelFor(id, kind, 2)];

        expect(new Set(rolesOf(designOf(two))), `${id} ${one.archetype}`).toEqual(new Set(rolesOf(designOf(one))));
        expect(usedColors(two.shapes), `${id} ${two.archetype}`).toContain(kind.colors[0]);
      }
    }
  });

  it("record 1 is the label of before, for the 30 covers: the default and 1 are the same and give the same shapes as 5.73c and 5.73e", () => {
    // Pin, green from the start: the digest is the FNV hash of the JSON of the 30 labels, wear included, taken from the code of 5.73e.
    const labels = handOver.map((entry) => labelFor(entry.id, { colors: entry.colors, monochrome: entry.monochrome, families: entry.families }));
    const explicit = handOver.map((entry) =>
      labelFor(entry.id, { colors: entry.colors, monochrome: entry.monochrome, families: entry.families }, 1),
    );

    expect(hashSeed(JSON.stringify(labels))).toBe(450151736);
    expect(explicit).toEqual(labels);
  });

  it("two worn records are not worn in the same places", () => {
    for (const name of ["rim", "rings", "mono"] as const) {
      let checked = 0;
      for (const id of ids(400)) {
        const kind = name === "mono" ? YELLOW : name === "rings" ? PRIMARY : OCEAN;
        const one = labelFor(id, kind, 1);
        if (one.archetype !== name) continue;
        const two = labelFor(id, kind, 2);
        const [wearOne, wearTwo] = [one, two].map((label) =>
          label.shapes.slice(designSize(name)).map((shape) => JSON.stringify(shape.type === "circle" ? [shape.cx, shape.cy, shape.r] : shape.points)),
        ) as [string[], string[]];

        expect(two.archetype, id).toBe(name);
        expect(wearOne.length, id).toBeGreaterThan(0);
        expect(wearTwo.length, id).toBeGreaterThan(0);
        expect(wearOne.filter((grain) => wearTwo.includes(grain)), id).toHaveLength(0);
        if (++checked === 15) break;
      }
      expect(checked, name).toBe(15);
    }
  });

  it("is deterministic: the same id and cover give the same second label", () => {
    for (const kind of KINDS) {
      expect(labelFor("4aawyAB9vmqN3uQ7FjRGTy", { ...kind, colors: [...kind.colors] }, 2)).toEqual(
        labelFor("4aawyAB9vmqN3uQ7FjRGTy", kind, 2),
      );
    }
  });
});

describe("archetypes", () => {
  type Polygon = Extract<Shape, { type: "polygon" }>;
  const build = (name: ArchetypeName, colors: string[] = FOREST.colors) =>
    buildArchetype(name, colors, mulberry32(7));
  const polygons = (shapes: Shape[]) => shapes.filter((shape): shape is Polygon => shape.type === "polygon");
  const extent = (shape: Polygon, axis: 0 | 1) => {
    const values = shape.points.map((point) => point[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  };
  /** The point of the unit circle at an angle in degrees, 0 up and clockwise. */
  const at = (degrees: number): [number, number] => [
    Math.sin((degrees * Math.PI) / 180),
    -Math.cos((degrees * Math.PI) / 180),
  ];
  const expectPoint = (actual: [number, number] | undefined, expected: [number, number]) => {
    expect(actual?.[0]).toBeCloseTo(expected[0], 12);
    expect(actual?.[1]).toBeCloseTo(expected[1], 12);
  };
  const [c0, c1, c2] = FOREST.colors as [string, string, string];

  it("builds each of the sixteen inside the disc", () => {
    for (const name of ARCHETYPES) {
      const shapes = build(name);
      expect(shapes.length).toBeGreaterThan(1);
      expect(shapes.every(insideDisc)).toBe(true);
    }
  });

  it("every three-colour design shows its three colours", () => {
    for (const name of THREE) expect(new Set(rolesOf(build(name))), name).toEqual(new Set([c0, c1, c2]));
  });

  it("the two lists and mono make the sixteen, in the order of the design", () => {
    expect([...THREE]).toEqual([
      "rings",
      "quadrants",
      "band",
      "horizon",
      "sunrise",
      "crescent",
      "thirds",
      "diagonal",
      "segments",
    ]);
    expect([...TWO]).toEqual(["split", "rim", "rays", "stripes", "halftone", "lines"]);
    expect([...ARCHETYPES]).toEqual([...THREE, ...TWO, "mono"]);
  });

  // Pin, green from the start and written before the change: the ten designs of before build the same shapes.
  // The digest is the FNV hash of the JSON of every shape, taken from the code of 5.71 with the colours
  // #aa0000, #00aa00 and #0000aa and the generator `mulberry32(7)`.
  it.each([
    ["split", 2, 1048948228],
    ["rings", 4, 2925226840],
    ["rim", 2, 3945622291],
    ["rays", 6, 959264210],
    ["stripes", 4, 1840171265],
    ["quadrants", 5, 555545215],
    ["halftone", 46, 2222081571],
    ["band", 4, 2488991173],
    ["mono", 2, 2867901879],
    ["lines", 7, 117313323],
  ] as const)("the ten old designs build the same shapes as before: %s", (name, count, digest) => {
    const shapes = buildArchetype(name, ["#aa0000", "#00aa00", "#0000aa"], mulberry32(7));

    expect(shapes).toHaveLength(count);
    expect(hashSeed(JSON.stringify(shapes))).toBe(digest);
  });

  // Pin, green from the start: the off-centre circles and the dash of the prototype are rejected.
  it("the circles of rim, rings and mono are centred at exactly (0, 0)", () => {
    for (const name of ["rim", "rings", "mono"] as const) {
      const shapes = build(name);
      expect(shapes.length).toBeGreaterThanOrEqual(2);
      for (const shape of shapes) expect(shape).toMatchObject({ type: "circle", cx: 0, cy: 0 });
    }
    for (const id of ids(50)) {
      for (const kind of [OCEAN, FOREST, YELLOW, PRIMARY]) {
        const label = labelFor(id, kind);
        if (!isRound(label.archetype)) continue;
        // The design; the grains of its wear come after it and are not concentric.
        for (const shape of designOf(label)) expect(shape).toMatchObject({ type: "circle", cx: 0, cy: 0 });
      }
    }
  });

  it("split: two halves", () => {
    const [top, bottom] = [build("split")[0]!, polygons(build("split"))[0]!];
    expect(top).toMatchObject({ type: "circle", r: 1 });
    expect(extent(bottom, 1)[0]).toBeCloseTo(0, 9);
    expect(extent(bottom, 1)[1]).toBeCloseTo(1, 9);
  });

  it("rays: five of them", () => {
    expect(polygons(build("rays"))).toHaveLength(5);
  });

  it("stripes: three vertical ones", () => {
    const stripes = polygons(build("stripes"));
    expect(stripes).toHaveLength(3);
    for (const stripe of stripes) expect(extent(stripe, 0)[1] - extent(stripe, 0)[0]).toBeLessThan(0.15);
  });

  it("quadrants: four", () => {
    expect(polygons(build("quadrants"))).toHaveLength(4);
  });

  it("halftone: dots that shrink toward the rim", () => {
    const dots = build("halftone").filter((shape) => shape.type === "circle").slice(1);
    const radius = (dot: Shape) => (dot.type === "circle" ? dot.r : 0);
    const centre = dots.find((dot) => dot.type === "circle" && dot.cx === 0 && dot.cy === 0)!;
    const outer = dots.reduce((far, dot) =>
      dot.type === "circle" && far.type === "circle" && Math.hypot(dot.cx, dot.cy) > Math.hypot(far.cx, far.cy) ? dot : far,
    );
    expect(dots.length).toBeGreaterThan(20);
    expect(radius(centre)).toBeGreaterThan(radius(outer));
  });

  it("band: a band across the middle", () => {
    const widest = polygons(build("band")).at(-1)!;
    expect(extent(widest, 1)[0]).toBeCloseTo(-0.24, 9);
    expect(extent(widest, 1)[1]).toBeCloseTo(0.24, 9);
  });

  it("mono: one colour and a fine line in the second", () => {
    const [base, line] = buildArchetype("mono", YELLOW.colors, mulberry32(7));
    expect(base).toMatchObject({ fill: YELLOW.colors[0] });
    expect(line).toMatchObject({ fill: null, stroke: YELLOW.colors[1] });
    expect(line).toMatchObject({ type: "circle" });
    expect(line?.type === "circle" ? (line.strokeWidth ?? 1) : 1).toBeLessThanOrEqual(0.04);
  });

  it("lines: in the lower half, thickening toward the rim", () => {
    const lines = polygons(build("lines"));
    const heights = lines.map((line) => extent(line, 1)[1] - extent(line, 1)[0]);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(extent(line, 1)[0]).toBeGreaterThanOrEqual(0.1);
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeGreaterThan(heights[i - 1]!);
  });

  // The six designs of 5.73c, with the numbers of the table of R4-3 (unit disc, y down, 0 degrees up and clockwise).
  it("horizon: a field across the lower part and a thin band above its edge", () => {
    const shapes = build("horizon");
    const [field, band] = polygons(shapes) as [Polygon, Polygon];

    expect(shapes).toHaveLength(3);
    expect(shapes[0]).toMatchObject({ type: "circle", cx: 0, cy: 0, r: 1, fill: c0 });
    expect(field.fill).toBe(c1);
    expect(extent(field, 1)[0]).toBeCloseTo(0.08, 9);
    expect(extent(field, 1)[1]).toBeCloseTo(1, 9);
    expect(band.fill).toBe(c2);
    expect(extent(band, 1)[0]).toBeCloseTo(-0.1, 9);
    expect(extent(band, 1)[1]).toBeCloseTo(0.08, 9);
  });

  it("sunrise: a circle low on the disc, its lower half covered by a field", () => {
    const shapes = build("sunrise");
    const field = shapes[2] as Polygon;

    expect(shapes).toHaveLength(3);
    expect(shapes[0]).toMatchObject({ type: "circle", cx: 0, cy: 0, r: 1, fill: c0 });
    expect(shapes[1]).toEqual({ type: "circle", cx: 0, cy: 0.2, r: 0.56, fill: c1 });
    expect(field).toMatchObject({ type: "polygon", fill: c2 });
    expect(extent(field, 1)[0]).toBeCloseTo(0.2, 9);
    expect(extent(field, 1)[1]).toBeCloseTo(1, 9);
  });

  it("crescent: a large circle off the centre with a smaller one inside it", () => {
    expect(build("crescent")).toEqual([
      { type: "circle", cx: 0, cy: 0, r: 1, fill: c0 },
      { type: "circle", cx: 0.2, cy: 0, r: 0.74, fill: c1 },
      { type: "circle", cx: 0.4, cy: 0, r: 0.4, fill: c2 },
    ]);
  });

  it("thirds: two 120 degree wedges beside each other at an angle the seed gives", () => {
    const turn = mulberry32(7)() * 120;
    const shapes = build("thirds");
    const [first, second] = polygons(shapes) as [Polygon, Polygon];

    expect(shapes).toHaveLength(3);
    expect([first.fill, second.fill]).toEqual([c1, c2]);
    expect(first.points[0]).toEqual([0, 0]);
    expectPoint(first.points[1], at(turn));
    expectPoint(first.points.at(-1), at(turn + 120));
    expect(second.points[0]).toEqual([0, 0]);
    expectPoint(second.points[1], at(turn + 120));
    expectPoint(second.points.at(-1), at(turn + 240));
    // The angle comes from the generator of the album, so two albums differ.
    const turns = new Set(
      ids(10).map((id) => polygons(buildArchetype("thirds", FOREST.colors, mulberry32(hashSeed(id))))[0]!.points[1]![0]),
    );
    expect(turns.size).toBeGreaterThan(5);
  });

  it("diagonal: two strips at 45 degrees, one on each side of the centre", () => {
    const shapes = build("diagonal");
    const [near, far] = polygons(shapes) as [Polygon, Polygon];
    // Turning every point back by 45 degrees gives the two horizontal strips of the table.
    const heights = (shape: Polygon) => {
      const ys = shape.points.map(([x, y]) => (y - x) / Math.SQRT2);
      return [Math.min(...ys), Math.max(...ys)] as const;
    };

    expect(shapes).toHaveLength(3);
    expect([near.fill, far.fill]).toEqual([c1, c2]);
    expect(heights(near)[0]).toBeCloseTo(-0.46, 9);
    expect(heights(near)[1]).toBeCloseTo(-0.12, 9);
    expect(heights(far)[0]).toBeCloseTo(0.12, 9);
    expect(heights(far)[1]).toBeCloseTo(0.46, 9);
    // They are turned: a horizontal strip of thickness 0.34 would not reach 0.5 along y.
    expect(extent(near, 1)[1] - extent(near, 1)[0]).toBeGreaterThan(0.5);
  });

  it("segments: six narrow 30 degree wedges around a central circle", () => {
    const shapes = build("segments");
    const wedges = polygons(shapes);

    expect(shapes).toHaveLength(8);
    expect(shapes[0]).toMatchObject({ type: "circle", cx: 0, cy: 0, r: 1, fill: c0 });
    expect(wedges).toHaveLength(6);
    wedges.forEach((wedge, i) => {
      expect(wedge.fill).toBe(c1);
      expect(wedge.points[0]).toEqual([0, 0]);
      expectPoint(wedge.points[1], at(60 * i));
      expectPoint(wedge.points.at(-1), at(60 * i + 30));
    });
    expect(shapes[7]).toEqual({ type: "circle", cx: 0, cy: 0, r: 0.66, fill: c2 });
  });
});
