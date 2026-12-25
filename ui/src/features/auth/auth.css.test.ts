// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./auth.css", import.meta.url)), "utf8");

/** The stylesheet without its comments, as its rules: each selector with its declarations. */
const rules = (sheet: string) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors!.split(",").map((selector) => ({ selector: selector.trim(), body: body! })),
  );

/** The specificity of a selector made of classes and element names: classes count 10, elements 1. */
const weight = (selector: string): number =>
  10 * (selector.match(/\.[\w-]+/g)?.length ?? 0) + (selector.match(/(^|\s)[a-z][\w-]*/g)?.length ?? 0);

/** The weight of the reset in `device.css` that zeroes the margin of `element` inside the device. */
const reset = (element: string): number => {
  const device = readFileSync(fileURLToPath(new URL("../../styles/device.css", import.meta.url)), "utf8");
  const zero = rules(device).find(({ selector, body }) => selector === `.device ${element}` && /margin:\s*0;/.test(body));
  expect(zero, `the reset of ${element}`).toBeDefined();
  return weight(zero!.selector);
};

describe("auth style sheet", () => {
  it("lets a word wider than the box (the setting name) break, as wrapLines counts it", () => {
    expect(css).toMatch(/\.auth__body\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});

describe("the login block keeps its air over the reset of the device", () => {
  /** The rule of this sheet that sets the margin under the element of `className`. */
  const margin = (className: string) =>
    rules(css).find(({ selector, body }) => selector.endsWith(className) && /margin-bottom:/.test(body));

  it("puts 2 art px under the body, by a selector with more weight than `.device p`, so the key's ink edge leaves a clear row", () => {
    const body = margin(".auth__body")!;

    expect(body.body).toMatch(/margin-bottom:\s*calc\(2 \* var\(--px, 1px\)\)/);
    expect(weight(body.selector)).toBeGreaterThan(reset("p"));
  });

  it("puts 1 art px under the heading, by a selector with more weight than the heading reset", () => {
    const heading = margin(".auth__heading")!;

    expect(heading.body).toMatch(/margin-bottom:\s*var\(--px, 1px\)/);
    expect(weight(heading.selector)).toBeGreaterThan(reset("h2"));
  });
});

describe("the waiting screen", () => {
  const declarations = (selector: string) => rules(css).find((rule) => rule.selector === selector)?.body ?? "";

  it("is as tall as the panel, so that its key rests at the bottom left", () => {
    const section = declarations('.auth[data-state="connecting"]');
    const key = declarations('.auth[data-state="connecting"] .auth__action');

    expect(section).toMatch(/display:\s*flex/);
    expect(section).toMatch(/flex-direction:\s*column/);
    expect(section).toMatch(/height:\s*calc\(var\(--panel-h\) \* var\(--px, 1px\)\)/);
    expect(key).toMatch(/margin-top:\s*auto/);
    expect(key).toMatch(/align-self:\s*flex-start/);
  });
});
