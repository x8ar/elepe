// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import layout from "../../../../../design/art/layout.json";
import { readPng } from "../../../../scripts/art/png.mjs";
import manifest from "../../../assets/sprites/manifest.json";
import { REST_POSE } from "../motion/frames";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./panelStage.css");

/** The body of the rule with exactly this selector. */
const rule = (selector: string): string =>
  css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*^$>]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

const zOf = (name: string, selector: string): number => {
  const sheet = read(name);
  const body = sheet.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]()="*^$>]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  return Number(body.match(/z-index:\s*(\d+)/)?.[1]);
};

describe("the panel stage's style sheet (R3-3)", () => {
  it("is a box the size of the device art with no pointer event of its own, so the mask needs no offset", () => {
    const body = rule(".panel-stage");
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/left:\s*0/);
    expect(body).toMatch(/top:\s*0/);
    expect(body).toMatch(/width:\s*calc\(var\(--art-w\) \* var\(--px, 1px\)\)/);
    expect(body).toMatch(/height:\s*calc\(var\(--art-h\) \* var\(--px, 1px\)\)/);
    expect(body).toMatch(/pointer-events:\s*none/);
    // What it holds (the panel) takes the pointer again; the strip of chassis never does.
    expect(rule(".panel-stage > .panel")).toMatch(/pointer-events:\s*auto/);
    expect(rule(".panel-stage .panel-stage__strip")).toMatch(/pointer-events:\s*none/);
  });

  it("is hidden at level 0 and masked by the tick's tile at 1 to 15, in whole art pixels anchored on art pixel (0, 0), with no opacity", () => {
    expect(rule(".panel-stage[hidden]")).toMatch(/display:\s*none/);
    const masked = rule(".panel-stage[data-shelf]");
    expect(masked).toMatch(/mask-image:\s*var\(--tile\)/);
    expect(masked).toMatch(/mask-repeat:\s*repeat/);
    expect(masked).toMatch(/mask-size:\s*calc\(4 \* var\(--px, 1px\)\) calc\(4 \* var\(--px, 1px\)\)/);
    expect(masked).toMatch(/mask-position:\s*0 0/);
    expect(masked).toMatch(/image-rendering:\s*pixelated/);
    expect(css).not.toMatch(/opacity|filter|transition|animation|transform|blur|gradient/);
    // The old 2 x 2 tiles are gone, and the mask is not anchored on the panel's own corner.
    expect(css).not.toMatch(/mask-position:\s*calc\(var\(--x\)/);
  });

  it("the strip draws the chassis' own pixels at its own place: its background is the chassis sheet moved by the strip's corner", () => {
    const body = rule(".panel-stage .panel-stage__strip");
    expect(body).toMatch(/background-position:\s*calc\(var\(--x\) \* var\(--px, 1px\) \* -1\) calc\(var\(--y\) \* var\(--px, 1px\) \* -1\)/);
    expect(layout.layers.chassis).toEqual({ x: 0, y: 0, w: 200, h: 300 });
  });

  it("is above every control and the scene (z 2) and under the trip overlay (4) and the settings panel (5)", () => {
    const stage = Number(rule(".panel-stage").match(/z-index:\s*(\d+)/)?.[1]);
    const controls = [
      "../turntable.css",
      "./scene.css",
      "../../../components/atoms.css",
      "../../../components/marquee.css",
      "../../window/topBar.css",
    ].flatMap((name) => [...read(name).matchAll(/z-index:\s*(\d+)/g)].map((match) => Number(match[1])));
    const trip = zOf("./tripOverlay.css", ".trip");
    const settings = zOf("../../window/settings.css", ".settings");

    expect(Math.max(...controls)).toBe(2);
    expect(stage).toBe(3);
    expect(trip).toBe(4);
    expect(settings).toBe(5);
    expect(stage).toBeGreaterThan(Math.max(...controls));
    expect(trip).toBeGreaterThan(stage);
    expect(settings).toBeGreaterThan(trip);
  });
});

describe("what the stage covers at rest (a pin, R3-3)", () => {
  /** The art pixels a frame of a built sheet paints, anchored where the scene anchors it. */
  const painted = (name: "arm" | "arm-shadow", frame: number) => {
    const { frame: size, anchor } = manifest.sheets[name];
    const image = readPng(fileURLToPath(new URL(`../../../assets/sprites/${name}.png`, import.meta.url)));
    const [x0, y0] = [layout.anchors.armPivot.x - anchor.x, layout.anchors.armPivot.y - anchor.y];
    const pixels: { x: number; y: number }[] = [];
    for (let y = 0; y < size.h; y++) {
      for (let x = 0; x < size.w; x++) {
        if (image.data[(y * image.width + frame * size.w + x) * 4 + 3] !== 0) pixels.push({ x: x0 + x, y: y0 + y });
      }
    }
    return pixels;
  };

  it("the arm and its shadow at rest do not meet the record's circle: they would be covered, and dissolved, if they did", () => {
    const { x, y, w } = layout.layers.record;
    const [cx, cy, r] = [x + w / 2, y + w / 2, w / 2];
    const inside = (pixel: { x: number; y: number }) => Math.hypot(pixel.x + 0.5 - cx, pixel.y + 0.5 - cy) <= r;

    const arm = painted("arm", REST_POSE);
    const shadow = painted("arm-shadow", REST_POSE);

    // Both have pixels to test (the pin would pass on an empty frame), and the strip's rows hold some of the arm.
    expect(arm.length).toBeGreaterThan(100);
    expect(shadow.length).toBeGreaterThan(100);
    expect(arm.filter(inside)).toEqual([]);
    expect(shadow.filter(inside)).toEqual([]);
  });
});
