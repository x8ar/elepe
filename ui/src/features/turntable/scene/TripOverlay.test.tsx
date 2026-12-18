import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Profiler, type ReactElement } from "react";

import layout from "../../../../../design/art/layout.json";
import { labelFor } from "../label/archetypes";
import { createPaletteSource, type CoverPixels, type PaletteSource } from "../label/coverPalette";
import { extractPalette } from "../label/palette";
import { armTuple } from "../motion/frames";
import { RECORD_SIZE, cellOffset, discSizeFrame, labelSize, ringSizeFrame, ringsSizeFrame } from "../motion/recordSizes";
import { flightRings, ringFrame, ringRadii } from "../motion/rings";
import { incomingAt, sequenceFor } from "../motion/transitions";
import { changeDiscTrip, ejectTrip, loadTrip, type Trip } from "../motion/trip";
import { useMotion, type Motion, type MotionFrame, type Scheduler } from "../motion/useMotion";
import { fourSides, snapshot, sides } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import type { RecordState } from "../useShownRecord";
import { dimMask, dimMaskHalf, dimMaskWhole, dimMaskWholeHalf } from "./dimMask";
import { LABEL_CLIP_IDS, SIZE_CLIP_IDS, labelClipPath, sizeClipPath } from "./labelClip";
import { SceneView } from "./SceneView";
import { TripOverlay } from "./TripOverlay";
import { bayCover, layers, type Rect } from "./layout";
import { sheet } from "./sprites";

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
    away: false,
    squash: null,
    trip,
    outgoing: false,
    shadowLift: false,
    shelf: 16,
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

    fake.frame.trip = { dim: 0, shelf: 0, cover: null, disc: null, away: true };
    fake.emit();
    expect(overlay(container)).not.toHaveAttribute("data-dim");
    expect(dither(container)).toBeInTheDocument();
  });

  it("(R3-3) writes the level of the trip tick as the frame is written: 1, 3, 4, 5, 7 and 8, then 8, then 7, 5, 4, 3, 1 and none for 0", () => {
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
      "1", "3", "4", "5", "7", "8",
      ...Array(8 + 3 + 8 + 14 + 2).fill("8"),
      "7", "5", "4", "3", "1", null,
      null,
    ]);
  });

  it("(R5-7, R5-8) the dim has two pictures: the dither carries the full mask (dimMask) and the half one (dimMaskHalf) from the first render, the same on every tick of every trip, and the level says which is drawn", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    const [mask, half] = [`url("${dimMask()}")`, `url("${dimMaskHalf()}")`];
    expect(mask).not.toBe(half);
    expect(dither(container).style.getPropertyValue("--dim-mask")).toBe(mask);
    expect(dither(container).style.getPropertyValue("--dim-mask-half")).toBe(half);
    const seen = new Set<number>();
    for (const tick of [...loadTrip(ORIGIN), ...ejectTrip(ORIGIN), ...changeDiscTrip()]) {
      fake.frame.trip = tick;
      fake.emit();
      expect(dither(container).style.getPropertyValue("--dim-mask"), `level ${tick.dim}`).toBe(mask);
      expect(dither(container).style.getPropertyValue("--dim-mask-half"), `level ${tick.dim}`).toBe(half);
      expect(dither(container).style.getPropertyValue("--tile"), `level ${tick.dim}`).toBe("");
      // The level says whether the dim is drawn, and the style sheet picks the picture from it: 1 and 2 the half mask, 3 and up the full one.
      if (tick.dim === 0) expect(overlay(container)).not.toHaveAttribute("data-dim");
      else expect(overlay(container)).toHaveAttribute("data-dim", String(tick.dim));
      seen.add(tick.dim);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 3, 4, 5, 7, 8]);
  });

  it("(R5-9) the dither also carries the hole-free pair (dimMaskWhole and dimMaskWholeHalf) from the first render, the same on every tick, and none of the four is ever rewritten", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    const want = {
      "--dim-mask": `url("${dimMask()}")`,
      "--dim-mask-half": `url("${dimMaskHalf()}")`,
      "--dim-mask-whole": `url("${dimMaskWhole()}")`,
      "--dim-mask-whole-half": `url("${dimMaskWholeHalf()}")`,
    };
    expect(new Set(Object.values(want)).size).toBe(4);
    const read = () => Object.fromEntries(Object.keys(want).map((name) => [name, dither(container).style.getPropertyValue(name)]));
    expect(read()).toEqual(want);
    for (const tick of [...loadTrip(ORIGIN), ...ejectTrip(ORIGIN), ...changeDiscTrip()]) {
      fake.frame.trip = tick;
      fake.frame.shelf = tick.shelf;
      fake.emit();
      expect(read(), `level ${tick.dim}`).toEqual(want);
    }
  });

  it("(R5-9) marks the panel from the tick's own shelf level, so the dim picks the hole-free masks while the panel is drawn: on at 11, 13 and 16, off at 0, 3, 5 and 8, never from the dim's level or the DOM", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    const panelAt = (shelf: number) => {
      fake.frame.shelf = shelf;
      fake.emit();
      return overlay(container).hasAttribute("data-panel");
    };
    expect([0, 3, 5, 8].map(panelAt)).toEqual([false, false, false, false]);
    expect([11, 13, 16].map(panelAt)).toEqual([true, true, true]);
    for (let level = 0; level <= 16; level++) expect(panelAt(level), `shelf ${level}`).toBe(level >= 11);

    // Per tick of a load and an eject: a dim under a drawn panel (the two first ticks of a load, the two last of an eject) has the mark.
    const marks = (trip: Trip[]) =>
      trip.map((tick) => {
        fake.frame.trip = tick;
        fake.frame.shelf = tick.shelf;
        fake.emit();
        return overlay(container).hasAttribute("data-panel");
      });
    const load = marks(loadTrip(ORIGIN));
    expect(load.slice(0, 6)).toEqual([true, true, false, false, false, false]);
    expect(load.slice(6).every((mark) => !mark)).toBe(true);
    const eject = marks(ejectTrip(ORIGIN));
    expect(eject.slice(-6)).toEqual([false, false, false, false, true, true]);
    expect(eject.slice(0, -6).every((mark) => !mark)).toBe(true);
    // The dim's levels on those ticks: 1 and 3 over the panel, so the interlaced tick is hole-free as well.
    expect(loadTrip(ORIGIN).slice(0, 2).map((tick) => tick.dim)).toEqual([1, 3]);
    expect(ejectTrip(ORIGIN).slice(-2).map((tick) => tick.dim)).toEqual([3, 1]);
  });

  it("(R5-9) the mark follows the frame's shelf, not the trip: a load that starts with no shelf drawn (shelf 0) keeps the holes on every tick", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    for (const tick of loadTrip(ORIGIN)) {
      fake.frame.trip = tick;
      fake.frame.shelf = 0;
      fake.emit();
      expect(overlay(container), `dim ${tick.dim}`).not.toHaveAttribute("data-panel");
    }
  });

  it("(R3-3) draws no dither above row 16 and none in the cover or the record: the dither is first in the overlay, its box starts under the top bar and nothing is masked, faded or filtered above it", () => {
    const { container } = render(<TripOverlay motion={fakeMotion(loadTrip(ORIGIN)[20]!).motion} state={idle} />);
    const root = overlay(container);
    const order = [...root.children].map((child) => (child as HTMLElement).dataset.layer);
    expect(order).toEqual(["dither", "disc", "cover"]);
    expect(Number(root.style.getPropertyValue("--dither-top"))).toBe(16);
    expect(topBar.y + topBar.h).toBe(16);
    expect(Number(root.style.getPropertyValue("--dither-top")) % 4).toBe(0);
    for (const name of ["disc", "cover"]) {
      const el = container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
      expect(el.getAttribute("style") ?? "").not.toMatch(/mask|opacity|filter/);
    }
  });

  it("(R5-8) the cover has no ring on any tick of a load, an eject or a disc change, and is drawn on every tick of a load and an eject", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover("x")} />);
    const marks = (trip: Trip[]) =>
      trip.map((tick) => {
        fake.frame.trip = tick;
        fake.emit();
        return [overlay(container).hasAttribute("data-cover"), overlay(container).hasAttribute("data-cover-ring")];
      });
    expect(marks(loadTrip(ORIGIN))).toEqual(Array(47).fill([true, false]));
    expect(marks(ejectTrip(ORIGIN))).toEqual(Array(47).fill([true, false]));
    expect(marks(changeDiscTrip()).every(([, ring]) => ring === false)).toBe(true);
    fake.frame.trip = null;
    fake.emit();
    expect(overlay(container)).not.toHaveAttribute("data-cover");
    expect(overlay(container)).not.toHaveAttribute("data-cover-ring");
  });

  it("(c) shows the dither on the eject's ticks the same way, from none to 8 and back through 7, 5, 4, 3 and 1, never a level outside 0 to 8", () => {
    const fake = fakeMotion();
    const { container } = render(<TripOverlay motion={fake.motion} state={idle} />);
    const levels = ejectTrip(ORIGIN).map((tick) => {
      fake.frame.trip = tick;
      fake.emit();
      return overlay(container).getAttribute("data-dim");
    });

    expect(levels[0]).toBeNull();
    expect(levels[1]).toBe("1");
    expect(levels.at(-1)).toBe("1");
    expect(levels.every((level) => level === null || (Number(level) >= 1 && Number(level) <= 8))).toBe(true);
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
    // The last tick of a load is level 0: no dither is drawn.
    expect(overlay(container)).not.toHaveAttribute("data-dim");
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
    for (const k of [0, 1, 2, 3, 4, 5]) {
      fake.frame.trip = load[k]!;
      fake.emit();
      expect(box()).toEqual(ORIGIN);
    }
    fake.frame.trip = load[13]!;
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
    const leaving = withCover("https://i.scdn.co/image/a1") as RecordState;
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={leaving} shown={leaving} />);
    rerender(<TripOverlay motion={fake.motion} state={idle} shown={leaving} />);

    fake.frame.trip = ejectTrip(ORIGIN)[5]!;
    fake.emit();

    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.scdn.co/image/a1");
  });

  it("a disc change draws the cover on bayCover from the overlay on all 48 ticks, and none on the resting frame", () => {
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
    expect(ticks).toHaveLength(48);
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

/** The rules of tripOverlay.css that hide a layer: jsdom does not load the stylesheet, so the tests apply them by selector. */
const HIDING = [
  ...readFileSync(join(process.cwd(), "src/features/turntable/scene/tripOverlay.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}]+)\{([^}]*)\}/g),
]
  .filter(([, , body]) => /display:\s*none/.test(body!))
  .flatMap(([, selectors]) => selectors!.split(",").map((selector) => selector.trim()));

describe("TripOverlay draws the disc and its label (R2-D2, R2-D3, 5.69m, 5.69n)", () => {
  const TRIPS = { load: loadTrip(ORIGIN), eject: ejectTrip(ORIGIN), "disc change": changeDiscTrip() };

  /** A layer is shown when neither it nor an ancestor up to the overlay is hidden by a rule of the style sheet. */
  const shown = (el: HTMLElement) => {
    for (let node: HTMLElement | null = el; node !== null && !node.classList.contains("trip"); node = node.parentElement) {
      if (HIDING.some((selector) => node!.matches(selector))) return false;
    }
    return true;
  };
  const layer = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  /** Every disc layer the style sheet shows, the group included. */
  const drawn = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-layer^="disc"]')].filter(shown);
  const prop = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

  function playing(state: TurntableViewState = withCover("https://i.scdn.co/image/a1"), source?: PaletteSource) {
    const fake = fakeMotion();
    const view = render(<TripOverlay motion={fake.motion} state={state} source={source} />);
    const show = (tick: Trip | null) => {
      fake.frame.trip = tick;
      fake.emit();
    };
    return { ...view, fake, show, root: overlay(view.container) };
  }

  it("(b) the disc is the record-size frame of its size, or the record sprite at 125: every sprite is a frame of a sheet, every position and size a whole art pixel, and no sprite carries a transform scale", () => {
    const { container, show } = playing();
    const art = sheet("record-size");
    let sized = 0;
    let seated = 0;

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        const at = `${name} tick ${index}`;
        if (tick.disc === null) {
          expect(drawn(container), at).toHaveLength(0);
          continue;
        }
        const { size, box } = tick.disc;
        if (size === RECORD_SIZE) {
          seated += 1;
          const [body, shadow] = [layer(container, "disc-record"), layer(container, "disc-record-shadow")];
          expect(body.style.backgroundImage, at).toContain(sheet("record").url);
          expect(shadow.style.maskImage, at).toContain(sheet("record").url);
          // The record is placed by the disc's box: on grow tick 13 it is not on its seat (R3-4), on tick 14 and the landing it is.
          expect([prop(body, "--x"), prop(body, "--y"), prop(body, "--w"), prop(body, "--h"), prop(body, "--frame")], at).toEqual(
            [box.x, box.y, layers.record.w, layers.record.h, 0].map(String),
          );
          expect([prop(shadow, "--x"), prop(shadow, "--y")], at).toEqual([box.x, box.y].map(String));
          expect([box.w, box.h], at).toEqual([layers.record.w, layers.record.h]);
          expect(shown(layer(container, "disc-size")), at).toBe(false);
        } else {
          sized += 1;
          const [body, shadow] = [layer(container, "disc-size"), layer(container, "disc-size-shadow")];
          expect(body.style.backgroundImage, at).toContain(art.url);
          expect(shadow.style.maskImage, at).toContain(art.url);
          // The frame is a record-sized cell: the disc's own pixels start `cellOffset(size)` in, so the layer sits that far before its box.
          const origin = [box.x - cellOffset(size), box.y - cellOffset(size)];
          expect([prop(body, "--x"), prop(body, "--y"), prop(body, "--w"), prop(body, "--h")], at).toEqual(
            [...origin, RECORD_SIZE, RECORD_SIZE].map(String),
          );
          expect(prop(body, "--frame"), at).toBe(String(discSizeFrame(size)));
          expect([prop(body, "--fw"), prop(body, "--fh"), prop(body, "--count")], at).toEqual(["125", "125", String(art.count)]);
          expect(shown(layer(container, "disc-record")), at).toBe(false);
        }
        for (const el of drawn(container)) {
          // A record-sized cell of a small disc starts left of the device on the first grow ticks (its own pixels do not): whole, and may be negative.
          for (const variable of ["--x", "--y", "--w", "--h", "--frame", "--oy"]) {
            if (prop(el, variable) !== "") expect(prop(el, variable), `${at} ${el.dataset.layer} ${variable}`).toMatch(/^-?\d+$/);
          }
          expect(el.getAttribute("style") ?? "", `${at} ${el.dataset.layer}`).not.toMatch(/scale|zoom|transform/i);
        }
      }
    }
    // 8 out and 12 grow ticks of a load, as many of an eject and twice that of a disc change, are discs of the sheet; the last two grow ticks and the landing are the record.
    // The six dim-out ticks of a load, and the first six of an eject, draw the seated record too (R3-3).
    expect([sized, seated]).toEqual([20 + 20 + 40, 10 + 10 + 8]);
  });

  it("(R3-4) puts the 125 disc, its shadow, its label and its ring by the disc's box: on grow tick 13 they are one pixel up and left of the seat, on tick 14 and the landing on it", () => {
    const { container, show } = playing();
    const grow = TRIPS.load.slice(25, 39);
    const [off, on] = [grow[12]!, grow[13]!];
    expect([off.disc?.size, off.disc?.box]).toEqual([RECORD_SIZE, { x: 15, y: 72, w: 125, h: 125 }]);
    expect(on.disc?.box).toEqual(layers.record);

    for (const [tick, box] of [[off, off.disc!.box], [on, layers.record]] as const) {
      show(tick);
      const [body, shadow, label, ring] = ["disc-record", "disc-record-shadow", "disc-label", "disc-record-ring"].map((name) => layer(container, name));
      expect([prop(body!, "--x"), prop(body!, "--y")]).toEqual([box.x, box.y].map(String));
      expect([prop(shadow!, "--x"), prop(shadow!, "--y")]).toEqual([box.x, box.y].map(String));
      // The label's box is the 39 px ring on the disc's middle: 43 px in from the disc's corner, as the seated label is.
      const inset = layers.label.x - layers.record.x;
      for (const el of [label!, ring!]) {
        expect([prop(el, "--x"), prop(el, "--y"), prop(el, "--w"), prop(el, "--h")]).toEqual([box.x + inset, box.y + inset, 39, 39].map(String));
      }
    }
  });

  it("(R3-4) names the frames of the twelve sizes: the disc is frame 0 to 11 and its ring 12 to 23, whatever the box", () => {
    const { container, show } = playing();
    const seen = new Map<number, [string, string]>();
    for (const tick of TRIPS.load.filter((t) => t.disc !== null && t.disc.size !== RECORD_SIZE)) {
      show(tick);
      seen.set(tick.disc!.size, [prop(layer(container, "disc-size"), "--frame"), prop(layer(container, "disc-size-ring"), "--frame")]);
    }
    expect([...seen.keys()]).toEqual([82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123]);
    expect([...seen.values()]).toEqual(Array.from({ length: 12 }, (_, k) => [String(k), String(12 + k)]));
  });

  it("(c) the disc leaves the sleeve behind the cover on every out tick and is above it from the first grow tick", () => {
    const { root, show } = playing();
    const load = TRIPS.load;
    const marks = load.map((tick) => {
      show(tick);
      return tick.disc === null ? null : root.hasAttribute("data-disc-above");
    });

    expect(marks.slice(0, 6 + 8 + 3)).toEqual(Array(17).fill(null));
    expect(marks.slice(17, 25)).toEqual(Array(8).fill(false));
    // From the first grow tick through the last dim-out tick the record is drawn above the cover (R3-3).
    expect(marks.slice(25)).toEqual(Array(22).fill(true));
    expect(load[17]!.disc!.size).toBe(82);
    // In the document the disc sits between the dither and the cover; the style sheet lifts it over the cover only with the mark.
    const order = [...root.children].map((child) => (child as HTMLElement).dataset.layer);
    expect(order.indexOf("dither")).toBeLessThan(order.indexOf("disc"));
    expect(order.indexOf("disc")).toBeLessThan(order.indexOf("cover"));
  });

  it("(R5-9) both flight shadows are the trip's own `shade` shadow: the two layers carry `trip__shadow` and no other layer of the overlay does", () => {
    const { container } = playing();
    const shadows = [...container.querySelectorAll<HTMLElement>(".trip__shadow")].map((el) => el.dataset.layer);
    expect(shadows.sort()).toEqual(["disc-record-shadow", "disc-size-shadow"]);
    for (const name of ["disc-size-shadow", "disc-record-shadow"]) {
      expect(layer(container, name).classList.contains("scene__ink"), name).toBe(true);
    }
    // No ink-coloured layer is left in the overlay's disc: the only masks over a fill are these two shadows.
    const masks = [...container.querySelectorAll<HTMLElement>(".trip .scene__ink")].map((el) => el.dataset.layer);
    expect(masks.sort()).toEqual(["disc-record-shadow", "disc-size-shadow"]);
  });

  it("the shadow is the disc's own frame as a mask (shade, R5-9): 0 on the out ticks, 1 px below on the grow ticks (R5-10), then 1 and 0 on the landing", () => {
    const { container, show } = playing();
    const offsets: string[] = [];
    for (const tick of TRIPS.load) {
      show(tick);
      if (tick.disc === null) continue;
      const seated = tick.disc.size === RECORD_SIZE;
      const [body, shadow] = seated
        ? [layer(container, "disc-record"), layer(container, "disc-record-shadow")]
        : [layer(container, "disc-size"), layer(container, "disc-size-shadow")];
      expect(shadow.classList.contains("scene__ink"), `size ${tick.disc.size}`).toBe(true);
      expect(prop(shadow, "--frame")).toBe(prop(body, "--frame"));
      expect([prop(shadow, "--x"), prop(shadow, "--y")]).toEqual([prop(body, "--x"), prop(body, "--y")]);
      offsets.push(prop(shadow, "--oy"));
    }

    expect(offsets).toEqual([...Array(8).fill("0"), ...Array(14).fill("1"), "1", "0", ...Array(6).fill("0")]);
  });

  it("the eject is the load in reverse, so its shadow layers sit 1 px below on the 14 shrink ticks too (R5-10)", () => {
    const { container, show } = playing();
    const offsets: string[] = [];
    for (const tick of TRIPS.eject) {
      show(tick);
      if (tick.disc === null) continue;
      const shadow = layer(container, tick.disc.size === RECORD_SIZE ? "disc-record-shadow" : "disc-size-shadow");
      offsets.push(prop(shadow, "--oy"));
    }

    expect(offsets).toEqual([...Array(6).fill("0"), "0", "1", ...Array(14).fill("1"), ...Array(8).fill("0")]);
  });

  it("draws nothing before a disc is in flight and nothing after it, and writes the disc without rendering again", () => {
    const fake = fakeMotion();
    let renders = 0;
    const { container } = render(
      <Profiler id="trip" onRender={() => (renders += 1)}>
        <TripOverlay motion={fake.motion} state={withCover("x")} />
      </Profiler>,
    );
    const before = renders;
    expect(drawn(container)).toHaveLength(0);

    for (const tick of TRIPS.load) {
      fake.frame.trip = tick;
      act(() => fake.emit());
    }

    // The 47th tick is the last dim-out tick: the record at 125, the last disc of the trip.
    expect(renders).toBe(before);
    expect(overlay(container)).toHaveAttribute("data-disc", String(RECORD_SIZE));
    expect(drawn(container).length).toBeGreaterThan(0);
    fake.frame.trip = null;
    act(() => fake.emit());
    expect(drawn(container)).toHaveLength(0);
    expect(overlay(container)).not.toHaveAttribute("data-disc");
    expect(overlay(container)).not.toHaveAttribute("data-disc-above");
  });

  it("writes only what changes: a still disc tick touches no attribute of the overlay or its layers", () => {
    const fake = fakeMotion(TRIPS.load[22]!);
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover("x")} />);
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(overlay(container), { attributes: true, subtree: true });

    for (let frame = 0; frame < 5; frame++) fake.emit();

    expect(watcher.takeRecords()).toHaveLength(0);
    watcher.disconnect();
  });

  it("on the last landing tick the disc is the record sprite at the record layer's rect: the same frame and box as the seated record layer, so the hand-off adds only the rings and the sheen", () => {
    const fake = fakeMotion();
    const { container } = render(
      <>
        <SceneView state={withCover("x")} motion={fake.motion} />
        <TripOverlay motion={fake.motion} state={withCover("x")} />
      </>,
    );
    const lastLanding = TRIPS.load[40]!;
    fake.frame.trip = lastLanding;
    fake.emit();

    const seated = layer(container, "record");
    const flying = layer(container, "disc-record");
    expect(lastLanding.disc).toMatchObject({ size: RECORD_SIZE, shadow: 0 });
    for (const variable of ["--x", "--y", "--w", "--h", "--fw", "--fh", "--count", "--frame"]) {
      expect([variable, prop(flying, variable)]).toEqual([variable, prop(seated, variable)]);
    }
    expect(flying.style.backgroundImage).toBe(seated.style.backgroundImage);
    expect(shown(flying)).toBe(true);
  });

  it("(R3-3) the 125 disc draws the sheen of the scene's own frame and the label at the platter's angle, placed by the disc's box, on every tick it is drawn", () => {
    const { container, fake, show } = playing();
    fake.frame.sheen = 7;
    fake.frame.labelAngle = 33.5;
    let seated = 0;

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        const at = `${name} tick ${index}`;
        const sheen = layer(container, "disc-sheen");
        if (tick.disc === null || tick.disc.size !== RECORD_SIZE) {
          expect(shown(sheen), at).toBe(false);
          continue;
        }
        seated += 1;
        expect(shown(sheen), at).toBe(true);
        expect(sheen.style.backgroundImage, at).toContain(sheet("sheen").url);
        expect([prop(sheen, "--x"), prop(sheen, "--y"), prop(sheen, "--frame")], at).toEqual([tick.disc.box.x, tick.disc.box.y, 7].map(String));
        expect(prop(layer(container, "disc-label"), "--angle"), at).toBe("33.5deg");
      }
    }
    expect(seated).toBe(10 + 10 + 8);

    fake.frame.sheen = 3;
    show(TRIPS.load[40]!);
    expect(prop(layer(container, "disc-sheen"), "--frame")).toBe("3");
  });

  it("(R3-3) the overlay's own crisp spindle is drawn exactly while the 125 disc is on its seat, whatever its shadow, at the scene's own place; in flight the hole shows the dithered deck", () => {
    const { container, root, show } = playing();
    const spindle = layer(container, "disc-spindle");
    const scene = sheet("spindle");
    const at = { x: layout.anchors.spindle.x - scene.anchor.x, y: layout.anchors.spindle.y - scene.anchor.y };
    expect([at.x, at.y]).toEqual([76, 130]);
    const counts: Record<string, number> = {};

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        const onSeat = tick.disc !== null && tick.disc.size === RECORD_SIZE && tick.disc.box.x === layers.record.x && tick.disc.box.y === layers.record.y;
        expect(shown(spindle), `${name} tick ${index}`).toBe(onSeat);
        if (onSeat) counts[name] = (counts[name] ?? 0) + 1;
      }
    }
    // Grow tick 14, the two landing ticks and the six dim ticks of a load; the same of an eject; and the two landings and growth tick of each half of a disc change.
    expect(counts).toEqual({ load: 9, eject: 9, "disc change": 6 });

    show(TRIPS.load[40]!);
    expect(shown(spindle)).toBe(true);
    expect(spindle.style.backgroundImage).toContain(scene.url);
    expect([prop(spindle, "--x"), prop(spindle, "--y"), prop(spindle, "--w"), prop(spindle, "--h"), prop(spindle, "--frame")]).toEqual(["76", "130", "5", "5", "0"]);
    // On grow tick 13 the 125 disc is one pixel off its seat: it has no copy, and the deck shows through its hole dithered.
    const off = TRIPS.load[37]!;
    expect(off.disc?.box).toEqual({ x: 15, y: 72, w: 125, h: 125 });
    show(off);
    expect(shown(spindle)).toBe(false);
    expect(root).toHaveAttribute("data-dim", "8");
    // The group, and so the copy, comes after the dither in the document: the copy is never dithered.
    const order = [...root.children].map((child) => (child as HTMLElement).dataset.layer);
    expect(order.indexOf("dither")).toBeLessThan(order.indexOf("disc"));
  });

  it("(R3-1) orders the disc's group: shadow, body, rings, sheen, label, label ring, spindle", () => {
    const { container } = playing(withCover("x"));
    const order = [...layer(container, "disc").children].map((child) => (child as HTMLElement).dataset.layer ?? "");
    const first = (prefix: string) => order.findIndex((name) => name.startsWith(prefix));
    const last = (prefix: string) => order.reduce((found, name, index) => (name.startsWith(prefix) ? index : found), -1);

    expect(Math.max(first("disc-size-shadow"), first("disc-record-shadow"), first("disc-size"), first("disc-record"))).toBeLessThan(first("disc-ring"));
    expect(last("disc-ring")).toBeLessThan(order.indexOf("disc-sheen"));
    expect(order.indexOf("disc-sheen")).toBeLessThan(order.indexOf("disc-label"));
    expect(order.indexOf("disc-label")).toBeLessThan(order.indexOf("disc-size-ring"));
    expect(order.indexOf("disc-record-ring")).toBeLessThan(order.indexOf("disc-spindle"));
    expect(order.at(-1)).toBe("disc-spindle");
  });

  const clipOf = (el: HTMLElement) => el.style.clipPath.replaceAll('"', "");
  const labelOf = (container: HTMLElement) => layer(container, "disc-label");
  const pixels = (): CoverPixels => {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < 64; i++) data.set(i % 8 < 4 ? [200, 30, 30, 255] : [30, 30, 200, 255], i * 4);
    return { data, width: 8, height: 8 };
  };
  /** Every size a trip passes through: a load goes through the twelve sheet sizes and the record, and so does a disc change. */
  const FLIGHT = [...TRIPS.load, ...TRIPS["disc change"]].filter((tick) => tick.disc !== null);

  it("(b) the label is never rasterised or downscaled: on every tick of a trip it is the svg.center-label with the same shapes as at rest, with no canvas, no img and no background image, and only its layer's size differs", async () => {
    const source = createPaletteSource(async () => pixels());
    const fake = fakeMotion();
    const state = withCover("https://i.scdn.co/image/a1");
    const { container } = render(
      <>
        <SceneView state={state} motion={fake.motion} source={source} />
        <TripOverlay motion={fake.motion} state={state} source={source} />
      </>,
    );
    await waitFor(() => expect(labelOf(container).querySelector("svg")).not.toHaveAttribute("data-archetype", "plain"));
    const rest = layer(container, "label").innerHTML;
    expect(rest).toContain("<");
    expect(labelOf(container).querySelectorAll("circle, polygon").length).toBeGreaterThan(0);

    for (const tick of FLIGHT) {
      fake.frame.trip = tick;
      fake.emit();
      const label = labelOf(container);
      const at = `size ${tick.disc!.size}`;
      expect(label.querySelectorAll("svg.center-label"), at).toHaveLength(1);
      expect(label.innerHTML, at).toBe(rest);
      expect(label.querySelectorAll("canvas, img, image, foreignObject, text"), at).toHaveLength(0);
      expect(label.getAttribute("style") ?? "", at).not.toMatch(/background|scale|zoom|transform/i);
      expect(prop(label, "--w"), at).toBe(String(labelSize(tick.disc!.size)));
    }
  });

  it("(c) the label is drawn on every tick from the first tick the disc shows to the landing, at each of the twelve sizes and at 125", () => {
    const { container, show } = playing();
    const sizes = new Set<number>();
    let ticks = 0;

    for (const tick of [...TRIPS.load, ...TRIPS.eject, ...TRIPS["disc change"]]) {
      show(tick);
      const label = labelOf(container);
      expect(shown(label), `${tick.dim} ${tick.disc?.size}`).toBe(tick.disc !== null);
      if (tick.disc === null) continue;
      ticks += 1;
      sizes.add(tick.disc.size);
      expect(label.querySelector("svg.center-label")).not.toBeNull();
    }
    expect([...sizes].sort((a, b) => a - b)).toEqual([82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123, 125]);
    expect(ticks).toBe(30 + 30 + 48);
  });

  it("the label layer is labelSize(size) square on the disc's centre, and its clip and the ring's frame agree at every size", () => {
    const { container, show } = playing();
    for (const tick of FLIGHT) {
      show(tick);
      const { size, box } = tick.disc!;
      const label = labelOf(container);
      const n = labelSize(size);
      const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((variable) => Number(prop(label, variable)));
      const at = `size ${size}`;
      expect([w, h], at).toEqual([n, n]);
      // The sizes share the parity of their label, so the two middles are the same point and there is no half pixel.
      expect([x! + n / 2, y! + n / 2], at).toEqual([box.x + size / 2, box.y + size / 2]);
      if (size === RECORD_SIZE) {
        const ring = layer(container, "disc-record-ring");
        expect(clipOf(label), at).toBe(`url(#${LABEL_CLIP_IDS[0]})`);
        expect(ring.style.backgroundImage, at).toContain(sheet("label-ring").url);
        expect(prop(ring, "--frame"), at).toBe("0");
        expect([prop(ring, "--x"), prop(ring, "--y"), prop(ring, "--w"), prop(ring, "--h")], at).toEqual([x, y, w, h].map(String));
      } else {
        const ring = layer(container, "disc-size-ring");
        expect(clipOf(label), at).toBe(`url(#${SIZE_CLIP_IDS[discSizeFrame(size)!]})`);
        expect(ring.style.backgroundImage, at).toContain(sheet("record-size").url);
        expect(prop(ring, "--frame"), at).toBe(String(ringSizeFrame(size)));
        // The ring is a frame of the record-sized cell the disc is on; its own n pixels start cellOffset(n) in, which is where the label is.
        expect([Number(prop(ring, "--x")) + cellOffset(n), Number(prop(ring, "--y")) + cellOffset(n)], at).toEqual([x, y]);
        expect([prop(ring, "--x"), prop(ring, "--y")], at).toEqual([prop(layer(container, "disc-size"), "--x"), prop(layer(container, "disc-size"), "--y")]);
      }
    }
  });

  it("(c) every clip the label uses is defined in the document beside the flip's, as the interior of its size's ring", () => {
    const fake = fakeMotion();
    const state = withCover("x");
    const { container } = render(
      <>
        <SceneView state={state} motion={fake.motion} />
        <TripOverlay motion={fake.motion} state={state} />
      </>,
    );
    const seen = new Set<string>();
    for (const tick of FLIGHT) {
      fake.frame.trip = tick;
      fake.emit();
      const id = /^url\(#(.+)\)$/.exec(clipOf(labelOf(container)))?.[1];
      expect(id).toBeTruthy();
      seen.add(id!);
      const path = container.querySelector(`clipPath[id="${id}"] path`)?.getAttribute("d");
      expect(path, `${id}`).toBe(tick.disc!.size === RECORD_SIZE ? labelClipPath(0) : sizeClipPath(tick.disc!.size));
    }
    expect(seen.size).toBe(13);
  });

  it("the label is clipped by the sleeve edge with the disc: it is in the disc's group, over the body and under the ring, so it is behind the cover on every out tick", () => {
    const { container, root, show } = playing();
    const group = layer(container, "disc");
    expect(group.contains(labelOf(container))).toBe(true);
    const order = [...group.children].map((child) => (child as HTMLElement).dataset.layer);
    for (const below of ["disc-size-shadow", "disc-size", "disc-record-shadow", "disc-record"]) {
      expect(order.indexOf(below), below).toBeLessThan(order.indexOf("disc-label"));
    }
    for (const above of ["disc-size-ring", "disc-record-ring"]) expect(order.indexOf("disc-label"), above).toBeLessThan(order.indexOf(above));

    const out = TRIPS.load.filter((tick) => tick.disc !== null && !tick.disc.above && tick.disc.size === 82);
    expect(out).toHaveLength(8);
    for (const tick of out) {
      show(tick);
      expect(shown(labelOf(container))).toBe(true);
      expect(root).not.toHaveAttribute("data-disc-above");
    }
  });

  it("(c) the label keeps the angle the platter stopped on: --angle is the platter's on every tick, the scene's own, and follows it when the platter turns", () => {
    const fake = fakeMotion();
    const state = withCover("x");
    const { container } = render(
      <>
        <SceneView state={state} motion={fake.motion} />
        <TripOverlay motion={fake.motion} state={state} />
      </>,
    );
    fake.frame.labelAngle = 135;
    for (const tick of FLIGHT) {
      fake.frame.trip = tick;
      fake.emit();
      expect(prop(labelOf(container), "--angle")).toBe("135deg");
      expect(prop(labelOf(container), "--angle")).toBe(prop(layer(container, "label"), "--angle"));
    }

    fake.frame.labelAngle = 150;
    fake.emit();
    expect(prop(labelOf(container), "--angle")).toBe("150deg");
    expect(prop(labelOf(container), "--angle")).toBe(prop(layer(container, "label"), "--angle"));
  });

  it("an overlay with no album draws no label, and keeps the label of the record that leaves: an eject's state is empty from its first frame", () => {
    const empty = render(<TripOverlay motion={fakeMotion(TRIPS.load[14]!).motion} state={idle} />);
    expect(labelOf(empty.container).querySelector("svg")).toBeNull();
    empty.unmount();

    const fake = fakeMotion();
    const leaving = withCover("x") as RecordState;
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={leaving} shown={leaving} />);
    expect(labelOf(container).querySelector("svg")).not.toBeNull();
    rerender(<TripOverlay motion={fake.motion} state={idle} shown={leaving} />);

    fake.frame.trip = TRIPS.eject[5]!;
    fake.emit();
    expect(labelOf(container).querySelector("svg")).not.toBeNull();

    // The overlay keeps no copy of its own: once the record is let go (`shown` null) nothing of it is left.
    rerender(<TripOverlay motion={fake.motion} state={idle} shown={null} />);
    expect(labelOf(container).querySelector("svg")).toBeNull();
  });

  /** The overlay on the real engine, with a clock and a frame loop turned by hand. */
  function engine(initial: TurntableViewState, source?: PaletteSource) {
    let time = 0;
    let waiting: ((now: number) => void) | null = null;
    const scheduler: Scheduler = {
      now: () => time,
      request: (callback) => {
        waiting = callback;
        return 1;
      },
      cancel: () => {
        waiting = null;
      },
    };
    const hook = renderHook(
      ({ state, reducedMotion }: { state: TurntableViewState; reducedMotion: boolean }) =>
        useMotion(state, { reducedMotion, scheduler, origin: ORIGIN }),
      { initialProps: { state: initial, reducedMotion: false } },
    );
    const view = render(<TripOverlay motion={hook.result.current} state={initial} source={source} />);
    return {
      ...view,
      ...hook,
      container: view.container,
      unmount: () => {
        view.unmount();
        hook.unmount();
      },
      root: overlay(view.container),
      /** Plays `ms` of the frame loop, one frame of 16 ms at a time. */
      advance(ms: number) {
        for (let left = ms; left > 0 && waiting !== null; left -= 16) {
          time += 16;
          const callback = waiting;
          waiting = null;
          act(() => callback(time));
        }
      },
      /** What is on the overlay now, as its attributes say. */
      marks: () => ["data-dim", "data-cover", "data-disc", "data-disc-above"].filter((name) => overlay(view.container).hasAttribute(name)),
    };
  }
  const cuedOn = (side: number) => ({
    kind: "record" as const,
    snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });

  it("(c) a trip replaced by another transition leaves nothing behind: the overlay has no dither, cover, disc or label on the first frame of the replacement", () => {
    const playingOn = (side: number): TurntableViewState => ({
      ...cuedOn(side),
      snapshot: snapshot({ phase: "playing", side, track: 0, track_ms: 1_000, side_ms: 1_000 }),
    });
    const cases: [string, TurntableViewState, TurntableViewState, TurntableViewState, string[]][] = [
      ["a load replaced by a drop", idle, cuedOn(0), playingOn(0), ["data-dim", "data-cover", "data-disc"]],
      ["a load, still out of the sleeve, replaced by an eject", idle, cuedOn(0), idle, ["data-dim", "data-cover", "data-disc"]],
      // A disc change has no dither: its cover stays on the bay and its disc is in flight.
      ["a disc change replaced by a flip", cuedOn(0), cuedOn(2), cuedOn(3), ["data-cover", "data-disc"]],
    ];
    for (const [name, first, running, replacing, drawing] of cases) {
      const world = engine(first);
      world.rerender({ state: running, reducedMotion: false });
      world.advance(1500);
      // Mid-trip the overlay has something to clear: a disc is in flight (out of the sleeve, or being changed) and the cover is drawn.
      expect(world.marks(), `${name}: mid-trip`).toEqual(expect.arrayContaining(drawing));
      expect(drawn(world.container).length, `${name}: mid-trip`).toBeGreaterThan(0);

      act(() => world.rerender({ state: replacing, reducedMotion: false }));

      expect(world.result.current.frame.trip, name).toBeNull();
      expect(world.marks(), name).toEqual([]);
      expect(drawn(world.container), name).toHaveLength(0);
      world.unmount();
    }
  });

  it("turning reduced motion on during a trip clears the overlay at once: no dither, cover or disc, and no frame loop left", () => {
    const world = engine(idle);
    world.rerender({ state: cuedOn(0), reducedMotion: false });
    world.advance(1500);
    expect(world.marks()).toEqual(expect.arrayContaining(["data-dim", "data-disc"]));

    act(() => world.rerender({ state: cuedOn(0), reducedMotion: true }));

    expect(world.marks()).toEqual([]);
    expect(drawn(world.container)).toHaveLength(0);
    expect(world.result.current.busy.get()).toBe(false);
  });
});

