import { cleanup, render, waitFor } from "@testing-library/react";

import { createPaletteSource, type CoverPixels } from "../label/coverPalette";
import { labelFor } from "../label/archetypes";
import { extractPalette } from "../label/palette";
import { wearOf } from "../label/wear";
import { CenterLabel } from "./CenterLabel";

// Counts the calls of the wear, which still runs for real: the label is built once per album and cover.
vi.mock("../label/wear", async (importOriginal) => {
  const real = await importOriginal<typeof import("../label/wear")>();
  return { ...real, wearOf: vi.fn(real.wearOf) };
});

afterEach(cleanup);

function cover(left: number[], right: number[]): CoverPixels {
  const data = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) data.set(i % 8 < 4 ? left : right, i * 4);
  return { data, width: 8, height: 8 };
}
const red = [200, 30, 30, 255];
const blue = [30, 30, 200, 255];

const svg = (container: HTMLElement) => container.querySelector("svg") as SVGSVGElement;

describe("CenterLabel", () => {
  it("is a plain shade label while the palette loads", () => {
    const source = createPaletteSource(() => new Promise<CoverPixels>(() => undefined));

    const { container } = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);

    expect(svg(container)).toHaveAttribute("data-archetype", "plain");
    expect(svg(container)).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("circle")).toHaveLength(1);
  });

  it("draws the seeded label from the cover palette once it is read", async () => {
    const pixels = cover(red, blue);
    const source = createPaletteSource(async () => pixels);
    const expected = labelFor("a1", extractPalette(pixels.data, pixels.width, pixels.height));

    const { container } = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);

    await waitFor(() =>
      expect(svg(container)).toHaveAttribute("data-archetype", expected.archetype),
    );
    expect(container.querySelectorAll("svg > circle, svg > polygon")).toHaveLength(expected.shapes.length);
    expect(container.querySelector("text")).toBeNull();
  });

  it.each([
    ["mono, a round design", red, "0.07"],
    ["any other design", blue, "0.04"],
  ])("%s is drawn with its wear after the design: one group for each tone, with one opacity for the whole group", async (_, right, opacity) => {
    const pixels = cover(red, right);
    const expected = labelFor("a1", extractPalette(pixels.data, pixels.width, pixels.height));
    const source = createPaletteSource(async () => pixels);

    const { container } = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);

    await waitFor(() => expect(svg(container)).toHaveAttribute("data-archetype", expected.archetype));
    const groups = [...container.querySelectorAll("svg > g")];
    expect(groups).toHaveLength(expected.wear.length);
    expect(groups.map((group) => [group.getAttribute("fill"), group.getAttribute("opacity"), group.children.length])).toEqual(
      expected.wear.map((wear) => [wear.fill, String(wear.opacity), wear.grains.length]),
    );
    expect(groups.find((group) => group.getAttribute("fill") === "#000000")).toHaveAttribute("opacity", opacity);
    // A grain takes its colour and its opacity from the group, so two that overlap do not darken twice.
    for (const grain of container.querySelectorAll("g circle")) {
      expect(grain.getAttributeNames().sort()).toEqual(["cx", "cy", "r"]);
    }
    // The wear is over the whole design.
    expect([...svg(container).children].slice(-groups.length)).toEqual(groups);
  });

  it("draws the label of the record it is given: record 1 by default and the second record's own (R4-7)", async () => {
    const pixels = cover(red, blue);
    const palette = extractPalette(pixels.data, pixels.width, pixels.height);
    const source = createPaletteSource(async () => pixels);
    const fills = (container: HTMLElement) => [...container.querySelectorAll("svg > circle, svg > polygon")].map((el) => el.getAttribute("fill"));
    const wanted = (record?: 1 | 2) => labelFor("a1", palette, record).shapes.map((shape) => shape.fill ?? "none");

    const first = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    const second = render(<CenterLabel albumId="a1" imageUrl="u" source={source} record={2} />);
    await waitFor(() => expect(svg(first.container)).not.toHaveAttribute("data-archetype", "plain"));
    await waitFor(() => expect(svg(second.container)).not.toHaveAttribute("data-archetype", "plain"));

    expect(wanted(2)).not.toEqual(wanted(1));
    expect(fills(first.container)).toEqual(wanted(1));
    expect(fills(second.container)).toEqual(wanted(2));
  });

  it("marks the label of the record that is leaving, so the stylesheet can show it until the new record's takes over (R4-7)", async () => {
    const source = createPaletteSource(async () => cover(red, blue));
    const view = render(
      <>
        <CenterLabel albumId="a1" imageUrl="u" source={source} outgoing />
        <CenterLabel albumId="a1" imageUrl="u" source={source} />
      </>,
    );
    await waitFor(() => expect(view.container.querySelectorAll("svg:not([data-archetype='plain'])")).toHaveLength(2));

    const [leaving, arriving] = [...view.container.querySelectorAll("svg")];
    expect(leaving).toHaveClass("center-label", "center-label--out");
    expect(arriving).toHaveClass("center-label");
    expect(arriving).not.toHaveClass("center-label--out");
  });

  it("builds the worn label once for an album and its cover, not once for each render", async () => {
    vi.mocked(wearOf).mockClear();
    const source = createPaletteSource(async () => cover(red, red));
    const view = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    await waitFor(() => expect(svg(view.container)).toHaveAttribute("data-archetype", "mono"));

    view.rerender(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    view.rerender(<CenterLabel albumId="a1" imageUrl="u" source={source} />);

    expect(wearOf).toHaveBeenCalledTimes(1);
  });

  it("draws the same label twice for the same album and cover", async () => {
    const source = createPaletteSource(async () => cover(red, blue));
    const first = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    await waitFor(() => expect(svg(first.container)).not.toHaveAttribute("data-archetype", "plain"));
    const second = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);

    expect(second.container.innerHTML).toBe(first.container.innerHTML);
  });

  it("stays plain when the cover cannot be read", async () => {
    const load = vi.fn(async (): Promise<CoverPixels> => {
      throw new Error("tainted");
    });
    const source = createPaletteSource(load);

    const { container } = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(svg(container)).toHaveAttribute("data-archetype", "plain");
  });

  it("stays plain, and reads nothing, without a cover url", () => {
    const load = vi.fn(async () => cover(red, blue));

    const { container } = render(
      <CenterLabel albumId="a1" imageUrl={null} source={createPaletteSource(load)} />,
    );

    expect(svg(container)).toHaveAttribute("data-archetype", "plain");
    expect(load).not.toHaveBeenCalled();
  });

  it("is only an svg of vector shapes, with no raster and no transform of its own: the stylesheet turns and squashes it", async () => {
    const source = createPaletteSource(async () => cover(red, blue));
    const { container } = render(<CenterLabel albumId="a1" imageUrl="u" source={source} />);
    await waitFor(() => expect(svg(container)).not.toHaveAttribute("data-archetype", "plain"));

    expect(container.children).toHaveLength(1);
    expect(svg(container)).toBe(container.firstElementChild);
    expect(container.querySelectorAll("canvas, img, image, foreignObject, text")).toHaveLength(0);
    expect(svg(container)).not.toHaveAttribute("style");
    expect(svg(container)).not.toHaveAttribute("transform");
    expect(svg(container).getAttribute("viewBox")).toBe("-1 -1 2 2");
  });

  it("draws the same shapes whatever size its layer is: nothing in the svg depends on the box it is placed in, so a disc in flight scales the label by its layer alone (5.69n)", async () => {
    const source = createPaletteSource(async () => cover(red, blue));
    const sized = (side: number) => {
      const view = render(
        <div style={{ width: side, height: side }}>
          <CenterLabel albumId="a1" imageUrl="u" source={source} />
        </div>,
      );
      return view;
    };
    const big = sized(39);
    await waitFor(() => expect(svg(big.container)).not.toHaveAttribute("data-archetype", "plain"));
    const small = sized(26);
    await waitFor(() => expect(svg(small.container)).not.toHaveAttribute("data-archetype", "plain"));

    expect(svg(small.container).innerHTML).toBe(svg(big.container).innerHTML);
    expect(svg(big.container).innerHTML.length).toBeGreaterThan(0);
    expect(svg(small.container).outerHTML.replace(/\s*style="[^"]*"/g, "")).toBe(svg(big.container).outerHTML.replace(/\s*style="[^"]*"/g, ""));
    expect(svg(small.container).hasAttribute("width")).toBe(false);
    expect(svg(small.container).hasAttribute("height")).toBe(false);
  });
});
