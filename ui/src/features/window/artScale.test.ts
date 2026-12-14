import { ART_WIDTH, artScale, trackArtScale } from "./artScale";

afterEach(() => {
  document.documentElement.style.removeProperty("--px");
});

describe("artScale", () => {
  it("is the whole number of art widths in the window, from 1 to 4", () => {
    expect(ART_WIDTH).toBe(200);
    expect(artScale(200)).toBe(1);
    expect(artScale(400)).toBe(2);
    expect(artScale(600)).toBe(3);
    expect(artScale(800)).toBe(4);
  });

  it("floors a width that is not a whole multiple", () => {
    expect(artScale(450.7)).toBe(2);
    expect(artScale(599)).toBe(2);
  });

  it("reads the 1 px larger viewport that fractional OS scaling leaves as the same scale", () => {
    // The 5.18 spike: a 952 px client at 125% reported a 953 px viewport.
    expect(artScale(601)).toBe(3);
    expect(artScale(801)).toBe(4);
  });

  it("is never below 1, whatever the window reports", () => {
    expect(artScale(199)).toBe(1);
    expect(artScale(0)).toBe(1);
    expect(artScale(Number.NaN)).toBe(1);
  });
});

/** The parts of `window` the tracker uses, with a width the test can change. */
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

describe("trackArtScale", () => {
  it("sets --px on the root from the window width right away", () => {
    trackArtScale(fakeWindow(600), document.documentElement);

    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");
  });

  it("follows the window when its width changes", () => {
    const win = fakeWindow(800);
    trackArtScale(win, document.documentElement);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("4px");

    win.resize(400);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("2px");
    win.resize(200);

    expect(document.documentElement.style.getPropertyValue("--px")).toBe("1px");
  });

  it("stops following once it is stopped", () => {
    const win = fakeWindow(600);
    const stop = trackArtScale(win, document.documentElement);

    stop();
    win.resize(200);

    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");
  });
});

/**
 * A window with a pixel ratio the test can change, and the media queries that
 * `matchMedia` was asked for, so the test can say "the ratio changed".
 */
function fakeScreen(innerWidth: number, devicePixelRatio: number) {
  const target = new EventTarget();
  const watching = new Set<() => void>();
  const queries: string[] = [];
  return {
    innerWidth,
    devicePixelRatio,
    queries,
    watching,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    matchMedia(query: string) {
      queries.push(query);
      return {
        addEventListener: (_type: "change", listener: () => void) => watching.add(listener),
        removeEventListener: (_type: "change", listener: () => void) => watching.delete(listener),
      };
    },
    /** The ratio changed with no resize in between (a move to another monitor). */
    changeRatio(width: number, ratio: number) {
      this.innerWidth = width;
      this.devicePixelRatio = ratio;
      for (const listener of [...watching]) listener();
    },
  };
}

const px = () => Number.parseFloat(document.documentElement.style.getPropertyValue("--px"));

describe("artScale with the webview zoom lost (F31)", () => {
  it.each([1.25, 1.5, 1.75, 2])(
    "with the zoom lost at dpr %s --px is a whole number of device pixels",
    (ratio) => {
      for (const scale of [1, 2, 3, 4]) {
        // The window is 200 N device px wide and the zoom is 1, so the page
        // sees that width divided by the ratio, as a whole number of CSS px.
        const width = Math.round((ART_WIDTH * scale) / ratio);
        trackArtScale(fakeScreen(width, ratio), document.documentElement);

        expect(artScale(width, ratio)).toBe(scale);
        expect(px() * ratio).toBeCloseTo(scale, 9);
      }
    },
  );

  it("gives 2.4 CSS px, 3 device px, for 3x at dpr 1.25", () => {
    trackArtScale(fakeScreen(480, 1.25), document.documentElement);

    expect(document.documentElement.style.getPropertyValue("--px")).toBe("2.4px");
  });

  it("with the zoom applied (dpr 1) the scale is unchanged at 100%, 125% and 150%", () => {
    // The shell sizes the window to 200 N device px and cancels the OS scaling,
    // so the page sees 200 N CSS px at ratio 1 whatever the OS scaling is.
    for (const width of [200, 400, 600, 800]) {
      expect(artScale(width, 1)).toBe(width / ART_WIDTH);
    }
    // The 1 px larger viewport of fractional OS scaling, and a ratio that is
    // 1 up to float noise (1.25 * 0.8).
    expect(artScale(601, 1)).toBe(3);
    expect(artScale(599, 1)).toBe(2);
    expect(artScale(601, 1.25 * 0.8)).toBe(3);
    trackArtScale(fakeScreen(600, 1.25 * 0.8), document.documentElement);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");
  });

  it("reads a ratio that cannot be right as 1", () => {
    for (const ratio of [0, -1.25, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(artScale(600, ratio)).toBe(3);
    }
  });

  it("never gives a scale below 1", () => {
    expect(artScale(100, 1.25)).toBe(1);
    expect(artScale(0, 1.5)).toBe(1);
  });

  it("is recomputed when devicePixelRatio changes, with no resize", () => {
    const screen = fakeScreen(600, 1);
    trackArtScale(screen, document.documentElement);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");

    // The zoom is lost: the same window now reads 480 CSS px at ratio 1.25.
    screen.changeRatio(480, 1.25);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("2.4px");

    // The shell puts the zoom back; the next change is heard as well.
    screen.changeRatio(600, 1);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");
    expect(screen.queries).toEqual([
      "(resolution: 1dppx)",
      "(resolution: 1.25dppx)",
      "(resolution: 1dppx)",
    ]);
  });

  it("stops listening to the ratio once it is stopped", () => {
    const screen = fakeScreen(600, 1);
    const stop = trackArtScale(screen, document.documentElement);
    expect(screen.watching.size).toBe(1);

    stop();

    expect(screen.watching.size).toBe(0);
    screen.changeRatio(480, 1.25);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe("3px");
  });

  it("still follows a window that has no ratio or no media queries", () => {
    const target = new EventTarget();
    const bare = {
      innerWidth: 400,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };
    const stop = trackArtScale(bare, document.documentElement);

    expect(document.documentElement.style.getPropertyValue("--px")).toBe("2px");
    stop();
  });
});
