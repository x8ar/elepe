import { extractPalette, type Palette } from "./palette";

/** Pixels read from a cover. */
export interface CoverPixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** The parts of the DOM that reading a cover needs, so tests can stand in for them. */
export interface CoverDom {
  createImage(): HTMLImageElement;
  /** A drawing context for a canvas of `size` x `size`, or null without canvas support. */
  createContext(size: number): CanvasRenderingContext2D | null;
}

export const browserDom: CoverDom = {
  createImage: () => new Image(),
  createContext(size) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    return canvas.getContext("2d", { willReadFrequently: true });
  },
};

/** The cover is read at this size; the palette only needs a coarse view of it. */
const READ_SIZE = 64;

/**
 * Loads a cover into an offscreen canvas and reads its pixels. The image is
 * requested with `crossOrigin="anonymous"`: the Spotify image CDN answers with
 * `Access-Control-Allow-Origin: *` (checked for task 5.42d), so the canvas is
 * not tainted. If it ever is, `getImageData` throws and this rejects.
 */
export function loadCoverPixels(url: string, dom: CoverDom = browserDom): Promise<CoverPixels> {
  return new Promise((resolve, reject) => {
    const image = dom.createImage();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const context = dom.createContext(READ_SIZE);
        if (!context) throw new Error("No canvas to read the cover with");
        context.drawImage(image, 0, 0, READ_SIZE, READ_SIZE);
        const { data, width, height } = context.getImageData(0, 0, READ_SIZE, READ_SIZE);
        resolve({ data, width, height });
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error("The cover did not load"));
    image.src = url;
  });
}

/** Palettes by album id: read once, kept for the session. */
export interface PaletteSource {
  /** The palette of the cover, or null if it cannot be read. */
  palette(albumId: string, imageUrl: string): Promise<Palette | null>;
  /** What is already known: undefined means not read yet, null means unreadable. */
  peek(albumId: string): Palette | null | undefined;
}

export function createPaletteSource(
  load: (url: string) => Promise<CoverPixels> = (url) => loadCoverPixels(url),
): PaletteSource {
  const known = new Map<string, Palette | null>();
  const pending = new Map<string, Promise<Palette | null>>();

  return {
    peek: (albumId) => known.get(albumId),
    palette(albumId, imageUrl) {
      const done = known.get(albumId);
      if (done !== undefined) return Promise.resolve(done);
      let request = pending.get(albumId);
      if (!request) {
        request = load(imageUrl)
          .then(({ data, width, height }) => extractPalette(data, width, height))
          // An unreadable cover is remembered too: the plain label stays and
          // the request is not repeated on every render.
          .catch(() => null)
          .then((palette) => {
            known.set(albumId, palette);
            pending.delete(albumId);
            return palette;
          });
        pending.set(albumId, request);
      }
      return request;
    },
  };
}

/** The palette source the app uses. */
export const coverPalette = createPaletteSource();
