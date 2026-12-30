import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import {
  TextMetricsContext,
  textMetricsValue,
  type TextMetricsValue,
} from "../window/TextMetricsContext";
import { sleeveCapacity } from "./crateLayout";
import type { SleeveState } from "./shelfState";
import { SleeveView } from "./SleeveView";

const track = (title: string) => ({ title, duration_ms: 200_000 });

/** Side A has `a` tracks, side B `b`, and side C is blank. */
const album = (a: number, b: number): AlbumSidesView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist", "Second Artist"],
  image_url: null,
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: a * 200_000,
      tracks: Array.from({ length: a }, (_, n) => track(`A${n + 1}`)),
    },
    {
      label: "B",
      disc: 1,
      blank: false,
      duration_ms: b * 200_000,
      tracks: Array.from({ length: b }, (_, n) => track(`B${n + 1}`)),
    },
    { label: "C", disc: 2, blank: true, duration_ms: 0, tracks: [] },
  ],
});

function setup(
  sides: AlbumSidesView,
  over: { value?: TextMetricsValue; put?: boolean; onOpenSpotify?: (albumId: string) => Promise<void> } = {},
) {
  const onClose = vi.fn();
  const onPutOnTurntable = vi.fn();
  const state: SleeveState = { kind: "open", sides };
  const view = render(
    <TextMetricsContext.Provider value={over.value ?? textMetricsValue(2, "pixel")}>
      <SleeveView
        state={state}
        onClose={onClose}
        onPutOnTurntable={over.put === false ? undefined : onPutOnTurntable}
        onOpenSpotify={over.onOpenSpotify}
      />
    </TextMetricsContext.Provider>,
  );
  return { onClose, onPutOnTurntable, ...view };
}

/** The tracks on the page, in order, across the side headings. */
const tracksShown = () =>
  screen.queryAllByRole("listitem").map((item) => within(item).getByRole("group").getAttribute("aria-label"));

