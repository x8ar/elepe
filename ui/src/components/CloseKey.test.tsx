import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CloseKey } from "./CloseKey";

describe("CloseKey", () => {
  it("shows Close and is named Close, and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<CloseKey onClick={onClose} />);

    const key = screen.getByRole("button", { name: "Close" });
    expect(key).toHaveTextContent(/^Close$/);
    expect(key).toHaveClass("pixel-button", "close-key");
    await user.click(key);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the word it shows and takes the rest of its name from the caller", () => {
    render(<CloseKey name="Close settings" onClick={() => undefined} />);

    expect(screen.getByRole("button", { name: "Close settings" })).toHaveTextContent(/^Close$/);
  });
});
