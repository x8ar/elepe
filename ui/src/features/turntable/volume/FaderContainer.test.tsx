import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { FaderContainer } from "./FaderContainer";
import { createVolumeStore, type VolumeApi } from "./volumeStore";

afterEach(cleanup);

const level = (percent: number): VolumeView => ({ state: "level", percent });

/** A device whose volume the test moves between reads. */
function device(first: VolumeView = level(40)) {
  const current = { view: first };
  const api: VolumeApi = {
    get: vi.fn(() => Promise.resolve(current.view)),
    set: vi.fn((percent: number) => Promise.resolve(level(percent))),
  };
  return { api, current, store: createVolumeStore(api) };
}

const slider = () => screen.getByRole("slider", { name: "Volume" });
const reads = (api: VolumeApi) => vi.mocked(api.get).mock.calls.length;

describe("the fader container follows the record on the platter", () => {
  it("reads the volume again when a record is loaded and when it is ejected", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} albumId={null} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    expect(reads(api)).toBe(1);

    rerender(<FaderContainer store={store} albumId="a1" />);
    await waitFor(() => expect(reads(api)).toBe(2));

    rerender(<FaderContainer store={store} albumId={null} />);
    await waitFor(() => expect(reads(api)).toBe(3));
  });

  it("reads again for a disc change, from one record straight to another", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} albumId="a1" />);
    await waitFor(() => expect(reads(api)).toBe(1));

    rerender(<FaderContainer store={store} albumId="a2" />);

    await waitFor(() => expect(reads(api)).toBe(2));
  });

  it("does not read again while the record stays and while it is not yet known", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} />);
    await waitFor(() => expect(reads(api)).toBe(1));

    rerender(<FaderContainer store={store} albumId="a1" />);
    rerender(<FaderContainer store={store} albumId="a1" polled={level(40)} />);
    rerender(<FaderContainer store={store} />);
    rerender(<FaderContainer store={store} albumId="a1" />);

    await act(() => Promise.resolve());
    expect(reads(api)).toBe(1);
  });

  it("brings the cap back after one read, with no wait for a poll", async () => {
    const { api, current, store } = device(level(40));
    const { rerender } = render(<FaderContainer store={store} albumId="a1" />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    // A poll that found no player took the level away.
    act(() => store.receive({ state: "no_device" }));
    expect(slider()).not.toHaveAttribute("aria-valuenow");

    current.view = level(55);
    rerender(<FaderContainer store={store} albumId={null} />);

    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "55"));
    expect(reads(api)).toBe(2);
  });

  it("logged out: a platter change issues no volume read", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} albumId={null} loggedIn={false} />);

    rerender(<FaderContainer store={store} albumId="a1" loggedIn={false} />);
    rerender(<FaderContainer store={store} albumId={null} loggedIn={false} />);

    await act(() => Promise.resolve());
    expect(reads(api)).toBe(0);
    expect(slider()).toHaveAttribute("aria-valuetext", "Log in to control the volume");
  });
});

describe("the fader container follows the needle", () => {
  it("the fader reads the volume again when the needle goes down", async () => {
    const { api, current, store } = device(level(40));
    const { rerender } = render(<FaderContainer store={store} albumId="a1" playing={false} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    expect(reads(api)).toBe(1);

    current.view = level(65);
    rerender(<FaderContainer store={store} albumId="a1" playing />);

    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "65"));
    expect(reads(api)).toBe(2);
  });

  it("not when it is lifted, and not twice at mount with the needle down", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} albumId="a1" playing />);
    await waitFor(() => expect(reads(api)).toBe(1));

    rerender(<FaderContainer store={store} albumId="a1" playing={false} />);
    rerender(<FaderContainer store={store} albumId="a1" playing={false} />);
    await act(() => Promise.resolve());
    expect(reads(api)).toBe(1);

    rerender(<FaderContainer store={store} albumId="a1" playing />);
    await waitFor(() => expect(reads(api)).toBe(2));
    rerender(<FaderContainer store={store} albumId="a1" playing />);
    await act(() => Promise.resolve());
    expect(reads(api)).toBe(2);
  });

  it("does not read when the prop is not given at all", async () => {
    const { api, store } = device();
    const { rerender } = render(<FaderContainer store={store} albumId="a1" />);
    await waitFor(() => expect(reads(api)).toBe(1));

    rerender(<FaderContainer store={store} albumId="a1" playing={false} />);

    await act(() => Promise.resolve());
    expect(reads(api)).toBe(1);
  });

  it("logged out: the needle going down issues no volume read", async () => {
    const { api, store } = device();
    const { rerender } = render(
      <FaderContainer store={store} albumId="a1" playing={false} loggedIn={false} />,
    );

    rerender(<FaderContainer store={store} albumId="a1" playing loggedIn={false} />);

    await act(() => Promise.resolve());
    expect(reads(api)).toBe(0);
  });
});
