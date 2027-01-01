import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { IpcError } from "../../ipc/bindings/IpcError";
import { authApi } from "../../ipc/client";
import { AuthContainer } from "./AuthContainer";
import { createAuthStore } from "./authStore";

type Handler = (command: string) => unknown;

/** Installs an IPC mock and records every command the UI sends. */
function backend(handler: Handler) {
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      return handler(command);
    },
    { shouldMockEvents: true },
  );
  return commands;
}

const snapshot = (state: AuthSnapshot["state"]): AuthSnapshot =>
  (state === "logged_in" ? { state, account: null } : { state }) as AuthSnapshot;

const connected = { outcome: "connected", auth: snapshot("logged_in") };

const denied: IpcError = {
  code: "LOGIN_DENIED",
  message: "Access was not granted in the browser.",
  retryable: true,
};

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
});

describe("AuthContainer", () => {
  it("asks the backend for the session on mount and shows the logged-out panel", async () => {
    const commands = backend(() => snapshot("logged_out"));

    render(<AuthContainer />);

    expect(await screen.findByRole("button", { name: /connect to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status"]);
  });

  it("follows a session that ends without anything being asked", async () => {
    const commands = backend(() => snapshot("logged_in"));
    const { container } = render(<AuthContainer />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());

    await act(() => emit("auth://changed", { revision: 2, login: null, state: "logged_out", ended: true }));

    expect(screen.getByRole("button", { name: "Connect to Spotify" })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status"]);
  });

  it("shows the loading panel until the backend answers", async () => {
    backend(() => new Promise<AuthSnapshot>(() => undefined));

    render(<AuthContainer />);

    expect(await screen.findByText(/checking your spotify session/i)).toBeInTheDocument();
  });

  it("draws no gate for a stored session and does not play anything", async () => {
    const commands = backend(() => snapshot("logged_in"));

    const { container } = render(<AuthContainer />);

    await waitFor(() => expect(commands).toEqual(["auth_status"]));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("asks a listener with no Client ID to agree, and then shows the start page of the guide", async () => {
    const user = userEvent.setup();
    const commands = backend((command) => (command === "auth_status" ? snapshot("missing_client_id") : null));

    render(<AuthContainer />);

    expect(await screen.findByRole("heading", { name: "Before you start" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start|client id/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Terms of use" }));
    await user.click(screen.getByRole("button", { name: "Privacy" }));
    expect(commands).toEqual(["auth_status", "terms_of_use_open", "privacy_page_open"]);
    await user.click(screen.getByRole("button", { name: "I agree" }));
    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "I have a Client ID" })).toBeInTheDocument();
  });

  it("says that the browser did not open the terms, and the listener can still go on", async () => {
    const user = userEvent.setup();
    backend((command) => {
      if (command === "auth_status") return snapshot("missing_client_id");
      throw { code: "BROWSER_UNAVAILABLE", message: "No.", retryable: true };
    });
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: "Terms of use" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Your browser did not open. Open it, then try again.");
    await user.click(screen.getByRole("button", { name: "I agree" }));
    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("connect: waits for the browser, then the gate goes away", async () => {
    const user = userEvent.setup();
    let finish: (value: typeof connected) => void = () => undefined;
    const commands = backend((command) =>
      command === "auth_login"
        ? new Promise<typeof connected>((resolve) => (finish = resolve))
        : snapshot("logged_out"),
    );
    const { container } = render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect to spotify/i }));
    expect(await screen.findByRole("heading", { name: "Checking with Spotify" })).toBeInTheDocument();
    await act(() => emit("auth://changed", { revision: 2, login: "waiting", state: "logged_out", ended: false }));
    expect(screen.getByRole("heading", { name: "Waiting for you" })).toHaveFocus();
    await act(() => emit("auth://changed", { revision: 3, login: "finishing", state: "logged_out", ended: false }));
    expect(screen.getByRole("heading", { name: "Checking with Spotify" })).toBeInTheDocument();
    finish(connected);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(commands).toEqual(["auth_status", "auth_login"]);
  });

  it("denied then retry: shows the denial, and a second attempt can connect", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    backend((command) => {
      if (command === "auth_status") return snapshot("logged_out");
      attempts += 1;
      if (attempts === 1) throw denied;
      return connected;
    });
    const { container } = render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You did not approve Elepé. Try again when you like.");
    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(attempts).toBe(2);
  });

  it("a logout made elsewhere in the same store brings the gate back and moves focus to it", async () => {
    const store = createAuthStore({
      status: () => Promise.resolve(snapshot("logged_in")),
      login: () => Promise.resolve({ outcome: "connected", auth: snapshot("logged_in") }),
      cancel: () => Promise.resolve(),
      logout: () => Promise.resolve(snapshot("logged_out")),
      deleteEverything: () => Promise.resolve(snapshot("logged_out")),
    });
    const { container } = render(<AuthContainer store={store} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());

    await act(() => store.logout());

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toHaveFocus();
  });

  it.each(["CREDENTIAL_STORE", "UNEXPECTED"] as const)(
    "a log out that fails with %s says so, and one press logs out again",
    async (code) => {
      const user = userEvent.setup();
      let attempts = 0;
      const commands = backend((command) => {
        if (command === "auth_status") return snapshot("logged_in");
        attempts += 1;
        if (attempts === 1) throw { code, message: "No luck.", retryable: false } satisfies IpcError;
        return { ...snapshot("logged_out"), revision: 2 };
      });
      const store = createAuthStore({
        status: authApi.status,
        login: authApi.login,
        cancel: authApi.cancel,
        logout: authApi.logout,
        deleteEverything: authApi.deleteEverything,
      });
      const { container } = render(<AuthContainer store={store} />);
      await waitFor(() => expect(container).toBeEmptyDOMElement());

      await act(() => store.logout());

      expect(screen.getByRole("heading", { name: "Still logged in" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("Elepé could not log you out. Try again.");
      await user.click(screen.getByRole("button", { name: "Try again" }));

      expect(await screen.findByRole("button", { name: "Connect to Spotify" })).toBeInTheDocument();
      expect(commands).toEqual(["auth_status", "auth_logout", "auth_logout"]);
    },
  );

  it("an unrecognised failure shows generic copy, never the raw text", async () => {
    backend(() => {
      throw "command auth_status not allowed: token=SECRET-123";
    });

    render(<AuthContainer />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Elepé could not connect. Try again.");
    expect(document.body.textContent ?? "").not.toContain("SECRET-123");
  });

  it("shows the approved offline page for a connection that did not reach Spotify", async () => {
    const user = userEvent.setup();
    backend((command) => {
      if (command === "auth_status") return snapshot("logged_out");
      throw { code: "NETWORK", message: "Spotify did not answer. Check your internet.", retryable: true };
    });
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect to spotify/i }));

    expect(await screen.findByRole("heading", { name: "No answer from Spotify" })).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Check your internet and try again.");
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
    const { container } = render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /try again/i }));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  /** A login that stays unanswered until the cancel command ends it, as the backend does. */
  function cancellable() {
    let end: (value: unknown) => void = () => undefined;
    return backend((command) => {
      if (command === "auth_login") return new Promise((resolve) => (end = resolve));
      if (command === "auth_login_cancel") {
        end({ outcome: "cancelled", at: "waiting" });
        return null;
      }
      return snapshot("logged_out");
    });
  }

  it("cancel: by keyboard, focus goes to each new heading and the connect screen has no error", async () => {
    const user = userEvent.setup();
    const commands = cancellable();
    render(<AuthContainer />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    await user.tab();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Checking with Spotify" })).toHaveFocus();
    await user.tab();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(commands).toEqual(["auth_status", "auth_login", "auth_login_cancel"]);
  });

  it("a login already in progress keeps the waiting screen, and Cancel asks for the session again", async () => {
    const user = userEvent.setup();
    const commands = backend((command) => {
      if (command === "auth_login") {
        throw { code: "LOGIN_IN_PROGRESS", message: "A login is already waiting.", retryable: false };
      }
      return command === "auth_login_cancel" ? null : snapshot("logged_out");
    });
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect to spotify/i }));
    expect(await screen.findByRole("heading", { name: "Checking with Spotify" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("button", { name: /connect to spotify/i })).toBeInTheDocument();
    expect(commands).toEqual(["auth_status", "auth_login", "auth_login_cancel", "auth_status"]);
  });

  it("try again after ten minutes connects with one press", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const commands = backend((command) => {
      if (command === "auth_status") return snapshot("logged_out");
      attempts += 1;
      if (attempts === 1) {
        throw { code: "LOGIN_TIMEOUT", message: "Ten minutes passed.", retryable: true };
      }
      return connected;
    });
    const { container } = render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: /connect to spotify/i }));
    await user.click(await screen.findByRole("button", { name: /try again/i }));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(commands).toEqual(["auth_status", "auth_login", "auth_login"]);
  });

  it("can be driven entirely from the keyboard", async () => {
    const user = userEvent.setup();
    backend((command) => (command === "auth_login" ? connected : snapshot("logged_out")));
    const { container } = render(<AuthContainer />);
    await screen.findByRole("button", { name: /connect/i });

    await user.tab();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe("AuthContainer with the box", () => {
  const ID = "0123456789abcdef0123456789abcdef";
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" });
  const refused = (code: IpcError["code"]) => ({ code, message: "No.", retryable: true });

  /** A backend whose logins answer in turn what `answers` say, and the arguments of each. */
  function logins(answers: (() => unknown)[], session: AuthSnapshot["state"] = "missing_client_id") {
    const sent: unknown[] = [];
    const commands: string[] = [];
    mockIPC(
      (command, args) => {
        if (command.startsWith("plugin:event|")) return undefined;
        commands.push(command);
        if (command !== "auth_login") return snapshot(session);
        sent.push(args);
        return answers.shift()!();
      },
      { shouldMockEvents: true },
    );
    return { sent, commands };
  }

  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole("button", { name: "I agree" }));
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));
    await user.click(box());
  };

  it("sends a paste whole with Enter, and nothing while it is typed", async () => {
    const user = userEvent.setup();
    const { sent, commands } = logins([() => connected]);
    const { container } = render(<AuthContainer />);
    await open(user);

    await user.paste(`${ID}01234567`);
    expect(commands).toEqual(["auth_status"]);
    await user.keyboard("{Enter}");

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(sent).toEqual([{ clientId: `${ID}01234567` }]);
  });

  it.each([
    ["CLIENT_ID_SHAPE", ""],
    ["CLIENT_ID_UNKNOWN", ""],
    ["NETWORK", ID],
    ["CLIENT_ID_NOT_SAVED", ID],
  ] as const)("%s comes back to the box, holding %j", async (code, held) => {
    const user = userEvent.setup();
    logins([
      () => {
        throw refused(code);
      },
    ]);
    render(<AuthContainer />);
    await open(user);
    await user.paste(ID);

    await user.click(screen.getByRole("button", { name: "Connect" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(box().value).toBe(held);
    expect(screen.getByRole("heading", { name: "Paste your Client ID Step 5 of 5" })).toHaveFocus();
  });

  it("Back leaves the box for the screen it was opened from, empty when it is opened again", async () => {
    const user = userEvent.setup();
    const { commands } = logins([]);
    render(<AuthContainer />);
    await open(user);
    await user.paste("abc");

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));

    expect(box().value).toBe("");
    expect(commands).toEqual(["auth_status"]);
  });

  it("Set up again leads by the start page to the empty box, and Back returns to the start", async () => {
    const user = userEvent.setup();
    const { commands } = logins([], "client_id_unknown");
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: "Set up again" }));
    await user.click(screen.getByRole("button", { name: "I have a Client ID" }));
    expect(box().value).toBe("");
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toHaveFocus();
    expect(commands).toEqual(["auth_status"]);
  });

  it("an ID that never worked shows the failure of the box, and not that Spotify no longer knows it", async () => {
    const user = userEvent.setup();
    logins(
      [
        () => {
          throw refused("CLIENT_ID_UNKNOWN");
        },
      ],
      "logged_out",
    );
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: "Connect to Spotify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Spotify does not know this code.");
    // The session hears the same answer, and it must not take the screen over.
    await act(() => emit("auth://changed", { revision: 5, login: null, state: "client_id_unknown" }));
    expect(screen.getByRole("heading", { name: "Paste your Client ID Step 5 of 5" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("heading", { name: "Connect to Spotify" })).toBeInTheDocument();
    expect(screen.queryByText(/no longer knows/)).not.toBeInTheDocument();
  });

  it("Cancel while checking returns to the box with what was in it", async () => {
    const user = userEvent.setup();
    let end: (value: unknown) => void = () => undefined;
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        if (command === "auth_login") return new Promise((resolve) => (end = resolve));
        if (command === "auth_login_cancel") {
          end({ outcome: "cancelled", at: "checking" });
          return null;
        }
        return snapshot("missing_client_id");
      },
      { shouldMockEvents: true },
    );
    render(<AuthContainer />);
    await open(user);
    await user.paste(ID);
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Checking with Spotify" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("textbox", { name: "Client ID" })).toHaveValue(ID);
  });

  it("goes the whole way by keyboard: to the box, paste, connect and cancel", async () => {
    const user = userEvent.setup();
    let end: (value: unknown) => void = () => undefined;
    mockIPC(
      (command) => {
        if (command.startsWith("plugin:event|")) return undefined;
        if (command === "auth_login") return new Promise((resolve) => (end = resolve));
        if (command === "auth_login_cancel") {
          end({ outcome: "cancelled", at: "waiting" });
          return null;
        }
        return snapshot("missing_client_id");
      },
      { shouldMockEvents: true },
    );
    render(<AuthContainer />);
    await screen.findByRole("button", { name: "I agree" });

    await user.tab();
    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toHaveFocus();
    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");
    await user.tab();
    await user.paste(ID);
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Checking with Spotify" });
    await user.tab();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { name: /connect to spotify|welcome to elepé/i })).toHaveFocus();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});
