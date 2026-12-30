import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { useState } from "react";

import type { PaletteSource } from "../label/coverPalette";
import type { LineLevel } from "../motion/sleeveSteps";
import type { Trip } from "../motion/trip";
import { FRAME_MS } from "../motion/transitions";
import type { Motion } from "../motion/useMotion";
import { fourSides, snapshot, twoSides } from "../testFixtures";
import { TurntableContainer } from "../TurntableContainer";
import { createTurntableStore, type TurntableApi } from "../turntableStore";
import { TurntableView } from "../TurntableView";
import type { AlbumSidesView, TurntableSnapshot } from "../turntableState";
import { DIM_TOP, sleeveMaskHalf, sleeveMaskHeld, sleeveMaskWhole } from "./dimMask";
import { ART_SIZE } from "./layout";
import { SleeveLines } from "./SleeveLines";

const lines = (container: HTMLElement) => container.querySelector<HTMLElement>(".sleeve-lines")!;

/** The engine's frame and its listeners, written by hand. */
function trip() {
  const listeners = new Set<() => void>();
  const frame = { trip: null } as unknown as Motion["frame"];
  const motion: Pick<Motion, "frame" | "subscribe"> = {
    frame,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    motion,
    listeners,
    /** One tick of a trip at this dim level, or none of a trip. */
    tick(dim: number | null) {
      frame.trip = dim === null ? null : ({ dim } as Trip);
      listeners.forEach((listener) => listener());
    },
  };
}
const still = trip().motion;

describe("SleeveLines", () => {
  it("says the level it draws, and nothing with the sleeve in the bay", () => {
    const { container, rerender } = render(<SleeveLines motion={still} level="none" />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<SleeveLines motion={still} level="half" />);
    expect(lines(container)).toHaveAttribute("data-level", "half");

    rerender(<SleeveLines motion={still} level="whole" />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    rerender(<SleeveLines motion={still} level="none" />);
    expect(lines(container)).not.toHaveAttribute("data-level");
  });

  it("holds the mask of each level and the box it is stretched over", () => {
    const { container } = render(<SleeveLines motion={still} level="whole" />);
    const { style } = lines(container);

    expect(style.getPropertyValue("--lines-half")).toBe(`url("${sleeveMaskHalf()}")`);
    expect(style.getPropertyValue("--lines-whole")).toBe(`url("${sleeveMaskWhole()}")`);
    expect(style.getPropertyValue("--lines-held")).toBe(`url("${sleeveMaskHeld()}")`);
    expect(style.getPropertyValue("--art-w")).toBe(String(ART_SIZE.width));
    expect(style.getPropertyValue("--art-h")).toBe(String(ART_SIZE.height));
    expect(style.getPropertyValue("--dither-top")).toBe(String(DIM_TOP));
  });

  it("is hidden from assistive technology and announces nothing", () => {
    const { container } = render(<SleeveLines motion={still} level="whole" />);

    expect(lines(container)).toHaveAttribute("aria-hidden", "true");
    expect(lines(container)).toBeEmptyDOMElement();
    expect(lines(container)).not.toHaveAttribute("aria-live");
    expect(lines(container)).not.toHaveAttribute("role");
  });

  it("is not drawn while Settings is open, and is back on close", () => {
    const { container, rerender } = render(<SleeveLines motion={still} level="whole" settingsOpen />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<SleeveLines motion={still} level="whole" settingsOpen={false} />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");
  });
});

describe("the hand-over to a trip's lines", () => {
  afterEach(cleanup);

  it("stays held until the trip's lines are whole, goes in that draw and stays off", () => {
    const engine = trip();
    const { container } = render(<SleeveLines motion={engine.motion} level="held" />);
    const level = () => lines(container).getAttribute("data-level");
    expect(level()).toBe("held");

    engine.tick(0);
    expect(level()).toBe("held");
    engine.tick(1);
    expect(level()).toBe("held");
    engine.tick(3);
    expect(level()).toBeNull();
    // The end of the trip brings its level down again: the lines do not come back.
    engine.tick(1);
    expect(level()).toBeNull();
    engine.tick(null);
    expect(level()).toBeNull();
  });

  it("stays off when Settings closes during the trip, and when the trip got there under Settings", () => {
    const engine = trip();
    const view = (settingsOpen: boolean) => (
      <SleeveLines motion={engine.motion} level="held" settingsOpen={settingsOpen} />
    );
    const { container, rerender } = render(view(true));

    engine.tick(5);
    engine.tick(1);
    rerender(view(false));

    expect(lines(container)).not.toHaveAttribute("data-level");
  });

  it("is ready for the next time once the level has left held", () => {
    const engine = trip();
    const { container, rerender } = render(<SleeveLines motion={engine.motion} level="held" />);
    engine.tick(8);
    engine.tick(null);

    rerender(<SleeveLines motion={engine.motion} level="none" />);
    rerender(<SleeveLines motion={engine.motion} level="held" />);

    expect(lines(container)).toHaveAttribute("data-level", "held");
  });

  it("hands over only from held: the level of a sleeve step is drawn whatever the frame says", () => {
    const engine = trip();
    const { container } = render(<SleeveLines motion={engine.motion} level="whole" />);

    engine.tick(8);

    expect(lines(container)).toHaveAttribute("data-level", "whole");
  });

  it("stops listening to the engine when it is unmounted", () => {
    const engine = trip();
    const { unmount } = render(<SleeveLines motion={engine.motion} level="held" />);
    expect(engine.listeners.size).toBe(1);

    unmount();

    expect(engine.listeners.size).toBe(0);
  });
});

const PALETTE = { colors: ["#303d2b", "#ccd4c8", "#948a6c"], monochrome: false, families: 1 };
const source: PaletteSource = { palette: () => Promise.resolve(PALETTE), peek: () => PALETTE };

const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const needleUp = snapshot({ phase: "needle_up" });
const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });

