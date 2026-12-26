// The guide: the start page and steps 1 to 5, over the real stores and a fake backend. Made-up IDs only.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import { authApi } from "../../ipc/client";
import { AuthContainer } from "./AuthContainer";
import { createAuthStore } from "./authStore";
import { createSetupStore } from "./setupStore";

const ID_LABEL = "Client\u00a0ID";

/** A backend that answers the session, and every other command as `answers` say. */
function backend(state: AuthSnapshot["state"] = "missing_client_id") {
  const commands: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      commands.push(command);
      return { revision: 1, login: null, state };
    },
    { shouldMockEvents: true },
  );
  return commands;
}

afterEach(() => {
  cleanup();
  clearMocks();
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
  const view = render(<AuthContainer />);
  await screen.findByRole("button", { name: "Start" });
  return { ...view, user, commands };
}

/** The guide on step `step`. */
async function onStep(step: number) {
  const page = await start();
  await press(page.user, "Start");
  for (let at = 1; at < step; at += 1) await press(page.user, "Next");
  return page;
}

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
    [1, "Open Spotify", [`Log in and press "Create\u00a0app".`, "Accept Spotify's terms if it asks."], ["Back", "Next"]],
    [2, "Name it", ["Name it Elepe. Any description will do."], ["Back", "Next"]],
    [
      3,
      "Add this address",
      [`Paste it in "Redirect\u00a0URI" and press "Add".`, "http://127.0.0.1:8898/callback"],
      ["Back", "Next"],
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
    expect(screen.queryByText(/of 5/)).not.toBeInTheDocument();
    expect(keys()).toEqual(["Back", "Connect"]);
    await press(user, "Back");
    expect(heading()).toHaveTextContent("Connect to Spotify");
  });
});
