import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";

import { TextMetricsContext, textMetricsValue } from "../features/window/TextMetricsContext";
import { MARK_RATIO, markHeight, SpotifyMark } from "./SpotifyMark";

const file = (name: string) => readFileSync(`src/assets/spotify/${name}.svg`, "utf8");

describe("SpotifyMark", () => {
  it.each([1, 2, 3, 4, 5, 6])("is at least the 70 px wide that Spotify asks for at %ix", (scale) => {
    expect(markHeight(scale) * MARK_RATIO).toBeGreaterThanOrEqual(70);
  });

  it.each([2, 3, 4])("is lower than a key at %ix in both faces, so the key row does not grow", (scale) => {
    for (const face of ["pixel", "accessible"] as const)
      expect(markHeight(scale)).toBeLessThan(textMetricsValue(scale, face).metrics.key * scale);
  });

  it("has the proportions of the official files, which are the same drawing in white and in black", () => {
    const shape = (svg: string) => svg.replace("fill:#fff;", "");
    expect(shape(file("logo-white"))).toBe(file("logo-black"));
    const [, , width, height] = /viewBox="([^"]+)"/.exec(file("logo-black"))![1]!.split(" ").map(Number);
    expect(MARK_RATIO).toBeCloseTo(width! / height!, 5);
  });

  it.each(["white", "black"] as const)("draws the %s file for the %s tone", (tone) => {
    render(<SpotifyMark tone={tone} onClick={() => undefined} />);

    expect(screen.getByRole("button").querySelector("img")!.src).toContain(`logo-${tone}`);
  });

  it.each([
    [2, 20],
    [3, 24],
    [4, 28],
  ])("is, at %ix, %i device pixels high", (scale, height) => {
    expect(markHeight(scale)).toBe(height);
  });

  it("is scaled smoothly, unlike the pixel art", () => {
    expect(readFileSync("src/components/spotifyMark.css", "utf8")).toMatch(/\.spotify-mark img \{[^}]*image-rendering: auto;/);
  });

  it("is a button that says what it does, sized in device pixels", () => {
    render(
      <TextMetricsContext.Provider value={textMetricsValue(3, "pixel")}>
        <SpotifyMark tone="white" onClick={() => undefined} />
      </TextMetricsContext.Provider>,
    );

    const mark = screen.getByRole("button", { name: "Open Spotify" });
    // 24 device pixels are 8 art pixels at 3x.
    expect(mark.style.getPropertyValue("--mark-h")).toBe("8");
    expect(mark.querySelector("img")).toHaveAttribute("alt", "");
  });
});
