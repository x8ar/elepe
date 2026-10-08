import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";

import { App } from "./App";

beforeEach(() => {
  mockIPC((command) => {
    if (command === "auth_status") return { state: "logged_out" };
    throw new Error(`unexpected command ${command}`);
  });
});

afterEach(() => clearMocks());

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

  it("never uses the word playlist in user-facing copy", async () => {
    const { container } = render(<App />);
    await screen.findByRole("button", { name: /connect to spotify/i });

    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});
