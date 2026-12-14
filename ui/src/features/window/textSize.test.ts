import {
  ACCESSIBLE_CAP_RATIO,
  PIXEL_FONT_PX_PER_K,
  TEXT_AREA_ART_HEIGHT,
  lineHeight,
  textSize,
  trackTextSize,
} from "./textSize";

afterEach(() => {
  for (const name of [
    "--text-k",
    "--text-cap",
    "--text-size",
    "--text-line-pixel",
    "--text-line-accessible",
  ]) {
    document.documentElement.style.removeProperty(name);
  }
});

describe("textSize", () => {
  it("steps the pixel face by whole multiples of 1000 / 38 device px, k = floor(9.5 N / 19)", () => {
    expect(PIXEL_FONT_PX_PER_K).toBeCloseTo(26.3158, 4);
    const tall = 1000;
    expect(textSize(1, tall).k).toBe(1);
    expect(textSize(2, tall).k).toBe(1);
    expect(textSize(3, tall).k).toBe(1);
    expect(textSize(4, tall).k).toBe(2);
  });

  it("gives a cap height of 19 k device px, so every glyph edge is on a whole pixel", () => {
    for (const n of [1, 2, 3, 4]) {
      const size = textSize(n, 1000);
      expect(size.capHeight).toBe(19 * size.k);
      // 722 units of cap height on a 1000 unit em, at 1000 / 38 px per k.
      expect(size.fontSize * 0.722).toBeCloseTo(size.capHeight, 9);
      expect(size.fontSize).toBeCloseTo((1000 / 38) * size.k, 9);
    }
  });

  it("never goes below k = 1, even for a scale or a text area that is too small", () => {
    expect(textSize(1, 5).k).toBe(1);
    expect(textSize(0, 100).k).toBe(1);
    expect(textSize(Number.NaN, 100).k).toBe(1);
    expect(textSize(3, 0).k).toBe(1);
    expect(textSize(3, Number.NaN).k).toBe(1);
  });

  it("caps k so the cap height fits the text area", () => {
    // Scale 4 would give k = 2 (cap 38), but a 30 px area only holds one.
    expect(textSize(4, 30).k).toBe(1);
    expect(textSize(4, 38).k).toBe(2);
    expect(textSize(4, 37).k).toBe(1);
  });

  it("never lets the root text area bind: the tallest area in the art holds k at scales 1 to 4", () => {
    expect(TEXT_AREA_ART_HEIGHT).toBe(10);
    for (const n of [1, 2, 3, 4]) {
      const free = textSize(n, 10_000).k;
      expect(textSize(n, TEXT_AREA_ART_HEIGHT * n).k).toBe(free);
    }
  });

  it("sizes the accessible face to the same cap height as the pixel face", () => {
    expect(ACCESSIBLE_CAP_RATIO).toBeCloseTo(0.668, 3);
    for (const n of [1, 2, 3, 4]) {
      const size = textSize(n, 1000);
      expect(size.accessibleFontSize * ACCESSIBLE_CAP_RATIO).toBeCloseTo(size.capHeight, 9);
    }
  });
});

describe("lineHeight", () => {
  it("is the font size in device px over the scale, rounded up to a whole art pixel", () => {
    expect(lineHeight(26.3158, 2)).toBe(14);
    expect(lineHeight(26.3158, 3)).toBe(9);
    expect(lineHeight(52.6316, 4)).toBe(14);
    expect(lineHeight(28.4431, 2)).toBe(15);
  });

  it("does not round an exact whole number up for float noise", () => {
    expect(lineHeight(30.000000000001, 3)).toBe(10);
    expect(lineHeight(30.01, 3)).toBe(11);
  });

  it("is carried by the text size for both faces", () => {
    expect([2, 3, 4].map((n) => textSize(n, 10 * n).linePixel)).toEqual([14, 9, 14]);
    expect([2, 3, 4].map((n) => textSize(n, 10 * n).lineAccessible)).toEqual([15, 10, 15]);
  });
});

