import { renderHook } from "@testing-library/react";

import { fourSides, sides, snapshot } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { useSideRecord } from "./useSideRecord";

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

const on = (side: number, withSides: RecordState["sides"] = fourSides, album = "a1"): RecordState => ({
  kind: "record",
  snapshot: snapshot({ album_id: album, phase: "cued", side, track: null, track_ms: null, side_ms: null }),
  at: 0,
  sides: withSides,
  notice: null,
});

const hook = (shown: RecordState | null) =>
  renderHook(({ shown: now }: { shown: RecordState | null }) => useSideRecord(now), { initialProps: { shown } });

describe("useSideRecord (R4-7)", () => {
  it("gives the physical record of the side shown, SideView.disc: A and B the first, C and D the second, and record 1 for none", () => {
    expect(hook(on(0)).result.current.record).toBe(1);
    expect(hook(on(1)).result.current.record).toBe(1);
    expect(hook(on(2)).result.current.record).toBe(2);
    expect(hook(on(3)).result.current.record).toBe(2);
    expect(hook(null).result.current).toEqual({ record: 1, before: 1 });
    expect(fourSides.sides.map((side) => side.disc)).toEqual([1, 1, 2, 2]);
  });

  it("reads the disc of the side, not its letter: a side marked as the second record is the second record", () => {
    const odd = { ...fourSides, sides: fourSides.sides.map((side, index) => (index === 1 ? { ...side, disc: 2 } : side)) };

    expect(hook(on(1, odd)).result.current.record).toBe(2);
  });

  it("keeps the record before this one when the disc changes: the record that leaves keeps its own label", () => {
    const { result, rerender } = hook(on(0));
    expect(result.current).toEqual({ record: 1, before: 1 });

    rerender({ shown: on(2) });

    expect(result.current).toEqual({ record: 2, before: 1 });
    rerender({ shown: on(0) });
    expect(result.current).toEqual({ record: 1, before: 2 });
  });

  it("a flip changes no label: the record before a flip is the same record", () => {
    const { result, rerender } = hook(on(0));
    expect(result.current).toEqual({ record: 1, before: 1 });
    rerender({ shown: on(1) });

    expect(result.current).toEqual({ record: 1, before: 1 });
    rerender({ shown: on(2) });
    rerender({ shown: on(3) });
    expect(result.current).toEqual({ record: 2, before: 2 });
  });

  it("takes the record of a side from its place while the sides are not known, so it does not change when they arrive", () => {
    const { result, rerender } = hook({ ...on(2), sides: null });
    expect(result.current).toEqual({ record: 2, before: 2 });

    rerender({ shown: on(2) });

    expect(result.current).toEqual({ record: 2, before: 2 });
  });

  it("a side of another album is not the record before: its label is never drawn", () => {
    const { result, rerender } = hook(on(2, fourSides, "a1"));

    rerender({ shown: on(0, fourSides, "z9") });

    expect(result.current).toEqual({ record: 1, before: 1 });
  });

  it("an album of two sides has one record", () => {
    expect(hook(on(0, sides)).result.current.record).toBe(1);
    expect(hook(on(1, sides)).result.current.record).toBe(1);
  });
});
