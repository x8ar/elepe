import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "./App";
import { FRAME_MS } from "./features/turntable/motion/transitions";
import { sides, snapshot } from "./features/turntable/testFixtures";

// G3 F6: ejecting plays its trip first and the shelf panel shows when it is over,
// not at its start behind a record that is still on its way out.

const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, track_ms: null, side_ms: null });
const cued = snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null });

function backend(first = cued, albums: unknown[] = []) {
  mockIPC(
    (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      switch (command) {
        case "auth_status":
          return { state: "logged_in", account: null };
        case "shelf_list":
        case "shelf_sync":
          return { state: "ready", albums, stale: false, problem: null };
        case "album_sides":
          return { ...sides, image_url: null, album_id: (payload as { albumId: string }).albumId };
        case "turntable_load":
          return { ...cued, album_id: (payload as { albumId: string }).albumId };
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

/**
 * The browser's frame loop and clock, turned by hand one frame of 1/12 s at a time. A step is a hair longer than a
 * tick (a thousandth of a millisecond) so that the sum of many steps never falls just short of the tick it should reach: with 39
 * ticks in a load the float error of repeated additions made one tick last two steps.
 */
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
      time += FRAME_MS + 1e-3;
      const callback = next;
      next = null;
      act(() => callback?.(time));
    },
  };
}

/**
 * The shelf's level the stage shows now: `hidden` is 0, a `data-shelf` mark is its level 1 to 10 (hidden whole), and no
 * mark is 16, the panel drawn whole (R5-9: it is drawn at 11, 13 and 16, so those three read the same here; the
 * overlay's `data-panel` tells them from the dim's side).
 */
const levelOf = (stage: HTMLElement): number =>
  stage.hasAttribute("hidden") ? 0 : Number(stage.getAttribute("data-shelf") ?? 16);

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
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    // The record found on the platter at launch is a load: its first tick has the shelf at level 13, still drawn whole under the first lines (R5-9).
    expect(levelOf(stage)).toBe(16);
    expect(container.querySelector(".trip")).toHaveAttribute("data-panel");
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
    // (R5-9) the shelf returns around the cover in the last six ticks: until then the panel is hidden, and it is drawn two ticks before the lines leave.
    const levels: number[] = [];
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      levels.push(levelOf(stage));
      expect(scene(turn), `frame ${turn}`).toEqual({ turn, label: true, rings: 2, hidden: [] });
      clock.step();
    }
    expect(clock.running).toBe(false);
    const first = levels.findIndex((level) => level > 0);
    expect(levels.slice(0, first).every((level) => level === 0)).toBe(true);
    expect(levels.slice(first)).toEqual([3, 5, 8, 16, 16, 16]);
    expect(levelOf(stage)).toBe(16);
    expect(panel).toBeVisible();
    expect(container.querySelector(".scene")).toHaveAttribute("data-away");
    // The panel is shown and covers the arm's area: the arm is not drawn, and the old record is gone.
    expect(scene(-1)).toEqual({ turn: -1, label: false, rings: 0, hidden: armLayers });
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("(R5-9) a load keeps the shelf drawn under the first two ticks of the lines (levels 13 and 11) and hides it whole from the third (8, 5, 3, 0), then it stays gone for the whole trip; the dim has no holes while the panel is drawn", async () => {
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
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    expect(panel).toBeVisible();
    expect(levelOf(stage)).toBe(16);
    expect(overlay).not.toHaveAttribute("data-dim");

    await act(() => emit("turntable://state", cued));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    // The first tick is on the screen with the shelf still drawn whole (levels 11 and 13 draw it), around a still cover.
    expect(overlay).toHaveAttribute("data-dim", "1");
    expect(panel).toBeVisible();
    const levels: number[] = [];
    const marks: boolean[] = [];
    let ticks = 0;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      if (overlay.hasAttribute("data-dim")) ticks += 1;
      levels.push(levelOf(stage));
      marks.push(overlay.hasAttribute("data-panel"));
      clock.step();
      await act(async () => undefined);
    }
    expect(levels.slice(0, 6)).toEqual([16, 16, 8, 5, 3, 0]);
    expect(levels.slice(6).every((level) => level === 0)).toBe(true);
    // The overlay's mark is the panel's: drawn on the first two ticks, where the dim uses its hole-free masks, and off from the third.
    expect(marks.slice(0, 6)).toEqual([true, true, false, false, false, false]);
    expect(marks.slice(6).every((mark) => !mark)).toBe(true);
    expect(ticks).toBeGreaterThanOrEqual(46);
    expect(clock.running).toBe(false);
    expect(panel).not.toBeVisible();
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("an eject returns the shelf around the cover and the panel is whole on the tick the overlay lets go: no tick without a cover (R3-5)", async () => {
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
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));

    const seen: { cover: boolean; level: number; marked: boolean }[] = [];
    const look = () => ({ cover: overlay.hasAttribute("data-cover"), level: levelOf(stage), marked: overlay.hasAttribute("data-panel") });
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      seen.push(look());
      clock.step();
    }
    seen.push(look());

    const lastCover = seen.map((tick) => tick.cover).lastIndexOf(true);
    expect(lastCover).toBeGreaterThanOrEqual(46);
    // (R5-9) The last six trip ticks bring the shelf back through 0, 3, 5, 8, 11 and 13: hidden for the first four, drawn for the last two, under the lines that leave; and the tick after them is whole.
    expect(seen.slice(lastCover - 5, lastCover + 1).map((tick) => tick.level)).toEqual([0, 3, 5, 8, 16, 16]);
    expect(seen.slice(lastCover - 5, lastCover + 1).map((tick) => tick.marked)).toEqual([false, false, false, false, true, true]);
    expect(seen[lastCover + 1]).toMatchObject({ cover: false, level: 16 });
    // On no tick is the cover gone while the shelf is not whole.
    for (const [turn, tick] of seen.entries()) if (turn > lastCover) expect(tick, `tick ${turn}`).toMatchObject({ cover: false, level: 16 });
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
    // (R3-3) the overlay holds the seated record above the dither from the first tick, so its disc is drawn on those ticks too.
    for (const tick of seen.slice(0, lift)) expect(tick).toEqual({ away: false, disc: true, arm: true, label: true });
    expect(seen[lift]).toMatchObject({ away: true, disc: true });
    for (const tick of seen.slice(lift)) {
      expect(tick.away).toBe(true);
      expect(tick.arm).toBe(true);
    }
    // The overlay draws a disc on 30 ticks of an eject: the six dither ticks with the record seated, lift 2, shrink 14 and into the sleeve 8.
    expect(seen.filter((tick) => tick.disc).length).toBe(30);
    Reflect.deleteProperty(window, "matchMedia");
  });
});

