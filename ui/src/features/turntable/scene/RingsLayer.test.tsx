import { cleanup, render } from "@testing-library/react";

import { ringFrame, ringRadii, ringSquashFrame } from "../motion/rings";
import { sheet } from "./sprites";
import { RingsLayer } from "./RingsLayer";

afterEach(cleanup);

const frames = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-layer="ring"]')].map((el) =>
    Number(el.style.getPropertyValue("--frame")),
  );

const side = (tracks: number) => Array.from({ length: tracks }, () => 300_000);

describe("RingsLayer", () => {
  it.each([
    [1, 0],
    [2, 1],
    [4, 3],
    [20, 17],
  ])("stacks a ring per track boundary: %i tracks give %i rings", (tracks, rings) => {
    const { container } = render(<RingsLayer radii={ringRadii(side(tracks))} />);

    expect(frames(container)).toHaveLength(rings);
  });

  it("draws each ring from the rings sheet at its radius, over the record rectangle", () => {
    const radii = ringRadii(side(4));
    const { container } = render(<RingsLayer radii={radii} />);

    expect(frames(container)).toEqual(radii.map(ringFrame));
    const first = container.querySelector<HTMLElement>('[data-layer="ring"]')!;
    expect(first.style.getPropertyValue("--x")).toBe("16");
    expect(first.style.getPropertyValue("--y")).toBe("70");
    expect(first.style.getPropertyValue("--w")).toBe("125");
  });

  describe("squashed (R2-D8)", () => {
    const layers = (container: HTMLElement, name: string) => [...container.querySelectorAll<HTMLElement>(`[data-layer="${name}"]`)];
    const frame = (el: HTMLElement) => Number(el.style.getPropertyValue("--frame"));

    it.each([
      [0, 70],
      [1, 35],
    ] as const)("draws each ring from the rings-squash sheet at width index %i (the %i percent step), one frame per radius", (widthIndex, width) => {
      const radii = ringRadii(side(4));
      const { container } = render(<RingsLayer radii={radii} squash={widthIndex} />);

      const drawn = layers(container, "ring-squash");
      expect(drawn.map(frame)).toEqual(radii.map((radius) => ringSquashFrame(radius, widthIndex)));
      // The full-width rings are not drawn by a squashed set, and each layer is the squash sheet.
      expect(layers(container, "ring")).toHaveLength(0);
      const art = sheet("rings-squash");
      for (const el of drawn) {
        expect(el.style.getPropertyValue("--count")).toBe(String(art.count));
        expect(el.style.backgroundImage).toContain(art.url);
        expect(el.className).toContain(`scene__sq${width}`);
        expect(el.className).toContain("scene__rings-in");
      }
      // Over the record rectangle, like the full-width rings.
      expect(drawn[0]!.style.getPropertyValue("--x")).toBe("16");
      expect(drawn[0]!.style.getPropertyValue("--w")).toBe("125");
    });

    it("an outgoing squashed set is the side that is leaving, named apart from the new side's", () => {
      const radii = ringRadii(side(3));
      const { container } = render(<RingsLayer radii={radii} outgoing squash={1} />);

      const drawn = layers(container, "ring-squash-outgoing");
      expect(drawn.map(frame)).toEqual(radii.map((radius) => ringSquashFrame(radius, 1)));
      expect(layers(container, "ring-squash")).toHaveLength(0);
      for (const el of drawn) expect(el.className).toContain("scene__rings-out");
    });
  });
});
