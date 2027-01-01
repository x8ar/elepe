// The guide: the start page and steps 1 to 5, over the real stores and a fake backend. Made-up IDs only.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import { authApi } from "../../ipc/client";
import { AuthContainer } from "./AuthContainer";
import { createAuthStore } from "./authStore";
import { createSetupStore } from "./setupStore";

const ID_LABEL = "Client\u00a0ID";

/** Whether the browser opens Spotify's page, as the backend says it. */
const browser = { opens: true };

/** A backend that answers the session and the key that opens Spotify's page. */
function backend(state: AuthSnapshot["state"] = "missing_client_id") {
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      if (command === "spotify_dashboard_open") {
        if (!browser.opens) throw { code: "BROWSER_UNAVAILABLE", message: "No.", retryable: true };
        return null;
      }
      return { revision: 1, login: null, state };
    },
    { shouldMockEvents: true },
  );
  return commands;
}

/**
 * The clipboard of the web view. Installed after `userEvent.setup()`, which puts one of its own there.
 */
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
/** The paragraphs of the page, as a listener reads them. */
const paragraphs = (container: HTMLElement) => [...container.querySelectorAll("p")].map((p) => p.textContent);

/** The guide on its start page, with a copy that has no Client ID. */
async function start() {
  const commands = backend();
  const user = userEvent.setup();
  const board = clipboard();
  const view = render(<AuthContainer />);
  await user.click(await screen.findByRole("button", { name: "I agree" }));
  await screen.findByRole("button", { name: "Start" });
  return { ...view, user, commands, board };
}

/** The guide on step `step`. */
async function onStep(step: number) {
  const page = await start();
  await press(page.user, "Start");
  for (let at = 1; at < step; at += 1) await press(page.user, "Next");
  return page;
}

describe("the page before the guide", () => {
  it("has I agree right under the two texts, and nothing at the bottom", async () => {
    backend();
    const { container } = render(<AuthContainer />);
    await screen.findByRole("button", { name: "I agree" });

    const rows = [...container.querySelectorAll(".auth__row")];
    expect(rows.map((row) => [...row.children].map((key) => key.textContent))).toEqual([
      ["Terms of use", "Privacy"],
      ["I agree"],
    ]);
    expect(rows[0]!.nextElementSibling).toBe(rows[1]);
    // the one that accepts looks unlike the two that open a text
    expect([...container.querySelectorAll("[data-main]")].map((key) => key.textContent)).toEqual(["I agree"]);
    expect(container.querySelector(".auth__foot")).toBeNull();
  });
});

describe("the start page", () => {
  it("takes the place of the screen of a missing ID, with its two keys, and asks only for the session", async () => {
    const { container, commands } = await start();

    expect(heading()).toHaveTextContent(/^Welcome to Elepé$/);
    expect(paragraphs(container)).toEqual([
      "Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium.",
    ]);
    expect(keys()).toEqual(["Start", "I have a Client ID"]);
    expect(container.textContent).not.toMatch(/ELEPE_|README/);
    expect(commands).toEqual(["auth_status"]);
  });

  it("shows the logo in the place of the name, which is still read, and no other page has it", async () => {
    const { container, user } = await start();

    expect(screen.getByRole("heading", { name: "Welcome to Elepé" })).toBe(heading());
    expect(within(heading()).getByText("Elepé")).toHaveClass("sr-only");
    expect(heading().querySelector(".auth__logo")).toHaveAttribute("aria-hidden", "true");
    await press(user, "Start");
    expect(container.querySelector(".auth__logo")).toBeNull();
  });

  it("opens step 5 for a listener who has a Client ID, and Back returns to it", async () => {
    const { user } = await start();

    await press(user, "I have a Client ID");

    expect(heading()).toHaveTextContent("Paste your Client ID");
    expect(screen.getByText("5 of 5")).toBeInTheDocument();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Client ID" }).value).toBe("");
    await press(user, "Back");
    expect(heading()).toHaveTextContent("Welcome to Elepé");
    expect(heading()).toHaveFocus();
  });
});

