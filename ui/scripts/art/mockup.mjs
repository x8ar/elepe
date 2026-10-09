// CLI: `pnpm -C ui art:mockup` composes the brief screens that the current
// sheets can support at 3x into design/art/mockup/ (gitignored), so the art
// can be judged in context before it is approved (gate G1).
//
// Everything is placed from design/art/layout.json. The sheets are whatever
// `art:build` would pick (retouched wins over generated), approved or not.
// The album cover is a placeholder in full colour and keeps its own pixels
// (it is drawn at the output size, never scaled up from art pixels); text is
// shown only as outlined boxes, because live text arrives with the UI.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readLayout } from "./layout.mjs";
import { loadPalette } from "./palette.mjs";
import { writePng } from "./png.mjs";
import { SHEETS } from "./sheets/index.mjs";
import { defaultDirs, isMain, resolveSheet } from "./workspace.mjs";

/** The mockup magnification: one art pixel is a 3x3 block. */
export const SCALE = 3;

/** Index in the palette of the lightest tone, used for text boxes and the spindle on bare metal. */
const MIST = 3;
const INK = 0;
/** The sleeve bay keeps a 2 pixel frame around the cover (rim and lip). */
const BAY_FRAME = 2;

/** The brief screens (design/brief/brand.md section 6) the current sheets can show. */
export const SCREENS = [
  { id: "04-sleeve", record: false, labelAngle: 0, text: "sleeve" },
  { id: "05-cued", record: true, labelAngle: 0, text: "cued" },
  { id: "06-playing", record: true, labelAngle: 40, text: "playing" },
];

/** The other brief screens, with the reason each is not composed yet. */
export const SKIPPED = [
  { id: "01-connect", reason: "needs the closed-lid sheet (lid), which is not drawn yet" },
  { id: "02-spotify-not-open", reason: "same art as 05-cued; only the display text differs" },
  { id: "03-shelf", reason: "needs the shelf design (where the covers sit), decided after this" },
  { id: "07-needle-up", reason: "needs the tonearm and the target light sheets (5b-3)" },
  { id: "08-runout", reason: "needs the tonearm sheet (5b-3)" },
  { id: "09-last-side", reason: "needs the tonearm sheet (5b-3)" },
  { id: "10-back-to-sleeve", reason: "same art as 04-sleeve; only the motion differs" },
  { id: "11-history", reason: "same art as 05-cued; only the display text differs" },
  { id: "12-offline", reason: "same art as 05-cued; only the display text differs" },
];

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (from, to, t) => from.map((v, i) => Math.round(lerp(v, to[i], t)));

/** The colour of the placeholder cover at (u, v), both from 0 to 1: sun, stripe, sea. */
function coverColour(u, v) {
  if ((u - 0.62) ** 2 + (v - 0.36) ** 2 < 0.2 ** 2) return [250, 225, 110];
  if (v > 0.68) return mix([25, 125, 130], [10, 60, 85], (v - 0.68) / 0.32);
  if (Math.abs(u - v * 0.6 - 0.08) < 0.035) return [250, 244, 232];
  return mix([240, 140, 70], [120, 50, 130], v / 0.68);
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
 * pixel becoming a `scale` by `scale` block.
 */
function blit(dst, src, x, y, scale) {
  for (let sy = 0; sy < src.height; sy++) {
    for (let sx = 0; sx < src.width; sx++) {
      const rgba = src.data.subarray((sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4);
      if (rgba[3] === 0) continue;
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
 * Paints the cover as a disc of `radius` art pixels around `centre`, turned
 * by `angle` degrees, at the output resolution. The record is drawn on top
 * and cuts the disc to its label hole.
 */
function coverDisc(dst, centre, radius, angle, scale) {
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
      dst.data.set([...coverColour(u, v), 255], (py * dst.width + px) * 4);
    }
  }
}

/** The boxes standing in for text: "topBar", or a display kind ("sleeve", "cued", "playing"). */
export function textBoxes({ layers }, kind) {
  if (kind === "topBar") {
    const { x, y, w } = layers.topBar;
    const control = (i) => ({ x: x + w - 2 - 9 * (i + 1) - 2 * i, y: y + 1, w: 9, h: 9 });
    return [{ x: x + 3, y: y + 2, w: 40, h: 8 }, control(0), control(1), control(2)];
  }
  const { x, y, w } = layers.display;
  const left = x + 6;
  const title = { x: left, y: y + 5, w: w - 12, h: 10 };
  if (kind === "sleeve") {
    return [title, { x: left, y: y + 19, w: 100, h: 8 }, { x: left, y: y + 29, w: 70, h: 8 }];
  }
  const row = [
    { x: left, y: y + 20, w: 60, h: 9 },
    { x: x + w - 6 - 60, y: y + 20, w: 60, h: 9 },
  ];
  if (kind === "playing") return [title, ...row, { x: left, y: y + 33, w: w - 12, h: 4 }];
  if (kind === "cued") return [title, ...row];
  throw new Error(`unknown text kind "${kind}"`);
}

/**
 * Composes one screen: chassis, cover in the sleeve bay, cover under the
 * label, the record, the spindle and the text boxes.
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
  blit(out, placeholderCover(inside * scale), bayX, bayY, 1);

  if (screen.record) {
    const hole = (layers.label.w - 1) / 2;
    coverDisc(out, anchors.spindle, hole + 1.5, screen.labelAngle, scale);
    blit(out, sheets.get("record"), layers.record.x * scale, layers.record.y * scale, scale);
  }
  const { x, y } = anchors.spindle;
  const spindle = palette[screen.record ? INK : MIST].rgb;
  fillRect(out, { x: x - 1, y: y - 1, w: 3, h: 3 }, spindle, scale);

  for (const kind of ["topBar", screen.text]) {
    for (const box of textBoxes(layout, kind)) outline(out, box, palette[MIST].rgb, scale);
  }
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
