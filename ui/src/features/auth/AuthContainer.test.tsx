import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { IpcError } from "../../ipc/bindings/IpcError";
import { AuthContainer } from "./AuthContainer";

type Handler = (command: string) => unknown;

/** Installs an IPC mock and records every command the UI sends. */
function backend(handler: Handler) {
  const commands: string[] = [];
  mockIPC((command) => {
    commands.push(command);
    return handler(command);
  });
  return commands;
}

const snapshot = (state: AuthSnapshot["state"]): AuthSnapshot =>
  (state === "logged_in" ? { state, account: null } : { state }) as AuthSnapshot;

const denied: IpcError = {
  code: "LOGIN_DENIED",
  message: "Access was not granted in the browser.",
  retryable: true,
};

afterEach(() => clearMocks());

describe("AuthContainer", () => {
  it("asks the backend for the session on mount and shows the logged-out panel", async () => {
    const commands = backend(() => snapshot("logged_out"));

    render(<AuthContainer />);

    expect(await screen.findByRole("button", { name: /connect to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status"]);
  });

  it("shows the loading panel until the backend answers", async () => {
    backend(() => new Promise<AuthSnapshot>(() => undefined));

    render(<AuthContainer />);

    expect(await screen.findByText(/checking your spotify session/i)).toBeInTheDocument();
  });

  it("shows the connected panel for a stored session without playing anything", async () => {
    const commands = backend(() => snapshot("logged_in"));

    render(<AuthContainer />);

    expect(await screen.findByRole("heading", { name: /connected to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status"]);
  });

  it("explains a missing client ID reported by the backend", async () => {
    backend(() => snapshot("missing_client_id"));

    render(<AuthContainer />);

    expect(await screen.findByText(/ELEPE_SPOTIFY_CLIENT_ID/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("connect: waits for the browser, then shows connected", async () => {
    const user = userEvent.setup();
    let finish: (value: AuthSnapshot) => void = () => undefined;
    const commands = backend((command) =>
      command === "auth_login"
        ? new Promise<AuthSnapshot>((resolve) => (finish = resolve))
        : snapshot("logged_out"),
    );
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect to spotify/i }));
    expect(await screen.findByRole("heading", { name: /waiting for your browser/i })).toBeInTheDocument();
    finish(snapshot("logged_in"));

    expect(await screen.findByRole("heading", { name: /connected to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status", "auth_login"]);
  });

  it("denied then retry: shows the denial, and a second attempt can connect", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    backend((command) => {
      if (command === "auth_status") return snapshot("logged_out");
      attempts += 1;
      if (attempts === 1) throw denied;
      return snapshot("logged_in");
    });
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/access was not granted/i);
    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByRole("heading", { name: /connected to spotify/i })).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("logout returns to the logged-out panel", async () => {
    const user = userEvent.setup();
    const commands = backend((command) =>
      command === "auth_status" ? snapshot("logged_in") : snapshot("logged_out"),
    );
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /log out/i }));

    expect(await screen.findByRole("button", { name: /connect to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status", "auth_logout"]);
  });

  it("an unrecognised failure shows generic copy, never the raw text", async () => {
    backend(() => {
      throw "command auth_status not allowed: token=SECRET-123";
    });

    render(<AuthContainer />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong.");
    expect(document.body.textContent ?? "").not.toContain("SECRET-123");
  });

  it("a retryable error offers a retry that asks for the status again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    backend(() => {
      calls += 1;
      if (calls === 1) {
        throw { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };
      }
      return snapshot("logged_in");
    });
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /try again/i }));

    expect(await screen.findByRole("heading", { name: /connected to spotify/i })).toBeInTheDocument();
  });

  it("can be driven entirely from the keyboard", async () => {
    const user = userEvent.setup();
    backend((command) => (command === "auth_login" ? snapshot("logged_in") : snapshot("logged_out")));
    render(<AuthContainer />);
    await screen.findByRole("button", { name: /connect/i });

    await user.tab();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { name: /connected to spotify/i })).toHaveFocus();
  });
});
