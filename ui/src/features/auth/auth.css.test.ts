// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./auth.css", import.meta.url)), "utf8");

describe("auth style sheet", () => {
  it("lets a word wider than the box (the setting name) break, as wrapLines counts it", () => {
    expect(css).toMatch(/\.auth__body\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});
