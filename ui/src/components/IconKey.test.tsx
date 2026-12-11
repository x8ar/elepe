import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { IconKey } from "./IconKey";

describe("IconKey", () => {
  it("is a button named by its label, with no visible text", () => {
    render(<IconKey icon="play" label="Drop the needle" onClick={() => undefined} />);

    const key = screen.getByRole("button", { name: "Drop the needle" });
    expect(key).toHaveTextContent("");
    expect(key).toHaveAttribute("data-icon", "play");
  });

  it("presses like any key", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<IconKey icon="pause" label="Lift the needle" onClick={onClick} />);

    await user.click(screen.getByRole("button", { name: "Lift the needle" }));
    await user.keyboard("{Enter}");

    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
