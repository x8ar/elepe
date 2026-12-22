import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import manifest from "../../../assets/sprites/manifest.json";
import { dimMask, dimMaskHalf, dimMaskWhole, dimMaskWholeHalf, sleeveMaskHalf, sleeveMaskHeld, sleeveMaskWhole } from "./dimMask";
import { SheetsReady } from "./SheetsReady";
import { sheet, type SheetName } from "./sprites";

const names = Object.keys(manifest.sheets) as SheetName[];
const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./sheetsReady.css");

describe("SheetsReady", () => {
  it("holds every sheet of the manifest as a picture and as a mask from the first render", () => {
    const { container } = render(<SheetsReady />);
    const el = container.querySelector<HTMLElement>(".sheets-ready")!;
    for (const name of names) {
      const url = sheet(name).url;
      expect(el.style.backgroundImage, `${name} as a picture`).toContain(url);
      expect(el.style.maskImage, `${name} as a mask`).toContain(url);
    }
  });

  it("holds the trip's four line masks and the sleeve's three from the first render, so no first step is dropped", () => {
    const { container } = render(<SheetsReady />);
    const el = container.querySelector<HTMLElement>(".sheets-ready")!;
    const masks = [dimMask, dimMaskHalf, dimMaskWhole, dimMaskWholeHalf, sleeveMaskHalf, sleeveMaskWhole, sleeveMaskHeld];
    for (const mask of masks) expect(el.style.maskImage, mask.name).toContain(mask());
  });

  it("is decorative and is not a scene layer", () => {
    const { container } = render(<SheetsReady />);
    const el = container.querySelector<HTMLElement>(".sheets-ready")!;
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el).not.toHaveAttribute("data-layer");
  });

  it("is never shown but is never out of the layout, or the browser would not fetch the sheets", () => {
    expect(css).toMatch(/visibility:\s*hidden/);
    expect(css).toMatch(/pointer-events:\s*none/);
    expect(css).not.toMatch(/display:\s*none|content-visibility/);
  });
});
