import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

import type { PaletteSource } from "./label/coverPalette";
import { FRAME_MS } from "./motion/transitions";
import { snapshot, twoSides } from "./testFixtures";
import { TurntableContainer } from "./TurntableContainer";

// G3 F7: a load starts only when its data (the rings from the sides, the label
// colours, the cover) is ready, so nothing pops in while the record slides.

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const PALETTE = { colors: ["#303d2b", "#ccd4c8", "#948a6c"], monochrome: false };

/** A palette source and an image loader that answer when the test says so. */
function later() {
  let known = false;
  const waiting: Array<() => void> = [];
  const pending = () => new Promise<void>((resolve) => waiting.push(resolve));
  const source: PaletteSource = {
    palette: () => pending().then(() => ((known = true), PALETTE)),
    peek: () => (known ? PALETTE : undefined),
  };
  return {
    source,
    loadImage: () => pending(),
    release: () =>
      act(async () => {
        waiting.splice(0).forEach((resolve) => resolve());
        await Promise.resolve();
      }),
  };
}

/** The browser's frame loop and clock, turned by hand one frame of 1/12 s at a time. */
function frames() {
  let time = 0;
  let next: FrameRequestCallback | null = null;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    next = callback;
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    next = null;
  });
  return {
    get running() {
      return next !== null;
    },
    step() {
      time += FRAME_MS;
      const callback = next;
      next = null;
      act(() => callback?.(time));
    },
  };
}

afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("a load waits for its data (G3 F7)", () => {
  it("load waits for its data: the record seats, on the first frame it is drawn, with rings, label and cover", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        return command === "album_sides" ? twoSides : idle;
      },
      { shouldMockEvents: true },
    );
    const data = later();
    const { container } = render(<TurntableContainer recordData={{ source: data.source, loadImage: data.loadImage }} />);
    const scene = () => container.querySelector<HTMLElement>(".scene")!;
    await waitFor(() => expect(scene()).toHaveAttribute("data-slide", "out"));

    await act(() => emit("turntable://state", cued));
    // the sides arrive, but the label colours and the cover have not
    await waitFor(() => expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2));
    clock.step();
    clock.step();
    expect(scene()).toHaveAttribute("data-slide", "out");
    expect(container.querySelector('[data-layer="bay"] img')).not.toBeNull();

    await data.release();

    // The trip runs (31 ticks) with the record out of the platter; the first frame that draws it seated has
    // everything it needs, so nothing pops in on the landing.
    await waitFor(() => expect(clock.running).toBe(true));
    clock.step();
    expect(scene()).toHaveAttribute("data-slide", "out");
    for (let turn = 0; turn < 60 && scene().getAttribute("data-slide") !== "seated"; turn++) clock.step();
    expect(scene()).toHaveAttribute("data-slide", "seated");
    expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2);
    expect(container.querySelector(".center-label")).not.toHaveAttribute("data-archetype", "plain");
    expect(container.querySelector('[data-layer="bay"] img')).not.toBeNull();
  });
});

describe("the trip overlay over the device (R2-D2, 5.69j)", () => {
  it("is drawn after the scene and the view, and the display tells the real phase line on every dither tick", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        return command === "album_sides" ? twoSides : idle;
      },
      { shouldMockEvents: true },
    );
    const data = later();
    const { container } = render(<TurntableContainer recordData={{ source: data.source, loadImage: data.loadImage }} />);
    await waitFor(() => expect(container.querySelector(".scene")).toHaveAttribute("data-slide", "out"));

    // The overlay is the last thing the container draws: above the scene and above the view's controls.
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    expect(overlay).not.toBeNull();
    expect(container.lastElementChild).toBe(overlay);
    expect(overlay).not.toHaveAttribute("data-dim");

    await act(() => emit("turntable://state", cued));
    await waitFor(() => expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2));
    await data.release();
    await waitFor(() => expect(clock.running).toBe(true));

    // Through the whole load: on every tick that is dithered, the display says what is true of the state, not a picture's text.
    const levels: string[] = [];
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      const level = overlay.getAttribute("data-dim");
      if (level !== null) {
        levels.push(level);
        expect(screen.getByRole("heading", { name: /side a on the platter/i }), `tick ${turn}`).toBeInTheDocument();
        expect(screen.queryByText(/needle up on side b/i), `tick ${turn}`).toBeNull();
        expect(overlay.textContent).toBe("");
      }
      clock.step();
    }
    expect(levels.slice(0, 2)).toEqual(["1", "2"]);
    expect(levels.at(-1)).toBe("1");
    expect(levels.length).toBeGreaterThanOrEqual(30);
    expect(overlay).not.toHaveAttribute("data-dim");
  });

  it("the cover is drawn by the overlay on every tick the trip has one and by the bay on every other: never both and never neither, with the real image in both", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        return command === "album_sides" ? twoSides : idle;
      },
      { shouldMockEvents: true },
    );
    const data = later();
    const { container } = render(<TurntableContainer recordData={{ source: data.source, loadImage: data.loadImage }} />);
    const scene = container.querySelector<HTMLElement>(".scene")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    await waitFor(() => expect(scene).toHaveAttribute("data-slide", "out"));

    await act(() => emit("turntable://state", cued));
    await waitFor(() => expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2));
    await data.release();
    await waitFor(() => expect(clock.running).toBe(true));

    let [drawn, shown] = [0, 0];
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      const overlayHas = overlay.hasAttribute("data-cover");
      expect(scene.hasAttribute("data-trip-cover"), `tick ${turn}`).toBe(overlayHas);
      if (overlayHas) {
        drawn += 1;
        expect(overlay.querySelector("img"), `tick ${turn}`).toHaveAttribute("src", twoSides.image_url);
      } else shown += 1;
      clock.step();
    }
    // The cover is in the overlay from the first dim tick to the last landing tick (29 ticks) and in the bay on the two dim-out ticks and after.
    expect(drawn).toBe(29);
    expect(shown).toBeGreaterThanOrEqual(2);
    expect(overlay).not.toHaveAttribute("data-cover");
    expect(container.querySelector('[data-layer="bay"] img')).toHaveAttribute("src", twoSides.image_url);
  });
});
