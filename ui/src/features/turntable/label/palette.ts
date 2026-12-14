/**
 * Colours of a cover for the printed centre label: the dominant colour plus up
 * to two that contrast with it, found by median-cut quantization in OKLab,
 * weighted by the area each colour covers. Pure: the same pixels always give
 * the same palette.
 */
export interface Palette {
  /** Lowercase `#rrggbb`: the dominant first, then at most two contrasting colours. */
  colors: string[];
  /**
   * True when nothing on the cover contrasts with the dominant colour. The
   * palette then holds the dominant and a darker tone of it, for the fine
   * line of the mono label.
   */
  monochrome: boolean;
}

type Lab = [number, number, number];
interface Swatch {
  lab: Lab;
  weight: number;
}

/** The cover is averaged into blocks so that about this many fall on the longer side. */
const GRID = 32;
/** Median cut stops at this many boxes. */
const BOXES = 8;
/** Swatches closer than this in OKLab are one colour. */
const MERGE_DISTANCE = 0.05;
/** A colour must be at least this far from the ones chosen to count as contrasting. */
const CONTRAST_DISTANCE = 0.12;
/** A colour must cover at least this share of the cover to be chosen. */
const MIN_SHARE = 0.02;
/** The darker tone of a monochrome palette keeps this share of the lightness. */
const DARKER = 0.6;
const FALLBACK: Palette = { colors: ["#808080", "#4d4d4d"], monochrome: true };

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (v: number): number => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};

function toLab(r: number, g: number, b: number): Lab {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toHex([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb.map((v) => fromLinear(v).toString(16).padStart(2, "0")).join("")}`;
}

const distance = (p: Lab, q: Lab): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/** Averages the opaque pixels of each block, so one point stands for equal area. */
function downsample(rgba: Uint8ClampedArray, width: number, height: number): Lab[] {
  const block = Math.max(1, Math.ceil(Math.max(width, height) / GRID));
  const points: Lab[] = [];
  for (let top = 0; top < height; top += block) {
    for (let left = 0; left < width; left += block) {
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let y = top; y < Math.min(top + block, height); y++) {
        for (let x = left; x < Math.min(left + block, width); x++) {
          const at = (y * width + x) * 4;
          if ((rgba[at + 3] ?? 0) < 128) continue;
          r += rgba[at] ?? 0;
          g += rgba[at + 1] ?? 0;
          b += rgba[at + 2] ?? 0;
          n += 1;
        }
      }
      if (n > 0) points.push(toLab(r / n, g / n, b / n));
    }
  }
  return points;
}

const range = (points: Lab[], axis: number): number => {
  const values = points.map((p) => p[axis] as number);
  return Math.max(...values) - Math.min(...values);
};

/** Median cut: repeatedly split the box with the most spread, at the median of its widest axis. */
function medianCut(points: Lab[]): Swatch[] {
  const boxes: Lab[][] = [points];
  while (boxes.length < BOXES) {
    let [best, bestScore, bestAxis] = [-1, 0, 0];
    boxes.forEach((box, index) => {
      if (box.length < 2) return;
      for (let axis = 0; axis < 3; axis++) {
        const score = range(box, axis) * Math.sqrt(box.length);
        if (score > bestScore + 1e-12) [best, bestScore, bestAxis] = [index, score, axis];
      }
    });
    if (best < 0 || bestScore < 1e-6) break;
    const box = boxes[best]!;
    const sorted = [...box].sort(
      (p, q) => (p[bestAxis] as number) - (q[bestAxis] as number) || p[0] - q[0] || p[1] - q[1],
    );
    const half = Math.floor(sorted.length / 2);
    boxes.splice(best, 1, sorted.slice(0, half), sorted.slice(half));
  }
  return boxes.map((box) => ({
    weight: box.length,
    lab: [0, 1, 2].map((axis) => box.reduce((sum, p) => sum + (p[axis] as number), 0) / box.length) as Lab,
  }));
}

const heaviest = (p: Swatch, q: Swatch): number =>
  q.weight - p.weight || p.lab[0] - q.lab[0] || p.lab[1] - q.lab[1] || p.lab[2] - q.lab[2];

/** Folds swatches that the eye cannot tell apart into one, heaviest first. */
function merge(swatches: Swatch[]): Swatch[] {
  const merged: Swatch[] = [];
  for (const swatch of [...swatches].sort(heaviest)) {
    const near = merged.find((m) => distance(m.lab, swatch.lab) < MERGE_DISTANCE);
    if (!near) {
      merged.push({ ...swatch });
      continue;
    }
    const weight = near.weight + swatch.weight;
    near.lab = near.lab.map(
      (v, axis) => (v * near.weight + (swatch.lab[axis] as number) * swatch.weight) / weight,
    ) as Lab;
    near.weight = weight;
  }
  return merged.sort(heaviest);
}

/**
 * The palette of an RGBA image (`rgba` holds `width * height * 4` bytes):
 * downsample, quantize, merge close colours, then the dominant plus up to two
 * colours that contrast with it and with each other.
 */
export function extractPalette(rgba: Uint8ClampedArray, width: number, height: number): Palette {
  const points = downsample(rgba, width, height);
  if (points.length === 0) return { colors: [...FALLBACK.colors], monochrome: true };

  const swatches = merge(medianCut(points));
  const total = swatches.reduce((sum, s) => sum + s.weight, 0);
  const dominant = swatches[0]!;
  const chosen = [dominant];
  const candidates = swatches.slice(1).filter((s) => s.weight / total >= MIN_SHARE);
  while (chosen.length < 3) {
    let [best, bestGap] = [-1, CONTRAST_DISTANCE];
    candidates.forEach((candidate, index) => {
      const gap = Math.min(...chosen.map((c) => distance(c.lab, candidate.lab)));
      if (gap >= bestGap && !chosen.includes(candidate)) [best, bestGap] = [index, gap];
    });
    if (best < 0) break;
    chosen.push(candidates[best]!);
  }

  if (chosen.length > 1) return { colors: chosen.map((s) => toHex(s.lab)), monochrome: false };
  const [L, a, b] = dominant.lab;
  return { colors: [toHex(dominant.lab), toHex([L * DARKER, a, b])], monochrome: true };
}
