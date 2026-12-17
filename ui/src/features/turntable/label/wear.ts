import type { Shape } from "./archetypes";
import { hashSeed, mulberry32 } from "./seed";

/**
 * The wear of the round labels (R4-4): a few tiny, irregular scuffs, drawn as ordinary vector shapes in the worn tone of
 * the field each lies on, so that a label which is the same at every turn shows its turn. Pure: the same album id
 * always gives the same grains, from a generator of its own that the design never touches. The approved strength is
 * level `a` of the prototype (`wear3.py`), "very subtle": four scuffs, 20 % darker.
 */
export interface Grain {
  x: number;
  y: number;
  r: number;
}

/** A band of the label between two radii, in one colour. */
export interface Field {
  inner: number;
  outer: number;
  colour: string;
}

/** The radius of the scuff's main grain, as a share of the label's. */
const R0 = 0.026;
const SCUFFS = 4;
/** A grain whose far edge reaches this radius is dropped whole, so that none touches the ring. */
const EDGE = 0.9;
/** A second group of scuffs lies this many radians from the first. */
const GROUPS_APART = 2.2;
/** Under this luminance (of 255) a field cannot be darkened, so the grain is lighter instead. Compared in thousandths. */
const DARK = 32_000;
const SIDES = 16;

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

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/**
 * The colour of a worn field: each channel 20 % darker, or, when the field is too dark to darken (a luminance under 32 of
 * 255, from 0.299 R + 0.587 G + 0.114 B), the same hue a little lighter.
 */
export function wornTone(hex: string): string {
  const rgb = channels(hex);
  // 0.299 R + 0.587 G + 0.114 B in whole thousandths, so that a luminance of exactly 32 is not lost to rounding.
  const luminance = 299 * rgb[0]! + 587 * rgb[1]! + 114 * rgb[2]!;
  const worn = rgb.map((v) => (luminance >= DARK ? Math.round(0.8 * v) : Math.min(255, Math.round(1.44 * v + 11))));
  return `#${worn.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The bands of a round design, read back to front from its concentric circles, from the centre out. A filled circle
 * replaces everything inside its radius and a stroke is the band r plus or minus half its width. Throws on a circle
 * that is not centred, or on anything that is not a circle: only the round designs are worn.
 */
export function fieldsOf(shapes: Shape[]): Field[] {
  let fields: Field[] = [];
  const paint = (inner: number, outer: number, colour: string) => {
    fields = fields.flatMap((field) => [
      ...(field.inner < inner ? [{ ...field, outer: Math.min(field.outer, inner) }] : []),
      ...(field.outer > outer ? [{ ...field, inner: Math.max(field.inner, outer) }] : []),
    ]);
    fields.push({ inner, outer, colour });
  };
  for (const shape of shapes) {
    if (shape.type !== "circle" || shape.cx !== 0 || shape.cy !== 0) {
      throw new Error("a worn label is made of circles centred on the label");
    }
    if (shape.fill !== null) paint(0, shape.r, shape.fill);
    if (shape.stroke !== undefined) paint(shape.r - (shape.strokeWidth ?? 0) / 2, shape.r + (shape.strokeWidth ?? 0) / 2, shape.stroke);
  }
  return fields.sort((p, q) => p.inner - q.inner);
}

/** A point moved along its radius to the nearest radius of the field. */
function into(field: Field, [x, y]: [number, number]): [number, number] {
  const radius = Math.hypot(x, y);
  const to = Math.min(field.outer, Math.max(field.inner, radius));
  return radius === 0 ? [to, 0] : [(x * to) / radius, (y * to) / radius];
}

/**
 * The wear of a round design, to draw after its shapes: for every field a grain touches, one shape in that field's worn
 * tone. A grain wholly in a field is a circle; one on an edge is a 16-sided polygon of the grain with each point moved
 * along its radius into the field, so the parts on two fields meet on the edge, each in its own tone, and the thin line
 * of `mono` keeps its place. All fills are opaque: grains that overlap do not darken twice.
 */
export function wearOf(albumId: string, shapes: Shape[]): Shape[] {
  const fields = fieldsOf(shapes);
  const worn: Shape[] = [];
  for (const grain of scuffsOf(albumId).flat()) {
    const radius = Math.hypot(grain.x, grain.y);
    for (const field of fields) {
      if (radius - grain.r >= field.outer || radius + grain.r <= field.inner) continue;
      const fill = wornTone(field.colour);
      if (radius - grain.r >= field.inner && radius + grain.r <= field.outer) {
        worn.push({ type: "circle", cx: grain.x, cy: grain.y, r: grain.r, fill });
      } else {
        const points = Array.from({ length: SIDES }, (_, i): [number, number] =>
          into(field, [
            grain.x + grain.r * Math.cos((2 * Math.PI * i) / SIDES),
            grain.y + grain.r * Math.sin((2 * Math.PI * i) / SIDES),
          ]),
        );
        worn.push({ type: "polygon", points, fill });
      }
    }
  }
  return worn;
}
