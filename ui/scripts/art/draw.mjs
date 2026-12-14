// Pixel-art drawing primitives on an indexed canvas.
//
// A canvas stores one tone index per pixel (see the constants below) or
// CLEAR, so shading and dithering work on tones, not on RGB. A mask is a
// Uint8Array the size of the canvas, 1 inside a shape. Shapes are built as
// masks, then filled, stroked, bevelled or dithered; because outlines are
// the edge of the same mask that is filled, a fill and its outline always
// agree. Circles use the midpoint algorithm on whole pixels (odd diameters
// centred on a pixel), so they are symmetric and have no doubled pixels.

export const INK = 0;
export const SHADE = 1;
export const SAGE = 2;
export const MIST = 3;
/** The value of a transparent pixel. */
export const CLEAR = 255;

/** Bayer 4x4 threshold matrix: a pixel is light when its entry is below the level. */
export const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function createCanvas(width, height) {
  return { width, height, px: new Uint8Array(width * height).fill(CLEAR) };
}

export const createMask = (canvas) => new Uint8Array(canvas.width * canvas.height);

const within = (canvas, x, y) => x >= 0 && y >= 0 && x < canvas.width && y < canvas.height;

export const getPixel = (canvas, x, y) =>
  within(canvas, x, y) ? canvas.px[y * canvas.width + x] : CLEAR;

/** Writes a tone; positions outside the canvas are ignored. */
export function setPixel(canvas, x, y, value) {
  if (within(canvas, x, y)) canvas.px[y * canvas.width + x] = value;
}

const inMask = (canvas, mask, x, y) => within(canvas, x, y) && mask[y * canvas.width + x] === 1;

const byRow = ([ax, ay], [bx, by]) => ay - by || ax - bx;
const mirror = (v, sign) => (sign < 0 ? 0 - v : v);

/** Offsets of the midpoint circle of radius r around its centre pixel, once each. */
export function circlePoints(r) {
  const points = new Map();
  let x = r;
  let y = 0;
  let d = 1 - r;
  while (x >= y) {
    for (const [a, b] of [
      [x, y],
      [y, x],
    ]) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const point = [mirror(a, sx), mirror(b, sy)];
          points.set(point.join(), point);
        }
      }
    }
    y++;
    if (d <= 0) {
      d += 2 * y + 1;
    } else {
      x--;
      d += 2 * (y - x) + 1;
    }
  }
  // At the 45 degree seam the algorithm can emit an L-shaped corner (radius 35
  // is the first): drop any point whose two neighbours already touch diagonally.
  const kept = new Set(points.keys());
  for (const [x, y] of points.values()) {
    const has = (px, py) => kept.has([px, py].join());
    if ((has(x - 1, y) || has(x + 1, y)) && (has(x, y - 1) || has(x, y + 1))) {
      points.delete([x, y].join());
    }
  }
  return [...points.values()].sort(byRow);
}

/** Offsets of the midpoint ellipse with radii rx and ry (Bresenham's integer form), once each. */
export function ellipsePoints(rx, ry) {
  const points = new Map();
  const add = (x, y) => {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const point = [mirror(x, sx), mirror(y, sy)];
        points.set(point.join(), point);
      }
    }
  };
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  let x = 0;
  let y = ry;
  let err = ry2 - (2 * ry - 1) * rx2;
  do {
    add(x, y);
    const e2 = 2 * err;
    if (e2 < (2 * x + 1) * ry2) {
      x++;
      err += (2 * x + 1) * ry2;
    }
    if (e2 > -(2 * y - 1) * rx2) {
      y--;
      err -= (2 * y - 1) * rx2;
    }
  } while (y >= 0);
  // A flat ellipse stops early: finish its row.
  for (x++; x <= rx; x++) add(x, 0);
  return [...points.values()].sort(byRow);
}

/** Fills each row between the outline's extreme pixels. */
function spanMask(canvas, cx, cy, points) {
  const reach = new Map();
  for (const [dx, dy] of points) reach.set(dy, Math.max(reach.get(dy) ?? 0, dx));
  const mask = createMask(canvas);
  for (const [dy, half] of reach) {
    for (let dx = -half; dx <= half; dx++) {
      if (within(canvas, cx + dx, cy + dy)) mask[(cy + dy) * canvas.width + cx + dx] = 1;
    }
  }
  return mask;
}

export const discMask = (canvas, cx, cy, r) => spanMask(canvas, cx, cy, circlePoints(r));

/**
 * A round shape `diameter` pixels across, centred on (cx, cy) in pixel coordinates. An odd diameter is the
 * midpoint circle of `discMask` on the pixel (cx, cy). An even diameter has no middle pixel: it is centred on
 * the middle of two columns and two rows (cx and cy end in .5) and holds the pixels whose centres lie within
 * half the diameter of that point, as `ringPoints` of `rings-squash` takes the pixels of an even ellipse. Either
 * way it is `diameter` pixels across and its outline has no orphan and no doubled corner pixel.
 */
