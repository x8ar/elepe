import { act, renderHook } from "@testing-library/react";

import type { PaletteSource } from "../label/coverPalette";
import { sides, snapshot } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { LOAD_WAIT_MS, useRecordReady } from "./useRecordReady";

const record = (over: Partial<{ album: string; image: string | null; known: boolean }> = {}): TurntableViewState => ({
  kind: "record",
  snapshot: snapshot({ phase: "cued", album_id: over.album ?? "a1" }),
  at: 0,
  sides: over.known === false ? null : { ...sides, image_url: over.image === undefined ? sides.image_url : over.image },
  notice: null,
});
const idle: TurntableViewState = { kind: "idle", notice: null };

/** A palette source and an image loader that answer when the test says so. */
function slow() {
  const waiting: Array<() => void> = [];
  const pending = () => new Promise<void>((resolve) => waiting.push(resolve));
  const source: PaletteSource = {
    palette: () => pending().then(() => null),
    peek: () => undefined,
  };
  return {
    source,
    loadImage: () => pending(),
    release: async () => {
      await act(async () => {
        waiting.splice(0).forEach((resolve) => resolve());
      });
    },
  };
}

describe("useRecordReady (G3 F7: a load starts when its data is there)", () => {
  it("is ready with no record on the platter", () => {
    const { source, loadImage } = slow();
    const { result } = renderHook(() => useRecordReady(idle, { source, loadImage }));

    expect(result.current).toBe(true);
  });

  it("waits for the label colours and the cover, and is ready once both are in", async () => {
    const later = slow();
    const { result } = renderHook(() => useRecordReady(record(), later));
    expect(result.current).toBe(false);

    await later.release();

    expect(result.current).toBe(true);
  });

  it("is ready at once for a record with no cover to read", () => {
    const { source, loadImage } = slow();
    const { result } = renderHook(() => useRecordReady(record({ image: null }), { source, loadImage }));

    return act(async () => undefined).then(() => expect(result.current).toBe(true));
  });

  it("waits for the sides to be known, since the rings come from them", async () => {
    const { source, loadImage, release } = slow();
    const { result, rerender } = renderHook(({ state }) => useRecordReady(state, { source, loadImage }), {
      initialProps: { state: record({ known: false, image: null }) },
    });
    await act(async () => undefined);
    expect(result.current).toBe(false);

    rerender({ state: record({ image: null }) });
    await release();

    expect(result.current).toBe(true);
  });

  it("gives up waiting after the limit, so a cover that never comes does not hold the record out", () => {
    vi.useFakeTimers();
    const { source, loadImage } = slow();
    const { result } = renderHook(() => useRecordReady(record(), { source, loadImage, waitMs: 500 }));
    expect(result.current).toBe(false);

    act(() => void vi.advanceTimersByTime(499));
    expect(result.current).toBe(false);
    act(() => void vi.advanceTimersByTime(1));

    expect(result.current).toBe(true);
    vi.useRealTimers();
  });

  // Pin, green from the start: the load now waits for this at its hold, so the wait must be bounded by the hook.
  it("is ready by LOAD_WAIT_MS at the latest, so the hold of a load never waits for ever", () => {
    vi.useFakeTimers();
    const { source, loadImage } = slow();
    const { result } = renderHook(() => useRecordReady(record(), { source, loadImage }));
    expect(result.current).toBe(false);

    act(() => void vi.advanceTimersByTime(LOAD_WAIT_MS - 1));
    expect(result.current).toBe(false);
    act(() => void vi.advanceTimersByTime(1));

    expect(result.current).toBe(true);
    expect(LOAD_WAIT_MS).toBeLessThanOrEqual(1500);
    vi.useRealTimers();
  });

  it("asks again for another album, and not for the same one when the state only changes", async () => {
    const later = slow();
    const { result, rerender } = renderHook(({ state }) => useRecordReady(state, later), {
      initialProps: { state: record() },
    });
    await later.release();
    expect(result.current).toBe(true);

    rerender({ state: record() });
    expect(result.current).toBe(true);

    rerender({ state: record({ album: "a2" }) });
    expect(result.current).toBe(false);
  });
});
