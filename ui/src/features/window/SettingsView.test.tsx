import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { layers } from "../turntable/scene/layout";
import { SettingsView, type SettingsViewProps } from "./SettingsView";
import { settingsInner } from "./settingsLayout";
import { textMetrics, type Face } from "./textMetrics";

function setup(over: Partial<SettingsViewProps> = {}) {
  const handlers = {
    onToggleAccessibleFont: vi.fn(),
    onToggleCrt: vi.fn(),
    onLogOut: vi.fn(),
    onClose: vi.fn(),
  };
  const props: SettingsViewProps = {
    accessibleFont: false,
    crt: true,
    session: { account: "Fixture Listener" },
    ...handlers,
    ...over,
  };
  const view = render(<SettingsView {...props} />);
  return { ...handlers, ...view };
}

const font = () => screen.getByRole("switch", { name: "Accessible font" });
const crt = () => screen.getByRole("switch", { name: "CRT effect" });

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
