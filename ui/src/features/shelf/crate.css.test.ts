// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./shelf.css", import.meta.url)), "utf8");

describe("crate style sheet", () => {
  it("slides the page in whole steps", () => {
    expect(css).toContain("@keyframes crate-in {");
    expect(css).toMatch(/\.crate__page\s*\{[^}]*animation:[^;]*steps\(\d+\)/);
  });

  it("does not slide under reduced motion", () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.crate__page\s*\{[^}]*animation: none/,
    );
  });
});
