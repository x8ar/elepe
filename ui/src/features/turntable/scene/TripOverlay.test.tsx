import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Profiler, type ReactElement } from "react";

import layout from "../../../../../design/art/layout.json";
import { armTuple } from "../motion/frames";
import { loadTrip, ejectTrip, type Trip } from "../motion/trip";
import { useMotion, type Motion, type MotionFrame, type Scheduler } from "../motion/useMotion";
import { snapshot, sides } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { TripOverlay } from "./TripOverlay";
import type { Rect } from "./layout";

afterEach(cleanup);

const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
const { topBar } = layout.layers;

/** A hand-driven motion: tests write the frame and emit, as the engine would. */
function fakeMotion(trip: Trip | null = null) {
  const listeners = new Set<() => void>();
  const frame: MotionFrame = {
    arm: armTuple("idle", null),
    phase: 0,
    speed: 0,
    labelAngle: 0,
    strobe: 0,
    sheen: 0,
    slide: 0,
    squash: null,
    trip,
    outgoing: false,
    shadowLift: false,
  };
  const motion: Motion = {
    frame,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    busy: { get: () => false, subscribe: () => () => undefined },
  };
  return { motion, frame, emit: () => listeners.forEach((listener) => listener()), listeners };
}

const overlay = (container: HTMLElement) => container.querySelector<HTMLElement>(".trip")!;
const dither = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-layer="dither"]')!;

describe("TripOverlay (R2-D2, 5.69j)", () => {
  it("is a box the size of the device art, hidden from assistive technology, with nothing focusable and no text", () => {
    const { container } = render(<TripOverlay motion={fakeMotion().motion} />);
    const root = overlay(container);

    expect(container.children).toHaveLength(1);
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root.style.getPropertyValue("--art-w")).toBe(String(layout.size.width));
    expect(root.style.getPropertyValue("--art-h")).toBe(String(layout.size.height));
    expect(root.textContent).toBe("");
    expect(root.querySelector("a, button, input, [tabindex]")).toBeNull();
  });

  it("(c) the dither's box starts at the row under the top bar, so no dithered pixel lies inside the title bar", () => {
    const { container } = render(<TripOverlay motion={fakeMotion().motion} />);

    expect(overlay(container).style.getPropertyValue("--dither-top")).toBe(String(topBar.y + topBar.h));
    expect(Number(overlay(container).style.getPropertyValue("--dither-top"))).toBeGreaterThanOrEqual(topBar.y + topBar.h);
  });

  it("level 0 draws nothing: a null trip and a trip with no dim leave no level on the root", () => {
    const fake = fakeMotion(null);
    const { container } = render(<TripOverlay motion={fake.motion} />);
    expect(overlay(container)).not.toHaveAttribute("data-dim");

    fake.frame.trip = { dim: 0, cover: null, disc: null, rings: false, away: true };
    fake.emit();
    expect(overlay(container)).not.toHaveAttribute("data-dim");
    expect(dither(container)).toBeInTheDocument();
  });

  it("writes the level of the trip tick as the frame is written: 1, 2 and 0", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} />);
    const levels: (string | null)[] = [];
    for (const tick of loadTrip(ORIGIN)) {
      fake.frame.trip = tick;
      fake.emit();
      levels.push(overlay(container).getAttribute("data-dim"));
    }
    fake.frame.trip = null;
    fake.emit();
    levels.push(overlay(container).getAttribute("data-dim"));

    expect(levels).toEqual([
      "1", "2",
      ...Array(8 + 3 + 8 + 6 + 2).fill("2"),
      "2", "1",
      null,
    ]);
  });

  it("(c) shows the dither on the eject's ticks the same way, 25 % first and 25 % last, and never a level outside 1 and 2", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} />);
    const levels = ejectTrip(ORIGIN).map((tick) => {
      fake.frame.trip = tick;
      fake.emit();
      return overlay(container).getAttribute("data-dim");
    });

    expect(levels[0]).toBe("1");
    expect(levels.at(-1)).toBe("1");
    expect(levels.every((level) => level === "1" || level === "2")).toBe(true);
  });

  it("writes the level without rendering again", () => {
    const fake = fakeMotion();
    let renders = 0;
    const view: ReactElement = (
      <Profiler id="trip" onRender={() => (renders += 1)}>
        <TripOverlay motion={fake.motion} />
      </Profiler>
    );
    const { container } = render(view);
    const before = renders;

    for (const tick of loadTrip(ORIGIN)) {
      fake.frame.trip = tick;
      act(() => fake.emit());
    }

    expect(renders).toBe(before);
    expect(overlay(container)).toHaveAttribute("data-dim", "1");
  });

  it("writes an attribute only when the level changes, so a still frame touches nothing", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[2]!);
    const { container } = render(<TripOverlay motion={fake.motion} />);
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(overlay(container), { attributes: true });

    for (let frame = 0; frame < 5; frame++) fake.emit();

    expect(watcher.takeRecords()).toHaveLength(0);
    watcher.disconnect();
  });

  it("stops following the frame when it goes away", () => {
    const fake = fakeMotion();
    const { unmount } = render(<TripOverlay motion={fake.motion} />);
    expect(fake.listeners.size).toBe(1);
    unmount();
    expect(fake.listeners.size).toBe(0);
  });

  it("(c) under reduced motion no dither is ever drawn, through the real engine", () => {
    const idle: TurntableViewState = { kind: "idle", notice: null };
    const cued: TurntableViewState = { kind: "record", snapshot: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }), at: 0, sides, notice: null };
    let time = 0;
    const scheduler: Scheduler = { now: () => time, request: () => 1, cancel: () => undefined };
    const hook = renderHook(
      ({ state }: { state: TurntableViewState }) => useMotion(state, { reducedMotion: true, scheduler, origin: ORIGIN }),
      { initialProps: { state: idle } as { state: TurntableViewState } },
    );
    const { container } = render(<TripOverlay motion={hook.result.current} />);

    hook.rerender({ state: cued });
    time += 5000;
    hook.rerender({ state: idle });

    expect(hook.result.current.frame.trip).toBeNull();
    expect(overlay(container)).not.toHaveAttribute("data-dim");
  });
});
