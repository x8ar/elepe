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
    set: vi.fn((percent: number) => {
      current.view = level(percent);
      return Promise.resolve(level(percent));
    }),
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

describe("the fader container takes a polled level only when it is news", () => {
  /** The listener drags the fader from the page and the backend confirms it. */
  async function setFromFader(api: VolumeApi, percent: number) {
    act(() => store.input(percent));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith(percent));
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", String(percent)));
  }
  let store: ReturnType<typeof device>["store"];

  it("a level set from the fader is not overwritten by a repeated stale polled level on lift and play", async () => {
    const dev = device(level(74));
    store = dev.store;
    const { rerender } = render(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "74"));
    await setFromFader(dev.api, 44);

    // Lift, then play: every answer carries the driver's cached 74, a fresh object each time.
    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} playing={false} />);
    await act(() => Promise.resolve());
    expect(slider()).toHaveAttribute("aria-valuenow", "44");
    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} playing />);
    await act(() => Promise.resolve());
    expect(slider()).toHaveAttribute("aria-valuenow", "44");
  });

  it("a new polled level that differs from the previous poll is shown", async () => {
    const dev = device(level(74));
    store = dev.store;
    const { rerender } = render(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "74"));
    await setFromFader(dev.api, 44);

    // The listener changed the volume inside Spotify: the poll moved on from 74.
    rerender(<FaderContainer store={store} albumId="a1" polled={level(60)} />);
    expect(slider()).toHaveAttribute("aria-valuenow", "60");

    // 60 repeated is stale from here on, and a move back to 74 is news again.
    await setFromFader(dev.api, 30);
    rerender(<FaderContainer store={store} albumId="a1" polled={level(60)} />);
    await act(() => Promise.resolve());
    expect(slider()).toHaveAttribute("aria-valuenow", "30");
    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    expect(slider()).toHaveAttribute("aria-valuenow", "74");
  });

  it("the first poll is accepted, and so is the first one that differs after a new record", async () => {
    const dev = device(level(40));
    store = dev.store;
    const { rerender } = render(<FaderContainer store={store} albumId={null} polled={null} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));

    // Nothing was polled before: the first level is news.
    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    expect(slider()).toHaveAttribute("aria-valuenow", "74");

    // Eject, then a new record whose first poll differs.
    rerender(<FaderContainer store={store} albumId={null} polled={null} />);
    rerender(<FaderContainer store={store} albumId="a2" polled={level(50)} />);
    expect(slider()).toHaveAttribute("aria-valuenow", "50");
  });

  it("a stale level repeated after a new record does not beat the read the record triggered", async () => {
    const dev = device(level(74));
    store = dev.store;
    const { rerender } = render(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "74"));
    await setFromFader(dev.api, 44);
    dev.current.view = level(44);

    // Eject (no poll to carry), then a load: the read it triggers answers 44, and
    // only then does the load's answer repeat the cached 74.
    rerender(<FaderContainer store={store} albumId={null} polled={null} />);
    rerender(<FaderContainer store={store} albumId="a2" polled={null} />);
    await waitFor(() => expect(reads(dev.api)).toBe(3));
    await act(() => Promise.resolve());
    rerender(<FaderContainer store={store} albumId="a2" polled={level(74)} />);
    await act(() => Promise.resolve());
    expect(slider()).toHaveAttribute("aria-valuenow", "44");
  });

  it("a poll that finds no player is news, and the level after it is too", async () => {
    const dev = device(level(74));
    store = dev.store;
    const { rerender } = render(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "74"));

    rerender(<FaderContainer store={store} albumId="a1" polled={{ state: "no_device" }} />);
    expect(slider()).not.toHaveAttribute("aria-valuenow");

    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} />);
    expect(slider()).toHaveAttribute("aria-valuenow", "74");
  });

  it("a level polled while logged out is not applied, and the login read decides", async () => {
    const dev = device(level(44));
    store = dev.store;
    const { rerender } = render(
      <FaderContainer store={store} albumId="a1" polled={level(74)} loggedIn={false} />,
    );
    rerender(<FaderContainer store={store} albumId="a1" polled={level(74)} loggedIn />);

    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "44"));
    await act(() => Promise.resolve());
    expect(slider()).toHaveAttribute("aria-valuenow", "44");
  });
});

describe("the fader container reads when the window gets the focus", () => {
  const focus = () => act(() => void window.dispatchEvent(new Event("focus")));

  async function mounted(dev: ReturnType<typeof device>, polled: VolumeView) {
    render(<FaderContainer store={dev.store} albumId="a1" polled={polled} />);
    await waitFor(() => expect(reads(dev.api)).toBe(1));
  }

  it("makes one call, marked as the focus's", async () => {
    const dev = device();
    await mounted(dev, level(40));

    await focus();

    expect(reads(dev.api)).toBe(2);
    expect(dev.api.get).toHaveBeenLastCalledWith(true);
    expect(vi.mocked(dev.api.get).mock.calls[0]).toEqual([undefined]);
  });

  it("an answer that repeats the last poll sets the fader", async () => {
    const dev = device(level(74));
    await mounted(dev, level(74));
    act(() => dev.store.input(44));
    await waitFor(() => expect(dev.api.set).toHaveBeenCalledWith(44));
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "44"));
    // Set back to 74 inside Spotify: the poll still says what it said before.
    dev.current.view = level(74);

    await focus();

    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "74"));
  });

  it("a null answer changes nothing", async () => {
    const dev = device(level(40));
    await mounted(dev, level(40));
    await waitFor(() => expect(slider()).toHaveAttribute("aria-valuenow", "40"));
    vi.mocked(dev.api.get).mockResolvedValueOnce(null);

    await focus();

    expect(reads(dev.api)).toBe(2);
    expect(slider()).toHaveAttribute("aria-valuenow", "40");
  });

  it("logged out: the focus makes no call", async () => {
    const dev = device();
    render(<FaderContainer store={dev.store} loggedIn={false} />);

    await focus();

    expect(reads(dev.api)).toBe(0);
  });
});
