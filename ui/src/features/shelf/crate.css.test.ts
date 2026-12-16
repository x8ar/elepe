// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./shelf.css", import.meta.url)), "utf8");

describe("crate style sheet", () => {
  it("slides the page in whole steps, when it is flipped to (R3-5)", () => {
    expect(css).toContain("@keyframes crate-in {");
    expect(css).toMatch(/\.crate__page\[data-flip\]\s*\{[^}]*animation:[^;]*steps\(\d+\)/);
  });

  it("does not slide under reduced motion", () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.crate__page\[data-flip\]\s*\{[^}]*animation: none/,
    );
  });

  it("a cover tile has a hover tone of its own: the edge turns from ink to mist (G3 F26)", () => {
    const idle = /\.sleeve-button\s*\{([^}]*)\}/.exec(css)![1]!;
    const hover = /\.sleeve-button:hover\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

    expect(idle).toMatch(/border:[^;]*var\(--elepe-color-ink\)/);
    expect(hover).toMatch(/border-color:\s*var\(--elepe-color-mist\)/);
  });

  it("steps at 12 frames a second, not 25 (G3 F20)", () => {
    const [, ms, steps] = /\.crate__page\[data-flip\]\s*\{[^}]*animation:\s*crate-in\s+(\d+)ms\s+steps\((\d+)\)/.exec(css)!;

    expect(Math.round(Number(steps) / (Number(ms) / 1000))).toBe(12);
  });
});
