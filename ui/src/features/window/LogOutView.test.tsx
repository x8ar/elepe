import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { LogOutView, type LogOutPage } from "./LogOutView";

function show(page: LogOutPage, deleting = false) {
  const on = { onKeep: vi.fn(), onDelete: vi.fn(), onConfirm: vi.fn(), onCancel: vi.fn(), onClose: vi.fn() };
  render(<LogOutView page={page} deleting={deleting} {...on} />);
  return on;
}

const labels = () => screen.getAllByRole("button").map((key) => key.textContent);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("LogOutView", () => {
  it("asks what to do with the shelf, with the key that keeps it lit", async () => {
    const on = show("choice");

    expect(screen.getByRole("heading", { name: "Log out" })).toHaveFocus();
    expect(screen.getByText("Elepé can keep your shelf and history on this computer, or delete them.")).toBeVisible();
    expect(labels()).toEqual(["Keep my shelf", "Delete everything", "Close"]);
    expect(screen.getByRole("button", { name: "Keep my shelf" })).toHaveClass("update__lit");
    await press("Delete everything");
    expect(on.onDelete).toHaveBeenCalledOnce();
    await press("Keep my shelf");
    expect(on.onKeep).toHaveBeenCalledOnce();
  });

  it("asks before it deletes, with Cancel first and lit", async () => {
    const on = show("ask");

    expect(screen.getByRole("heading", { name: "Delete everything?" })).toHaveFocus();
    expect(
      screen.getByText("Your shelf and history will be deleted. Spotify keeps your albums and latest plays."),
    ).toBeVisible();
    expect(labels()).toEqual(["Cancel", "Yes, delete", "Close"]);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass("update__lit");
    await press("Cancel");
    expect(on.onCancel).toHaveBeenCalledOnce();
    expect(on.onConfirm).not.toHaveBeenCalled();
    await press("Yes, delete");
    expect(on.onConfirm).toHaveBeenCalledOnce();
  });

  it("says that not everything was deleted, blinking on the dark band, and tries again", async () => {
    const on = show("failed");

    const text = screen.getByText("Not everything was deleted. Try again.");
    expect(text).toHaveClass("error-text");
    expect(text.closest("p")).toHaveClass("update__alert");
    expect(text.closest("p")).toHaveAttribute("role", "status");
    expect(labels()).toEqual(["Cancel", "Try again", "Close"]);
    await press("Try again");
    expect(on.onConfirm).toHaveBeenCalledOnce();
  });

  it("does nothing more while it deletes, and keeps its keys in place", async () => {
    const on = show("ask", true);

    for (const name of ["Cancel", "Yes, delete", "Close log out"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
      await press(name);
    }
    expect(on.onCancel).not.toHaveBeenCalled();
    expect(on.onConfirm).not.toHaveBeenCalled();
    expect(on.onClose).not.toHaveBeenCalled();
  });
});
