// @vitest-environment node
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { buildSprites } from "./build.mjs";
import { checkArt } from "./check.mjs";
import { approveIcon, buildIcon, iconOutputs, iconStatus } from "./icon.mjs";
import { encodePng, pixelHash, writePng } from "./png.mjs";
import { LAYOUT, SHEETS, createBed, iconMasters, palette, solid } from "./testbed";

type Bed = ReturnType<typeof createBed>;
const beds: Bed[] = [];

/**
 * A workspace that passes: both sheets generated, `approved` ones built into
 * sprites, the icon masters in place and not approved.
 */
function cleanBed(approved: ("alpha" | "beta")[] = []) {
  const b = createBed();
  beds.push(b);
  b.putIcon();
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

  it("keeps unapproved sheets out of the sprites folder and still passes", () => {
    const b = cleanBed();
    expect(readdirSync(b.dirs.sprites)).toEqual(["manifest.json"]);
    expect(check(b)).toEqual([]);
  });

  // Regenerates every sheet to compare it, the tonearm included (about a second): over the default 5 s when the suite shares the CPU.
  it("passes on the committed workspace of the repository", () => {
    expect(checkArt()).toEqual([]);
  }, 30_000);

  it("gives each generator the workspace it checks, so a sheet derived from another follows the retouch", () => {
    const b = cleanBed();
    // `beta` is derived from the winning `alpha`: dark when `alpha` is retouched, else light.
    const derived = {
      ...SHEETS[1]!,
      generate: (_layout: unknown, _palette: unknown, dirs?: { retouched: string }) =>
        solid(6, 2, existsSync(join(dirs!.retouched, "alpha.png")) ? 0 : 1),
    };
    const sheets = [SHEETS[0]!, derived];
    expect(checkArt({ dirs: b.dirs, sheets, layout: LAYOUT, palette })).toEqual([]);
    b.put("retouched", "alpha", solid(2, 2, 2));
    writeFileSync(join(b.dirs.retouched, "alpha.base.sha256"), `${pixelHash(solid(2, 2, 0))}\n`);
    expect(checkArt({ dirs: b.dirs, sheets, layout: LAYOUT, palette }).join("\n")).toContain("generated/beta.png is out of date");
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

describe("art:check, the icon", () => {
  /** Stand-ins like the ones Tauri ships with: not built from the masters. */
  function putPlaceholders(b: Bed) {
    mkdirSync(b.dirs.tauriIcons, { recursive: true });
    for (const file of ["32x32.png", "128x128.png", "icon.png"]) {
      writeFileSync(join(b.dirs.tauriIcons, file), encodePng(solid(4, 4, 2)));
    }
    writeFileSync(join(b.dirs.tauriIcons, "icon.ico"), "placeholder");
  }
  const approveAndBuild = (b: Bed) => {
    approveIcon({ dirs: b.dirs, palette, today: "2026-10-10" });
    buildIcon({ dirs: b.dirs, palette });
  };

  it("passes while the icon is pending, with the placeholder icons in place", () => {
    const b = cleanBed();
    putPlaceholders(b);
    expect(check(b)).toEqual([]);
    expect(iconStatus({ dirs: b.dirs, palette })).toMatchObject({
      state: "pending",
      reason: "not approved",
    });
  });

  it("passes once the approved icon is built", () => {
    const b = cleanBed();
    putPlaceholders(b);
    approveAndBuild(b);
    expect(check(b)).toEqual([]);
    expect(iconStatus({ dirs: b.dirs, palette }).state).toBe("approved");
  });

  it("fails on a missing master, a master of the wrong size and a stray file", () => {
    const b = cleanBed();
    rmSync(join(b.dirs.icon, "icon-20.png"));
    writePng(join(b.dirs.icon, "icon-24.png"), solid(24, 23, 0));
    writePng(join(b.dirs.icon, "icon-48.png"), solid(48, 48, 0));
    const problems = check(b);
    expect(problems).toContain("icon/icon-20.png is missing");
    expect(problems).toContain("icon/icon-24.png is 24x23 but must be 24x24");
    expect(problems).toContain("icon/icon-48.png is not an icon master");
  });

  it("fails on a master outside the palette", () => {
    const b = cleanBed();
    writePng(join(b.dirs.icon, "icon-16.png"), offPalette(16, 16));
    expect(check(b).join("\n")).toContain("icon/icon-16.png: 1 pixel outside the palette");
  });

  it("fails on icon outputs built from the masters without an approval", () => {
    const b = cleanBed();
    mkdirSync(b.dirs.tauriIcons, { recursive: true });
    const outputs = iconOutputs(iconMasters());
    writeFileSync(join(b.dirs.tauriIcons, "icon.ico"), outputs["icon.ico"]);
    expect(check(b)).toEqual([
      "src-tauri/icons/icon.ico is built from the icon masters without a matching approval",
    ]);
  });

  it("fails when an approved master changed after the approval", () => {
    const b = cleanBed();
    approveAndBuild(b);
    b.putIcon(iconMasters(1));
    expect(check(b)).toEqual([
      "icon changed since it was approved: run art:approve icon, then art:build",
    ]);
  });

  it("fails when the outputs of the approved icon are missing or out of date", () => {
    const b = cleanBed();
    putPlaceholders(b);
    approveIcon({ dirs: b.dirs, palette, today: "2026-10-10" });
    expect(check(b)).toEqual([
      "src-tauri/icons/icon.ico is out of date: run art:build",
      "src-tauri/icons/32x32.png is out of date: run art:build",
      "src-tauri/icons/128x128.png is out of date: run art:build",
      "src-tauri/icons/icon.png is out of date: run art:build",
    ]);

    buildIcon({ dirs: b.dirs, palette });
    rmSync(join(b.dirs.tauriIcons, "icon.png"));
    expect(check(b)).toEqual(["src-tauri/icons/icon.png is missing: run art:build"]);
  });
});
