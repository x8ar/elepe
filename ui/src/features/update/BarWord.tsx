import type { CSSProperties } from "react";

import { useTextMetrics } from "../window/TextMetricsContext";
import type { UpdateKeyKind } from "./updateKey";
import { BAR_WORDS } from "./updateTexts";

/**
 * The letters of the words beside the update key: 7 rows over the line and 2
 * under it. They are drawn, not set in a font: Windows smooths text of this size
 * until each stroke is half a dot wider. Another word may need more letters.
 */
export const BAR_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###.", ".....", "....."],
  p: ["....", "....", "###.", "#..#", "#..#", "#..#", "###.", "#...", "#..."],
  d: ["...#", "...#", ".###", "#..#", "#..#", "#..#", ".###", "....", "...."],
  a: ["....", "....", ".##.", "...#", ".###", "#..#", ".###", "....", "...."],
  t: [".#.", ".#.", "###", ".#.", ".#.", ".#.", "..#", "...", "..."],
  e: ["....", "....", ".##.", "#..#", "####", "#...", ".##.", "....", "...."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#", ".....", "....."],
  h: ["#...", "#...", "###.", "#..#", "#..#", "#..#", "#..#", "....", "...."],
  "'": ["#", "#", ".", ".", ".", ".", ".", ".", "."],
  s: ["....", "....", ".###", "#...", ".##.", "...#", "###.", "....", "...."],
  n: ["....", "....", "###.", "#..#", "#..#", "#..#", "#..#", "....", "...."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#.", ".....", "....."],
  " ": ["..", "..", "..", "..", "..", "..", "..", "..", ".."],
};

/** The dots of `text` as one path, 1 dot of air between letters, and how many dots wide it is. */
export function wordPath(text: string): { path: string; width: number } {
  let left = 0;
  let path = "";
  for (const letter of text) {
    const rows = BAR_GLYPHS[letter] ?? [];
    rows.forEach((row, y) => {
      for (const { 0: dots, index } of row.matchAll(/#+/g)) path += `M${left + index} ${y}h${dots.length}v1h-${dots.length}z`;
    });
    left += (rows[0]?.length ?? 0) + 1;
  }
  return { path, width: left - 1 };
}

/**
 * The word beside the update key: drawn in dots, or live text in the accessible
 * face. It says what the key says, so it is hidden from assistive technology,
 * and a click on it is one on the key.
 */
export function BarWord({ kind, onPress }: { kind: UpdateKeyKind; onPress: () => void }) {
  const { face } = useTextMetrics();
  const text = BAR_WORDS[kind];
  const { path, width } = wordPath(text);
  return (
    <span className="top-bar__word" data-word={kind} aria-hidden="true" onClick={onPress}>
      {face === "accessible" ? (
        text
      ) : (
        <svg viewBox={`0 0 ${width} 9`} shapeRendering="crispEdges" style={{ "--w": width } as CSSProperties}>
          <path d={path} />
        </svg>
      )}
    </span>
  );
}
