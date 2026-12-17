/**
 * Colours of a cover for the printed centre label: the most salient colour (the
 * area it covers, weighted by its chroma) plus a light or dark colour that
 * contrasts with it and optionally one more, found by k-means in OKLab. A
 * cover of several hues takes one colour from each of its hue families instead
 * (R4-2). Pure and deterministic: the same pixels always give the same palette.
 */
export interface Palette {
  /** Lowercase `#rrggbb`: the most salient first, then at most two contrasting colours. */
  colors: string[];
  /**
   * True when nothing on the cover contrasts with the leading colour. The
   * palette then holds that colour and a darker tone of it, for the fine
   * line of the mono label.
   */
  monochrome: boolean;
  /**
   * The hue families that cover at least 6 % of the cover, however light or dark their colours are:
   * 0 for a grey cover, 1 for shades of one colour. Required, so that every palette says it.
   */
  families: number;
}

type Lab = [number, number, number];
/** A group of similar points: its centre, its share of all the points and its members in point order. */
interface Cluster {
  lab: Lab;
  share: number;
  members: Lab[];
}

/** The cover is averaged into blocks so that about this many fall on the longer side. */
const GRID = 32;
/** The points are grouped into at most this many clusters. */
const CLUSTERS = 10;
/** The seeding stops when no point is at least this far from the centres so far. */
const INIT_STOP = 0.02;
/** Lloyd iterations: assign every point to its nearest centre, then move the centres. */
const ITERATIONS = 15;
/** A colour must be at least this far from the ones chosen to count as contrasting. */
const CONTRAST_DISTANCE = 0.12;
/** A colour must cover at least this share of the cover to be chosen. */
const MIN_SHARE = 0.03;
/** Salience is share x (SALIENCE_BASE + chroma / SALIENCE_CHROMA): a grey field still counts, a vivid accent counts more. */
const SALIENCE_BASE = 0.25;
const SALIENCE_CHROMA = 0.08;
/** A cluster whose centre has at least this chroma is shown by its face, not by its centre. */
const FACE_CHROMA = 0.04;
/** ...provided it has at least this many members. */
const FACE_MEMBERS = 4;
/** The face ranks members by chroma + FACE_LIGHTNESS x L. */
const FACE_LIGHTNESS = 0.5;
/** The darker tone of a monochrome palette keeps this share of the lightness. */
const DARKER = 0.6;
/** A colour with less chroma than this belongs to no hue family. */
const FAMILY_CHROMA = 0.05;
/** A colour joins the first family whose head is less than this many degrees away in hue. */
const FAMILY_HUE = 45;
/** A family counts when it covers at least this share of the cover. */
const FAMILY_SHARE = 0.06;
const FALLBACK: Palette = { colors: ["#808080", "#4d4d4d"], monochrome: true, families: 0 };

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (v: number): number => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};

