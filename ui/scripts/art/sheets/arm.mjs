// The tonearm frames, shared by the `arm-down` and `arm-up` sheets. The master
// (the arm at rest, drawn by hand) is turned by every angle of tonearm.mjs
// with rotsprite, and each frame then gets the half-tone pass, which a
// rotation would otherwise ruin. Both sheets are cut from one 14 frame strip
// (the 12 grooves, the runout and the rest), so their poses are identical.
//
// Every frame has the same size, and the pivot is on the same pixel of every
// frame (the anchor), so the UI places a frame by putting its anchor on the
// `armPivot` of the layout whatever the angle.
import { halftoneFrames } from "../halftone.mjs";
import { rotateFrames } from "../rotsprite.mjs";
import { ANCHOR_PIXEL, MASTER, armUpAngles, readMaster } from "../tonearm.mjs";

/** Clear pixels kept round the most extreme pose: rotsprite can spill a pixel past the exact outline. */
const MARGIN = 1;

/** The box, in master pixels, that holds every opaque pixel of the master turned by every angle. */
function poseBounds(master, angles) {
  const [cx, cy] = [MASTER.pivot.x + 0.5, MASTER.pivot.y + 0.5];
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const degrees of angles) {
    const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
    for (let y = 0; y < master.height; y++) {
      for (let x = 0; x < master.width; x++) {
        if (master.data[(y * master.width + x) * 4 + 3] === 0) continue;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const [rx, ry] = [x + dx - cx, y + dy - cy];
          const [px, py] = [cx + cos * rx - sin * ry, cy + sin * rx + cos * ry];
          box.minX = Math.min(box.minX, px);
          box.maxX = Math.max(box.maxX, px);
          box.minY = Math.min(box.minY, py);
          box.maxY = Math.max(box.maxY, py);
        }
      }
    }
  }
  return box;
}

/** What the poses depend on in a layout: the anchors and the label (the runout sits just outside it). */
const layoutKey = ({ anchors, layers }) => JSON.stringify([anchors, layers.label]);

/** Frames and strips already made. The tooling asks for a frame's size and anchor again and again, and the sheets share one render. */
const frames = new Map();
const strips = new Map();

/**
 * The frame of the arm sheets: its size, where the master sits in it
 * (`offset`) and the pivot pixel (`anchor`). The size is the tightest box
 * round every pose plus `MARGIN`. The master is placed so that the pivot
 * pixel has the (x + y) parity of the layout's `armPivot`: then the checker of
 * the half-tone pass, laid on each frame's own corner, falls on the lattice of
 * the whole device.
 */
export function armFrame(layout) {
  const key = layoutKey(layout);
  if (!frames.has(key)) frames.set(key, measureFrame(layout));
  return frames.get(key);
}

function measureFrame(layout) {
  const { anchors } = layout;
  const { minX, minY, maxX, maxY } = poseBounds(readMaster("arm-master"), armUpAngles(layout));
  let offset = { x: MARGIN - Math.floor(minX), y: MARGIN - Math.floor(minY) };
  let w = Math.ceil(maxX) + MARGIN + offset.x;
  const h = Math.ceil(maxY) + MARGIN + offset.y;
  const parity = ANCHOR_PIXEL.x + ANCHOR_PIXEL.y + offset.x + offset.y + anchors.armPivot.x + anchors.armPivot.y;
  if (parity % 2 !== 0) {
    offset = { x: offset.x + 1, y: offset.y };
    w += 1;
  }
  return { w, h, offset, anchor: { x: ANCHOR_PIXEL.x + offset.x, y: ANCHOR_PIXEL.y + offset.y } };
}

/** The master in a clear image the size of the frame, at the frame's offset. */
function placeMaster(master, { w, h, offset }) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < master.height; y++) {
    const row = master.data.subarray(y * master.width * 4, (y + 1) * master.width * 4);
    data.set(row, ((y + offset.y) * w + offset.x) * 4);
  }
  return { width: w, height: h, data };
}

/** The 14 frame strip of the arm: the grooves, the runout and the rest, turned and half-toned. */
export function armStrip(layout, palette) {
  const key = JSON.stringify([layoutKey(layout), palette]);
  if (strips.has(key)) return strips.get(key);
  const frame = armFrame(layout);
  const pivot = { x: MASTER.pivot.x + 0.5 + frame.offset.x, y: MASTER.pivot.y + 0.5 + frame.offset.y };
  const placed = placeMaster(readMaster("arm-master"), frame);
  const turned = rotateFrames(placed, palette, armUpAngles(layout), pivot);
  const strip = halftoneFrames(turned, palette, frame.w);
  strips.set(key, strip);
  return strip;
}

/** The first `count` frames of a strip. */
export function firstFrames(strip, count, frameWidth) {
  const width = count * frameWidth;
  const data = new Uint8Array(width * strip.height * 4);
  for (let y = 0; y < strip.height; y++) {
    data.set(strip.data.subarray(y * strip.width * 4, (y * strip.width + width) * 4), y * width * 4);
  }
  return { width, height: strip.height, data };
}