describe("a trip leaves reduced motion, assistive technology and focus as they are (R2-D2, R2-D3, 5.69p)", () => {
  const motionOn = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  const reduce = () =>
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
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));

  it("(c) reduced motion: a load puts the record on the platter at once with the shelf hidden, an eject empties the platter and shows the shelf at once, and no dither, cover or disc is ever drawn", async () => {
    reduce();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const [panel, scene, overlay] = [".device__panel", ".scene", ".trip"].map((selector) => container.querySelector<HTMLElement>(selector)!);
    const drawn = ["data-dim", "data-cover", "data-disc", "data-disc-above"];
    const watcher = new MutationObserver(() => undefined);
    watcher.observe(overlay!, { attributes: true, subtree: true });
    expect(panel).toBeVisible();

    await act(() => emit("turntable://state", cued));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    expect(panel).not.toBeVisible();
    expect(scene).not.toHaveAttribute("data-away");
    expect(scene).not.toHaveAttribute("data-trip-away");
    expect(container.querySelectorAll('[data-layer="ring"]').length).toBeGreaterThan(0);

    await act(() => emit("turntable://state", idle));
    await screen.findByRole("heading", { name: /platter is empty/i });
    expect(panel).toBeVisible();
    expect(scene).toHaveAttribute("data-away");

    expect(clock.running).toBe(false);
    for (const name of drawn) expect(overlay).not.toHaveAttribute(name);
    const touched = watcher.takeRecords().map((record) => record.attributeName);
    watcher.disconnect();
    expect(touched.filter((name) => drawn.includes(name ?? ""))).toEqual([]);
  });

  it("the overlay is aria-hidden and takes no focus, and a trip never makes the device inert, on any tick of a load or an eject", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const device = container.querySelector<HTMLElement>("main.device")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    let ticks = 0;
    const check = () => {
      ticks += 1;
      expect(device.hasAttribute("inert")).toBe(false);
      expect(overlay).toHaveAttribute("aria-hidden", "true");
      expect(overlay.querySelector("a, button, input, select, textarea, [tabindex]")).toBeNull();
      expect(overlay.contains(document.activeElement)).toBe(false);
    };

    await act(() => emit("turntable://state", cued));
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      check();
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      check();
      clock.step();
    }
    expect(ticks).toBeGreaterThanOrEqual(60);
  });

  it("the live regions and the display's announcements are untouched by a trip: the same words on every tick, and none in the overlay", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const spoken = () =>
      [...container.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map((el) => `${el.getAttribute("role")}:${el.textContent}`);
    const overlay = container.querySelector<HTMLElement>(".trip")!;

    // A side that is playing has its live regions (what is playing now), which is what a trip must not touch.
    await act(() => emit("turntable://state", snapshot({ side_ms: 20_000, track: 0, track_ms: 20_000 })));
    expect(overlay).toHaveAttribute("data-dim", "1");
    await act(async () => undefined);
    const said = spoken();
    // The regions are there (the display's, the strip's and the shelf's); a trip must not write to any of them.
    expect(said.length).toBeGreaterThan(0);
    let ticks = 0;
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      ticks += 1;
      expect(spoken(), `load tick ${turn}`).toEqual(said);
      expect(overlay.querySelector('[role], [aria-live]')).toBeNull();
      clock.step();
      await act(async () => undefined);
    }
    expect(ticks).toBeGreaterThanOrEqual(46);
  });

  it("(G3 F13) focus lands on a visible control when the shelf hides at the start of a load and when it returns at the end of an eject", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const panel = container.querySelector<HTMLElement>(".device__panel")!;
    // The listener pressed a key of the shelf: it holds the focus.
    const pressed = panel.querySelector<HTMLElement>("button:not([disabled])")!;
    pressed.focus();
    expect(document.activeElement).toBe(pressed);

    await act(() => emit("turntable://state", cued));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    // The shelf is dissolving (level 13 on the first tick), inert, and focus has left it.
    expect(container.querySelector<HTMLElement>(".panel-stage")).toHaveAttribute("inert");
    const onLoad = document.activeElement as HTMLElement;
    expect(onLoad).not.toBe(document.body);
    expect(onLoad).toBeVisible();
    expect(panel.contains(onLoad)).toBe(false);

    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    expect(panel).toBeVisible();
    const back = document.activeElement as HTMLElement;
    expect(back).not.toBe(document.body);
    expect(back).toBeVisible();
    expect(panel.contains(back)).toBe(true);
  });
});

