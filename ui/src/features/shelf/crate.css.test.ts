// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./shelf.css", import.meta.url)), "utf8");

describe("crate style sheet", () => {
  it("has no slide: the flip is drawn by two sleeves on the step clock, not by a keyframe animation (R2-D1)", () => {
    expect(css).not.toContain("@keyframes");
    expect(css).not.toMatch(/animation/);
  });

  it("a cover tile has a hover tone of its own: the edge turns from ink to mist (G3 F26)", () => {
    const idle = /\.sleeve-button\s*\{([^}]*)\}/.exec(css)![1]!;
    const hover = /\.sleeve-button:hover\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

    expect(idle).toMatch(/border:[^;]*var\(--elepe-color-ink\)/);
    expect(hover).toMatch(/border-color:\s*var\(--elepe-color-mist\)/);
  });
});
