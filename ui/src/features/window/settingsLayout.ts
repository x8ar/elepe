import { layers } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "./textMetrics";

/** The inside of the settings panel, in art pixels: its rect less the border and padding. */
export function settingsInner(): { w: number; h: number } {
  return { w: layers.settings.w - 2 * PANEL_EDGE, h: layers.settings.h - 2 * PANEL_EDGE };
}

/** The space before a group, on top of the gap (`.settings__group`). */
const GROUP_SPACE = 4;

/**
 * The art pixels the settings rows take, top to bottom with a gap between each:
 * the heading, the two toggle keys and the window size key; the name of the
 * Spotify group, the Log out key while a session is connected and the Client ID
 * row; the name of the Elepé group, the Updates row and the log folder key; the
 * two lines the line under them can take, and the Close key at the bottom. Pure
 * arithmetic over the text metrics.
 */
export function settingsRows(m: TextMetrics, session = true): number {
  const logOut = session ? [m.key] : [];
  const rows = [m.line, m.key, m.key, m.key, m.line, ...logOut, m.key, m.line, m.key, m.key, 2 * m.line, m.key];
  return rows.reduce((total, row) => total + row, 0) + (rows.length - 1) * m.gap + 2 * GROUP_SPACE;
}
