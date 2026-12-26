import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { PANEL_INNER_WIDTH } from "../shelf/crateLayout";
import { textMetrics, wrapLines } from "../window/textMetrics";
import { AuthView, panelFor, type GateState } from "./AuthView";
import type { AuthViewState } from "./authState";

const ALL_STATES: GateState[] = [
  { kind: "loading" },
  { kind: "logged_out" },
  { kind: "ended" },
  { kind: "unknown_client_id" },
  { kind: "connecting" },
  { kind: "denied" },
  { kind: "missing_client_id" },
  { kind: "error", code: "NETWORK", message: "Spotify could not be reached.", retryable: true },
  { kind: "error", code: "CREDENTIAL_STORE", message: "The system credential store failed.", retryable: false },
];

function setup(state: AuthViewState) {
  const handlers = { onLogin: vi.fn(), onRetry: vi.fn(), onCancel: vi.fn() };
  const view = render(<AuthView state={state} {...handlers} />);
  return { ...handlers, ...view };
}

describe("AuthView states", () => {
  it("loading: says the session is being checked and offers no action", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking your spotify session/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    ["logged_out", "Connect to Spotify", "Connect your account to see your shelf.", "Connect to Spotify"],
    [
      "ended",
      "Connect again",
      "Spotify ends your login every six months. Your shelf is safe.",
      "Connect to Spotify",
    ],
    ["unknown_client_id", "Set up again", "Spotify no longer knows your Client ID. Your shelf is safe.", "Try again"],
  ] as const)("%s: has its approved heading and text, one key, and asks for no Client ID", (kind, heading, body, key) => {
    const { container } = setup({ kind });

    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([key]);
    expect(container.querySelector("input, textarea")).toBeNull();
  });

  it.each(["logged_out", "ended"] as const)("%s: the key connects", async (kind) => {
    const user = userEvent.setup();
    const { onLogin, onRetry } = setup({ kind });

    await user.click(screen.getByRole("button", { name: "Connect to Spotify" }));

    expect(onLogin).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("unknown Client ID: the key asks Spotify again, and opens no browser", async () => {
    const user = userEvent.setup();
    const { onLogin, onRetry } = setup({ kind: "unknown_client_id" });

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onLogin).not.toHaveBeenCalled();
  });

  it("leaves focus alone while the device behind the settings panel is inert", () => {
    const view = (kind: "logged_out" | "ended") => (
      <div inert>
        <AuthView state={{ kind }} onLogin={vi.fn()} onRetry={vi.fn()} onCancel={vi.fn()} />
      </div>
    );
    const { rerender } = render(view("logged_out"));

    rerender(view("ended"));

    expect(document.body).toHaveFocus();
  });

  it("connecting: says to approve in the browser, and its one key is Cancel", async () => {
    const user = userEvent.setup();
    const { onCancel, onLogin } = setup({ kind: "connecting" });

    expect(screen.getByRole("heading", { name: "Waiting for you" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Approve Elepé in your browser, then come back.");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onLogin).not.toHaveBeenCalled();
  });

  it("connected: draws nothing, because the session block is in the settings panel", () => {
    const { container } = setup({ kind: "connected", account: "Fixture Listener" });

    expect(container).toBeEmptyDOMElement();
  });

  it("denied: explains calmly and offers another attempt", () => {
    setup({ kind: "denied" });

    expect(screen.getByRole("alert")).toHaveTextContent(/access was not granted/i);
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("missing client ID: names the setting and offers no login", () => {
    setup({ kind: "missing_client_id" });

    expect(screen.getByRole("heading", { name: /client id needed/i })).toBeInTheDocument();
    expect(screen.getByText(/ELEPE_SPOTIFY_CLIENT_ID/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("retryable error: shows the message and a retry button", () => {
    setup({ kind: "error", code: "NETWORK", message: "Spotify could not be reached.", retryable: true });

    expect(screen.getByRole("alert")).toHaveTextContent("Spotify could not be reached.");
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("non-retryable error: shows the message without a retry button", () => {
    setup({
      kind: "error",
      code: "CREDENTIAL_STORE",
      message: "The system credential store failed.",
      retryable: false,
    });

    expect(screen.getByRole("alert")).toHaveTextContent("The system credential store failed.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("AuthView actions", () => {
  it("connect, denied retry and error retry call their own handler", async () => {
    const user = userEvent.setup();

    const a = setup({ kind: "logged_out" });
    await user.click(screen.getByRole("button", { name: /connect/i }));
    expect(a.onLogin).toHaveBeenCalledTimes(1);
    a.unmount();


    const c = setup({ kind: "denied" });
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(c.onLogin).toHaveBeenCalledTimes(1);
    expect(c.onRetry).not.toHaveBeenCalled();
    c.unmount();

    const d = setup({ kind: "error", code: "NETWORK", message: "x", retryable: true });
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(d.onRetry).toHaveBeenCalledTimes(1);
    expect(d.onLogin).not.toHaveBeenCalled();
  });
});

describe("AuthView keyboard access", () => {
  it("the connect button is reachable with Tab and activated with Enter or Space", async () => {
    const user = userEvent.setup();
    const { onLogin } = setup({ kind: "logged_out" });

    await user.tab();
    expect(screen.getByRole("button", { name: /connect/i })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onLogin).toHaveBeenCalledTimes(2);
  });

  it("moves focus to the heading when the state changes so keyboard users keep their place", () => {
    const { rerender } = render(
      <AuthView state={{ kind: "logged_out" }} onLogin={vi.fn()} onRetry={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(document.body).toHaveFocus();

    rerender(
      <AuthView state={{ kind: "connecting" }} onLogin={vi.fn()} onRetry={vi.fn()} onCancel={vi.fn()} />,
    );

    expect(screen.getByRole("heading", { name: "Waiting for you" })).toHaveFocus();
  });
});

describe("AuthView panel height", () => {
  it("tells the style sheet the height of the panel it sits in", () => {
    const { container } = setup({ kind: "connecting" });

    const section = container.querySelector<HTMLElement>(".auth")!;
    expect(section.style.getPropertyValue("--panel-h")).toBe(String(PANEL_INNER_HEIGHT));
  });
});

describe("AuthView vocabulary", () => {
  it.each(ALL_STATES.map((state) => [JSON.stringify(state), state] as const))(
    "never says playlist in %s",
    (_label, state) => {
      const { container } = setup(state);

      expect(container.textContent ?? "").not.toBe("");
      expect(container.textContent ?? "").not.toMatch(/playlist/i);
    },
  );
});

const GATE_STATES = ALL_STATES;
const NO_HANDLERS = { onLogin: () => undefined, onRetry: () => undefined, onCancel: () => undefined };

describe("AuthView as a gate", () => {
  it.each(GATE_STATES.map((state) => [JSON.stringify(state), state] as const))(
    "each non-connected state is a gate in place of the shelf: %s",
    (_label, state) => {
      const { container } = setup(state);

      expect(container.querySelector(".auth")).toHaveAttribute("data-gate", "true");
    },
  );


  it("every gate is budgeted as block text: its wrapped lines, heading and key fit the panel", () => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as const) {
        const m = textMetrics(scale, face);
        for (const state of GATE_STATES) {
          const { heading, body, action } = panelFor(state, { state, ...NO_HANDLERS });
          const rows =
            m.line + 5 + wrapLines(body, PANEL_INNER_WIDTH, m) * m.line + 6 + (action ? m.key : 0);
          expect(heading.length).toBeGreaterThan(0);
          expect(rows, `${state.kind} at ${scale}x ${face}`).toBeLessThanOrEqual(PANEL_INNER_HEIGHT);
        }
      }
    }
  });

  it("the missing client ID copy fits by wrapLines at 2x accessible, the widest case", () => {
    const m = textMetrics(2, "accessible");
    const { body } = panelFor({ kind: "missing_client_id" }, { state: { kind: "missing_client_id" }, ...NO_HANDLERS });
    const lines = wrapLines(body, PANEL_INNER_WIDTH, m);

    // 7 lines of 15 art px, the heading and the air under it: 131 of the 223 the gate has
    expect(lines).toBe(7);
    expect(m.line + 5 + lines * m.line + 6).toBeLessThanOrEqual(PANEL_INNER_HEIGHT);
    expect(body).toMatch(/ELEPE_SPOTIFY_CLIENT_ID/);
  });
});
