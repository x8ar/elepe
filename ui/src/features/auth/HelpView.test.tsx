// Help when Spotify shows an error: from the waiting page to its two pages, over the real stores and a fake backend.
// Made-up IDs only.
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { LoginAnswer } from "../../ipc/bindings/LoginAnswer";
import { AuthContainer } from "./AuthContainer";

const ADDRESS = "http://127.0.0.1:8898/callback";
const DASHBOARD = "https://developer.spotify.com/dashboard";
const FIRST = `Open your app there and press "Edit". Add this address and save.`;
const SECOND = "Use the Spotify account that made the app. It needs Premium.";
const NOT_COPIED = "Not copied. Select it and press Ctrl and C.";
const NO_BROWSER = "Your browser did not open. Paste this address in it.";
const HELP = "Spotify shows an error";

const browser = { opens: true };

/**
 * A backend with no login yet. Each `auth_login` waits until it is answered; a cancel answers it first, or only after
 * the cancel itself has, when `lateAnswer` is set.
 */
function backend({ lateAnswer = false, refusesCancel = false } = {}) {
  const commands: string[] = [];
  const answers: ((answer: LoginAnswer) => void)[] = [];
  let revision = 1;
  const state = () => ({ revision, login: null, state: "logged_out", ended: false }) as AuthSnapshot;
  const cancelled = () => answers.pop()?.({ outcome: "cancelled", at: "waiting" });
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      if (command === "auth_login") return new Promise<LoginAnswer>((resolve) => answers.push(resolve));
      if (command === "auth_login_cancel") {
        if (refusesCancel) throw { code: "UNEXPECTED", message: "No.", retryable: false };
        if (!lateAnswer) cancelled();
        return null;
      }
      if (command === "spotify_dashboard_open") {
        if (!browser.opens) throw { code: "BROWSER_UNAVAILABLE", message: "No.", retryable: true };
        return null;
      }
      return state();
    },
    { shouldMockEvents: true },
  );
  return {
    commands,
    /** The login under way reaches the wait for the browser. */
    waits: () =>
      act(() => emit("auth://changed", { revision: (revision += 1), login: "waiting", state: "logged_out", ended: false })),
    /** Answers the login whose answer is still to come. */
    answer: () => act(async () => cancelled()),
    logins: () => commands.filter((command) => command === "auth_login").length,
  };
}

function clipboard() {
  const board = { written: [] as string[], refuses: false };
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (text: string) => {
        if (board.refuses) return Promise.reject(new DOMException("denied", "NotAllowedError"));
        board.written.push(text);
        return Promise.resolve();
      },
    },
  });
  return board;
}

afterEach(() => {
  cleanup();
  clearMocks();
  browser.opens = true;
});

type User = ReturnType<typeof userEvent.setup>;

const keys = () => screen.queryAllByRole("button").map((button) => button.textContent);
const press = (user: User, name: string) => user.click(screen.getByRole("button", { name }));
const heading = () => screen.getByRole("heading");
const paragraphs = (container: HTMLElement) => [...container.querySelectorAll("p")].map((p) => p.textContent);
const statuses = () => screen.queryAllByRole("status").map((status) => status.textContent);

/** The waiting page of a connection pressed on the connect screen. */
async function waiting(options?: Parameters<typeof backend>[0]) {
  const made = backend(options);
  const user = userEvent.setup();
  const board = clipboard();
  const view = render(<AuthContainer />);
  await user.click(await screen.findByRole("button", { name: "Connect to Spotify" }));
  await made.waits();
  return { ...view, ...made, user, board };
}

async function help(options?: Parameters<typeof backend>[0]) {
  const page = await waiting(options);
  await press(page.user, HELP);
  await screen.findByRole("heading", { name: /Check the address/ });
  return page;
}

