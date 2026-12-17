import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import type { HistoryViewState, PlayEntry } from "./historyState";
import { PANEL_INNER_HEIGHT } from "./historyPaging";
import { HistoryView } from "./HistoryView";

const play = (n: number): PlayEntry => ({
  key: `play-${n}`,
  title: `Track ${String(n).padStart(2, "0")}`,
  artists: "Artist",
  at: "2026-12-12T15:04:05.000Z",
  when: "Dec 12, 2026, 3:04 PM",
  short: "15:04",
});

const many: HistoryViewState = {
  kind: "ready",
  albums: [],
  plays: Array.from({ length: 23 }, (_, n) => play(n)),
  problem: null,
};

describe("the history keeps its pager where it is (G3 F18)", () => {
  it("is as tall as the panel less the Back key and its gap on every page, so the pager row has the same y", async () => {
    const user = userEvent.setup();
    const value = textMetricsValue(2, "pixel");
    render(
      <TextMetricsContext.Provider value={value}>
        <HistoryView state={many} onRetry={() => undefined} />
      </TextMetricsContext.Provider>,
    );
    const heights: string[] = [];
    const section = screen.getByRole("region", { name: "Listening history" });

    for (let page = 0; page < 3; page += 1) {
      heights.push(section.style.getPropertyValue("--panel-h"));
      await user.click(screen.getByRole("button", { name: "Next page" }));
    }

    const { key, gap } = value.metrics;
    // the full-height panel's 223 (R3-7) less the Back key and its gap, the same on every page
    expect(PANEL_INNER_HEIGHT).toBe(223);
    expect(new Set(heights)).toEqual(new Set([String(223 - key - gap)]));
  });
});
