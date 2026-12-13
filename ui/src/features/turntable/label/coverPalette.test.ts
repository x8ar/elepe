import {
  createPaletteSource,
  loadCoverPixels,
  type CoverDom,
  type CoverPixels,
} from "./coverPalette";

/** A cover of `width` x `height`: left half red, right half blue. */
function twoColourCover(width = 4, height = 4): CoverPixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const left = i % width < width / 2;
    data.set(left ? [200, 30, 30, 255] : [30, 30, 200, 255], i * 4);
  }
  return { data, width, height };
}

/**
 * A DOM whose image loads (or fails) on the next tick, at `natural` size, and whose canvas, made
 * for a given size, returns `read` (by default a two-colour cover of that size).
 */
function fakeDom(options: {
  fail?: boolean;
  natural?: { width: number; height: number };
  read?: (width: number, height: number) => CoverPixels;
}) {
  const natural = options.natural ?? { width: 300, height: 200 };
  const images: { crossOrigin: string | null; src: string }[] = [];
  const canvases: { width: number; height: number; drawn: unknown[][] }[] = [];
  const dom: CoverDom = {
    createImage() {
      const image = {
        crossOrigin: null as string | null,
        naturalWidth: natural.width,
        naturalHeight: natural.height,
        onload: null as (() => void) | null,
        onerror: null as (() => void) | null,
        _src: "",
        get src() {
          return this._src;
        },
        set src(value: string) {
          this._src = value;
          queueMicrotask(() => (options.fail ? this.onerror?.() : this.onload?.()));
        },
      };
      images.push(image);
      return image as unknown as HTMLImageElement;
    },
    createContext(width, height) {
      const canvas = { width, height, drawn: [] as unknown[][] };
      canvases.push(canvas);
      return {
        drawImage: (...args: unknown[]) => canvas.drawn.push(args),
        getImageData: () => (options.read ?? twoColourCover)(width, height),
      } as unknown as CanvasRenderingContext2D;
    },
  };
  return { dom, images, canvases };
}

describe("loadCoverPixels", () => {
  it("asks for the cover with CORS so the canvas stays readable", async () => {
    const { dom, images } = fakeDom({});

    const pixels = await loadCoverPixels("https://i.scdn.co/image/a1", dom);

    expect(images[0]?.crossOrigin).toBe("anonymous");
    expect(images[0]?.src).toBe("https://i.scdn.co/image/a1");
    expect(pixels.width).toBe(64);
  });

  it("reads the cover at its natural size, then resamples it to 64 x 64", async () => {
    const { dom, canvases } = fakeDom({ natural: { width: 300, height: 200 } });

    const { data, width, height } = await loadCoverPixels("https://i.scdn.co/image/a1", dom);

    // One canvas of the natural size, the image drawn whole at the origin (no canvas downscale).
    expect(canvases).toHaveLength(1);
    expect(canvases[0]).toMatchObject({ width: 300, height: 200 });
    expect(canvases[0]?.drawn).toHaveLength(1);
    expect(canvases[0]?.drawn[0]?.slice(1)).toEqual([0, 0]);
    // The result is 64 x 64 and a flat half keeps its exact colour (Pillow's BILINEAR).
    expect([width, height, data.length]).toEqual([64, 64, 64 * 64 * 4]);
    expect([...data.subarray(0, 4)]).toEqual([200, 30, 30, 255]);
    expect([...data.subarray(63 * 4, 64 * 4)]).toEqual([30, 30, 200, 255]);
  });

  it("rejects an image that has no natural size", async () => {
    const { dom } = fakeDom({ natural: { width: 0, height: 0 } });

    await expect(loadCoverPixels("https://i.scdn.co/image/a1", dom)).rejects.toThrow(/no size/);
  });

  it("rejects when the canvas is tainted and cannot be read", async () => {
    const { dom } = fakeDom({
      read: () => {
        throw new DOMException("The canvas has been tainted", "SecurityError");
      },
    });

    await expect(loadCoverPixels("https://i.scdn.co/image/a1", dom)).rejects.toThrow(/tainted/);
  });

  it("rejects when the image does not load", async () => {
    const { dom } = fakeDom({ fail: true });

    await expect(loadCoverPixels("https://i.scdn.co/image/a1", dom)).rejects.toThrow();
  });
});

describe("createPaletteSource", () => {
  it("extracts the palette of the cover and keeps it per album id", async () => {
    const load = vi.fn(async () => twoColourCover());
    const source = createPaletteSource(load);

    const first = await source.palette("a1", "https://i.scdn.co/image/a1");
    const second = await source.palette("a1", "https://i.scdn.co/image/a1");

    expect(first?.colors.length).toBeGreaterThanOrEqual(2);
    expect(second).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(source.peek("a1")).toBe(first);
    expect(source.peek("other")).toBeUndefined();
  });

  it("answers null for a cover that cannot be read, and does not try again", async () => {
    const load = vi.fn(async (): Promise<CoverPixels> => {
      throw new Error("tainted");
    });
    const source = createPaletteSource(load);

    expect(await source.palette("a1", "https://i.scdn.co/image/a1")).toBeNull();
    expect(await source.palette("a1", "https://i.scdn.co/image/a1")).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
    expect(source.peek("a1")).toBeNull();
  });

  it("gives the same palette for the same pixels in two separate sources", async () => {
    const a = createPaletteSource(async () => twoColourCover());
    const b = createPaletteSource(async () => twoColourCover());

    expect(await a.palette("a1", "u")).toEqual(await b.palette("a1", "u"));
  });
});
