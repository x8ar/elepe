import { DISC_SIZES } from "./recordSizes";

/** Radii of the `rings` sheet, in art pixels: the lead-in and the last groove. */
export const RING_MAX = 58;
export const RING_MIN = 26;
/** Rings closer than this look like one thick ring. */
const MIN_GAP = 2;
/** How many rings fit in the band at that gap. */
const MAX_RINGS = (RING_MAX - RING_MIN) / MIN_GAP + 1;

/** The room the rings of one disc size share: the band, outermost first, and the clear pixel between two lines. */
interface Band {
  min: number;
  max: number;
  gap: number;
}

/**
 * The indexes of the rings that stay when only `count` fit: while there are more, the inner one of the closest two
 * goes (`raw` is outermost first, so the outermost ring is never the one to go). Shared by the rings of the record
 * (`ringRadii`) and the rings in flight (`flightRings`).
 */
function fitting(raw: readonly number[], count: number): number[] {
  const kept = raw.map((_, index) => index);
  while (kept.length > count) {
    let closest = 1;
    for (let i = 2; i < kept.length; i++) {
      if (raw[kept[i - 1]!]! - raw[kept[i]!]! < raw[kept[closest - 1]!]! - raw[kept[closest]!]!) closest = i;
    }
    kept.splice(closest, 1);
  }
  return kept;
}

/**
 * Nudges whole-pixel values (outermost first) apart to keep `gap` between neighbours inside the band: outside in,
 * no ring closer than the gap to the one before it; then, if that pushed the innermost past the band, inside out back
 * up to the gap. Shared by `ringRadii` and `flightRings`. A ring is never moved up by the first pass or down by the
 * second. The gap is even, so a nudged value keeps its parity (the bounds have the parity of their size).
 */
function nudge(values: readonly number[], { min, max, gap }: Band): number[] {
  const nudged = values.map((v) => Math.min(max, Math.max(min, v)));
  for (let i = 1; i < nudged.length; i++) nudged[i] = Math.min(nudged[i]!, nudged[i - 1]! - gap);
  const last = nudged.length - 1;
  if (last >= 0) nudged[last] = Math.max(nudged[last]!, min);
  for (let i = last - 1; i >= 0; i--) nudged[i] = Math.max(nudged[i]!, nudged[i + 1]! + gap);
  return nudged;
}

/** Frame of the `rings` sheet for a radius: one frame per radius from 26 to 58. */
export const ringFrame = (radius: number): number => radius - RING_MIN;

/** Radii in one width of the `rings-squash` sheet: the same 26 to 58 as `rings`. */
const SQUASH_RADII = RING_MAX - RING_MIN + 1;

/**
 * Frame of the `rings-squash` sheet for a radius at a squash width (0 for 70 %, 1 for 35 %, the order
 * of `SQUASH_WIDTHS` in the `flip` sheet): 33 frames per width, radius 26 first.
 */
export const ringSquashFrame = (radius: number, widthIndex: number): number =>
  widthIndex * SQUASH_RADII + ringFrame(radius);

/**
 * One ring radius per track boundary of the side on the platter, outermost
 * first. A boundary at the fraction f of the side's time sits at
 * 58 - f * 32 (rounded to whole pixels, the sheet has one frame per pixel),
 * so a ring marks where the stylus is at that boundary. Crowded rings are
 * nudged apart to keep 2 px between them. A side with more than 17 tracks
 * cannot keep the gap: the closest rings are merged until 17 remain.
 */
export function ringRadii(trackDurationsMs: readonly number[]): number[] {
  const boundaries = trackDurationsMs.length - 1;
  if (boundaries < 1) return [];

  const total = trackDurationsMs.reduce((sum, ms) => sum + Math.max(0, ms), 0);
  let elapsed = 0;
  const raw = trackDurationsMs.slice(0, -1).map((ms, index) => {
    elapsed += Math.max(0, ms);
    const fraction = total > 0 ? elapsed / total : (index + 1) / trackDurationsMs.length;
    return RING_MAX - fraction * (RING_MAX - RING_MIN);
  });

  const kept = fitting(raw, MAX_RINGS).map((index) => Math.round(raw[index]!));
  return nudge(kept, { min: RING_MIN, max: RING_MAX, gap: MIN_GAP });
}

/** The diameter of a ring on the record: 2 r + 1, the circle of the `rings` frame of radius r. */
const diameterOf = (radius: number): number => 2 * radius + 1;

/** A value made the parity of `size`, to the nearest. */
const inParity = (value: number, size: number): number => 2 * Math.round((value - (size % 2)) / 2) + (size % 2);

/**
 * The rings of one disc size, as the diameters of the circles of the `rings-size` sheet (R3-1), outermost first,
 * given each ring's diameter at the previous flight size by its index in `radii`. A ring of radius r is
 * (2 r + 1) x size / 125 across made the parity of the size (so it shares the disc's middle), never smaller than the
 * same ring was at the previous size. Neighbours keep a diameter gap of 4, which leaves one clear pixel between two
 * lines: they are nudged apart in the band of the size and, only when they do not fit, merged, by the same method as
 * `ringRadii`. Returns the diameters with the index of the ring each belongs to.
 */
function ringsAt(radii: readonly number[], size: number, before: ReadonlyMap<number, number>): [number, number][] {
  const raw = radii.map((r) => (diameterOf(r) * size) / 125);
  const band: Band = {
    min: inParity((diameterOf(RING_MIN) * size) / 125, size),
    max: inParity((diameterOf(RING_MAX) * size) / 125, size),
    gap: 2 * MIN_GAP,
  };
  const kept = fitting(raw, Math.floor((band.max - band.min) / band.gap) + 1);
  const sized = kept.map((index) => {
    const smaller = before.get(index);
    // At least as large as the same ring was, in the parity of this size (one more when the sizes differ in parity).
    const floor = smaller === undefined ? 0 : smaller + ((smaller - size) % 2 === 0 ? 0 : 1);
    return Math.max(inParity(raw[index]!, size), floor);
  });
  return nudge(sized, band).map((diameter, k) => [kept[k]!, diameter]);
}

/**
 * The rings a record carries while it flies at `size` (R3-1): the diameters of the `rings-size` circles to draw, one
 * per ring, outermost first, for the rings `radii` of its side (`ringRadii`). At 125 they are 2 r + 1 across, the
 * `rings` frames of the seated record. Every smaller size is worked out from the smaller sizes before it, so a ring
 * never shrinks while the disc grows (nor, played backwards, grows while it shrinks).
 */
export function flightRings(radii: readonly number[], size: number): number[] {
  let before: ReadonlyMap<number, number> = new Map();
  let rings: [number, number][] = [];
  for (const at of [...DISC_SIZES.filter((s) => s < size), size]) {
    rings = ringsAt(radii, at, before);
    before = new Map(rings);
  }
  return rings.map(([, diameter]) => diameter);
}
