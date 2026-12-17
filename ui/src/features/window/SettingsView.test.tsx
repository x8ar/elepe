import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { layers, panelRects } from "../turntable/scene/layout";
import { SettingsView, type SettingsViewProps } from "./SettingsView";
import { settingsInner } from "./settingsLayout";
import { textMetrics, type Face } from "./textMetrics";

function setup(over: Partial<SettingsViewProps> = {}) {
  const handlers = {
    onToggleAccessibleFont: vi.fn(),
    onToggleCrt: vi.fn(),
    onCycleWindowSize: vi.fn(),
    onLogOut: vi.fn(),
    onClose: vi.fn(),
  };
  const props: SettingsViewProps = {
    accessibleFont: false,
    crt: true,
    windowScale: 3,
    windowSizeCanChange: true,
    session: { account: "Fixture Listener" },
    recordOn: true,
    ...handlers,
    ...over,
  };
  const view = render(<SettingsView {...props} />);
  return { ...handlers, ...view, props };
}

const font = () => screen.getByRole("switch", { name: "Accessible font" });
const crt = () => screen.getByRole("switch", { name: "CRT effect" });
const size = (name = "Window size 3x") => screen.getByRole("button", { name });

describe("SettingsView sizes by whether a record is on (R3-9)", () => {
  const rectOf = (element: Element) => {
    const style = (element as HTMLElement).style;
    const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
    return { x, y, w, h };
  };
  const panel = () => screen.getByRole("region", { name: "Settings" });

  it("with a record on it is {10, 20, 180, 214} as before, with the panel's own edges", () => {
    setup({ recordOn: true });

    expect(rectOf(panel())).toEqual({ x: 10, y: 20, w: 180, h: 214 });
    expect(panel()).not.toHaveClass("settings--over-shelf");
  });

  it("with no record on it ends at row 295 over the shelf panel: {10, 20, 180, 275}, with the mist edges of a full-height panel", () => {
    setup({ recordOn: false });

    expect(rectOf(panel())).toEqual(panelRects.settingsOverShelf);
    expect(rectOf(panel())).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(panel()).toHaveClass("settings--over-shelf");
  });

  it("changes with the record while it is open: the same panel, never mounted again, and focus stays where it was", async () => {
    const user = userEvent.setup();
    const { rerender, props } = setup({ recordOn: false });
    const before = panel();
    const close = screen.getByRole("button", { name: "Close settings" });
    close.focus();

    rerender(<SettingsView {...props} recordOn />);
    expect(panel()).toBe(before);
    expect(rectOf(panel())).toEqual({ x: 10, y: 20, w: 180, h: 214 });
    expect(panel()).not.toHaveClass("settings--over-shelf");
    expect(screen.getByRole("button", { name: "Close settings" })).toBe(close);
    expect(close).toHaveFocus();

    rerender(<SettingsView {...props} recordOn={false} />);
    expect(panel()).toBe(before);
    expect(rectOf(panel())).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(panel()).toHaveClass("settings--over-shelf");
    expect(close).toHaveFocus();
    // and it still works: a press on a key is heard after the change
    await user.keyboard("{Enter}");
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps its rows where they were: the same keys in the same order, with Close the last (a pin)", () => {
    const names = (over: Partial<SettingsViewProps>) => {
      const view = setup(over);
      const keys = [...view.container.querySelectorAll("button")].map((b) => b.textContent);
      view.unmount();
      return keys;
    };

    expect(names({ recordOn: false })).toEqual(names({ recordOn: true }));
    expect(names({ recordOn: false }).at(-1)).toBe("Close");
  });
});

