import { trackArtScale } from "../features/window/artScale";
import { layers } from "../features/turntable/scene/layout";
import { placed } from "./placed";

afterEach(() => document.documentElement.style.removeProperty("--px"));

describe("placed boxes at integer scales", () => {
  it.each(Object.entries(layers))("%s takes its numbers from layout.json only", (_name, rect) => {
    expect(placed(rect)).toEqual({ "--x": rect.x, "--y": rect.y, "--w": rect.w, "--h": rect.h });
  });

  it.each([1, 2, 3, 4])("--px follows the window width at N = %i", (n) => {
    const target = new EventTarget();
    const source = {
      innerWidth: 200 * n,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };
    trackArtScale(source, document.documentElement);
    expect(document.documentElement.style.getPropertyValue("--px")).toBe(`${n}px`);

    // A box of the layout is then a whole number of device pixels at this scale.
    const { x, w } = layers.volume;
    expect(Number.isInteger(x * n) && Number.isInteger(w * n)).toBe(true);
  });
});
