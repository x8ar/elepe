import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";
import { LIFTED_FIRST, RUNOUT_POSE, UP_FIRST } from "./motion/frames";
import { ringFrame, ringRadii } from "./motion/rings";
import { fourSides, snapshot, twoSides } from "./testFixtures";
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

function backend(current: { value: TurntableSnapshot }, album = twoSides) {
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      return command === "album_sides" ? album : current.value;
    },
    { shouldMockEvents: true },
  );
}

// Pose 16 holds from 48.4 % to 51.6 % of a 15 min side: starting at 48.9 % the arm stays on it for 24 s, which
// covers the hand-driven tests on a slow CI runner, the 31-tick load (2.6 s) included.
const halfWay = { side_ms: 440_000, track: 1, track_ms: 150_000 };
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

  it("Paused: the arm is raised and lifted over its ground shadow, the lever up and the target light on", async () => {
    backend({ value: needleUp });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Alpha/);

    // The same groove pose as when playing (16), the lifted frame of it, and the needle-up shadow of it.
    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: LIFTED_FIRST + 16, shadow: UP_FIRST + 16, lever: "up", light: "on" }),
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

  it("(c) a change of disc shows the new side at once: its own rings, the platter seated, and no dither, cover or disc is ever drawn", async () => {
    const frames = vi.spyOn(window, "requestAnimationFrame");
    const double = {
      ...fourSides,
      sides: fourSides.sides.map((side, index) =>
        index === 2 ? { ...side, tracks: [1, 2, 3, 4].map((n) => ({ title: `t${n}`, duration_ms: 150_000 })) } : side,
      ),
    };
    const on = (side: number) => snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null });
    backend({ value: on(0) }, double);
    const { container } = render(<TurntableContainer />);
    const rings = () => [...container.querySelectorAll<HTMLElement>('[data-layer="ring"]')].map((el) => Number(el.style.getPropertyValue("--frame")));
    const radii = (side: number) => ringRadii(double.sides[side]!.tracks.map((track) => track.duration_ms)).map(ringFrame);
    await waitFor(() => expect(rings()).toEqual(radii(0)));
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(overlay, { attributes: true, subtree: true });

    await act(() => emit("turntable://state", on(2)));

    await waitFor(() => expect(rings()).toEqual(radii(2)));
    expect(radii(2)).not.toEqual(radii(0));
    expect(container.querySelector(".scene")).not.toHaveAttribute("data-away");
    expect(container.querySelector(".scene")).not.toHaveAttribute("data-outgoing");
    const touched = watcher.takeRecords().map((record) => record.attributeName ?? "");
    watcher.disconnect();
    expect(touched.filter((name) => ["data-dim", "data-cover", "data-disc", "data-disc-above"].includes(name))).toEqual([]);
    expect(frames).not.toHaveBeenCalled();
  });

  it("changes state at once and never starts the frame loop", async () => {
    const frames = vi.spyOn(window, "requestAnimationFrame");
    const current = { value: playing };
    backend(current);
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);
    await waitFor(() => expect(arm(container).lever).toBe("down"));

    await act(() => emit("turntable://state", needleUp));

    // Under reduced motion the lifted look is the final frame at once: no transition step, no frame loop.
    await waitFor(() =>
      expect(arm(container)).toEqual({ pose: LIFTED_FIRST + 16, shadow: UP_FIRST + 16, lever: "up", light: "on" }),
    );
    expect(frames).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-layer="strobe"]')?.getAttribute("style"),
    ).not.toMatch(/--frame:\s*[1-9]/);

    // And the seated look at once on Drop, with the lever down: no settling step in between.
    await act(() => emit("turntable://state", playing));
    await waitFor(() => expect(arm(container)).toEqual({ pose: 16, shadow: 16, lever: "down", light: "off" }));
    expect(frames).not.toHaveBeenCalled();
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

  /** The frame loop and the clock driven by hand, so a turn of the platter takes no real time. */
  function handClock() {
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
    /** One frame of 16 ms; `onFrame` reads the scene after it. */
    return (frames: number, onFrame: () => void = () => undefined) => {
      for (let frame = 0; frame < frames; frame++) {
        now += 16;
        const due = [...waiting.values()];
        waiting.clear();
        act(() => due.forEach((callback) => callback(now)));
        onFrame();
      }
    };
  }

  /** Waits for the load to run on the hand-driven clock: the record in, the needle down on its groove. */
  async function loaded(container: HTMLElement, advance: ReturnType<typeof handClock>) {
    const loading = () =>
      container.querySelector(".scene")?.hasAttribute("data-away") !== false || arm(container).lever !== "down";
    // It waits for the record's data, up to 1.5 s of real time (a cover never loads here), then runs on the hand-driven clock.
    for (let frame = 0; frame < 400 && loading(); frame++) {
      advance(1);
      if (loading()) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    expect(loading()).toBe(false);
  }

  it("Playing: the shadow lifts, never more than once in two turns, and the arm never moves", { timeout: 20_000 }, async () => {
    const advance = handClock();
    backend({ value: playing });
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);
    await loaded(container, advance);

    const seen: ReturnType<typeof arm>[] = [];
    advance(700, () => seen.push(arm(container)));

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

  it("Lift then Drop: the arm rises on the tick after the Lift during the spin-down and settles on the tick after the Drop, the pose never changes, the float never stacks", { timeout: 20_000 }, async () => {
    const advance = handClock();
    const current = { value: playing };
    backend(current);
    const { container } = render(<TurntableContainer />);
    await screen.findByText(/^Middle/);
    await loaded(container, advance);
    advance(60);

    const trace = (frames: number) => {
      const seen: ReturnType<typeof arm>[] = [];
      advance(frames, () => seen.push(arm(container)));
      return seen;
    };
    const [seatedArm, seatedShadow] = [16, 16];
    const [liftedArm, groundShadow] = [LIFTED_FIRST + 16, UP_FIRST + 16];

    // Lift: the lever first, the look a tick (83 ms, five frames of 16 ms) later, well inside the 0.9 s spin-down.
    current.value = needleUp;
    await act(() => emit("turntable://state", needleUp));
    const lift = [arm(container), ...trace(80)];
    expect(lift[0]).toMatchObject({ lever: "up", light: "on" });
    const rise = lift.findIndex((frame) => frame.pose === liftedArm);
    expect(rise).toBeGreaterThan(0);
    expect(rise * 16).toBeGreaterThanOrEqual(1000 / 12 - 16);
    expect(rise * 16).toBeLessThan(900);
    // One step, held: once up it stays up, over the needle-up ground shadow, never over a float frame.
    expect(lift.slice(rise).every((frame) => frame.pose === liftedArm && frame.shadow === groundShadow)).toBe(true);
    expect(lift.slice(0, rise).every((frame) => frame.pose === seatedArm)).toBe(true);
    expect(lift.every((frame) => frame.shadow === seatedShadow || frame.shadow === groundShadow)).toBe(true);

    // Whatever step the platter stopped on, the needle-up look is steady.
    const held = trace(250);
    expect(held.every((frame) => frame.pose === liftedArm && frame.shadow === groundShadow)).toBe(true);

    // Drop: the arm settles on the tick after, the lever last, and the stylus never moves.
    current.value = playing;
    await act(() => emit("turntable://state", playing));
    const drop = [arm(container), ...trace(40)];
    const settle = drop.findIndex((frame) => frame.pose === seatedArm);
    expect(drop[0]).toMatchObject({ pose: liftedArm, shadow: groundShadow, lever: "up" });
    expect(settle).toBeGreaterThan(0);
    expect(settle * 16).toBeGreaterThanOrEqual(1000 / 12 - 16);
    expect(drop.slice(settle).every((frame) => frame.pose === seatedArm)).toBe(true);
    const lever = drop.findIndex((frame) => frame.lever === "down");
    expect(lever).toBeGreaterThanOrEqual(settle);
    // The shadow settles with the arm: its own B2 frame, or the float of the same pose once the platter is on a lifted turn, never the ground shadow.
    expect(drop.slice(settle).every((frame) => frame.shadow !== groundShadow)).toBe(true);
    expect(drop.slice(0, settle).every((frame) => frame.shadow === groundShadow)).toBe(true);
  });

  it("an empty platter shows no record and a resting arm", async () => {
    backend({ value: snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null }) });
    const { container } = render(<TurntableContainer />);
    await screen.findByRole("heading", { name: /platter is empty/i });

    await waitFor(() =>
      expect(container.querySelector(".scene")).toHaveAttribute("data-away"),
    );
    expect(arm(container)).toEqual({ pose: 34, shadow: 34, lever: "up", light: "on" });
  });
});

it("holds every sheet ready while the platter is still empty, so a trip's first disc is never a frame late", async () => {
  backend({ value: snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null }) });
  const { container } = render(<TurntableContainer />);
  await screen.findByRole("heading", { name: "The platter is empty" });
  expect(container.querySelector(".sheets-ready")).toBeInTheDocument();
});
