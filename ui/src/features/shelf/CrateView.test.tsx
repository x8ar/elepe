import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";

import { ManualScheduler } from "../../components/testScheduler";
import { FRAME_MS } from "../turntable/motion/transitions";
import { reduceMotion, restoreMotion } from "../turntable/testFixtures";
import { TextMetricsContext, textMetricsValue, type TextMetricsValue } from "../window/TextMetricsContext";
import { PANEL_EDGE } from "../window/textMetrics";
import { panelRects, type Rect } from "../turntable/scene/layout";
import { CrateView } from "./CrateView";
import { crateCoverRect, crateLayout } from "./crateLayout";
import type { ShelfAlbum } from "./shelfState";

const albums: ShelfAlbum[] = ["Alpha", "Bravo", "Charlie"].map((title, index) => ({
  id: `id${index}`,
  title,
  artists: [`Artist ${index}`, "Guest"],
  total_tracks: index + 1,
  image_url: index === 0 ? "https://i.scdn.co/image/a" : null,
}));

type CrateProps = Parameters<typeof CrateView>[0];

// A flip is six ticks of the step clock, and most cases here are about which album the crate is on, so they run under
// reduced motion, where the final frame comes at once; the flip's own cases below give their clock and switch explicitly.
beforeEach(() => reduceMotion());
afterEach(() => restoreMotion());

/** The crate is controlled: whoever renders it owns the album on show, as the shelf store does. */
function Owned({ start = 0, ...props }: Omit<CrateProps, "index" | "onFlipTo"> & { start?: number }) {
  const [index, setIndex] = useState(start);
  return <CrateView {...props} index={index} onFlipTo={setIndex} />;
}

function setup(list = albums, over: Partial<Omit<CrateProps, "index" | "onFlipTo">> = {}) {
  const handlers = { onOpen: vi.fn(), onPutOnTurntable: vi.fn() };
  const view = render(
    <Owned albums={list} register={() => () => undefined} {...handlers} {...over} />,
  );
  return { ...handlers, ...view };
}

const announced = () => document.querySelector("[aria-live]")!.textContent;

/** The two lines over the cover (R3-9, variant A): the counter, and the title with the artists, each a FitLine of its own. */
const LINES = [".crate__counter", ".crate__title"] as const;
const lines = () => LINES.map((line) => document.querySelector(line + " .fit-line")?.getAttribute("aria-label") ?? null);
const lineState = (line: (typeof LINES)[number]) => document.querySelector(line + " .fit-line")?.getAttribute("data-state") ?? "missing";