describe("the panel stage on the whole app (R3-3, R3-8)", () => {
  const motionOn = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));

  it("the stage and the overlay agree on every tick after one notification, and a re-render of the app mid-trip resets neither", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    const settings = screen.getByRole("button", { name: "Settings" });

    await act(() => emit("turntable://state", cued));
    const dims: string[] = [];
    const shelves: number[] = [];
    for (let turn = 0; turn < 6; turn++) {
      dims.push(overlay.getAttribute("data-dim") ?? "0");
      shelves.push(levelOf(stage));
      // Opening and closing settings renders the app again, mid-trip: neither the mask nor `hidden` is React's to reset.
      if (turn === 2) {
        await act(async () => settings.click());
        expect(levelOf(stage)).toBe(shelves[2]);
        await act(async () => settings.click());
        expect(levelOf(stage)).toBe(shelves[2]);
      }
      clock.step();
      await act(async () => undefined);
    }

    expect(dims).toEqual(["1", "3", "4", "5", "7", "8"]);
    // (R5-9) levels 13 and 11 draw the panel whole (both read 16 here), 8, 5, 3 hide it, 0 lays it out of the page.
    expect(shelves).toEqual([16, 16, 8, 5, 3, 0]);
  });

  it("the stage is inert for the whole load and the whole eject, and only then; the display, the heading and the top bar are outside it", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    expect(stage).not.toHaveAttribute("inert");
    expect(stage.contains(container.querySelector(".display"))).toBe(false);
    expect(stage.contains(screen.getByRole("button", { name: "Settings" }))).toBe(false);

    await act(() => emit("turntable://state", cued));
    for (let turn = 0; turn < 60 && clock.running; turn++) {
      expect(stage, `load ${turn}`).toHaveAttribute("inert");
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));
    // The display says what is real on the first tick of the eject; it is not part of the stage.
    expect(screen.getByRole("heading", { name: /platter is empty/i, hidden: true })).toBeInTheDocument();
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      expect(stage, `eject ${turn}`).toHaveAttribute("inert");
      expect(screen.getByRole("heading", { name: /platter is empty/i, hidden: true })).toBeInTheDocument();
      clock.step();
      await act(async () => undefined);
    }
    expect(stage).not.toHaveAttribute("inert");
    expect(levelOf(stage)).toBe(16);
  });

  it("the settings panel is operable on every tick of a load: it is outside the device, above the stage and the overlay, and its Close key closes it", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    await act(() => emit("turntable://state", cued));
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;

    await act(async () => screen.getByRole("button", { name: "Settings" }).click());
    const dialog = container.querySelector<HTMLElement>(".settings") ?? document.querySelector<HTMLElement>(".settings")!;
    expect(dialog).toBeInTheDocument();
    expect(dialog.closest("[inert]")).toBeNull();
    expect(dialog.closest(".device, .panel-stage, .trip")).toBeNull();
    // The panel is drawn on the first two ticks (R5-9: levels 13 and 11) and hidden from the third (level 8).
    const before = levelOf(stage);
    expect(before).toBe(16);
    clock.step();
    clock.step();
    await act(async () => undefined);
    expect(levelOf(stage)).toBeLessThan(before);
    expect(dialog.closest("[inert]")).toBeNull();

    await act(async () => screen.getByRole("button", { name: "Close settings" }).click());
    expect(document.querySelector(".settings")).toBeNull();
  });
});

