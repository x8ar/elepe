// @vitest-environment node
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { approveSheet } from "./approve.mjs";
import { buildSprites } from "./build.mjs";
import { iconHash } from "./icon.mjs";
import { pixelHash, writePng } from "./png.mjs";
import { LAYOUT, SHEETS, createBed, iconMasters, palette, solid } from "./testbed";
import { readReview } from "./workspace.mjs";

type Bed = ReturnType<typeof createBed>;
const beds: Bed[] = [];
const bed = () => {
  const b = createBed();
  beds.push(b);
  return b;
};
afterEach(() => beds.splice(0).forEach((b) => b.cleanup()));

const approve = (b: Bed, name: string, extra = {}) =>
  approveSheet(name, { dirs: b.dirs, sheets: SHEETS, layout: LAYOUT, palette, ...extra });
const baseFile = (b: Bed, name: string) => join(b.dirs.retouched, `${name}.base.sha256`);

describe("art:approve", () => {
  it("stores the pixel hash and the date of the generated sheet", () => {
    const b = bed();
    const alpha = solid(2, 2, 0);
    b.put("generated", "alpha", alpha);
    approve(b, "alpha", { today: "2026-10-09" });
    expect(readReview(b.dirs)).toEqual({ alpha: { sha256: pixelHash(alpha), date: "2026-10-09" } });
  });

  it("approves the retouched PNG when there is one, and records the generated base", () => {
    const b = bed();
    const generated = solid(2, 2, 0);
    const retouched = solid(2, 2, 3);
    b.put("generated", "alpha", generated);
    b.put("retouched", "alpha", retouched);
    approve(b, "alpha", { today: "2026-10-10" });
    expect(readReview(b.dirs).alpha).toEqual({ sha256: pixelHash(retouched), date: "2026-10-10" });
    expect(readFileSync(baseFile(b, "alpha"), "utf8")).toBe(`${pixelHash(generated)}\n`);
  });

  it("keeps the other approvals and replaces an older approval of the same sheet", () => {
    const b = bed();
    const beta = solid(6, 2, 1);
    b.put("generated", "alpha", solid(2, 2, 0));
    b.put("generated", "beta", beta);
    b.approve({ beta, alpha: solid(2, 2, 2) }, "2026-10-01");
    approve(b, "alpha", { today: "2026-10-09" });
    const review = readReview(b.dirs);
    expect(review.alpha).toEqual({ sha256: pixelHash(solid(2, 2, 0)), date: "2026-10-09" });
    expect(review.beta).toEqual({ sha256: pixelHash(beta), date: "2026-10-01" });
  });

  it("defaults the date to today (YYYY-MM-DD) and lets build integrate the sheet", () => {
    const b = bed();
    b.put("generated", "alpha", solid(2, 2, 0));
    b.put("generated", "beta", solid(6, 2, 1));
    approve(b, "alpha");
    expect(readReview(b.dirs).alpha?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const plan = buildSprites({ dirs: b.dirs, sheets: SHEETS, layout: LAYOUT });
    expect(plan.integrated.map(({ name }: { name: string }) => name)).toEqual(["alpha"]);
  });

  it.each([
    ["an unknown sheet", "gamma", /unknown sheet "gamma".*alpha, beta, icon/],
    ["a sheet without a PNG", "alpha", /alpha has no PNG yet/],
  ])("refuses %s and writes nothing", (_, name, message) => {
    const b = bed();
    expect(() => approve(b, name)).toThrow(message);
    expect(existsSync(b.dirs.review)).toBe(false);
  });

  it("refuses a PNG outside the palette", () => {
    const b = bed();
    const off = solid(2, 2, 0);
    off.data.set([10, 20, 30, 255], 0);
    b.put("generated", "alpha", off);
    expect(() => approve(b, "alpha")).toThrow(/alpha.png.*1 pixel outside the palette/);
    expect(existsSync(b.dirs.review)).toBe(false);
  });

  it("refuses a PNG of the wrong size", () => {
    const b = bed();
    b.put("generated", "alpha", solid(4, 2, 0));
    expect(() => approve(b, "alpha")).toThrow(/is 4x2 but the layout expects 2x2/);
    expect(existsSync(b.dirs.review)).toBe(false);
  });

  it("refuses a stale retouch until it is rebased on the current generated sheet", () => {
    const b = bed();
    const retouched = solid(2, 2, 3);
    b.put("generated", "alpha", solid(2, 2, 0));
    b.put("retouched", "alpha", retouched);
    writeFileSync(baseFile(b, "alpha"), `${pixelHash(solid(2, 2, 1))}\n`);

    expect(() => approve(b, "alpha")).toThrow(/stale retouch.*--rebase/);
    expect(existsSync(b.dirs.review)).toBe(false);

    approve(b, "alpha", { rebase: true, today: "2026-10-09" });
    expect(readFileSync(baseFile(b, "alpha"), "utf8")).toBe(`${pixelHash(solid(2, 2, 0))}\n`);
    expect(readReview(b.dirs).alpha?.sha256).toBe(pixelHash(retouched));
  });

  it("approves a retouch that has no generated sheet to start from", () => {
    const b = bed();
    const organic = solid(2, 2, 2);
    b.put("retouched", "alpha", organic);
    approve(b, "alpha", { today: "2026-10-09" });
    expect(readReview(b.dirs).alpha?.sha256).toBe(pixelHash(organic));
    expect(existsSync(baseFile(b, "alpha"))).toBe(false);
  });
});

describe("art:approve icon", () => {
  const offPalette = (size: number) => {
    const image = solid(size, size, 0);
    image.data.set([10, 20, 30, 255], 0);
    return image;
  };

  it("stores one hash covering the six masters, and keeps the sheet approvals", () => {
    const b = bed();
    const alpha = solid(2, 2, 0);
    b.put("generated", "alpha", alpha);
    b.approve({ alpha }, "2026-10-01");
    b.putIcon();
    expect(approve(b, "icon", { today: "2026-10-10" })).toMatchObject({
      name: "icon",
      source: "icon",
    });
    expect(readReview(b.dirs)).toEqual({
      alpha: { sha256: pixelHash(alpha), date: "2026-10-01" },
      icon: { sha256: iconHash(iconMasters()), date: "2026-10-10" },
    });
  });

  it("hashes the pixels of every master", () => {
    expect(iconHash(iconMasters())).toMatch(/^[0-9a-f]{64}$/);
    const touched = iconMasters();
    touched.get(36)!.data.fill(0, 0, 4);
    expect(iconHash(touched)).not.toBe(iconHash(iconMasters()));
  });

  it.each([
    ["a missing master", (b: Bed) => rmSync(join(b.dirs.icon, "icon-16.png")), /icon-16.png is missing/],
    [
      "a master of the wrong size",
      (b: Bed) => writePng(join(b.dirs.icon, "icon-30.png"), solid(31, 30, 0)),
      /icon-30.png is 31x30 but must be 30x30/,
    ],
    [
      "a master outside the palette",
      (b: Bed) => writePng(join(b.dirs.icon, "icon-32.png"), offPalette(32)),
      /icon-32.png: 1 pixel outside the palette/,
    ],
  ])("refuses %s and writes nothing", (_, spoil, message) => {
    const b = bed();
    b.putIcon();
    spoil(b);
    expect(() => approve(b, "icon")).toThrow(message);
    expect(existsSync(b.dirs.review)).toBe(false);
  });
});
