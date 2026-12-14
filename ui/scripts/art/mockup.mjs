// CLI: `pnpm -C ui art:mockup` composes the brief screens that the current
// sheets can support at 3x into design/art/mockup/ (gitignored), so the art
// can be judged in context before it is approved (gate G1).
//
// Everything is placed from design/art/layout.json. The sheets are whatever
// `art:build` would pick (retouched wins over generated), approved or not.
// The album cover is a placeholder in full colour and keeps its own pixels
// (it is drawn at the output size, never scaled up from art pixels). The
// centre label is a stand-in for the seeded, cover-derived label of the UI: a
// two-tone split in the colours of the cover, drawn crisp and turned smoothly.
// The track-gap rings of the record come from the `rings` sheet for an
// example side of four tracks. Text is shown only as outlined boxes, because
// live text arrives with the UI.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { capCentre, readLayout } from "./layout.mjs";
import { loadPalette } from "./palette.mjs";
import { writePng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import { RING_RADII } from "./sheets/rings.mjs";
import { defaultDirs, isMain, resolveSheet } from "./workspace.mjs";

/** The mockup magnification: one art pixel is a 3x3 block. */
export const SCALE = 3;

/** Index in the palette of the lightest tone, used for text boxes and the spindle on bare metal. */
const MIST = 3;
const INK = 0;
/** The sleeve bay keeps a 2 pixel frame around the cover (rim and lip). */
const BAY_FRAME = 2;

/** An example side: the length in seconds of each of its four tracks. */
const EXAMPLE_SIDE = [330, 290, 410, 250];

/**
 * The brief screens (design/brief/brand.md section 6) the current sheets can
 * show. `tracks` are the track lengths of the side on the platter (one ring
 * per boundary); `back` shows the sleeve pulled out and turned over.
 *
 * `arm` is the pose (`index`, a frame of the `arm` sheet; the shadow is the
 * B2 frame of the same index of `arm-shadow`, drawn in every state, G3);
 * `lever` is the frame of the cueing lever ("down" or "up") and `light` the
 * target light ("on" while the needle is up). The tuples follow the design:
 * cued is the rest with the lever up and the light on; playing is groove 14
 * of 33 (radius 44) with the lever down and the light off; with the needle up
 * it is the same groove lifted; the runout is its own pose, down.
 */
/**
 * @typedef {object} Screen
 * @property {string} id
 * @property {boolean} record
 * @property {number} labelAngle
 * @property {string} text
 * @property {number[]} tracks
 * @property {boolean} [back]
 * @property {{ index: number }} [arm]
 * @property {"down" | "up"} [lever]
 * @property {"on" | "off"} [light]
 * @property {number} [volume] the fader's value in percent: the `fader-cap` is drawn on the slot at that value
 */

/** The volume the mockups show: 40 percent (design.md, "Amendment: Volume fader and lower-left block"). */
const VOLUME = 40;

/** Frames of the arm sheet, in the order of `armPoses`: the 33 grooves (groove i on radius 58 - i), the runout, the rest. */
const GROOVE = 14;
const RUNOUT = 33;
const REST = 34;

/** @type {Screen[]} */
export const SCREENS = [
  { id: "04-sleeve", record: false, labelAngle: 0, text: "sleeve", tracks: [] },
  { id: "04b-sleeve-back", record: false, labelAngle: 0, text: "sleeve", tracks: [], back: true },
  {
    id: "05-cued",
    record: true,
    labelAngle: 0,
    text: "cued",
    tracks: EXAMPLE_SIDE,
    arm: { index: REST },
    lever: "up",
    light: "on",
    volume: VOLUME,
  },
  {
    id: "06-playing",
    record: true,
    labelAngle: 40,
    text: "playing",
    tracks: EXAMPLE_SIDE,
    arm: { index: GROOVE },
    lever: "down",
    light: "off",
    volume: VOLUME,
  },
  {
    id: "07-needle-up",
    record: true,
    labelAngle: 0,
    text: "cued",
    tracks: EXAMPLE_SIDE,
    arm: { index: GROOVE },
    lever: "up",
    light: "on",
    volume: VOLUME,
  },
  {
    id: "08-runout",
    record: true,
    labelAngle: 130,
    text: "playing",
    tracks: EXAMPLE_SIDE,
    arm: { index: RUNOUT },
    lever: "down",
    light: "off",
    volume: VOLUME,
  },
];

/** The other brief screens, with the reason each is not composed yet. */
export const SKIPPED = [
  { id: "01-connect", reason: "needs the closed-lid sheet (lid), which is not drawn yet" },
  { id: "02-spotify-not-open", reason: "same art as 05-cued; only the display text differs" },
  { id: "03-shelf", reason: "the crate (one large cover at a time) was decided at G1 round 1; composed with the UI" },
  { id: "09-last-side", reason: "same art as 08-runout (no flip); only the display text and the sleeve actions differ" },
  { id: "10-back-to-sleeve", reason: "same art as 04-sleeve; only the motion differs" },
  { id: "11-history", reason: "same art as 05-cued; only the display text differs" },
  { id: "12-offline", reason: "same art as 05-cued; only the display text differs" },
];

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (from, to, t) => from.map((v, i) => Math.round(lerp(v, to[i], t)));

const SUN = [250, 225, 110];
const CREAM = [250, 244, 232];
const ORANGE = [240, 140, 70];
const PURPLE = [120, 50, 130];
const TEAL = [25, 125, 130];

/** The colour of the placeholder cover at (u, v), both from 0 to 1: sun, stripe, sea. */
function coverColour(u, v) {
  if ((u - 0.62) ** 2 + (v - 0.36) ** 2 < 0.2 ** 2) return SUN;
  if (v > 0.68) return mix(TEAL, [10, 60, 85], (v - 0.68) / 0.32);
  if (Math.abs(u - v * 0.6 - 0.08) < 0.035) return CREAM;
  return mix(ORANGE, PURPLE, v / 0.68);
}

/** Share of the label radius taken by the rim band and by the centre dot. */
const LABEL_BAND = 0.88;
const LABEL_DOT = 0.14;

/**
 * The colour of the stand-in label at (u, v), both from 0 to 1 across its
 * disc: a two-tone split (orange and purple, from the cover) with a cream rim
 * band and a sun dot in the middle. Hard edges, no gradient.
 */
function labelColour(u, v) {
  const radius = Math.hypot(2 * u - 1, 2 * v - 1);
  if (radius > LABEL_BAND) return CREAM;
  if (radius < LABEL_DOT) return SUN;
  return u < 0.5 ? ORANGE : PURPLE;
}

const blank = (width, height) => ({ width, height, data: new Uint8Array(width * height * 4) });

/** A square, opaque, full-colour stand-in for an album cover. */
export function placeholderCover(size) {
  const image = blank(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      image.data.set([...coverColour((x + 0.5) / size, (y + 0.5) / size), 255], (y * size + x) * 4);
    }
  }
  return image;
}