describe("SettingsView", () => {
  it("is a region named Settings placed on the settings rect, with focus on its heading", () => {
    const { container } = setup();
    const panel = screen.getByRole("region", { name: "Settings" });

    expect(panel).toBe(container.querySelector(".panel"));
    expect(panel.style.getPropertyValue("--x")).toBe(String(layers.settings.x));
    expect(panel.style.getPropertyValue("--y")).toBe(String(layers.settings.y));
    expect(panel.style.getPropertyValue("--w")).toBe(String(layers.settings.w));
    expect(panel.style.getPropertyValue("--h")).toBe(String(layers.settings.h));
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();
  });

  it("shows the two toggles with the state they hold, in words as well as in the switch", () => {
    setup({ accessibleFont: true, crt: false });

    expect(font()).toHaveAttribute("aria-checked", "true");
    expect(font()).toHaveTextContent("On");
    expect(crt()).toHaveAttribute("aria-checked", "false");
    expect(crt()).toHaveTextContent("Off");
  });

  it("each toggle calls its own handler, by click and by keyboard", async () => {
    const user = userEvent.setup();
    const { onToggleAccessibleFont, onToggleCrt } = setup();

    await user.click(font());
    expect([onToggleAccessibleFont.mock.calls.length, onToggleCrt.mock.calls.length]).toEqual([1, 0]);

    crt().focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect([onToggleAccessibleFont.mock.calls.length, onToggleCrt.mock.calls.length]).toEqual([1, 2]);
  });

  it("shows the signed-in account name and Log out", () => {
    setup();

    expect(screen.getByRole("group", { name: "Fixture Listener" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("shows Spotify account when the account is None", () => {
    setup({ session: { account: null } });

    expect(screen.getByRole("group", { name: "Spotify account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("without a session it holds only the toggles: no account line and no Log out", () => {
    setup({ session: null });

    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
    expect(font()).toBeInTheDocument();
    expect(crt()).toBeInTheDocument();
  });

  it("Log out takes one Enter on the focused key", async () => {
    const user = userEvent.setup();
    const { onLogOut } = setup();

    screen.getByRole("button", { name: "Log out" }).focus();
    await user.keyboard("{Enter}");

    expect(onLogOut).toHaveBeenCalledTimes(1);
  });

  it("has a visible Close key at the bottom of the panel, last in the tab order, that calls onClose", async () => {
    const user = userEvent.setup();
    const { onClose, onLogOut } = setup();
    const close = screen.getByRole("button", { name: "Close settings" });
    const keys = within(screen.getByRole("region", { name: "Settings" })).getAllByRole("button");

    expect(close).toHaveTextContent("Close");
    expect(close).toBeVisible();
    expect(keys[keys.length - 1]).toBe(close);

    await user.click(close);
    close.focus();
    await user.keyboard("{Enter}");

    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onLogOut).not.toHaveBeenCalled();
  });

  it("has the Close key with no session too", () => {
    setup({ session: null });

    expect(screen.getByRole("button", { name: "Close settings" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
  });

  it("has a Window size key between CRT effect and Log out that is a button, not a switch", () => {
    setup();
    const key = size();

    expect(key).not.toHaveAttribute("aria-checked");
    expect(key).not.toHaveAttribute("aria-pressed");
    expect(key).not.toHaveAttribute("role");
    expect(crt().compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      key.compareDocumentPosition(screen.getByRole("button", { name: "Log out" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is built like the toggle rows: the same key class, the label first and the multiple last, the multiple not hidden", () => {
    setup();
    const key = size();

    expect(key.className).toBe(crt().className);
    expect(key).toHaveClass("pixel-button", "settings__toggle");
    expect(key.firstChild?.textContent).toBe("Window size");
    expect(key.lastElementChild).toHaveTextContent("3x");
    expect(key.lastElementChild).not.toHaveAttribute("aria-hidden");
    // the default key tone: nothing here can light it the way an On switch is lit
    expect(key).not.toHaveAttribute("aria-checked");
  });

  it("the multiple shown is the one the window has", () => {
    const { rerender, props } = setup();
    expect(size("Window size 3x")).toHaveTextContent("Window size 3x");

    rerender(<SettingsView {...props} windowScale={2} />);

    expect(size("Window size 2x")).toHaveTextContent("Window size 2x");
    expect(screen.queryByRole("button", { name: "Window size 3x" })).toBeNull();
  });

  it("a click, Enter and Space call onCycleWindowSize", async () => {
    const user = userEvent.setup();
    const { onCycleWindowSize, onToggleCrt } = setup();

    await user.click(size());
    size().focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onCycleWindowSize).toHaveBeenCalledTimes(3);
    expect(onToggleCrt).not.toHaveBeenCalled();
  });

  it("with nothing to change it is aria-disabled, keeps focus and a press does nothing", async () => {
    const user = userEvent.setup();
    const { onCycleWindowSize } = setup({ windowSizeCanChange: false });
    const key = size();

    expect(key).toHaveAttribute("aria-disabled", "true");
    expect(key).not.toBeDisabled();
    key.focus();
    expect(key).toHaveFocus();
    await user.click(key);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onCycleWindowSize).not.toHaveBeenCalled();
    expect(key).toHaveFocus();
  });

  it("is not aria-disabled when the size can change", () => {
    setup();

    expect(size()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("its description says what a press does", () => {
    setup();

    expect(size()).toHaveAccessibleDescription("Changes the window size to the next one that fits.");
  });

  it("the new size is announced politely once the window has it, and not on open", () => {
    const { rerender, props } = setup();
    const status = screen.getByRole("status");

    expect(status).toHaveClass("sr-only");
    expect(status).toBeEmptyDOMElement();

    rerender(<SettingsView {...props} windowScale={2} />);
    expect(screen.getByRole("status")).toHaveTextContent("Window size 2x");

    rerender(<SettingsView {...props} windowScale={2} crt={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("Window size 2x");
  });

  it("the tab order is the heading, Accessible font, CRT effect, Window size, Log out, Close", async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();

    const order: (string | null)[] = [];
    for (let step = 0; step < 5; step += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent ?? null);
    }

    expect(order).toEqual([
      "Accessible fontOff",
      "CRT effectOn",
      "Window size 3x",
      "Log out",
      "Close",
    ]);
  });

  it("every key label fits the panel's inner width, at every scale and face", () => {
    const { w } = settingsInner();
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        const m = textMetrics(scale, face);
        // a key is its label, one space, the state, and the key's two borders and two paddings
        const key = (label: string, state: string) => m.width(`${label} ${state}`) + 2 * 3;
        for (const [label, states] of [
          ["Accessible font", ["On", "Off"]],
          ["CRT effect", ["On", "Off"]],
          ["Window size", ["2x", "3x", "4x"]],
        ] as const) {
          for (const state of states) {
            expect(key(label, state), `${label} ${state} at ${scale}x ${face}`).toBeLessThanOrEqual(w);
          }
        }
        expect(m.width("Log out") + 6).toBeLessThanOrEqual(w);
        expect(m.width("Close") + 6).toBeLessThanOrEqual(w);
      }
    }
  });
});
