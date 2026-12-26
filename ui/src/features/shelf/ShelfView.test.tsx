import { render, screen, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import userEvent from "@testing-library/user-event";

import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { ShelfAlbum } from "../../ipc/bindings/ShelfAlbum";
import { reduceMotion, restoreMotion } from "../turntable/testFixtures";
import { ShelfView } from "./ShelfView";
import type { ShelfViewState, SleeveState } from "./shelfState";
import type { ShownAlbum } from "./shelfStore";

// A flip is six ticks of the step clock; these cases are about which album the crate shows, so they run under reduced
// motion, where the final frame comes at once.
beforeEach(() => reduceMotion());
afterEach(() => restoreMotion());

const albums: ShelfAlbum[] = [
  {
    id: "a1",
    title: "Alpha",
    artists: ["First Artist", "Second Artist"],
    total_tracks: 9,
    image_url: "https://i.scdn.co/image/a1",
  },
  { id: "b2", title: "Bravo", artists: ["Solo"], total_tracks: 1, image_url: null },
];

const shelf = (over: Partial<Extract<ShelfViewState, { kind: "shelf" }>> = {}): ShelfViewState => ({
  kind: "shelf",
  albums,
  stale: false,
  refreshing: false,
  problem: null,
  ...over,
});

const sides: AlbumSidesView = {
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist"],
  image_url: "https://i.scdn.co/image/a1",
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: 450_000,
      tracks: [
        { title: "Opening", duration_ms: 245_000 },
        { title: "Closing", duration_ms: 205_000 },
      ],
    },
    { label: "B", disc: 1, blank: true, duration_ms: 0, tracks: [] },
  ],
};

/** The shelf store owns the album on show (R3-6); the view is given it and asks to change it, as this does. */
function Owned(props: Omit<ComponentProps<typeof ShelfView>, "shown" | "onFlipTo">) {
  const [shown, setShown] = useState<ShownAlbum | null>(null);
  return <ShelfView {...props} shown={shown} onFlipTo={(index) => setShown({ id: albums[index]!.id, index })} />;
}

function setup(state: ShelfViewState, sleeve: SleeveState = { kind: "closed" }) {
  const handlers = { onRefresh: vi.fn(), onOpen: vi.fn(), onCloseSleeve: vi.fn() };
  const view = render(<Owned state={state} sleeve={sleeve} {...handlers} />);
  return { ...handlers, ...view };
}

