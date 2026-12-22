import type { FaultCode } from "../../../ipc/bindings/FaultCode";
import type { VolumeView } from "../../../ipc/bindings/VolumeView";
import { toIpcError } from "../../../ipc/errors";
import { clampPercent } from "./fader";
import { createSender } from "./sender";

/** The backend calls the fader depends on. */
export interface VolumeApi {
  /** `null` answers only a read for the window's focus that has nothing to show. */
  get(focus?: boolean): Promise<VolumeView | null>;
  set(percent: number): Promise<VolumeView>;
}

export interface VolumeState {
  /** The last value the backend confirmed (a read, a poll or an answer to a set). */
  confirmed: VolumeView | null;
  /** The level the listener asked for and the backend has not confirmed yet. */
  pending: number | null;
  /** The reason the last request failed, to tell the listener with `describeFault`. */
  fault: FaultCode | null;
  /** A read was refused because of a wait Spotify asks for, which is told as no fault. */
  refused: boolean;
}

/** What the fader draws: the cap at a level, or nothing and the reason why. */
export type Shown =
  | { kind: "checking" }
  /** The first read failed or was refused, so nothing is known yet: not "checking" (the next focus reads again). */
  | { kind: "unavailable" }
  | { kind: "no_device" }
  | { kind: "unsupported" }
  /** Nobody is logged in, so there is no volume to control. Not read from the store. */
  | { kind: "logged_out" }
  | { kind: "level"; percent: number };

/** Pending input first, else the confirmed value; never a value nobody reported. */
export function shownOf(state: VolumeState): Shown {
  const { confirmed, pending } = state;
  if (confirmed === null) {
    return { kind: state.fault === null && !state.refused ? "checking" : "unavailable" };
  }
  if (confirmed.state !== "level") return { kind: confirmed.state };
  return { kind: "level", percent: pending ?? confirmed.percent };
}

export interface VolumeStore {
  getState(): VolumeState;
  subscribe(listener: () => void): () => void;
  /** Reads the volume. `focus` marks the read made because the window got the focus. */
  refresh(focus?: boolean): Promise<void>;
  /** Takes the volume a turntable poll carried; `null` is a poll that had not seen the player, and changes nothing. */
  receive(view: VolumeView | null): void;
  /** The listener moved the fader to `percent`. */
  input(percent: number): void;
}

function isVolumeView(value: unknown): value is VolumeView {
  if (typeof value !== "object" || value === null) return false;
  const view = value as { state?: unknown; percent?: unknown };
  if (view.state === "no_device" || view.state === "unsupported") return true;
  return view.state === "level" && typeof view.percent === "number";
}

/** The fault the turntable's copy has for each error a volume command can fail with. */
function faultFor(code: string): FaultCode | null {
  switch (code) {
    case "NO_DEVICE":
      return "no_device";
    case "PREMIUM_REQUIRED":
      return "premium_required";
    case "LOGGED_OUT":
      return "logged_out";
    case "RATE_LIMITED":
      return "rate_limited";
    case "QUOTA_EXCEEDED":
      return "quota_exceeded";
    case "NETWORK":
      return "unreachable";
    case "VOLUME_UNSUPPORTED":
      return null;
    default:
      return "unexpected";
  }
}

export function createVolumeStore(api: VolumeApi): VolumeStore {
  let state: VolumeState = { confirmed: null, pending: null, fault: null, refused: false };
  const listeners = new Set<() => void>();

  const set = (next: Partial<VolumeState>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };

  const confirm = (view: unknown) => {
    if (isVolumeView(view)) set({ confirmed: view });
  };

  /** Shows why a request failed; a device that is gone or fixed turns the fader off. */
  const fail = (raw: unknown) => {
    const { code } = toIpcError(raw);
    const fault = faultFor(code);
    const view: VolumeView | null =
      code === "NO_DEVICE"
        ? { state: "no_device" }
        : code === "VOLUME_UNSUPPORTED"
          ? { state: "unsupported" }
          : null;
    set({ pending: null, fault, ...(view ? { confirmed: view } : null) });
  };

  const sender = createSender(async (value) => {
    try {
      const answer = await api.set(value);
      confirm(answer);
      set({ fault: null, ...(state.pending === value ? { pending: null } : null) });
    } catch (raw) {
      sender.cancel();
      fail(raw);
    }
  });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refresh(focus) {
      try {
        const view = await api.get(focus);
        // A read that works ends the failure of the one before it, so a failed first read never sticks.
        if (isVolumeView(view)) set({ confirmed: view, fault: null });
      } catch (raw) {
        // The fader reads by itself, after a drop that worked too: a wait is no
        // news of a failure, and what is known stays.
        const { code } = toIpcError(raw);
        if (code === "RATE_LIMITED" || code === "QUOTA_EXCEEDED") set({ refused: true });
        else fail(raw);
      }
    },
    receive: confirm,
    input(percent) {
      if (shownOf(state).kind !== "level") return;
      const value = clampPercent(percent);
      set({ pending: value, fault: null });
      sender.push(value);
    },
  };
}
