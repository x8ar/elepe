import { act, fireEvent, render, screen } from "@testing-library/react";

import { FRAME_MS } from "./motion/transitions";
import { fourSides, sides, snapshot, twoSides } from "./testFixtures";
import { TurntableView } from "./TurntableView";
import type { TurntableViewState } from "./turntableState";

const cued: TurntableViewState = {
  kind: "record",
  snapshot: snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }),
  at: 0,
  sides,
  notice: null,
};

function show(
  state: TurntableViewState = cued,
  onSleeveRest?: (atRest: boolean) => void,
  onSleeveOut?: (out: boolean) => void,
  onDrop = vi.fn(),
  onEject = vi.fn(),
) {
  return render(
    <TurntableView
      state={state}
      now={0}
      onDrop={onDrop}
      fader={<button type="button">Volume key</button>}
      onChooseSide={vi.fn()}
      onChooseTrack={vi.fn()}
      onLift={vi.fn()}
      onFlip={vi.fn()}
      onEject={onEject}
      onSleeveRest={onSleeveRest}
      onSleeveOut={onSleeveOut}
    />,
  );
}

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

/** The browser's frame loop and clock, turned by hand one step of the pull-out at a time. */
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
    /** Moves on by `count` steps, one loop turn each. */
    step(count = 1) {
      for (let done = 0; done < count && next !== null; done++) {
        time += FRAME_MS;
        const callback = next;
        next = null;
        act(() => callback(time));
      }
    },
  };
}

const flap = (container: HTMLElement) => container.querySelector<HTMLElement>(".sleeve-flap");
const bay = () => screen.getByRole("button", { name: "Open the back of the sleeve" });

/** The phase and face of every step until the sleeve is at rest. */
function playOut(container: HTMLElement, clock: ReturnType<typeof frames>) {
  const seen: string[] = [];
  for (let guard = 0; guard < 30; guard++) {
    const box = flap(container);
    if (box) seen.push(`${box.dataset.phase}/${box.dataset.face}`);
    if (!clock.running) break;
    clock.step();
  }
  return seen;
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
  vi.restoreAllMocks();
});

