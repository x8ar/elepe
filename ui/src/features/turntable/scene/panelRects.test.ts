import { layers, panelRects } from "./layout";

describe("panelRects.settingsOverShelf (R3-9)", () => {
  const over = () => panelRects.settingsOverShelf;

  it("is {10, 20, 180, 275}: Settings' column and top, down to row 295 where the shelf panel ends", () => {
    expect(over()).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(over().y + over().h).toBe(295);
  });

  it("is derived from the settings and shelf layers: Settings' x, y and width, and the end of the shelf", () => {
    expect(over().x).toBe(layers.settings.x);
    expect(over().y).toBe(layers.settings.y);
    expect(over().w).toBe(layers.settings.w);
    expect(over().y + over().h).toBe(layers.shelf.y + layers.shelf.h);
  });

  it("covers the whole shelf panel, so none of its keys shows under it", () => {
    const shelf = panelRects.shelf;

    expect(over().x).toBeLessThanOrEqual(shelf.x);
    expect(over().y).toBeLessThanOrEqual(shelf.y);
    expect(over().x + over().w).toBeGreaterThanOrEqual(shelf.x + shelf.w);
    expect(over().y + over().h).toBeGreaterThanOrEqual(shelf.y + shelf.h);
  });

  it("leaves the settings rect and the layout as they were (a pin: layout.json does not change)", () => {
    expect(panelRects.settings).toEqual({ x: 10, y: 20, w: 180, h: 214 });
    expect(layers.settings).toEqual({ x: 10, y: 20, w: 180, h: 214 });
    expect(layers.shelf).toEqual({ x: 10, y: 64, w: 180, h: 231 });
    expect(panelRects.sleeveBack).toEqual({ x: 10, y: 64, w: 180, h: 170 });
  });
});
