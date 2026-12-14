// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { decodePng, pixelHash } from "./png.mjs";
import { renderSheets } from "./sheets/index.mjs";

const gen = fileURLToPath(new URL("./gen.mjs", import.meta.url));
const committed = new URL("../../../design/art/generated/", import.meta.url);
/** Each run renders every sheet, the tonearm among them (about a second), twice in a child process: far over the default 5 s when the whole suite shares the CPU. */
const SLOW = 30_000;
const scratch = mkdtempSync(join(tmpdir(), "elepe-gen-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const run = (name: string) => {
  const out = join(scratch, name);
  const result = spawnSync(process.execPath, [gen, "--out", out]);
  expect(result.status).toBe(0);
  return out;
};

describe("art:gen", () => {
  it("writes one PNG per sheet, byte for byte the same on every run", () => {
    const a = run("a");
    const b = run("b");
    expect(readdirSync(a).sort()).toEqual([...renderSheets().keys()].map((name) => `${name}.png`).sort());
    for (const file of readdirSync(a)) {
      expect(readFileSync(join(a, file)).equals(readFileSync(join(b, file)))).toBe(true);
    }
  }, SLOW);

  it("writes the pixels of the sheet generators", () => {
    const out = run("c");
    for (const [name, image] of renderSheets()) {
      const written = decodePng(readFileSync(join(out, `${name}.png`)));
      expect(pixelHash(written)).toBe(pixelHash(image));
    }
  }, SLOW);

  it("matches the committed design/art/generated files", () => {
    for (const [name, image] of renderSheets()) {
      const file = new URL(`${name}.png`, committed);
      expect(pixelHash(decodePng(readFileSync(file)))).toBe(pixelHash(image));
    }
  }, SLOW);
});
