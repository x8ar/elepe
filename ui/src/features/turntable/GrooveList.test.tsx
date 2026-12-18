import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { GrooveList } from "./GrooveList";
import { sides } from "./testFixtures";

const side = sides.sides[0]!;

function setup(over: Partial<React.ComponentProps<typeof GrooveList>> = {}) {
  const onChoose = vi.fn();
  render(<GrooveList side={side} current={1} onChoose={onChoose} {...over} />);
  return { onChoose };
}

describe("GrooveList", () => {
  it("lists the tracks of the side in order, each a button with its length", () => {
    setup();

    const list = screen.getByRole("list", { name: "Tracks on side A" });
    const buttons = within(list).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Opening"),
      expect.stringContaining("Middle"),
      expect.stringContaining("Closing"),
    ]);
    expect(buttons[0]).toHaveTextContent("5:00");
    expect(list.tagName).toBe("OL");
  });

  it("names each track key by its title and its length, a space apart, as a screen reader says it", () => {
    setup();

    expect(screen.getByRole("button", { name: /^opening/i })).toHaveAccessibleName("Opening 5:00");
  });

  it("names a track by its title and its length when the side is only shown, not chosen from", () => {
    setup({ preview: true });

    const list = screen.getByRole("list", { name: "Tracks on side A" });
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toMatch(/^Opening\s+5:00$/);
  });

  it("marks the cued track as current and no other", () => {
    setup({ current: 2 });

    expect(screen.getByRole("button", { name: /^closing/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("button", { name: /^opening/i })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: /^middle/i })).not.toHaveAttribute("aria-current");
  });

  it("marks no track as current when none is known", () => {
    setup({ current: null });

    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(document.querySelector("[aria-current]")).toBeNull();
  });

  it("reports the index of the track pressed, counting from zero, and the button", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup();

    await user.click(screen.getByRole("button", { name: /^opening/i }));
    await user.click(screen.getByRole("button", { name: /^closing/i }));

    expect(onChoose).toHaveBeenNthCalledWith(
      1,
      0,
      screen.getByRole("button", { name: /^opening/i }),
    );
    expect(onChoose).toHaveBeenNthCalledWith(
      2,
      2,
      screen.getByRole("button", { name: /^closing/i }),
    );
  });

  it("chooses with Enter, and the arrow keys send nothing", async () => {
    const user = userEvent.setup();
    const { onChoose } = setup();
    screen.getByRole("button", { name: /^middle/i }).focus();

    await user.keyboard("{ArrowDown}{ArrowUp}{ArrowRight}{Home}{End}");
    expect(onChoose).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");

    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(1, expect.any(HTMLButtonElement));
  });
});
