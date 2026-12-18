import { act, cleanup, render } from "@testing-library/react";
import { Profiler } from "react";

import { armTuple } from "../motion/frames";
import { ejectTrip, loadTrip, type Trip } from "../motion/trip";
import type { Motion, MotionFrame } from "../motion/useMotion";
import type { TurntableViewState } from "../turntableState";
import { PanelStage } from "./PanelStage";
import { TripOverlay } from "./TripOverlay";
import { layers, type Rect } from "./layout";
import { sheet } from "./sprites";

afterEach(cleanup);

const ORIGIN: Rect = { x: 45, y: 79, w: 110, h: 110 };
const idle: TurntableViewState = { kind: "idle", notice: null };

/** A hand-driven motion: tests write the frame and emit, as the engine would. */
function fakeMotion(shelf = 16) {
  const listeners = new Set<() => void>();
  const frame: MotionFrame = {
    arm: armTuple("idle", null),
    phase: 0,
    speed: 0,
    labelAngle: 0,
    strobe: 0,
    sheen: 0,
    away: false,
    squash: null,
    trip: null,
    outgoing: false,
    shadowLift: false,
    shelf,
  };
  const motion: Motion = {
    frame,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    busy: { get: () => false, subscribe: () => () => undefined },
    tripping: { get: () => false, subscribe: () => () => undefined },
  };
  const show = (trip: Trip | null, level: number) => {
    frame.trip = trip;
    frame.shelf = level;
    listeners.forEach((listener) => listener());
  };
  return { motion, frame, show };
}

const stage = (container: HTMLElement) => container.querySelector<HTMLElement>(".panel-stage")!;
const strip = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-layer="stage-strip"]')!;

