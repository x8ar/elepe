import manifest from "../../../assets/sprites/manifest.json";
import { layers } from "../scene/layout";

/** The channel the cap travels in, in art pixels (`volumeSlot` of `layout.json`). */
const slot = layers.volumeSlot;

/** The fader cap's anchor inside its frame, from the sprite manifest. */
const anchor = manifest.sheets["fader-cap"].anchor;

/** The step of the arrow keys and of Page Up and Page Down, in percent. */
const STEP = 5;
const PAGE = 10;

/** A volume as the fader shows it: a whole percent from 0 to 100. */
export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/**
 * The art column the cap is centred on: 0 is the first column of the slot and
 * 100 the last. Same rounding as the scale's ticks, so 10 * i sits on tick i.
 */
export function cx(value: number): number {
  return slot.x + Math.round((clampPercent(value) * (slot.w - 1)) / 100);
}

/** Where the cap's frame is drawn (its top left), in art pixels. */
export function capPosition(value: number): { x: number; y: number } {
  return { x: cx(value) - anchor.x, y: slot.y + 1 - anchor.y };
}

/** The volume under an art column of the slot; columns beyond it clamp to the ends. */
export function valueFromColumn(column: number): number {
  return clampPercent(((column - slot.x) * 100) / (slot.w - 1));
}

/** The volume a key moves to from `current`, or null for a key the fader ignores. */
export function keyStep(key: string, current: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clampPercent(current + STEP);
    case "ArrowLeft":
    case "ArrowDown":
      return clampPercent(current - STEP);
    case "PageUp":
      return clampPercent(current + PAGE);
    case "PageDown":
      return clampPercent(current - PAGE);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}
