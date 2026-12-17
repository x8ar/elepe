import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";
import { IpcFailure } from "../../ipc/errors";
import { sides, snapshot } from "./testFixtures";
import { createTurntableStore, type TurntableApi, type TurntableStore } from "./turntableStore";

const failure = (code: "NOT_ALLOWED" | "NOTHING_TO_PLAY" | "NETWORK" | "TURNTABLE_STOPPED") =>
  new IpcFailure({
    code,
    message: `copy for ${code}`,
    retryable: code === "NETWORK",
  });

const idle = snapshot({
  phase: "idle",
  album_id: null,
  side: null,
  track: null,
  track_ms: null,
  side_ms: null,
});
const cued = snapshot({
  phase: "cued",
  track: null,
  track_ms: null,
  side_ms: null,
});
const playing = snapshot({ phase: "playing" });

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: Deferred<T>["resolve"] = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface Calls {
  state: number;
  load: string[];
  dropNeedle: number;
  chooseSide: number[];
  chooseTrack: number[];
  liftNeedle: number;
  flip: number;
  eject: number;
  sides: string[];
}

/** A turntable that answers every call with `answer`; `overrides` replace single calls. */
function fakeApi(
  answer: TurntableSnapshot = idle,
  overrides: Partial<TurntableApi> = {},
): TurntableApi & { calls: Calls } {
  const calls: Calls = {
    state: 0,
    load: [],
    dropNeedle: 0,
    chooseSide: [],
    chooseTrack: [],
    liftNeedle: 0,
    flip: 0,
    eject: 0,
    sides: [],
  };
  return {
    calls,
    state: () => {
      calls.state += 1;
      return Promise.resolve(answer);
    },
    load: (albumId) => {
      calls.load.push(albumId);
      return Promise.resolve(answer);
    },
    dropNeedle: () => {
      calls.dropNeedle += 1;
      return Promise.resolve(answer);
    },
    chooseSide: (side) => {
      calls.chooseSide.push(side);
      return Promise.resolve(answer);
    },
    chooseTrack: (track) => {
      calls.chooseTrack.push(track);
      return Promise.resolve(answer);
    },
    liftNeedle: () => {
      calls.liftNeedle += 1;
      return Promise.resolve(answer);
    },
    flip: () => {
      calls.flip += 1;
      return Promise.resolve(answer);
    },
    eject: () => {
      calls.eject += 1;
      return Promise.resolve(answer);
    },
    sides: (albumId) => {
      calls.sides.push(albumId);
      return Promise.resolve({ ...sides, album_id: albumId });
    },
    ...overrides,
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function listen(store: TurntableStore) {
  const seen: string[] = [];
  store.subscribe(() => seen.push(store.getState().kind));
  return seen;
}

describe("refresh", () => {
  it("starts out loading and shows an empty platter when nothing is on it", async () => {
    const store = createTurntableStore(fakeApi(idle));
    expect(store.getState()).toEqual({ kind: "loading" });

    await store.refresh();

    expect(store.getState()).toEqual({ kind: "idle", notice: null });
  });

  it("shows a record that is already on the platter, with its sides", async () => {
    const api = fakeApi(playing);
    const store = createTurntableStore(api, () => 7);

    await store.refresh();
    await settle();

    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
      at: 7,
      sides,
    });
    expect(api.calls.sides).toEqual(["a1"]);
  });

  it("is an error with a retry when the turntable cannot be read, and recovers", async () => {
    let calls = 0;
    const api = fakeApi(idle, {
      state: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(failure("NETWORK")) : Promise.resolve(idle);
      },
    });
    const store = createTurntableStore(api);

    await store.refresh();
    expect(store.getState()).toEqual({
      kind: "error",
      message: "copy for NETWORK",
      retryable: true,
    });

    await store.refresh();
    expect(store.getState()).toEqual({ kind: "idle", notice: null });
  });

  it("notifies listeners when the state changes and stops after unsubscribe", async () => {
    const store = createTurntableStore(fakeApi(idle));
    const seen: string[] = [];
    const stop = store.subscribe(() => seen.push(store.getState().kind));

    await store.refresh();
    stop();
    store.receive(cued);

    expect(seen).toEqual(["idle"]);
  });
});

