import { ARCHETYPES, buildArchetype, labelFor, type Shape } from "./archetypes";
import type { Palette } from "./palette";
import { mulberry32 } from "./seed";

const FOREST: Palette = { colors: ["#2f5d3a", "#ddcfa0", "#9c7a3c"], monochrome: false, families: 1 };
const OCEAN: Palette = { colors: ["#ebe3cf", "#284d8f"], monochrome: false, families: 1 };
const YELLOW: Palette = { colors: ["#eecd3b", "#b49a28"], monochrome: true, families: 1 };

const ids = (count: number) => Array.from({ length: count }, (_, i) => `album-${i}-${i * 7919}`);

/** The palettes the 200 ids cycle through: every eighth cover is near-monochrome. */
const paletteFor = (index: number): Palette =>
  index % 8 === 0 ? YELLOW : index % 2 === 0 ? FOREST : OCEAN;

const usedColors = (shapes: Shape[]) =>
  shapes.flatMap((shape) =>
    shape.type === "circle" ? [shape.fill, shape.stroke] : [shape.fill],
  );

const insideDisc = (shape: Shape) =>
  shape.type === "circle"
    ? Math.hypot(shape.cx, shape.cy) + shape.r + (shape.strokeWidth ?? 0) / 2 <= 1 + 1e-9
    : shape.points.every(([x, y]) => Math.hypot(x, y) <= 1 + 1e-9);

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

  it("reaches all ten archetypes over 200 ids, none above 25 percent", () => {
    const counts = new Map<string, number>();
    ids(200).forEach((id, index) => {
      const { archetype } = labelFor(id, paletteFor(index));
      counts.set(archetype, (counts.get(archetype) ?? 0) + 1);
    });

    expect([...counts.keys()].sort()).toEqual([...ARCHETYPES].sort());
    for (const count of counts.values()) expect(count / 200).toBeLessThanOrEqual(0.25);
  });

  it("uses mono for near-monochrome palettes and for nothing else", () => {
    ids(200).forEach((id, index) => {
      const palette = paletteFor(index);
      expect(labelFor(id, palette).archetype === "mono").toBe(palette.monochrome);
    });
  });

  it("uses only colours of the palette", () => {
    ids(200).forEach((id, index) => {
      const palette = paletteFor(index);
      for (const color of usedColors(labelFor(id, palette).shapes)) {
        if (color !== undefined && color !== null) expect(palette.colors).toContain(color);
      }
    });
  });

  it("keeps every shape inside the disc", () => {
    ids(200).forEach((id, index) => {
      for (const shape of labelFor(id, paletteFor(index)).shapes) expect(insideDisc(shape)).toBe(true);
    });
  });

  it("starts with the full disc and carries no text", () => {
    for (const id of ids(30)) {
      const { shapes } = labelFor(id, FOREST);
      expect(shapes[0]).toMatchObject({ type: "circle", cx: 0, cy: 0, r: 1 });
      expect(shapes.every((shape) => shape.type === "circle" || shape.type === "polygon")).toBe(true);
    }
  });

  it("copes with a palette of a single colour", () => {
    const label = labelFor("a1", { colors: ["#444444"], monochrome: false, families: 1 });

    expect(label.shapes.length).toBeGreaterThan(0);
  });
});

describe("archetypes", () => {
  const build = (name: (typeof ARCHETYPES)[number]) =>
    buildArchetype(name, FOREST.colors, mulberry32(7));
  const polygons = (shapes: Shape[]) =>
    shapes.filter((shape): shape is Extract<Shape, { type: "polygon" }> => shape.type === "polygon");
  const extent = (shape: Extract<Shape, { type: "polygon" }>, axis: 0 | 1) => {
    const values = shape.points.map((point) => point[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  };

  it("builds each of the ten inside the disc", () => {
    for (const name of ARCHETYPES) {
      const shapes = build(name);
      expect(shapes.length).toBeGreaterThan(1);
      expect(shapes.every(insideDisc)).toBe(true);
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
});