describe("the sleeve pull-out in the view", () => {
  it("grows the cover out of the bay, turns it, then shows the back", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();

    fireEvent.click(bay());
    expect(bay()).toHaveAttribute("aria-expanded", "true");
    const seen = playOut(container, clock);

    expect(seen.slice(0, 4)).toEqual(Array(4).fill("grow/front"));
    expect(seen.slice(4)).toEqual(["turn/front", "turn/front", "turn/back", "turn/back"]);
    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toBeInTheDocument();
    expect(flap(container)).toBeNull();
  });

  it("draws the real cover on the front and nothing but the frame on the back", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();

    fireEvent.click(bay());
    expect(flap(container)?.querySelector("img")).toHaveAttribute("src", sides.image_url);
    clock.step(6);

    expect(flap(container)?.dataset.face).toBe("back");
    expect(flap(container)?.querySelector("img")).toBeNull();
  });

  it("places each step by whole art pixels", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();

    fireEvent.click(bay());
    for (let turn = 0; turn < 8; turn++) {
      const box = flap(container);
      for (const name of ["--x", "--y", "--w", "--h"]) {
        expect(Number.isInteger(Number(box?.style.getPropertyValue(name)))).toBe(true);
      }
      clock.step();
    }
  });

  it("closing plays it backwards, and focus is on the bay at once", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    playOut(container, clock);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(bay()).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const seen = playOut(container, clock);
    expect(seen).toEqual([
      "turn/back",
      "turn/back",
      "turn/front",
      "turn/front",
      ...Array(4).fill("grow/front"),
    ]);
    expect(flap(container)).toBeNull();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
  });

  it("the dialog is mounted from the first step, with focus in it, and is marked as moving until it rests", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();

    fireEvent.click(bay());

    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    expect(flap(container)).not.toBeNull();
    expect(dialog).toHaveAttribute("data-moving", "true");
    expect(dialog).toHaveFocus();
    clock.step(7);
    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toHaveAttribute("data-moving", "true");

    clock.step();
    expect(flap(container)).toBeNull();
    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).not.toHaveAttribute("data-moving");
  });

  it("Close is operable from the first step: the sleeve is back in the bay at once", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    expect(flap(container)?.dataset.phase).toBe("grow");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(flap(container)).toBeNull();
    expect(bay()).toHaveFocus();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
    expect(clock.running).toBe(false);
  });

  it("Close during the turn reverses the motion from the current step, never from the back", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    clock.step(5);
    expect(flap(container)?.dataset.phase).toBe("turn");
    expect(flap(container)?.dataset.face).toBe("front");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bay()).toHaveFocus();
    expect(playOut(container, clock)).toEqual([
      "turn/front",
      ...Array(4).fill("grow/front"),
    ]);
    expect(flap(container)).toBeNull();
  });

  it("Escape during the pull-out reverses it from the current step and returns focus to the bay", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    clock.step(2);
    expect(flap(container)?.dataset.phase).toBe("grow");

    fireEvent.keyDown(screen.getByRole("dialog", { name: "Back of the sleeve" }), { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bay()).toHaveFocus();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
    expect(playOut(container, clock)).toEqual(Array(2).fill("grow/front"));
    expect(flap(container)).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("with reduced motion the back is there at once and no step is ever drawn", () => {
    stubMotion(true);
    const clock = frames();
    const { container } = show();

    fireEvent.click(bay());
    expect(screen.getByRole("dialog", { name: "Back of the sleeve" })).toBeInTheDocument();
    expect(flap(container)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(flap(container)).toBeNull();
    expect(clock.running).toBe(false);
  });
});

describe("what the back of the sleeve covers", () => {
  const strip = (container: HTMLElement) => container.querySelector<HTMLElement>(".turntable__actions")!;

  it("reports it at rest only from the last step, and not at rest again before the close motion starts", () => {
    stubMotion(false);
    const clock = frames();
    const rest = vi.fn();
    const { container } = show(cued, rest);
    expect(rest).toHaveBeenLastCalledWith(false);

    fireEvent.click(bay());
    clock.step(7);
    expect(flap(container)).not.toBeNull();
    expect(rest).not.toHaveBeenCalledWith(true);
    expect(strip(container)).toBeVisible();

    clock.step();
    expect(flap(container)).toBeNull();
    expect(rest).toHaveBeenLastCalledWith(true);
    expect(strip(container)).not.toBeVisible();
    expect(strip(container)).toHaveAttribute("inert");

    // Close: the first closing step is on screen at once, and the strip and the arm come back with it.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(flap(container)).not.toBeNull();
    expect(rest).toHaveBeenLastCalledWith(false);
    expect(strip(container)).toBeVisible();
    expect(strip(container)).not.toHaveAttribute("inert");
    expect(clock.running).toBe(true);
  });

  it("with reduced motion it is at rest at once, and not at rest again as it closes", () => {
    stubMotion(true);
    frames();
    const rest = vi.fn();
    const { container } = show(cued, rest);

    fireEvent.click(bay());
    expect(rest).toHaveBeenLastCalledWith(true);
    expect(strip(container)).not.toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(rest).toHaveBeenLastCalledWith(false);
    expect(strip(container)).toBeVisible();
    expect(strip(container)).not.toHaveAttribute("inert");
  });
});

describe("the bay is empty while the sleeve is out (G3 P4)", () => {
  it("tells the sleeve is out from the first step of the pull-out until the put-back reaches the bay", () => {
    stubMotion(false);
    const clock = frames();
    const out = vi.fn();
    const { container } = show(cued, undefined, out);
    expect(out).toHaveBeenLastCalledWith(false);

    fireEvent.click(bay());
    expect(out).toHaveBeenLastCalledWith(true);
    playOut(container, clock);
    expect(out).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    clock.step(3);
    expect(flap(container)).not.toBeNull();
    expect(out).toHaveBeenLastCalledWith(true);

    playOut(container, clock);
    expect(flap(container)).toBeNull();
    expect(out).toHaveBeenLastCalledWith(false);
  });

  it("under reduced motion it is out while the dialog is open and back at once on close", () => {
    stubMotion(true);
    const out = vi.fn();
    show(cued, undefined, out);

    fireEvent.click(bay());
    expect(out).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(out).toHaveBeenLastCalledWith(false);
  });
});

describe("focus and click while the sleeve is out (G3 F5)", () => {
  const inert = (element: Element) => element.closest("[inert]") !== null;

  it("a click on the moving sleeve box closes or reverses the pull-out and activates nothing behind it", () => {
    stubMotion(false);
    const clock = frames();
    const onDrop = vi.fn();
    const { container } = show(cued, undefined, undefined, onDrop);
    fireEvent.click(bay());
    clock.step(2);
    expect(flap(container)?.dataset.phase).toBe("grow");

    fireEvent.click(flap(container)!);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bay()).toHaveFocus();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
    expect(onDrop).not.toHaveBeenCalled();
    expect(playOut(container, clock)).toEqual(Array(2).fill("grow/front"));
    expect(flap(container)).toBeNull();
  });

  it("Put back pressed while the sleeve is going back waits for it to be in the bay, then ejects once", () => {
    stubMotion(false);
    const clock = frames();
    const onEject = vi.fn();
    const { container } = show(cued, undefined, undefined, undefined, onEject);
    const putBack = () => screen.getByRole("button", { name: "Put back in the sleeve" });
    fireEvent.click(bay());
    playOut(container, clock);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    clock.step(2);
    expect(flap(container)).not.toBeNull();

    fireEvent.click(putBack());
    fireEvent.click(putBack());
    expect(onEject).not.toHaveBeenCalled();
    expect(flap(container)).not.toBeNull();
    playOut(container, clock);
    expect(flap(container)).toBeNull();
    expect(onEject).toHaveBeenCalledTimes(1);

    // Opening the sleeve again takes the request back.
    onEject.mockClear();
    fireEvent.click(bay());
    playOut(container, clock);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    clock.step(2);
    fireEvent.click(putBack());
    fireEvent.click(bay());
    playOut(container, clock);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    playOut(container, clock);
    expect(onEject).not.toHaveBeenCalled();
  });

  it("a click on the box while it is already going back does not open it again", () => {
    stubMotion(false);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    playOut(container, clock);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    clock.step(2);

    fireEvent.click(flap(container)!);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
  });

  it("while the sleeve is open Tab stays inside the dialog and the device is inert", () => {
    stubMotion(true);
    const { container } = show();

    fireEvent.click(bay());

    const dialog = screen.getByRole("dialog", { name: "Back of the sleeve" });
    expect(inert(dialog)).toBe(false);
    for (const behind of [
      container.querySelector(".turntable__actions")!,
      container.querySelector(".display")!,
      screen.getByRole("button", { name: "Volume key" }),
      bay(),
    ]) {
      expect(inert(behind)).toBe(true);
    }
    expect(dialog).toHaveFocus();
  });

  it("the device is inert from the first step of the pull-out", () => {
    stubMotion(false);
    frames();
    const { container } = show();

    fireEvent.click(bay());

    expect(flap(container)).not.toBeNull();
    expect(inert(container.querySelector(".display")!)).toBe(true);
    expect(inert(screen.getByRole("button", { name: "Volume key" }))).toBe(true);
  });

  it.each([
    ["at rest", 0],
    ["during the pull-out", 2],
  ])("Escape closes or reverses from BODY %s", (_, steps) => {
    stubMotion(steps === 0);
    const clock = frames();
    const { container } = show();
    fireEvent.click(bay());
    clock.step(steps);
    (document.activeElement as HTMLElement).blur();
    expect(document.body).toHaveFocus();

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bay()).toHaveFocus();
    expect(bay()).toHaveAttribute("aria-expanded", "false");
    playOut(container, clock);
    expect(flap(container)).toBeNull();
  });

  it("Escape does nothing while the sleeve is in the bay", () => {
    stubMotion(true);
    show();
    const stop = vi.fn();
    document.addEventListener("keydown", stop);

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop.mock.calls[0]![0].defaultPrevented).toBe(false);
    document.removeEventListener("keydown", stop);
  });

  it("closing removes the inert and focus is on the bay", () => {
    stubMotion(true);
    const { container } = show();
    fireEvent.click(bay());
    expect(container.querySelector("[inert]")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(bay()).toHaveFocus();
    expect(inert(bay())).toBe(false);
    expect(inert(screen.getByRole("button", { name: "Volume key" }))).toBe(false);
    expect(inert(container.querySelector(".display")!)).toBe(false);
  });
});

