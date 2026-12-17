import type { Shape } from "./archetypes";
import { hashSeed, mulberry32 } from "./seed";

/**
 * The wear of the labels (R4-4, R4-8): a few tiny, irregular scuffs over the design, almost transparent, black on a light
 * field and white on a dark one. On a round design, the same at every turn, they are all that shows the turn; on the
 * others they are fainter still. Pure: the same album id always gives the same grains, from a generator of its own that
 * the design never touches.
 */
export interface Grain {
  x: number;
  y: number;
  r: number;
}

/** The grains of one tone. The opacity is the group's, not each grain's: grains that overlap do not add up. */
export interface Wear {
  fill: "#000000" | "#ffffff";
  opacity: number;
  grains: Grain[];
}

/** How strong the wear is: option C of `wear-v2`, the faintest of the three the maintainer saw (2026-12-17). */
const OPACITY = {
  round: { black: 0.07, white: 0.0315 },
  other: { black: 0.04, white: 0.018 },
} as const;

/** The radius of the scuff's main grain, as a share of the label's. */
const R0 = 0.026;
const SCUFFS = 4;
/** A grain whose far edge reaches this radius is dropped whole, so that none touches the ring. */
const EDGE = 0.9;
/** A second group of scuffs lies this many radians from the first. */
const GROUPS_APART = 2.2;
/** Under this luminance (of 255) black would not show on a field, so the grain is white. Compared in thousandths. */
const DARK = 32_000;

/**
 * Four scuffs, each a few overlapping grains and a few specks: the steps of `wear3.py` in their order. Scuffs 0 and 1 lie
 * round one angle and 2 and 3 round another, so the wear is uneven. The first grain of every scuff is its centre.
 */
export function scuffsOf(albumId: string): Grain[][] {
  const rng = mulberry32(hashSeed(`${albumId}:wear`));
  const u = (lo: number, hi: number) => lo + (hi - lo) * rng();
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const group = u(0, 2 * Math.PI);

  return Array.from({ length: SCUFFS }, (_, index) => {
    const turn = (index < 2 ? group : group + GROUPS_APART) + u(-0.5, 0.5);
    const distance = u(0.4, 0.84);
    let [x, y] = [Math.cos(turn) * distance, Math.sin(turn) * distance];
    let heading = u(0, 2 * Math.PI);
    const grains: Grain[] = [];
    for (let left = int(2, 5); left > 0; left--) {
      grains.push({ x, y, r: R0 * u(0.55, 1.15) });
      heading += u(-1, 1);
      const step = R0 * u(0.8, 1.5);
      x += Math.cos(heading) * step;
      y += Math.sin(heading) * step;
    }
    for (let left = int(1, 3); left > 0; left--) {
      const around = u(0, 2 * Math.PI);
      const apart = R0 * u(2.2, 4);
      grains.push({ x: x + Math.cos(around) * apart, y: y + Math.sin(around) * apart, r: R0 * u(0.28, 0.45) });
    }
    return grains.filter((grain) => Math.hypot(grain.x, grain.y) + grain.r < EDGE);
  });
}

/** Whether a point is on a shape. */
function holds(shape: Shape, x: number, y: number): boolean {
  if (shape.type === "circle") {
    const distance = Math.hypot(x - shape.cx, y - shape.cy);
    return shape.fill !== null ? distance <= shape.r : Math.abs(distance - shape.r) <= (shape.strokeWidth ?? 0) / 2;
  }
  let inside = false;
  shape.points.forEach(([ax, ay], index) => {
    const [bx, by] = shape.points.at(index - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

/** Whether the colour that shows at a point of the design, the one of the shape on top, is too dark for black. */
function isDark(shapes: Shape[], x: number, y: number): boolean {
  const top = [...shapes].reverse().find((shape) => holds(shape, x, y)) ?? shapes[0]!;
  const hex = (top.fill ?? (top as { stroke?: string }).stroke)!;
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
  // 0.299 R + 0.587 G + 0.114 B in whole thousandths, so that a luminance of exactly 32 is not lost to rounding.
  return 299 * r + 587 * g + 114 * b < DARK;
}

/** The wear of a design, to draw over its shapes: its grains by the tone that shows at the centre of each. */
export function wearOf(albumId: string, shapes: Shape[], strength: keyof typeof OPACITY): Wear[] {
  const grains = scuffsOf(albumId).flat();
  const onDark = new Set(grains.filter((grain) => isDark(shapes, grain.x, grain.y)));
  const groups: Wear[] = [
    { fill: "#000000", opacity: OPACITY[strength].black, grains: grains.filter((grain) => !onDark.has(grain)) },
    { fill: "#ffffff", opacity: OPACITY[strength].white, grains: grains.filter((grain) => onDark.has(grain)) },
  ];
  return groups.filter((group) => group.grains.length > 0);
}
