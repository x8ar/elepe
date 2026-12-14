import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { IpcError } from "../../ipc/bindings/IpcError";
import { TurntableContainer } from "./TurntableContainer";

const idle = {
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
  fault: null,
  has_next_side: false,
  polling_suspended: false,
  volume: { state: "no_device" },
};

/**
 * A backend with an empty platter and a device volume that answers, or fails
 * with `fail` for its first `failures` reads (all of them by default).
 */
function backend(fail?: IpcError, failures = Number.POSITIVE_INFINITY) {
  const sent: string[] = [];
  let reads = 0;
  mockIPC(
    (command) => {
      if (command.startsWith("plugin:event|")) return undefined;
      sent.push(command);
      if (command === "volume_get") {
        reads += 1;
        return fail && reads <= failures ? Promise.reject(fail) : { state: "level", percent: 40 };
      }
      return idle;
    },
    { shouldMockEvents: true },
  );
  return sent;
}

const slider = () => screen.getByRole("slider", { name: "Volume" });
const volumeReads = (sent: string[]) => sent.filter((command) => command === "volume_get");

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("the fader while logged out", () => {
  it("logged out makes no volume_get call and shows no display message", async () => {
    const sent = backend({ code: "LOGGED_OUT", message: "Logged out.", retryable: false });
    render(<TurntableContainer loggedIn={false} />);
    await waitFor(() => expect(sent).toContain("turntable_state"));

    fireEvent.focus(window);
    fireEvent.focus(window);

    expect(volumeReads(sent)).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("the fader reason reads Log in to control the volume", async () => {
    const { container } = render(<TurntableContainer loggedIn={false} />);

    expect(slider()).toHaveAttribute("aria-disabled", "true");
    expect(slider()).toHaveAttribute("aria-valuetext", "Log in to control the volume");
    expect(slider()).not.toHaveAttribute("aria-valuenow");
    expect(container.querySelector('[data-layer="fader-cap"]')).toBeNull();
  });

  it("reads the volume once the listener is logged in, and again when the window gains focus", async () => {
    const sent = backend();
    const { rerender } = render(<TurntableContainer loggedIn={false} />);
    await waitFor(() => expect(sent).toContain("turntable_state"));
    expect(volumeReads(sent)).toEqual([]);

    rerender(<TurntableContainer loggedIn />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    expect(volumeReads(sent)).toHaveLength(1);

    fireEvent.focus(window);
    await waitFor(() => expect(volumeReads(sent)).toHaveLength(2));
  });

  it("stops reading, and drops a message, when the session ends", async () => {
    const sent = backend({ code: "NETWORK", message: "No network.", retryable: true });
    const { rerender } = render(<TurntableContainer loggedIn />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Spotify could not be reached."));

    rerender(<TurntableContainer loggedIn={false} />);
    const before = volumeReads(sent).length;
    fireEvent.focus(window);

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(volumeReads(sent)).toHaveLength(before);
    expect(slider()).toHaveAttribute("aria-valuetext", "Log in to control the volume");
  });

  it("a failed first volume_get never leaves the fader at Checking and retries on focus", async () => {
    const sent = backend({ code: "NETWORK", message: "No network.", retryable: true }, 1);
    render(<TurntableContainer loggedIn />);

    // The failure is on the display, and the fader says it is off for that, not that it is still reading.
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(slider()).toHaveAttribute("aria-valuetext", "The volume could not be read");
    expect(slider()).toHaveAttribute("aria-disabled", "true");

    fireEvent.focus(window);

    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    expect(volumeReads(sent)).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("logged in, a volume failure takes the two display rows", async () => {
    backend({ code: "NETWORK", message: "No network.", retryable: true });
    const { container } = render(<TurntableContainer loggedIn />);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    const rows = [...container.querySelectorAll(".display__row .marquee")].map((row) =>
      row.getAttribute("aria-label"),
    );
    expect(rows).toEqual(["Spotify is unreachable.", "Check your connection."]);
  });
});
