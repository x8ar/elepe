import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { render, screen } from "@testing-library/react";

import { DEFAULT_PREFERENCES } from "../features/preferences/preferencesStore";
import { applyToRoot } from "../features/preferences/startPreferences";
import { PlateGlass } from "../features/turntable/PlateGlass";
import { layers } from "../features/turntable/scene/layout";
import { snapshot, twoSides } from "../features/turntable/testFixtures";
import { TurntableView } from "../features/turntable/TurntableView";
import { Display } from "./Display";
import { Panel } from "./Panel";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const crtCss = read("./crt.css");

/** The rules of the style sheet, each with its selector list. */
const rules = [...crtCss.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
  selectors: selector!.split(",").map((part) => part.trim()),
  body: body!,
}));
/** Every declaration that applies to the selector, from the shared rules and its own. */
const declarationsOf = (selector: string) =>
  rules
    .filter((rule) => rule.selectors.includes(selector))
    .map((rule) => rule.body)
    .join("\n");
const atomsCss = read("./atoms.css");

/** The style sheets of the display, so jsdom can resolve which rules apply to an element. */
function useStyleSheets() {
  const style = document.createElement("style");
  style.textContent = `${atomsCss}\n${crtCss}`;
  document.head.append(style);
  return () => style.remove();
}

const layerOf = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(".display__crt")!;

describe("the CRT layer in the display", () => {
  let removeStyles = () => {};
  beforeEach(() => {
    removeStyles = useStyleSheets();
    document.documentElement.removeAttribute("data-crt");
  });
  afterEach(() => {
    removeStyles();
    document.documentElement.removeAttribute("data-crt");
  });

  it("is one decorative layer inside the display panel, and no other panel has one", () => {
    const { container } = render(
      <>
        <Display>text</Display>
        <Panel>shelf</Panel>
      </>,
    );

    const found = container.querySelectorAll(".display__crt");
    expect(found).toHaveLength(1);
    expect(found[0]?.parentElement).toHaveClass("display");
    expect(found[0]).toHaveAttribute("aria-hidden", "true");
    expect(found[0]).toBeEmptyDOMElement();
    expect(container.querySelector(".panel .display__crt")).toBeNull();
  });

  it("is on by default and follows the data-crt choice on the root", () => {
    const { container } = render(<Display>text</Display>);
    const layer = layerOf(container);

    // No choice made yet: the effect is on.
    expect(getComputedStyle(layer).display).not.toBe("none");

    applyToRoot(document.documentElement, { ...DEFAULT_PREFERENCES, crt: false });
    expect(document.documentElement).toHaveAttribute("data-crt", "off");
    expect(getComputedStyle(layer).display).toBe("none");

    applyToRoot(document.documentElement, { ...DEFAULT_PREFERENCES, crt: true });
    expect(document.documentElement).toHaveAttribute("data-crt", "on");
    expect(getComputedStyle(layer).display).not.toBe("none");
  });

  it("sits below the text: the layer is an earlier, lower layer than the body that holds it", () => {
    const { container } = render(<Display>text</Display>);
    const layer = layerOf(container);
    const body = screen.getByText("text");

    expect(body).toHaveClass("display__body");
    // the frame glints sit between the two (G3 P5)
    expect(layer.nextElementSibling).toHaveClass("display__frame");
    expect(layer.nextElementSibling?.nextElementSibling).toBe(body);
    expect(getComputedStyle(layer).position).toBe("absolute");
    expect(getComputedStyle(body).position).toBe("relative");
    expect(Number(getComputedStyle(layer).zIndex)).toBeLessThan(
      Number(getComputedStyle(body).zIndex),
    );
    expect(getComputedStyle(layer).pointerEvents).toBe("none");
  });

  it("stays below the live display text and leaves the text on the lines, with no plain background", () => {
    const { container } = render(
      <TurntableView
        state={{ kind: "record", snapshot: snapshot(), at: 0, sides: twoSides, notice: null }}
        now={0}
        onDrop={vi.fn()}
        onChooseSide={vi.fn()}
        onChooseTrack={vi.fn()}
        onLift={vi.fn()}
        onFlip={vi.fn()}
        onEject={vi.fn()}
      />,
    );
    const layer = layerOf(container);
    const heading = screen.getByRole("heading", { name: "Playing side A" });
    const body = heading.closest<HTMLElement>(".display__body")!;

    expect(body.previousElementSibling).toHaveClass("display__frame");
    expect(body.previousElementSibling?.previousElementSibling).toBe(layer);
    expect(layer.contains(heading)).toBe(false);
    for (const element of [body, heading]) {
      const { background, backgroundColor, backgroundImage } = getComputedStyle(element);
      expect(["", "transparent", "rgba(0, 0, 0, 0)"]).toContain(backgroundColor);
      expect(["", "none"]).toContain(backgroundImage);
      expect(background).toBe("");
    }
  });
});

