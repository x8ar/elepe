import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";
import { LIFTED_FIRST, RUNOUT_POSE } from "./motion/frames";
import { snapshot, twoSides } from "./testFixtures";
import { TurntableContainer } from "./TurntableContainer";

/** The scene on the screen: the layers the spec scenarios talk about. */
function arm(container: HTMLElement) {
  const frame = (name: string) =>
    Number(
      container.querySelector<HTMLElement>(`[data-layer="${name}"]`)?.style.getPropertyValue("--frame"),
    );
  // The shadow is the B2 frame of the arm's own pose, in every state.
  const shadow = container.querySelector<HTMLElement>('[data-layer="arm-shadow"] > *')?.style.getPropertyValue("--frame");
  return {
    pose: frame("arm"),
    shadow: Number(shadow),
    lever: frame("cue-lever") === 1 ? "up" : "down",
    light: frame("target-light") === 1 ? "on" : "off",
  };
}
const labelAngle = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-layer="label"]')?.style.getPropertyValue("--angle");

function setReducedMotion(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduced && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

function backend(current: { value: TurntableSnapshot }) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      return command === "album_sides" ? twoSides : current.value;
    },
    { shouldMockEvents: true },
  );
}

const halfWay = { side_ms: 450_000, track: 1, track_ms: 150_000 };
const playing = snapshot(halfWay);
const needleUp = snapshot({ phase: "needle_up", ...halfWay });
const runout = snapshot({ phase: "runout", track: null, track_ms: null, side_ms: null });

afterEach(() => {
  cleanup();
  clearMocks();
  Reflect.deleteProperty(window, "matchMedia");
  vi.restoreAllMocks();
});

describe("TurntableContainer scene (reduced motion shows each state's final frame)", () => {
  beforeEach(() => setReducedMotion(true));

  it("Playing: the arm sits on the groove for the progress with its shadow, lever down, light off", async () => {
    backend({ value: playing });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);

    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: 16, shadow: 16, lever: "down", light: "off" }),
    );
    expect(labelAngle(container)).toBe("0deg");
  });

  it("Paused: the arm is raised with the same shadow, the lever up and the target light on", async () => {
    backend({ value: needleUp });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Alpha/);

    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: 16, shadow: 16, lever: "up", light: "on" }),
    );
  });

  it("Runout: the arm rests in the runout groove with its shadow", async () => {
    backend({ value: runout });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Alpha/);

    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: RUNOUT_POSE, shadow: RUNOUT_POSE, lever: "down", light: "off" }),
    );
  });

  it("the bay is empty while the sleeve is out and shows the cover again once it is back", async () => {
    const user = userEvent.setup();
    backend({ value: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }) });
    const { container } = render(<TurntableContainer />);
    const bayCover = () => container.querySelector('[data-layer="bay"] img');
    await waitFor(() => expect(bayCover()).not.toBeNull());

    await user.click(await screen.findByRole("button", { name: "Open the back of the sleeve" }));
    expect(bayCover()).toBeNull();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(bayCover()).not.toBeNull());
  });

  it("changes state at once and never starts the frame loop", async () => {
    const frames = vi.spyOn(window, "requestAnimationFrame");
    const current = { value: playing };
    backend(current);
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);
    await waitFor(() => expect(arm(container).lever).toBe("down"));

    await act(() => emit("turntable://state", needleUp));

    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: 16, shadow: 16, lever: "up", light: "on" }),
    );
    expect(frames).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-layer="strobe"]')?.getAttribute("style"),
    ).not.toMatch(/--frame:\s*[1-9]/);
  });
});

