// @vitest-environment node
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { buildSprites } from "./build.mjs";
import { checkArt } from "./check.mjs";
import { pixelHash, writePng } from "./png.mjs";
import { LAYOUT, SHEETS, createBed, palette, solid } from "./testbed";

type Bed = ReturnType<typeof createBed>;
const beds: Bed[] = [];

/** A workspace that passes: both sheets generated, `approved` ones built into sprites. */
function cleanBed(approved: ("alpha" | "beta")[] = []) {
  const b = createBed();
  beds.push(b);
  const generated = { alpha: solid(2, 2, 0), beta: solid(6, 2, 1) };
  b.put("generated", "alpha", generated.alpha);
  b.put("generated", "beta", generated.beta);
  b.approve(Object.fromEntries(approved.map((name) => [name, generated[name]])));
  buildSprites({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT });
  return b;
}
afterEach(() => beds.splice(0).forEach((b) => b.cleanup()));

const check = (b: Bed) => checkArt({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT, palette });
const offPalette = (width: number, height: number) => {
  const image = solid(width, height, 0);
  image.data.set([10, 20, 30, 255], 0);
  return image;
};

describe("art:check", () => {
  it("passes on a consistent workspace, with and without approved sprites", () => {
    expect(check(cleanBed())).toEqual([]);
    expect(check(cleanBed(["alpha", "beta"]))).toEqual([]);
  });

  it("passes on the committed workspace of the repository", () => {
    expect(checkArt()).toEqual([]);
  });

  it.each(["generated", "retouched"] as const)("fails on an off-palette PNG in %s", (folder) => {
    const b = cleanBed();
    b.put(folder, "alpha", offPalette(2, 2));
    expect(check(b).join("\n")).toContain(`${folder}/alpha.png: 1 pixel outside`);
  });

  it("fails on a semi-transparent pixel in an assembled sprite", () => {
    const b = cleanBed(["alpha"]);
    const faint = solid(2, 2, 0);
    faint.data[3] = 128;
    writePng(join(b.dirs.sprites, "alpha.png"), faint);
    expect(check(b).join("\n")).toContain("sprites/alpha.png: 1 pixel outside");
  });

  it("fails when regenerating does not reproduce generated/", () => {
    const b = cleanBed();
    b.put("generated", "alpha", solid(2, 2, 2));
    expect(check(b)).toContain("generated/alpha.png is out of date: run art:gen");
  });

  it("fails on a missing generated sheet and on a PNG with no generator", () => {
    const b = cleanBed();
    rmSync(join(b.dirs.generated, "beta.png"));
    b.put("generated", "stray", solid(2, 2, 0));
    const problems = check(b);
    expect(problems).toContain("generated/beta.png is missing: run art:gen");
    expect(problems).toContain("generated/stray.png belongs to no generator");
  });

  it("fails when an assembled sprite no longer matches its sheet", () => {
    const b = cleanBed(["alpha"]);
    writePng(join(b.dirs.sprites, "alpha.png"), solid(2, 2, 3));
    expect(check(b)).toContain("sprites/alpha.png is out of date: run art:build");
  });

  it("fails when the manifest is stale or missing", () => {
    const b = cleanBed();
    b.approve({ alpha: solid(2, 2, 0) });
    expect(check(b)).toContain("sprites/manifest.json is out of date: run art:build");

    const missing = cleanBed();
    rmSync(join(missing.dirs.sprites, "manifest.json"));
    expect(check(missing)).toContain("sprites/manifest.json is out of date: run art:build");
  });

  it("fails on an integrated sprite without a matching approval", () => {
    const withdrawn = cleanBed(["alpha"]);
    rmSync(withdrawn.dirs.review);
    expect(check(withdrawn)).toContain(
      "sprites/alpha.png is integrated without a matching approval",
    );

    const changed = cleanBed(["alpha"]);
    changed.approve({ alpha: solid(2, 2, 3) });
    expect(check(changed)).toContain("sprites/alpha.png is integrated without a matching approval");
  });

  it("fails on a sprite that belongs to no sheet", () => {
    const b = cleanBed();
    writePng(join(b.dirs.sprites, "ghost.png"), solid(2, 2, 0));
    expect(check(b)).toContain("sprites/ghost.png belongs to no sheet");
  });

  it("fails on a stale retouch, and accepts one whose base still matches", () => {
    const b = cleanBed();
    b.put("retouched", "alpha", solid(2, 2, 3));
    const base = join(b.dirs.retouched, "alpha.base.sha256");

    writeFileSync(base, `${pixelHash(solid(2, 2, 1))}\n`);
    expect(check(b)).toContain(
      "retouched/alpha.png is a stale retouch: generated/alpha.png changed since it was started",
    );

    writeFileSync(base, `${pixelHash(solid(2, 2, 0))}\n`);
    expect(check(b)).toEqual([]);
  });

  it("fails on a retouch that does not record the sheet it started from", () => {
    const b = cleanBed();
    b.put("retouched", "alpha", solid(2, 2, 3));
    expect(check(b)).toContain(
      "retouched/alpha.png has no alpha.base.sha256: art:approve records it",
    );
  });

  it("fails on a PNG of the wrong size", () => {
    const b = cleanBed();
    b.put("retouched", "alpha", solid(4, 2, 3));
    writeFileSync(join(b.dirs.retouched, "alpha.base.sha256"), `${pixelHash(solid(2, 2, 0))}\n`);
    expect(check(b)).toContain("alpha is 4x2 but the layout expects 2x2");
  });
});