describe("receive", () => {
  it("follows the snapshots the backend pushes", () => {
    const store = createTurntableStore(fakeApi(), () => 3);

    store.receive(playing);

    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
      at: 3,
    });
    store.receive(idle);
    expect(store.getState()).toEqual({ kind: "idle", notice: null });
  });

  it("asks for the sides once per record, not on every snapshot", async () => {
    const api = fakeApi();
    const store = createTurntableStore(api);

    store.receive(playing);
    store.receive(snapshot({ track: 1 }));
    await settle();
    store.receive(snapshot({ track: 2 }));
    await settle();

    expect(api.calls.sides).toEqual(["a1"]);
    expect(store.getState()).toMatchObject({ sides });
  });

  it("drops sides that arrive after another record took the platter", async () => {
    const late = deferred<typeof sides>();
    const api = fakeApi(idle, {
      sides: (albumId) =>
        albumId === "a1"
          ? late.promise
          : Promise.resolve({ ...sides, album_id: albumId, title: "Other" }),
    });
    const store = createTurntableStore(api);

    store.receive(snapshot({ album_id: "a1" }));
    store.receive(snapshot({ album_id: "b2" }));
    await settle();
    late.resolve(sides);
    await settle();

    expect(store.getState()).toMatchObject({
      snapshot: { album_id: "b2" },
      sides: { title: "Other" },
    });
  });

  it("still works when the sides cannot be read", async () => {
    const api = fakeApi(idle, {
      sides: () => Promise.reject(failure("NETWORK")),
    });
    const store = createTurntableStore(api);

    store.receive(playing);
    await settle();

    expect(store.getState()).toMatchObject({ kind: "record", sides: null });
  });
});

describe("load asks for the sides together with the load (R3-3)", () => {
  it("sends the two requests at once: both are out before either answers", () => {
    const lateLoad = deferred<TurntableSnapshot>();
    const calls: string[] = [];
    const store = createTurntableStore(
      fakeApi(cued, {
        load: (albumId) => {
          calls.push(`load ${albumId}`);
          return lateLoad.promise;
        },
        sides: (albumId) => {
          calls.push(`sides ${albumId}`);
          return Promise.resolve({ ...sides, album_id: albumId });
        },
      }),
    );

    void store.load("a1");

    expect([...calls].sort()).toEqual(["load a1", "sides a1"]);
  });

  it("with the sides there first, the first record state already holds them and they are asked once more after the load", async () => {
    const answer = deferred<TurntableSnapshot>();
    const api = fakeApi(cued, { load: () => answer.promise });
    const store = createTurntableStore(api);
    const states: unknown[] = [];
    store.subscribe(() => states.push(store.getState()));

    const loading = store.load("a1");
    await settle();
    expect(store.getState()).toEqual({ kind: "loading" });
    answer.resolve(cued);
    await loading;
    await settle();

    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({ kind: "record", snapshot: cued, sides });
    // One ask with the load, and one after it has answered (R4-5); the equal answer changes nothing.
    expect(api.calls.sides).toEqual(["a1", "a1"]);
  });

  it("with the sides slower, the load does not wait for them: the record shows at once and they arrive when they do", async () => {
    const slow = deferred<typeof sides>();
    const asked: string[] = [];
    const store = createTurntableStore(
      fakeApi(cued, {
        sides: (albumId) => {
          asked.push(albumId);
          return slow.promise;
        },
      }),
    );

    await store.load("a1");
    expect(store.getState()).toMatchObject({ kind: "record", snapshot: cued, sides: null });

    slow.resolve(sides);
    await settle();

    expect(store.getState()).toMatchObject({ kind: "record", sides });
    // One ask with the load and one after it has answered (R4-5).
    expect(asked).toEqual(["a1", "a1"]);
  });

  it("a failed answer does not delay or fail the load: the record is shown with no names and no notice", async () => {
    const api = fakeApi(cued, { sides: () => Promise.reject(failure("NETWORK")) });
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();

    expect(store.getState()).toMatchObject({ kind: "record", sides: null, notice: null });
  });

  it("sides of another album that were asked for do not land on the record that took the platter", async () => {
    const slow = deferred<typeof sides>();
    const api = fakeApi(snapshot({ album_id: "b2", phase: "cued" }), {
      sides: (albumId) => (albumId === "a1" ? slow.promise : Promise.resolve({ ...sides, album_id: albumId, title: "Other" })),
    });
    const store = createTurntableStore(api);

    void store.load("a1");
    await settle();
    store.receive(snapshot({ album_id: "b2", phase: "cued" }));
    await settle();
    slow.resolve(sides);
    await settle();

    expect(store.getState()).toMatchObject({ snapshot: { album_id: "b2" }, sides: { title: "Other" } });
  });
});

