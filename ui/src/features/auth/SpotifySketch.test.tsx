import { render } from "@testing-library/react";

import { SKETCH_HEIGHT, SpotifySketch } from "./SpotifySketch";
import type { Lit } from "./setupTexts";

const LITS: Lit[] = ["create", "name", "address", "save", "id"];

function sketch(lit: Lit) {
  const { container } = render(<SpotifySketch lit={lit} />);
  return container.firstElementChild as HTMLElement;
}

/** The boxes of a tone, each as `x,y,w,h` in art pixels. */
const boxes = (drawing: HTMLElement, tone: string) =>
  [...drawing.querySelectorAll<HTMLElement>(`i[data-c="${tone}"]`)].map((box) =>
    ["--x", "--y", "--w", "--h"].map((name) => box.style.getPropertyValue(name)).join(),
  );

const words = (drawing: HTMLElement) => [...drawing.querySelectorAll("span")].map((word) => word.textContent);

describe("the drawing of a step", () => {
  it.each(LITS)("%s is hidden from a screen reader, has no key and is 66 art px high", (lit) => {
    const drawing = sketch(lit);

    expect(drawing).toHaveAttribute("aria-hidden", "true");
    expect(drawing.querySelector("button, a, input, textarea, [tabindex]")).toBeNull();
    expect(SKETCH_HEIGHT).toBe(66);
    expect(drawing.style.getPropertyValue("--sketch-h")).toBe("66");
  });

  it.each([
    ["create", ["Create\u00a0app"]],
    ["name", ["App name", "App description"]],
    ["address", ["Redirect\u00a0URI,", "then Add"]],
    ["save", ["Tick the box,", "then Save"]],
    ["id", ["Client\u00a0ID", "Client\u00a0secret"]],
  ] as const)("%s names its part with Spotify's labels", (lit, expected) => {
    expect(words(sketch(lit))).toEqual(expected);
  });

  // The places are those of the approved drawings.
  it.each([
    ["create", ["42,10,15,7"]],
    ["name", ["7,11,50,5", "7,20,50,5"]],
    ["address", ["7,38,36,5", "46,38,11,5"]],
    ["save", ["9,47,6,6", "7,56,16,6"]],
    ["id", ["7,22,37,7"]],
  ] as const)("%s lights the place to act", (lit, places) => {
    const drawing = sketch(lit);

    for (const place of places) expect(boxes(drawing, "mist"), place).toContain(place);
  });

  // As Spotify's page has them: the box to tick in a row of its own, and "Save" under it at the left.
  it.each(["name", "address", "save"] as const)("%s has 'Save' under the row of the box to tick", (lit) => {
    const drawing = sketch(lit);

    expect(boxes(drawing, "shade"), "the row").toContain("7,46,50,8");
    expect(boxes(drawing, lit === "save" ? "mist" : "shade"), "Save").toContain("7,56,16,6");
  });

  it("points at the box to tick and at 'Save', each on its own", () => {
    const heads = boxes(sketch("save"), "mist").filter((box) => box.endsWith(",1,5"));

    expect(heads).toEqual(["60,48,1,5", "27,57,1,5"]);
  });

  it("writes a line in each field that an earlier step filled", () => {
    const done = (lit: Lit) => boxes(sketch(lit), "sage").filter((box) => /^10,\d+,(25|18),1$/.test(box));

    expect(done("name")).toEqual([]);
    expect(done("address")).toEqual(["10,13,25,1", "10,22,25,1"]);
    expect(done("save")).toEqual(["10,13,25,1", "10,22,25,1", "10,40,18,1"]);
  });

  it("dims 'Client secret', and nothing else", () => {
    for (const lit of LITS) {
      const dimmed = [...sketch(lit).querySelectorAll("[data-dim]")].map((word) => word.textContent);
      expect(dimmed, lit).toEqual(lit === "id" ? ["Client\u00a0secret"] : []);
    }
  });
});
