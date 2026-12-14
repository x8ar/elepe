import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TopBarView, type TopBarViewProps } from "./TopBarView";

function setup(overrides: Partial<TopBarViewProps> = {}) {
  const props: TopBarViewProps = {
    pinned: false,
    settingsOpen: false,
    onToggleSettings: vi.fn(),
    onTogglePin: vi.fn(),
    onMinimize: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const view = render(<TopBarView {...props} />);
  return { props, ...view };
}

describe("TopBarView", () => {
  it("shows the lowercase wordmark as live text", () => {
    setup();

    expect(screen.getByText("elepé")).toBeInTheDocument();
  });

  it("has exactly four buttons, in order: settings, always on top, minimize, close", () => {
    setup();

    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Settings",
      "Always on top",
      "Minimize",
      "Close",
    ]);
  });

  it("makes the bar, and only the bar, a window drag region", () => {
    const { container } = setup();

    const regions = container.querySelectorAll("[data-tauri-drag-region]");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toBe(screen.getByRole("banner"));
    for (const button of screen.getAllByRole("button")) {
      expect(button).not.toHaveAttribute("data-tauri-drag-region");
    }
  });

  it("reports the settings panel state with aria-expanded", () => {
    const { rerender, props } = setup();
    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    rerender(<TopBarView {...props} settingsOpen />);

    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("reports whether the window is pinned with aria-pressed", () => {
    const { rerender, props } = setup();
    expect(screen.getByRole("button", { name: "Always on top" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    rerender(<TopBarView {...props} pinned />);

    expect(screen.getByRole("button", { name: "Always on top" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("gives each button only the state it owns", () => {
    setup();

    expect(screen.getByRole("button", { name: "Settings" })).not.toHaveAttribute("aria-pressed");
    expect(screen.getByRole("button", { name: "Always on top" })).not.toHaveAttribute(
      "aria-expanded",
    );
    for (const name of ["Minimize", "Close"]) {
      const button = screen.getByRole("button", { name });
      expect(button).not.toHaveAttribute("aria-pressed");
      expect(button).not.toHaveAttribute("aria-expanded");
    }
  });

  it.each([
    ["Settings", "onToggleSettings"],
    ["Always on top", "onTogglePin"],
    ["Minimize", "onMinimize"],
    ["Close", "onClose"],
  ] as const)("%s works by mouse, Enter and Space", async (name, callback) => {
    const user = userEvent.setup();
    const { props } = setup();
    const button = screen.getByRole("button", { name });

    await user.click(button);
    expect(props[callback]).toHaveBeenCalledTimes(1);

    button.focus();
    await user.keyboard("{Enter}");
    expect(props[callback]).toHaveBeenCalledTimes(2);

    await user.keyboard(" ");
    expect(props[callback]).toHaveBeenCalledTimes(3);
  });

  it("is reachable by Tab, one stop per button, in order", async () => {
    const user = userEvent.setup();
    setup();

    await user.tab();
    expect(screen.getByRole("button", { name: "Settings" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Always on top" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Minimize" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("hands the settings button to the container, which returns focus to it", () => {
    const ref = { current: null as HTMLButtonElement | null };
    setup({ settingsButtonRef: ref });

    expect(ref.current).toBe(screen.getByRole("button", { name: "Settings" }));
  });
});

describe("TopBarView placement", () => {
  it("sits on the topBar rectangle of layout.json, placed by custom properties", () => {
    render(
      <TopBarView
        pinned={false}
        settingsOpen={false}
        onToggleSettings={vi.fn()}
        onTogglePin={vi.fn()}
        onMinimize={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const bar = screen.getByRole("banner");
    expect(bar).toHaveClass("placed");
    expect(bar).toHaveStyle({ "--x": "1", "--y": "1", "--w": "198", "--h": "15" });
  });
});