describe("TripOverlay carries the label of the record with the disc (R4-7)", () => {
  const pixels = (): CoverPixels => {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < 64; i++) data.set(i % 8 < 4 ? [200, 30, 30, 255] : [30, 30, 200, 255], i * 4);
    return { data, width: 8, height: 8 };
  };
  const palette = extractPalette(pixels().data, 8, 8);
  const source = createPaletteSource(async () => pixels());
  const on = (side: number): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: fourSides,
    notice: null,
  });
  const fills = (el: Element) => [...el.querySelectorAll(":scope > circle, :scope > polygon")].map((shape) => shape.getAttribute("fill"));
  const wanted = (record: 1 | 2) => labelFor(fourSides.album_id, palette, record).shapes.map((shape) => shape.fill ?? "none");
  const shown = (el: HTMLElement) => {
    for (let node: HTMLElement | null = el; node !== null && !node.classList.contains("trip"); node = node.parentElement) {
      if (HIDING.some((selector) => node!.matches(selector))) return false;
    }
    return true;
  };
  /** The labels in the disc that the style sheet shows. */
  const visible = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-layer="disc-label"] svg.center-label')].filter(shown);
  const settled = (container: HTMLElement) =>
    waitFor(() =>
      expect(container.querySelector('[data-layer="disc-label"] svg.center-label')).not.toHaveAttribute("data-archetype", "plain"),
    );

  it("a disc change draws the old record's label through the hold and up to trip tick 24 and the new record's from tick 25, on every tick of the disc in flight", async () => {
    expect(wanted(2)).not.toEqual(wanted(1));
    const fake = fakeMotion();
    const view = render(<TripOverlay motion={fake.motion} state={on(0)} source={source} />);
    await settled(view.container);

    // The state is on side C from the first tick of the hold; the overlay draws the disc only on the ticks that fly one.
    view.rerender(<TripOverlay motion={fake.motion} state={on(2)} source={source} />);
    expect(view.container.querySelectorAll('[data-layer="disc-label"] svg.center-label')).toHaveLength(2);

    // `frame.outgoing` is the engine's own: true up to trip tick 24, the tick the rings change on (`incomingAt`).
    let flying = 0;
    for (const [index, tick] of changeDiscTrip().entries()) {
      fake.frame.trip = tick;
      fake.frame.outgoing = index < 24;
      fake.emit();
      if (tick.disc === null) continue;
      flying += 1;
      expect(visible(view.container).map(fills), `tick ${index + 1}`).toEqual([wanted(index < 24 ? 1 : 2)]);
    }
    expect(flying).toBeGreaterThan(40);

    // Once the trip is over the new record's label is the one the scene draws, and the overlay's disc is away.
    fake.frame.trip = null;
    fake.frame.outgoing = false;
    fake.emit();
    expect(view.container.querySelector('[data-layer="disc-label"] svg.center-label:not(.center-label--out)')).not.toBeNull();
  });

  it("a flip changes no label, and the second record's label is the one of a side of disc 2 from its first tick", async () => {
    expect(wanted(2)).not.toEqual(wanted(1));
    const fake = fakeMotion();
    const view = render(<TripOverlay motion={fake.motion} state={on(0)} source={source} />);
    await settled(view.container);

    view.rerender(<TripOverlay motion={fake.motion} state={on(1)} source={source} />);
    for (const outgoing of [true, false]) {
      fake.frame.trip = loadTrip(ORIGIN)[20]!;
      fake.frame.outgoing = outgoing;
      fake.emit();
      expect(view.container.querySelectorAll('[data-layer="disc-label"] svg.center-label'), String(outgoing)).toHaveLength(1);
      expect(visible(view.container).map(fills), String(outgoing)).toEqual([wanted(1)]);
    }

    const other = fakeMotion(loadTrip(ORIGIN)[20]!);
    const loaded = render(<TripOverlay motion={other.motion} state={on(3)} source={source} />);
    await settled(loaded.container);
    expect(visible(loaded.container).map(fills)).toEqual([wanted(2)]);
  });
});

