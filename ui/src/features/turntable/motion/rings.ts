/** Radii of the `rings` sheet, in art pixels: the lead-in and the last groove. */
export const RING_MAX = 58;
export const RING_MIN = 26;
/** Rings closer than this look like one thick ring. */
const MIN_GAP = 2;
/** How many rings fit in the band at that gap. */
const MAX_RINGS = (RING_MAX - RING_MIN) / MIN_GAP + 1;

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

  while (raw.length > MAX_RINGS) {
    let closest = 1;
    for (let i = 2; i < raw.length; i++) {
      if (raw[i - 1]! - raw[i]! < raw[closest - 1]! - raw[closest]!) closest = i;
    }
    raw.splice(closest, 1);
  }

  // Outside in, no ring closer than the gap to the one before it; then, if that
  // pushed the innermost past the band, inside out back up to the gap.
  const radii = raw.map((r) => Math.min(RING_MAX, Math.max(RING_MIN, Math.round(r))));
  for (let i = 1; i < radii.length; i++) radii[i] = Math.min(radii[i]!, radii[i - 1]! - MIN_GAP);
  const last = radii.length - 1;
  radii[last] = Math.max(radii[last]!, RING_MIN);
  for (let i = last - 1; i >= 0; i--) radii[i] = Math.max(radii[i]!, radii[i + 1]! + MIN_GAP);
  return radii;
}
