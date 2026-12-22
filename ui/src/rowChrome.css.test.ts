// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { SLEEVE_AIR } from "./features/shelf/crateLayout";
import { ENTRY_CHROME, GAP } from "./features/window/textMetrics";

/** A style sheet with its comments removed. */
const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the rule for exactly `selector`, as a property to value map (none when there is no rule). */
function rule(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.[\]()*+?^$|]/g, "\\$&");
  const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
  return Object.fromEntries(
    (body ?? "")
      .split(";")
      .map((declaration) => declaration.split(/:(.*)/s).map((part) => part.trim()))
      .filter(([property, value]) => property && value) as [string, string][],
  );
}

/** One length in art pixels: `0`, `var(--px, 1px)` or `calc(N * var(--px, 1px))`. */
function art(length: string): number {
  if (length === "0") return 0;
  if (length === "var(--px, 1px)") return 1;
  const times = /^calc\(\s*([\d.]+)\s*\*\s*var\(--px, 1px\)\s*\)$/.exec(length);
  if (times) return Number(times[1]);
  throw new Error(`not a length in art pixels: ${length}`);
}

/** One length as the sheets write it, for splitting a shorthand. */
const LENGTH = /calc\(\s*[\d.]+\s*\*\s*var\(--px, 1px\)\s*\)|var\(--px, 1px\)|0(?![\w.])/g;

/** The lengths of a shorthand (`1 to 4` of them) as top, right, bottom, left. */
function sides(value: string | undefined): [number, number, number, number] {
  const parts = (value ?? "0").match(LENGTH) ?? ["0"];
  const [top = "0", right = top, bottom = top, left = right] = parts;
  return [art(top), art(right), art(bottom), art(left)];
}

/** The height a rule adds to its line: padding above and below, and the rule under it. */
function chrome(block: Record<string, string>): number {
  const [top, , bottom] = sides(block.padding);
  const above = block["padding-top"] ? art(block["padding-top"]) : top;
  const below = block["padding-bottom"] ? art(block["padding-bottom"]) : bottom;
  const border = (block["border-bottom"] ?? "").match(LENGTH)?.[0];
  return above + below + (border ? art(border) : 0);
}

const history = read("./features/history/history.css");
const shelf = read("./features/shelf/shelf.css");
const turntable = read("./features/turntable/turntable.css");
const pager = read("./components/pager.css");

describe("the row chrome the text metrics count", () => {
  it.each([
    ["a history entry", history, ".history__item"],
    ["a track on the open sleeve", shelf, ".side__item"],
    ["a track on the back of the sleeve", turntable, ".turntable__tracks button"],
  ])("%s is its line plus ENTRY_CHROME: air above and a rule below", (_name, css, selector) => {
    expect(chrome(rule(css, selector))).toBe(ENTRY_CHROME);
  });

  it("reads a shorthand of one, two, three and four lengths", () => {
    expect(sides("var(--px, 1px) 0")).toEqual([1, 0, 1, 0]);
    expect(sides("var(--px, 1px) 0 0")).toEqual([1, 0, 0, 0]);
    expect(sides("calc(2 * var(--px, 1px)) var(--px, 1px) 0 calc(3 * var(--px, 1px))")).toEqual([2, 1, 0, 3]);
    expect(chrome({ padding: "var(--px, 1px) 0", "border-bottom": "var(--px, 1px) solid red" })).toBe(3);
  });

  it("the open sleeve has the four gaps sleeveCapacity counts: three between its rows, one between the page and its pager", () => {
    expect(art(rule(shelf, ".sleeve").gap!)).toBe(GAP);
    expect(art(rule(pager, ".pager-region").gap!)).toBe(GAP);
    expect(rule(shelf, ".sleeve__page")["margin-bottom"]).toBeUndefined();
    expect(rule(shelf, ".sleeve__page").margin).toBeUndefined();
  });

  it("the open sleeve's air is the SLEEVE_AIR the paging and sleeveCapacity count, in each of its four places (R5-2)", () => {
    expect(art(rule(shelf, ".side .side__heading")["margin-bottom"]!)).toBe(SLEEVE_AIR);
    expect(art(rule(shelf, ".side + .side")["margin-top"]!)).toBe(SLEEVE_AIR);
    expect(art(rule(shelf, ".sleeve__keys")["margin-top"]!)).toBe(SLEEVE_AIR);
    expect(art(rule(shelf, ".sleeve__keys")["margin-bottom"]!)).toBe(SLEEVE_AIR);
  });
});
