import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

import { crateCoverRect } from "../shelf/crateLayout";
import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import { textMetrics, type Face } from "../window/textMetrics";
import type { PaletteSource } from "./label/coverPalette";
import { ringFrame, ringRadii } from "./motion/rings";
import { FRAME_MS } from "./motion/transitions";
import { bayCover } from "./scene/layout";
import { fourSides, snapshot, twoSides } from "./testFixtures";
import { shelfApi, turntableApi } from "../../ipc/client";
import { TurntableContainer } from "./TurntableContainer";
import { createTurntableStore } from "./turntableStore";

// G3 F7: a load starts only when its data (the rings from the sides, the label
// colours, the cover) is ready, so nothing pops in while the record slides.

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });
const PALETTE = { colors: ["#303d2b", "#ccd4c8", "#948a6c"], monochrome: false, families: 1 };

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
      // A hair over one tick, so that a tick boundary never falls just short of itself in floating point.
      time += FRAME_MS + 0.001;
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
    await waitFor(() => expect(scene()).toHaveAttribute("data-away"));

    await act(() => emit("turntable://state", cued));
    // the sides arrive, but the label colours and the cover have not
    await waitFor(() => expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2));
    clock.step();
    clock.step();
    expect(scene()).toHaveAttribute("data-away");
    expect(container.querySelector('[data-layer="bay"] img')).not.toBeNull();

    await data.release();

    // The trip runs (47 ticks) with the record out of the platter; the first frame that draws it seated has
    // everything it needs, so nothing pops in on the landing.
    await waitFor(() => expect(clock.running).toBe(true));
    clock.step();
    expect(scene()).toHaveAttribute("data-away");
    for (let turn = 0; turn < 60 && scene().hasAttribute("data-away"); turn++) clock.step();
    expect(scene()).not.toHaveAttribute("data-away");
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
    await waitFor(() => expect(container.querySelector(".scene")).toHaveAttribute("data-away"));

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
    expect(levels.slice(0, 6)).toEqual(["1", "3", "4", "5", "7", "8"]);
    expect(levels.at(-1)).toBe("1");
    // 47 ticks, the last of them at level 0 (no dither): 46 are dithered.
    expect(levels.length).toBeGreaterThanOrEqual(46);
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
    await waitFor(() => expect(scene).toHaveAttribute("data-away"));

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
    // The cover is in the overlay on all 47 ticks, the dim-out ones included (R3-3: the bay's own, drawn above the dither), and in the bay from the resting frame.
    expect(drawn).toBe(47);
    // ...and the resting frame, the one tick after the last, is the bay's alone.
    expect(shown).toBe(1);
    expect(overlay).not.toHaveAttribute("data-cover");
    expect(container.querySelector('[data-layer="bay"] img')).toHaveAttribute("src", twoSides.image_url);
  });
});

