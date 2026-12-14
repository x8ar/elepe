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
  volume: { state: "level", percent: 50 },
  ...over,
});

/** An album pressed onto a three-track side A and a blank side B. */
export const sides: AlbumSidesView = {
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist", "Second Artist"],
  image_url: "https://i.scdn.co/image/a1",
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

/** A double album pressed onto four sides: A and B on disc 1, C and D on disc 2. */
export const fourSides: AlbumSidesView = {
  ...sides,
  title: "Double",
  sides: ["A", "B", "C", "D"].map((label, index) => ({
    label,
    disc: Math.floor(index / 2) + 1,
    blank: false,
    duration_ms: 600_000,
    tracks: [
      { title: `${label} one`, duration_ms: 300_000 },
      { title: `${label} two`, duration_ms: 300_000 },
    ],
  })),
};

/**
 * Asks for reduced motion, so the sleeve is pulled out at once. The pull-out is
 * a frame loop and the browser's is inert in these suites (`test-setup.ts`).
 * Pair it with `restoreMotion` after each test.
 */
export function reduceMotion(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

export function restoreMotion(): void {
  Reflect.deleteProperty(window, "matchMedia");
}
