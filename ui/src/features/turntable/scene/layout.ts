import layout from "../../../../../design/art/layout.json";

/** A rectangle in art pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The scene's geometry, read from the one source the sheet generators also use. */
export const ART_SIZE = layout.size;
export const layers = layout.layers;
export const anchors = layout.anchors;
/** The live-text areas: the top bar's buttons and the display's `title`, `line` and `progress`. */
export const textAreas = layout.text;

export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** The platter as a circle in art pixels: the centre and half the width of its square rect. */
export function platterCircle(): Circle {
  const { x, y, w, h } = layers.platter;
  return { x: x + w / 2, y: y + h / 2, r: Math.min(w, h) / 2 };
}

/**
 * Whether the art pixel (x, y) is on the platter: its centre lies inside the
 * circle or on its edge. Same rule as the mockup's clip of the arm shadow.
 */
export function onPlatter(x: number, y: number): boolean {
  const circle = platterCircle();
  return Math.hypot(x + 0.5 - circle.x, y + 0.5 - circle.y) <= circle.r;
}

/**
 * The rect each panel sits on, from `layout.json`. The crate, its messages, the
 * gate, the open sleeve and the history are all the `shelf` rect: one full-height
 * panel that never changes size between views and covers the deck down to row 295
 * (R3-7). The back of the sleeve keeps `sleeveBack` and settings has its own; each
 * of those two ends at art y 234 at the latest, above the fader row (G3 F1), which
 * `validateLayout` guarantees. The `shelf` layer alone is exempt from that.
 *
 * `settingsOverShelf` is what Settings is while no record is on the platter (R3-9): the
 * settings rect taken down to the row where the shelf panel ends, so that none of that
 * panel's keys shows under it. It is derived, so `layout.json` does not change and
 * `validateLayout`'s rule for `settings` (above the fader) stays as it was; with a
 * record on, Settings is `settings`.
 */
export const panelRects = {
  shelf: layers.shelf,
  history: layers.shelf,
  sleeve: layers.shelf,
  sleeveBack: layers.sleeveBack,
  settings: layers.settings,
  settingsOverShelf: { ...layers.settings, h: layers.shelf.y + layers.shelf.h - layers.settings.y },
} as const satisfies Record<string, Rect>;

/**
 * The back of the sleeve as a paper card (G3 P4): the `sleeveBack` rect less its
 * last two rows, which the card's 2 px hard shadow takes, so card and shadow
 * end where every panel ends (art y 234, above the fader row).
 */
export const sleeveCard: Rect = { ...layers.sleeveBack, h: layers.sleeveBack.h - 2 };

/** The air to keep between neighbouring boxes, in art pixels (the layout spacing rule). */
export const AIR = 3;

/**
 * Where the turntable's action buttons sit: the free strip under the platter
 * and above the volume fader, as wide as the fader. Derived from `layout.json`
 * so that it moves with the art.
 */
export const actionsRect: Rect = (() => {
  const top = layers.platter.y + layers.platter.h + AIR;
  return { x: layers.volume.x, y: top, w: layers.volume.w, h: layers.volume.y - AIR - top };
})();

/** The cover sits inside the bay's frame, this many art pixels from its edge. */
export const BAY_INSET = 4;

/** The cover in the bay: where the sleeve's pull-out starts and ends. */
export const bayCover: Rect = {
  x: layers.bay.x + BAY_INSET,
  y: layers.bay.y + BAY_INSET,
  w: layers.bay.w - 2 * BAY_INSET,
  h: layers.bay.h - 2 * BAY_INSET,
};
