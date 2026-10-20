// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

describe("the device frame styles", () => {
  const bar = read("./topBar.css");
  const device = read("../../styles/device.css");

  it("leaves the top bar to the chassis: the bar has no fill of its own", () => {
    const rule = /\.top-bar\s*\{([^}]*)\}/.exec(bar)?.[1] ?? "";
    expect(rule).not.toMatch(/background/);
    expect(rule).toMatch(/z-index:\s*1;/);
  });

  it("sizes the stage from the art size and places everything inside it", () => {
    expect(device).toMatch(/\.device[^{]*\{[^}]*width:\s*calc\(var\(--art-w\) \* var\(--px/);
    expect(device).toMatch(/\.device[^{]*\{[^}]*position:\s*relative/);
  });

  it("draws no focus ring round a heading that only receives focus from code", () => {
    const rule = /\.device h2:focus[^{]*\{([^}]*)\}/.exec(device)?.[1] ?? "";
    expect(rule).toMatch(/outline:\s*none/);
    expect(rule).toMatch(/box-shadow:\s*none/);
  });

  it("paints only with the four palette tones", () => {
    expect(device).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    const tokens = [...device.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((m) => m[1]);
    for (const token of tokens) expect(["ink", "shade", "sage", "mist"], token).toContain(token);
  });
});