describe("PanelStage (R3-3)", () => {
  it("holds the panel it is given and a strip of the chassis on art rows 62 and 63, x 10 to 189, with no pointer event of its own", () => {
    const { container, getByText } = render(
      <PanelStage motion={fakeMotion().motion} inert={false}>
        <div className="device__panel">shelf</div>
      </PanelStage>,
    );

    expect(stage(container)).toContainElement(getByText("shelf"));
    const cover = strip(container);
    expect(stage(container)).toContainElement(cover);
    expect(["--x", "--y", "--w", "--h"].map((name) => Number(cover.style.getPropertyValue(name)))).toEqual([10, 62, 180, 2]);
    expect(cover.style.backgroundImage).toContain(sheet("chassis").url);
    expect(cover).toHaveAttribute("aria-hidden", "true");
    // The strip is the last child, over the panel's own box edge, and the stage is a picture around real content.
    expect(stage(container).lastElementChild).toBe(cover);
  });

  it("(R5-9) draws the panel whole at levels 11, 13 and 16 and hides it below 11: `hidden` at level 0, hidden whole (data-shelf) at 1 to 10, no mark from 11 up", () => {
    const fake = fakeMotion();
    const { container } = render(
      <PanelStage motion={fake.motion} inert={false}>
        <div className="device__panel" />
      </PanelStage>,
    );
    const drawn = (level: number) => {
      fake.show(null, level);
      return !stage(container).hasAttribute("hidden") && !stage(container).hasAttribute("data-shelf");
    };
    expect([0, 3, 5, 8].map(drawn)).toEqual([false, false, false, false]);
    expect([11, 13, 16].map(drawn)).toEqual([true, true, true]);
    // Every level below 11 is hidden and every level from 11 up is drawn, whatever the trip's own levels are.
    for (let level = 0; level <= 16; level++) expect(drawn(level), `level ${level}`).toBe(level >= 11);
    // Level 0 is not laid out; 1 to 10 are laid out and hidden whole; 11 up carry no mark at all.
    fake.show(null, 0);
    expect(stage(container)).toHaveAttribute("hidden");
    expect(stage(container)).not.toHaveAttribute("data-shelf");
    fake.show(null, 8);
    expect(stage(container)).not.toHaveAttribute("hidden");
    expect(stage(container)).toHaveAttribute("data-shelf", "8");
    fake.show(null, 11);
    expect(stage(container)).not.toHaveAttribute("hidden");
    expect(stage(container)).not.toHaveAttribute("data-shelf");
  });

  it("(R5-9) per tick of a load the panel is drawn on the first two (13, 11) and hidden from the third (8, 5, 3, 0), and never a mask", () => {
    const fake = fakeMotion();
    const { container } = render(
      <PanelStage motion={fake.motion} inert>
        <div className="device__panel" />
      </PanelStage>,
    );
    const seen: { level: string | null; tile: string; hidden: boolean }[] = [];
    for (const tick of loadTrip(ORIGIN)) {
      fake.show(tick, tick.shelf);
      seen.push({
        level: stage(container).getAttribute("data-shelf"),
        tile: stage(container).style.getPropertyValue("--tile"),
        hidden: stage(container).hasAttribute("hidden"),
      });
    }

    // The two ticks under the lines carry no mark: the panel is drawn whole.
    expect(seen.slice(0, 6).map((tick) => tick.level)).toEqual([null, null, "8", "5", "3", null]);
    // No Bayer mask is drawn anywhere in a trip: the panel is whole or not at all.
    for (const tick of seen) expect(tick.tile).toBe("");
    expect(stage(container).getAttribute("style") ?? "").not.toMatch(/mask|--tile/);
    expect(seen.slice(0, 6).map((tick) => tick.hidden)).toEqual([false, false, false, false, false, true]);
    // The rest of the trip: the panel is gone on every tick.
    for (const tick of seen.slice(5)) expect(tick).toMatchObject({ level: null, hidden: true });
  });

  it("(R5-9) an eject brings the shelf back in reverse: hidden at 0, 3, 5 and 8, drawn at 11 and 13 under the lines, then whole at 16 with no mark", () => {
    const fake = fakeMotion(0);
    const { container } = render(
      <PanelStage motion={fake.motion} inert>
        <div className="device__panel" />
      </PanelStage>,
    );
    const ticks = ejectTrip(ORIGIN);
    const marks = ticks.slice(-6).map((tick) => {
      fake.show(tick, tick.shelf);
      return {
        level: tick.shelf,
        drawn: !stage(container).hasAttribute("hidden") && !stage(container).hasAttribute("data-shelf"),
      };
    });
    expect(marks).toEqual([
      { level: 0, drawn: false },
      { level: 3, drawn: false },
      { level: 5, drawn: false },
      { level: 8, drawn: false },
      { level: 11, drawn: true },
      { level: 13, drawn: true },
    ]);

    fake.show(null, 16);
    expect(stage(container)).not.toHaveAttribute("hidden");
    expect(stage(container)).not.toHaveAttribute("data-shelf");
  });

  it("(R5-7, R5-9) never writes a mask or an offset for any level 1 to 15: the stage is the whole device, anchored on art pixel (0, 0), and only hides", () => {
    const fake = fakeMotion();
    const { container } = render(
      <PanelStage motion={fake.motion} inert={false}>
        <div className="device__panel" />
      </PanelStage>,
    );
    for (let level = 1; level <= 15; level++) {
      fake.show(null, level);
      const style = stage(container).getAttribute("style") ?? "";
      expect(style, `level ${level}`).not.toMatch(/--tile|--mask-x|--mask-y|mask|--ox|--oy/);
      expect(stage(container).style.getPropertyValue("--tile"), `level ${level}`).toBe("");
      if (level < 11) expect(stage(container), `level ${level}`).toHaveAttribute("data-shelf", String(level));
      else expect(stage(container), `level ${level}`).not.toHaveAttribute("data-shelf");
    }
    fake.show(null, 16);
    expect(stage(container)).not.toHaveAttribute("data-shelf");
    expect(stage(container).style.getPropertyValue("--art-w")).toBe("200");
    expect(stage(container).style.getPropertyValue("--art-h")).toBe("300");
  });

  it("React does not own `hidden` or the shelf mark: a re-render mid-trip, with another `inert`, resets nothing", () => {
    const fake = fakeMotion();
    const panel = <div className="device__panel" />;
    const { container, rerender } = render(
      <PanelStage motion={fake.motion} inert={false}>
        {panel}
      </PanelStage>,
    );
    fake.show(loadTrip(ORIGIN)[2]!, 8);
    expect(stage(container)).toHaveAttribute("data-shelf", "8");

    rerender(
      <PanelStage motion={fake.motion} inert>
        {panel}
      </PanelStage>,
    );
    expect(stage(container)).toHaveAttribute("data-shelf", "8");
    expect(stage(container).style.getPropertyValue("--tile")).toBe("");

    fake.show(loadTrip(ORIGIN)[5]!, 0);
    rerender(
      <PanelStage motion={fake.motion} inert={false}>
        {panel}
      </PanelStage>,
    );
    expect(stage(container)).toHaveAttribute("hidden");
  });

  it("is inert from the prop, for the whole trip, and only then", () => {
    const { container, rerender } = render(
      <PanelStage motion={fakeMotion().motion} inert>
        <div className="device__panel" />
      </PanelStage>,
    );
    expect(stage(container)).toHaveAttribute("inert");
    rerender(
      <PanelStage motion={fakeMotion().motion} inert={false}>
        <div className="device__panel" />
      </PanelStage>,
    );
    expect(stage(container)).not.toHaveAttribute("inert");
  });

  it("draws at once on mount from the frame it finds, so a restart with a record on the platter has no shelf before the first paint", () => {
    const { container } = render(
      <PanelStage motion={fakeMotion(0).motion} inert>
        <div className="device__panel" />
      </PanelStage>,
    );
    expect(stage(container)).toHaveAttribute("hidden");
  });

  it("writes without rendering again, and touches nothing on a tick that changes nothing", () => {
    const fake = fakeMotion();
    let renders = 0;
    const { container } = render(
      <Profiler id="stage" onRender={() => (renders += 1)}>
        <PanelStage motion={fake.motion} inert>
          <div className="device__panel" />
        </PanelStage>
      </Profiler>,
    );
    const before = renders;
    for (const tick of loadTrip(ORIGIN)) act(() => fake.show(tick, tick.shelf));
    expect(renders).toBe(before);

    const watcher = new MutationObserver(() => undefined);
    watcher.observe(stage(container), { attributes: true });
    fake.show(null, 0);
    fake.show(null, 0);
    expect(watcher.takeRecords()).toEqual([]);
    watcher.disconnect();
  });

  it("(R5-9) agrees with the overlay on every tick after one notification: the shelf mark, the hidden state, the panel mark and the dim follow the same frame", () => {
    const fake = fakeMotion();
    const { container } = render(
      <>
        <PanelStage motion={fake.motion} inert>
          <div className="device__panel" />
        </PanelStage>
        <TripOverlay motion={fake.motion} state={idle} />
      </>,
    );
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    let ticks = 0;
    for (const tick of [...loadTrip(ORIGIN), ...ejectTrip(ORIGIN)]) {
      fake.show(tick, tick.shelf);
      ticks += 1;
      const mark = stage(container).getAttribute("data-shelf");
      const level = stage(container).hasAttribute("hidden") ? 0 : mark === null ? 16 : Number(mark);
      // Drawn (no mark, not hidden) exactly from level 11 up; below it the level itself is the mark, or 0 is hidden.
      expect(level === 16, `tick ${ticks}`).toBe(tick.shelf >= 11);
      if (tick.shelf < 11) expect(level, `tick ${ticks}`).toBe(tick.shelf);
      // The overlay draws its dim over a shown panel without holes, from the same frame.
      expect(overlay.hasAttribute("data-panel"), `tick ${ticks}`).toBe(tick.shelf >= 11);
      expect(overlay.getAttribute("data-dim") ?? "0", `tick ${ticks}`).toBe(String(tick.dim));
    }
    expect(ticks).toBe(94);
  });

  it("never covers the top bar: the strip and the panel's rect start below the title bar", () => {
    expect(62).toBeGreaterThan(layers.topBar.y + layers.topBar.h);
    expect(layers.sleeveBack.y).toBeGreaterThanOrEqual(64);
  });
});
