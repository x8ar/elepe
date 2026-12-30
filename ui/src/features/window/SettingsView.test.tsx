import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SETTINGS_LINE } from "../auth/setupTexts";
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
    onOpenLogFolder: vi.fn(),
    onClientId: vi.fn(),
    onUpdates: vi.fn(),
  };
  const props: SettingsViewProps = {
    accessibleFont: false,
    crt: true,
    windowScale: 3,
    windowSizeCanChange: true,
    session: { account: "Fixture Listener" },
    logFolderFailed: false,
    clientIdLine: null,
    updates: { installed: "1.1.0", offered: null },
    ...handlers,
    ...over,
  };
  const view = render(<SettingsView {...props} />);
  return { ...handlers, ...view, props };
}

const font = () => screen.getByRole("switch", { name: "Accessible font" });
const crt = () => screen.getByRole("switch", { name: "CRT effect" });
const size = (name = "Window size 3x") => screen.getByRole("button", { name });
const logKey = () => screen.getByRole("button", { name: "Open log folder" });
// The panel has two polite statuses: the hidden one says the new window size, the shown one is the line under the groups.
const statuses = () => screen.getAllByRole("status");
const sizeStatus = () => statuses().find((line) => line.classList.contains("sr-only"))!;
const clientIdKey = () => screen.getByRole("button", { name: "Spotify Client ID" });
const line = () => statuses().find((line) => line.classList.contains("settings__line"))!;

describe("SettingsView has one size", () => {
  const rectOf = (element: Element) => {
    const style = (element as HTMLElement).style;
    const [x, y, w, h] = ["--x", "--y", "--w", "--h"].map((name) => Number(style.getPropertyValue(name)));
    return { x, y, w, h };
  };
  const panel = () => screen.getByRole("region", { name: "Settings" });

  it("is {10, 20, 180, 275}, down to row 295, with no second size", () => {
    setup();

    expect(rectOf(panel())).toEqual(panelRects.settings);
    expect(rectOf(panel())).toEqual({ x: 10, y: 20, w: 180, h: 275 });
    expect(panel().className.split(" ")).not.toContain("settings--over-shelf");
  });

  it("a record arriving moves no focus: the same panel, never mounted again, and its keys are still heard", async () => {
    const user = userEvent.setup();
    const { rerender, props } = setup();
    const before = panel();
    const close = screen.getByRole("button", { name: "Close settings" });
    close.focus();

    // the panel is told nothing about the record, so its arrival is only a new render from above
    rerender(<SettingsView {...props} />);

    expect(panel()).toBe(before);
    expect(rectOf(panel())).toEqual(panelRects.settings);
    expect(screen.getByRole("button", { name: "Close settings" })).toBe(close);
    expect(close).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(props.onClose).toHaveBeenCalledTimes(1);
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
    const status = sizeStatus();

    expect(status).toHaveClass("sr-only");
    expect(status).toBeEmptyDOMElement();

    rerender(<SettingsView {...props} windowScale={2} />);
    expect(sizeStatus()).toHaveTextContent("Window size 2x");

    rerender(<SettingsView {...props} windowScale={2} crt={false} />);
    expect(sizeStatus()).toHaveTextContent("Window size 2x");
  });

  it("the tab order is the heading, Accessible font, CRT effect, Window size, Log out, Spotify Client ID, Updates, Open log folder, Close", async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();

    const order: (string | null)[] = [];
    for (let step = 0; step < 8; step += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent ?? null);
    }

    expect(order).toEqual([
      "Accessible fontOff",
      "CRT effectOn",
      "Window size 3x",
      "Log out",
      "Spotify Client ID",
      "Updates 1.1.0",
      "Open log folder",
      "Close",
    ]);
  });

  it.each([
    ["signed in", { account: "Ana" }],
    ["signed out", null],
  ])("%s, the panel ends with the log key, the line and Close", (_, session) => {
    setup({ session });

    expect(logKey().nextElementSibling).toBe(line());
    expect(line().nextElementSibling).toBe(screen.getByRole("button", { name: "Close settings" }));
    expect(screen.getByRole("button", { name: "Close settings" }).nextElementSibling).toBeNull();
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
        expect(m.width("Open log folder") + 6).toBeLessThanOrEqual(w);
        expect(m.width("Close") + 6).toBeLessThanOrEqual(w);
      }
    }
  });
});

describe("SettingsView groups", () => {
  it.each([
    ["signed in", { account: "Ana" }, ["Settings", "Accessible font", "CRT effect", "Window size", "Ana", "Log out", "Spotify Client ID", "Elepé", "Updates", "Open log folder", "Close"]],
    ["signed out", null, ["Settings", "Accessible font", "CRT effect", "Window size", "Spotify", "Spotify Client ID", "Elepé", "Updates", "Open log folder", "Close"]],
  ])("%s, every key stands under the name of its group", (_name, session, rows) => {
    setup({ session });
    const shown = [...screen.getByRole("region", { name: "Settings" }).children]
      .filter((row) => !row.classList.contains("sr-only") && row !== line())
      .map((row) => row.textContent);

    expect(shown).toHaveLength(rows.length);
    rows.forEach((row, at) => expect(shown[at]).toContain(row));
  });
});

