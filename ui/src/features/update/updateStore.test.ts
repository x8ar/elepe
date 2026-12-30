import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { createUpdateStore, type UpdateApi } from "./updateStore";

const snapshot = (change: Partial<UpdateSnapshot> = {}): UpdateSnapshot => ({
  phase: "idle",
  installed: "1.1.0",
  offered: null,
  received: null,
  total: null,
  problem: null,
  news: false,
  ...change,
});
const OFFER = snapshot({ phase: "offered", offered: "1.2.0" });

function setup(change: Partial<UpdateApi> = {}) {
  let tell: (next: UpdateSnapshot) => void = () => undefined;
  const stop = vi.fn();
  const api = {
    state: vi.fn(async () => OFFER),
    check: vi.fn(async () => OFFER),
    start: vi.fn(async () => "started" as const),
    notNow: vi.fn(async () => snapshot()),
    skip: vi.fn(async () => snapshot()),
    newsSeen: vi.fn(async () => snapshot()),
    ...change,
  };
  const events = vi.fn(async (handler: typeof tell) => {
    tell = handler;
    return stop;
  });
  const store = createUpdateStore(api, events);
  return { api, events, store, stop, tell: (next: UpdateSnapshot) => tell(next) };
}

describe("createUpdateStore", () => {
  it("knows nothing until it listens, then holds what the backend says", async () => {
    const { store, api } = setup();
    expect(store.getState()).toBeNull();
    expect(api.state).not.toHaveBeenCalled();

    store.listen();

    await vi.waitFor(() => expect(store.getState()).toEqual(OFFER));
  });

  it("asks for the state only once it hears the changes, so none falls between", async () => {
    const order: string[] = [];
    const heard = createUpdateStore(
      { ...setup().api, state: async () => (order.push("state"), OFFER) },
      async () => (order.push("events"), () => undefined),
    );
    heard.listen();
    await vi.waitFor(() => expect(heard.getState()).toEqual(OFFER));

    expect(order).toEqual(["events", "state"]);
  });

  it("keeps a change that arrives before the answer it asked for", async () => {
    let answer: (value: UpdateSnapshot) => void = () => undefined;
    const { store, api, tell } = setup({ state: vi.fn(() => new Promise<UpdateSnapshot>((done) => (answer = done))) });
    store.listen();
    await vi.waitFor(() => expect(api.state).toHaveBeenCalled());

    tell(OFFER);
    answer(snapshot());
    await Promise.resolve();
    await Promise.resolve();

    expect(store.getState()).toEqual(OFFER);
  });

  it("tells its subscribers of every change, until they leave", async () => {
    const { store, tell } = setup();
    store.listen();
    await vi.waitFor(() => expect(store.getState()).not.toBeNull());
    const listener = vi.fn();
    const leave = store.subscribe(listener);

    tell(snapshot({ phase: "looking" }));
    leave();
    tell(snapshot());

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("stops the events when nobody listens any more, also when they arrive late", async () => {
    const { store, stop, api } = setup();

    store.listen()();

    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(api.state).not.toHaveBeenCalled();
  });

  it("names the version on offer in every choice", async () => {
    const { store, api } = setup();
    store.listen();
    await vi.waitFor(() => expect(store.getState()).toEqual(OFFER));

    await store.start();
    await store.notNow();
    expect(store.getState()).toEqual(snapshot());
    await store.skip();

    expect(api.start).toHaveBeenCalledExactlyOnceWith("1.2.0");
    expect(api.notNow).toHaveBeenCalledExactlyOnceWith("1.2.0");
    // Nothing is on offer any more, so there is nothing to skip.
    expect(api.skip).not.toHaveBeenCalled();
  });

  it("looks and marks the news as seen, and holds what comes back", async () => {
    const { store } = setup();

    await store.look();
    expect(store.getState()).toEqual(OFFER);
    await store.newsSeen();
    expect(store.getState()).toEqual(snapshot());
  });

  it("says that Spotify did not answer when the turntable cannot tell whether a side plays", async () => {
    const { store } = setup({ start: vi.fn(() => Promise.reject(new Error("no answer"))) });
    store.listen();
    await vi.waitFor(() => expect(store.getState()).toEqual(OFFER));

    await store.start();

    expect(store.getState()).toEqual({ ...OFFER, problem: "playerSilent" });
  });

  it("says that a side is playing also when the backend had already said it", async () => {
    // No event comes: for the backend nothing changed since the first refusal.
    const start = vi.fn<UpdateApi["start"]>().mockRejectedValueOnce(new Error("no answer")).mockResolvedValue("sidePlaying");
    const { store } = setup({ start });
    store.listen();
    await vi.waitFor(() => expect(store.getState()).toEqual(OFFER));

    await store.start();
    await store.start();

    expect(store.getState()).toEqual({ ...OFFER, problem: "sidePlaying" });
  });

  it("survives a backend that refuses everything", async () => {
    const no = vi.fn(() => Promise.reject(new Error("no")));
    const { store } = setup({ state: no, check: no, newsSeen: no });
    store.listen();

    await store.look();
    await store.newsSeen();

    expect(store.getState()).toBeNull();
  });
});
