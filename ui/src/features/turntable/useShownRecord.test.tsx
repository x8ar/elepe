import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";

import { sides, snapshot } from "./testFixtures";
import type { TurntableViewState } from "./turntableState";
import { useShownRecord } from "./useShownRecord";

const record = (albumId: string, phase: "cued" | "playing" = "cued"): Extract<TurntableViewState, { kind: "record" }> => ({
  kind: "record",
  snapshot: snapshot({ album_id: albumId, phase }),
  at: 0,
  sides: { ...sides, album_id: albumId },
  notice: null,
});
const idle: TurntableViewState = { kind: "idle", notice: null };

/** The engine's busy store, turned by hand. */
function fakeBusy() {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    busy: {
      get: () => value,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    set(next: boolean) {
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

/**
 * The container's own order: `useMotion` sees the new state in a layout effect declared before `useShownRecord`'s, so
 * whether a trip starts is known when the hook decides to let go. `trip` says what the engine does with an empty state.
 */
function mount(initial: TurntableViewState, trip: boolean) {
  const engine = fakeBusy();
  const hook = renderHook(
    ({ state }) => {
      useLayoutEffect(() => {
        if (state.kind !== "record" && trip) engine.set(true);
      }, [state]);
      return useShownRecord(state, engine.busy);
    },
    { initialProps: { state: initial } },
  );
  return { engine, ...hook };
}

describe("useShownRecord (R3-3)", () => {
  it("returns the record on the platter while there is one", () => {
    const a = record("a1");
    const { result, rerender } = mount(a, true);
    expect(result.current).toBe(a);

    const playing = record("a1", "playing");
    rerender({ state: playing });
    expect(result.current).toBe(playing);
  });

  it("keeps the last record through an eject, for the whole of the trip, and returns no record before any", () => {
    const { result: before } = mount(idle, true);
    expect(before.current).toBeNull();

    const a = record("a1", "playing");
    const { result, rerender, engine } = mount(a, true);
    rerender({ state: idle });

    expect(result.current).toBe(a);
    act(() => engine.set(true));
    expect(result.current).toBe(a);
  });

  it("lets go when the engine is no longer busy, and not before", () => {
    const a = record("a1");
    const { result, rerender, engine } = mount(a, true);
    rerender({ state: idle });
    expect(result.current).toBe(a);

    act(() => engine.set(false));

    expect(result.current).toBeNull();
    rerender({ state: idle });
    expect(result.current).toBeNull();
  });

  it("lets go at once for an eject with no trip (reduced motion, or an eject before the landing)", () => {
    const a = record("a1");
    const { result, rerender } = mount(a, false);

    rerender({ state: idle });

    expect(result.current).toBeNull();
  });

  it("is replaced by a new record, also while the engine is busy with the one that left", () => {
    const a = record("a1");
    const b = record("b2");
    const { result, rerender, engine } = mount(a, true);
    rerender({ state: idle });
    expect(result.current).toBe(a);

    rerender({ state: b });
    expect(result.current).toBe(b);

    act(() => engine.set(false));
    expect(result.current).toBe(b);
  });
});
