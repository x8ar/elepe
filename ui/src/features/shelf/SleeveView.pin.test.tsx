import { render, screen } from "@testing-library/react";

import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import { SleeveView } from "./SleeveView";

const sides = (tracks: number): AlbumSidesView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["Artist"],
  image_url: null,
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: tracks * 200_000,
      tracks: Array.from({ length: tracks }, (_, n) => ({ title: `A${n + 1}`, duration_ms: 200_000 })),
    },
  ],
});

describe("the open sleeve keeps its pager where it is (G3 F18)", () => {
  it.each([2, 40])("is the panel's inner height, so the pager and the key rows do not move (%i tracks)", (tracks) => {
    render(
      <TextMetricsContext.Provider value={textMetricsValue(2, "pixel")}>
        <SleeveView state={{ kind: "open", sides: sides(tracks) }} onClose={() => undefined} />
      </TextMetricsContext.Provider>,
    );

    const section = screen.getByRole("region", { name: "Alpha" });
    // 223, the full-height panel's inner box (R3-7), as a literal and as the constant the view reads
    expect(PANEL_INNER_HEIGHT).toBe(223);
    expect(section.style.getPropertyValue("--panel-h")).toBe("223");
    expect(section).toHaveClass("sleeve--open");
  });
});
