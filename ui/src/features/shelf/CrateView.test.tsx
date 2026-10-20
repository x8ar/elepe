import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CrateView } from "./CrateView";
import type { ShelfAlbum } from "./shelfState";

const albums: ShelfAlbum[] = ["Alpha", "Bravo", "Charlie"].map((title, index) => ({
  id: `id${index}`,
  title,
  artists: [`Artist ${index}`, "Guest"],
  total_tracks: index + 1,
  image_url: index === 0 ? "https://i.scdn.co/image/a" : null,
}));

function setup(list = albums, over: Partial<Parameters<typeof CrateView>[0]> = {}) {
  const handlers = { onOpen: vi.fn(), onPutOnTurntable: vi.fn() };
  const view = render(
    <CrateView albums={list} register={() => () => undefined} {...handlers} {...over} />,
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
      <CrateView albums={albums.slice(0, 2)} register={() => () => undefined} onOpen={onOpen} onPutOnTurntable={onPutOnTurntable} />,
    );
    expect(announced()).toMatch(/^Album 2 of 2/);
  });
});