describe("TurntableContainer scene (motion)", () => {
  const inert = { request: window.requestAnimationFrame, cancel: window.cancelAnimationFrame };

  beforeEach(() => {
    setReducedMotion(false);
    // The browser's frame loop, as timers: setup leaves requestAnimationFrame inert.
    window.requestAnimationFrame = (callback) =>
      setTimeout(() => callback(performance.now()), 16) as unknown as number;
    window.cancelAnimationFrame = (handle) => clearTimeout(handle);
  });

  afterEach(() => {
    window.requestAnimationFrame = inert.request;
    window.cancelAnimationFrame = inert.cancel;
  });

  it("Playing: the centre label turns once the platter has spun up", async () => {
    backend({ value: playing });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);

    await waitFor(() => expect(parseFloat(labelAngle(container) ?? "0")).toBeGreaterThan(0));
  });

  it("Playing: the centre label turns in 15 degree steps, never by a fraction of one", async () => {
    backend({ value: playing });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);

    const seen = new Set<number>();
    await waitFor(() => {
      const angle = parseFloat(labelAngle(container) ?? "0");
      expect(angle % 15, `${angle} degrees`).toBe(0);
      seen.add(angle);
      expect(seen.size).toBeGreaterThanOrEqual(3);
    });
    for (const angle of seen) expect(angle % 15).toBe(0);
  });

  it("Playing: the shadow lifts, never more than once in two turns, and the arm never moves", async () => {
    // The frame loop and the clock are driven by hand, so two turns of the platter take no real time.
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const waiting = new Map<number, FrameRequestCallback>();
    let ids = 0;
    window.requestAnimationFrame = (callback) => {
      ids += 1;
      waiting.set(ids, callback);
      return ids;
    };
    window.cancelAnimationFrame = (handle) => void waiting.delete(handle);
    backend({ value: playing });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);

    const advance = () => {
      now += 16;
      const due = [...waiting.values()];
      waiting.clear();
      act(() => due.forEach((callback) => callback(now)));
    };
    // The load runs first: the record slides in and the needle comes down on its groove.
    const loading = () => container.querySelector(".scene")?.getAttribute("data-slide") !== "seated" || arm(container).lever !== "down";
    // It waits for the record's data, up to 1.5 s of real time (a cover never loads here), then runs on the hand-driven clock.
    for (let frame = 0; frame < 400 && loading(); frame++) {
      advance();
      if (loading()) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    expect(loading()).toBe(false);

    const seen: ReturnType<typeof arm>[] = [];
    for (let frame = 0; frame < 700; frame++) {
      advance();
      seen.push(arm(container));
    }

    // The arm: one pose, one lever, one light, one arm frame, the whole time (700 frames, 11 s, five turns).
    expect(new Set(seen.map((frame) => frame.pose)), "the arm moved").toEqual(new Set([16]));
    expect(new Set(seen.map((frame) => frame.lever + frame.light))).toEqual(new Set(["downoff"]));
    // The shadow: its own B2 frame, or the float frame of the same pose, and nothing else.
    expect(new Set(seen.map((frame) => frame.shadow))).toEqual(new Set([16, LIFTED_FIRST + 16]));
    const lifted = seen.map((frame) => frame.shadow !== 16);
    // The platter has been turning since before the first frame seen, and a lift that falls inside the load
    // is held back until the load ends: the first run seen may be a tail, so it is left out.
    const runs = lifted.flatMap((on, i) => (on && i > 0 && !lifted[i - 1] ? [i] : [])).slice(1);
    const lengths = runs.map((start) => lifted.slice(start).findIndex((on) => !on)).filter((length) => length > 0);
    // 16 ms frames: a turn is 112 of them. A lift lasts a turn and starts two turns after the last one.
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(lengths.length).toBeGreaterThanOrEqual(1);
    for (const length of lengths) expect(length).toBeGreaterThanOrEqual(105);
    runs.forEach((start, i) => i > 0 && expect(start - runs[i - 1]!).toBeGreaterThanOrEqual(2 * 105));
  });

  it("an empty platter shows no record and a resting arm", async () => {
    backend({ value: snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null }) });
    const { container } = render(<TurntableContainer />);
    await screen.findByRole("heading", { name: /platter is empty/i });

    await waitFor(() =>
      expect(container.querySelector(".scene")).toHaveAttribute("data-slide", "out"),
    );
    expect(arm(container)).toEqual({ pose: 34, shadow: 34, lever: "up", light: "on" });
  });
});