/**
 * Copies the opaque pixels of `src` into `dst` at pixel (x, y), each source
 * pixel becoming a `scale` by `scale` block. `from` limits the copy to a
 * range of columns (one frame of a sheet). `skip(artX, artY)`, when given,
 * leaves out the pixels it answers true for, by their art pixel (`x` and `y`
 * must then be multiples of `scale`). `tint`, when given, is the RGB every
 * opaque pixel is drawn in, the sheet serving as an alpha mask.
 */
function blit(dst, src, x, y, scale, from = { x: 0, w: src.width }, skip = undefined, tint = undefined) {
  for (let sy = 0; sy < src.height; sy++) {
    for (let sx = 0; sx < from.w; sx++) {
      const at = (sy * src.width + from.x + sx) * 4;
      const rgba = tint ? Uint8Array.of(...tint, 255) : src.data.subarray(at, at + 4);
      if (src.data[at + 3] === 0) continue;
      if (skip && skip(x / scale + sx, y / scale + sy)) continue;
      for (let dy = 0; dy < scale; dy++) {
        const row = (y + sy * scale + dy) * dst.width + x + sx * scale;
        for (let dx = 0; dx < scale; dx++) dst.data.set(rgba, (row + dx) * 4);
      }
    }
  }
}

/** Fills the art-pixel rectangle with one colour. */
function fillRect(dst, { x, y, w, h }, rgb, scale) {
  for (let py = y * scale; py < (y + h) * scale; py++) {
    for (let px = x * scale; px < (x + w) * scale; px++) {
      dst.data.set([...rgb, 255], (py * dst.width + px) * 4);
    }
  }
}

