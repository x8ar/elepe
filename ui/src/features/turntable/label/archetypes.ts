import type { Palette } from "./palette";
import { hashSeed, mulberry32 } from "./seed";
import { wearOf, type Wear } from "./wear";

/**
 * Printed-label designs for the centre of the record (design: "Centre label").
 * Each one returns shapes in a unit disc: the centre is (0, 0), the radius is 1
 * and y grows downward. A label never carries text.
 */
export type Shape =
  | { type: "circle"; cx: number; cy: number; r: number; fill: string | null; stroke?: string; strokeWidth?: number }
  | { type: "polygon"; points: [number, number][]; fill: string };

/** The designs that show three colours. */
export const THREE = ["rings", "band", "horizon", "diagonal", "segments"] as const;
/** The designs that show two colours, the first two of the palette, in the order the seed picks from them. */
export const TWO = ["split", "rim", "rays", "stripes", "halftone", "lines"] as const;
/** The twelve designs: `mono` is chosen for a monochrome palette and for no other. */
export const ARCHETYPES = [...THREE, ...TWO, "mono"] as const;
export type ArchetypeName = (typeof ARCHETYPES)[number];

/**
 * The places of the draw of a three-colour design. There are nine, as when there were nine designs: the four that were
 * removed (R4-9) left their places to designs that stay, so that no other album changed its label. The order is part
 * of the contract, with the one of `TWO` and the draws of `labelFor`.
 */
const THREE_PLACES: readonly ArchetypeName[] = [
  "rings",
  "horizon",
  "band",
  "horizon",
  "diagonal",
  "band",
  "segments",
  "diagonal",
  "segments",
];

/** The fully round designs: the same at every turn but for their wear, which is the stronger one (R4-8). */
const ROUND: readonly ArchetypeName[] = ["rim", "rings", "mono"];

export interface Label {
  archetype: ArchetypeName;
  /** Back to front; the first shape is always the full disc. */
  shapes: Shape[];
  /** Drawn over the shapes, one group for each tone. */
  wear: Wear[];
}

type Rng = () => number;
/** Builds the shapes of one design from the (already ordered) colours. */
type Build = (pick: (index: number) => string, rng: Rng) => Shape[];

/** Points along an arc of the unit circle, from `from` to `to` degrees (0 is up, clockwise). */
function arc(from: number, to: number): [number, number][] {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 3));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [Math.sin(angle), -Math.cos(angle)];
  });
}

const disc = (fill: string, r = 1): Shape => ({ type: "circle", cx: 0, cy: 0, r, fill });

/** The part of the unit disc between two parallel lines, horizontal (y) or vertical (x). */
function strip(axis: "x" | "y", lo: number, hi: number, fill: string): Shape {
  const half = (t: number) => Math.sqrt(Math.max(0, 1 - t * t));
  const steps = 24;
  const ts = Array.from({ length: steps + 1 }, (_, i) => lo + ((hi - lo) * i) / steps);
  const side = (sign: 1 | -1, list: number[]): [number, number][] =>
    list.map((t) => (axis === "y" ? [sign * half(t), t] : [t, sign * half(t)]));
  return { type: "polygon", points: [...side(1, ts), ...side(-1, [...ts].reverse())], fill };
}

/** A pie slice of the unit disc between two angles in degrees. */
const wedge = (from: number, to: number, fill: string): Shape => ({
  type: "polygon",
  points: [[0, 0], ...arc(from, to)],
  fill,
});

/** A shape turned by 45 degrees about the centre of the disc, point by point (x, y) to ((x - y) / sqrt 2, (x + y) / sqrt 2). */
const turned = (shape: Shape): Shape =>
  shape.type === "polygon"
    ? { ...shape, points: shape.points.map(([x, y]) => [(x - y) * Math.SQRT1_2, (x + y) * Math.SQRT1_2]) }
    : shape;