function fakeWindow(innerWidth: number, devicePixelRatio = 1) {
  const target = new EventTarget();
  const watching = new Set<() => void>();
  return {
    innerWidth,
    devicePixelRatio,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    matchMedia: () => ({
      addEventListener: (_type: "change", listener: () => void) => watching.add(listener),
      removeEventListener: (_type: "change", listener: () => void) => watching.delete(listener),
    }),
    resize(width: number) {
      this.innerWidth = width;
      target.dispatchEvent(new Event("resize"));
    },
    /** The ratio changed with no resize in between. */
    changeRatio(width: number, ratio: number) {
      this.innerWidth = width;
      this.devicePixelRatio = ratio;
      for (const listener of [...watching]) listener();
    },
  };
}

describe("trackTextSize", () => {
  const root = () => document.documentElement.style;

  it("puts k and the cap height on the root from the window width right away", () => {
    trackTextSize(fakeWindow(800), document.documentElement);

    expect(root().getPropertyValue("--text-k")).toBe("2");
    expect(root().getPropertyValue("--text-cap")).toBe("38px");
  });

  it("puts the pixel face font size on the root as exact device pixels", () => {
    trackTextSize(fakeWindow(600), document.documentElement);

    expect(parseFloat(root().getPropertyValue("--text-size"))).toBeCloseTo(1000 / 38, 4);
    expect(root().getPropertyValue("--text-size")).toMatch(/px$/);
  });

  it("trackTextSize sets both line variables, unitless, for the pixel and the accessible face", () => {
    trackTextSize(fakeWindow(800), document.documentElement);

    expect(root().getPropertyValue("--text-line-pixel")).toBe("14");
    expect(root().getPropertyValue("--text-line-accessible")).toBe("15");
  });

  it("moves both line variables with the window scale", () => {
    const win = fakeWindow(800);
    trackTextSize(win, document.documentElement);

    win.resize(600);

    expect(root().getPropertyValue("--text-line-pixel")).toBe("9");
    expect(root().getPropertyValue("--text-line-accessible")).toBe("10");
  });

  it("follows the window when it is resized to another scale", () => {
    const win = fakeWindow(600);
    trackTextSize(win, document.documentElement);

    win.resize(800);

    expect(root().getPropertyValue("--text-k")).toBe("2");
  });

  it("stops following when asked", () => {
    const win = fakeWindow(600);
    const stop = trackTextSize(win, document.documentElement);

    stop();
    win.resize(800);

    expect(root().getPropertyValue("--text-k")).toBe("1");
  });

  it("with the zoom lost at dpr 1.25 sizes the text for the art scale in whole device pixels", () => {
    // 3x at 125%: the window is 600 device px, the page reads 480 CSS px.
    trackTextSize(fakeWindow(480, 1.25), document.documentElement);

    expect(root().getPropertyValue("--text-k")).toBe("1");
    expect(root().getPropertyValue("--text-line-pixel")).toBe("9");
    expect(parseFloat(root().getPropertyValue("--text-cap")) * 1.25).toBeCloseTo(19, 9);
    expect(parseFloat(root().getPropertyValue("--text-size")) * 1.25).toBeCloseTo(1000 / 38, 9);
  });

  it("with the zoom lost at dpr 1.5 and 4x doubles the font step and still lands on device pixels", () => {
    trackTextSize(fakeWindow(533, 1.5), document.documentElement);

    expect(root().getPropertyValue("--text-k")).toBe("2");
    expect(parseFloat(root().getPropertyValue("--text-cap")) * 1.5).toBeCloseTo(38, 9);
  });

  it("is recomputed when the ratio changes with no resize", () => {
    const win = fakeWindow(600);
    trackTextSize(win, document.documentElement);
    expect(root().getPropertyValue("--text-cap")).toBe("19px");

    win.changeRatio(480, 1.25);

    expect(parseFloat(root().getPropertyValue("--text-cap")) * 1.25).toBeCloseTo(19, 9);
  });
});