describe("the layers of the display, back to front (G3 P5)", () => {
  let removeStyles = () => {};
  beforeEach(() => {
    removeStyles = useStyleSheets();
  });
  afterEach(() => removeStyles());

  it("the layer order is glass, CRT, frame glints, text", () => {
    const { container } = render(<Display>text</Display>);
    const display = container.querySelector<HTMLElement>(".display")!;
    const [crt, frame, body, ...rest] = [...display.children] as HTMLElement[];

    // the glass is the display's own background, painted before every child
    expect(rest).toHaveLength(0);
    expect([crt, frame, body].map((el) => el?.className.split(" ")[0])).toEqual([
      "display__crt",
      "scene__layer",
      "display__body",
    ]);
    expect(frame).toHaveClass("display__frame");
    const z = [crt, frame, body].map((el) => Number(getComputedStyle(el!).zIndex));
    expect(z[0]).toBeLessThan(z[1]!);
    expect(z[1]).toBeLessThan(z[2]!);
    expect(getComputedStyle(display).backgroundColor).not.toBe("");
  });

  it("draws the frame as the display-frame sprite over the whole display", () => {
    const { container } = render(<Display>text</Display>);
    const frame = container.querySelector<HTMLElement>(".display__frame")!;

    expect(frame).toHaveAttribute("data-layer", "display-frame");
    expect(frame).toHaveAttribute("aria-hidden", "true");
    expect(frame.style.getPropertyValue("--w")).toBe(String(layers.display.w));
    expect(frame.style.getPropertyValue("--h")).toBe(String(layers.display.h));
    expect([frame.style.getPropertyValue("--x"), frame.style.getPropertyValue("--y")]).toEqual(["0", "0"]);
    expect(container.querySelectorAll('[data-layer="display-frame"]')).toHaveLength(1);
  });
});

/** The lines of the rule, derived from the style sheet. Evaluates the lengths with `--px` set. */
function evaluate(expression: string, scale: number): number {
  const tokens = expression
    .replaceAll("var(--px, 1px)", `${scale}px`)
    .match(/calc|max|min|[(),*+]|-(?=\s)|-?\d+(?:\.\d+)?(?:px)?/g);
  if (!tokens) throw new Error(`cannot read ${expression}`);
  let at = 0;
  const next = () => tokens[at++];
  const expr = (): number => {
    let sum = term();
    while (tokens[at] === "+" || tokens[at] === "-") sum += (next() === "+" ? 1 : -1) * term();
    return sum;
  };
  const term = (): number => {
    let product = factor();
    while (tokens[at] === "*") {
      next();
      product *= factor();
    }
    return product;
  };
  const factor = (): number => {
    const token = next()!;
    if (token === "calc" || token === "(") {
      if (token === "calc") next();
      const value = expr();
      next();
      return value;
    }
    if (token === "max" || token === "min") {
      next();
      const values = [expr()];
      while (tokens[at] === ",") {
        next();
        values.push(expr());
      }
      next();
      return token === "max" ? Math.max(...values) : Math.min(...values);
    }
    return parseFloat(token);
  };
  return expr();
}

/** Splits at the commas that are not inside parentheses. */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  [...text].forEach((char, i) => {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  });
  return [...parts, text.slice(from).trim()];
}

/** The device rows that carry ink, over `rows` device rows, as the layer's style sheet paints them. */
function inkRows(scale: number, rows: number, selector = ".display__crt"): number[] {
  const rule = declarationsOf(selector);
  const gradient = /background-image:\s*linear-gradient\(((?:[^()]|\([^()]*(?:\([^()]*\)[^()]*)*\))*)\)/.exec(rule)![1]!;
  const size = /background-size:\s*100%\s+([^;]+);/.exec(rule)![1]!;
  expect(rule).toMatch(/background-repeat:\s*repeat-y/);

  const stops = splitTop(gradient)
    .slice(1)
    .map((stop) => {
      const color = stop.startsWith("var(")
        ? stop.slice(0, stop.indexOf(")") + 1)
        : stop.split(/\s+/)[0]!;
      return { color, at: evaluate(stop.slice(color.length), scale) };
    });
  const period = evaluate(size, scale);

  return Array.from({ length: rows }, (_, y) => y).filter((y) => {
    const centre = (y % period) + 0.5;
    const stop = [...stops].reverse().find((s) => s.at <= centre) ?? stops[0]!;
    return stop.color === "var(--elepe-color-ink)";
  });
}

/** The design's rule (G1 round 2, V4): the last device row of every other art row, every fourth at 1x. */
function designRows(scale: number, artRows: number): number[] {
  const every = scale === 1 ? 4 : 2;
  return Array.from({ length: artRows * scale }, (_, y) => y).filter(
    (y) => Math.floor(y / scale) % every === 0 && y % scale === scale - 1,
  );
}

