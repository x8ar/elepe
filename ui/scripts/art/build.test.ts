// @vitest-environment node
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { buildSprites, describePlan, planBuild } from "./build.mjs";
import { decodeIco } from "./ico.mjs";
import { ICO_SIZES, approveIcon, buildIcon, describeIcon, iconOutputs } from "./icon.mjs";
import { pixelHash, readPng } from "./png.mjs";
import { LAYOUT, SHEETS, createBed, iconMasters, palette, solid } from "./testbed";

const beds: ReturnType<typeof createBed>[] = [];
const bed = () => {
  const b = createBed();
  beds.push(b);
  return b;
};
afterEach(() => beds.splice(0).forEach((b) => b.cleanup()));

const build = (b: ReturnType<typeof createBed>) =>
  buildSprites({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT });
const manifest = (b: ReturnType<typeof createBed>) =>
  JSON.parse(readFileSync(join(b.dirs.sprites, "manifest.json"), "utf8"));

describe("art:build", () => {
  it("integrates an approved generated sheet and describes it in the manifest", () => {
    const b = bed();
    const alpha = solid(2, 2, 0);
    b.put("generated", "alpha", alpha);
    b.approve({ alpha });
    const plan = build(b);

    expect(plan.integrated.map(({ name }: { name: string }) => name)).toEqual(["alpha"]);
    expect(pixelHash(readPng(join(b.dirs.sprites, "alpha.png")))).toBe(pixelHash(alpha));
    expect(manifest(b)).toEqual({
      size: { width: 200, height: 300 },
      sheets: { alpha: { frame: { w: 2, h: 2 }, count: 1, anchor: { x: 1, y: 0 } } },
    });
  });

  it("lets the retouched PNG win over the generated one", () => {
    const b = bed();
    const retouched = solid(2, 2, 3);
    b.put("generated", "alpha", solid(2, 2, 0));
    b.put("retouched", "alpha", retouched);
    b.approve({ alpha: retouched });
    build(b);
    expect(pixelHash(readPng(join(b.dirs.sprites, "alpha.png")))).toBe(pixelHash(retouched));
  });

  it("expects count frames in a row and records the count", () => {
    const b = bed();
    const beta = solid(6, 2, 1);
    b.put("generated", "beta", beta);
    b.approve({ beta });
    build(b);
    expect(manifest(b).sheets.beta).toEqual({
      frame: { w: 2, h: 2 },
      count: 3,
      anchor: { x: 0, y: 1 },
    });
  });

  it("leaves a sheet nobody approved out of the sprites and lists it as pending", () => {
    const b = bed();
    b.put("generated", "alpha", solid(2, 2, 0));
    b.put("generated", "beta", solid(6, 2, 1));
    b.approve({ beta: solid(6, 2, 1) });
    const plan = build(b);

    expect(plan.pending).toEqual([{ name: "alpha", reason: "not approved" }]);
    expect(existsSync(join(b.dirs.sprites, "alpha.png"))).toBe(false);
    expect(Object.keys(manifest(b).sheets)).toEqual(["beta"]);
  });

  it("treats an approval of different pixels as pending: the sheet changed", () => {
    const b = bed();
    b.put("generated", "alpha", solid(2, 2, 0));
    b.approve({ alpha: solid(2, 2, 2) });
    expect(planBuild({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT }).pending).toEqual([
      { name: "alpha", reason: "changed since it was approved" },
      { name: "beta", reason: "no PNG yet" },
    ]);
  });

  it("does not integrate a PNG of the wrong size", () => {
    const b = bed();
    const wide = solid(4, 2, 0);
    b.put("generated", "alpha", wide);
    b.approve({ alpha: wide });
    expect(planBuild({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT }).pending[0]).toEqual({
      name: "alpha",
      reason: "is 4x2 but the layout expects 2x2",
    });
  });

  it("drops sprites that are no longer integrated, and is idempotent", () => {
    const b = bed();
    const alpha = solid(2, 2, 0);
    b.put("generated", "alpha", alpha);
    b.approve({ alpha });
    build(b);
    writeFileSync(join(b.dirs.sprites, "old.png"), "x");
    const first = readFileSync(join(b.dirs.sprites, "manifest.json"), "utf8");
    build(b);
    expect(readdirSync(b.dirs.sprites).sort()).toEqual(["alpha.png", "manifest.json"]);
    expect(readFileSync(join(b.dirs.sprites, "manifest.json"), "utf8")).toBe(first);
    expect(first.endsWith("\n")).toBe(true);
  });

  it("writes an empty manifest when nothing is approved", () => {
    const b = bed();
    b.put("generated", "alpha", solid(2, 2, 0));
    build(b);
    expect(manifest(b)).toEqual({ size: { width: 200, height: 300 }, sheets: {} });
  });
});

describe("describePlan", () => {
  it("names what was integrated and why the rest waits", () => {
    const lines = describePlan({
      integrated: [{ name: "alpha", winner: { source: "retouched" } }],
      pending: [{ name: "beta", reason: "not approved" }],
    });
    expect(lines).toEqual(["integrated alpha (retouched)", "pending beta: not approved"]);
  });
});

describe("art:build, the icon", () => {
  const files = (b: ReturnType<typeof createBed>) =>
    existsSync(b.dirs.tauriIcons) ? readdirSync(b.dirs.tauriIcons).sort() : [];
  const hashes = (ico: Buffer) =>
    decodeIco(ico).map(({ image }) => pixelHash(image));

  it("writes nothing while the icon is pending", () => {
    const b = bed();
    b.putIcon();
    const status = buildIcon({ dirs: b.dirs, palette });
    expect(status).toMatchObject({ state: "pending", reason: "not approved" });
    expect(files(b)).toEqual([]);
    expect(describeIcon(status)).toBe("pending icon: not approved");
  });

  it("writes icon.ico and the Tauri PNGs once the masters are approved", () => {
    const b = bed();
    b.putIcon();
    approveIcon({ dirs: b.dirs, palette, today: "2026-10-10" });
    const status = buildIcon({ dirs: b.dirs, palette });
    expect(describeIcon(status)).toBe("integrated icon");
    expect(files(b)).toEqual(["128x128.png", "32x32.png", "icon.ico", "icon.png"]);

    const expected = iconOutputs(iconMasters());
    const ico = readFileSync(join(b.dirs.tauriIcons, "icon.ico"));
    expect(decodeIco(ico).map(({ width }: { width: number }) => width)).toEqual(ICO_SIZES);
    expect(hashes(ico)).toEqual(hashes(expected["icon.ico"]));
    for (const file of ["32x32.png", "128x128.png", "icon.png"]) {
      expect(pixelHash(readPng(join(b.dirs.tauriIcons, file)))).toBe(pixelHash(expected[file]));
    }
  });

  it("treats masters edited after the approval as pending", () => {
    const b = bed();
    b.putIcon();
    approveIcon({ dirs: b.dirs, palette, today: "2026-10-10" });
    b.putIcon(iconMasters(2));
    expect(buildIcon({ dirs: b.dirs, palette })).toMatchObject({
      state: "pending",
      reason: "changed since it was approved",
    });
    expect(files(b)).toEqual([]);
  });

  it("treats missing or broken masters as pending", () => {
    const b = bed();
    expect(buildIcon({ dirs: b.dirs, palette })).toMatchObject({
      state: "pending",
      reason: "the masters have problems: run art:check",
    });
  });
});
