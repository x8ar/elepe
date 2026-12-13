import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { IpcError } from "../../ipc/bindings/IpcError";
import type { VolumeView } from "../../ipc/bindings/VolumeView";
import { layers } from "./scene/layout";
import { snapshot, twoSides } from "./testFixtures";
import { TurntableContainer } from "./TurntableContainer";
import { cx } from "./volume/fader";

type Sent = { command: string; payload: Record<string, unknown> };

/** A backend with a playing record and a device volume the test controls. */
function backend(volume: { current: VolumeView; fail?: IpcError }) {
  const sent: Sent[] = [];
  mockIPC(
    (command, payload) => {
      if (command.startsWith("plugin:event|")) return undefined;
      sent.push({ command, payload: (payload ?? {}) as Record<string, unknown> });
      if (command === "volume_get") return volume.current;
      if (command === "volume_set") {
        if (volume.fail) return Promise.reject(volume.fail);
        const percent = (payload as { percent: number }).percent;
        volume.current = { state: "level", percent };
        return volume.current;
      }
      if (command === "album_sides") return twoSides;
      return snapshot({ volume: volume.current });
    },
    { shouldMockEvents: true },
  );
  return sent;
}

const slider = () => screen.findByRole("slider", { name: "Volume" });
/** Waits until the slider carries `attribute`: it starts as "checking" until the first read. */
const sliderHas = (attribute: string, value: string) =>
  waitFor(() =>
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveAttribute(attribute, value),
  );
const calls = (sent: Sent[], command: string) => sent.filter((entry) => entry.command === command);
const level = (percent: number): VolumeView => ({ state: "level", percent });
const capX = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-layer="fader-cap"]')?.style.getPropertyValue("--x");

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("the fader on the turntable", () => {
  it("reads the volume when the deck mounts and when the window gains focus", async () => {
    const sent = backend({ current: level(40) });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    expect(calls(sent, "volume_get")).toHaveLength(1);

    fireEvent.focus(window);
    await waitFor(() => expect(calls(sent, "volume_get")).toHaveLength(2));
  });

  it("moves the cap to a level changed outside Elepé, which a poll reports, without a request", async () => {
    const sent = backend({ current: level(40) });
    render(<TurntableContainer />);
    await slider();

    await act(() => emit("turntable://state", snapshot({ volume: level(20) })));

    await sliderHas("aria-valuenow", "20");
    expect(calls(sent, "volume_set")).toEqual([]);
  });

  it("a load snapshot without a volume keeps the level read at mount", async () => {
    backend({ current: level(40) });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");

    await act(() => emit("turntable://state", snapshot({ album_id: "a2", volume: null })));

    await sliderHas("aria-valuenow", "40");
    expect(await slider()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("the fader reads the volume again on load and on eject", async () => {
    const sent = backend({ current: level(40) });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    const idle = snapshot({ phase: "idle", album_id: null, side: null, track: null, volume: null });

    await act(() => emit("turntable://state", idle));
    await waitFor(() => expect(calls(sent, "volume_get")).toHaveLength(2));
    // A load puts the record on the platter with the needle up.
    await act(() =>
      emit("turntable://state", snapshot({ phase: "cued", album_id: "a2", volume: null })),
    );
    await waitFor(() => expect(calls(sent, "volume_get")).toHaveLength(3));
  });

  it("the turntable passes the fader playing only while the needle is down on a side", async () => {
    const sent = backend({ current: level(40) });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    const reads = () => calls(sent, "volume_get").length;
    expect(reads()).toBe(1);

    // Lifted, at the end of a side and with no record: the needle is not down.
    for (const phase of ["needle_up", "runout"] as const) {
      await act(() => emit("turntable://state", snapshot({ phase, volume: null })));
    }
    await act(() => emit("turntable://state", snapshot({ phase: "idle", album_id: null, volume: null })));
    await act(() => emit("turntable://state", snapshot({ phase: "cued", volume: null })));
    await waitFor(() => expect(reads()).toBe(3)); // the eject and the load, nothing else
    await act(() => Promise.resolve());
    expect(reads()).toBe(3);

    // The drop, with the record already on the platter: one read, none for the polls after.
    await act(() => emit("turntable://state", snapshot({ phase: "playing", volume: null })));
    await waitFor(() => expect(reads()).toBe(4));
    await act(() => emit("turntable://state", snapshot({ phase: "playing", volume: level(40) })));
    await act(() => Promise.resolve());
    expect(reads()).toBe(4);
  });

  it("sends a keyboard step to the device and keeps the new level", async () => {
    const user = userEvent.setup();
    const sent = backend({ current: level(40) });
    const { container } = render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    (await slider()).focus();

    await user.keyboard("{ArrowRight}");

    await waitFor(() => expect(calls(sent, "volume_set")).toEqual([
      { command: "volume_set", payload: { percent: 45 } },
    ]));
    await sliderHas("aria-valuenow", "45");
    expect(capX(container)).toBe(String(cx(45) - 4 - layers.volume.x));
  });

  it("is not a skip: no turntable command, no confirmation", async () => {
    const user = userEvent.setup();
    const sent = backend({ current: level(40) });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    (await slider()).focus();

    await user.keyboard("{End}");

    await waitFor(() => expect(calls(sent, "volume_set")).toHaveLength(1));
    expect(sent.filter((entry) => entry.command.startsWith("turntable_") &&
      entry.command !== "turntable_state")).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("restores the last confirmed level and tells why when the request fails", async () => {
    const user = userEvent.setup();
    backend({
      current: level(40),
      fail: { code: "RATE_LIMITED", message: "Slow down", retryable: true },
    });
    render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    (await slider()).focus();

    await user.keyboard("{PageUp}");

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Spotify asked Elepé to slow down. Wait a moment before the next action. The record is not affected.",
    );
    await sliderHas("aria-valuenow", "40");
  });

  it("the volume fault reaches the display as volumeFault, not the strip", async () => {
    const user = userEvent.setup();
    backend({
      current: level(40),
      fail: { code: "RATE_LIMITED", message: "Slow down", retryable: true },
    });
    const { container } = render(<TurntableContainer />);
    await sliderHas("aria-valuenow", "40");
    (await slider()).focus();

    await user.keyboard("{PageUp}");

    const notice = await screen.findByRole("status");
    expect(container.querySelector(".display")).toContainElement(notice);
    expect(container.querySelector(".turntable__actions")).not.toContainElement(notice);
    expect(notice).toHaveTextContent("The record is not affected.");
  });

  it("is off with a reason when there is no device", async () => {
    const sent = backend({ current: { state: "no_device" } });
    render(<TurntableContainer />);

    await sliderHas("aria-valuetext", "No device available");
    expect(await slider()).not.toHaveAttribute("aria-valuenow");
    expect(calls(sent, "volume_set")).toEqual([]);
  });

  it("is off with a reason on a device that cannot change volume", async () => {
    backend({ current: { state: "unsupported" } });
    render(<TurntableContainer />);

    await sliderHas("aria-valuetext", "This device cannot change volume");
  });
});