describe("the deck stays drawn through an eject, and Drop during a trip (R3-3, R3-8)", () => {
  const motionOn = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));
  const needleUp = snapshot({ phase: "needle_up", track: 0, track_ms: 20_000, side_ms: 20_000 });
  const stripKey = (container: HTMLElement) => container.querySelector<HTMLElement>('.turntable__actions [aria-label="Put back in the sleeve"]');
  const counter = (container: HTMLElement) => container.querySelector(".plate__text")?.textContent ?? null;
  const dropKey = (container: HTMLElement) => container.querySelector<HTMLElement>("button.drop-lift");

  async function landed(first = needleUp) {
    motionOn();
    const clock = frames();
    backend(first);
    const view = render(<App />);
    await screen.findByRole("heading", { name: /on the platter|needle up/i });
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    return { clock, ...view };
  }

  it("on every eject tick the strip's key element and the counter's text are those before the press, and focus goes from the key to the heading", async () => {
    const { clock, container } = await landed();
    const key = stripKey(container)!;
    const before = counter(container);
    expect(before).toMatch(/\d:\d\d/);
    key.focus();
    expect(key).toHaveFocus();

    await act(() => emit("turntable://state", idle));
    const heading = screen.getByRole("heading", { name: /platter is empty/i, hidden: true });

    let ticks = 0;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      ticks += 1;
      expect(stripKey(container), `tick ${turn}`).toBe(key);
      expect(key.isConnected).toBe(true);
      expect(counter(container), `tick ${turn}`).toBe(before);
      expect(container.querySelector(".turntable__actions")).toHaveAttribute("inert");
      expect(heading, `tick ${turn}`).toHaveFocus();
      clock.step();
    }
    expect(ticks).toBeGreaterThanOrEqual(47);
    // The trip is over: the deck lets go, and focus is on a visible key of the shelf, never on body or an inert key.
    expect(clock.running).toBe(false);
    expect(stripKey(container)).toBeNull();
    expect(counter(container)).toBe("");
    const now = document.activeElement as HTMLElement;
    expect(now).not.toBe(document.body);
    expect(now).toBeVisible();
    expect(now.closest("[inert]")).toBeNull();
    expect(container.querySelector(".device__panel")!.contains(now)).toBe(true);
  });

  it("the Drop key is aria-disabled, focusable and keeps focus on every tick of an eject, and nothing else of the deck vanishes by itself", async () => {
    const { clock, container } = await landed();
    const key = dropKey(container)!;
    expect(key).toHaveAccessibleName("Resume");
    expect(key).not.toHaveAttribute("aria-disabled");
    key.focus();

    await act(() => emit("turntable://state", idle));
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      expect(dropKey(container), `tick ${turn}`).toBe(key);
      expect(key, `tick ${turn}`).toHaveAttribute("aria-disabled", "true");
      expect(key, `tick ${turn}`).toHaveFocus();
      expect(key.closest("[inert]")).toBeNull();
      clock.step();
    }
    expect(dropKey(container)).toBeNull();
    // When the trip ends the key is plain art again, and focus lands on a visible key of the shelf.
    const now = document.activeElement as HTMLElement;
    expect(now).not.toBe(document.body);
    expect(now).toBeVisible();
    expect(container.querySelector(".device__panel")!.contains(now)).toBe(true);
  });

  it("on a load the Drop key is aria-disabled from tick 1 to the last tick, and available again as the state allows when it ends", async () => {
    motionOn();
    const clock = frames();
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    expect(dropKey(container)).toBeNull();

    await act(() => emit("turntable://state", needleUp));
    await screen.findByRole("heading", { name: /needle up/i });
    let ticks = 0;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      ticks += 1;
      expect(dropKey(container), `tick ${turn}`).toHaveAttribute("aria-disabled", "true");
      clock.step();
      await act(async () => undefined);
    }
    expect(ticks).toBeGreaterThanOrEqual(47);
    expect(dropKey(container)).toHaveAccessibleName("Resume");
    expect(dropKey(container)).not.toHaveAttribute("aria-disabled");
  });
});