export function roundMask(canvas, cx, cy, diameter) {
  if (diameter % 2 === 1) return discMask(canvas, cx, cy, (diameter - 1) / 2);
  const mask = createMask(canvas);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= (diameter / 2) ** 2) mask[y * canvas.width + x] = 1;
    }
  }
  // At the 45 degree seam of a few diameters (10 and 58 are the only even ones up to 126) the outline has an
  // L-shaped corner, as the midpoint circle does for radius 35: drop it, as `circlePoints` does.
  const edge = edgeMask(canvas, mask);
  const onEdge = (x, y) => within(canvas, x, y) && edge[y * canvas.width + x] === 1;
  edge.forEach((v, i) => {
    const [x, y] = [i % canvas.width, Math.floor(i / canvas.width)];
    if (v === 1 && (onEdge(x - 1, y) || onEdge(x + 1, y)) && (onEdge(x, y - 1) || onEdge(x, y + 1))) mask[i] = 0;
  });
  return mask;
}

export const ellipseMask = (canvas, cx, cy, rx, ry) =>
  spanMask(canvas, cx, cy, ellipsePoints(rx, ry));

/**
 * A rectangle. `cut` removes a one pixel diagonal step from each corner: a
 * pixel is dropped when its distances to the corner sum to less than `cut`.
 */
export function rectMask(canvas, x, y, w, h, cut = 0) {
  const mask = createMask(canvas);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const toCorner = Math.min(dx, w - 1 - dx) + Math.min(dy, h - 1 - dy);
      if (toCorner < cut) continue;
      if (within(canvas, x + dx, y + dy)) mask[(y + dy) * canvas.width + x + dx] = 1;
    }
  }
  return mask;
}

export const subtract = (a, b) => a.map((v, i) => (v === 1 && b[i] === 0 ? 1 : 0));

export const intersect = (a, b) => a.map((v, i) => (v === 1 && b[i] === 1 ? 1 : 0));

const UP = [0, -1];
const LEFT = [-1, 0];
const DOWN = [0, 1];
const RIGHT = [1, 0];

/** Whether the neighbour of (x, y) in a direction lies outside the mask. */
const opens = (canvas, mask, x, y, [dx, dy]) => !inMask(canvas, mask, x + dx, y + dy);

/** The pixels of a mask that have a 4-neighbour outside it: a one pixel outline. */
export function edgeMask(canvas, mask) {
  const edge = createMask(canvas);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (!inMask(canvas, mask, x, y)) continue;
      if ([UP, LEFT, DOWN, RIGHT].some((direction) => opens(canvas, mask, x, y, direction))) {
        edge[y * canvas.width + x] = 1;
      }
    }
  }
  return edge;
}

/** The mask without its outline. */
export const erode = (canvas, mask) => subtract(mask, edgeMask(canvas, mask));

export function fillMask(canvas, mask, value) {
  mask.forEach((v, i) => {
    if (v === 1) canvas.px[i] = value;
  });
}

/** Paints the one pixel outline of a shape. */
export const strokeMask = (canvas, mask, value) => fillMask(canvas, edgeMask(canvas, mask), value);

/** Default for the optional `centre` of a round shape: [x, y] when given. */
const NO_CENTRE = /** @type {number[] | null} */ (null);

/** Cosine of the angle to the light direction beyond which a round edge is lit or shaded. */
const ROUND_BAND = 0.5;

/**
 * Bevels the outline of a shape: `light` where it faces up or left, `dark`
 * where it faces down or right, and `mid` where it faces both (the other two
 * corners and their diagonals), so the effect is symmetric across the
 * diagonal. To bevel inside an outline, pass `erode(canvas, mask)`.
 *
 * Staircases make the plain rule flicker along a curve, so a round shape
 * passes its `centre` [x, y] and is lit by the direction of each pixel from
 * it instead: a 120 degree light arc, a 120 degree dark arc, and a 60 degree
 * mid arc between them on each side.
 *
 * A round shape drawn squashed across (an ellipse that is `squash` of its
 * height wide, 1 by default) is lit by the angle each pixel had before the
 * squash: the direction's across part is divided by `squash`, so the light
 * stays on its left and the shade on its right, as on the circle.
 */