function stubMotion(reduced: boolean) {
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

/** The browser's frame loop and clock by hand, for the sleeve's loop and the engine's at once. */
function frames() {
  let time = 0;
  let id = 0;
  const queued = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    queued.set((id += 1), callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((handle) => void queued.delete(handle));
  return {
    get running() {
      return queued.size > 0;
    },
    step() {
      // A hair over one tick, so that a tick boundary never falls just short of itself in floating point.
      time += FRAME_MS + 0.001;
      const due = [...queued.values()];
      queued.clear();
      act(() => due.forEach((callback) => callback(time)));
    },
  };
}

interface Answer {
  resolve: (snapshot: TurntableSnapshot) => void;
  reject: (error: unknown) => void;
}

const flush = () => act(async () => void (await Promise.resolve()));

/**
 * The turntable with a record landed on it, its eject answered by hand, and the timers faked from then on: the limit of
 * the hold is the only one that matters here.
 */
async function deck({ record = cued, album = twoSides, reduced = false }: {
  record?: TurntableSnapshot;
  album?: AlbumSidesView;
  reduced?: boolean;
} = {}) {
  stubMotion(reduced);
  const clock = frames();
  mockIPC(() => undefined, { shouldMockEvents: true });
  const ejects: Answer[] = [];
  const api: TurntableApi = {
    state: () => Promise.resolve(record),
    load: () => Promise.resolve(record),
    dropNeedle: () => Promise.resolve(record),
    chooseSide: vi.fn((side: number) => Promise.resolve({ ...record, side })),
    chooseTrack: () => Promise.resolve(record),
    liftNeedle: () => Promise.resolve(record),
    flip: () => Promise.resolve(record),
    eject: () => new Promise((resolve, reject) => ejects.push({ resolve, reject })),
    sides: () => Promise.resolve(album),
  };
  const store = createTurntableStore(api);
  const view = (settingsOpen: boolean) => (
    <TurntableContainer
      store={store}
      recordData={{ source, loadImage: () => Promise.resolve() }}
      settingsOpen={settingsOpen}
    />
  );
  const { container, rerender } = render(view(false));
  const run = () => {
    for (let turn = 0; turn < 100 && clock.running; turn++) clock.step();
  };
  for (let turn = 0; turn < 5; turn++) await flush();
  run();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  const button = (name: string) => screen.getByRole("button", { name });
  const level = () => lines(container).getAttribute("data-level");
  const dim = () => Number(container.querySelector(".trip")!.getAttribute("data-dim") ?? 0);
  const open = () => fireEvent.click(button("Open the back of the sleeve"));
  const close = () => fireEvent.click(button("Close"));
  const putBack = () => fireEvent.click(button("Put back in the sleeve"));
  const inBay = () => container.querySelector(".sleeve-flap") === null && screen.queryByRole("dialog") === null;
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  return {
    container,
    clock,
    store,
    api,
    ejects,
    run,
    level,
    dim,
    open,
    close,
    putBack,
    inBay,
    wait,
    settings: (open_: boolean) => rerender(view(open_)),
    receive: (next: TurntableSnapshot) => act(() => store.receive(next)),
    /** Put back pressed while the sleeve returns, and the sleeve in the bay: the eject has been called. */
    async sent() {
      open();
      run();
      close();
      clock.step();
      putBack();
      run();
      await flush();
      expect(ejects).toHaveLength(1);
      expect(level()).toBe("held");
    },
    /** The eject's answer, as the backend gives it. */
    async answer(next: TurntableSnapshot = idle) {
      await act(async () => ejects[0]!.resolve(next));
    },
    async refuse(error: unknown) {
      await act(async () => ejects[0]!.reject(error));
    },
    /** Every frame until the loop stops, with what the trip and the lines draw on it. */
    watch() {
      const seen = [{ dim: dim(), level: level() }];
      for (let turn = 0; turn < 100 && clock.running; turn++) {
        clock.step();
        seen.push({ dim: dim(), level: level() });
      }
      return seen;
    },
  };
}

/** On every frame: the lines behind the sleeve back until the trip's are whole (level 3), and never after that. */
function expectHandOver(seen: { dim: number; level: string | null }[]) {
  const at = seen.findIndex((frame) => frame.dim >= 3);
  expect(at).toBeGreaterThan(0);
  expect(seen.slice(0, at).map((frame) => frame.level)).toEqual(Array(at).fill("held"));
  expect(seen.slice(at).map((frame) => frame.level)).toEqual(Array(seen.length - at).fill(null));
  // The trip brings its level down again before it ends: the case the lines must not come back in.
  expect(seen.slice(at).some((frame) => frame.dim === 1)).toBe(true);
}

afterEach(() => {
  cleanup();
  clearMocks();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

/** The view and its lines with no record kept for the deck: the eject of a record that never landed has no trip. */
function Unlanded({ gone }: { gone: boolean }) {
  const [level, setLevel] = useState<LineLevel>("none");
  return (
    <>
      <SleeveLines motion={still} level={level} />
      <TurntableView
        state={
          gone
            ? { kind: "idle", notice: null }
            : { kind: "record", snapshot: cued, at: 0, sides: twoSides, notice: null }
        }
        shown={gone ? null : undefined}
        now={0}
        onDrop={vi.fn()}
        onChooseSide={vi.fn()}
        onChooseTrack={vi.fn()}
        onLift={vi.fn()}
        onFlip={vi.fn()}
        onEject={vi.fn()}
        onSleeveLines={setLevel}
      />
    </>
  );
}

// "Every ending" of the design (decision 5). Never weaken this table: it is the guarantee that the deck is never left
// lined with no sleeve out and no trip running.
describe("every ending leaves no lines on the deck", () => {
  const settled: [string, (d: Awaited<ReturnType<typeof deck>>) => Promise<void>][] = [
    ["the eject fails", (d) => d.refuse({ code: "UNEXPECTED", message: "No." })],
    ["the eject is refused", (d) => d.refuse({ code: "NOT_ALLOWED", message: "No." })],
  ];

  it("the eject runs: they go at the trip's level 3", async () => {
    const d = await deck();
    await d.sent();

    await d.answer();
    expectHandOver(d.watch());
    await d.wait(5_000);

    expect(d.level()).toBeNull();
  });

  it.each(settled)("%s: they go 250 ms after the answer", async (_, end) => {
    const d = await deck();
    await d.sent();

    await end(d);
    await d.wait(249);
    expect(d.level()).toBe("held");
    await d.wait(1);

    expect(d.level()).toBeNull();
  });

  it("the eject is dropped, another command running: they go 250 ms after the answer", async () => {
    const d = await deck();
    d.api.chooseTrack = () => new Promise(() => undefined);
    void d.store.chooseTrack(1);
    d.open();
    d.run();
    d.close();
    d.clock.step();
    d.putBack();
    d.run();
    await flush();
    expect(d.ejects).toHaveLength(0);
    expect(d.level()).toBe("held");

    await d.wait(249);
    expect(d.level()).toBe("held");
    await d.wait(1);

    expect(d.level()).toBeNull();
  });

  it("the eject never answers: they go 1.5 s after the call, and a late eject draws its own trip alone", async () => {
    const d = await deck();
    await d.sent();

    await d.wait(1_499);
    expect(d.level()).toBe("held");
    await d.wait(1);
    expect(d.level()).toBeNull();

    await d.answer();
    const seen = d.watch();
    expect(seen.some((frame) => frame.dim >= 3)).toBe(true);
    expect(seen.map((frame) => frame.level)).toEqual(Array(seen.length).fill(null));
  });

  it("the request is taken back: no eject, and the step rule, also on the next close", async () => {
    const d = await deck();
    d.open();
    d.run();
    d.close();
    d.clock.step();
    d.putBack();

    d.open();
    d.run();
    expect(d.level()).toBe("whole");
    d.close();
    d.run();
    await flush();

    expect(d.ejects).toHaveLength(0);
    expect(d.level()).toBeNull();
  });

  it.each([
    ["at rest", null],
    ["moving", 3],
    ["on the last step back", 7],
  ])("the record goes on its own, the sleeve %s: the sleeve at once, the lines at the trip's level 3", async (_, back) => {
    const d = await deck();
    d.open();
    d.run();
    if (back !== null) {
      d.close();
      for (let turn = 0; turn < back; turn++) d.clock.step();
      expect(d.level()).toBe(back === 7 ? "half" : "whole");
    }

    d.receive(idle);
    expect(d.inBay()).toBe(true);
    expectHandOver(d.watch());

    expect(d.ejects).toHaveLength(0);
    expect(d.level()).toBeNull();
  });

  it("the record goes while Put back waits: no eject of ours, the lines at the trip's level 3", async () => {
    const d = await deck();
    d.open();
    d.run();
    d.close();
    d.clock.step();
    d.putBack();

    d.receive(idle);
    expectHandOver(d.watch());

    expect(d.ejects).toHaveLength(0);
  });

  it("reduced motion: they go with the sleeve", async () => {
    const d = await deck({ reduced: true });
    d.open();
    expect(d.level()).toBe("whole");

    d.receive(idle);

    expect(d.inBay()).toBe(true);
    expect(d.level()).toBeNull();
  });

  it("reduced motion, Put back pressed: they go with the record", async () => {
    const d = await deck({ reduced: true });
    d.open();
    d.close();
    expect(d.level()).toBeNull();
    d.putBack();
    await d.answer();

    expect(d.level()).toBeNull();
  });

  it("a record that never landed, with no trip: they go with the sleeve", () => {
    stubMotion(false);
    const clock = frames();
    const { container, rerender } = render(<Unlanded gone={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Open the back of the sleeve" }));
    for (let turn = 0; turn < 30 && clock.running; turn++) clock.step();
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    rerender(<Unlanded gone />);

    expect(lines(container)).not.toHaveAttribute("data-level");
  });

  it("another record is put on during the trip: they go at once", async () => {
    const d = await deck();
    await d.sent();
    await d.answer();
    expect(d.level()).toBe("held");

    d.receive({ ...cued, album_id: "a2" });

    expect(d.level()).toBeNull();
    d.run();
    expect(d.level()).toBeNull();
  });
});

describe("the lines stay until the trip's are whole", () => {
  it.each([
    ["needle up", needleUp],
    ["cued", cued],
  ])("on every frame from the press to the trip's level 3, %s", async (_, record) => {
    for (const back of [1, 4, 7]) {
      const d = await deck({ record });
      d.open();
      d.run();
      d.close();
      for (let turn = 0; turn < back; turn++) d.clock.step();
      d.putBack();

      const before = [d.level()];
      while (!d.inBay()) {
        d.clock.step();
        before.push(d.level());
      }
      // Whole on every step of the way back, step 0 included, and held (the bay clear) with the cover in the bay.
      expect(before).toEqual([...Array(before.length - 1).fill("whole"), "held"]);
      expect(before).toHaveLength(9 - back);
      await flush();
      expect(d.ejects).toHaveLength(1);
      d.clock.step();
      d.clock.step();
      expect(d.level()).toBe("held");

      await d.answer();
      expectHandOver(d.watch());

      cleanup();
      clearMocks();
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("do not come back when Settings closes during the trip", async () => {
    const d = await deck();
    await d.sent();
    d.settings(true);
    expect(d.level()).toBeNull();
    await d.answer();
    for (let turn = 0; turn < 100 && d.dim() < 3; turn++) d.clock.step();
    for (let turn = 0; turn < 3; turn++) d.clock.step();

    d.settings(false);

    expect(d.level()).toBeNull();
    d.run();
    expect(d.level()).toBeNull();
  });

  it("are there again when Settings closes before the trip is whole", async () => {
    const d = await deck();
    await d.sent();

    d.settings(true);
    d.settings(false);

    expect(d.level()).toBe("held");
  });

  it.each([
    ["cued", cued],
    ["with the needle up, the arm going back first", needleUp],
  ])("stay whole from the choice of a side of another disc until its trip has them, %s", async (_, record) => {
    const d = await deck({ album: fourSides, record });
    d.open();
    d.run();
    fireEvent.click(screen.getByRole("button", { name: /Side C/ }));
    if (record === needleUp) fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await flush();

    const seen: (string | null)[] = [d.level()];
    while (!d.inBay()) {
      d.clock.step();
      seen.push(d.level());
    }
    // No interlaced step and no bare one: whole to the last step of the sleeve, then with the bay clear.
    expect(seen).toEqual([...Array(8).fill("whole"), "held"]);
    const change = d.watch();
    expectHandOver(change);
    // On every frame until the new record is on its seat the background is lined, by one or the other.
    const landed = change.map((frame) => frame.dim).lastIndexOf(8);
    for (const [index, frame] of change.slice(0, landed + 1).entries()) {
      expect(frame.level === "held" || frame.dim >= 3, `frame ${index}`).toBe(true);
    }
    expect(change.at(-1)).toEqual({ dim: 0, level: null });
    await d.wait(5_000);
    expect(d.level()).toBeNull();

    // And the next time the sleeve comes out its lines are there again.
    d.open();
    d.run();
    expect(d.level()).toBe("whole");
  });

  it("go with the sleeve when the choice of another disc is refused", async () => {
    const d = await deck({ album: fourSides });
    d.api.chooseSide = () => Promise.reject({ code: "NOT_ALLOWED", message: "No." });
    d.open();
    d.run();
    fireEvent.click(screen.getByRole("button", { name: /Side C/ }));
    await flush();
    d.run();
    expect(d.inBay()).toBe(true);

    expect(d.level()).toBeNull();
    expect(d.dim()).toBe(0);
  });

  it("do not wait for a disc change that has no trip, under reduced motion", async () => {
    const d = await deck({ album: fourSides, reduced: true });
    d.open();
    expect(d.level()).toBe("whole");

    fireEvent.click(screen.getByRole("button", { name: /Side C/ }));
    await flush();

    expect(d.level()).toBeNull();
    expect(d.dim()).toBe(0);
  });

  it("go when another change takes the place of the disc change", async () => {
    const d = await deck({ album: fourSides });
    d.open();
    d.run();
    fireEvent.click(screen.getByRole("button", { name: /Side C/ }));
    await flush();
    while (!d.inBay()) d.clock.step();
    expect(d.level()).toBe("held");

    d.receive({ ...cued, side: 3 });
    d.run();

    expect(d.level()).toBeNull();
    expect(d.dim()).toBe(0);
  });

  it("come with the trip alone when the disc is changed with no sleeve out", async () => {
    const d = await deck({ album: fourSides });

    d.receive({ ...cued, side: 2 });
    const seen = d.watch();

    expect(seen.map((frame) => frame.level)).toEqual(Array(seen.length).fill(null));
    expect(seen.filter((frame) => frame.dim === 8)).toHaveLength(48);
    expect(seen.at(-1)!.dim).toBe(0);
  });

  it("follow the step rule before and during a flip", async () => {
    const [album, key] = [twoSides, "Side B"];
    const d = await deck({ album });
    d.open();
    d.run();

    fireEvent.click(screen.getByRole("button", { name: new RegExp(key) }));
    const seen: (string | null)[] = [d.level()];
    while (!d.inBay()) {
      d.clock.step();
      seen.push(d.level());
    }
    expect(seen).toEqual([...Array(7).fill("whole"), "half", null]);
    await flush();
    const change = d.watch();

    expect(d.api.chooseSide).toHaveBeenCalledTimes(1);
    expect(change.length).toBeGreaterThan(1);
    expect(change.map((frame) => frame.level)).toEqual(Array(change.length).fill(null));
  });
});

describe("the lines in the turntable", () => {
  beforeEach(() => {
    // Reduced motion: the sleeve is at rest the moment it opens.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    const current = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        return command === "album_sides" ? twoSides : current;
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, "matchMedia");
    clearMocks();
  });

  const bay = () => screen.findByRole("button", { name: "Open the back of the sleeve" });
  const follows = (before: Element, after: Element) =>
    (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("lie after the scene and before the deck's text and keys, the sleeve, the panels and the trip", async () => {
    const user = userEvent.setup();
    const { container } = render(<TurntableContainer />);
    await user.click(await bay());

    const layer = lines(container);
    const at = (selector: string) => {
      const found = container.querySelector(selector);
      expect(found, selector).not.toBeNull();
      return found!;
    };
    for (const under of [".scene", ".scene__over"]) expect(follows(at(under), layer), under).toBe(true);
    for (const over of [".turntable", ".drop-lift", ".display", ".plate", ".turntable__fader", ".sleeve-back", ".panel-stage", ".trip"]) {
      expect(follows(layer, at(over)), over).toBe(true);
    }
  });

  it("come with the sleeve, hide under Settings, come back on close and go with the sleeve", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<TurntableContainer />);
    const open = await bay();
    expect(lines(container)).not.toHaveAttribute("data-level");

    await user.click(open);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    rerender(<TurntableContainer settingsOpen />);
    expect(lines(container)).not.toHaveAttribute("data-level");

    rerender(<TurntableContainer settingsOpen={false} />);
    expect(lines(container)).toHaveAttribute("data-level", "whole");

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(lines(container)).not.toHaveAttribute("data-level");
  });
});
