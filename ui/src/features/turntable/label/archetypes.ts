import type { Palette } from "./palette";
import { hashSeed, mulberry32 } from "./seed";
import { wearOf } from "./wear";

/**
 * Printed-label designs for the centre of the record (design: "Centre label").
 * Each one returns shapes in a unit disc: the centre is (0, 0), the radius is 1
 * and y grows downward. A label never carries text.
 */
export type Shape =
  | { type: "circle"; cx: number; cy: number; r: number; fill: string | null; stroke?: string; strokeWidth?: number }
  | { type: "polygon"; points: [number, number][]; fill: string };

/**
 * The designs that show three colours, in the order the seed picks from them (R4-1): the order is part of the
 * contract, with the one of `TWO` and the draws of `labelFor`.
 */
export const THREE = [
  "rings",
  "quadrants",
  "band",
  "horizon",
  "sunrise",
  "crescent",
  "thirds",
  "diagonal",
  "segments",
] as const;
/** The designs that show two colours: the first two of the palette. */
export const TWO = ["split", "rim", "rays", "stripes", "halftone", "lines"] as const;
/** The sixteen designs: `mono` is chosen for a monochrome palette and for no other. */
export const ARCHETYPES = [...THREE, ...TWO, "mono"] as const;
export type ArchetypeName = (typeof ARCHETYPES)[number];

/** The fully round designs, the only ones that wear (R4-4): all their circles are centred on the label. */
const ROUND: readonly ArchetypeName[] = ["rim", "rings", "mono"];

export interface Label {
  archetype: ArchetypeName;
  /** Back to front; the first shape is always the full disc. A round design's wear comes last. */
  shapes: Shape[];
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

/** A filled circle anywhere on the disc (`disc` is the one centred on it). */
const ball = (cx: number, cy: number, r: number, fill: string): Shape => ({ type: "circle", cx, cy, r, fill });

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
  quadrants: (pick) => [
    disc(pick(0)),
    wedge(0, 90, pick(1)),
    wedge(90, 180, pick(0)),
    wedge(180, 270, pick(1)),
    wedge(270, 360, pick(2)),
  ],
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
  // A circle low on the disc, its lower half covered by a field: a sun on a horizon.
  sunrise: (pick) => [disc(pick(0)), ball(0, 0.2, 0.56, pick(1)), strip("y", 0.2, 1, pick(2))],
  // A large circle off the centre with a smaller one inside it.
  crescent: (pick) => [disc(pick(0)), ball(0.2, 0, 0.74, pick(1)), ball(0.4, 0, 0.4, pick(2))],
  // Two 120 degree wedges of two colours beside each other, the first colour keeping the rest, at the seed's angle.
  thirds: (pick, rng) => {
    const turn = rng() * 120;
    return [disc(pick(0)), wedge(turn, turn + 120, pick(1)), wedge(turn + 120, turn + 240, pick(2))];
  },
  // Two strips at 45 degrees, one on each side of the centre.
  diagonal: (pick) => [
    disc(pick(0)),
    turned(strip("y", -0.46, -0.12, pick(1))),
    turned(strip("y", 0.12, 0.46, pick(2))),
  ],
  // Six narrow wedges around a central circle.
  segments: (pick) => [
    disc(pick(0)),
    ...Array.from({ length: 6 }, (_, i) => wedge(i * 60, i * 60 + 30, pick(1))),
    ball(0, 0, 0.66, pick(2)),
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
 * The designs a palette may have, in the order the seed picks from them (R4-1): three colours in two families or more
 * only take a three-colour design, three colours in one family or none take those and then the two-colour ones, and
 * fewer than three colours take a two-colour design.
 */
function allowed(palette: Palette): readonly ArchetypeName[] {
  if (palette.colors.length < 3) return TWO;
  return palette.families >= 2 ? THREE : [...THREE, ...TWO];
}

/**
 * The label for an album: the design, the colour roles and the small
 * variations all come from the album id, so the same id and cover always give
 * the same label. A near-monochrome cover always gets `mono`, and no other
 * cover does. One generator does it all, in this order: the design (one draw),
 * the colour roles (a shuffle over all three colours for a three-colour design
 * and over the first two for a two-colour one, so that design always holds the
 * leading colour) and then the builder's own draws. A round design is then
 * worn: its shapes are followed by the grains of `wearOf`, which has its own
 * generator and so changes neither the design nor the colour roles.
 */
export function labelFor(albumId: string, palette: Palette): Label {
  const rng = mulberry32(hashSeed(albumId));
  if (palette.monochrome) return worn({ archetype: "mono", shapes: buildArchetype("mono", palette.colors, rng) }, albumId);

  const names = allowed(palette);
  const archetype = names[Math.floor(rng() * names.length)] as ArchetypeName;
  const colors = (THREE as readonly string[]).includes(archetype) ? [...palette.colors] : palette.colors.slice(0, 2);
  for (let i = colors.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [colors[i], colors[j]] = [colors[j] as string, colors[i] as string];
  }
  return worn({ archetype, shapes: buildArchetype(archetype, colors, rng) }, albumId);
}

/** The label with its wear after the design when the design is a round one, and as it is otherwise. */
function worn(label: Label, albumId: string): Label {
  if (!ROUND.includes(label.archetype)) return label;
  return { ...label, shapes: [...label.shapes, ...wearOf(albumId, label.shapes)] };
}