describe("nothing on the deck cuts or restarts a trip", () => {
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));

  it("a load with the sleeve, Put back and Drop pressed on every tick ends on time, with no sleeve out and no command sent", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    const clock = frames();
    // `turntable_eject` and `turntable_drop` are unexpected commands for this backend: sending one is an error notice.
    backend(idle);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /platter is empty/i });
    await act(() => emit("turntable://state", cued));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    let ticks = 0;
    for (let turn = 0; turn < 120 && clock.running; turn++) {
      ticks += 1;
      for (const selector of [".sleeve-bay", '.turntable__actions [aria-label="Put back in the sleeve"]', "button.drop-lift"]) {
        await act(async () => container.querySelector<HTMLElement>(selector)?.click());
        expect(container.querySelector('[role="dialog"], .sleeve-flap'), `tick ${turn}, ${selector}`).toBeNull();
      }
      clock.step();
      await act(async () => undefined);
    }
    expect(clock.running).toBe(false);
    expect(ticks).toBeGreaterThanOrEqual(47);
    expect(ticks).toBeLessThan(60);
    expect(screen.getByRole("heading", { name: /side a on the platter/i })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    // On the platter the sleeve opens as always.
    await act(async () => container.querySelector<HTMLElement>(".sleeve-bay")!.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });
});