describe("SettingsView when the session is lost while it is open", () => {
  const heading = () => screen.getByRole("heading", { name: "Settings" });

  it("moves focus to the heading when the Log out it was on goes away", () => {
    const { rerender, props } = setup();
    screen.getByRole("button", { name: "Log out" }).focus();

    rerender(<SettingsView {...props} session={null} />);

    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(heading()).toHaveFocus();
  });

  it("leaves focus on a key that stays", () => {
    const { rerender, props } = setup();
    crt().focus();

    rerender(<SettingsView {...props} session={null} />);

    expect(crt()).toHaveFocus();
  });
});

describe("SettingsView log key", () => {
  const follows = (first: Element, second: Element) =>
    Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
  const close = () => screen.getByRole("button", { name: "Close settings" });

  it.each([
    ["signed in", { account: "Fixture Listener" }],
    ["signed out", null],
  ])("is there %s, with the line, right above Close", (_name, session) => {
    setup({ session });

    expect(logKey().nextElementSibling).toBe(line());
    expect(line().nextElementSibling).toBe(close());
  });

  it("is under the session block", () => {
    setup();

    expect(follows(screen.getByRole("button", { name: "Log out" }), logKey())).toBe(true);
  });

  it("a click, Enter and Space each call onOpenLogFolder once, and nothing else", async () => {
    const user = userEvent.setup();
    const { onOpenLogFolder, onClose, onLogOut } = setup();

    await user.click(logKey());
    expect(onOpenLogFolder).toHaveBeenCalledTimes(1);
    await user.keyboard("{Enter}");
    expect(onOpenLogFolder).toHaveBeenCalledTimes(2);
    await user.keyboard(" ");
    expect(onOpenLogFolder).toHaveBeenCalledTimes(3);

    expect(onClose).not.toHaveBeenCalled();
    expect(onLogOut).not.toHaveBeenCalled();
    expect(logKey()).toHaveFocus();
  });

  it("keeps an empty line for a failure, and showing it adds, removes and refocuses nothing", () => {
    const { rerender, props } = setup();
    const panel = screen.getByRole("region", { name: "Settings" });
    const kept = line();
    const before = [...panel.children];
    logKey().focus();
    expect(kept).toBeEmptyDOMElement();

    rerender(<SettingsView {...props} logFolderFailed />);

    expect(line()).toBe(kept);
    expect(kept).toHaveTextContent(/^Log folder did not open$/);
    expect([...panel.children]).toEqual(before);
    expect(logKey()).toHaveFocus();

    rerender(<SettingsView {...props} />);
    expect(line()).toBeEmptyDOMElement();
  });

});

describe("SettingsView Spotify Client ID row", () => {
  const SIGNED = [
    ["signed in", { account: "Fixture Listener" }, "Log out"],
    ["signed out", null, "Window size 3x"],
  ] as const;

  it.each(SIGNED)("%s, stands after %s and before the Elepé group", (_name, session, above) => {
    setup({ session });

    const before = screen.getByRole("button", { name: above });
    expect(before.compareDocumentPosition(clientIdKey()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const group = screen.getByText("Elepé");
    expect(clientIdKey().nextElementSibling).toBe(group);
    const updates = screen.getByRole("button", { name: "Updates 1.1.0" });
    expect(group.nextElementSibling).toBe(updates);
    expect(updates.nextElementSibling).toBe(logKey());
    expect(line()).toBeEmptyDOMElement();
  });

  it.each(SIGNED)("%s, a click, Enter and Space each call onClientId, and nothing else", async (_name, session) => {
    const user = userEvent.setup();
    const { onClientId, onClose, onLogOut, onOpenLogFolder } = setup({ session });

    await user.click(clientIdKey());
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onClientId).toHaveBeenCalledTimes(3);
    for (const other of [onClose, onLogOut, onOpenLogFolder]) expect(other).not.toHaveBeenCalled();
    expect(clientIdKey()).toHaveFocus();
  });

  it.each(Object.values(SETTINGS_LINE))(
    "says %j politely in the line, so that nothing moves",
    (text) => {
      const { rerender, props } = setup();
      const panel = screen.getByRole("region", { name: "Settings" });
      const kept = line();
      const before = [...panel.children];
      clientIdKey().focus();

      rerender(<SettingsView {...props} clientIdLine={text} />);

      expect(line()).toBe(kept);
      expect(kept).toHaveTextContent(text.replaceAll("\u00a0", " "));
      expect(kept).toHaveAttribute("role", "status");
      expect([...panel.children]).toEqual(before);
      expect(clientIdKey()).toHaveFocus();

      rerender(<SettingsView {...props} />);
      expect(kept).toBeEmptyDOMElement();
    },
  );

  it("stays when the session is lost, with focus on it", () => {
    const { rerender, props } = setup();
    clientIdKey().focus();

    rerender(<SettingsView {...props} session={null} />);

    expect(clientIdKey()).toHaveFocus();
  });
});
