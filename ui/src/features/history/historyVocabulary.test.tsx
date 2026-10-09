import { render } from "@testing-library/react";

import {
  stateFromAnswers,
  stateFromFailure,
  UNNAMED_ALBUM,
  UNNAMED_TRACK,
  type HistoryViewState,
} from "./historyState";
import { HistoryView } from "./HistoryView";

// The app-shell spec: user-facing text uses "shelf", "side", "needle" and
// "runout", and never "playlist"; nothing on screen should look like a queue.
const FORBIDDEN = /playlist|queue/i;

/** Every word the user can read or hear from the view, including accessible names. */
function userFacingText(container: HTMLElement): string {
  const attributes = [...container.querySelectorAll("[aria-label], [title], [alt]")].flatMap(
    (element) => ["aria-label", "title", "alt"].map((name) => element.getAttribute(name) ?? ""),
  );
  return [container.textContent ?? "", ...attributes].join("\n");
}

const album = {
  album_id: "a1",
  title: "Alpha",
  artists: ["Artist"],
  completed_at: "2026-10-08T12:00:00Z",
};
const play = { title: "Opening", artists: ["Artist"], played_at: "2026-10-08T12:00:00Z" };
const failure = {
  code: "STORAGE",
  message: "The history is unavailable.",
  retryable: true,
} as const;

const ready = stateFromAnswers([play], [album], "UTC");

const STATES: Record<string, HistoryViewState> = {
  loading: { kind: "loading" },
  empty: { kind: "empty" },
  "unavailable (retryable)": stateFromFailure({ kind: "loading" }, failure),
  "unavailable (not retryable)": stateFromFailure(
    { kind: "loading" },
    { ...failure, retryable: false },
  ),
  "ready, both lists": ready,
  "ready, albums only": stateFromAnswers([], [album], "UTC"),
  "ready, plays only": stateFromAnswers([play], [], "UTC"),
  "ready, unnamed album and track": stateFromAnswers(
    [{ ...play, title: "" }],
    [{ ...album, title: null, artists: [] }],
    "UTC",
  ),
  "ready, refresh failed": stateFromFailure(ready, failure),
};

describe("history vocabulary", () => {
  it("covers every kind of state the view can be in", () => {
    const kinds = new Set(Object.values(STATES).map((state) => state.kind));

    expect(kinds).toEqual(new Set(["loading", "empty", "ready", "unavailable"]));
  });

  it.each(Object.keys(STATES))("%s never says playlist or queue", (name) => {
    const { container } = render(<HistoryView state={STATES[name]!} onRetry={() => undefined} />);

    expect(userFacingText(container)).not.toMatch(FORBIDDEN);
  });

  it.each(Object.keys(STATES))("%s says something to read", (name) => {
    const { container } = render(<HistoryView state={STATES[name]!} onRetry={() => undefined} />);

    expect(userFacingText(container).trim().length).toBeGreaterThan("Listening history".length);
  });

  it("uses the shelf vocabulary for the two lists", () => {
    const { container } = render(<HistoryView state={ready} onRetry={() => undefined} />);

    expect(container.textContent).toContain("Heard in full");
    expect(container.textContent).toContain("Recently played");
  });

  it("keeps the neutral copy for unnamed entries free of the forbidden words", () => {
    expect(`${UNNAMED_ALBUM} ${UNNAMED_TRACK}`).not.toMatch(FORBIDDEN);
  });

  it("would notice a forbidden word, in text and in an accessible name", () => {
    const named = stateFromAnswers([{ ...play, title: "Road trip playlist" }], [], "UTC");
    const text = render(<HistoryView state={named} onRetry={() => undefined} />);
    expect(userFacingText(text.container)).toMatch(FORBIDDEN);
    text.unmount();

    const labelled = document.createElement("div");
    labelled.innerHTML = '<ul aria-label="Up next in the queue"></ul>';
    expect(userFacingText(labelled)).toMatch(FORBIDDEN);
  });
});