describe("the record keeps the sides it was pressed with (R4-5)", () => {
  const early = { ...sides, title: "Read before the record was pressed" };
  const pressed = { ...sides, title: "Pressed", sides: sides.sides.slice(0, 1) };

  /** An api that answers the asks for the sides one by one, and the last one again after that. */
  function asking(first: () => Promise<typeof sides>, second: () => Promise<typeof sides>) {
    let asked = 0;
    const api = fakeApi(cued, {
      sides: (albumId) => {
        api.calls.sides.push(albumId);
        asked += 1;
        return asked === 1 ? first() : second();
      },
    });
    return api;
  }
  const answer = (value: typeof sides) => () => Promise.resolve(value);

  const sidesOf = (store: TurntableStore) => (store.getState() as { sides: unknown }).sides;

  it("sides asked before the load are replaced by the pressed ones", async () => {
    const api = asking(answer(early), answer(pressed));
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();

    expect(api.calls.sides).toEqual(["a1", "a1"]);
    expect(store.getState()).toMatchObject({ kind: "record", sides: pressed });
  });

  it("an equal answer keeps the same object and changes nothing on screen", async () => {
    // The sides asked with the load are there before its snapshot, so the first record state holds them.
    const load = deferred<TurntableSnapshot>();
    const store = createTurntableStore(fakeApi(cued, { load: () => load.promise }));
    const states: unknown[] = [];
    store.subscribe(() => states.push(store.getState()));

    const loading = store.load("a1");
    await settle();
    load.resolve(cued);
    await loading;
    await settle();

    expect(states).toHaveLength(1);
    expect(sidesOf(store)).toBe((states[0] as { sides: unknown }).sides);
  });

  it("a later snapshot of the same record does not ask again", async () => {
    const api = asking(answer(early), answer(pressed));
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();
    store.receive(snapshot({ phase: "playing", track: 1 }));
    store.receive(snapshot({ phase: "playing", track: 2 }));
    await settle();

    expect(api.calls.sides).toEqual(["a1", "a1"]);
    expect(sidesOf(store)).toBe(pressed);
  });

  it("an answer read before the load that arrives last does not replace the pressed ones", async () => {
    const slow = deferred<typeof sides>();
    const api = asking(() => slow.promise, answer(pressed));
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();
    expect(sidesOf(store)).toBe(pressed);
    slow.resolve(early);
    await settle();

    expect(sidesOf(store)).toBe(pressed);
  });

  it("a failed ask after the load leaves the sides that were read", async () => {
    const api = asking(answer(early), () => Promise.reject(failure("NETWORK")));
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();

    expect(sidesOf(store)).toBe(early);
  });

  it("asks twice again for a record that was put back and loaded again", async () => {
    const api = fakeApi(cued, { eject: () => Promise.resolve(idle) });
    const store = createTurntableStore(api);

    await store.load("a1");
    await settle();
    await store.eject();
    await store.load("a1");
    await settle();

    expect(api.calls.sides).toEqual(["a1", "a1", "a1", "a1"]);
  });
});

