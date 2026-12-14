// @vitest-environment node
import { describe, expect, it } from "vitest";

import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import { SHEETS, renderSheets } from "./index.mjs";

const NAMES = [
  "chassis",
  "lid",
  "record",
  "rings",
  "rings-squash",
  "record-size",
  "strobe",
  "sheen",
  "label-ring",
  "flip",
  "arm",
  "arm-shadow",
  "arm-base",
  "cue-lever",
  "target-light",
  "fader-cap",
  "keys",
  "titlebar",
  "icons",
  "display-frame",
  "plate-frame",
  "bevel",
];

describe("renderSheets", () => {
  it("registers 22 sheets, the fader cap, the plate frame and record-size among them", () => {
    expect(SHEETS).toHaveLength(22);
  });

  it("renders every registered sheet by name, in the palette", () => {
    const palette = loadPalette();
    const sheets = renderSheets();
    expect([...sheets.keys()]).toEqual(NAMES);
    expect(SHEETS.map(({ name }: { name: string }) => name)).toEqual(NAMES);
    for (const image of sheets.values()) expect(findViolations(image, palette)).toEqual([]);
  });

  it("no longer registers the rotsprite arm sheets", () => {
    const names = SHEETS.map(({ name }: { name: string }) => name);
    expect(names).not.toContain("arm-down");
    expect(names).not.toContain("arm-up");
  });

  it("is reproducible from one run to the next", () => {
    const hashes = (run: ReturnType<typeof renderSheets>) =>
      [...run].map(([name, image]) => [name, pixelHash(image)]);
    expect(hashes(renderSheets())).toEqual(hashes(renderSheets()));
  });
});
