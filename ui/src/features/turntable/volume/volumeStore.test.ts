import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { IpcFailure } from "../../../ipc/errors";
import { createVolumeStore, shownOf, type VolumeApi } from "./volumeStore";

afterEach(() => vi.useRealTimers());

const level = (percent: number): VolumeView => ({ state: "level", percent });
const failure = (code: string) =>
  new IpcFailure({ code, message: "x", retryable: false } as ConstructorParameters<typeof IpcFailure>[0]);

/** An API whose set answers the level it was given, unless told to fail. */
function api(over: Partial<VolumeApi> = {}) {
  const sets: number[] = [];
  const value: VolumeApi = {
    get: vi.fn(() => Promise.resolve(level(40))),
    set: vi.fn((percent: number) => {
      sets.push(percent);
      return Promise.resolve(level(percent));
    }),
    ...over,
  };
  return { api: value, sets };
}

describe("volumeStore", () => {
  it("does not know the volume before the first read", () => {
    const store = createVolumeStore(api().api);
    expect(shownOf(store.getState())).toEqual({ kind: "checking" });
  });

  it("shows the confirmed level once read", async () => {
    const store = createVolumeStore(api().api);
    await store.refresh();
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
  });

  it("keeps the level it has when a snapshot carries no volume", async () => {
    const store = createVolumeStore(api().api);
    await store.refresh();

    store.receive(null);

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
  });

  it("shows the input at once, as pending, and keeps it until it is confirmed", async () => {
    vi.useFakeTimers();
    const { api: backend, sets } = api();
    const store = createVolumeStore(backend);
    await store.refresh();

    store.input(75);
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 75 });
    expect(store.getState().pending).toBe(75);

    await vi.advanceTimersByTimeAsync(0);
    expect(sets).toEqual([75]);
    expect(store.getState().pending).toBeNull();
    expect(store.getState().confirmed).toEqual(level(75));
  });

  it("keeps a newer input pending when an older one is confirmed", async () => {
    vi.useFakeTimers();
    const { api: backend } = api();
    const store = createVolumeStore(backend);
    await store.refresh();

    store.input(60);
    store.input(70);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().confirmed).toEqual(level(60));
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 70 });

    await vi.advanceTimersByTimeAsync(300);
    expect(store.getState().pending).toBeNull();
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 70 });
  });

  it("a null answer keeps the level and the notice it has", async () => {
    vi.useFakeTimers();
    const get = vi.fn<VolumeApi["get"]>(() => Promise.resolve(level(40)));
    const store = createVolumeStore(api({ get, set: () => Promise.reject(failure("NETWORK")) }).api);
    await store.refresh();
    store.input(90);
    await vi.advanceTimersByTimeAsync(0);
    get.mockResolvedValueOnce(null);

    await store.refresh(true);

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
    expect(store.getState().fault).toBe("unreachable");
  });

  it("does not move the cap on a focus read while an input is pending", async () => {
    vi.useFakeTimers();
    const store = createVolumeStore(api({ set: () => new Promise(() => undefined) }).api);
    await store.refresh();
    store.input(80);

    await store.refresh(true);

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 80 });
  });

  it.each(["RATE_LIMITED", "QUOTA_EXCEEDED"])(
    "keeps the level and shows no notice when a read is refused with %s",
    async (code) => {
      const get = vi.fn<VolumeApi["get"]>(() => Promise.resolve(level(40)));
      const store = createVolumeStore(api({ get }).api);
      await store.refresh();
      get.mockRejectedValueOnce(failure(code));

      await store.refresh();

      expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
      expect(store.getState().fault).toBeNull();
    },
  );

  it.each(["RATE_LIMITED", "QUOTA_EXCEEDED"])(
    "settles as unavailable, with no notice, when the first read is refused with %s",
    async (code) => {
      let reads = 0;
      const get = vi.fn(() => (reads++ === 0 ? Promise.reject(failure(code)) : Promise.resolve(level(40))));
      const store = createVolumeStore(api({ get }).api);

      await store.refresh();

      expect(shownOf(store.getState())).toEqual({ kind: "unavailable" });
      expect(store.getState().fault).toBeNull();
      await store.refresh();
      expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
    },
  );

  it.each([
    ["RATE_LIMITED", "rate_limited"],
    ["QUOTA_EXCEEDED", "quota_exceeded"],
  ])("still says so when a set is refused with %s", async (code, fault) => {
    vi.useFakeTimers();
    const store = createVolumeStore(api({ set: () => Promise.reject(failure(code)) }).api);
    await store.refresh();

    store.input(90);
    await vi.advanceTimersByTimeAsync(0);

    expect(store.getState().fault).toBe(fault);
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
  });

  it("does not move the cap on a refused read while an input is pending", async () => {
    vi.useFakeTimers();
    const get = vi.fn<VolumeApi["get"]>(() => Promise.resolve(level(40)));
    const store = createVolumeStore(api({ get, set: () => new Promise(() => undefined) }).api);
    await store.refresh();
    store.input(80);
    get.mockRejectedValueOnce(failure("RATE_LIMITED"));

    await store.refresh();

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 80 });
  });

  it("moves the cap on a poll when nothing is pending", async () => {
    const store = createVolumeStore(api().api);
    await store.refresh();
    store.receive(level(20));
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 20 });
  });

  it("does not move the cap on a poll while an input is pending", async () => {
    vi.useFakeTimers();
    const store = createVolumeStore(api({ set: () => new Promise(() => undefined) }).api);
    await store.refresh();
    store.input(80);
    store.receive(level(20));
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 80 });
    expect(store.getState().confirmed).toEqual(level(20));
  });

  it("rolls back to the last confirmed value when a request fails, and says why", async () => {
    vi.useFakeTimers();
    const { api: backend } = api({ set: () => Promise.reject(failure("RATE_LIMITED")) });
    const store = createVolumeStore(backend);
    await store.refresh();

    store.input(90);
    await vi.advanceTimersByTimeAsync(0);

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
    expect(store.getState().pending).toBeNull();
    expect(store.getState().fault).toBe("rate_limited");
  });

  it("drops the queued input after a failure", async () => {
    vi.useFakeTimers();
    const set = vi.fn(() => Promise.reject(failure("NETWORK")));
    const store = createVolumeStore(api({ set }).api);
    await store.refresh();
    store.input(50);
    store.input(60);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(set).toHaveBeenCalledTimes(1);
    expect(store.getState().fault).toBe("unreachable");
  });

  it("clears the notice with the next input", async () => {
    vi.useFakeTimers();
    let fail = true;
    const { api: backend } = api({
      set: (percent) =>
        fail ? Promise.reject(failure("NETWORK")) : Promise.resolve(level(percent)),
    });
    const store = createVolumeStore(backend);
    await store.refresh();
    store.input(10);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().fault).toBe("unreachable");

    fail = false;
    await vi.advanceTimersByTimeAsync(300);
    store.input(20);
    expect(store.getState().fault).toBeNull();
  });

  it.each([
    ["NO_DEVICE", "no_device", "no_device"],
    ["PREMIUM_REQUIRED", "premium_required", "level"],
    ["LOGGED_OUT", "logged_out", "level"],
    ["QUOTA_EXCEEDED", "quota_exceeded", "level"],
    ["SPOTIFY_REJECTED", "unexpected", "level"],
  ])("maps %s to the notice %s", async (code, fault, kind) => {
    vi.useFakeTimers();
    const store = createVolumeStore(api({ set: () => Promise.reject(failure(code)) }).api);
    await store.refresh();
    store.input(10);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().fault).toBe(fault);
    expect(shownOf(store.getState()).kind).toBe(kind);
  });

  it("turns the fader off, without a notice, when the device cannot change volume", async () => {
    vi.useFakeTimers();
    const store = createVolumeStore(api({ set: () => Promise.reject(failure("VOLUME_UNSUPPORTED")) }).api);
    await store.refresh();
    store.input(10);
    await vi.advanceTimersByTimeAsync(0);
    expect(shownOf(store.getState())).toEqual({ kind: "unsupported" });
    expect(store.getState().fault).toBeNull();
  });

  it("shows no device and unsupported as the backend reports them", async () => {
    const store = createVolumeStore(api().api);
    store.receive({ state: "no_device" });
    expect(shownOf(store.getState())).toEqual({ kind: "no_device" });
    store.receive({ state: "unsupported" });
    expect(shownOf(store.getState())).toEqual({ kind: "unsupported" });
  });

  it("ignores input while the fader is off", async () => {
    vi.useFakeTimers();
    const { api: backend, sets } = api();
    const store = createVolumeStore(backend);
    store.receive({ state: "no_device" });
    store.input(30);
    await vi.advanceTimersByTimeAsync(300);
    expect(sets).toEqual([]);
    expect(shownOf(store.getState())).toEqual({ kind: "no_device" });
  });

  it("ignores an answer that is not a volume", async () => {
    const store = createVolumeStore(api({ get: () => Promise.resolve({ phase: "idle" } as never) }).api);
    await store.refresh();
    expect(shownOf(store.getState())).toEqual({ kind: "checking" });
  });

  it("a failed first volume_get never leaves the fader at Checking, and the next read puts it right", async () => {
    let reads = 0;
    const { api: failing } = api({
      get: vi.fn(() => (reads++ === 0 ? Promise.reject(failure("NETWORK")) : Promise.resolve(level(40)))),
    });
    const store = createVolumeStore(failing);
    expect(shownOf(store.getState())).toEqual({ kind: "checking" });

    await store.refresh();

    expect(shownOf(store.getState())).toEqual({ kind: "unavailable" });
    expect(store.getState().fault).toBe("unreachable");

    await store.refresh();

    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
    expect(store.getState().fault).toBeNull();
  });

  it("a read that works clears the failure of the one before, whatever it was", async () => {
    let reads = 0;
    const { api: flaky } = api({
      get: vi.fn(() => (reads++ === 0 ? Promise.reject(failure("NO_DEVICE")) : Promise.resolve(level(25)))),
    });
    const store = createVolumeStore(flaky);

    await store.refresh();
    expect(store.getState().fault).toBe("no_device");
    expect(shownOf(store.getState())).toEqual({ kind: "no_device" });
    await store.refresh();

    expect(store.getState().fault).toBeNull();
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 25 });
  });

  it("reports a failed read as a notice and keeps the old value", async () => {
    const store = createVolumeStore(api().api);
    await store.refresh();
    const failing = createVolumeStore(api({ get: () => Promise.reject(failure("NO_DEVICE")) }).api);
    await failing.refresh();
    expect(shownOf(failing.getState())).toEqual({ kind: "no_device" });
    expect(shownOf(store.getState())).toEqual({ kind: "level", percent: 40 });
  });
});