const BUILDS: Record<ArchetypeName, Build> = {
  // Two halves, one colour each.
  split: (pick) => [disc(pick(0)), strip("y", 0, 1, pick(1))],
  // Concentric rings, colours alternating.
  rings: (pick) => [disc(pick(0)), disc(pick(1), 0.72), disc(pick(2), 0.5), disc(pick(1), 0.26)],
  // A wide rim around a plain centre.
  rim: (pick) => [disc(pick(0)), disc(pick(1), 0.78)],
  // Five rays from the centre, turned by the seed.
  rays: (pick, rng) => {
    const turn = rng() * 72;
    return [
      disc(pick(0)),
      ...Array.from({ length: 5 }, (_, i) => wedge(turn + i * 72, turn + i * 72 + 36, pick(1))),
    ];
  },
  // Three vertical stripes toward one side.
  stripes: (pick, rng) => {
    const side = rng() < 0.5 ? 1 : -1;
    return [
      disc(pick(0)),
      ...[0.28, 0.5, 0.72].map((centre) => {
        const [lo, hi] = [side * (centre - 0.05), side * (centre + 0.05)];
        return strip("x", Math.min(lo, hi), Math.max(lo, hi), pick(1));
      }),
    ];
  },
  // A grid of dots that grow toward the centre.
  halftone: (pick) => {
    const dots: Shape[] = [];
    for (let row = -3; row <= 3; row++) {
      for (let col = -3; col <= 3; col++) {
        const [cx, cy] = [col * 0.25, row * 0.25];
        const r = 0.115 * (1 - Math.hypot(cx, cy) / 1.1);
        if (Math.hypot(cx, cy) + r <= 1) dots.push({ type: "circle", cx, cy, r, fill: pick(1) });
      }
    }
    return [disc(pick(0)), ...dots];
  },
  // A horizontal band across the middle, edged by two thin lines.
  band: (pick) => [
    disc(pick(0)),
    strip("y", -0.3, -0.24, pick(2)),
    strip("y", 0.24, 0.3, pick(2)),
    strip("y", -0.24, 0.24, pick(1)),
  ],
  // One colour with a fine darker line; the darker tone is the second colour.
  mono: (pick) => [
    disc(pick(0)),
    { type: "circle", cx: 0, cy: 0, r: 0.62, fill: null, stroke: pick(1), strokeWidth: 0.02 },
  ],
  // A field across the lower part with a thin band above its edge.
  horizon: (pick) => [disc(pick(0)), strip("y", 0.08, 1, pick(1)), strip("y", -0.1, 0.08, pick(2))],
  // Two strips at 45 degrees, one on each side of the centre.
  diagonal: (pick) => [
    disc(pick(0)),
    turned(strip("y", -0.46, -0.12, pick(1))),
    turned(strip("y", 0.12, 0.46, pick(2))),
  ],
  // Eight parts of two colours around a central circle: four wedges and the disc between them.
  segments: (pick) => [
    disc(pick(0)),
    ...Array.from({ length: 4 }, (_, i) => wedge(i * 90, i * 90 + 45, pick(1))),
    disc(pick(2), 0.66),
  ],
  // Stripes in the lower half that thicken toward the rim.
  lines: (pick) => [
    disc(pick(0)),
    ...Array.from({ length: 6 }, (_, i) => {
      const top = 0.12 + i * 0.15;
      return strip("y", top, top + 0.03 + i * 0.012, pick(1));
    }),
  ],
};

/** Builds one design directly (the seed picks the design in `labelFor`). */
export function buildArchetype(name: ArchetypeName, colors: string[], rng: Rng): Shape[] {
  return BUILDS[name]((index) => colors[index % colors.length] as string, rng);
}

/**
 * The places of the draw for a palette, in the order the seed picks from them (R4-1): three colours in two families or more
 * only take a three-colour design, three colours in one family or none take those and then the two-colour ones, and
 * fewer than three colours take a two-colour design.
 */
function allowed(palette: Palette): readonly ArchetypeName[] {
  if (palette.colors.length < 3) return TWO;
  return palette.families >= 2 ? THREE_PLACES : [...THREE_PLACES, ...TWO];
}

/** The two physical records of an album, two sides each (R4-7): A and B are the first, C and D the second. */
export type RecordNumber = 1 | 2;

/**
 * The two designs whose colours, moved by one role, give the same label turned (a half turn, one ray), each with the
 * design the second record takes instead.
 */
const SECOND_DESIGN: Partial<Record<ArchetypeName, ArchetypeName>> = { split: "rim", rays: "stripes" };

/** The colours with each moved to the next role: the builder gets [c1, c2, c0] (or [c1, c0]) where record 1 gets [c0, c1, c2]. */
const moved = (colors: string[]): string[] => [...colors.slice(1), ...colors.slice(0, 1)];

/**
 * The label for an album: the design, the colour roles and the small
 * variations all come from the album id, so the same id and cover always give
 * the same label. A near-monochrome cover always gets `mono`, and no other
 * cover does. One generator does it all, in this order: the design (one draw),
 * the colour roles (a shuffle over all three colours for a three-colour design
 * and over the first two for a two-colour one, so that design always holds the
 * leading colour) and then the builder's own draws. Every label is then worn,
 * with the grains of `wearOf`, which has its own generator and so changes
 * neither the design nor the colour roles.
 *
 * The second record of an album (R4-7) has its own label from the same draws: the same design with its colours
 * moved by one role, so the geometry is the same and the leading colour is still on the label, or, for `split` and
 * `rays` only (moving their colours gives the same label turned), another two-colour design with the colours of record 1
 * where they were. Its wear is seeded apart, so the two records are not worn in the same places.
 */
export function labelFor(albumId: string, palette: Palette, record: RecordNumber = 1): Label {
  const rng = mulberry32(hashSeed(albumId));
  if (palette.monochrome) {
    const colors = record === 2 ? moved(palette.colors) : palette.colors;
    return worn({ archetype: "mono", shapes: buildArchetype("mono", colors, rng) }, albumId, record);
  }

  const names = allowed(palette);
  const archetype = names[Math.floor(rng() * names.length)] as ArchetypeName;
  const colors = (THREE as readonly string[]).includes(archetype) ? [...palette.colors] : palette.colors.slice(0, 2);
  for (let i = colors.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [colors[i], colors[j]] = [colors[j] as string, colors[i] as string];
  }
  if (record === 1) return worn({ archetype, shapes: buildArchetype(archetype, colors, rng) }, albumId, record);
  const other = SECOND_DESIGN[archetype];
  if (other !== undefined) {
    return worn({ archetype: other, shapes: buildArchetype(other, colors, rng) }, albumId, record);
  }
  return worn({ archetype, shapes: buildArchetype(archetype, moved(colors), rng) }, albumId, record);
}

/** The design with its wear. */
function worn(design: Omit<Label, "wear">, albumId: string, record: RecordNumber): Label {
  const seed = record === 1 ? albumId : `${albumId}:2`;
  return { ...design, wear: wearOf(seed, design.shapes, ROUND.includes(design.archetype) ? "round" : "other") };
}
