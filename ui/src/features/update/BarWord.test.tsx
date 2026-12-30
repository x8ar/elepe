import { render } from "@testing-library/react";

import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import type { Face } from "../window/textMetrics";
import { BAR_GLYPHS, BarWord, wordPath } from "./BarWord";
import { BAR_WORDS } from "./updateTexts";

describe("the letters of the word", () => {
  it("are 9 rows of one width, and cover every word", () => {
    for (const [letter, rows] of Object.entries(BAR_GLYPHS)) {
      expect([letter, rows.length, new Set(rows.map((row) => row.length)).size]).toEqual([letter, 9, 1]);
    }
    for (const letter of Object.values(BAR_WORDS).join("")) expect(BAR_GLYPHS, letter).toHaveProperty([letter]);
  });

  it("make one path, with a dot of air between letters and none at the end", () => {
    expect(wordPath("'t")).toEqual({
      path: "M0 0h1v1h-1zM0 1h1v1h-1zM3 0h1v1h-1zM3 1h1v1h-1zM2 2h3v1h-3zM3 3h1v1h-1zM3 4h1v1h-1zM3 5h1v1h-1zM4 6h1v1h-1z",
      width: 5,
    });
    expect([wordPath("Update").width, wordPath("What's new").width]).toEqual([29, 45]);
  });
});

describe("BarWord", () => {
  const draw = (face: Face) =>
    render(
      <TextMetricsContext.Provider value={textMetricsValue(2, face)}>
        <BarWord kind="news" onPress={() => undefined} />
      </TextMetricsContext.Provider>,
    ).container;

  it("is drawn in the pixel face and live text in the accessible one", () => {
    expect(draw("pixel").querySelector("svg")).toHaveAttribute("viewBox", "0 0 45 9");
    const accessible = draw("accessible");
    expect(accessible.querySelector("svg")).toBeNull();
    expect(accessible).toHaveTextContent("What's new");
  });
});