describe("CrateView", () => {
  it("shows one album at a time", () => {
    setup();
    expect(lines()[1]).toBe("Alpha, Artist 0, Guest");
    expect(screen.queryByText("Bravo")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("announces the album as 'Album 1 of 3: title, artist' and follows the flip", async () => {
    const user = userEvent.setup();
    setup();
    expect(announced()).toBe("Album 1 of 3: Alpha, Artist 0, Guest");

    await user.click(screen.getByRole("button", { name: "Next album" }));

    expect(announced()).toBe("Album 2 of 3: Bravo, Artist 1, Guest");
    expect(lines()[1]).toBe("Bravo, Artist 1, Guest");
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("flips with the keys: arrows, Home and End", async () => {
    const user = userEvent.setup();
    setup();
    screen.getByRole("button", { name: "Next album" }).focus();

    await user.keyboard("{ArrowRight}");
    expect(announced()).toMatch(/^Album 2 of 3/);
    await user.keyboard("{ArrowDown}");
    expect(announced()).toMatch(/^Album 3 of 3/);
    await user.keyboard("{ArrowRight}");
    expect(announced()).toMatch(/^Album 3 of 3/);
    await user.keyboard("{ArrowLeft}");
    expect(announced()).toMatch(/^Album 2 of 3/);
    await user.keyboard("{Home}");
    expect(announced()).toMatch(/^Album 1 of 3/);
    await user.keyboard("{End}");
    expect(announced()).toMatch(/^Album 3 of 3/);
    await user.keyboard("{ArrowUp}");
    expect(announced()).toMatch(/^Album 2 of 3/);
  });

  it("marks previous disabled on the first album and next on the last, keeping focus", async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.getByRole("button", { name: "Previous album" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "Next album" }));
    await user.click(screen.getByRole("button", { name: "Next album" }));
    const next = screen.getByRole("button", { name: "Next album" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveFocus();
  });

  it("puts the current album on the turntable", async () => {
    const user = userEvent.setup();
    const { onPutOnTurntable } = setup();
    await user.click(screen.getByRole("button", { name: "Next album" }));
    await user.click(screen.getByRole("button", { name: "Put on the turntable" }));
    expect(onPutOnTurntable).toHaveBeenCalledWith("id1");
  });

  it("offers no turntable action without a handler", () => {
    setup(albums, { onPutOnTurntable: undefined });
    expect(screen.queryByRole("button", { name: "Put on the turntable" })).toBeNull();
  });

  it("opens the sleeve of the current album from its cover", async () => {
    const user = userEvent.setup();
    const { onOpen } = setup();
    await user.click(screen.getByRole("button", { name: "Open the sleeve of Alpha" }));
    expect(onOpen).toHaveBeenCalledWith("id0");
  });

  it("keeps a valid album when the shelf gets shorter", () => {
    const { rerender, onOpen, onPutOnTurntable } = setup();
    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "End" });
    expect(announced()).toMatch(/^Album 3 of 3/);

    rerender(
      <Owned albums={albums.slice(0, 2)} start={2} register={() => () => undefined} onOpen={onOpen} onPutOnTurntable={onPutOnTurntable} />,
    );
    expect(announced()).toMatch(/^Album 2 of 2/);
  });
});

describe("CrateView is controlled (R3-6)", () => {
  const controlled = (index: number, onFlipTo = vi.fn()) => {
    const handlers = { onOpen: vi.fn(), onPutOnTurntable: vi.fn() };
    const props = { albums, register: () => () => undefined, ...handlers, onFlipTo };
    const view = render(<CrateView {...props} index={index} />);
    return { ...view, ...handlers, onFlipTo, again: (next: number) => view.rerender(<CrateView {...props} index={next} />) };
  };

  it("shows the album at the index it is given, and announces it", () => {
    controlled(2);

    expect(lines()[1]).toBe("Charlie, Artist 2, Guest");
    expect(announced()).toBe("Album 3 of 3: Charlie, Artist 2, Guest");
    expect(screen.getByRole("button", { name: "Put on the turntable" })).toBeInTheDocument();
  });

  it("flips only by asking: a key calls onFlipTo with the new index and the crate stays on the album it was given until it is given another", async () => {
    const user = userEvent.setup();
    const { onFlipTo, again, onPutOnTurntable } = controlled(1);

    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(onFlipTo).toHaveBeenLastCalledWith(2);
    expect(lines()[1]).toBe("Bravo, Artist 1, Guest");
    await user.click(screen.getByRole("button", { name: "Previous album" }));
    expect(onFlipTo).toHaveBeenLastCalledWith(0);
    expect(lines()[1]).toBe("Bravo, Artist 1, Guest");

    again(2);
    expect(lines()[1]).toBe("Charlie, Artist 2, Guest");
    expect(screen.queryByText("Bravo")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Put on the turntable" }));
    expect(onPutOnTurntable).toHaveBeenCalledWith("id2");
  });

  it("the arrows, Home and End ask for the same indexes, and a flip that would not move asks for nothing", () => {
    const { onFlipTo } = controlled(1);
    const next = screen.getByRole("button", { name: "Next album" });

    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(onFlipTo).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(next, { key: "Home" });
    expect(onFlipTo).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(next, { key: "End" });
    expect(onFlipTo).toHaveBeenLastCalledWith(2);
    onFlipTo.mockClear();
    fireEvent.keyDown(next, { key: "Enter" });
    expect(onFlipTo).not.toHaveBeenCalled();
  });

  it("an index past the end is the last album, and never asks to change it", () => {
    const { onFlipTo } = controlled(9);

    expect(announced()).toMatch(/^Album 3 of 3/);
    expect(onFlipTo).not.toHaveBeenCalled();
  });

  it("is not reset by the album as a React key: an album changed from outside keeps the cover button mounted, so focus stays on it", () => {
    const { again } = controlled(0);
    const cover = screen.getByRole("button", { name: /open the sleeve of alpha/i });
    cover.focus();

    again(1);

    expect(screen.getByRole("button", { name: /open the sleeve of bravo/i })).toBe(cover);
    expect(cover).toHaveFocus();
  });
});

const at = (scale: number, face: "pixel" | "accessible" = "pixel") => textMetricsValue(scale, face);

function setupLaid(
  over: Partial<CrateProps> = {},
  value: TextMetricsValue = at(2),
) {
  const handlers = { onOpen: vi.fn(), onPutOnTurntable: vi.fn() };
  const view = render(
    <TextMetricsContext.Provider value={value}>
      <CrateView albums={albums} register={() => () => undefined} index={0} onFlipTo={() => undefined} {...handlers} {...over} />
    </TextMetricsContext.Provider>,
  );
  return { ...handlers, ...view, crate: view.container.querySelector<HTMLElement>(".crate")! };
}

const follows = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("CrateView layout", () => {
  it("lays the rows out in order, with Try again and the History key beside the flip keys", () => {
    const { container, crate } = setupLaid({
      keys: <button type="button">History</button>,
      status: { text: "Spotify could not be reached.", role: "alert" },
      onRetry: () => undefined,
    });
    const counter = container.querySelector(".crate__counter")!;
    const title = container.querySelector(".crate__title")!;
    const cover = screen.getByRole("button", { name: /open the sleeve of alpha/i });
    const previous = screen.getByRole("button", { name: "Previous album" });
    const next = screen.getByRole("button", { name: "Next album" });
    const history = screen.getByRole("button", { name: "History" });
    const retry = screen.getByRole("button", { name: "Try again" });
    const put = screen.getByRole("button", { name: "Put on the turntable" });
    const status = container.querySelector(".crate__status")!;

    for (const [before, after] of [
      [counter, title],
      [title, cover],
      [cover, previous],
      [previous, next],
      [next, history],
      [history, retry],
      [retry, put],
      [put, status],
    ] as const) {
      expect(follows(before, after)).toBe(true);
    }
    // row 1 holds the flip keys, History and Try again; row 2 holds only the turntable key
    for (const key of [next, history, retry]) expect(key.parentElement).toBe(previous.parentElement);
    expect(put.parentElement).not.toBe(previous.parentElement);
    expect(crate).toContainElement(status as HTMLElement);
  });

  it("offers Try again only when it can help and a handler is given", () => {
    setupLaid({ status: { text: "Slow down.", role: "alert" } });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("reserves the status line, so the cover never moves", () => {
    const quiet = setupLaid();
    const statusLine = quiet.container.querySelector(".crate__status")!;
    expect(statusLine).toBeEmptyDOMElement();
    const cover = quiet.crate.style.getPropertyValue("--crate-cover");
    quiet.unmount();

    const busy = setupLaid({ status: { text: "Refreshing your shelf…", role: "status" } });

    expect(busy.container.querySelector(".crate__status")).not.toBeEmptyDOMElement();
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing your shelf…");
    expect(busy.crate.style.getPropertyValue("--crate-cover")).toBe(cover);
  });

  it.each([
    [2, "pixel", "90"],
    [3, "pixel", "110"],
    [2, "accessible", "86"],
  ] as const)("sizes the cover from the text metrics (%sx, %s: %s)", (scale, face, size) => {
    const { crate } = setupLaid({}, at(scale, face));

    expect(crate.style.getPropertyValue("--crate-cover")).toBe(size);
  });

  it.each([
    [2, "pixel"],
    [3, "pixel"],
    [4, "pixel"],
    [2, "accessible"],
    [3, "accessible"],
    [4, "accessible"],
  ] as const)("draws the cover on the side of crateCoverRect (%sx, %s)", (scale, face) => {
    const { crate } = setupLaid({}, at(scale, face));

    // the trip's origin is the button's picture: the cover button less its 1 px border on each side (R3-5)
    expect(Number(crate.style.getPropertyValue("--crate-cover"))).toBe(crateCoverRect(at(scale, face).metrics).w + 2);
  });


  it("shows the counter, and the title with the artists, as two lines, each a FitLine of its own (R3-9)", () => {
    const { container } = setupLaid();

    expect(lines()).toEqual(["Album 1 of 3", "Alpha, Artist 0, Guest"]);
    // no third line for the artists
    expect(container.querySelector(".crate__artists")).toBeNull();
    for (const line of LINES) {
      expect(container.querySelectorAll(line + " .fit-line")).toHaveLength(1);
      expect(container.querySelector(line)).toHaveClass("placed");
    }
    // two FitLines in the crate, no more: the status line is empty and the live region is plain text
    expect(container.querySelectorAll(".crate .fit-line")).toHaveLength(2);
  });

  it("the live region is still one sentence, in one element (R3-9; a pin)", () => {
    const { container } = setupLaid();
    const live = container.querySelectorAll("[aria-live]");

    expect(live).toHaveLength(1);
    expect(live[0]!.textContent).toBe("Album 1 of 3: Alpha, Artist 0, Guest");
    expect(live[0]).toHaveAttribute("aria-atomic", "true");
  });

  it("none of the two lines is in the live region or speaks by itself, so a flip is said once (R3-9)", () => {
    const { container } = setupLaid();
    const live = container.querySelector("[aria-live]")!;

    expect(container.querySelectorAll(".crate .fit-line")).toHaveLength(2);
    for (const line of LINES) {
      expect(live).not.toContainElement(container.querySelector(line));
      expect(container.querySelector(line)!.closest("[aria-live]")).toBeNull();
    }
    expect(container.querySelectorAll("[role=status], [role=alert]")).toHaveLength(0);
  });

  describe("a line moves only when it does not fit by itself (R3-9)", () => {
    afterEach(() => vi.restoreAllMocks());
    /** jsdom has no layout: a box of 172 px, and a text 5 px a letter. */
    const measured = () => {
      vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(172);
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        return { width: (this.textContent ?? "").length * 5 } as DOMRect;
      });
    };
    const long = "A title that is far too long to fit on a line of the crate at any scale";

    it("a title that does not fit moves alone: the counter stays put", () => {
      measured();
      setupLaid({ albums: [{ ...albums[0]!, title: long }, ...albums.slice(1)] });

      expect(LINES.map(lineState)).toEqual(["fits", expect.not.stringMatching(/^(fits|missing)$/)]);
    });

    it("artists that do not fit make the title line move, and only it: the counter stays put", () => {
      measured();
      setupLaid({ albums: [{ ...albums[0]!, artists: [long, "Guest"] }, ...albums.slice(1)] });

      expect(LINES.map(lineState)).toEqual(["fits", expect.not.stringMatching(/^(fits|missing)$/)]);
    });

    it("when both fit, none moves", () => {
      measured();
      setupLaid();

      expect(LINES.map(lineState)).toEqual(["fits", "fits"]);
    });
  });
});

describe("CrateView places every rect by crateLayout (R3-7)", () => {
  /** The crate's own box is the panel's inner box, so a rect on the device is placed less its corner. */
  const ORIGIN = { x: panelRects.shelf.x + PANEL_EDGE, y: panelRects.shelf.y + PANEL_EDGE };
  const inBox = (r: Rect): Rect => ({ x: r.x - ORIGIN.x, y: r.y - ORIGIN.y, w: r.w, h: r.h });
  const placedRect = (element: Element): Rect => {
    const style = (element as HTMLElement).style;
    const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
    return { x: x!, y: y!, w: w!, h: h! };
  };
  const SETS = [
    [3, "pixel"],
    [3, "accessible"],
    [2, "pixel"],
    [4, "pixel"],
    [2, "accessible"],
    [4, "accessible"],
  ] as const;
  const all = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".placed")].map((el) => [el.className, placedRect(el)] as const);

  it.each(SETS)("places the counter, the title with the artists, the cover, the ledge, the two key rows and the status line where the layout says (%sx, %s)", (scale, face) => {
    const value = at(scale, face);
    const layout = crateLayout(value.metrics);
    const { container } = setupLaid({ keys: <button type="button">History</button> }, value);
    const keyRows = [...container.querySelectorAll(".crate__keys")];

    for (const [index, line] of LINES.entries()) {
      expect(placedRect(container.querySelector(line)!)).toEqual(
        inBox({ x: ORIGIN.x, y: layout.linesY[index]!, w: 172, h: value.metrics.line }),
      );
    }
    expect(placedRect(container.querySelector(".crate__cover")!)).toEqual(inBox(layout.button));
    expect(placedRect(container.querySelector(".crate__ledge")!)).toEqual(inBox(layout.ledge));
    expect(keyRows.map(placedRect)).toEqual(
      layout.keyRowsY.map((y) => inBox({ x: ORIGIN.x, y, w: 172, h: value.metrics.key })),
    );
    expect(placedRect(container.querySelector(".crate__status")!)).toEqual(
      inBox({ x: ORIGIN.x, y: layout.statusY, w: 172, h: value.metrics.line }),
    );
  });

  it.each(SETS)("the two lines, the keys and the status line are boxes of the panel's inner width, centred on the cover as the picture shows (%sx, %s; a pin)", (scale, face) => {
    const value = at(scale, face);
    const { container } = setupLaid({ keys: <button type="button">History</button> }, value);
    const cover = placedRect(container.querySelector(".crate__cover")!);
    const boxes = [".crate__counter", ".crate__title", ".crate__keys", ".crate__status"].flatMap((selector) =>
      [...container.querySelectorAll(selector)].map(placedRect),
    );

    expect(boxes).toHaveLength(5);
    for (const box of boxes) {
      expect(box.w).toBe(172);
      expect(box.x + box.w / 2).toBe(cover.x + cover.w / 2);
    }
  });

  it("is as tall as the panel's inner box, 223 art px, and every part of it is placed", () => {
    const { crate, container } = setupLaid();

    expect(crate.style.getPropertyValue("--crate-h")).toBe("223");
    const parts = ".crate__counter, .crate__title, .crate__cover, .crate__ledge, .crate__keys, .crate__status";
    expect(container.querySelectorAll(parts)).toHaveLength(7);
    for (const part of container.querySelectorAll(parts)) {
      expect(part).toHaveClass("placed");
    }
  });

  it.each(SETS)("showing or clearing the status or error line moves no other element (%sx, %s)", (scale, face) => {
    const quiet = setupLaid({}, at(scale, face));
    const before = all(quiet.container);
    expect(before.length).toBeGreaterThan(6);
    quiet.unmount();

    for (const status of [
      { text: "Refreshing your shelf…", role: "status" },
      { text: "Spotify could not be reached.", role: "alert" },
    ] as const) {
      const busy = setupLaid({ status, onRetry: () => undefined }, at(scale, face));
      expect(all(busy.container)).toEqual(before);
      busy.unmount();
    }
  });

  it("shows no sleeve behind the last album, one behind the one before it, and two otherwise", () => {
    const many: ShelfAlbum[] = ["A", "B", "C", "D"].map((title, index) => ({
      id: `m${index}`,
      title,
      artists: ["Artist"],
      total_tracks: 1,
      image_url: null,
    }));
    const behind = (index: number, list = many) => {
      const view = setupLaid({ albums: list, index });
      const count = view.container.querySelectorAll(".crate__behind").length;
      view.unmount();
      return count;
    };

    expect([0, 1, 2, 3].map((index) => behind(index))).toEqual([2, 2, 1, 0]);
    expect(behind(0, many.slice(0, 2))).toBe(1);
    expect(behind(0, many.slice(0, 1))).toBe(0);
  });

  it("places the sleeves behind at the layout's offsets, nearer one last so that it lies over the farther one, and hides them from assistive technology", () => {
    const value = at(3, "pixel");
    const layout = crateLayout(value.metrics);
    const { container } = setupLaid({}, value);
    const behind = [...container.querySelectorAll(".crate__behind")];

    expect(behind.map(placedRect)).toEqual([layout.behind[1], layout.behind[0]].map(inBox));
    expect(behind.map((el) => el.getAttribute("data-depth"))).toEqual(["2", "1"]);
    for (const el of behind) expect(el).toHaveAttribute("aria-hidden", "true");
    // under the cover: they come before the button in the page
    const cover = container.querySelector(".crate__cover")!;
    for (const el of behind) expect(follows(el, cover)).toBe(true);
  });
});

describe("CrateView covers (G3 F20)", () => {
  // Covers asked for stay asked for, for the session: each test has a shelf of its own.
  const shelf = (name: string): ShelfAlbum[] =>
    ["Alpha", "Bravo", "Charlie", "Delta"].map((title, index) => ({
      id: `id${index}`,
      title,
      artists: ["Artist"],
      total_tracks: 1,
      image_url: `https://i.scdn.co/${name}/${index}`,
    }));
  const requested: string[] = [];

  beforeEach(() => {
    requested.length = 0;
    vi.stubGlobal(
      "Image",
      class {
        decode = () => Promise.resolve();
        set src(url: string) {
          requested.push(url);
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("the crate flip has a cover on every frame: the cover is not lazy and is decoded with the frame", () => {
    setup(shelf("frame"));

    const cover = document.querySelector("img.sleeve-button__cover")!;
    expect(cover).not.toHaveAttribute("loading");
    expect(cover).toHaveAttribute("decoding", "sync");
  });

  it("asks for the covers either side of the one on show ahead of the flip, and again after it", async () => {
    const user = userEvent.setup();
    setup(shelf("ahead"));
    // the one on show too: its sleeve in the flip is a new element, and one not held was a frame late (an empty sleeve)
    expect(requested).toEqual(["https://i.scdn.co/ahead/0", "https://i.scdn.co/ahead/1"]);

    await user.click(screen.getByRole("button", { name: "Next album" }));

    expect(requested).toContain("https://i.scdn.co/ahead/0");
    expect(requested).toContain("https://i.scdn.co/ahead/2");
  });
});


describe("CrateView flips with one sleeve passing over the other (R2-D1, variant A)", () => {
  const FLIP_ALBUMS: ShelfAlbum[] = ["Alpha", "Bravo", "Charlie", "Delta"].map((title, index) => ({
    id: `f${index}`,
    title,
    artists: [`Artist ${index}`],
    total_tracks: 1,
    image_url: `https://i.scdn.co/flip/${index}`,
  }));
  const ORIGIN = { x: panelRects.shelf.x + PANEL_EDGE, y: panelRects.shelf.y + PANEL_EDGE };
  const lip = () => document.querySelector<HTMLElement>(".crate__lip");
  const sleeve = () => document.querySelector<HTMLElement>(".crate__sleeve");
  const movingUrl = () => sleeve()?.querySelector("img")?.getAttribute("src") ?? null;
  const underUrl = () => document.querySelector(".crate__cover img")?.getAttribute("src") ?? null;
  /** What the two lines say, as the one sentence of the live region. */
  const shown = () => {
    const [counter, title] = lines();
    return `${counter}: ${title}`;
  };
  const drop = () => Number(sleeve()!.style.getPropertyValue("--drop"));
  const placedRect = (element: Element): Rect => {
    const style = (element as HTMLElement).style;
    const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
    return { x: x!, y: y!, w: w!, h: h! };
  };

  /** A crate on its own clock: `tick` moves it on by one tick of the 12 fps loop. */
  function flipping(start = 1, value: TextMetricsValue = at(3), reducedMotion = false, list = FLIP_ALBUMS) {
    const scheduler = new ManualScheduler();
    const indexes: number[] = [];
    function Spy(props: Omit<CrateProps, "index" | "onFlipTo"> & { start: number }) {
      const [index, setIndex] = useState(props.start);
      indexes.push(index);
      return <CrateView {...props} index={index} onFlipTo={setIndex} motion={{ scheduler, reducedMotion }} />;
    }
    const view = render(
      <TextMetricsContext.Provider value={value}>
        <Spy albums={list} start={start} register={() => () => undefined} onOpen={vi.fn()} onPutOnTurntable={vi.fn()} />
      </TextMetricsContext.Provider>,
    );
    const tick = () => act(() => scheduler.advance(FRAME_MS, FRAME_MS));
    const next = () => userEvent.setup().click(screen.getByRole("button", { name: "Next album" }));
    const previous = () => userEvent.setup().click(screen.getByRole("button", { name: "Previous album" }));
    return { ...view, scheduler, tick, next, previous, value };
  }

  it("next: the leaving sleeve drops over the arriving cover, which is in place from the first frame, and both are mounted on every frame", async () => {
    const { next, tick } = flipping(1);
    expect(lip()).toBeNull();

    await next();

    const seen: [string | null, string | null][] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      seen.push([movingUrl(), underUrl()]);
      tick();
    }
    // the leaving album (Bravo, index 1) moves; the arriving one (Charlie, index 2) is under it from the first frame
    expect(seen).toEqual(Array(6).fill(["https://i.scdn.co/flip/1", "https://i.scdn.co/flip/2"]));
    expect(lip()).toBeNull();
    expect(underUrl()).toBe("https://i.scdn.co/flip/2");
  });

  it("previous: the arriving sleeve rises over the cover of the album that was current, which stays in place", async () => {
    const { previous, tick } = flipping(2);

    await previous();

    const seen: [string | null, string | null][] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      seen.push([movingUrl(), underUrl()]);
      tick();
    }
    // the arriving album (Bravo, index 1) moves; the leaving one (Charlie, index 2) is in place under it
    expect(seen).toEqual(Array(6).fill(["https://i.scdn.co/flip/1", "https://i.scdn.co/flip/2"]));
    expect(underUrl()).toBe("https://i.scdn.co/flip/1");
  });

  it("drops the sleeve as the prototype does, 10, 28, 52, 76, 96 and 108 px at the gif's 108 px picture; previous is the reverse", async () => {
    const forward = flipping(1);
    await forward.next();
    const down: number[] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      down.push(drop());
      forward.tick();
    }
    forward.unmount();

    const backward = flipping(2);
    await backward.previous();
    const up: number[] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      up.push(drop());
      backward.tick();
    }

    expect(down).toEqual([10, 28, 52, 76, 96, 108]);
    expect(up).toEqual([...down].reverse());
  });

  it("clips the sleeve at the lip: a box as wide as the cover button, from its top to the ledge's top row, under the ledge", async () => {
    const { next, value } = flipping(1);
    const layout = crateLayout(value.metrics);
    await next();

    const box = placedRect(lip()!);
    const inBox = (r: Rect) => ({ x: r.x - ORIGIN.x, y: r.y - ORIGIN.y, w: r.w, h: r.h });

    // from the button's top through the ledge's top row: one row under the button, where the ledge begins
    expect(box).toEqual(inBox({ x: layout.button.x, y: layout.button.y, w: layout.button.w, h: layout.button.h + 1 }));
    expect(layout.ledge.y + 1).toBe(layout.button.y + layout.button.h + 1);
    // the lip is drawn after the cover and before the ledge: the ledge lies over it, so the sleeve goes behind it
    const cover = document.querySelector(".crate__cover")!;
    const ledge = document.querySelector(".crate__ledge")!;
    expect(follows(cover, lip()!)).toBe(true);
    expect(follows(lip()!, ledge)).toBe(true);
  });

  it("never scales a cover: the sleeve is the button's size on every frame, and a cover is an img, with no canvas and no transform", async () => {
    const { next, tick, container, value } = flipping(1);
    const side = crateLayout(value.metrics).cover;
    await next();

    for (let frame = 0; frame < 6; frame += 1) {
      expect(container.querySelector<HTMLElement>(".crate")!.style.getPropertyValue("--crate-cover")).toBe(String(side));
      expect(sleeve()!.getAttribute("style")).not.toMatch(/transform|scale|width|height/);
      expect(container.querySelectorAll("canvas")).toHaveLength(0);
      for (const img of container.querySelectorAll("img")) {
        expect(img).toHaveAttribute("decoding", "sync");
        expect(img).not.toHaveAttribute("loading");
        expect(img.getAttribute("style")).toBeNull();
      }
      tick();
    }
  });

  it("neither sleeve moves sideways on any frame: the lip, the button and the sleeve keep their column", async () => {
    const { next, tick } = flipping(1);
    await next();
    const columns = new Set<string>();

    for (let frame = 0; frame < 6; frame += 1) {
      const button = document.querySelector<HTMLElement>(".crate__cover")!;
      columns.add(
        [placedRect(lip()!).x, placedRect(lip()!).w, placedRect(button).x, placedRect(button).w, sleeve()!.style.getPropertyValue("--x") || "none"].join(" "),
      );
      tick();
    }

    expect(columns.size).toBe(1);
  });

  it("the counter and the title with the artists change together on the last frame, with the live region; the cover's name is already the album it opens (R3-9)", async () => {
    const { next, tick } = flipping(1);
    await next();
    const frames: (string | null)[][] = [];

    for (let frame = 0; frame < 6; frame += 1) {
      frames.push([...lines(), announced(), screen.getByRole("button", { name: /open the sleeve of/i }).getAttribute("aria-label")!]);
      tick();
    }

    // the album being left (Bravo, 2 of 4) on frames 1 to 5, whole: no line is ahead of the others
    for (const frame of frames.slice(0, 5)) {
      expect(frame).toEqual(["Album 2 of 4", "Bravo, Artist 1", "Album 2 of 4: Bravo, Artist 1", "Open the sleeve of Charlie"]);
    }
    // the album it goes to (Charlie, 3 of 4) on the sixth, and the sentence with it
    expect(frames[5]).toEqual(["Album 3 of 4", "Charlie, Artist 2", "Album 3 of 4: Charlie, Artist 2", "Open the sleeve of Charlie"]);
    expect(lines()).toEqual(["Album 3 of 4", "Charlie, Artist 2"]);
  });

  it("the two lines change together on the last frame of a previous flip as well", async () => {
    const { previous, tick } = flipping(2);
    await previous();
    const frames: (string | null)[][] = [];

    for (let frame = 0; frame < 6; frame += 1) {
      frames.push([...lines(), announced()]);
      tick();
    }

    for (const frame of frames.slice(0, 5)) expect(frame).toEqual(["Album 3 of 4", "Charlie, Artist 2", "Album 3 of 4: Charlie, Artist 2"]);
    expect(frames[5]).toEqual(["Album 2 of 4", "Bravo, Artist 1", "Album 2 of 4: Bravo, Artist 1"]);
  });

  it("the sleeves behind the cover do not move during a flip, and their number changes on the last frame, with the title", async () => {
    // from Bravo (index 1 of 4: two behind) to Charlie (index 2: one behind)
    const { next, tick } = flipping(1);
    await next();
    const counts: number[] = [];
    const places: string[] = [];

    for (let frame = 0; frame < 6; frame += 1) {
      counts.push(document.querySelectorAll(".crate__behind").length);
      places.push([...document.querySelectorAll(".crate__behind")].map((el) => (el as HTMLElement).getAttribute("style")).join("|"));
      tick();
    }

    expect(counts).toEqual([2, 2, 2, 2, 2, 1]);
    // the two that are there until the last frame stay where they are
    expect(new Set(places.slice(0, 5)).size).toBe(1);
  });

  it("acts on the album the crate is going to from the press on, so a quick press never puts the one it leaves on the turntable", async () => {
    const onOpen = vi.fn();
    const onPutOnTurntable = vi.fn();
    const scheduler = new ManualScheduler();
    function Owner() {
      const [index, setIndex] = useState(1);
      return (
        <CrateView
          albums={FLIP_ALBUMS}
          index={index}
          onFlipTo={setIndex}
          onOpen={onOpen}
          onPutOnTurntable={onPutOnTurntable}
          register={() => () => undefined}
          motion={{ scheduler, reducedMotion: false }}
        />
      );
    }
    const user = userEvent.setup();
    render(<Owner />);

    await user.click(screen.getByRole("button", { name: "Next album" }));
    await user.click(screen.getByRole("button", { name: "Put on the turntable" }));
    expect(onPutOnTurntable).toHaveBeenLastCalledWith("f2");
    await user.click(screen.getByRole("button", { name: /open the sleeve of/i }));
    expect(onOpen).toHaveBeenLastCalledWith("f2");
    for (let frame = 0; frame < 5; frame += 1) act(() => scheduler.advance(FRAME_MS, FRAME_MS));
    await user.click(screen.getByRole("button", { name: "Put on the turntable" }));
    expect(onPutOnTurntable).toHaveBeenLastCalledWith("f2");
  });

  it("the keys are unchanged, and at the first and the last album the key stays aria-disabled and nothing flips (a pin)", async () => {
    const user = userEvent.setup();
    const first = flipping(0);
    expect(screen.getByRole("button", { name: "Previous album" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "Previous album" }));
    expect(lip()).toBeNull();
    expect(shown()).toMatch(/^Album 1 of 4/);
    first.unmount();

    flipping(3);
    expect(screen.getByRole("button", { name: "Next album" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(lip()).toBeNull();
    expect(shown()).toMatch(/^Album 4 of 4/);
    expect(screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      expect.stringContaining("Open the sleeve of"),
      "Previous album",
      "Next album",
      "Put on the turntable",
    ]);
  });

  it("a press in the middle of a flip cuts it at once: the crate rests on the latest target and plays no second flip", async () => {
    const { next, tick } = flipping(0);
    await next();
    tick();
    tick();
    expect(lip()).not.toBeNull();

    await next();

    // the latest press, from the album it went to: index 2
    expect(lip()).toBeNull();
    expect(shown()).toBe("Album 3 of 4: Charlie, Artist 2");
    expect(underUrl()).toBe("https://i.scdn.co/flip/2");
    for (let frame = 0; frame < 10; frame += 1) tick();
    expect(lip()).toBeNull();
    expect(shown()).toBe("Album 3 of 4: Charlie, Artist 2");
  });

  it("an album changed from outside, as a trip's return does, stops a flip at once and plays none", async () => {
    const scheduler = new ManualScheduler();
    const props = { albums: FLIP_ALBUMS, register: () => () => undefined, onOpen: vi.fn(), onPutOnTurntable: vi.fn(), motion: { scheduler, reducedMotion: false } };
    const flips = vi.fn();
    const view = render(<CrateView {...props} index={1} onFlipTo={flips} />);

    view.rerender(<CrateView {...props} index={3} onFlipTo={flips} />);

    expect(lip()).toBeNull();
    expect(shown()).toMatch(/^Album 4 of 4/);
    expect(scheduler.pending).toBe(0);
  });

  it("under reduced motion a flip shows the arriving album at once, with its title, and no frame between", async () => {
    const { next } = flipping(1, at(3), true);

    await next();

    expect(lip()).toBeNull();
    expect(shown()).toBe("Album 3 of 4: Charlie, Artist 2");
    expect(underUrl()).toBe("https://i.scdn.co/flip/2");
  });

  it.each([
    [2, "pixel"],
    [3, "pixel"],
    [4, "pixel"],
    [2, "accessible"],
    [3, "accessible"],
    [4, "accessible"],
  ] as const)("every position and size of the flip is a whole art pixel on every frame, next and previous (%sx, %s)", async (scale, face) => {
    for (const direction of ["next", "previous"] as const) {
      const { next, previous, tick, unmount } = flipping(direction === "next" ? 1 : 2, at(scale, face));
      await (direction === "next" ? next() : previous());

      for (let frame = 0; frame < 6; frame += 1) {
        const numbers = [...Object.values(placedRect(lip()!)), drop()];
        for (const n of numbers) expect(Number.isInteger(n), `${direction} ${frame}`).toBe(true);
        tick();
      }
      unmount();
    }
  });

  describe("a cover that is not warm", () => {
    const requested: string[] = [];
    beforeEach(() => {
      requested.length = 0;
      vi.stubGlobal(
        "Image",
        class {
          decode = () => Promise.resolve();
          set src(url: string) {
            requested.push(url);
          }
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it("is asked for at the press, so that a jump by Home or End is fetched as early as it can be; a neighbour is already warm", async () => {
      // covers asked for stay asked for for the session, so this shelf has urls of its own
      const cold = FLIP_ALBUMS.map((album, index) => ({ ...album, image_url: `https://i.scdn.co/cold/${index}` }));
      const { tick } = flipping(1, at(3), false, cold);
      // Bravo's neighbours are asked for as soon as it is shown
      expect(requested).toEqual(expect.arrayContaining(["https://i.scdn.co/cold/0", "https://i.scdn.co/cold/2"]));
      expect(requested).not.toContain("https://i.scdn.co/cold/3");

      fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "End" });

      expect(requested).toContain("https://i.scdn.co/cold/3");
      for (let frame = 0; frame < 6; frame += 1) tick();
    });
  });
});
