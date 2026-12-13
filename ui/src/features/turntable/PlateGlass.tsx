import { placed } from "../../components/placed";
import { plateText, sideClock } from "./plateCounter";
import { Layer } from "./scene/Layer";
import { layers } from "./scene/layout";
import type { TurntableViewState } from "./turntableState";
import "./turntable.css";

/**
 * The plate beside the Drop/Lift key, on the `speedPlate` rect (R2-D4): a glass
 * built the way the display's is, with the side counter written on it ("0:17/15:08",
 * in the plate font). Back to front: the chassis' own plate face under it, the CRT
 * lines (`.plate__crt`, `crt.css`), the `plate-frame` glints, the text. It is
 * decorative: the same time is read once, after the heading, as the spoken clock,
 * so nothing here is announced and nothing here takes focus or the pointer.
 */
export function PlateGlass({ state, now }: { state: TurntableViewState; now: number }) {
  const { w, h } = layers.speedPlate;
  return (
    <div className="plate placed" aria-hidden="true" style={placed(layers.speedPlate)}>
      <div className="plate__crt" aria-hidden="true" />
      <Layer
        layer="plate-frame"
        sheet="plate-frame"
        rect={{ x: 0, y: 0, w, h }}
        frame={0}
        className="plate__frame"
        aria-hidden
      />
      <span className="plate__text">{plateText(sideClock(state, now))}</span>
    </div>
  );
}