describe("TripOverlay carries the rings with the disc (R3-1, 5.72c)", () => {
  const TRIPS = { load: loadTrip(ORIGIN), eject: ejectTrip(ORIGIN), "disc change": changeDiscTrip() };
  const shown = (el: HTMLElement) => {
    for (let node: HTMLElement | null = el; node !== null && !node.classList.contains("trip"); node = node.parentElement) {
      if (HIDING.some((selector) => node!.matches(selector))) return false;
    }
    return true;
  };
  const prop = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);
  const layer = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`[data-layer="${name}"]`)!;
  /** A side of `count` tracks of equal length, so `count - 1` rings. */
  const withTracks = (count: number, side = 0): TurntableViewState => ({
    kind: "record",
    snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
    at: 0,
    sides: {
      ...fourSides,
      sides: fourSides.sides.map((one, index) =>
        index === side ? { ...one, tracks: Array.from({ length: count }, (_, n) => ({ title: `t${n}`, duration_ms: 200_000 })) } : one,
      ),
    },
    notice: null,
  });
  const radiiOf = (state: TurntableViewState) => {
    const record = state as Extract<TurntableViewState, { kind: "record" }>;
    return ringRadii(record.sides!.sides[record.snapshot.side!]!.tracks.map((track) => track.duration_ms));
  };
  /** The ring layers a tick draws, of the arriving set or (with `leaving`) of the leaving one: outermost first, the ones the style sheet shows. */
  const ringLayers = (container: HTMLElement, leaving = false) =>
    [...container.querySelectorAll<HTMLElement>(
      leaving ? '[data-layer="disc-ring-outgoing"], [data-layer="disc-ring-size-outgoing"]' : '[data-layer="disc-ring"], [data-layer="disc-ring-size"]',
    )].filter(shown);
  /** What a tick must draw for `radii` at `size`, as the frames of the layers: `rings` frames at 125 and `rings-size` frames below it. */
  const wanted = (radii: number[], size: number) =>
    size === RECORD_SIZE ? radii.map((r) => ringFrame(r)) : flightRings(radii, size).map((d) => ringsSizeFrame(d) as number);

  function playing(state: TurntableViewState) {
    const fake = fakeMotion();
    const view = render(<TripOverlay motion={fake.motion} state={state} />);
    const show = (tick: Trip | null, outgoing = false) => {
      fake.frame.trip = tick;
      fake.frame.outgoing = outgoing;
      fake.emit();
    };
    return { ...view, fake, show, root: overlay(view.container) };
  }

  it("draws on every tick that draws a disc, in a load, an eject and a disc change, the rings of its side for that size: 1 px lines, none touching", () => {
    const state = withTracks(18);
    const radii = radiiOf(state);
    expect(radii).toHaveLength(17);
    const { container, show } = playing(state);
    const counts = new Set<number>();

    for (const [name, trip] of Object.entries(TRIPS)) {
      for (const [index, tick] of trip.entries()) {
        show(tick);
        const at = `${name} tick ${index}`;
        const drawn = ringLayers(container);
        if (tick.disc === null) {
          expect(drawn, at).toHaveLength(0);
          continue;
        }
        const { size } = tick.disc;
        expect(drawn.map((el) => Number(prop(el, "--frame"))), at).toEqual(wanted(radii, size));
        counts.add(drawn.length);
        if (size === RECORD_SIZE) {
          for (const el of drawn) expect(el.style.backgroundImage, at).toContain(sheet("rings").url);
        } else {
          // One circle per diameter: frame = diameter - 34, and two neighbours are at least 4 apart, so one clear pixel between the lines.
          const diameters = drawn.map((el) => Number(prop(el, "--frame")) + 34);
          for (let i = 1; i < diameters.length; i++) expect(diameters[i - 1]! - diameters[i]!, at).toBeGreaterThanOrEqual(4);
          for (const el of drawn) expect(el.style.backgroundImage, at).toContain(sheet("rings-size").url);
        }
      }
    }
    // A side of 17 rings loses rings on the small discs and has all 17 on the record: more than one count was drawn.
    expect(counts.has(17)).toBe(true);
    expect(counts.has(11)).toBe(true);
    expect(Math.min(...counts)).toBe(11);
  });

  it("draws the rings on every size, not only at 125: a side of three rings has three on each of the twelve sizes and the record", () => {
    const state = withTracks(4);
    const { container, show } = playing(state);
    const seen = new Map<number, number>();
    for (const tick of TRIPS.load) {
      show(tick);
      if (tick.disc !== null) seen.set(tick.disc.size, ringLayers(container).length);
    }
    expect([...seen.keys()]).toEqual([82, 84, 87, 91, 95, 99, 104, 108, 112, 116, 120, 123, 125]);
    expect([...seen.values()]).toEqual(Array(13).fill(3));
  });

  it("never scales a sheet: below 125 a ring is a record-sized frame of rings-size on the disc's cell, at 125 a frame of rings on the disc's box", () => {
    const { container, show } = playing(withTracks(5));
    for (const tick of TRIPS.load) {
      show(tick);
      if (tick.disc === null) continue;
      const { size, box } = tick.disc;
      const origin = size === RECORD_SIZE ? [box.x, box.y] : [box.x - cellOffset(size), box.y - cellOffset(size)];
      const drawn = ringLayers(container);
      expect(drawn, `size ${size}`).toHaveLength(4);
      for (const el of drawn) {
        expect([prop(el, "--x"), prop(el, "--y"), prop(el, "--w"), prop(el, "--h")], `size ${size}`).toEqual([...origin, 125, 125].map(String));
        expect(el.getAttribute("style") ?? "", `size ${size}`).not.toMatch(/scale|zoom|transform/i);
      }
      // The sheet that is not this size's is not drawn at all.
      const other = size === RECORD_SIZE ? '[data-layer="disc-ring-size"]' : '[data-layer="disc-ring"]';
      expect([...container.querySelectorAll<HTMLElement>(other)].filter(shown), `size ${size}`).toHaveLength(0);
    }
  });

  it("puts the rings in the disc's group, over the body and under the label and its ring: the sleeve's edge cuts them with the disc", () => {
    const { container, root, show } = playing(withTracks(5));
    const group = layer(container, "disc");
    const order = [...group.children].map((child) => (child as HTMLElement).dataset.layer);
    const rings = order.flatMap((name, i) => (name?.startsWith("disc-ring") ? [i] : []));
    // The arriving set (the rings and the rings-size layers of a side of five tracks): four of each, and nothing leaves.
    expect(rings).toHaveLength(8);
    for (const below of ["disc-size-shadow", "disc-size", "disc-record-shadow", "disc-record"]) {
      expect(order.indexOf(below), below).toBeLessThan(Math.min(...rings));
    }
    for (const above of ["disc-label", "disc-size-ring", "disc-record-ring"]) {
      expect(Math.max(...rings), above).toBeLessThan(order.indexOf(above));
    }
    // While the disc comes out of the sleeve (behind the cover) its rings are drawn, and in the group the cover's z order cuts them.
    const out = TRIPS.load.filter((tick) => tick.disc !== null && !tick.disc.above);
    expect(out).toHaveLength(8);
    for (const tick of out) {
      show(tick);
      expect(ringLayers(container), `out at ${tick.disc!.box.x}`).toHaveLength(4);
      expect(root).not.toHaveAttribute("data-disc-above");
    }
  });

  it("(R3-1) the leaving side's rings stay up to change tick 24 and the arriving side's start at tick 25, and the leaving disc keeps its own side's rings after the state has already changed", () => {
    const [stateA, stateC] = [withTracks(2, 0), withTracks(4, 2)];
    const [radiiA, radiiC] = [radiiOf(stateA), radiiOf(stateC)];
    expect([radiiA.length, radiiC.length]).toEqual([1, 3]);
    const fake = fakeMotion();
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={stateA} />);
    // The state changes to side C at once, as the engine's own does; the overlay keeps both sets.
    rerender(<TripOverlay motion={fake.motion} state={stateC} />);

    const steps = sequenceFor("changeDisc", armTuple("playing", 0.5), armTuple("playing", 0));
    const lift = steps.findIndex((step) => step.trip !== null);
    const incoming = incomingAt("changeDisc", steps);
    expect(incoming - lift).toBe(24);
    const seen: { tick: number; leaving: number[]; arriving: number[] }[] = [];
    steps.forEach((step, index) => {
      if (step.trip === null || step.trip.disc === null) return;
      fake.frame.trip = step.trip;
      fake.frame.outgoing = index < incoming;
      fake.emit();
      seen.push({
        tick: index - lift + 1,
        leaving: ringLayers(container, true).map((el) => Number(prop(el, "--frame"))),
        arriving: ringLayers(container).map((el) => Number(prop(el, "--frame"))),
      });
    });

    expect(seen).toHaveLength(48);
    for (const { tick, leaving, arriving } of seen) {
      const size = steps[lift + tick - 1]!.trip!.disc!.size;
      if (tick <= 24) {
        expect(leaving, `change tick ${tick}`).toEqual(wanted(radiiA, size));
        expect(arriving, `change tick ${tick}`).toEqual([]);
      } else {
        expect(arriving, `change tick ${tick}`).toEqual(wanted(radiiC, size));
        expect(leaving, `change tick ${tick}`).toEqual([]);
      }
    }
    // The two sides differ, so a shortcut that drew the new side's rings on the leaving disc would show.
    expect(wanted(radiiA, 125)).not.toEqual(wanted(radiiC, 125));
    expect(seen[0]!.leaving).toHaveLength(1);
    expect(seen[24]!.arriving).toHaveLength(3);
  });

  it("an eject carries the rings of the record that leaves, though the state is empty from its first frame", () => {
    const state = withTracks(5);
    const fake = fakeMotion();
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={state} />);
    rerender(<TripOverlay motion={fake.motion} state={idle} shown={state as RecordState} />);
    for (const tick of TRIPS.eject) {
      fake.frame.trip = tick;
      fake.emit();
      if (tick.disc === null) continue;
      expect(ringLayers(container).map((el) => Number(prop(el, "--frame"))), `size ${tick.disc.size}`).toEqual(wanted(radiiOf(state), tick.disc.size));
    }
  });

  it("with the sides unknown when the wait ends the disc flies without rings, and they appear when the data arrives", () => {
    const unknown: TurntableViewState = { ...(withTracks(4) as Extract<TurntableViewState, { kind: "record" }>), sides: null };
    const known = withTracks(4);
    const fake = fakeMotion(TRIPS.load[30]!);
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={unknown} />);
    fake.emit();
    const size = TRIPS.load[30]!.disc!.size;
    expect(size).toBeLessThan(RECORD_SIZE);
    expect(ringLayers(container)).toHaveLength(0);
    expect(overlay(container)).toHaveAttribute("data-disc", String(size));

    // The data arrives mid-trip: the rings are there on that very render, with the frames of the tick that is showing.
    rerender(<TripOverlay motion={fake.motion} state={known} />);
    expect(ringLayers(container).map((el) => Number(prop(el, "--frame")))).toEqual(wanted(radiiOf(known), size));
    expect(ringLayers(container)).toHaveLength(3);
  });

  it("draws nothing of the rings when no disc is in flight, and writes the set that shows only: the other keeps no stale frame", () => {
    const { container, show, root } = playing(withTracks(4));
    show(TRIPS.load[0]!);
    expect(ringLayers(container)).toHaveLength(0);
    show(TRIPS.load[20]!);
    expect(ringLayers(container)).toHaveLength(3);
    expect(root).not.toHaveAttribute("data-outgoing");
    show(TRIPS.load[20]!, true);
    expect(root).toHaveAttribute("data-outgoing");
    // No leaving set exists while the side has not changed: nothing draws under data-outgoing.
    expect(ringLayers(container)).toHaveLength(0);
    expect(ringLayers(container, true)).toHaveLength(0);
  });
});

