import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen } from "@testing-library/react";

import { App } from "./App";
import { FRAME_MS } from "./features/turntable/motion/transitions";
import { sides, snapshot } from "./features/turntable/testFixtures";

// G3 F6: ejecting plays its trip first and the shelf panel shows when it is over,
// not at its start behind a record that is still on its way out.

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });

function backend(first = cued) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      switch (command) {
        case "auth_status":
          return { state: "logged_in", account: null };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums: [], stale: false };
        case "album_sides":
          return { ...sides, image_url: null };
        case "history_recent":
        case "history_albums":
          return [];
        case "volume_get":
          return { state: "level", percent: 50 };
        case "turntable_state":
          return first;
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
    { shouldMockEvents: true },
  );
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
});

describe("ejecting (G3 F6)", () => {
  it("eject shows the shelf panel only after the trip", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const panel = container.querySelector<HTMLElement>(".device__panel")!;
    expect(panel).not.toBeVisible();
    // G3 5.61d: the record leaves whole, with its label, its rings and the arm, not as a blank disc.
    const layer = (name: string) => container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
    const armLayers = ["arm", "arm-shadow", "arm-shadow-ink", "arm-base"];
    const scene = (turn: number) => ({
      turn,
      label: layer("label").querySelector("svg.center-label") !== null,
      rings: container.querySelectorAll('[data-layer="ring"]').length,
      hidden: armLayers.filter((name) => layer(name).style.visibility === "hidden"),
    });

    // The record lands first: an eject that arrives before it has landed has nothing to show (5.69i).
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    expect(clock.running).toBe(false);
    expect(panel).not.toBeVisible();

    await act(() => emit("turntable://state", idle));

    expect(clock.running).toBe(true);
    for (let turn = 0; turn < 40 && clock.running; turn++) {
      expect(panel, `frame ${turn}`).not.toBeVisible();
      expect(scene(turn), `frame ${turn}`).toEqual({ turn, label: true, rings: 2, hidden: [] });
      clock.step();
    }
    expect(clock.running).toBe(false);
    expect(panel).toBeVisible();
    expect(container.querySelector(".scene")).toHaveAttribute("data-away");
    // The panel is shown and covers the arm's area: the arm is not drawn, and the old record is gone.
    expect(scene(-1)).toEqual({ turn: -1, label: false, rings: 0, hidden: armLayers });
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("a load hides the shelf panel from its first dither tick and never shows it during the trip", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const panel = container.querySelector<HTMLElement>(".device__panel")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    expect(panel).toBeVisible();
    expect(overlay).not.toHaveAttribute("data-dim");

    await act(() => emit("turntable://state", cued));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    // The first dither tick is on the screen with the panel already gone, and it stays gone for the whole trip.
    expect(overlay).toHaveAttribute("data-dim", "1");
    expect(panel).not.toBeVisible();
    let ticks = 0;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      if (overlay.hasAttribute("data-dim")) ticks += 1;
      expect(panel, `frame ${turn}`).not.toBeVisible();
      clock.step();
      await act(async () => undefined);
    }
    expect(ticks).toBeGreaterThanOrEqual(31);
    expect(clock.running).toBe(false);
    expect(panel).not.toBeVisible();
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("an eject shows the shelf panel only with the resting frame: the last trip tick, the cover back on the crate, still has it hidden", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const panel = container.querySelector<HTMLElement>(".device__panel")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));

    let lastDim = -1;
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      if (overlay.hasAttribute("data-dim")) {
        lastDim = turn;
        expect(panel, `frame ${turn}`).not.toBeVisible();
      }
      clock.step();
    }
    expect(lastDim).toBeGreaterThanOrEqual(30);
    expect(overlay).not.toHaveAttribute("data-dim");
    expect(panel).toBeVisible();
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("an eject keeps the record, its label and the arm drawn until the lift, then the overlay's disc takes over (the reworded 'Eject keeps the record whole')", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    backend();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const scene = container.querySelector<HTMLElement>(".scene")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    const layer = (name: string) => container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));

    const seen: { away: boolean; disc: boolean; arm: boolean; label: boolean }[] = [];
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      seen.push({
        away: scene.hasAttribute("data-away"),
        disc: overlay.hasAttribute("data-disc"),
        arm: ["arm", "arm-shadow", "arm-base"].every((name) => layer(name).style.visibility !== "hidden"),
        label: layer("label").querySelector("svg.center-label") !== null,
      });
      clock.step();
    }

    // The record is seated, with its label and the arm, on every tick before the lift; from the lift on it is away and the overlay draws the disc.
    const lift = seen.findIndex((tick) => tick.away);
    expect(lift).toBeGreaterThan(0);
    for (const tick of seen.slice(0, lift)) expect(tick).toEqual({ away: false, disc: false, arm: true, label: true });
    expect(seen[lift]).toMatchObject({ away: true, disc: true });
    for (const tick of seen.slice(lift)) {
      expect(tick.away).toBe(true);
      expect(tick.arm).toBe(true);
    }
    expect(seen.filter((tick) => tick.disc).length).toBe(16);
    Reflect.deleteProperty(window, "matchMedia");
  });
});
