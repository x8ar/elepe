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
