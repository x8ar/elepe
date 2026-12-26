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
  { kind: "box", failure: null },
  { kind: "box", failure: "CLIENT_ID_UNKNOWN" },
  ...ERROR_CODES.map((code): Screen => ({ kind: "failure", code, again: "connect" })),
];

const NO_BOX = { text: "", onType: () => undefined };

function setup(shown: Screen | null) {
  const onKey = vi.fn();
  const onType = vi.fn();
  const element = (next: Screen | null) => <AuthView screen={next} text="" onType={onType} onKey={onKey} />;
  const view = render(element(shown));
  const show = (next: Screen | null) => view.rerender(element(next));
  return { ...view, show, onKey, onType };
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

  it("missing client ID: names the setting, and its one key is for a listener who has a Client ID", async () => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind: "missing_client_id" });

    expect(screen.getByRole("heading", { name: /client id needed/i })).toBeInTheDocument();
    expect(screen.getByText(/ELEPE_SPOTIFY_CLIENT_ID/)).toBeInTheDocument();
    expect(keys()).toEqual(["I have a Client ID"]);
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));
    expect(onKey.mock.calls).toEqual([["openBox"]]);
  });

  it("connected: draws nothing, because the session block is in the settings panel", () => {
    const { container } = setup(null);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("AuthView box page", () => {
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" });

  it("shows step 5's words, the empty box, Back and Connect, with no alert", () => {
    setup({ kind: "box", failure: null });

    expect(screen.getByRole("heading", { name: "Paste your Client ID" })).toBeInTheDocument();
    expect(screen.getByText('Copy "Client ID" from Spotify and paste it here.')).toBeInTheDocument();
    expect(box().value).toBe("");
    expect(keys()).toEqual(["Back", "Connect"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["CLIENT_ID_EMPTY", "Paste your Client ID here first."],
    ["CLIENT_ID_SHAPE", "That is not a Client ID. Copy it again from Spotify."],
    ["CLIENT_ID_UNKNOWN", 'Spotify does not know this code. Copy "Client ID", not "Client secret".'],
    ["NETWORK", "No connection to Spotify. Check your internet and try again."],
    ["CLIENT_ID_NOT_SAVED", "Elepé could not save it. Try again."],
  ] as const)("%s takes the place of the text, announced once, over the box and its keys", (failure, words) => {
    setup({ kind: "box", failure });

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(words);
    expect(screen.queryByText(/paste it here\./)).not.toBeInTheDocument();
    expect(box()).toBeInTheDocument();
    expect(keys()).toEqual(["Back", "Connect"]);
  });

  it("goes by keyboard from the heading to the box, Back and Connect", async () => {
    const user = userEvent.setup();
    const { show, onKey, onType } = setup({ kind: "connect" });
    show({ kind: "box", failure: null });
    expect(screen.getByRole("heading", { name: "Paste your Client ID" })).toHaveFocus();

    await user.tab();
    expect(box()).toHaveFocus();
    await user.paste("abc");
    expect(onType).toHaveBeenLastCalledWith("abc");
    await user.keyboard("{Enter}");
    await user.tab();
    expect(screen.getByRole("button", { name: "Back" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Connect" })).toHaveFocus();

    expect(onKey.mock.calls).toEqual([["connect"]]);
  });

  it("Escape does what Back does, wherever focus is", async () => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind: "box", failure: null });

    await user.keyboard("{Escape}");

    expect(onKey.mock.calls).toEqual([["back"]]);
  });

  it.each(["inert", "hidden"] as const)("Escape does nothing while the page is %s", async (how) => {
    const user = userEvent.setup();
    const onKey = vi.fn();
    render(
      <div {...{ [how]: true }}>
        <AuthView screen={{ kind: "box", failure: null }} {...NO_BOX} onKey={onKey} />
      </div>,
    );

    await user.keyboard("{Escape}");

    expect(onKey).not.toHaveBeenCalled();
  });

  it.each(["checking", "waiting"] as const)("Escape does not cancel a connection that is %s", async (kind) => {
    const user = userEvent.setup();
    const { onKey } = setup({ kind });

    await user.keyboard("{Escape}");

    expect(onKey).not.toHaveBeenCalled();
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
        <AuthView screen={{ kind }} {...NO_BOX} onKey={vi.fn()} />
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