describe("TripOverlay's moving cover is the album's own cover from the first tick (R3-5)", () => {
  const SHELF = "https://i.scdn.co/image/from-the-shelf";
  const SIDES = "https://i.scdn.co/image/from-the-sides";
  const noSides = (): TurntableViewState => ({ ...(withCover(SIDES) as RecordState), sides: null });
  const coverSrc = (container: HTMLElement) => container.querySelector('[data-layer="cover"] img')?.getAttribute("src") ?? null;

  it("with the sides unknown on tick 1 the moving cover is the shelf's cover of the album, not an empty box", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[0]!);
    const { container } = render(<TripOverlay motion={fake.motion} state={noSides()} coverOf={(id) => (id === "a1" ? SHELF : null)} />);

    expect(coverSrc(container)).toBe(SHELF);
  });

  it("uses the sides' cover when they are there, and the shelf's only as the fallback: sides?.image_url ?? coverOf(id)", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[0]!);
    const { container } = render(<TripOverlay motion={fake.motion} state={withCover(SIDES)} coverOf={() => SHELF} />);

    expect(coverSrc(container)).toBe(SIDES);
  });

  it("keeps its first url for the whole trip: the sides arriving with another url change nothing", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[0]!);
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={noSides()} coverOf={() => SHELF} />);
    expect(coverSrc(container)).toBe(SHELF);

    for (const tick of loadTrip(ORIGIN).slice(0, 12)) {
      fake.frame.trip = tick;
      fake.emit();
    }
    rerender(<TripOverlay motion={fake.motion} state={withCover(SIDES)} coverOf={() => SHELF} />);

    expect(coverSrc(container)).toBe(SHELF);
  });

  it("with nothing known at first it takes the url that arrives, and a new album takes its own", () => {
    const fake = fakeMotion(loadTrip(ORIGIN)[0]!);
    const { container, rerender } = render(<TripOverlay motion={fake.motion} state={noSides()} coverOf={() => null} />);
    expect(coverSrc(container)).toBeNull();

    rerender(<TripOverlay motion={fake.motion} state={withCover(SIDES)} coverOf={() => null} />);
    expect(coverSrc(container)).toBe(SIDES);

    const other = { ...(withCover("https://i.scdn.co/image/other") as RecordState), snapshot: snapshot({ album_id: "z9" }) };
    rerender(<TripOverlay motion={fake.motion} state={other} coverOf={() => null} />);
    expect(coverSrc(container)).toBe("https://i.scdn.co/image/other");
  });
});
