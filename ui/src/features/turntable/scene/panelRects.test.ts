import { layers, panelRects } from "./layout";

describe("panelRects.settings: one size, with or without a record", () => {
  it("is {10, 20, 180, 275}: from the display's top down to row 295 where the shelf panel ends", () => {
    expect(panelRects.settings).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(layers.settings).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(panelRects.settings.y + panelRects.settings.h).toBe(295);
  });

  it("covers the whole shelf panel and the whole back of the sleeve, so none of their keys shows under it", () => {
    const over = panelRects.settings;

    for (const under of [panelRects.shelf, panelRects.sleeveBack]) {
      expect(over.x).toBeLessThanOrEqual(under.x);
      expect(over.y).toBeLessThanOrEqual(under.y);
      expect(over.x + over.w).toBeGreaterThanOrEqual(under.x + under.w);
      expect(over.y + over.h).toBeGreaterThanOrEqual(under.y + under.h);
    }
  });

  it("is the only Settings rect", () => {
    expect(Object.keys(panelRects).filter((name) => name.startsWith("settings"))).toEqual(["settings"]);
  });

  it("leaves the shelf and the sleeve back as they were (a pin)", () => {
    expect(layers.shelf).toEqual({ x: 10, y: 64, w: 180, h: 231 });
    expect(panelRects.sleeveBack).toEqual({ x: 10, y: 64, w: 180, h: 170 });
  });
});