export function toLab(r: number, g: number, b: number): Lab {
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

export const distance = (p: Lab, q: Lab): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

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

const chroma = (lab: Lab): number => Math.hypot(lab[1], lab[2]);

/** The mean of the points, summed in point order. */
const mean = (points: Lab[]): Lab =>
  [0, 1, 2].map((axis) => points.reduce((sum, p) => sum + (p[axis] as number), 0) / points.length) as Lab;

/**
 * The starting centres, with no randomness: the point of median lightness, then
 * again and again the point farthest from every centre so far (the first one in
 * point order wins a tie), until none is at least `INIT_STOP` away.
 */
function seedCentres(points: Lab[]): Lab[] {
  const byLightness = [...points].sort((p, q) => p[0] - q[0]);
  const centres: Lab[] = [byLightness[Math.floor(byLightness.length / 2)]!];
  while (centres.length < CLUSTERS) {
    let [farthest, gap] = [points[0]!, -1];
    for (const p of points) {
      const d = Math.min(...centres.map((c) => distance(c, p)));
      if (d > gap) [farthest, gap] = [p, d];
    }
    if (gap < INIT_STOP) break;
    centres.push(farthest);
  }
  return centres;
}

/**
 * K-means: `ITERATIONS` Lloyd passes from the seeded centres. A point goes to its
 * nearest centre (the lowest index wins a tie), an empty cluster keeps its centre,
 * and members and shares come from the last assignment, so a share follows area.
 */
function cluster(points: Lab[]): Cluster[] {
  const centres = seedCentres(points);
  let groups: Lab[][] = [];
  for (let pass = 0; pass < ITERATIONS; pass++) {
    groups = centres.map(() => []);
    for (const p of points) {
      let [nearest, gap] = [0, Infinity];
      centres.forEach((c, index) => {
        const d = distance(c, p);
        if (d < gap) [nearest, gap] = [index, d];
      });
      groups[nearest]!.push(p);
    }
    groups.forEach((members, index) => {
      if (members.length > 0) centres[index] = mean(members);
    });
  }
  return centres
    .map((lab, index) => ({ lab, members: groups[index]!, share: groups[index]!.length / points.length }))
    .filter((c) => c.members.length > 0);
}

/** How much a cluster stands out: the area it covers, weighted by its chroma. */
const salience = (c: Cluster): number => c.share * (SALIENCE_BASE + chroma(c.lab) / SALIENCE_CHROMA);

/**
 * The colour a chosen cluster is printed in, its face. A chromatic cluster of
 * four members or more is shown by the brighter, more chromatic half of its
 * members, so the shadows inside a coloured area do not darken the accent. A
 * near-grey or tiny cluster is shown by its centre. Selection still uses the
 * centres; only the printed colour changes.
 */
function shown(c: Cluster): Lab {
  if (chroma(c.lab) < FACE_CHROMA || c.members.length < FACE_MEMBERS) return c.lab;
  // Stable ascending by chroma + FACE_LIGHTNESS x L; the terms keep the order the prototype adds them in.
  const ranked = [...c.members].sort(
    (p, q) => chroma(p) + p[0] * FACE_LIGHTNESS - chroma(q) - q[0] * FACE_LIGHTNESS,
  );
  return mean(ranked.slice(Math.floor(ranked.length / 2)));
}

/** A group of clusters of about one hue: the hue of its head, which is its first and most salient cluster, and the shares added. */
interface Family {
  hue: number;
  share: number;
  head: Cluster;
}

const hueOf = (lab: Lab): number => ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360;

/** The angle between two hues the shortest way round, so 350 and 10 degrees are 20 apart. */
const hueGap = (p: number, q: number): number => {
  const apart = Math.abs(p - q) % 360;
  return Math.min(apart, 360 - apart);
};

/**
 * The hue families of the kept clusters, in the order of their heads' salience. Clusters of almost no chroma belong to
 * none, a cluster joins the first family whose head is less than `FAMILY_HUE` away, and a family counts when it covers
 * at least `FAMILY_SHARE`. Lightness is never read.
 */
function familiesOf(kept: Cluster[]): Family[] {
  const families: Family[] = [];
  for (const c of kept) {
    if (chroma(c.lab) < FAMILY_CHROMA) continue;
    const hue = hueOf(c.lab);
    const home = families.find((f) => hueGap(f.hue, hue) < FAMILY_HUE);
    if (home) home.share += c.share;
    else families.push({ hue, share: c.share, head: c });
  }
  return families.filter((f) => f.share >= FAMILY_SHARE);
}

/**
 * The palette of an RGBA image (`rgba` holds `width * height * 4` bytes):
 * downsample, cluster, rank the clusters by salience, then the most salient one,
 * the one that contrasts most in lightness with it and optionally one more. A
 * cover of three hue families or more gives the head of each of the first three;
 * one of two families that the choice left out one of gives that family's head
 * as the third colour.
 */
export function extractPalette(rgba: Uint8ClampedArray, width: number, height: number): Palette {
  const points = downsample(rgba, width, height);
  if (points.length === 0) return { colors: [...FALLBACK.colors], monochrome: true, families: 0 };

  const kept = cluster(points)
    .filter((c) => c.share >= MIN_SHARE)
    .sort((p, q) => salience(q) - salience(p));
  const families = familiesOf(kept);
  const lead = kept[0]!;
  let second: Cluster | undefined;
  for (const c of kept) {
    if (c === lead || distance(c.lab, lead.lab) < CONTRAST_DISTANCE) continue;
    if (!second || Math.abs(c.lab[0] - lead.lab[0]) > Math.abs(second.lab[0] - lead.lab[0])) second = c;
  }

  if (!second) {
    const [L, a, b] = shown(lead);
    return {
      colors: [toHex(shown(lead)), toHex([L * DARKER, a, b])],
      monochrome: true,
      families: families.length,
    };
  }
  const chosen = [lead, second];
  const third = kept.find(
    (c) => !chosen.includes(c) && chosen.every((k) => distance(k.lab, c.lab) >= CONTRAST_DISTANCE),
  );
  if (third) chosen.push(third);

  let colours = chosen;
  if (families.length >= 3) {
    colours = families.slice(0, 3).map((f) => f.head);
  } else if (families.length === 2) {
    // A family with no colour among the chosen ones takes the third place; colours 1 and 2 stay.
    const missing = families.find(
      (f) => !chosen.some((c) => chroma(c.lab) >= FAMILY_CHROMA && hueGap(hueOf(c.lab), f.hue) < FAMILY_HUE),
    );
    if (missing) colours = [lead, second, missing.head];
  }
  return { colors: colours.map((c) => toHex(shown(c))), monochrome: false, families: families.length };
}
