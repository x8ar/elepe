import {
  ACCESSIBLE_CAP_RATIO,
  PIXEL_FONT_PX_PER_K,
  TEXT_AREA_ART_HEIGHT,
  textSize,
  trackTextSize,
} from "./textSize";

afterEach(() => {
  for (const name of ["--text-k", "--text-cap", "--text-size"]) {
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

function fakeWindow(innerWidth: number) {
  const target = new EventTarget();
  return {
    innerWidth,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    resize(width: number) {
      this.innerWidth = width;
      target.dispatchEvent(new Event("resize"));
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
});
