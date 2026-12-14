// Arm sheet: the tonearm in every pose, drawn from geometry (design.md,
// "Amendment: Tonearm from geometry"). 14 + m frames in the order of
// `armPoses`: the 12 grooves from the lead-in inward, the runout, the rest,
// then the m swing poses from the rest toward the record. There is no shadow
// here: the `arm-shadow` sheet is derived from this one.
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

/** The sheet as an indexed canvas: one rendered pose per frame. */
function draw(layout) {
  const frame = poseFrame(layout);
  const poses = armSheetPoses(layout);
  return strip(frame.w, frame.h, poses.length, (canvas, index) => {
    canvas.px.set(renderArm(poses[index], frame).px);
  });
}

export default {
  name: "arm",
  count: armSheetPoses(readLayout()).length,
  frame: (layout) => {
    const { w, h } = poseFrame(layout);
    return { w, h };
  },
  anchor: (layout) => poseFrame(layout).anchor,
  draw,
  generate: (layout, palette) => toImage(draw(layout), palette),
};
