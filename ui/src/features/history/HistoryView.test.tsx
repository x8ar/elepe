import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { HeardAlbumEntry, HistoryViewState, PlayEntry } from "./historyState";
import { UNNAMED_ALBUM } from "./historyState";
import { HistoryView } from "./HistoryView";

const heard = (over: Partial<HeardAlbumEntry> = {}): HeardAlbumEntry => ({
  key: "a1|2026-10-08T12:00:00.000Z",
  title: "Alpha",
  artists: "First Artist, Second Artist",
  at: "2026-10-08T12:00:00.000Z",
  when: "Oct 8, 2026",
  short: "Oct 8",
  ...over,
});

const played = (over: Partial<PlayEntry> = {}): PlayEntry => ({
  key: "2026-10-08T15:04:05.000Z#0",
  title: "Opening",
  artists: "First Artist",
  at: "2026-10-08T15:04:05.000Z",
  when: "Oct 8, 2026, 3:04 PM",
  short: "Oct 8 15:04",
  ...over,
});

const ready = (
  over: Partial<Extract<HistoryViewState, { kind: "ready" }>> = {},
): HistoryViewState => ({
  kind: "ready",
  albums: [heard()],
  plays: [played()],
  problem: null,
  ...over,
});

function setup(state: HistoryViewState) {
  const onRetry = vi.fn();
  const view = render(<HistoryView state={state} onRetry={onRetry} />);
  return { onRetry, ...view };
}

describe("HistoryView states", () => {
  it("always names itself, whatever the state", () => {
    setup({ kind: "loading" });

    expect(
      screen.getByRole("heading", { name: "Listening history", level: 2 }),
    ).toBeInTheDocument();
  });

  it("loading: says the history is loading", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/loading your history/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("empty: explains where albums and tracks will appear, without lists", () => {
    setup({ kind: "empty" });

    expect(screen.getByText(/nothing has been played yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Heard in full" })).not.toBeInTheDocument();
  });

  it("unavailable and retryable: tells the user and offers to try again", async () => {
    const user = userEvent.setup();
    const { onRetry } = setup({ kind: "unavailable", message: "Try again soon.", retryable: true });

    expect(screen.getByRole("alert")).toHaveTextContent("Try again soon.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("unavailable and not retryable: tells the user and offers no retry", () => {
    setup({ kind: "unavailable", message: "It cannot be read.", retryable: false });

    expect(screen.getByRole("alert")).toHaveTextContent("It cannot be read.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("exposes the state for styling", () => {
    const { container } = setup({ kind: "empty" });

    expect(container.querySelector("[data-state]")).toHaveAttribute("data-state", "empty");
  });
});

describe("HistoryView lists", () => {
  it("shows the albums heard in full with their artists and the date", () => {
    setup(ready());

    const list = screen.getByRole("list", { name: "Heard in full" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Alpha");
    expect(items[0]).toHaveTextContent("First Artist, Second Artist");
    expect(within(list).getByText("Oct 8").closest("time")).toHaveAttribute(
      "datetime",
      "2026-10-08T12:00:00.000Z",
    );
  });

  it("shows the recent plays with their artists and the time", () => {
    setup(ready());

    const list = screen.getByRole("list", { name: "Recently played" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Opening");
    expect(items[0]).toHaveTextContent("First Artist");
    expect(within(list).getByText("Oct 8 15:04").closest("time")).toHaveAttribute(
      "datetime",
      "2026-10-08T15:04:05.000Z",
    );
  });

  it("the history time is short on screen and full in the accessible name", () => {
    setup(ready());

    for (const [short, full] of [
      ["Oct 8", "Oct 8, 2026"] as const,
      ["Oct 8 15:04", "Oct 8, 2026, 3:04 PM"] as const,
    ]) {
      const time = screen.getByText(short).closest("time")!;
      // What is seen is the short form, hidden from assistive technology; what is read is the full one.
      expect(screen.getByText(short)).toHaveAttribute("aria-hidden", "true");
      const spoken = within(time).getByText(full);
      expect(spoken).toHaveClass("sr-only");
      expect(spoken).not.toHaveAttribute("aria-hidden");
    }
  });


  it("keeps the order it was given, newest first", () => {
    setup(
      ready({
        plays: [
          played({ key: "k1", title: "Newest" }),
          played({ key: "k2", title: "Middle" }),
          played({ key: "k3", title: "Oldest" }),
        ],
        albums: [
          heard({ key: "k4", title: "Recent album" }),
          heard({ key: "k5", title: "Older album" }),
        ],
      }),
    );

    const plays = within(screen.getByRole("list", { name: "Recently played" })).getAllByRole(
      "listitem",
    );
    const albums = within(screen.getByRole("list", { name: "Heard in full" })).getAllByRole(
      "listitem",
    );
    expect(plays.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Newest"),
      expect.stringContaining("Middle"),
      expect.stringContaining("Oldest"),
    ]);
    expect(albums.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Recent album"),
      expect.stringContaining("Older album"),
    ]);
  });

  it("names an album that left the shelf with the neutral copy it was given", () => {
    setup(ready({ albums: [heard({ title: UNNAMED_ALBUM, artists: "" })] }));

    const item = within(screen.getByRole("list", { name: "Heard in full" })).getByRole("listitem");
    expect(item).toHaveTextContent(UNNAMED_ALBUM);
    expect(item).toHaveTextContent(/oct 8, 2026/i);
  });

  it("says so when no album was heard in full, and still lists the plays", () => {
    setup(ready({ albums: [] }));

    expect(screen.getByRole("heading", { name: "Heard in full" })).toBeInTheDocument();
    expect(screen.getByText(/no album has been heard in full yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Heard in full" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Recently played" })).toBeInTheDocument();
  });

  it("says so when nothing was played lately, and still lists the albums", () => {
    setup(ready({ plays: [] }));

    expect(screen.getByRole("heading", { name: "Recently played" })).toBeInTheDocument();
    expect(screen.getByText(/no track has been played lately/i)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Recently played" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Heard in full" })).toBeInTheDocument();
  });

  it("keeps the lists and shows a failed refresh as an alert with a retry", async () => {
    const user = userEvent.setup();
    const { onRetry } = setup(
      ready({ problem: { message: "Could not refresh.", retryable: true } }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Could not refresh.");
    expect(screen.getByRole("list", { name: "Heard in full" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Recently played" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("a failed refresh over the lists is one fitted line, the line the page budget reserves", () => {
    const message = "There is no valid Spotify session. Log in again.";
    setup(ready({ problem: { message, retryable: true } }));

    // spoken once, by the hidden alert; shown once, as a line that moves instead of wrapping
    expect(screen.getByRole("alert")).toHaveClass("sr-only");
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("group", { name: message })).toHaveClass("fit-line");
  });

  it("an unavailable history, with nothing else on the panel, shows its message as block text", () => {
    const message = "There is no valid Spotify session. Log in again.";
    setup({ kind: "unavailable", message, retryable: true });

    expect(screen.getByRole("alert")).not.toHaveClass("sr-only");
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("group", { name: message })).toBeNull();
  });

  it("offers no retry when the failure cannot be retried", () => {
    setup(ready({ problem: { message: "Could not refresh.", retryable: false } }));

    expect(screen.getByRole("alert")).toHaveTextContent("Could not refresh.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("shows no alert when nothing failed", () => {
    setup(ready());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
