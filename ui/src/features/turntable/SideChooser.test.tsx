import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SideChooser } from "./SideChooser";
import { fourSides, sides, twoSides } from "./testFixtures";

function setup(over: Partial<React.ComponentProps<typeof SideChooser>> = {}) {
  const onChoose = vi.fn();
  render(<SideChooser sides={fourSides} current={0} onChoose={onChoose} {...over} />);
  return { onChoose };
}

describe("SideChooser", () => {
  it("groups the sides by disc, in order", () => {
    setup();

    const disc1 = screen.getByRole("group", { name: "Disc 1" });
    const disc2 = screen.getByRole("group", { name: "Disc 2" });
    expect(within(disc1).getAllByRole("button")).toHaveLength(2);
    expect(within(disc1).getByRole("button", { name: /^side a/i })).toBeInTheDocument();
    expect(within(disc1).getByRole("button", { name: /^side b/i })).toBeInTheDocument();
    expect(within(disc2).getAllByRole("button")).toHaveLength(2);
    expect(within(disc2).getByRole("button", { name: /^side c/i })).toBeInTheDocument();
    expect(within(disc2).getByRole("button", { name: /^side d/i })).toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(2);
  });

  it("uses buttons, not radios, so no side is chosen by moving to it", () => {
    setup();

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(4);
  });

  it("marks the side on the platter as current and no other", () => {
    setup({ current: 2 });

    expect(screen.getByRole("button", { name: /^side c/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    for (const name of [/^side a/i, /^side b/i, /^side d/i]) {
      expect(screen.getByRole("button", { name })).not.toHaveAttribute("aria-current");
    }
  });

  it("marks nothing as current when no side is on the platter", () => {
    setup({ current: null });

    expect(screen.getAllByRole("button")).toHaveLength(4);
    expect(document.querySelector("[aria-current]")).toBeNull();
  });

  it("shows how long a side is, and a blank side as blank and disabled", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup({ sides, current: 0 });

    // the key shows its letter; the name carries the length
    expect(screen.getByRole("button", { name: "Side A 15:00" })).toHaveTextContent(/^A$/);
    const blank = screen.getByRole("button", { name: /side b, blank/i });
    expect(blank).toBeDisabled();
    await user.click(blank);

    expect(onChoose).not.toHaveBeenCalled();
  });

  it("reports the index of the side pressed, and the button", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup();

    await user.click(screen.getByRole("button", { name: /^side c/i }));
    await user.click(screen.getByRole("button", { name: /^side b/i }));

    expect(onChoose).toHaveBeenCalledTimes(2);
    expect(onChoose).toHaveBeenNthCalledWith(
      1,
      2,
      screen.getByRole("button", { name: /^side c/i }),
    );
    expect(onChoose).toHaveBeenNthCalledWith(
      2,
      1,
      screen.getByRole("button", { name: /^side b/i }),
    );
  });

  it("lets the side on the platter be chosen again", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup({ sides: twoSides, current: 1 });

    await user.click(screen.getByRole("button", { name: /^side b/i }));

    expect(onChoose).toHaveBeenCalledWith(1, expect.any(HTMLButtonElement));
  });

  it("chooses with Enter or Space, and Tab walks the sides without choosing", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup();

    await user.tab();
    await user.tab();
    expect(screen.getByRole("button", { name: /^side b/i })).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard(" ");

    expect(onChoose).toHaveBeenCalledTimes(2);
    expect(onChoose).toHaveBeenNthCalledWith(1, 1, expect.any(HTMLButtonElement));
    expect(onChoose).toHaveBeenNthCalledWith(2, 2, expect.any(HTMLButtonElement));
  });

  it("sends nothing for the arrow keys, Home or End", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup();
    screen.getByRole("button", { name: /^side b/i }).focus();

    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowLeft}{ArrowUp}{Home}{End}");

    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^side b/i })).toHaveFocus();
  });
});
