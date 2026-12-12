import { act, fireEvent, render, screen } from "@testing-library/react";

import { FRAME_MS } from "./motion/transitions";
import { sides, snapshot } from "./testFixtures";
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
) {
  return render(
    <TurntableView
      state={state}
      now={0}
      onDrop={vi.fn()}
      onChooseSide={vi.fn()}
      onChooseTrack={vi.fn()}
      onLift={vi.fn()}
      onFlip={vi.fn()}
      onEject={vi.fn()}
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
