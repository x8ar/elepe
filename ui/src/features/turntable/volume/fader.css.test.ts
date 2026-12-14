// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./fader.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const rule = (selector: string) =>
  css.match(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("the fader's focus ring", () => {
  it("is 1 art px wider than the slider on each side, so the ring keeps its distance from the speakers", () => {
    expect(rule(".fader-ring")).toMatch(/box-sizing:\s*border-box/);
    expect(rule(".fader-ring")).toMatch(/padding:\s*0 var\(--px, 1px\)/);
  });

  it("leaves the slider the whole of what the padding leaves, which is the volume rect", () => {
    expect(rule(".fader")).toMatch(/width:\s*100%/);
    expect(rule(".fader")).toMatch(/height:\s*100%/);
  });
});