describe("SleeveView", () => {
  it("shows the title and the artists as lines, each a FitLine", () => {
    setup(album(2, 2));

    const sleeve = screen.getByRole("region", { name: "Alpha" });
    expect(within(sleeve).getByRole("group", { name: "Alpha" })).toBeInTheDocument();
    expect(within(sleeve).getByRole("group", { name: "First Artist, Second Artist" })).toBeInTheDocument();
  });

  it("pages the sides as groups: a page holds what the capacity allows and opens with its side's heading", async () => {
    const user = userEvent.setup();
    const m = textMetricsValue(2, "pixel").metrics;
    // 2x pixel: capacity 147 (R5-4) = heading 14 + 2 of air, then 8 tracks of 16 (144 of 147)
    expect(sleeveCapacity(m)).toBe(147);
    setup(album(14, 6));

    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"]);
    expect(screen.getByRole("heading", { name: /side a/i })).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // a side that goes on to another page repeats its heading; side B then opens on the same page: 2 px of air above
    // its heading (and 2 below it) make 112 + 2 + 16 + 16 = 146 of 147, so its first track fits and its second does not
    expect(tracksShown()).toEqual(["A9", "A10", "A11", "A12", "A13", "A14", "B1"]);
    expect(screen.getAllByRole("heading", { name: /side [ab]/i }).map((h) => h.textContent)).toEqual([
      "Side A 46:40",
      "Side B 20:00",
    ]);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(tracksShown()).toEqual(["B2", "B3", "B4", "B5", "B6"]);
    expect(screen.getByText(/side c is blank/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toHaveAttribute("aria-disabled", "true");
  });

  it("holds the tracks that the whole panel allows at 2x, with no session block above it", () => {
    setup(album(14, 6));

    // 2x pixel: 147 art px for the sides, a heading (14 and 2 of air) and eight tracks (16 each) of side A
    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"]);
  });

  it("holds all of a 4-track side A and a 2-track side B on page 1, with room for a third track of B (R5-4)", () => {
    // 2x pixel, capacity 147: side A is 16 + 4 * 16 = 80; side B opens after it for 2 + 16 and 16 a track, so three
    // tracks end at 146 (before R5-4 the capacity was 131 and B's heading 14: 78 + 14 + 16 * 2 = 124 held two)
    setup(album(4, 6));

    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "B1", "B2", "B3"]);
  });

  it("holds more tracks per page at 3x", () => {
    setup(album(14, 6), { value: textMetricsValue(3, "pixel") });

    // 3x pixel: capacity 167; a heading (9 and 2 of air) and fourteen tracks (11 each) of side A fit one page
    expect(tracksShown()).toEqual(Array.from({ length: 14 }, (_, n) => `A${n + 1}`));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });

  it("has one key row: Close at the left, then Put it on beside it (R5-11, R5-12)", async () => {
    const user = userEvent.setup();
    const { onClose, onPutOnTurntable, container } = setup(album(2, 2));
    const put = screen.getByRole("button", { name: "Put it on the turntable" });
    const close = screen.getByRole("button", { name: "Close sleeve" });

    expect(container.querySelectorAll(".sleeve__keys")).toHaveLength(1);
    expect(put.parentElement).toBe(close.parentElement);
    expect(put.parentElement).toHaveClass("sleeve__keys");
    // the document order follows the row, so Tab and a screen reader read it left to right
    expect(close.compareDocumentPosition(put) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...put.parentElement!.children]).toEqual([close, put]);
    // the visible words are short and lead the accessible names
    expect(put).toHaveTextContent(/^Put it on$/);
    expect(close).toHaveTextContent(/^Close$/);
    expect(screen.queryByRole("button", { name: "Put on the turntable" })).toBeNull();
    await user.click(put);
    await user.click(close);
    expect(onPutOnTurntable).toHaveBeenCalledWith("a1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("tabs through the pager keys, then Close, then Put it on (R5-11, R5-12)", () => {
    setup(album(14, 6));

    const names = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(names).toEqual(["Previous page", "Next page", "Close sleeve", "Put it on the turntable"]);
  });

  it("offers no turntable key without a handler: the row holds Close alone", () => {
    const { container } = setup(album(2, 2), { put: false });

    expect(screen.queryByRole("button", { name: "Put it on the turntable" })).toBeNull();
    const close = screen.getByRole("button", { name: "Close sleeve" });
    expect(close.parentElement).toHaveClass("sleeve__keys");
    expect(close.parentElement!.children).toHaveLength(1);
    expect(container.querySelectorAll(".sleeve__keys")).toHaveLength(1);
  });

  it("offers no turntable key when nothing on the album is playable: the row holds Close alone", () => {
    const blank: AlbumSidesView = {
      ...album(0, 0),
      sides: [{ label: "A", disc: 1, blank: true, duration_ms: 0, tracks: [] }],
    };
    setup(blank);

    expect(screen.queryByRole("button", { name: "Put it on the turntable" })).toBeNull();
    expect(screen.getByRole("button", { name: "Close sleeve" }).parentElement!.children).toHaveLength(1);
  });

  it("reads each heading with a space between the side and its time (R5-3)", () => {
    setup(album(4, 2));

    const [heading] = screen.getAllByRole("heading", { name: /side a/i });
    expect(heading!.textContent).toBe("Side A 13:20");
    expect(heading).toHaveAccessibleName("Side A 13:20");
  });
});

describe("Spotify's logo on the open sleeve", () => {
  const MARK = { name: "Open Spotify" };

  it("is the last of the key row and opens this album", async () => {
    const onOpenSpotify = vi.fn(() => Promise.resolve());
    setup(album(2, 2), { onOpenSpotify });

    const mark = screen.getByRole("button", MARK);
    expect(mark.parentElement).toHaveClass("sleeve__keys");
    expect(mark.parentElement!.lastElementChild).toBe(mark);
    // White, on the dark panel.
    expect(mark.querySelector("img")!.src).toContain("logo-white");
    await userEvent.click(mark);

    expect(onOpenSpotify).toHaveBeenCalledExactlyOnceWith("a1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("tells of a browser that did not open in the line of the artists, until the next press", async () => {
    const answers = [() => Promise.reject(new Error("x")), () => new Promise<void>(() => undefined)];
    setup(album(2, 2), { onOpenSpotify: () => answers.shift()!() });

    await userEvent.click(screen.getByRole("button", MARK));

    expect(await screen.findByRole("alert")).toHaveTextContent("The browser did not open");
    expect(document.querySelector(".sleeve__artists .error-text")).toHaveTextContent("The browser did not open");
    expect(screen.queryByRole("group", { name: "First Artist, Second Artist" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", MARK));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "First Artist, Second Artist" })).toBeInTheDocument();
  });

  it("does not let an older failure speak over a newer press", async () => {
    let fail: (error: Error) => void = () => undefined;
    const answers = [new Promise<void>((_, reject) => (fail = reject)), Promise.resolve()];
    setup(album(2, 2), { onOpenSpotify: () => answers.shift()! });
    const mark = screen.getByRole("button", MARK);

    await userEvent.click(mark);
    await userEvent.click(mark);
    await act(async () => fail(new Error("late")));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