/** Draws the art-pixel rectangle as a one art-pixel outline. */
function outline(dst, { x, y, w, h }, rgb, scale) {
  fillRect(dst, { x, y, w, h: 1 }, rgb, scale);
  fillRect(dst, { x, y: y + h - 1, w, h: 1 }, rgb, scale);
  fillRect(dst, { x, y, w: 1, h }, rgb, scale);
  fillRect(dst, { x: x + w - 1, y, w: 1, h }, rgb, scale);
}

/**
 * Paints the stand-in label as a disc of `radius` art pixels around
 * `centre`, turned by `angle` degrees, at the output resolution. On the
 * platter the record is drawn on top and cuts the disc to its label hole.
 */
function labelDisc(dst, centre, radius, angle, scale) {
  const cx = (centre.x + 0.5) * scale;
  const cy = (centre.y + 0.5) * scale;
  const r = radius * scale;
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++) {
    for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) {
      const [dx, dy] = [px + 0.5 - cx, py + 0.5 - cy];
      if (dx * dx + dy * dy > r * r) continue;
      const u = 0.5 + (dx * cos + dy * sin) / (2 * r);
      const v = 0.5 + (dy * cos - dx * sin) / (2 * r);
      dst.data.set([...labelColour(u, v), 255], (py * dst.width + px) * 4);
    }
  }
}

/**
 * The radius of each ring for a side of the given track lengths: one per
 * track boundary, placed by the playing time before it, outermost first.
 * (The UI uses its own version, which also keeps rings 2 px apart.)
 */
export function ringRadiiFor(trackSeconds) {
  const total = trackSeconds.reduce((sum, seconds) => sum + seconds, 0);
  const [outer, inner] = [RING_RADII.at(-1), RING_RADII[0]];
  let played = 0;
  return trackSeconds.slice(0, -1).map((seconds) => {
    played += seconds;
    return Math.round(outer - (played / total) * (outer - inner));
  });
}

/**
 * Sizes of the boxes on the back of the sleeve, and the air around them. The
 * gap is 3 so that four sides of four tracks fit the 170 px rect (G3 F1).
 */
const BACK = { pad: 6, gap: 3, label: 31, head: 9, row: 8, rows: 4, discHead: 8, sideGap: 6 };

/**
 * The back of the sleeve pulled out over the device: the stand-in label and
 * the title, artist and close boxes on top, then one column per disc with its
 * sides (A, B on disc 1; C, D on disc 2) and the tracks of each side as boxes.
 * Returns the label disc and the boxes, each tagged with its kind.
 */
export function sleeveBackBoxes({ layers }) {
  const { x, y, w } = layers.sleeveBack;
  const { pad, gap, label, head, row, rows, discHead, sideGap } = BACK;
  const boxes = [];
  const box = (kind, bx, by, bw, bh) => boxes.push({ kind, x: bx, y: by, w: bw, h: bh });

  const textX = x + pad + label + pad;
  box("close", x + w - pad - head, y + pad, head, head);
  box("title", textX, y + pad, x + w - pad - head - gap - textX, head + 1);
  box("artist", textX, y + pad + head + 1 + gap, 100, row);

  const column = (w - 3 * pad) / 2;
  [0, 1].forEach((disc) => {
    const cx = x + pad + disc * (column + pad);
    let cy = y + pad + label + 2 * gap;
    box("disc", cx, cy, 50, discHead);
    cy += discHead + gap;
    [0, 1].forEach(() => {
      box("side", cx, cy, head, head);
      box("time", cx + head + gap, cy, 30, head);
      cy += head + gap;
      for (let track = 0; track < rows; track++) {
        box("track", cx, cy, column, row);
        cy += row + (track < rows - 1 ? gap : 0);
      }
      cy += sideGap;
    });
  });
  const centre = { x: x + pad + (label - 1) / 2, y: y + pad + (label - 1) / 2, r: label / 2 };
  return { label: centre, boxes };
}

