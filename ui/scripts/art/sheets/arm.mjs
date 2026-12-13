// Arm sheet: the tonearm in every pose, drawn from geometry (design.md,
// "Amendment: Tonearm from geometry"). 38 poses in the order of `armPoses`: the
// 33 grooves from the lead-in inward, the runout, the rest, then the 3 swing
// poses from the rest toward the record; and then 33 lifted frames (G3 round 2,
// R2-D12): frame 38 + k is groove pose k with the headshell end 1 px up and
// left and the pivot fixed (`renderArm` with lift 1). There is no shadow here:
// the `arm-shadow` sheet is derived from this one.
//
// Every frame has the same size, and the pivot is on the same pixel of every
// frame (the anchor), so the UI places a frame by putting its anchor on the
// `armPivot` of the layout whatever the pose.
import { toImage } from "../draw.mjs";
import { readLayout } from "../layout.mjs";
import { armPoses, poseFrame, renderArm } from "../tonearm.mjs";
import { strip } from "./parts.mjs";

/** The poses of the sheet, in frame order. */
export const armSheetPoses = (layout) => armPoses(layout).all;

/** The frames that are poses: the lifted frames follow them. */
export const POSE_FRAMES = armSheetPoses(readLayout()).length;
/** The lifted frames, one per groove pose: frame `POSE_FRAMES + k` lifts groove pose k. */
export const LIFTED_FRAMES = armPoses(readLayout()).groove.length;

/** The sheet as an indexed canvas: one rendered pose per frame, then one lifted groove pose each. */
function draw(layout) {
  const frame = poseFrame(layout);
  const poses = armSheetPoses(layout);
  return strip(frame.w, frame.h, poses.length + LIFTED_FRAMES, (canvas, index) => {
    const lifted = index >= poses.length;
    canvas.px.set(renderArm(poses[lifted ? index - poses.length : index], frame, lifted ? 1 : 0).px);
  });
}

export default {
  name: "arm",
  count: POSE_FRAMES + LIFTED_FRAMES,
  frame: (layout) => {
    const { w, h } = poseFrame(layout);
    return { w, h };
  },
  anchor: (layout) => poseFrame(layout).anchor,
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