describe("the wiring of the trips: the scene end to end (R2-D2, R2-D3, 5.69o)", () => {
  const cuedOn = (side: number) => snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null });
  /** Side C of a double LP has four tracks (three rings), side A two (one): the two sets of rings cannot be mistaken. */
  const double = {
    ...fourSides,
    sides: fourSides.sides.map((side, index) =>
      index === 2 ? { ...side, tracks: [1, 2, 3, 4].map((n) => ({ title: `t${n}`, duration_ms: 150_000 })) } : side,
    ),
  };
  const ready = {
    source: { palette: () => Promise.resolve(PALETTE), peek: () => PALETTE } satisfies PaletteSource,
    loadImage: () => Promise.resolve(),
  };

  function setUp(first: ReturnType<typeof snapshot>, album = twoSides, wrap = (node: React.ReactElement) => node) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    const commands: string[] = [];
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        commands.push(command);
        return command === "album_sides" ? album : first;
      },
      { shouldMockEvents: true },
    );
    const view = render(wrap(<TurntableContainer recordData={ready} />));
    const scene = view.container.querySelector<HTMLElement>(".scene")!;
    const overlay = view.container.querySelector<HTMLElement>(".trip")!;
    return { ...view, clock, scene, overlay, commands };
  }

  /** The frames of a sequence, one per tick, until the frame loop stops: what the scene and the overlay say on each. */
  async function play(world: ReturnType<typeof setUp>, limit = 90) {
    const { container, scene, overlay, clock } = world;
    const ticks: {
      dim: string | null;
      away: boolean;
      tripAway: boolean;
      disc: string | null;
      cover: { x: number; y: number; w: number; h: number } | null;
      squash: string | null;
      rings: number[];
      ringsOut: number;
    }[] = [];
    const box = () => {
      if (!overlay.hasAttribute("data-cover")) return null;
      const style = overlay.querySelector<HTMLElement>('[data-layer="cover"]')!.style;
      const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
      return { x: x!, y: y!, w: w!, h: h! };
    };
    for (let turn = 0; turn < limit && clock.running; turn++) {
      ticks.push({
        dim: overlay.getAttribute("data-dim"),
        away: scene.hasAttribute("data-away"),
        tripAway: scene.hasAttribute("data-trip-away"),
        disc: overlay.getAttribute("data-disc"),
        cover: box(),
        squash: scene.getAttribute("data-squash"),
        rings: [...container.querySelectorAll<HTMLElement>('[data-layer="ring"]')].map((el) => Number(el.style.getPropertyValue("--frame"))),
        ringsOut: container.querySelectorAll('[data-layer="ring-outgoing"]').length,
      });
      clock.step();
      await act(async () => undefined);
    }
    expect(clock.running).toBe(false);
    return ticks;
  }

  /** Puts a record on an empty platter and lets its load play out. */
  async function loaded(world: ReturnType<typeof setUp>, side = 0) {
    await waitFor(() => expect(world.scene).toHaveAttribute("data-away"));
    await act(() => emit("turntable://state", cuedOn(side)));
    await waitFor(() => expect(world.container.querySelectorAll('[data-layer="ring"]').length).toBeGreaterThan(0));
    await act(async () => undefined);
    await waitFor(() => expect(world.clock.running).toBe(true));
    return play(world);
  }

  it("a load through the real engine and the real scene runs the 46 dithered ticks (the 47th is level 0), the record away on 41, and ends on the seated record with its rings, label and sheen and the bay's real cover", async () => {
    const world = setUp(idle);
    const ticks = await loaded(world);
    const dithered = ticks.filter((tick) => tick.dim !== null);

    expect(dithered).toHaveLength(46);
    expect(dithered.slice(0, 6).map((tick) => tick.dim)).toEqual(["1", "3", "4", "5", "7", "8"]);
    expect(dithered.at(-1)!.dim).toBe("1");
    expect(dithered.filter((tick) => tick.away)).toHaveLength(41);
    // The seated record is away exactly while the trip's disc is, and the platter mat shows the same ticks.
    for (const tick of ticks) expect(tick.tripAway).toBe(tick.dim !== null && tick.away);

    const { container, scene, overlay } = world;
    expect(scene).not.toHaveAttribute("data-away");
    expect(container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2);
    expect(container.querySelector('[data-layer="label"] .center-label')).not.toHaveAttribute("data-archetype", "plain");
    expect(container.querySelector('[data-layer="sheen"]')).not.toBeNull();
    expect(container.querySelector('[data-layer="bay"] img')).toHaveAttribute("src", twoSides.image_url);
    expect(overlay).not.toHaveAttribute("data-dim");
    expect(overlay).not.toHaveAttribute("data-disc");
    expect(overlay).not.toHaveAttribute("data-cover");
  });

  it("a change to another disc runs the 60 ticks, lined for as long as the disc is away and with the cover on bayCover throughout, and ends on the new side's rings (side A to side C through the container)", async () => {
    const world = setUp(cuedOn(0), double);
    await loaded(world);
    const radiiA = ringRadii(double.sides[0]!.tracks.map((track) => track.duration_ms));
    const radiiC = ringRadii(double.sides[2]!.tracks.map((track) => track.duration_ms));
    expect(world.container.querySelectorAll('[data-layer="ring"]')).toHaveLength(radiiA.length);
    expect(radiiC).not.toEqual(radiiA);

    await act(() => emit("turntable://state", cuedOn(2)));
    await waitFor(() => expect(world.clock.running).toBe(true));
    const ticks = await play(world);
    const trip = ticks.filter((tick) => tick.disc !== null);

    expect(trip).toHaveLength(60);
    // The record flies for the 48 ticks between the two dims, and the lines are whole on every one of them.
    expect(trip.map((tick) => tick.away)).toEqual([...Array(6).fill(false), ...Array(48).fill(true), ...Array(6).fill(false)]);
    for (const tick of trip) {
      expect(tick.cover).toEqual({ ...bayCover });
      expect(tick.tripAway).toBe(tick.away);
      if (tick.away) expect(tick.dim).toBe("8");
      expect(tick.squash).toBeNull();
    }
    // The side that leaves keeps its rings until the lift; none shows while the disc is away; the new side's own show at the end.
    expect(world.scene).not.toHaveAttribute("data-away");
    const frames = [...world.container.querySelectorAll<HTMLElement>('[data-layer="ring"]')].map((el) => Number(el.style.getPropertyValue("--frame")));
    expect(frames).toEqual(radiiC.map(ringFrame));
    expect(world.container.querySelectorAll('[data-layer="ring-outgoing"]').length).toBe(radiiA.length);
    expect(world.scene).not.toHaveAttribute("data-outgoing");
    expect(world.overlay).not.toHaveAttribute("data-cover");
  });

  it("a change of side on the same disc is still the in-place flip, with no trip: the squash shows and the dither, the cover and the disc never do", async () => {
    const world = setUp(cuedOn(0), double);
    await loaded(world);

    await act(() => emit("turntable://state", cuedOn(1)));
    await waitFor(() => expect(world.clock.running).toBe(true));
    const ticks = await play(world);

    expect(ticks.filter((tick) => tick.squash !== null).length).toBeGreaterThanOrEqual(15);
    for (const tick of ticks) expect([tick.dim, tick.disc, tick.cover, tick.tripAway]).toEqual([null, null, null, false]);
  });

  it.each<[number, Face]>([[2, "pixel"], [3, "pixel"], [4, "pixel"], [2, "accessible"], [3, "accessible"], [4, "accessible"]])(
    "the load takes its origin from the text metrics: its cover starts on the crate cover rect at %ix in the %s face",
    async (scale, face) => {
      const world = setUp(idle, twoSides, (node) => (
        <TextMetricsContext.Provider value={textMetricsValue(scale, face)}>{node}</TextMetricsContext.Provider>
      ));
      await waitFor(() => expect(world.scene).toHaveAttribute("data-away"));
      await act(() => emit("turntable://state", cuedOn(0)));

      expect(world.overlay).toHaveAttribute("data-dim", "1");
      const style = world.overlay.querySelector<HTMLElement>('[data-layer="cover"]')!.style;
      const first = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
      const rect = crateCoverRect(textMetrics(scale, face));
      expect(first).toEqual([rect.x, rect.y, rect.w, rect.h]);
      expect(rect.w).toBeGreaterThan(0);
    },
  );

  it("an eject keeps the record and its label until the lift, then the overlay's disc takes over, and its last tick has the cover back on the crate cover rect", async () => {
    const world = setUp(idle);
    await loaded(world);

    await act(() => emit("turntable://state", idle));
    expect(world.clock.running).toBe(true);
    const ticks = await play(world);
    const trip = ticks.filter((tick) => tick.dim !== null);

    // 47 ticks, the first of them at level 0 (no dither): 46 are dithered.
    expect(trip).toHaveLength(46);
    // Five dithered ticks with the record seated, its label drawn and the overlay holding it above the dither, then it is away from the lift to the end.
    expect(trip.slice(0, 5).map((tick) => [tick.away, tick.disc])).toEqual(Array(5).fill([false, "125"]));
    expect(trip[5]).toMatchObject({ away: true, tripAway: true, disc: "125" });
    expect(trip.filter((tick) => tick.away)).toHaveLength(41);
    for (const tick of trip.slice(5)) expect(tick.away).toBe(true);
    expect(trip.at(-1)!.cover).toEqual({ ...crateCoverRect(textMetrics(3, "pixel")) });
    expect(world.scene).toHaveAttribute("data-away");
  });

  it("Drop in the middle of a load: the key is aria-disabled and a press changes nothing; a state pushed from outside replaces the trip at once, leaving no dither, cover or disc and the record seated (the rule for any replaced trip)", async () => {
    const world = setUp(idle);
    await waitFor(() => expect(world.scene).toHaveAttribute("data-away"));
    await act(() => emit("turntable://state", cuedOn(0)));
    await waitFor(() => expect(world.container.querySelectorAll('[data-layer="ring"]').length).toBeGreaterThan(0));
    await act(async () => undefined);
    await waitFor(() => expect(world.clock.running).toBe(true));
    // Into the cover's travel: tick 6 of 47.
    for (let turn = 0; turn < 6; turn++) {
      world.clock.step();
      await act(async () => undefined);
    }
    expect(world.overlay).toHaveAttribute("data-dim", "8");
    expect(world.overlay).toHaveAttribute("data-cover");
    expect(world.scene).toHaveAttribute("data-away");

    // The Drop key is unavailable while the load runs (R3-8): aria-disabled, focusable, and a press sends nothing and cuts nothing.
    const drop = screen.getByRole("button", { name: /drop the needle/i });
    expect(drop).toHaveAttribute("aria-disabled", "true");
    expect(drop).not.toBeDisabled();
    const before = [...world.commands];
    await act(async () => drop.click());
    expect(world.commands).toEqual(before);
    expect(world.overlay).toHaveAttribute("data-dim", "8");
    expect(world.overlay).toHaveAttribute("data-cover");
    expect(world.scene).toHaveAttribute("data-away");

    await act(() => emit("turntable://state", snapshot({ phase: "playing", track: 0, track_ms: 1_000, side_ms: 1_000 })));

    // The very next frame: the trip is gone with nothing behind it, and the record is on the platter at once.
    expect(world.overlay).not.toHaveAttribute("data-dim");
    expect(world.overlay).not.toHaveAttribute("data-cover");
    expect(world.overlay).not.toHaveAttribute("data-disc");
    expect(world.scene).not.toHaveAttribute("data-away");
    expect(world.scene).not.toHaveAttribute("data-trip-away");
    expect(world.container.querySelectorAll('[data-layer="ring"]')).toHaveLength(2);
  });

  it("(R3-8) the Drop key is aria-disabled on every tick of a disc change and available again when it ends", async () => {
    const world = setUp(snapshot({ phase: "needle_up", side: 0, track: 0, track_ms: 1_000, side_ms: 1_000 }), double);
    await loaded(world);
    const key = () => world.container.querySelector<HTMLElement>("button.drop-lift")!;
    expect(key()).not.toHaveAttribute("aria-disabled");

    await act(() => emit("turntable://state", snapshot({ phase: "needle_up", side: 2, track: 0, track_ms: 1_000, side_ms: 1_000 })));
    await waitFor(() => expect(world.clock.running).toBe(true));
    let ticks = 0;
    for (let turn = 0; turn < 90 && world.clock.running; turn++) {
      ticks += 1;
      expect(key(), `tick ${turn}`).toHaveAttribute("aria-disabled", "true");
      world.clock.step();
      await act(async () => undefined);
    }
    expect(ticks).toBeGreaterThanOrEqual(60);
    expect(key()).not.toHaveAttribute("aria-disabled");
  });

  it("(R3-3) a load made through the store asks for the sides with it: the strip's key and the plate's counter are drawn from the first tick", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    const onPlatter = snapshot({ phase: "needle_up", track: 0, track_ms: 20_000, side_ms: 20_000 });
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        if (command === "album_sides") return twoSides;
        return command === "turntable_load" ? onPlatter : idle;
      },
      { shouldMockEvents: true },
    );
    const store = createTurntableStore({ ...turntableApi, sides: shelfApi.sides });
    const view = render(<TurntableContainer store={store} recordData={ready} />);
    await waitFor(() => expect(view.container.querySelector(".scene")).toHaveAttribute("data-away"));
    const states: ReturnType<typeof store.getState>[] = [];
    store.subscribe(() => states.push(store.getState()));

    await act(async () => {
      await store.load("a1");
    });

    // The first state with the record already holds its sides: the counter is not a late arrival.
    expect(states.find((state) => state.kind === "record")).toMatchObject({ sides: { title: twoSides.title } });
    const overlay = view.container.querySelector<HTMLElement>(".trip")!;
    expect(overlay).toHaveAttribute("data-dim", "1");
    expect(view.container.querySelector('.turntable__actions [aria-label="Put back in the sleeve"]')).not.toBeNull();
    expect(view.container.querySelector(".plate__text")?.textContent).toMatch(/\d:\d\d/);
    expect(clock.running).toBe(true);
  });
});
