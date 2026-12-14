// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CLEAR, MIST, createCanvas, getPixel } from "../draw.mjs";
import { GLINT, glint } from "./parts.mjs";

/** The canvas as rows of text: `#` is mist, `.` is clear. */
const picture = (canvas: ReturnType<typeof createCanvas>) =>
  Array.from({ length: canvas.height }, (_, y) =>
    Array.from({ length: canvas.width }, (_, x) => (getPixel(canvas, x, y) === MIST ? "#" : getPixel(canvas, x, y) === CLEAR ? "." : "?")).join(""),
  );

describe("glint", () => {
  it("is the display's 4 step triangle by default", () => {
    expect(GLINT).toBe(4);
    const canvas = createCanvas(8, 6);
    glint(canvas, 1, 1, 1, 1);

    expect(picture(canvas)).toEqual([
      "........",
      ".####...",
      ".###....",
      ".##.....",
      ".#......",
      "........",
    ]);
  });

  it("takes a size: size 3 fills rows of 3, 2 and 1 from the corner, and the default stays 4", () => {
    const small = createCanvas(8, 6);
    glint(small, 1, 1, 1, 1, 3);
    const large = createCanvas(8, 6);
    glint(large, 1, 1, 1, 1);

    expect(picture(small)).toEqual([
      "........",
      ".###....",
      ".##.....",
      ".#......",
      "........",
      "........",
    ]);
    expect(picture(large)).not.toEqual(picture(small));
  });

  it("grows from the bottom right corner in the opposite direction, rows of 1, 2 and 3 from the top", () => {
    const canvas = createCanvas(8, 6);
    glint(canvas, 5, 4, -1, -1, 3);

    expect(picture(canvas)).toEqual([
      "........",
      "........",
      ".....#..",
      "....##..",
      "...###..",
      "........",
    ]);
  });
});