describe("trips start and end on the shelf (R3-6)", () => {
  const motionOn = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));
  const crate = [
    { id: "a1", title: "Alpha", artists: ["First"], total_tracks: 3, image_url: null },
    { id: "b2", title: "Bravo", artists: ["Second"], total_tracks: 5, image_url: null },
    { id: "c3", title: "Charlie", artists: ["Third"], total_tracks: 7, image_url: null },
  ];
  const cover = (container: HTMLElement) => container.querySelector(".crate__cover")?.getAttribute("aria-label");

  it("no tick of a load from the open sleeve shows the sleeve: the crate is on that cover from tick 1 and the trip starts from it", async () => {
    motionOn();
    const clock = frames();
    backend(idle, crate);
    const user = userEvent.setup({ advanceTimers: () => undefined });
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: /open the sleeve of alpha/i }));
    await screen.findByRole("button", { name: "Put it on the turntable" });
    expect(container.querySelector(".sleeve")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Put it on the turntable" }));
    await screen.findByRole("heading", { name: /side a on the platter/i });

    let ticks = 0;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      ticks += 1;
      expect(container.querySelector(".sleeve"), `tick ${turn}`).toBeNull();
      expect(cover(container), `tick ${turn}`).toBe("Open the sleeve of Alpha");
      clock.step();
      await act(async () => undefined);
    }
    expect(ticks).toBeGreaterThanOrEqual(47);
  });

  it("an eject ends on the crate with the platter's album, the sleeve and the history closed, and focus on the cover key", async () => {
    motionOn();
    const clock = frames();
    backend(snapshot({ phase: "cued", album_id: "c3", track: null, track_ms: null, side_ms: null }), crate);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    // The crate was left on the first album at launch; the platter holds the third, so it is on the third already.
    expect(cover(container)).toBe("Open the sleeve of Charlie");

    await act(() => emit("turntable://state", idle));
    const covers: (string | null | undefined)[] = [];
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      covers.push(cover(container));
      clock.step();
      await act(async () => undefined);
    }

    // Right before the dissolve begins, not at its end: the crate has been on that cover for the whole eject.
    expect(new Set(covers)).toEqual(new Set(["Open the sleeve of Charlie"]));
    expect(container.querySelector(".sleeve")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Listening history" })).toBeNull();
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAccessibleName("Open the sleeve of Charlie");
    expect(focused.closest("[inert]")).toBeNull();
  });
});

