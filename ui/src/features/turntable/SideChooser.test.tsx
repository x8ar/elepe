import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TextMetricsContext, textMetricsValue } from "../window/TextMetricsContext";
import { KEY_SIDE_CHROME, textMetrics, type Face } from "../window/textMetrics";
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

describe("SideChooser on the art grid", () => {
  const SCALES = [2, 3, 4];
  const FACES: Face[] = ["pixel", "accessible"];

  /** The width, in art pixels, the chooser gives each key of each group (read from `--side-key`). */
  function widths(scale: number, face: Face, on = fourSides) {
    const { unmount } = render(
      <TextMetricsContext.Provider value={textMetricsValue(scale, face)}>
        <SideChooser sides={on} current={0} onChoose={() => undefined} />
      </TextMetricsContext.Provider>,
    );
    const root = document.querySelector<HTMLElement>(".turntable__choose--sides")!;
    const keys = [...root.querySelectorAll<HTMLElement>(".turntable__side")];
    const result = {
      key: root.style.getPropertyValue("--side-key"),
      count: keys.length,
      groups: [...root.querySelectorAll(".turntable__disc")].map((group) => group.children.length),
    };
    unmount();
    return result;
  }

  it("every side key has the same integer art px width at 2x to 4x in both faces", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const { key, count } = widths(scale, face);
        const m = textMetrics(scale, face);
        const widest = Math.max(...fourSides.sides.map((side) => m.width(side.label)));

        expect([scale, face, key]).toEqual([scale, face, String(Math.ceil(widest) + KEY_SIDE_CHROME)]);
        expect(Number.isInteger(Number(key))).toBe(true);
        // The width is one custom property on the row, so no key can differ from another.
        expect(count).toBe(4);
      }
    }
  });

  it("the A/B and C/D groups have equal widths and gaps", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const { key, groups } = widths(scale, face);
        const GAP = 2;
        const group = (n: number) => n * Number(key) + (n - 1) * GAP;

        expect(Number(key)).toBeGreaterThan(KEY_SIDE_CHROME);
        expect(groups).toEqual([2, 2]);
        expect(new Set(groups.map(group)).size).toBe(1);
        expect(Number.isInteger(group(2))).toBe(true);
      }
    }
  });

  it("a two-side album keeps the same key width", () => {
    for (const scale of SCALES) {
      for (const face of FACES) {
        const two = widths(scale, face, twoSides);
        expect(two.count).toBe(2);
        expect(two.key).not.toBe("");
        expect(two.key).toBe(widths(scale, face).key);
      }
    }
  });

  it("every key is as wide as the widest of A to D, so the letter that is wider does not widen its key", () => {
    const m = textMetrics(3, "pixel");
    const letters = ["A", "B", "C", "D"].map((letter) => m.width(letter));
    // The art has one width per letter, so without a shared width the keys would differ.
    expect(new Set(letters.map((width) => width.toFixed(3))).size).toBeGreaterThan(1);
    expect(Number(widths(3, "pixel").key)).toBe(Math.ceil(Math.max(...letters)) + KEY_SIDE_CHROME);
  });
});
