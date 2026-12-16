import { useMemo, useState } from "react";

import { ringRadii } from "../motion/rings";
import { currentSide, type TurntableViewState } from "../turntableState";

/** A turntable state that holds a record. */
export type RecordView = Extract<TurntableViewState, { kind: "record" }>;

/**
 * The rings of the side shown, and the rings of the side before it (R3-1). The scene and the trip overlay both draw a
 * record that can change side while it is on show (a flip, a change of disc), and each keeps the side that leaves drawn
 * until the motion says it has gone (`frame.outgoing`), then the new side's own. This is the one place that knows both
 * sets: `shown` is the record on show, or null for none (an empty platter), and the sets are `ringRadii` of the side's
 * tracks. `before` is `radii` itself until the side changes, so `before !== radii` says a side is leaving. The rings of
 * the same side arriving late (the sides were not yet known) are not a side that leaves: the key is the album and the side.
 */
export function useSideRings(shown: RecordView | null): { radii: number[]; before: number[] } {
  const side = shown ? currentSide(shown.sides, shown.snapshot) : null;
  const radii = useMemo(() => (side ? ringRadii(side.tracks.map((track) => track.duration_ms)) : []), [side]);
  const sideKey = `${shown?.snapshot.album_id ?? null}:${shown?.snapshot.side}`;
  const [seen, setSeen] = useState({ sideKey, radii, before: radii });
  if (seen.sideKey !== sideKey) setSeen({ sideKey, radii, before: seen.radii });
  else if (seen.radii !== radii) setSeen({ ...seen, radii });
  return { radii, before: seen.before };
}