describe("the scanline period", () => {
  const height = layers.display.h;

  it.each([
    [1, [0, 4, 8]],
    [2, [1, 5, 9]],
    [3, [2, 8, 14]],
    [4, [3, 11, 19]],
  ])("starts at 1x to 4x with the known rows at scale %i", (scale, first) => {
    expect(inkRows(scale, height * scale).slice(0, 3)).toEqual(first);
  });

  it.each([1, 2, 3, 4])("paints the design's rows over the whole display at scale %i", (scale) => {
    const rows = inkRows(scale, height * scale);

    expect(rows).toEqual(designRows(scale, height));
    expect(rows).toHaveLength(scale === 1 ? height / 4 : height / 2);
  });

  it("draws one device row thick, never more", () => {
    for (const scale of [1, 2, 3, 4]) {
      const rows = inkRows(scale, height * scale);
      expect(rows.every((y, i) => i === 0 || y - rows[i - 1]! > 1)).toBe(true);
    }
  });

  it("evaluates a length like the browser does", () => {
    expect(evaluate("calc(var(--px, 1px) - 1px)", 3)).toBe(2);
    expect(evaluate("max(calc(2 * var(--px, 1px)), 4px)", 1)).toBe(4);
    expect(evaluate("max(calc(2 * var(--px, 1px)), 4px)", 3)).toBe(6);
  });
});

describe("the CRT style sheet", () => {
  it("is opaque palette ink on nothing: no other colour, no translucency", () => {
    expect(crtCss).toMatch(/var\(--elepe-color-ink\)/);
    expect(crtCss).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch|oklab)\(|opacity|blur\(/i);
    const tokens = [...crtCss.matchAll(/var\(--elepe-color-([a-z-]+)\)/g)].map((m) => m[1]);
    expect([...new Set(tokens)]).toEqual(["ink"]);
  });

  it("is static, so reduced motion changes nothing: no animation, transition or motion rule", () => {
    expect(declarationsOf(".display__crt")).not.toBe("");
    expect(declarationsOf(".plate__crt")).not.toBe("");
    expect(crtCss).not.toMatch(/animation|transition|@keyframes|transform|@media/);
  });
});

describe("the CRT layer of the plate (R2-D4)", () => {
  // The glass of the plate is 43 x 13 art px: the 46 x 16 `speedPlate` rect less the outline, 1 art px at the
  // top and left and 2 at the bottom and right (the chassis face, as the display's).
  const GLASS_ROWS = layers.speedPlate.h - 3;
  let removeStyles = () => {};
  beforeEach(() => {
    removeStyles = useStyleSheets();
    document.documentElement.removeAttribute("data-crt");
  });
  afterEach(() => {
    removeStyles();
    document.documentElement.removeAttribute("data-crt");
  });

  it("shares one declaration of the lines with the display", () => {
    const withLines = rules.filter((rule) => /linear-gradient/.test(rule.body));

    // one rule paints the lines, and it names both layers; neither layer has a gradient of its own
    expect(withLines).toHaveLength(1);
    expect(withLines[0]!.selectors).toEqual([".display__crt", ".plate__crt"]);
    for (const rule of rules.filter((r) => r.selectors.length === 1)) {
      expect(rule.body, rule.selectors[0]).not.toMatch(/background/);
    }
  });

  it.each([2, 3, 4])("paints the lines on glass rows 0, 2, ..., 12 at scale %i", (scale) => {
    const rows = inkRows(scale, GLASS_ROWS * scale, ".plate__crt");

    expect(rows).toEqual(designRows(scale, GLASS_ROWS));
    expect(rows.map((y) => Math.floor(y / scale))).toEqual([0, 2, 4, 6, 8, 10, 12]);
  });

  it("paints the lines on glass rows 0, 4, 8 and 12 at 1x", () => {
    expect(inkRows(1, GLASS_ROWS, ".plate__crt")).toEqual([0, 4, 8, 12]);
  });

  it("is inset 1 art px at the top and left and 2 at the bottom and right, so it stops at the glass", () => {
    const own = rules.find((rule) => rule.selectors.length === 1 && rule.selectors[0] === ".plate__crt")!.body;

    expect(own).toMatch(
      /inset:\s*var\(--px, 1px\)\s+calc\(2 \* var\(--px, 1px\)\)\s+calc\(2 \* var\(--px, 1px\)\)\s+var\(--px, 1px\)/,
    );
    expect(declarationsOf(".display__crt")).toMatch(/inset:\s*0/);
  });

  it("is hidden by data-crt off together with the display's lines, and shown again by data-crt on", () => {
    const { container } = render(
      <>
        <Display>text</Display>
        <PlateGlass state={{ kind: "idle", notice: null }} now={0} />
      </>,
    );
    const lines = [layerOf(container), container.querySelector<HTMLElement>(".plate__crt")!];

    for (const line of lines) expect(getComputedStyle(line).display).not.toBe("none");
    applyToRoot(document.documentElement, { ...DEFAULT_PREFERENCES, crt: false });
    for (const line of lines) expect(getComputedStyle(line).display).toBe("none");
    applyToRoot(document.documentElement, { ...DEFAULT_PREFERENCES, crt: true });
    for (const line of lines) expect(getComputedStyle(line).display).not.toBe("none");
  });

  it("is one decorative layer inside the plate", () => {
    const { container } = render(<PlateGlass state={{ kind: "idle", notice: null }} now={0} />);
    const found = container.querySelectorAll(".plate__crt");

    expect(found).toHaveLength(1);
    expect(found[0]?.parentElement).toHaveClass("plate");
    expect(found[0]).toHaveAttribute("aria-hidden", "true");
    expect(found[0]).toBeEmptyDOMElement();
  });
});