describe("ShelfView states", () => {
  it("loading: says the shelf is loading", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/loading your shelf/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("logged out: asks for a login instead of showing an empty shelf", () => {
    setup({ kind: "logged_out" });

    expect(screen.getByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(screen.queryByText(/shelf is empty/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("empty: says so and explains how albums arrive", () => {
    setup(shelf({ albums: [] }));

    expect(screen.getByText(/your shelf is empty/i)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("populated: shows the first album as a large cover with title, artists and track count", () => {
    setup(shelf());

    const crate = screen.getByRole("group", { name: /crate/i });
    expect(crate).toHaveTextContent("Album 1 of 2: Alpha, First Artist, Second Artist");
    expect(within(crate).getByRole("button", { name: /alpha/i })).toHaveTextContent("9 tracks");
    expect(within(crate).queryByText("Bravo")).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("tells a single track from several", async () => {
    const user = userEvent.setup();
    setup(shelf());

    await user.click(screen.getByRole("button", { name: "Next album" }));

    expect(screen.getByRole("button", { name: /bravo/i })).toHaveTextContent("1 track");
    expect(screen.getByRole("button", { name: /bravo/i })).not.toHaveTextContent("1 tracks");
  });

  it("fresh: shows no stale notice", () => {
    setup(shelf({ stale: false }));

    expect(screen.queryByText(/not been refreshed/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("stale: shows the saved shelf and says it is not refreshed", () => {
    setup(shelf({ stale: true }));

    expect(screen.getByRole("status")).toHaveTextContent(/has not been refreshed/i);
    expect(screen.getByRole("group", { name: /crate/i })).toBeInTheDocument();
  });

  it("refreshing: says so while keeping the sleeves visible", () => {
    setup(shelf({ stale: true, refreshing: true }));

    expect(screen.getByRole("status")).toHaveTextContent(/refreshing your shelf/i);
    expect(screen.getByRole("group", { name: /crate/i })).toBeInTheDocument();
  });

  it("a failed refresh: explains it, keeps the sleeves and offers another try when retryable", async () => {
    const user = userEvent.setup();
    const { onRefresh } = setup(
      shelf({ stale: true, problem: { message: "Spotify did not answer. Check your internet.", retryable: true, paused: false } }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Spotify did not answer. Check your internet.");
    expect(screen.getByRole("group", { name: /crate/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("a failed refresh that cannot be retried offers no button", () => {
    setup(
      shelf({
        stale: true,
        problem: { message: "Your shelf could not be opened. Restart Elepé.", retryable: false, paused: false },
      }),
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });

  it("error: shows the message, with a retry only when it can help", async () => {
    const user = userEvent.setup();
    const retryable = setup({ kind: "error", message: "Spotify did not answer. Check your internet.", retryable: true });
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(retryable.onRefresh).toHaveBeenCalledTimes(1);
    retryable.unmount();

    setup({ kind: "error", message: "Your shelf could not be opened. Restart Elepé.", retryable: false });
    expect(screen.getByRole("alert")).toHaveTextContent(/your shelf could not be opened/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("a cover is decorative and only shown when the album has one", () => {
    const { container } = setup(shelf());

    const covers = container.querySelectorAll("img");
    expect(covers).toHaveLength(1);
    expect(covers[0]).toHaveAttribute("src", "https://i.scdn.co/image/a1");
    expect(covers[0]).toHaveAttribute("alt", "");
  });

  it.each<[string, ShelfViewState]>([
    ["loading", { kind: "loading" }],
    ["logged out", { kind: "logged_out" }],
    ["empty", shelf({ albums: [] })],
    ["populated", shelf({ stale: true, refreshing: true })],
    ["failed refresh", shelf({ problem: { message: "Slow down.", retryable: true, paused: false } })],
    ["error", { kind: "error", message: "Nope.", retryable: true }],
  ])("%s: never says playlist", (_label, state) => {
    const { container } = setup(state);

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});

describe("ShelfView during a quota pause", () => {
  const paused = {
    message: "Elepé asked Spotify too often. Try again later.",
    retryable: false,
    paused: true,
  };
  const duration = /\b(minute|hour|day)s?\b/i;

  it("a stored shelf: a quiet status that is not an alert, and its albums stay usable", async () => {
    const user = userEvent.setup();
    const { onOpen, container } = setup(shelf({ stale: true, problem: paused }));

    expect(screen.getByRole("status")).toHaveTextContent("Saved shelf, not refreshed.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(container.textContent).not.toContain(paused.message);
    expect(container.textContent).not.toMatch(duration);
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /alpha/i }));
    expect(onOpen).toHaveBeenCalledWith("a1");
  });

  it("an empty shelf: one paragraph that says when to come back", () => {
    const { container } = setup(shelf({ albums: [], stale: true, problem: paused }));

    const message = screen.getByRole("status");
    expect(message.tagName).toBe("P");
    expect(message).toHaveTextContent(
      "Spotify is not answering more requests for now. Open Elepé later to fill your shelf.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/your shelf is empty/i)).not.toBeInTheDocument();
    expect(container.textContent).not.toContain(paused.message);
    expect(container.textContent).not.toMatch(duration);
  });

  it.each<[string, ShelfViewState]>([
    ["another error, stored shelf", shelf({ stale: true, problem: { message: "Slow down.", retryable: true, paused: false } })],
    ["another error, empty shelf", shelf({ albums: [], problem: { message: "Slow down.", retryable: true, paused: false } })],
    ["a successful refresh, stored shelf", shelf()],
    ["a successful refresh, empty shelf", shelf({ albums: [] })],
  ])("%s: shows no paused text", (_name, state) => {
    const { container } = setup(state);

    expect(container.textContent).not.toMatch(/not refreshed\.|not answering more requests/i);
  });
});

describe("ShelfView sleeves", () => {
  it("opens the sleeve of the album on show from the keyboard", async () => {
    const user = userEvent.setup();
    const { onOpen } = setup(shelf());

    await user.tab();
    expect(screen.getByRole("button", { name: /alpha/i })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowRight}");
    await user.keyboard(" ");

    expect(onOpen.mock.calls).toEqual([["a1"], ["b2"]]);
  });

  it("shows the sides of the open sleeve with track lengths", () => {
    setup(shelf(), { kind: "open", sides });

    const sleeve = screen.getByRole("region", { name: /alpha/i });
    expect(within(sleeve).getByRole("heading", { name: /side a/i })).toHaveTextContent("7:30");
    const side = within(sleeve).getByRole("list", { name: /side a/i });
    expect(within(side).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Opening4:05",
      "Closing3:25",
    ]);
    expect(within(sleeve).getByText(/side b is blank/i)).toBeInTheDocument();
  });

  it("says the sleeve is opening, and when it cannot be opened", () => {
    const loading = setup(shelf(), { kind: "loading", albumId: "a1" });
    expect(screen.getByRole("status")).toHaveTextContent(/opening the sleeve/i);
    loading.unmount();

    setup(shelf(), { kind: "error", albumId: "a1", message: "That album is not on your shelf. Choose another one." });
    expect(screen.getByRole("alert")).toHaveTextContent("That album is not on your shelf. Choose another one.");
  });

  it("closes with the button and returns focus to the sleeve that was opened", async () => {
    const user = userEvent.setup();
    const onCloseSleeve = vi.fn();
    const handlers = { onRefresh: vi.fn(), onOpen: vi.fn(), onCloseSleeve };
    const { rerender } = render(
      <ShelfView state={shelf()} sleeve={{ kind: "closed" }} {...handlers} />,
    );
    await user.click(screen.getByRole("button", { name: /alpha/i }));
    rerender(<ShelfView state={shelf()} sleeve={{ kind: "open", sides }} {...handlers} />);
    expect(screen.getByRole("heading", { name: "Alpha" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: /close sleeve/i }));
    expect(onCloseSleeve).toHaveBeenCalledTimes(1);
    rerender(<ShelfView state={shelf()} sleeve={{ kind: "closed" }} {...handlers} />);

    expect(screen.getByRole("button", { name: /alpha/i })).toHaveFocus();
  });

  it("closes with Escape", async () => {
    const user = userEvent.setup();
    const { onCloseSleeve } = setup(shelf(), { kind: "open", sides });

    await user.keyboard("{Escape}");

    expect(onCloseSleeve).toHaveBeenCalledTimes(1);
  });

  it("sides never say playlist", () => {
    const { container } = setup(shelf(), { kind: "open", sides });

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});

describe("ShelfView putting a record on the turntable", () => {
  const withPut = (sleeve: SleeveState, onPutOnTurntable?: (albumId: string) => void) => {
    const handlers = { onRefresh: vi.fn(), onOpen: vi.fn(), onCloseSleeve: vi.fn() };
    return render(
      <ShelfView
        state={shelf()}
        sleeve={sleeve}
        onPutOnTurntable={onPutOnTurntable}
        {...handlers}
      />,
    );
  };

  it("offers it on an open sleeve and reports the album", async () => {
    const user = userEvent.setup();
    const onPut = vi.fn();
    withPut({ kind: "open", sides }, onPut);

    await user.click(screen.getByRole("button", { name: "Put it on the turntable" }));

    expect(onPut).toHaveBeenCalledTimes(1);
    expect(onPut).toHaveBeenCalledWith("a1");
  });

  it("is not offered when the shelf has no turntable to put records on", () => {
    withPut({ kind: "open", sides });

    expect(screen.queryByRole("button", { name: /put it on/i })).not.toBeInTheDocument();
  });

  it("is not offered for an album whose sides are all blank", () => {
    const blank: AlbumSidesView = {
      ...sides,
      sides: [{ label: "A", disc: 1, blank: true, duration_ms: 0, tracks: [] }],
    };
    withPut({ kind: "open", sides: blank }, vi.fn());

    expect(screen.queryByRole("button", { name: /put it on/i })).not.toBeInTheDocument();
  });

  it("is not offered while the sleeve is opening or cannot be opened", () => {
    const loading = withPut({ kind: "loading", albumId: "a1" }, vi.fn());
    expect(screen.queryByRole("button", { name: /put it on/i })).not.toBeInTheDocument();
    loading.unmount();

    withPut({ kind: "error", albumId: "a1", message: "Gone." }, vi.fn());
    expect(screen.queryByRole("button", { name: /put it on/i })).not.toBeInTheDocument();
  });
});

describe("ShelfView layout", () => {
  it("hides the Your shelf heading from sight and keeps it for assistive technology", () => {
    setup(shelf());

    expect(screen.getByRole("heading", { name: "Your shelf" })).toHaveClass("sr-only");
  });

  it("puts the key it is given in the crate's first key row, and Try again beside it", () => {
    const handlers = { onRefresh: vi.fn(), onOpen: vi.fn(), onCloseSleeve: vi.fn() };
    render(
      <ShelfView
        state={shelf({ problem: { message: "Spotify did not answer. Check your internet.", retryable: true, paused: false } })}
        sleeve={{ kind: "closed" }}
        keys={<button type="button">History</button>}
        {...handlers}
      />,
    );

    const next = screen.getByRole("button", { name: "Next album" });
    expect(screen.getByRole("button", { name: "History" }).parentElement).toBe(next.parentElement);
    expect(screen.getByRole("button", { name: "Try again" }).parentElement).toBe(next.parentElement);
  });

  it("keeps the key it is given reachable when there is no crate to hold it", () => {
    const handlers = { onRefresh: vi.fn(), onOpen: vi.fn(), onCloseSleeve: vi.fn() };
    render(
      <ShelfView
        state={shelf({ albums: [] })}
        sleeve={{ kind: "closed" }}
        keys={<button type="button">History</button>}
        {...handlers}
      />,
    );

    expect(screen.getByText(/your shelf is empty/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "History" })).toBeInTheDocument();
  });

  it("replaces the crate with the open sleeve while the crate stays mounted, hidden", () => {
    const { container } = setup(shelf(), { kind: "open", sides });

    expect(screen.getByRole("region", { name: /alpha/i })).toBeVisible();
    const crate = container.querySelector(".crate")!;
    expect(crate).toBeInTheDocument();
    expect(crate.closest("[hidden]")).not.toBeNull();
  });

  it("shows the crate and no sleeve once the sleeve is closed", () => {
    const { container } = setup(shelf());

    expect(container.querySelector(".crate")!.closest("[hidden]")).toBeNull();
    expect(screen.queryByRole("region", { name: /alpha/i })).toBeNull();
  });
});

describe("ShelfView and something else that failed", () => {
  const down = "Spotify did not answer. Check your internet.";
  const cases: [string, ShelfViewState][] = [
    ["a crate", shelf()],
    ["an empty shelf", shelf({ albums: [] })],
    ["a shelf that could not load", { kind: "error", message: down, retryable: false }],
  ];
  const own: [string, ShelfViewState][] = [
    ["a crate", shelf({ problem: { message: down, retryable: true, paused: false } })],
    ["an empty shelf", shelf({ albums: [], problem: { message: down, retryable: true, paused: false } })],
    ["a shelf that could not load", { kind: "error", message: down, retryable: true }],
  ];

  function withOther(state: ShelfViewState) {
    const handlers = { onRefresh: vi.fn(), onRetryOther: vi.fn() };
    render(
      <ShelfView
        state={state}
        sleeve={{ kind: "closed" }}
        onOpen={vi.fn()}
        onCloseSleeve={vi.fn()}
        {...handlers}
      />,
    );
    return handlers;
  }

  it.each(cases)("%s: its one Try again asks again for the other thing", async (_name, state) => {
    const user = userEvent.setup();
    const { onRefresh, onRetryOther } = withOther(state);

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onRetryOther).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it.each(own)("%s: its own Try again comes first, and is still the only one", async (_name, state) => {
    const user = userEvent.setup();
    const { onRefresh, onRetryOther } = withOther(state);

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRetryOther).not.toHaveBeenCalled();
  });

  it("offers no Try again when nothing failed anywhere", () => {
    render(
      <ShelfView state={shelf()} sleeve={{ kind: "closed" }} onRefresh={vi.fn()} onOpen={vi.fn()} onCloseSleeve={vi.fn()} />,
    );

    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
