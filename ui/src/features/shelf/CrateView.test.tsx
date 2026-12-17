import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";

import { TextMetricsContext, textMetricsValue, type TextMetricsValue } from "../window/TextMetricsContext";
import { CrateView } from "./CrateView";
import { crateCoverRect } from "./crateLayout";
import type { ShelfAlbum } from "./shelfState";

const albums: ShelfAlbum[] = ["Alpha", "Bravo", "Charlie"].map((title, index) => ({
  id: `id${index}`,
  title,
  artists: [`Artist ${index}`, "Guest"],
  total_tracks: index + 1,
  image_url: index === 0 ? "https://i.scdn.co/image/a" : null,
}));

type CrateProps = Parameters<typeof CrateView>[0];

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

describe("CrateView", () => {
  it("shows one album at a time", () => {
    setup();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Bravo")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("announces the album as 'Album 1 of 3: title, artist' and follows the flip", async () => {
    const user = userEvent.setup();
    setup();
    expect(announced()).toBe("Album 1 of 3: Alpha, Artist 0, Guest");

    await user.click(screen.getByRole("button", { name: "Next album" }));

    expect(announced()).toBe("Album 2 of 3: Bravo, Artist 1, Guest");
    expect(screen.getByText("Bravo")).toBeInTheDocument();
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

    expect(screen.getByText("Charlie")).toBeInTheDocument();
    expect(announced()).toBe("Album 3 of 3: Charlie, Artist 2, Guest");
    expect(screen.getByRole("button", { name: "Put on the turntable" })).toBeInTheDocument();
  });

  it("flips only by asking: a key calls onFlipTo with the new index and the crate stays on the album it was given until it is given another", async () => {
    const user = userEvent.setup();
    const { onFlipTo, again, onPutOnTurntable } = controlled(1);

    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(onFlipTo).toHaveBeenLastCalledWith(2);
    expect(screen.getByText("Bravo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous album" }));
    expect(onFlipTo).toHaveBeenLastCalledWith(0);
    expect(screen.getByText("Bravo")).toBeInTheDocument();

    again(2);
    expect(screen.getByText("Charlie")).toBeInTheDocument();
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
    const announce = container.querySelector(".crate__announce")!;
    const cover = screen.getByRole("button", { name: /open the sleeve of alpha/i });
    const previous = screen.getByRole("button", { name: "Previous album" });
    const next = screen.getByRole("button", { name: "Next album" });
    const history = screen.getByRole("button", { name: "History" });
    const retry = screen.getByRole("button", { name: "Try again" });
    const put = screen.getByRole("button", { name: "Put on the turntable" });
    const status = container.querySelector(".crate__status")!;

    for (const [before, after] of [
      [announce, cover],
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


  it("announces the album in a hidden live region and shows the same line as a FitLine", () => {
    const { container } = setupLaid();
    const line = container.querySelector(".crate__announce")!;

    expect(announced()).toBe("Album 1 of 3: Alpha, Artist 0, Guest");
    expect(line.querySelector(".fit-line")).toHaveAttribute(
      "aria-label",
      "Album 1 of 3: Alpha, Artist 0, Guest",
    );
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
    expect(requested).toEqual(["https://i.scdn.co/ahead/1"]);

    await user.click(screen.getByRole("button", { name: "Next album" }));

    expect(requested).toContain("https://i.scdn.co/ahead/0");
    expect(requested).toContain("https://i.scdn.co/ahead/2");
  });
});


describe("CrateView marks a flip, and only a flip, for the slide (R3-5)", () => {
  const controlled = (index: number) => {
    const props = { albums, register: () => () => undefined, onOpen: vi.fn(), onPutOnTurntable: vi.fn(), onFlipTo: vi.fn() };
    const view = render(<CrateView {...props} index={index} />);
    return { ...view, ...props, again: (next: number) => view.rerender(<CrateView {...props} index={next} />) };
  };
  const page = () => document.querySelector<HTMLElement>(".crate__page")!;

  afterEach(() => vi.useRealTimers());

  it("has no mark when it is shown, and none for an album changed from outside", () => {
    const { again } = controlled(0);
    expect(page()).not.toHaveAttribute("data-flip");

    again(2);
    expect(page()).toHaveAttribute("data-direction");
    expect(page()).not.toHaveAttribute("data-flip");
    again(1);
    expect(page()).not.toHaveAttribute("data-flip");
  });

  it("a flip key marks the page it flips to, with the direction of the flip", async () => {
    const user = userEvent.setup();
    const { again, onFlipTo } = controlled(1);

    await user.click(screen.getByRole("button", { name: "Next album" }));
    expect(onFlipTo).toHaveBeenLastCalledWith(2);
    again(2);
    expect(page()).toHaveAttribute("data-flip");
    expect(page()).toHaveAttribute("data-direction", "next");

    await user.click(screen.getByRole("button", { name: "Previous album" }));
    again(1);
    expect(page()).toHaveAttribute("data-flip");
    expect(page()).toHaveAttribute("data-direction", "previous");
  });

  it("the arrows, Home and End mark the flip too", () => {
    const { again } = controlled(1);

    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "End" });
    again(2);
    expect(page()).toHaveAttribute("data-flip");
    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "Home" });
    again(0);
    expect(page()).toHaveAttribute("data-flip");
  });

  it("the end of the slide takes the mark off, and so does a slide the browser cancelled (the panel was hidden)", () => {
    const { again } = controlled(0);
    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "ArrowRight" });
    again(1);
    expect(page()).toHaveAttribute("data-flip");

    fireEvent.animationEnd(page());
    expect(page()).not.toHaveAttribute("data-flip");

    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "ArrowRight" });
    again(2);
    expect(page()).toHaveAttribute("data-flip");
    page().dispatchEvent(new Event("animationcancel"));
    return waitFor(() => expect(page()).not.toHaveAttribute("data-flip"));
  });

  it("with no event at all (reduced motion, or the panel hidden before the slide began) the mark goes by itself after the slide", () => {
    vi.useFakeTimers();
    const { again } = controlled(0);
    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "ArrowRight" });
    again(1);
    expect(page()).toHaveAttribute("data-flip");

    act(() => vi.advanceTimersByTime(300));
    expect(page()).toHaveAttribute("data-flip");
    act(() => vi.advanceTimersByTime(200));

    expect(page()).not.toHaveAttribute("data-flip");
  });

  it("an album changed from outside takes the mark off at once, so a trip's return never slides", () => {
    const { again } = controlled(0);
    fireEvent.keyDown(screen.getByRole("button", { name: "Next album" }), { key: "ArrowRight" });
    again(1);
    expect(page()).toHaveAttribute("data-flip");

    again(2);

    expect(page()).not.toHaveAttribute("data-flip");
  });
});
