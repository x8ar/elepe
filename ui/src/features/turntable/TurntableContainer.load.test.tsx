import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, waitFor } from "@testing-library/react";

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
