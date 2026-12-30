import type { UpdateAnswer } from "../../ipc/bindings/UpdateAnswer";
import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { onUpdateState } from "../../ipc/events";

/** The backend calls the update store depends on. */
export interface UpdateApi {
  state(): Promise<UpdateSnapshot>;
  check(): Promise<UpdateSnapshot>;
  start(version: string): Promise<UpdateAnswer>;
  notNow(version: string): Promise<UpdateSnapshot>;
  skip(version: string): Promise<UpdateSnapshot>;
  newsSeen(): Promise<UpdateSnapshot>;
}

/** Hears every change of the updates, and resolves to what stops that. */
export type UpdateEvents = (handler: (snapshot: UpdateSnapshot) => void) => Promise<() => void>;

/** An observable holder of where updates stand, usable with `useSyncExternalStore`. */
export interface UpdateStore {
  /** `null` until the backend has said it once. */
  getState(): UpdateSnapshot | null;
  subscribe(listener: () => void): () => void;
  /** Follows the changes and asks where updates stand; returns what stops that. */
  listen(): () => void;
  /** Looks for a new version now. */
  look(): Promise<void>;
  /** The yes to the version on offer. */
  start(): Promise<void>;
  /** Puts the version on offer off until the next run. */
  notNow(): Promise<void>;
  /** Never offers the version on offer again. */
  skip(): Promise<void>;
  /** The listener opened the news. */
  newsSeen(): Promise<void>;
}

export function createUpdateStore(api: UpdateApi, events: UpdateEvents = onUpdateState): UpdateStore {
  let state: UpdateSnapshot | null = null;
  // How many changes the events have told of.
  let heard = 0;
  const listeners = new Set<() => void>();

  const set = (next: UpdateSnapshot) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  /**
   * Holds the answer of `call`, unless an event came meanwhile: every change
   * is also an event, so what the event said is as new or newer.
   */
  const ask = async (call: () => Promise<UpdateSnapshot>) => {
    const before = heard;
    try {
      const answer = await call();
      if (heard === before) set(answer);
    } catch {
      // What the store holds stands; the next event corrects it.
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listen() {
      let active = true;
      let stop: (() => void) | undefined;
      const refresh = () => void ask(() => api.state());
      // The state is asked for once the events are heard, so no change falls between the two.
      events((snapshot) => {
        if (!active) return;
        heard += 1;
        set(snapshot);
      })
        .then((unlisten) => {
          if (!active) return unlisten();
          stop = unlisten;
          refresh();
        })
        .catch(() => {
          console.warn("Could not listen for update changes.");
          if (active) refresh();
        });
      return () => {
        active = false;
        stop?.();
      };
    },
    look: () => ask(() => api.check()),
    async start() {
      const version = state?.offered;
      if (!version) return;
      const before = heard;
      try {
        // How it goes is told by the events.
        const answer = await api.start(version);
        // But a second refusal in a row is no change for the backend, so no event tells it.
        if (answer === "sidePlaying" && heard === before && state) set({ ...state, problem: "sidePlaying" });
      } catch {
        // Nobody could say whether a side plays, so nothing started.
        if (heard === before && state) set({ ...state, problem: "playerSilent" });
      }
    },
    async notNow() {
      const version = state?.offered;
      if (version) await ask(() => api.notNow(version));
    },
    async skip() {
      const version = state?.offered;
      if (version) await ask(() => api.skip(version));
    },
    newsSeen: () => ask(() => api.newsSeen()),
  };
}