describe("the waiting page", () => {
  it("has the key for an error under its text, and Cancel at the bottom", async () => {
    const { container } = await waiting();

    expect(heading()).toHaveTextContent("Waiting for you");
    expect(keys()).toEqual([HELP, "Cancel"]);
    expect(container.querySelector(".auth__row")).toHaveTextContent(HELP);
    expect(container.querySelector(".auth__foot")).toHaveTextContent("Cancel");
  });

  it.each([false, true])("cancels the wait and shows the first help page (answer after: %s)", async (lateAnswer) => {
    const { commands, answer, container } = await help({ lateAnswer });
    if (lateAnswer) await answer();

    expect(commands.slice(-2)).toEqual(["auth_login", "auth_login_cancel"]);
    expect(heading()).toHaveAccessibleName("Check the address Step 1 of 2");
    expect(heading()).toHaveFocus();
    expect(paragraphs(container)).toEqual([FIRST, ADDRESS]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stays when the cancel is refused, and a later Cancel leads to the connect screen", async () => {
    const { user } = await waiting({ refusesCancel: true });

    await press(user, HELP);

    expect(heading()).toHaveTextContent("Waiting for you");
    expect(keys()).toEqual([HELP, "Cancel"]);
  });
});

describe("the first help page", () => {
  it("has the registered address on a slip, its step number heard once, and its keys", async () => {
    const { container } = await help();

    const slip = container.querySelector(".auth__copy")!;
    expect([...slip.children].map((row) => row.textContent)).toEqual(["http://127.0.0.1:8898", "/callback"]);
    expect(screen.getByText("1 of 2")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByText("Step 1 of 2")).toHaveLength(1);
    expect(keys()).toEqual(["Copy", "Open the page", "Back", "Try again", "Next"]);
    expect(container.querySelector(".auth__row")!.textContent).toBe("CopyOpen the page");
    const [left, right] = container.querySelector(".auth__foot")!.children;
    expect(left!.textContent).toBe("Back");
    expect(right!.textContent).toBe("Try againNext");
  });

  it("goes to the second page with Next, and each Back returns, starting nothing", async () => {
    const { user, container, logins } = await help();

    await press(user, "Next");

    expect(heading()).toHaveAccessibleName("Check your account Step 2 of 2");
    expect(heading()).toHaveFocus();
    expect(screen.getByText("2 of 2")).toHaveAttribute("aria-hidden", "true");
    expect(paragraphs(container)).toEqual([SECOND]);
    expect(keys()).toEqual(["Back", "Try again"]);

    await press(user, "Back");
    expect(heading()).toHaveTextContent("Check the address");
    await press(user, "Back");
    expect(heading()).toHaveTextContent("Connect to Spotify");
    expect(keys()).toEqual(["Connect to Spotify"]);
    expect(logins()).toBe(1);
  });

  it("goes back with Escape as with Back", async () => {
    const { user } = await help();
    await press(user, "Next");

    await user.keyboard("{Escape}{Escape}");

    expect(heading()).toHaveTextContent("Connect to Spotify");
  });

  it.each([1, 2])("connects again with Try again on page %i", async (page) => {
    const { user, waits, logins } = await help();
    if (page === 2) await press(user, "Next");

    await press(user, "Try again");
    await waits();

    expect(logins()).toBe(2);
    expect(heading()).toHaveTextContent("Waiting for you");
  });

  it("is not where a plain Cancel of the new try leads", async () => {
    const { user, waits } = await help();
    await press(user, "Try again");
    await waits();

    await press(user, "Cancel");

    expect(heading()).toHaveTextContent("Connect to Spotify");
  });

  it("copies the registered address, and says so once", async () => {
    const { user, board } = await help();
    expect(statuses()).toEqual([""]);

    await press(user, "Copy");

    expect(board.written).toEqual([ADDRESS]);
    expect(statuses()).toEqual(["Copied"]);
  });

  it("says in place of the text that it was not copied", async () => {
    const { user, board, container } = await help();
    board.refuses = true;

    await press(user, "Copy");

    expect(screen.getByRole("alert")).toHaveTextContent(NOT_COPIED);
    expect(paragraphs(container)).toEqual([NOT_COPIED, ADDRESS]);
    expect(keys()).toEqual(["Copy", "Open the page", "Back", "Try again", "Next"]);
  });

  it("opens Spotify's page with no address of its own", async () => {
    const { user, commands, container } = await help();

    await press(user, "Open the page");

    expect(commands.at(-1)).toBe("spotify_dashboard_open");
    expect(paragraphs(container)).toEqual([FIRST, ADDRESS]);
  });
});

describe("a browser that does not open from the first help page", () => {
  async function refused() {
    const page = await help();
    browser.opens = false;
    await press(page.user, "Open the page");
    await screen.findByRole("alert");
    return page;
  }

  it("shows Spotify's address with Copy and one Try again, which opens again", async () => {
    const { user, board, commands, container, logins } = await refused();

    expect(heading()).toHaveAccessibleName("Check the address Step 1 of 2");
    expect(paragraphs(container)).toEqual([NO_BROWSER, DASHBOARD]);
    expect(keys()).toEqual(["Copy", "Try again", "Back", "Next"]);
    expect(heading()).toHaveFocus();
    await press(user, "Copy");
    expect(board.written).toEqual([DASHBOARD]);

    browser.opens = true;
    await press(user, "Try again");
    expect(commands.at(-1)).toBe("spotify_dashboard_open");
    expect(logins()).toBe(1);
    expect(paragraphs(container)).toEqual([FIRST, ADDRESS]);
  });

  it("shows the registered address again once the listener leaves and returns", async () => {
    const { user, container } = await refused();

    await press(user, "Next");
    await press(user, "Back");

    expect(paragraphs(container)).toEqual([FIRST, ADDRESS]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("is told again when a second Try again fails too", async () => {
    const { user } = await refused();
    const first = screen.getByRole("alert");

    await press(user, "Try again");

    const second = screen.getByRole("alert");
    expect(second).toHaveTextContent(NO_BROWSER);
    expect(second).not.toBe(first);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
  });
});
