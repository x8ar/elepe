// Cue-lever sheet: the cueing lever in the `cueLever` layer, 11 x 16, two
// frames: down, then up. A dark stick with a light knob at its tip, hinged on
// the lower-right rim of the arm base. Down it lies along the rim, up it
// stands clear of it, so the two frames differ at a glance (design.md,
// "Arm base and cueing lever").
//
// The stick is a capsule at least 2 px thick; the knob is a mist disc at its
// tip; the hinge is a small sage disc; one ink pixel outlines the whole.
import { INK, MIST, SAGE, SHADE, toImage } from "../draw.mjs";
import { strip } from "./parts.mjs";

/** The hinge in frame coordinates: on the rim of the base at its lower right. */
const HINGE = { x: 2, y: 8 };
/** Length of the stick from the hinge to the centre of the knob. */
const LENGTH = 7;
const STICK_HALF_WIDTH = 1.1;
const KNOB_RADIUS = 2;
const HINGE_RADIUS = 1.2;
/** Direction of the stick, in degrees clockwise from the right: along the rim (tangent there, up and to the right), then out of it (radial there, down and to the right). */
const ANGLES = { down: -40, up: 45 };

const distanceToSegment = (x, y, from, to) => {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - from.x - t * dx, y - from.y - t * dy);
};

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** One pose of the lever drawn into an empty canvas. */
function drawLever(canvas, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const tip = { x: HINGE.x + LENGTH * Math.cos(radians), y: HINGE.y + LENGTH * Math.sin(radians) };
  const body = new Map();
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (Math.hypot(x - HINGE.x, y - HINGE.y) <= HINGE_RADIUS) body.set(`${x},${y}`, SAGE);
      else if (Math.hypot(x - tip.x, y - tip.y) <= KNOB_RADIUS) body.set(`${x},${y}`, MIST);
      else if (distanceToSegment(x, y, HINGE, tip) <= STICK_HALF_WIDTH) body.set(`${x},${y}`, SHADE);
    }
  }
  for (const [key, tone] of body) {
    const [x, y] = key.split(",").map(Number);
    canvas.px[y * canvas.width + x] = tone;
  }
  for (const key of body.keys()) {
    const [x, y] = key.split(",").map(Number);
    for (const [dx, dy] of NEIGHBOURS) {
      const [nx, ny] = [x + dx, y + dy];
      if (nx < 0 || ny < 0 || nx >= canvas.width || ny >= canvas.height || body.has(`${nx},${ny}`)) continue;
      canvas.px[ny * canvas.width + nx] = INK;
    }
  }
}

export function draw({ layers }) {
  const { w, h } = layers.cueLever;
  return strip(w, h, 2, (canvas, index) => drawLever(canvas, index === 0 ? ANGLES.down : ANGLES.up));
}

export default {
  name: "cue-lever",
  count: 2,
  frame: ({ layers }) => ({ w: layers.cueLever.w, h: layers.cueLever.h }),
  anchor: () => ({ x: 0, y: 0 }),
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