describe("the five steps", () => {
  const STEPS: [number, string, string[], string[]][] = [
    [
      1,
      "Open Spotify",
      [`Log in and press "Create\u00a0app".`, "Accept Spotify's terms if it asks."],
      ["Open the page", "Back", "Next"],
    ],
    [2, "Name it", ["Name it Elepe. Any description will do."], ["Back", "Next"]],
    [
      3,
      "Add this address",
      [`Paste it in "Redirect\u00a0URI" and press "Add".`, "http://127.0.0.1:8898/callback"],
      ["Copy", "Back", "Next"],
    ],
    [4, "Save", [`Tick the box and press "Save".`], ["Back", "Next"]],
    [5, "Paste your Client ID", [`Copy "${ID_LABEL}" from Spotify and paste it here.`], ["Back", "Connect"]],
  ];

  it.each(STEPS)("step %i is %j, with its words and keys and its number", async (step, title, words, row) => {
    const { container } = await onStep(step);

    expect(heading()).toHaveAccessibleName(`${title} Step ${step} of 5`);
    expect(heading()).toHaveFocus();
    expect(screen.getByText(`${step} of 5`)).toHaveAttribute("aria-hidden", "true");
    expect(paragraphs(container)).toEqual(words);
    expect(keys()).toEqual(row);
  });

  it("goes back one page at each step, to the start page", async () => {
    const { user } = await onStep(5);

    for (const title of ["Save", "Add this address", "Name it", "Open Spotify", "Welcome to Elepé"]) {
      await press(user, "Back");
      expect(heading()).toHaveTextContent(title);
      expect(heading()).toHaveFocus();
    }
  });

  it("goes back with Escape as with Back", async () => {
    const { user } = await onStep(3);

    await user.keyboard("{Escape}");

    expect(heading()).toHaveTextContent("Name it");
    await user.keyboard("{Escape}{Escape}{Escape}");
    expect(heading()).toHaveTextContent("Welcome to Elepé");
  });

  it("empties the box when Back leaves step 5 for step 4", async () => {
    const { user } = await onStep(5);
    await user.click(screen.getByRole("textbox"));
    await user.paste("abc");

    await press(user, "Back");
    await press(user, "Next");

    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("shows the address of step 3 as two rows of a slip that can be selected", async () => {
    const { container } = await onStep(3);

    const slip = container.querySelector(".auth__copy")!;
    expect([...slip.children].map((row) => row.textContent)).toEqual(["http://127.0.0.1:8898", "/callback"]);
  });

  it("stays on its step while the listener is away and when the session is heard again", async () => {
    const { user } = await onStep(4);

    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
    await user.tab();

    expect(heading()).toHaveTextContent("Save");
  });
});

const NOT_COPIED = "Not copied. Select it and press Ctrl and C.";
const NO_BROWSER = "Your browser did not open. Paste this address in it.";
const DASHBOARD = "https://developer.spotify.com/dashboard";
const slip = (container: HTMLElement) => [...(container.querySelector(".auth__copy")?.children ?? [])];
const statuses = () => screen.queryAllByRole("status").map((status) => status.textContent);

describe("Open the page", () => {
  it("asks the backend to open it, with no address, and stays on step 1", async () => {
    const { user, commands, container } = await onStep(1);

    await press(user, "Open the page");

    expect(commands).toEqual(["auth_status", "spotify_dashboard_open"]);
    expect(heading()).toHaveTextContent("Open Spotify");
    expect(paragraphs(container)).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open the page" })).toHaveFocus();
  });

  it("says so in place of the text when the browser does not open, with the address, Copy and Try again", async () => {
    const { user, container } = await onStep(1);
    browser.opens = false;

    await press(user, "Open the page");

    expect(await screen.findByRole("alert")).toHaveTextContent(NO_BROWSER);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(paragraphs(container)).toEqual([NO_BROWSER, DASHBOARD]);
    expect(slip(container).map((row) => row.textContent)).toEqual(["https://developer.spotify.", "com/dashboard"]);
    expect(keys()).toEqual(["Copy", "Try again", "Back", "Next"]);
    // The key that was pressed is gone: focus stays in the page.
    expect(heading()).toHaveFocus();
  });

  it("asks again with Try again, and shows step 1 once the page opens", async () => {
    const { user, commands, container } = await onStep(1);
    browser.opens = false;
    await press(user, "Open the page");
    await screen.findByRole("alert");

    await press(user, "Try again");
    expect(screen.getByRole("alert")).toHaveTextContent(NO_BROWSER);
    browser.opens = true;
    await press(user, "Try again");

    expect(commands.filter((command) => command === "spotify_dashboard_open")).toHaveLength(3);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(paragraphs(container)[0]).toBe(`Log in and press "Create\u00a0app".`);
    expect(keys()).toEqual(["Open the page", "Back", "Next"]);
    expect(heading()).toHaveFocus();
  });

  it("forgets the failure when the listener leaves the page", async () => {
    const { user } = await onStep(1);
    browser.opens = false;
    await press(user, "Open the page");
    await screen.findByRole("alert");

    await press(user, "Next");
    await press(user, "Back");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(keys()).toEqual(["Open the page", "Back", "Next"]);
  });
});

describe("Copy", () => {
  it("puts the registered address on the clipboard as one line, and says so once", async () => {
    const { user, board } = await onStep(3);
    expect(statuses()).toEqual([""]);

    await press(user, "Copy");

    expect(board.written).toEqual(["http://127.0.0.1:8898/callback"]);
    expect(statuses()).toEqual(["Copied"]);
    expect(screen.getAllByText("Copied")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Copy" })).toHaveFocus();
  });

  it("puts Spotify's address on the clipboard when the browser did not open", async () => {
    const { user, board } = await onStep(1);
    browser.opens = false;
    await press(user, "Open the page");
    await screen.findByRole("alert");

    await press(user, "Copy");

    expect(board.written).toEqual([DASHBOARD]);
    expect(statuses()).toEqual(["Copied"]);
    expect(screen.getByRole("alert")).toHaveTextContent(NO_BROWSER);
  });

  it("says in place of the text that it was not copied, and every key still works", async () => {
    const { user, board, container } = await onStep(3);
    board.refuses = true;

    await press(user, "Copy");

    expect(screen.getByRole("alert")).toHaveTextContent(NOT_COPIED);
    expect(paragraphs(container)).toEqual([NOT_COPIED, "http://127.0.0.1:8898/callback"]);
    expect(statuses()).toEqual([""]);
    expect(keys()).toEqual(["Copy", "Back", "Next"]);

    board.refuses = false;
    await press(user, "Copy");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(paragraphs(container)[0]).toBe(`Paste it in "Redirect\u00a0URI" and press "Add".`);
    expect(statuses()).toEqual(["Copied"]);
    await press(user, "Next");
    expect(heading()).toHaveTextContent("Save");
  });

  it("forgets its answer when the listener leaves the page", async () => {
    const { user } = await onStep(3);
    await press(user, "Copy");

    await press(user, "Back");
    await press(user, "Next");

    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });

  it("is on no page that shows a Client ID", async () => {
    const { user } = await onStep(5);
    await user.click(screen.getByRole("textbox"));
    await user.paste("0123456789abcdef0123456789abcdef");

    expect(keys()).toEqual(["Back", "Connect"]);
  });
});

describe("an ID that Spotify no longer knows", () => {
  it("Set up again opens the start page", async () => {
    backend("client_id_unknown");
    const user = userEvent.setup();
    render(<AuthContainer />);

    await user.click(await screen.findByRole("button", { name: "Set up again" }));

    expect(heading()).toHaveTextContent("Welcome to Elepé");
    expect(heading()).toHaveFocus();
    expect(keys()).toEqual(["Start", "I have a Client ID"]);
  });
});

describe("the box opened from Settings", () => {
  it("has its own words and no number, and Back leaves it", async () => {
    backend("logged_out");
    const user = userEvent.setup();
    const store = createAuthStore(authApi);
    const setup = createSetupStore(store);
    const { container } = render(<AuthContainer store={store} setup={setup} />);
    await screen.findByRole("button", { name: "Connect to Spotify" });

    act(() => setup.openChange());

    expect(heading()).toHaveAccessibleName("Change your Client ID");
    expect(paragraphs(container)).toEqual(["Paste the new one here. Your shelf stays."]);
    expect(container.querySelector(".auth__sketch")!.textContent).toContain("Client\u00a0secret");
    expect(screen.queryByText(/of 5/)).not.toBeInTheDocument();
    expect(keys()).toEqual(["Back", "Connect"]);
    await press(user, "Back");
    expect(heading()).toHaveTextContent("Connect to Spotify");
  });
});

describe("the drawing", () => {
  const drawing = (container: HTMLElement) => container.querySelector(".auth__sketch");
  const lit = (container: HTMLElement) => drawing(container)?.querySelector("span")?.textContent;

  it("is on every step, between the content and the bottom keys, and not on the start page", async () => {
    const { user, container } = await start();
    expect(drawing(container)).toBeNull();

    await press(user, "Start");
    for (const [step, word] of ["Create\u00a0app", "App name", "Redirect\u00a0URI,", "Tick the box,", "Client\u00a0ID"].entries()) {
      if (step > 0) await press(user, "Next");
      expect(lit(container), word).toBe(word);
      expect(drawing(container)!.nextElementSibling).toHaveClass("auth__foot");
    }
  });

  it("stays on step 3 when the address was not copied, and is not on the browser failure of step 1", async () => {
    const { user, board, container } = await onStep(1);
    browser.opens = false;
    await press(user, "Open the page");
    await screen.findByRole("alert");
    expect(drawing(container)).toBeNull();

    await press(user, "Next");
    await press(user, "Next");
    board.refuses = true;
    await press(user, "Copy");

    expect(screen.getByRole("alert")).toHaveTextContent(NOT_COPIED);
    expect(lit(container)).toBe("Redirect\u00a0URI,");
  });
});