describe("the level of the lines behind the sleeve back", () => {
  type Level = "none" | "half" | "whole" | "held";
  const playing: TurntableViewState = { ...cued, snapshot: snapshot({ phase: "playing" }) };

  /** The view with everything it reports, in the order it reports it. */
  function levels(state: TurntableViewState = cued) {
    const log: string[] = [];
    let level: Level = "none";
    const onChooseSide = vi.fn(() => log.push("chosen"));
    const view = (next: TurntableViewState) => (
      <TurntableView
        state={next}
        now={0}
        onDrop={vi.fn()}
        onChooseSide={onChooseSide}
        onChooseTrack={vi.fn()}
        onLift={vi.fn()}
        onFlip={vi.fn()}
        onEject={vi.fn()}
        onSleeveLines={(reported: Level) => {
          level = reported;
          log.push(reported);
        }}
        onSleeveOut={(out) => log.push(out ? "out" : "in")}
      />
    );
    const rendered = render(view(state));
    return {
      ...rendered,
      log,
      level: () => level,
      change: (next: TurntableViewState) => rendered.rerender(view(next)),
    };
  }

  /** The level on screen on every frame until the frame loop stops. */
  function watch(level: () => Level, clock: ReturnType<typeof frames>) {
    const seen: Level[] = [level()];
    for (let guard = 0; guard < 30 && clock.running; guard++) {
      clock.step();
      seen.push(level());
    }
    return seen;
  }

  const close = () => fireEvent.click(screen.getByRole("button", { name: "Close" }));

  it("is interlaced on the first step out, whole on the others and at rest", () => {
    stubMotion(false);
    const clock = frames();
    const view = levels();
    expect(view.level()).toBe("none");

    fireEvent.click(bay());

    expect(watch(view.level, clock)).toEqual(["half", ...Array(8).fill("whole")]);
  });

  it("goes back the same way: whole, interlaced on the last step, then none", () => {
    stubMotion(false);
    const clock = frames();
    const view = levels();
    fireEvent.click(bay());
    watch(view.level, clock);

    close();

    expect(watch(view.level, clock)).toEqual([...Array(7).fill("whole"), "half", "none"]);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])("reversed on step %i of the way out, each frame has the lines of its step", (at) => {
    stubMotion(false);
    const clock = frames();
    const view = levels();
    fireEvent.click(bay());
    clock.step(at);

    close();

    expect(watch(view.level, clock)).toEqual(
      at === 0 ? ["none"] : [...Array(at - 1).fill("whole"), "half", "none"],
    );
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("reversed %i frames into the way back, each frame has the lines of its step", (back) => {
    stubMotion(false);
    const clock = frames();
    const view = levels();
    fireEvent.click(bay());
    watch(view.level, clock);
    close();
    clock.step(back - 1);

    fireEvent.click(bay());

    // Closing shows the steps 7, 6, ... 0; after `back` of them the sleeve is on step 8 - back and goes out from there.
    const first = 8 - back + 1;
    const out = [0, 1, 2, 3, 4, 5, 6, 7, 8].slice(first).map((step) => (step === 0 ? "half" : "whole"));
    expect(watch(view.level, clock)).toEqual(out);
  });

  it("under reduced motion is whole at once and none at once, never interlaced", () => {
    stubMotion(true);
    frames();
    const view = levels();

    fireEvent.click(bay());
    expect(view.level()).toBe("whole");
    close();
    expect(view.level()).toBe("none");

    expect(view.log).not.toContain("half");
  });

  it.each([
    ["at rest", 8],
    ["on the way out", 3],
  ])("goes in the same render as a side that starts elsewhere, %s, with no interlaced step", (_, steps) => {
    stubMotion(false);
    const clock = frames();
    const view = levels();
    fireEvent.click(bay());
    clock.step(steps);
    expect(view.level()).toBe("whole");
    view.log.length = 0;

    view.change(playing);

    expect(view.level()).toBe("none");
    expect(view.log).toEqual(["none", "in"]);
    expect(flap(view.container)).toBeNull();
  });

  it.each([
    ["a flip", twoSides, "Side B"],
    ["a disc change", fourSides, "Side C"],
  ])("has left before %s chosen on the back can start", (_, album, key) => {
    stubMotion(false);
    const clock = frames();
    const view = levels({ ...cued, sides: album });
    fireEvent.click(bay());
    watch(view.level, clock);
    view.log.length = 0;

    fireEvent.click(screen.getByRole("button", { name: new RegExp(key) }));
    const seen = watch(view.level, clock);

    expect(seen).toEqual([...Array(7).fill("whole"), "half", "none"]);
    // The change waits for the sleeve to be in the bay (`onSleeveOut`): the lines are gone by then.
    expect(view.log).toEqual(["chosen", "half", "none", "in"]);
  });
});

describe("the wait of the lines for the eject", () => {
  const idle: TurntableViewState = { kind: "idle", notice: null };

  /** The view with the sleeve on its way back and an eject whose answer the test holds. */
  function setup(onEject: () => unknown) {
    stubMotion(false);
    const clock = frames();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const levels: string[] = [];
    const view = (state: TurntableViewState) => (
      <TurntableView
        state={state}
        now={0}
        onDrop={vi.fn()}
        onChooseSide={vi.fn()}
        onChooseTrack={vi.fn()}
        onLift={vi.fn()}
        onFlip={vi.fn()}
        onEject={onEject as () => void}
        onSleeveLines={(level) => levels.push(level)}
      />
    );
    const rendered = render(view(cued));
    const play = () => {
      for (let guard = 0; guard < 30 && clock.running; guard++) clock.step();
    };
    return {
      ...rendered,
      level: () => levels.at(-1),
      change: (state: TurntableViewState) => rendered.rerender(view(state)),
      /** Opens the sleeve, closes it and presses Put back while it returns, until it is in the bay. */
      async putBack() {
        fireEvent.click(bay());
        play();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        clock.step(2);
        fireEvent.click(screen.getByRole("button", { name: "Put back in the sleeve" }));
        play();
        await act(async () => undefined);
      },
    };
  }
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const never = () => new Promise<void>(() => undefined);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits the whole 1.5 s when the eject hands nothing back", async () => {
    const view = setup(vi.fn());
    await view.putBack();

    await wait(1_499);
    expect(view.level()).toBe("held");
    await wait(1);

    expect(view.level()).toBe("none");
  });

  it("takes a rejected eject as its answer", async () => {
    const view = setup(() => Promise.reject(new Error("no")));
    await view.putBack();

    await wait(249);
    expect(view.level()).toBe("held");
    await wait(1);

    expect(view.level()).toBe("none");
  });

  it("is not cut by the late answer of an earlier eject", async () => {
    const answers: (() => void)[] = [];
    const view = setup(() => new Promise<void>((resolve) => answers.push(resolve)));
    await view.putBack();
    await view.putBack();
    expect(answers).toHaveLength(2);

    await act(async () => answers[0]!());
    await wait(250);

    expect(view.level()).toBe("held");
  });

  it("gives each eject its own limit", async () => {
    const view = setup(never);
    await view.putBack();
    await wait(1_000);
    await view.putBack();

    await wait(1_499);
    expect(view.level()).toBe("held");
    await wait(1);

    expect(view.level()).toBe("none");
  });

  it("leaves no timer behind when it is unmounted, nor when the answer comes afterwards", async () => {
    let answer: () => void = () => undefined;
    const view = setup(() => new Promise<void>((resolve) => (answer = resolve)));
    await view.putBack();
    expect(vi.getTimerCount()).toBe(1);

    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => answer());

    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind once the record goes", async () => {
    const view = setup(never);
    await view.putBack();

    view.change(idle);

    expect(vi.getTimerCount()).toBe(0);
    // No record is kept for the deck here, so nothing is leaving and no line stays.
    expect(view.level()).toBe("none");
  });
});