describe("commands", () => {
  it("loads an album onto the platter and starts nothing", async () => {
    const api = fakeApi(cued);
    const store = createTurntableStore(api);

    await store.load("a1");

    expect(api.calls.load).toEqual(["a1"]);
    expect(api.calls.dropNeedle).toBe(0);
    expect(store.getState()).toMatchObject({ kind: "record", snapshot: cued });
  });

  it("drops the needle where it was lifted, or at the cued track, showing the side playing", async () => {
    const api = fakeApi(playing);
    const store = createTurntableStore(api);
    store.receive(snapshot({ phase: "cued", track: 1 }));

    await store.dropNeedle();

    expect(api.calls.dropNeedle).toBe(1);
    expect(store.getState()).toMatchObject({ snapshot: playing });
  });

  it("chooses a side and shows the record cued on it", async () => {
    const onSideB = snapshot({
      phase: "cued",
      side: 1,
      track: null,
      track_ms: null,
      side_ms: null,
    });
    const api = fakeApi(onSideB);
    const store = createTurntableStore(api);
    store.receive(snapshot({ phase: "needle_up" }));

    await store.chooseSide(1);

    expect(api.calls.chooseSide).toEqual([1]);
    expect(api.calls.dropNeedle).toBe(0);
    expect(store.getState()).toMatchObject({ kind: "record", snapshot: onSideB });
  });

  it("chooses a track, counting from zero, and shows the record cued there", async () => {
    const atThird = snapshot({ phase: "cued", track: 2, track_ms: 0, side_ms: 600_000 });
    const api = fakeApi(atThird);
    const store = createTurntableStore(api);
    store.receive(snapshot({ phase: "cued", track: null, track_ms: null, side_ms: null }));

    await store.chooseTrack(2);
    await store.chooseTrack(0);

    expect(api.calls.chooseTrack).toEqual([2, 0]);
    expect(api.calls.dropNeedle).toBe(0);
    expect(store.getState()).toMatchObject({ snapshot: atThird });
  });

  it("keeps the record and reads again when a choice is refused", async () => {
    const api = fakeApi(playing, {
      chooseSide: () => Promise.reject(failure("NOT_ALLOWED")),
      chooseTrack: () => Promise.reject(failure("NOT_ALLOWED")),
    });
    const store = createTurntableStore(api);
    store.receive(playing);

    await store.chooseSide(1);
    await store.chooseTrack(1);

    expect(api.calls.state).toBe(2);
    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
      notice: { message: "copy for NOT_ALLOWED", retryable: false },
    });
  });

  it("lifts the needle, flips and ejects, showing each result", async () => {
    const lifted = snapshot({ phase: "needle_up" });
    const api = fakeApi(lifted, { eject: () => Promise.resolve(idle) });
    const store = createTurntableStore(api);

    await store.liftNeedle();
    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: lifted,
    });
    await store.flip();
    expect(api.calls).toMatchObject({ liftNeedle: 1, flip: 1 });
    await store.eject();
    expect(store.getState()).toEqual({ kind: "idle", notice: null });
  });

  it("keeps the record and notes a refused action", async () => {
    const api = fakeApi(playing, {
      liftNeedle: () => Promise.reject(failure("NOTHING_TO_PLAY")),
    });
    const store = createTurntableStore(api);
    store.receive(playing);

    await store.liftNeedle();

    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
      notice: { message: "copy for NOTHING_TO_PLAY", retryable: false },
    });
  });

  it("notes why a record could not be loaded on the empty platter", async () => {
    const api = fakeApi(idle, {
      load: () => Promise.reject(failure("NOTHING_TO_PLAY")),
    });
    const store = createTurntableStore(api);
    await store.refresh();

    await store.load("blank-only");

    expect(store.getState()).toEqual({
      kind: "idle",
      notice: { message: "copy for NOTHING_TO_PLAY", retryable: false },
    });
  });

  it("clears an earlier notice when the next action starts", async () => {
    const next = deferred<TurntableSnapshot>();
    let refuse = true;
    const api = fakeApi(playing, {
      liftNeedle: () => (refuse ? Promise.reject(failure("NOTHING_TO_PLAY")) : next.promise),
    });
    const store = createTurntableStore(api);
    store.receive(playing);
    await store.liftNeedle();
    expect(store.getState()).toMatchObject({
      notice: { message: "copy for NOTHING_TO_PLAY" },
    });
    refuse = false;

    const pending = store.liftNeedle();

    expect(store.getState()).toMatchObject({ notice: null });
    next.resolve(snapshot({ phase: "needle_up" }));
    await pending;
  });

  it("reads the turntable again after a refused action, because the screen was out of date", async () => {
    const api = fakeApi(idle, {
      flip: () => Promise.reject(failure("NOT_ALLOWED")),
      state: () => Promise.resolve(snapshot({ phase: "needle_up" })),
    });
    const store = createTurntableStore(api);
    store.receive(playing);

    await store.flip();

    expect(store.getState()).toMatchObject({
      snapshot: { phase: "needle_up" },
    });
  });

  it("shows a stopped turntable when the driver is gone", async () => {
    const api = fakeApi(idle, {
      eject: () => Promise.reject(failure("TURNTABLE_STOPPED")),
    });
    const store = createTurntableStore(api);
    store.receive(playing);

    await store.eject();

    expect(store.getState()).toEqual({
      kind: "stopped",
      message: "copy for TURNTABLE_STOPPED",
    });
  });

  it("ignores a second action while one is still running", async () => {
    const first = deferred<TurntableSnapshot>();
    const api = fakeApi(playing, { dropNeedle: () => first.promise });
    const store = createTurntableStore(api);

    const running = store.dropNeedle();
    await store.flip();
    await store.eject();
    await store.chooseSide(1);
    await store.chooseTrack(1);
    first.resolve(playing);
    await running;

    expect(api.calls).toMatchObject({ flip: 0, eject: 0, chooseSide: [], chooseTrack: [] });
    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
    });
  });

  it("accepts the next action once the previous one has finished", async () => {
    const api = fakeApi(playing);
    const store = createTurntableStore(api);

    await store.liftNeedle();
    await store.liftNeedle();

    expect(api.calls.liftNeedle).toBe(2);
  });
});

