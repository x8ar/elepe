import { ringFrame } from "../motion/rings";
import { Layer } from "./Layer";
import { layers } from "./layout";

/**
 * The track-gap rings: one `rings` frame per radius, stacked over the record
 * (each frame is record-sized and record-anchored, a single 1 px circle in
 * `shade`). The radii come from `ringRadii`, one per track boundary of the
 * side on the platter.
 */
export function RingsLayer({
  radii,
  outgoing = false,
}: {
  radii: readonly number[];
  /** The rings of the side that is leaving: drawn only while the scene is outgoing (G3 D3). */
  outgoing?: boolean;
}) {
  return (
    <>
      {radii.map((radius) => (
        <Layer
          key={radius}
          layer={outgoing ? "ring-outgoing" : "ring"}
          sheet="rings"
          rect={layers.record}
          frame={ringFrame(radius)}
          className={`scene__disc scene__flat ${outgoing ? "scene__rings-out" : "scene__rings-in"}`}
        />
      ))}
    </>
  );
}
