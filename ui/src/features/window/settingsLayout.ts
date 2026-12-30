import { layers } from "../turntable/scene/layout";
import { PANEL_EDGE, type TextMetrics } from "./textMetrics";

/** The inside of the settings panel, in art pixels: its rect less the border and padding. */
export function settingsInner(): { w: number; h: number } {
  return { w: layers.settings.w - 2 * PANEL_EDGE, h: layers.settings.h - 2 * PANEL_EDGE };
}

/**
 * The art pixels the settings rows take, top to bottom with a gap between each:
 * the heading, the two toggle keys and the window size key, while a session is
 * connected the account line and the Log out key, the Client ID row and the
 * line kept for what it says, the Updates row, the log folder key and the line kept for its
 * failure, and the Close key at the bottom. Pure arithmetic over the text metrics.
 */
export function settingsRows(m: TextMetrics, session = true): number {
  const block = session ? [m.line, m.key] : [];
  const rows = [m.line, m.key, m.key, m.key, ...block, m.key, m.line, m.key, m.key, m.line, m.key];
  return rows.reduce((total, row) => total + row, 0) + (rows.length - 1) * m.gap;
}
