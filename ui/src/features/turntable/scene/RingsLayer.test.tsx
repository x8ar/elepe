import { cleanup, render } from "@testing-library/react";

import { ringFrame, ringRadii } from "../motion/rings";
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
});
