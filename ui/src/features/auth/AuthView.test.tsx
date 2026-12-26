import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { ERROR_CODES } from "../../ipc/errors";
import { AuthView } from "./AuthView";
import type { Screen } from "./screenFor";

const SCREENS: Screen[] = [
  { kind: "loading" },
  { kind: "checking" },
  { kind: "waiting" },
  { kind: "connect" },
  { kind: "ended" },
  { kind: "unknown_client_id" },
  { kind: "missing_client_id" },
  ...ERROR_CODES.map((code): Screen => ({ kind: "failure", code, again: "connect" })),
];

function setup(shown: Screen | null) {
  const onKey = vi.fn();
  const view = render(<AuthView screen={shown} onKey={onKey} />);
  const show = (next: Screen | null) => view.rerender(<AuthView screen={next} onKey={onKey} />);
  return { ...view, show, onKey };
}

const keys = () => screen.queryAllByRole("button").map((button) => button.textContent);

describe("AuthView pages", () => {
  it("loading: says the session is being checked and offers no action", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking your spotify session/i);
    expect(keys()).toEqual([]);
  });

  it.each([
    ["connect", "Connect to Spotify", "Connect your account to see your shelf.", "Connect to Spotify", "connect"],
    [
      "ended",
      "Connect again",
      "Spotify ends your login every six months. Your shelf is safe.",
      "Connect to Spotify",
      "connect",
    ],
    [
      "unknown_client_id",
      "Set up again",
      "Spotify no longer knows your Client ID. Your shelf is safe.",
      "Set up again",
      "openBox",
    ],
  ] as const)("%s: has its approved words and one key, and asks for no Client ID", async (kind, heading, body, key, does) => {
    const user = userEvent.setup();
    const { container, onKey } = setup({ kind });

    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    expect(keys()).toEqual([key]);
    expect(container.querySelector("input, textarea")).toBeNull();
    await user.click(screen.getByRole("button", { name: key }));

    expect(onKey.mock.calls).toEqual([[does]]);
  });

  it.each([
    ["checking", "Checking with Spotify", "One moment…"],
    ["waiting", "Waiting for you", "Approve Elepé in your browser, then come back."],
  ] as const)("%s: says what it waits for, and its one key is Cancel", async (kind, heading, body) => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind });

    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(body);
    expect(keys()).toEqual(["Cancel"]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onKey.mock.calls).toEqual([["cancel"]]);
  });

  it.each([
    ["NETWORK", "No answer from Spotify", "Check your internet and try again."],
    ["LOGIN_PORT_UNAVAILABLE", "Elepé is not ready", "Restart your computer and try again."],
    ["LOGIN_DENIED", "Not connected", "You did not approve Elepé. Try again when you like."],
  ] as const)("the failure of %s is announced once and has Try again", async (code, heading, body) => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind: "failure", code, again: "connect" });

    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(body);
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onKey.mock.calls).toEqual([["connect"]]);
  });

  it("missing client ID: names the setting and offers no login", () => {
    setup({ kind: "missing_client_id" });

    expect(screen.getByRole("heading", { name: /client id needed/i })).toBeInTheDocument();
    expect(screen.getByText(/ELEPE_SPOTIFY_CLIENT_ID/)).toBeInTheDocument();
    expect(keys()).toEqual([]);
  });

  it("connected: draws nothing, because the session block is in the settings panel", () => {
    const { container } = setup(null);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("AuthView keyboard access", () => {
  it("the connect button is reachable with Tab and activated with Enter or Space", async () => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind: "connect" });

    await user.tab();
    expect(screen.getByRole("button", { name: /connect/i })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onKey).toHaveBeenCalledTimes(2);
  });

  it("moves focus to the heading of each new page, so keyboard users keep their place", () => {
    const { show } = setup({ kind: "connect" });
    expect(document.body).toHaveFocus();

    for (const [next, heading] of [
      [{ kind: "checking" }, "Checking with Spotify"],
      [{ kind: "waiting" }, "Waiting for you"],
      [{ kind: "failure", code: "LOGIN_TIMEOUT", again: "connect" }, "Spotify did not answer"],
    ] as const) {
      show(next);
      expect(screen.getByRole("heading", { name: heading })).toHaveFocus();
    }
  });

  it("leaves focus alone while the device behind the settings panel is inert", () => {
    const view = (kind: "connect" | "ended") => (
      <div inert>
        <AuthView screen={{ kind }} onKey={vi.fn()} />
      </div>
    );
    const { rerender } = render(view("connect"));

    rerender(view("ended"));

    expect(document.body).toHaveFocus();
  });
});

describe("AuthView as a gate", () => {
  it.each(SCREENS.map((shown) => [JSON.stringify(shown), shown] as const))(
    "%s takes the place of the shelf, as tall as the panel, and never says playlist",
    (_label, shown) => {
      const { container } = setup(shown);
      const section = container.querySelector<HTMLElement>(".auth")!;

      expect(section).toHaveAttribute("data-gate", "true");
      expect(section.style.getPropertyValue("--panel-h")).toBe(String(PANEL_INNER_HEIGHT));
      expect(container.textContent).not.toBe("");
      expect(container.textContent).not.toMatch(/playlist/i);
    },
  );
});
