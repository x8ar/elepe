import { useState } from "react";

import type { RecordNumber } from "../label/archetypes";
import { currentSide, discOf } from "../turntableState";
import type { RecordView } from "./useSideRings";

/**
 * The physical record whose label is drawn (R4-7), and the one before it. The label belongs to the record, not to the
 * side: A and B share one and C and D the other, so a flip changes no label and a change of disc does. `record` is the
 * `SideView.disc` of the side shown (from its place, two sides to a disc, while the sides are not known, so the label
 * never changes when they arrive), and 1 for no record; `before` is the record of the side before it, for the label of
 * the record that is leaving, which the scene and the trip overlay keep drawn until the motion says it has gone, as
 * they do with the rings (`useSideRings`: a change of disc has the state on the new side from its first tick). It is
 * `record` itself until the side changes, and across another album, whose label is never drawn here.
 */
export function useSideRecord(shown: RecordView | null): { record: RecordNumber; before: RecordNumber } {
  const side = shown ? currentSide(shown.sides, shown.snapshot) : null;
  const index = shown?.snapshot.side ?? null;
  const disc = side?.disc ?? (index === null ? 1 : discOf(index));
  const record: RecordNumber = disc >= 2 ? 2 : 1;
  const albumId = shown?.snapshot.album_id ?? null;
  const sideKey = `${albumId}:${index}`;
  const [seen, setSeen] = useState({ sideKey, albumId, record, before: record });
  if (seen.sideKey !== sideKey) {
    setSeen({ sideKey, albumId, record, before: seen.albumId === albumId ? seen.record : record });
  } else if (seen.record !== record) {
    setSeen({ ...seen, record });
  }
  return { record, before: seen.before };
}
