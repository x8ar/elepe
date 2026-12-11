import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PANEL_INNER_HEIGHT } from "../history/historyPaging";
import { PANEL_INNER_WIDTH } from "../shelf/crateLayout";
import { textMetrics, wrapLines } from "../window/textMetrics";
import { AuthView, panelFor } from "./AuthView";
import type { AuthViewState } from "./authState";

const ALL_STATES: AuthViewState[] = [
  { kind: "loading" },
  { kind: "logged_out" },
  { kind: "connecting" },
  { kind: "connected", account: null },
  { kind: "denied" },
  { kind: "missing_client_id" },
  { kind: "error", message: "Spotify could not be reached.", retryable: true },
  { kind: "error", message: "The system credential store failed.", retryable: false },
];

function setup(state: AuthViewState) {
  const handlers = { onLogin: vi.fn(), onLogout: vi.fn(), onRetry: vi.fn() };
  const view = render(<AuthView state={state} {...handlers} />);
  return { ...handlers, ...view };
}

describe("AuthView states", () => {
  it("loading: says the session is being checked and offers no action", () => {
    setup({ kind: "loading" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking your spotify session/i);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("logged out: invites the user to connect", () => {
    setup({ kind: "logged_out" });

    expect(screen.getByRole("heading", { name: /connect to spotify/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /connect to spotify/i })).toBeEnabled();
  });

  it("connecting: tells the user to approve in the browser and offers no second login", () => {
    setup({ kind: "connecting" });

    expect(screen.getByRole("status")).toHaveTextContent(/approve elepé/i);
    expect(screen.getByRole("heading", { name: /waiting for your browser/i })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("connected: confirms the session and offers logout", () => {
    setup({ kind: "connected", account: null });

    expect(screen.getByRole("heading", { name: /connected to spotify/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /log out/i })).toBeInTheDocument();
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
    setup({ kind: "error", message: "Spotify could not be reached.", retryable: true });

    expect(screen.getByRole("alert")).toHaveTextContent("Spotify could not be reached.");
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("non-retryable error: shows the message without a retry button", () => {
    setup({
      kind: "error",
      message: "The system credential store failed.",
      retryable: false,
    });

    expect(screen.getByRole("alert")).toHaveTextContent("The system credential store failed.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("AuthView actions", () => {
  it("connect, log out, denied retry and error retry call their own handler", async () => {
    const user = userEvent.setup();

    const a = setup({ kind: "logged_out" });
    await user.click(screen.getByRole("button", { name: /connect/i }));
    expect(a.onLogin).toHaveBeenCalledTimes(1);
    a.unmount();

    const b = setup({ kind: "connected", account: null });
    await user.click(screen.getByRole("button", { name: /log out/i }));
    expect(b.onLogout).toHaveBeenCalledTimes(1);
    b.unmount();

    const c = setup({ kind: "denied" });
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(c.onLogin).toHaveBeenCalledTimes(1);
    expect(c.onRetry).not.toHaveBeenCalled();
    c.unmount();

    const d = setup({ kind: "error", message: "x", retryable: true });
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
      <AuthView state={{ kind: "logged_out" }} onLogin={vi.fn()} onLogout={vi.fn()} onRetry={vi.fn()} />,
    );
    expect(document.body).toHaveFocus();

    rerender(
      <AuthView state={{ kind: "connecting" }} onLogin={vi.fn()} onLogout={vi.fn()} onRetry={vi.fn()} />,
    );

    expect(screen.getByRole("heading", { name: /waiting for your browser/i })).toHaveFocus();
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

const GATE_STATES = ALL_STATES.filter((state) => state.kind !== "connected");
const NO_HANDLERS = { onLogin: () => undefined, onLogout: () => undefined, onRetry: () => undefined };

describe("AuthView as a gate", () => {
  it.each(GATE_STATES.map((state) => [JSON.stringify(state), state] as const))(
    "each non-connected state is a gate in place of the shelf: %s",
    (_label, state) => {
      const { container } = setup(state);

      expect(container.querySelector(".auth")).toHaveAttribute("data-gate", "true");
    },
  );

  it("the connected session block is not a gate", () => {
    const { container } = setup({ kind: "connected", account: null });

    expect(container.querySelector(".auth")).not.toHaveAttribute("data-gate");
  });

  it("every gate is budgeted as block text: its wrapped lines, heading and key fit the panel", () => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as const) {
        const m = textMetrics(scale, face);
        for (const state of GATE_STATES) {
          const { heading, body, action } = panelFor(state, { state, ...NO_HANDLERS });
          const rows =
            m.line + 1 + wrapLines(body, PANEL_INNER_WIDTH, m) * m.line + 2 + (action ? m.key : 0);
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

    // 7 lines of 15 art px, the heading and the air under it: 123 of the 176 the gate has
    expect(lines).toBe(7);
    expect(m.line + 1 + lines * m.line + 2).toBeLessThanOrEqual(PANEL_INNER_HEIGHT);
    expect(body).toMatch(/ELEPE_SPOTIFY_CLIENT_ID/);
  });
});
