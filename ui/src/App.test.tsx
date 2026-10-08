import { render, screen } from "@testing-library/react";

import { App } from "./App";

describe("App", () => {
  it("renders the idle shell without playing anything", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Surco" })).toBeInTheDocument();
    expect(screen.getByText(/nothing is playing/i)).toBeInTheDocument();
  });

  it("never uses the word playlist in user-facing copy", () => {
    const { container } = render(<App />);
    expect(container.textContent ?? "").not.toMatch(/playlist/i);
  });
});
