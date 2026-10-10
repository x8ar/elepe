// @vitest-environment node
import { describe, expect, it } from "vitest";

import { findViolations, loadPalette } from "../palette.mjs";
import { pixelHash } from "../png.mjs";
import { SHEETS, renderSheets } from "./index.mjs";

describe("renderSheets", () => {
  it("renders every registered sheet by name, in the palette", () => {
    const palette = loadPalette();
    const sheets = renderSheets();
    expect([...sheets.keys()]).toEqual(["chassis", "record", "rings"]);
    expect(SHEETS.map(({ name }: { name: string }) => name)).toEqual(["chassis", "record", "rings"]);
    for (const image of sheets.values()) expect(findViolations(image, palette)).toEqual([]);
  });

  it("is reproducible from one run to the next", () => {
    const hashes = (run: ReturnType<typeof renderSheets>) =>
      [...run].map(([name, image]) => [name, pixelHash(image)]);
    expect(hashes(renderSheets())).toEqual(hashes(renderSheets()));
  });
});
