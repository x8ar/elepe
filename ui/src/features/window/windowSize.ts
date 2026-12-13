import type { Preferences } from "../../ipc/bindings/Preferences";

/**
 * What a press on the "Window size" key changes: the next smaller multiple on
 * offer, and from the smallest back to the largest.
 *
 * `multiples` is what the backend offers, largest first (it is sorted again
 * here so a list in any order reads the same). `current` is the multiple the
 * window has, not the stored choice: a smaller monitor can force less than was
 * chosen. The largest is stored as `null`, which is "automatic", so a larger
 * display later grows the window and cycling is also the way back to the
 * default. A multiple that is not on offer (1x, or a list that went stale)
 * restarts from the largest. With fewer than two multiples there is nothing to
 * cycle and the answer is `null`.
 */
export function nextWindowScale(
  multiples: readonly number[],
  current: number,
): Partial<Preferences> | null {
  if (multiples.length < 2) return null;
  const largestFirst = [...multiples].sort((a, b) => b - a);
  const index = largestFirst.indexOf(current);
  const next = index < 0 ? undefined : largestFirst[index + 1];
  return { windowScale: next ?? null };
}
