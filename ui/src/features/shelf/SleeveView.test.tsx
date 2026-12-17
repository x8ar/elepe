import { render, screen, within } from "@testing-library/react";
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
  over: { value?: TextMetricsValue; put?: boolean } = {},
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
    // 2x pixel: capacity 131 (R3-7) = heading 14 + 7 tracks of 16 + 5 left over
    expect(sleeveCapacity(m)).toBe(131);
    setup(album(14, 6));

    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7"]);
    expect(screen.getByRole("heading", { name: /side a/i })).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // a side that goes on to another page repeats its heading
    expect(tracksShown()).toEqual(["A8", "A9", "A10", "A11", "A12", "A13", "A14"]);
    expect(screen.getAllByRole("heading", { name: /side [ab]/i }).map((h) => h.textContent)).toEqual([
      "Side A 46:40",
    ]);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(tracksShown()).toEqual(["B1", "B2", "B3", "B4", "B5", "B6"]);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/side c is blank/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toHaveAttribute("aria-disabled", "true");
  });

  it("holds the tracks that the whole panel allows at 2x, with no session block above it", () => {
    setup(album(14, 6));

    // 2x pixel: 131 art px for the sides, a heading (14) and seven tracks (16 each) of side A
    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7"]);
  });

  it("holds more tracks per page at 3x", () => {
    setup(album(14, 6), { value: textMetricsValue(3, "pixel") });

    // 3x pixel: capacity 156; a heading (9) and thirteen tracks (11 each) of side A fit one page
    expect(tracksShown()).toEqual(Array.from({ length: 13 }, (_, n) => `A${n + 1}`));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });

  it("has two key rows: Put on the turntable, then Close sleeve", async () => {
    const user = userEvent.setup();
    const { onClose, onPutOnTurntable } = setup(album(2, 2));
    const put = screen.getByRole("button", { name: "Put on the turntable" });
    const close = screen.getByRole("button", { name: "Close sleeve" });

    expect(put.parentElement).not.toBe(close.parentElement);
    expect(put.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(put.parentElement).toHaveClass("sleeve__keys");
    expect(close.parentElement).toHaveClass("sleeve__keys");
    await user.click(put);
    await user.click(close);
    expect(onPutOnTurntable).toHaveBeenCalledWith("a1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers no turntable key without a handler", () => {
    setup(album(2, 2), { put: false });

    expect(screen.queryByRole("button", { name: "Put on the turntable" })).toBeNull();
    expect(screen.getByRole("button", { name: "Close sleeve" })).toBeInTheDocument();
  });
});