describe("ordering", () => {
  it("prefers a pushed snapshot to the answer of a command that was already on its way", async () => {
    const answer = deferred<TurntableSnapshot>();
    const api = fakeApi(idle, { liftNeedle: () => answer.promise });
    const store = createTurntableStore(api);
    store.receive(playing);

    const running = store.liftNeedle();
    store.receive(snapshot({ phase: "runout", track: 2 }));
    answer.resolve(snapshot({ phase: "needle_up" }));
    await running;

    expect(store.getState()).toMatchObject({ snapshot: { phase: "runout" } });
  });

  it("prefers a pushed snapshot to a read that was already on its way", async () => {
    const answer = deferred<TurntableSnapshot>();
    const api = fakeApi(idle, { state: () => answer.promise });
    const store = createTurntableStore(api);

    const reading = store.refresh();
    store.receive(playing);
    answer.resolve(idle);
    await reading;

    expect(store.getState()).toMatchObject({
      kind: "record",
      snapshot: playing,
    });
  });

  it("does not notify anyone after a dropped answer", async () => {
    const answer = deferred<TurntableSnapshot>();
    const api = fakeApi(idle, { liftNeedle: () => answer.promise });
    const store = createTurntableStore(api);
    store.receive(playing);
    const running = store.liftNeedle();
    store.receive(snapshot({ track: 1 }));
    await settle();
    const seen = listen(store);

    answer.resolve(snapshot({ phase: "needle_up" }));
    await running;

    expect(seen).toEqual([]);
  });
});
