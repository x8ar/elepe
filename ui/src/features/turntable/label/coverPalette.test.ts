import {
  createPaletteSource,
  loadCoverPixels,
  type CoverDom,
  type CoverPixels,
} from "./coverPalette";

/** A 4 x 4 cover: left half red, right half blue. */
function twoColourCover(): CoverPixels {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    const left = i % 4 < 2;
    data.set(left ? [200, 30, 30, 255] : [30, 30, 200, 255], i * 4);
  }
  return { data, width: 4, height: 4 };
}

/** A DOM whose image loads (or fails) on the next tick and whose canvas returns `read`. */
function fakeDom(options: { fail?: boolean; read?: () => CoverPixels }) {
  const images: { crossOrigin: string | null; src: string }[] = [];
  const dom: CoverDom = {
    createImage() {
      const image = {
        crossOrigin: null as string | null,
        naturalWidth: 640,
        naturalHeight: 640,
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
    createContext() {
      return {
        drawImage() {},
        getImageData: () => (options.read ?? twoColourCover)(),
      } as unknown as CanvasRenderingContext2D;
    },
  };
  return { dom, images };
}

describe("loadCoverPixels", () => {
  it("asks for the cover with CORS so the canvas stays readable", async () => {
    const { dom, images } = fakeDom({});

    const pixels = await loadCoverPixels("https://i.scdn.co/image/a1", dom);

    expect(images[0]?.crossOrigin).toBe("anonymous");
    expect(images[0]?.src).toBe("https://i.scdn.co/image/a1");
    expect(pixels.width).toBe(4);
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