describe("the sleeve is one object (R3-5)", () => {
  const motionOn = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  afterEach(() => Reflect.deleteProperty(window, "matchMedia"));
  const SHELF = "https://i.scdn.co/image/from-the-shelf";
  const albums = [
    { id: "a1", title: "Alpha", artists: ["First"], total_tracks: 3, image_url: SHELF },
    { id: "b2", title: "Bravo", artists: ["Second"], total_tracks: 5, image_url: null },
  ];
  const onPlatter = (albumId: string) => snapshot({ phase: "cued", album_id: albumId, track: null, track_ms: null, side_ms: null });

  const overlayCover = (overlay: HTMLElement) => {
    const el = overlay.querySelector<HTMLElement>('[data-layer="cover"]')!;
    return {
      drawn: overlay.hasAttribute("data-cover"),
      ring: overlay.hasAttribute("data-cover-ring"),
      box: ["--x", "--y", "--w", "--h"].map((name) => Number(el.style.getPropertyValue(name))),
      src: el.querySelector("img")?.getAttribute("src") ?? null,
    };
  };
  const pictureOf = (container: HTMLElement) => {
    const button = Number(container.querySelector<HTMLElement>(".crate")!.style.getPropertyValue("--crate-cover"));
    return button - 2;
  };

  it("a load from the crate: the moving cover is the shelf's cover on every tick, from tick 1, at the crate's picture and with no ring (R5-8), though the sides are unknown", async () => {
    motionOn();
    const clock = frames();
    backend(idle, albums);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Put on the turntable" }));
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const overlay = container.querySelector<HTMLElement>(".trip")!;

    const first = overlayCover(overlay);
    expect(first).toMatchObject({ drawn: true, ring: false, src: SHELF });
    // The picture is the crate's cover button less its border; the travelling cover draws no ring of its own (R5-8).
    expect(first.box.slice(2)).toEqual([pictureOf(container), pictureOf(container)]);

    const seen: ReturnType<typeof overlayCover>[] = [];
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      seen.push(overlayCover(overlay));
      clock.step();
      await act(async () => undefined);
    }
    expect(seen.length).toBeGreaterThanOrEqual(47);
    // A cover on every tick, the same picture throughout, and the box constant on ticks 1 to 6.
    expect(seen.slice(0, 47).every((tick) => tick.drawn && !tick.ring && tick.src === SHELF)).toBe(true);
    for (const tick of seen.slice(0, 6)) expect(tick.box).toEqual(first.box);
    // After the 47th tick the bay's own cover, which the scene draws, is the same picture.
    expect(container.querySelector('[data-layer="bay"] img')).toHaveAttribute("src", SHELF);
  });

  it("an eject: the cover arrives at the crate's picture 6 ticks before the end, stays at the same box with no ring, and is handed to the crate's own on the tick the overlay lets go", async () => {
    motionOn();
    const clock = frames();
    backend(onPlatter("a1"), albums);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    const stage = container.querySelector<HTMLElement>(".panel-stage")!;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));

    const seen: (ReturnType<typeof overlayCover> & { level: number; flip: boolean })[] = [];
    for (let turn = 0; turn < 90 && clock.running; turn++) {
      seen.push({ ...overlayCover(overlay), level: levelOf(stage), flip: container.querySelector(".crate__page")?.hasAttribute("data-flip") ?? false });
      clock.step();
      await act(async () => undefined);
    }
    seen.push({ ...overlayCover(overlay), level: levelOf(stage), flip: container.querySelector(".crate__page")?.hasAttribute("data-flip") ?? false });

    const picture = pictureOf(container);
    const arrived = seen.findIndex((tick) => tick.drawn && tick.box[2] === picture);
    expect(arrived).toBeGreaterThan(0);
    const last = seen.map((tick) => tick.drawn).lastIndexOf(true);
    // From its arrival to the last tick of the trip: the same box, no ring, the same picture, 6 ticks.
    const held = seen.slice(arrived, last + 1);
    expect(held).toHaveLength(6);
    for (const tick of held) expect(tick).toMatchObject({ drawn: true, ring: false, box: held[0]!.box, src: SHELF });
    expect(held[0]!.box.slice(2)).toEqual([picture, picture]);
    // The tick after it the overlay has let go and the crate's own cover is whole under it: no tick without a cover.
    expect(seen[last + 1]).toMatchObject({ drawn: false, level: 16 });
    expect(container.querySelector(".crate__cover img")).toHaveAttribute("src", SHELF);
    // And nothing slides: the page never carries the flip mark through an eject.
    expect(seen.every((tick) => !tick.flip)).toBe(true);
  });

  it("with the album off the shelf the cover still travels to the crate's place and the crate's own cover replaces it in one swap", async () => {
    motionOn();
    const clock = frames();
    backend(onPlatter("gone"), albums);
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: /side a on the platter/i });
    const overlay = container.querySelector<HTMLElement>(".trip")!;
    for (let turn = 0; turn < 80 && clock.running; turn++) {
      clock.step();
      await act(async () => undefined);
    }
    await act(() => emit("turntable://state", idle));

    const seen: ReturnType<typeof overlayCover>[] = [];
    for (let turn = 0; turn < 90 && clock.running; turn++) {
      seen.push(overlayCover(overlay));
      clock.step();
      await act(async () => undefined);
    }

    const picture = pictureOf(container);
    const last = seen.map((tick) => tick.drawn).lastIndexOf(true);
    expect(last).toBeGreaterThanOrEqual(46);
    expect(seen.slice(last - 5, last + 1).every((tick) => tick.drawn && !tick.ring && tick.box[2] === picture)).toBe(true);
    // The crate kept what it had (the first album); its own cover is what shows once the sleeve has left.
    expect(container.querySelector(".crate__cover")).toHaveAttribute("aria-label", "Open the sleeve of Alpha");
    expect(container.querySelector(".crate__cover img")).toHaveAttribute("src", SHELF);
  });
});
