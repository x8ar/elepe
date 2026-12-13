import { SQUASH_STEPS } from "../motion/flipFrames";
import { ringFrame, ringSquashFrame } from "../motion/rings";
import { Layer } from "./Layer";
import { layers } from "./layout";

/**
 * The track-gap rings: one `rings` frame per radius, stacked over the record
 * (each frame is record-sized and record-anchored, a single 1 px circle in
 * `shade`). The radii come from `ringRadii`, one per track boundary of the
 * side on the platter.
 *
 * With `squash` (R2-D8) it is the same set at a squash width instead: one `rings-squash` frame per radius
 * (the width index 0 for 70 %, 1 for 35 %), drawn only while the record is squashed to that width. The
 * rings are composed from the side's own radii, so a flip draws each half from its own side.
 */
export function RingsLayer({
  radii,
  outgoing = false,
  squash,
}: {
  radii: readonly number[];
  /** The rings of the side that is leaving: drawn only while the scene is outgoing (G3 D3). */
  outgoing?: boolean;
  /** The squash width index of the set: 0 for 70 %, 1 for 35 %; absent for the full-width rings. */
  squash?: 0 | 1;
}) {
  const side = outgoing ? "scene__rings-out" : "scene__rings-in";
  return (
    <>
      {radii.map((radius) =>
        squash === undefined ? (
          <Layer
            key={radius}
            layer={outgoing ? "ring-outgoing" : "ring"}
            sheet="rings"
            rect={layers.record}
            frame={ringFrame(radius)}
            className={`scene__disc scene__flat ${side}`}
          />
        ) : (
          <Layer
            key={radius}
            layer={outgoing ? "ring-squash-outgoing" : "ring-squash"}
            sheet="rings-squash"
            rect={layers.record}
            frame={ringSquashFrame(radius, squash)}
            className={`scene__disc scene__sq${SQUASH_STEPS[squash]} ${side}`}
          />
        ),
      )}
    </>
  );
}
