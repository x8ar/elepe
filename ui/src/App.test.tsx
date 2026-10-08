import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";

import { App } from "./App";

beforeEach(() => {
  mockIPC(
    (command) => {
      if (command === "auth_status") return { state: "logged_out" };
      if (command === "shelf_list") return { state: "logged_out" };
      if (command.startsWith("plugin:event|")) return undefined;
      throw new Error(`unexpected command ${command}`);
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  // Unmount first: leaving the page unlistens, which needs the event mock.
  cleanup();
  clearMocks();
});

describe("App", () => {
  it("renders the idle shell without playing anything", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Surco" })).toBeInTheDocument();
    expect(screen.getByText(/nothing is playing/i)).toBeInTheDocument();
    await screen.findByRole("button", { name: /connect to spotify/i });
  });

  it("shows the Spotify session panel from the backend state", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /connect to spotify/i })).toBeInTheDocument();
  });

  it("asks for a login on the shelf instead of showing an empty one", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /your shelf/i })).toBeInTheDocument();
    expect(await screen.findByText(/log in to spotify to see your shelf/i)).toBeInTheDocument();
    expect(screen.queryByText(/your shelf is empty/i)).not.toBeInTheDocument();
  });

  it("never uses the word playlist in user-facing copy", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});