export function bevel(canvas, mask, { light, dark, mid, centre = NO_CENTRE, squash = 1 }) {
  const edge = edgeMask(canvas, mask);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (edge[y * canvas.width + x] === 0) continue;
      if (centre) {
        const [dx, dy] = [(x - centre[0]) / squash, y - centre[1]];
        const facing = (dx + dy) / (Math.SQRT2 * Math.hypot(dx, dy));
        setPixel(canvas, x, y, facing < -ROUND_BAND ? light : facing > ROUND_BAND ? dark : mid);
        continue;
      }
      const lit = opens(canvas, mask, x, y, UP) || opens(canvas, mask, x, y, LEFT);
      const shaded = opens(canvas, mask, x, y, DOWN) || opens(canvas, mask, x, y, RIGHT);
      setPixel(canvas, x, y, lit && shaded ? mid : lit ? light : dark);
    }
  }
}

/**
 * A raised shape: filled, outlined in INK, with a bevel just inside the
 * outline. `mid` (default: the fill) is the tone of the two corners that
 * face both the light and the shade; round shapes pass `centre`, and `squash`
 * when drawn squashed across (see `bevel`).
 */
export function raise(canvas, mask, { fill, light, dark, mid = fill, centre = NO_CENTRE, squash = 1 }) {
  fillMask(canvas, mask, fill);
  strokeMask(canvas, mask, INK);
  bevel(canvas, erode(canvas, mask), { light, dark, mid, centre, squash });
}

/** A recessed shape: like `raise`, but its upper left is in shadow and its lower right is lit. */
export const sink = (canvas, mask, { fill, shadow, lip, mid = fill, centre = NO_CENTRE }) =>
  raise(canvas, mask, { fill, light: shadow, dark: lip, mid, centre });

/**
 * Fills a shape with ordered dither: `light` where the Bayer entry is below
 * `level` (0 to 16), `dark` elsewhere. The pattern is anchored to the canvas,
 * so shapes that touch continue the same pattern across their boundary.
 */
export function ditherMask(canvas, mask, { dark, light, level }) {
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (!inMask(canvas, mask, x, y)) continue;
      setPixel(canvas, x, y, BAYER4[y % 4][x % 4] < level ? light : dark);
    }
  }
}

const AROUND = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy]));

/** Pixels of a tone with no neighbour of that tone, diagonals included. */
export function findOrphans(canvas, value) {
  const orphans = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (getPixel(canvas, x, y) !== value) continue;
      const joined = AROUND.some(
        ([dx, dy]) => (dx || dy) && getPixel(canvas, x + dx, y + dy) === value,
      );
      if (!joined) {
        orphans.push([x, y]);
      }
    }
  }
  return orphans;
}

/**
 * Repaints every orphan of a tone (see `findOrphans`) with `replacement` and
 * returns how many it changed. An orphan has no neighbour of its tone, so
 * repainting one never turns another pixel into an orphan: one pass is enough.
 */
export function dropOrphans(canvas, value, replacement) {
  const orphans = findOrphans(canvas, value);
  for (const [x, y] of orphans) setPixel(canvas, x, y, replacement);
  return orphans.length;
}

/**
 * Pixels of a tone that have both a horizontal and a vertical neighbour of
 * that tone. In a one pixel line such a pixel is an L-shaped corner that a
 * diagonal step would make redundant: the doubled pixel of a ragged outline.
 */
export function findDoubled(canvas, value) {
  const same = (x, y) => getPixel(canvas, x, y) === value;
  const doubled = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (!same(x, y)) continue;
      if ((same(x - 1, y) || same(x + 1, y)) && (same(x, y - 1) || same(x, y + 1))) {
        doubled.push([x, y]);
      }
    }
  }
  return doubled;
}

/**
 * Reads an RGBA image that is in the palette back into a canvas: transparent
 * pixels become CLEAR and every other pixel becomes its tone index. Anything
 * else (a stray colour, a semi-transparent pixel) is an error, so a pass that
 * works on tones can never launder a bad pixel into the palette.
 */
export function fromImage({ width, height, data }, palette) {
  const canvas = createCanvas(width, height);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a] = data.subarray(i * 4, i * 4 + 4);
    if (a === 0) continue;
    const where = `${i % width},${Math.floor(i / width)}`;
    if (a !== 255) throw new Error(`semi-transparent pixel at ${where}`);
    const tone = palette.findIndex(({ rgb }) => rgb[0] === r && rgb[1] === g && rgb[2] === b);
    if (tone < 0) throw new Error(`off-palette pixel at ${where}`);
    canvas.px[i] = tone;
  }
  return canvas;
}

/** Renders a canvas as an RGBA image; CLEAR becomes fully transparent. */
export function toImage({ width, height, px }, palette) {
  const data = new Uint8Array(width * height * 4);
  px.forEach((value, i) => {
    if (value === CLEAR) return;
    data.set([...palette[value].rgb, 255], i * 4);
  });
  return { width, height, data };
}
