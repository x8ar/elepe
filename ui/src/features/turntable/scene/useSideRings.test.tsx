import { renderHook } from "@testing-library/react";

import { ringRadii } from "../motion/rings";
import { fourSides, sides, snapshot } from "../testFixtures";
import type { TurntableViewState } from "../turntableState";
import { useSideRings } from "./useSideRings";

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

const on = (side: number, withSides = fourSides): RecordState => ({
  kind: "record",
  snapshot: snapshot({ phase: "cued", side, track: null, track_ms: null, side_ms: null }),
  at: 0,
  sides: withSides,
  notice: null,
});

/** Side A of the double album has two tracks (one ring) and side C four (three rings): the two sets cannot be mistaken. */
const shaped = {
  ...fourSides,
  sides: fourSides.sides.map((side, index) =>
    index === 2 ? { ...side, tracks: [1, 2, 3, 4].map((n) => ({ title: `t${n}`, duration_ms: 150_000 })) } : side,
  ),
};
const radiiOf = (state: RecordState) => ringRadii(state.sides!.sides[state.snapshot.side!]!.tracks.map((track) => track.duration_ms));

describe("useSideRings (R3-1)", () => {
  it("gives the rings of the side shown, from its tracks' durations, and none for no record", () => {
    const record = on(0, shaped);
    const { result, rerender } = renderHook(({ shown }: { shown: RecordState | null }) => useSideRings(shown), {
      initialProps: { shown: record } as { shown: RecordState | null },
    });
    expect(result.current.radii).toEqual(radiiOf(record));
    expect(result.current.radii).toHaveLength(1);

    rerender({ shown: null });
    expect(result.current.radii).toEqual([]);
  });

  it("keeps the rings of the side before this one when the side changes: the disc that leaves keeps its own", () => {
    const [a, c] = [on(0, shaped), on(2, shaped)];
    expect(radiiOf(a)).not.toEqual(radiiOf(c));
    const { result, rerender } = renderHook(({ shown }: { shown: RecordState | null }) => useSideRings(shown), {
      initialProps: { shown: a } as { shown: RecordState | null },
    });
    expect(result.current.before).toBe(result.current.radii);

    rerender({ shown: c });

    expect(result.current.radii).toEqual(radiiOf(c));
    expect(result.current.before).toEqual(radiiOf(a));
    expect(result.current.before).not.toBe(result.current.radii);
    expect(result.current.radii).toHaveLength(3);
    expect(result.current.before).toHaveLength(1);
  });

  it("sees the sides arrive for the same side without making them the side before: the rings appear, nothing leaves", () => {
    const unknown: RecordState = { ...on(0), sides: null };
    const known = on(0, sides);
    const { result, rerender } = renderHook(({ shown }: { shown: RecordState | null }) => useSideRings(shown), {
      initialProps: { shown: unknown },
    });
    expect(result.current.radii).toEqual([]);

    rerender({ shown: known });

    expect(result.current.radii).toHaveLength(2);
    // The side key (album and side) did not change, so the rings that were there before are still the rings of the side.
    expect(result.current.before).toEqual([]);
  });

  it("is the side before even across an eject and a new record: the album and the side make the key", () => {
    const [a, other] = [on(0, shaped), { ...on(0, shaped), snapshot: snapshot({ album_id: "z9", side: 0, phase: "cued", track: null, track_ms: null, side_ms: null }) }];
    const { result, rerender } = renderHook(({ shown }: { shown: RecordState | null }) => useSideRings(shown), {
      initialProps: { shown: a },
    });
    rerender({ shown: other });
    expect(result.current.before).toEqual(radiiOf(a));
    // The same radii of another album are a new array, so the set of rings is still the side's own.
    expect(result.current.radii).toEqual(radiiOf(other));
  });
});
