import { act, renderHook } from "@testing-library/react";

import { reduceMotion, restoreMotion } from "./testFixtures";
import { HINT_MS, useTimedHint } from "./useTimedHint";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  restoreMotion();
});

describe("useTimedHint", () => {
  it("shows for 3 s and then clears", () => {
    const { result } = renderHook(() => useTimedHint(HINT_MS));
    expect(HINT_MS).toBe(3000);
    expect(result.current[0]).toBeNull();

    act(() => result.current[1]("Lift the needle first."));
    expect(result.current[0]).toBe("Lift the needle first.");
    act(() => vi.advanceTimersByTime(2999));
    expect(result.current[0]).toBe("Lift the needle first.");
    act(() => vi.advanceTimersByTime(1));

    expect(result.current[0]).toBeNull();
  });

  it("a second call restarts the 3 s", () => {
    const { result } = renderHook(() => useTimedHint(HINT_MS));
    act(() => result.current[1]("Lift the needle first."));
    act(() => vi.advanceTimersByTime(2000));

    act(() => result.current[1]("Lift the needle first."));
    act(() => vi.advanceTimersByTime(2999));
    expect(result.current[0]).toBe("Lift the needle first.");
    act(() => vi.advanceTimersByTime(1));

    expect(result.current[0]).toBeNull();
  });

  it("clear() removes it at once and leaves no timer", () => {
    const { result } = renderHook(() => useTimedHint(HINT_MS));
    act(() => result.current[1]("Lift the needle first."));

    act(() => result.current[2]());

    expect(result.current[0]).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks and clears with the same functions on every render", () => {
    const { result, rerender } = renderHook(() => useTimedHint(HINT_MS));
    const [, show, clear] = result.current;

    act(() => result.current[1]("Lift the needle first."));
    rerender();

    expect(result.current[1]).toBe(show);
    expect(result.current[2]).toBe(clear);
  });

  it("unmounting leaves no timer", () => {
    const { result, unmount } = renderHook(() => useTimedHint(HINT_MS));
    act(() => result.current[1]("Lift the needle first."));
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("the text and the 3 s are the same under reduced motion", () => {
    reduceMotion();
    const { result } = renderHook(() => useTimedHint(HINT_MS));

    act(() => result.current[1]("Lift the needle first."));
    expect(result.current[0]).toBe("Lift the needle first.");
    act(() => vi.advanceTimersByTime(2999));
    expect(result.current[0]).toBe("Lift the needle first.");
    act(() => vi.advanceTimersByTime(1));

    expect(result.current[0]).toBeNull();
  });
});