/** Draws the pulled-out sleeve back: paper (`mist`) with a hard shadow, `ink` boxes and the label. */
function drawSleeveBack(dst, layout, palette, scale) {
  const { sleeveBack } = layout.layers;
  const { label, boxes } = sleeveBackBoxes(layout);
  const [ink, paper] = [palette[INK].rgb, palette[MIST].rgb];
  fillRect(dst, { ...sleeveBack, x: sleeveBack.x + 2, y: sleeveBack.y + 2 }, ink, scale);
  fillRect(dst, sleeveBack, paper, scale);
  outline(dst, sleeveBack, ink, scale);
  for (const { x, y, w, h } of boxes) outline(dst, { x, y, w, h }, ink, scale);
  labelDisc(dst, label, label.r, 0, scale);
}

/** Width of each time box on the line (elapsed on the left, remaining on the right). */
const TIME_BOX = 60;

/**
 * The boxes standing in for text, placed from the `text` areas of the layout:
 * "topBar", or a display kind ("sleeve", "cued", "playing"). The display keeps
 * only the title, the time and notices; the track list is on the sleeve back.
 */
export function textBoxes({ text }, kind) {
  if (kind === "topBar") return [text.wordmark, text.pin, text.minimize, text.close];
  const { title, line, progress } = text;
  if (kind === "sleeve") return [title, line];
  const times = [
    { ...line, w: TIME_BOX },
    { ...line, x: line.x + line.w - TIME_BOX, w: TIME_BOX },
  ];
  if (kind === "playing") return [title, ...times, progress];
  if (kind === "cued") return [title, ...times];
  throw new Error(`unknown text kind "${kind}"`);
}

/**
 * The platter as a circle in art pixels, from the `platter` rect of the layout
 * (the rect is square): its centre and radius.
 * @param {{ layers: { platter: { x: number, y: number, w: number, h: number } } }} layout
 */
export function platterCircle({ layers }) {
  const { x, y, w, h } = layers.platter;
  return { x: x + w / 2, y: y + h / 2, r: Math.min(w, h) / 2 };
}

/**
 * Whether the art pixel (x, y) is on the platter: its centre lies inside the
 * circle or on its edge. The arm's shadow is in ink there and in shade elsewhere
 * (the scene clips its shade layer to outside this circle and its ink layer to inside).
 * @param {{ x: number, y: number, r: number }} circle
 */
export function onPlatter(circle, x, y) {
  return Math.hypot(x + 0.5 - circle.x, y + 0.5 - circle.y) <= circle.r;
}

/**
 * Draws frame `index` of a sheet with its anchor on the art pixel `at`. The
 * arm's shadow is one tone darker than what it falls on (G3 5.60e): the frame
 * keeps its own `shade` off the platter and is drawn in `ink` inside the
 * platter circle, the same frame twice with complementary clips, as the scene
 * does with its two shadow layers.
 * @param {number[]} [ink] the RGB of the shadow on the platter
 */
function blitFrame(dst, sheets, layout, name, index, at, scale, ink = undefined) {
  const sheet = SHEETS.find((candidate) => candidate.name === name);
  const { w } = sheet.frame(layout);
  const anchor = sheet.anchor(layout);
  const [x, y] = [(at.x - anchor.x) * scale, (at.y - anchor.y) * scale];
  const from = { x: index * w, w };
  if (name !== "arm-shadow") return blit(dst, sheets.get(name), x, y, scale, from);
  const circle = platterCircle(layout);
  blit(dst, sheets.get(name), x, y, scale, from, (ax, ay) => onPlatter(circle, ax, ay));
  blit(dst, sheets.get(name), x, y, scale, from, (ax, ay) => !onPlatter(circle, ax, ay), ink);
}

/**
 * Composes one screen: chassis, cover in the sleeve bay (empty when the
 * sleeve is pulled out), the stand-in label under the record, the record, its
 * track-gap rings, the spindle, the arm base, the target light, the cueing
 * lever, the fader cap on its slot, the arm's shadow (shade off the platter, ink on it), the tonearm over it, the text boxes and, on a
 * `back` screen, the pulled-out back of the sleeve over everything.
 * @param {typeof SCREENS[number]} screen
 * @param {Map<string, any>} sheets image of each sheet by name
 * @param {any} layout
 * @param {any} palette
 */
