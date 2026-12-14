import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Profiler, type ReactElement } from "react";

import layout from "../../../../../design/art/layout.json";
import { armTuple } from "../motion/frames";
import { changeDiscTrip, ejectTrip, loadTrip, type Trip } from "../motion/trip";
import { useMotion, type Motion, type MotionFrame, type Scheduler } from "../motion/useMotion";
import { snapshot, sides } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { TripOverlay } from "./TripOverlay";
import { bayCover, type Rect } from "./layout";

afterEach(cleanup);

const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
const idle: TurntableViewState = { kind: "idle", notice: null };
const withCover = (image: string | null): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }),
  at: 0,
  sides: { ...sides, image_url: image },
  notice: null,
});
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
    const { container } = render(<TripOverlay motion={fakeMotion().motion} state={idle} />);
    const root = overlay(container);

    expect(container.children).toHaveLength(1);
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root.style.getPropertyValue("--art-w")).toBe(String(layout.size.width));
    expect(root.style.getPropertyValue("--art-h")).toBe(String(layout.size.height));
    expect(root.textContent).toBe("");
    expect(root.querySelector("a, button, input, [tabindex]")).toBeNull();
  });

  it("(c) the dither's box starts at the row under the top bar, so no dithered pixel lies inside the title bar", () => {
    const { container } = render(<TripOverlay motion={fakeMotion().motion} state={idle} />);

    expect(overlay(container).style.getPropertyValue("--dither-top")).toBe(String(topBar.y + topBar.h));
    expect(Number(overlay(container).style.getPropertyValue("--dither-top"))).toBeGreaterThanOrEqual(topBar.y + topBar.h);
  });

  it("level 0 draws nothing: a null trip and a trip with no dim leave no level on the root", () => {
    const fake = fakeMotion(null);
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    expect(overlay(container)).not.toHaveAttribute("data-dim");

    fake.frame.trip = { dim: 0, cover: null, disc: null, rings: false, away: true };
    fake.emit();
    expect(overlay(container)).not.toHaveAttribute("data-dim");
    expect(dither(container)).toBeInTheDocument();
  });

  it("writes the level of the trip tick as the frame is written: 1, 2 and 0", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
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
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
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
        <TripOverlay motion={fake.motion} state={idle} />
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
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(overlay(container), { attributes: true });

    for (let frame = 0; frame < 5; frame++) fake.emit();

    expect(watcher.takeRecords()).toHaveLength(0);
    watcher.disconnect();
  });

  it("stops following the frame when it goes away", () => {
    const fake = fakeMotion();
    const { unmount } = render(<TripOverlay motion={fake.motion} state={idle} />);
    expect(fake.listeners.size).toBe(1);
    unmount();
    expect(fake.listeners.size).toBe(0);
  });

  it("(c) under reduced motion no dither is ever drawn, through the real engine", () => {
    const cued: TurntableViewState = { kind: "record", snapshot: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }), at: 0, sides, notice: null };
    let time = 0;
    const scheduler: Scheduler = { now: () => time, request: () => 1, cancel: () => undefined };
    const hook = renderHook(
      ({ state }: { state: TurntableViewState }) => useMotion(state, { reducedMotion: true, scheduler, origin: ORIGIN }),
      { initialProps: { state: idle } as { state: TurntableViewState } },
    );
    const { container } = render(<TripOverlay motion={hook.result.current} state={idle} />);

    hook.rerender({ state: cued });
    time += 5000;
    hook.rerender({ state: idle });

    expect(hook.result.current.frame.trip).toBeNull();
    expect(overlay(container)).not.toHaveAttribute("data-dim");
  });

  it("the cover is the album's cover image at the tick's box, whole art pixels in position and size, hidden when the trip draws none", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover("https://i.scdn.co/image/a1")} />);
    const cover = () => container.querySelector<HTMLElement>('[data-layer="cover"]')!;
    expect(overlay(container)).not.toHaveAttribute("data-cover");

    for (const tick of loadTrip(ORIGIN)) {
      fake.frame.trip = tick;
      fake.emit();
      if (tick.cover === null) {
        expect(overlay(container)).not.toHaveAttribute("data-cover");
        continue;
      }
      expect(overlay(container)).toHaveAttribute("data-cover");
      const box = ["--x", "--y", "--w", "--h"].map((name) => cover().style.getPropertyValue(name));
      expect(box).toEqual([tick.cover.x, tick.cover.y, tick.cover.w, tick.cover.h].map(String));
      for (const value of box) expect(value).toMatch(/^\d+$/);
      expect(cover().querySelector("img")).toHaveAttribute("src", "https://i.scdn.co/image/a1");
    }
  });

  it("(c) the cover starts on the crate cover rect on the dim-in ticks and arrives on bayCover, and an eject's last trip tick is on the crate cover rect again", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover("x")} />);
    const box = () => {
      const style = container.querySelector<HTMLElement>('[data-layer="cover"]')!.style;
      return { x: Number(style.getPropertyValue("--x")), y: Number(style.getPropertyValue("--y")), w: Number(style.getPropertyValue("--w")), h: Number(style.getPropertyValue("--h")) };
    };
    const load = loadTrip(ORIGIN);
    for (const k of [0, 1]) {
      fake.frame.trip = load[k]!;
      fake.emit();
      expect(box()).toEqual(ORIGIN);
    }
    fake.frame.trip = load[9]!;
    fake.emit();
    expect(box()).toEqual({ ...bayCover });

    const eject = ejectTrip(ORIGIN);
    fake.frame.trip = eject.at(-1)!;
    fake.emit();
    expect(box()).toEqual(ORIGIN);
  });

  it("an album with no cover image travels as an empty box on the same rect: no image, the style sheet gives it the shade face and the ink border", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[0]!);
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover(null)} />);

    expect(overlay(container)).toHaveAttribute("data-cover");
    expect(container.querySelector('[data-layer="cover"]')).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps the cover of the record that leaves: an eject's state is empty from its first frame, the cover still travels", () => {
    const fake = fakeMotion();
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={withCover("https://i.scdn.co/image/a1")} />);
    rerender(<TripOverlay motion={fake.motion} state={idle} />);

    fake.frame.trip = ejectTrip(ORIGIN)[5]!;
    fake.emit();

    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.scdn.co/image/a1");
  });

  it("a disc change draws the cover on bayCover from the overlay on all 32 ticks, and none on the resting frame", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover("x")} />);
    const ticks = changeDiscTrip();
    for (const tick of ticks) {
      fake.frame.trip = tick;
      fake.emit();
      const style = container.querySelector<HTMLElement>('[data-layer="cover"]')!.style;
      expect(overlay(container)).toHaveAttribute("data-cover");
      expect([style.getPropertyValue("--x"), style.getPropertyValue("--y"), style.getPropertyValue("--w"), style.getPropertyValue("--h")]).toEqual(
        [bayCover.x, bayCover.y, bayCover.w, bayCover.h].map(String),
      );
    }
    expect(ticks).toHaveLength(32);
    fake.frame.trip = null;
    fake.emit();
    expect(overlay(container)).not.toHaveAttribute("data-cover");
  });

  it("the cover is a picture: no canvas, no pointer event, no text", () => {
    const { container } = render(<TripOverlay motion={fakeMotion(loadTrip(ORIGIN)[0]!).motion} state={withCover("x")} />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector('[data-layer="cover"]')!.textContent).toBe("");
  });
});
