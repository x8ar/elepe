import type { AlbumSidesView, TurntableSnapshot } from "./turntableState";

/** Test data shared by the turntable suites. Not imported by production code. */
export const snapshot = (over: Partial<TurntableSnapshot> = {}): TurntableSnapshot => ({
  phase: "playing",
  album_id: "a1",
  side: 0,
  track: 0,
  track_ms: 1_000,
  side_ms: 1_000,
  fault: null,
  has_next_side: true,
  polling_suspended: false,
  ...over,
});

/** An album pressed onto a three-track side A and a blank side B. */
export const sides: AlbumSidesView = {
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist", "Second Artist"],
  sides: [
    {
      label: "A",
      disc: 1,
      blank: false,
      duration_ms: 900_000,
      tracks: [
        { title: "Opening", duration_ms: 300_000 },
        { title: "Middle", duration_ms: 300_000 },
        { title: "Closing", duration_ms: 300_000 },
      ],
    },
    { label: "B", disc: 1, blank: true, duration_ms: 0, tracks: [] },
  ],
};

/** An album pressed onto two playable sides. */
export const twoSides: AlbumSidesView = {
  ...sides,
  sides: [
    sides.sides[0]!,
    {
      label: "B",
      disc: 1,
      blank: false,
      duration_ms: 400_000,
      tracks: [{ title: "Flip side", duration_ms: 400_000 }],
    },
  ],
};
