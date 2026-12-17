import type { AlbumSidesView } from "../../ipc/bindings/AlbumSidesView";
import type { TurntableSnapshot } from "../../ipc/bindings/TurntableSnapshot";
import { toIpcError } from "../../ipc/errors";
import {
  stateFromFailure,
  stateFromSnapshot,
  withSides,
  type TurntableViewState,
} from "./turntableState";

/** The backend calls the turntable store depends on. */
export interface TurntableApi {
  state(): Promise<TurntableSnapshot>;
  load(albumId: string): Promise<TurntableSnapshot>;
  dropNeedle(): Promise<TurntableSnapshot>;
  chooseSide(side: number): Promise<TurntableSnapshot>;
  chooseTrack(track: number): Promise<TurntableSnapshot>;
  liftNeedle(): Promise<TurntableSnapshot>;
  flip(): Promise<TurntableSnapshot>;
  eject(): Promise<TurntableSnapshot>;
  /** The sides of an album, to name the record on the platter. */
  sides(albumId: string): Promise<AlbumSidesView>;
}

/** An observable holder of the turntable state, usable with `useSyncExternalStore`. */
export interface TurntableStore {
  getState(): TurntableViewState;
  subscribe(listener: () => void): () => void;
  /** Reads the turntable from the backend (on start, or to try again). */
  refresh(): Promise<void>;
  /** Takes a snapshot the backend pushed (the `turntable://state` event). */
  receive(snapshot: TurntableSnapshot): void;
  /** Puts an album on the platter. Starts nothing. */
  load(albumId: string): Promise<void>;
  /** Lowers the needle: resumes where it was lifted, or starts at the cued track. */
  dropNeedle(): Promise<void>;
  /** Puts a side on the platter, cued at its first track. Starts nothing. */
  chooseSide(side: number): Promise<void>;
  /** Cues a track of the side on the platter. Starts nothing. */
  chooseTrack(track: number): Promise<void>;
  liftNeedle(): Promise<void>;
  flip(): Promise<void>;
  /** Puts the record back in its sleeve. */
  eject(): Promise<void>;
}

/** Whether two answers are the same sides: the data is plain, so its JSON says. */
function sameSides(a: AlbumSidesView, b: AlbumSidesView): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createTurntableStore(
  api: TurntableApi,
  now: () => number = () => performance.now(),
): TurntableStore {
  let state: TurntableViewState = { kind: "loading" };
  const listeners = new Set<() => void>();
  // Counts the snapshots the backend pushed. A command or a read whose answer
  // arrives after a push is older than that push (the driver pushes after every
  // command and poll), so its answer is dropped.
  let pushed = 0;
  let running = false;
  // The record whose sides were already asked for after its first snapshot, so that a snapshot every few seconds does
  // not ask again (and a failed ask is not retried in a loop).
  let sidesAskedFor: string | null = null;
  // The sides a load asked for together with itself, when they arrived before the load's own snapshot (R3-3).
  let early: { albumId: string; sides: AlbumSidesView } | null = null;
  // Each ask for the sides gets a number, and an answer older than one already taken in is dropped: the ask made with
  // a load can be answered after the one made once the record is pressed (R4-5), and it must not replace it.
  let asks = 0;
  let taken = 0;

  const set = (next: TurntableViewState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  /**
   * Asks for the sides of an album and hands the answer to `onAnswer`, unless it failed or is older than one already
   * taken in. It adds no turn of its own to the answer: the ask made with a load is there before the load's snapshot.
   */
  const ask = (albumId: string, onAnswer: (answer: AlbumSidesView) => void) => {
    const mine = (asks += 1);
    api.sides(albumId).then(
      (answer) => {
        if (mine < taken) return;
        taken = mine;
        onAnswer(answer);
      },
      () => {
        // The record is still playable without names; the view falls back to side letters.
      },
    );
  };

  /** Puts the sides on the record on the platter. An equal answer changes nothing: the same object stays, nothing is drawn again. */
  const replaceSides = (albumId: string, answer: AlbumSidesView) => {
    if (state.kind === "record" && state.snapshot.album_id === albumId && state.sides !== null && sameSides(state.sides, answer)) {
      return;
    }
    set(withSides(state, albumId, answer));
  };

  /**
   * Asks for the sides of an album together with the load that puts it on the platter, so the first record state can
   * hold them (the counter on the plate needs them, and the strip and the key are drawn from the first tick of the
   * trip). It never delays the load: an answer that comes first waits for the snapshot, one that comes later is set
   * when it arrives, and one that fails leaves the record playable by side letters. The record is not pressed yet
   * when this is asked, so the sides it brings may not be the pressed ones: `apply` asks again once it is.
   */
  const askWithLoad = (albumId: string) => {
    early = null;
    ask(albumId, (answer) => {
      if (state.kind === "record" && state.snapshot.album_id === albumId) replaceSides(albumId, answer);
      else early = { albumId, sides: answer };
    });
  };

  const apply = (snapshot: TurntableSnapshot) => {
    let next = stateFromSnapshot(state, snapshot, now());
    if (early !== null && next.kind === "record" && snapshot.album_id === early.albumId) {
      next = withSides(next, early.albumId, early.sides);
      early = null;
    }
    set(next);
    if (state.kind !== "record") {
      sidesAskedFor = null;
    } else if (snapshot.album_id !== null && snapshot.album_id !== sidesAskedFor) {
      // The record is on the platter: its sides are the ones it was pressed with, and this answer stands (R4-5).
      const albumId = snapshot.album_id;
      sidesAskedFor = albumId;
      ask(albumId, (answer) => replaceSides(albumId, answer));
    }
  };

  const read = async () => {
    const before = pushed;
    try {
      const snapshot = await api.state();
      if (pushed === before) apply(snapshot);
    } catch (raw) {
      set(stateFromFailure(state, toIpcError(raw)));
    }
  };

  /** Runs one user action at a time and shows what it led to. */
  const act = async (call: () => Promise<TurntableSnapshot>) => {
    if (running) return;
    running = true;
    if ((state.kind === "idle" || state.kind === "record") && state.notice) {
      set({ ...state, notice: null });
    }
    const before = pushed;
    let outOfDate = false;
    try {
      const snapshot = await call();
      if (pushed === before) apply(snapshot);
    } catch (raw) {
      const error = toIpcError(raw);
      set(stateFromFailure(state, error));
      outOfDate = error.code === "NOT_ALLOWED";
    } finally {
      running = false;
    }
    // The screen offered something the turntable cannot do now: look again.
    if (outOfDate) await read();
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: read,
    receive(snapshot) {
      pushed += 1;
      apply(snapshot);
    },
    load: (albumId) =>
      act(() => {
        askWithLoad(albumId);
        return api.load(albumId);
      }),
    dropNeedle: () => act(() => api.dropNeedle()),
    chooseSide: (side) => act(() => api.chooseSide(side)),
    chooseTrack: (track) => act(() => api.chooseTrack(track)),
    liftNeedle: () => act(() => api.liftNeedle()),
    flip: () => act(() => api.flip()),
    eject: () => act(() => api.eject()),
  };
}