export function composeScreen(screen, sheets, layout, palette, scale = SCALE) {
  const { layers, anchors, size } = layout;
  const out = blank(size.width * scale, size.height * scale);
  blit(out, sheets.get("chassis"), 0, 0, scale);

  const bay = layers.bay;
  const inside = bay.w - 2 * BAY_FRAME;
  const [bayX, bayY] = [(bay.x + BAY_FRAME) * scale, (bay.y + BAY_FRAME) * scale];
  if (!screen.back) blit(out, placeholderCover(inside * scale), bayX, bayY, 1);

  if (screen.record) {
    const hole = (layers.label.w - 1) / 2;
    labelDisc(out, anchors.spindle, hole + 1.5, screen.labelAngle, scale);
    blit(out, sheets.get("record"), layers.record.x * scale, layers.record.y * scale, scale);
    const rings = sheets.get("rings");
    for (const radius of ringRadiiFor(screen.tracks)) {
      const frame = { x: RING_RADII.indexOf(radius) * layers.record.w, w: layers.record.w };
      blit(out, rings, layers.record.x * scale, layers.record.y * scale, scale, frame);
    }
  }
  const { x, y } = anchors.spindle;
  const spindle = palette[screen.record ? INK : MIST].rgb;
  fillRect(out, { x: x - 1, y: y - 1, w: 3, h: 3 }, spindle, scale);
  blitFrame(out, sheets, layout, "arm-base", 0, anchors.armPivot, scale);
  if (screen.light) {
    const lamp = layers.targetLight;
    blitFrame(out, sheets, layout, "target-light", screen.light === "on" ? 1 : 0, lamp, scale);
  }
  if (screen.lever) {
    blitFrame(out, sheets, layout, "cue-lever", screen.lever === "up" ? 1 : 0, layers.cueLever, scale);
  }
  if (screen.volume !== undefined) {
    const cap = { x: capCentre(layout, screen.volume), y: layers.volumeSlot.y + 1 };
    blitFrame(out, sheets, layout, "fader-cap", 0, cap, scale);
  }
  if (screen.arm) {
    const { index } = screen.arm;
    blitFrame(out, sheets, layout, "arm-shadow", index, anchors.armPivot, scale, palette[INK].rgb);
    blitFrame(out, sheets, layout, "arm", index, anchors.armPivot, scale);
  }

  for (const kind of ["topBar", screen.text]) {
    for (const box of textBoxes(layout, kind)) outline(out, box, palette[MIST].rgb, scale);
  }
  if (screen.back) drawSleeveBack(out, layout, palette, scale);
  return out;
}

/**
 * The image of each registered sheet as `art:build` would pick it (retouched
 * over generated), or freshly generated when no PNG exists yet.
 */
export function loadSheets({
  dirs = defaultDirs(),
  sheets = SHEETS,
  layout = readLayout(),
  palette = loadPalette(),
} = {}) {
  return new Map(
    sheets.map((sheet) => [
      sheet.name,
      resolveSheet(sheet.name, dirs)?.image ?? sheet.generate(layout, palette),
    ]),
  );
}

/**
 * Composes every supported screen: a Map from file name to image.
 * @param {{ sheets: Map<string, any>, layout: any, palette: any, scale?: number }} options
 */
export function renderMockups({ sheets, layout, palette, scale = SCALE }) {
  return new Map(
    SCREENS.map((screen) => [
      `${screen.id}.png`,
      composeScreen(screen, sheets, layout, palette, scale),
    ]),
  );
}

/**
 * Writes the mockups into a folder and returns the file paths.
 * @param {string} dir
 * @param {Parameters<typeof renderMockups>[0]} options
 */
export function writeMockups(dir, options) {
  mkdirSync(dir, { recursive: true });
  return [...renderMockups(options)].map(([name, image]) => {
    const file = join(dir, name);
    writePng(file, image);
    return file;
  });
}

if (isMain(import.meta.url)) {
  const out = fileURLToPath(new URL("../../../design/art/mockup", import.meta.url));
  const options = { sheets: loadSheets(), layout: readLayout(), palette: loadPalette() };
  for (const file of writeMockups(out, options)) console.log(`wrote ${file}`);
  for (const { id, reason } of SKIPPED) console.log(`skipped ${id}: ${reason}`);
}
