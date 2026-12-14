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
  over: { value?: TextMetricsValue; sessionShown?: boolean; put?: boolean } = {},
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
        sessionShown={over.sessionShown}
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
    // 2x pixel: capacity 86 = heading 14 + 4 tracks of 16 + 8 left over
    expect(sleeveCapacity(m)).toBe(86);
    setup(album(6, 2));

    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4"]);
    expect(screen.getByRole("heading", { name: /side a/i })).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // a side that goes on to another page repeats its heading
    expect(tracksShown()).toEqual(["A5", "A6", "B1"]);
    expect(screen.getAllByRole("heading", { name: /side [ab]/i }).map((h) => h.textContent)).toEqual([
      "Side A 20:00",
      "Side B 6:40",
    ]);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(tracksShown()).toEqual(["B2"]);
    expect(screen.getByText(/side c is blank/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toHaveAttribute("aria-disabled", "true");
  });

  it("holds fewer tracks per page while the session block is above the shelf", () => {
    setup(album(6, 2), { sessionShown: true });

    // 2x pixel: the session block takes 66 art px, leaving 20 for a heading and one track
    expect(tracksShown()).toEqual(["A1"]);
  });

  it("holds more tracks per page at 3x", () => {
    setup(album(6, 2), { value: textMetricsValue(3, "pixel") });

    // 3x pixel: capacity 111; both sides fit one page and the blank side C goes on to the next
    expect(tracksShown()).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "B1", "B2"]);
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
