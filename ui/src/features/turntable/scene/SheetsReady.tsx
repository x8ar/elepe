import manifest from "../../../assets/sprites/manifest.json";
import { sheet, type SheetName } from "./sprites";
import "./sheetsReady.css";

const all = (Object.keys(manifest.sheets) as SheetName[]).map((name) => `url(${sheet(name).url})`).join(", ");

/**
 * Every sprite sheet, held by one element that is never seen. A browser fetches the picture of a layer only when the
 * layer is first laid out, so a layer that starts as `display: none` (the disc of a trip at 125, the squashed record of
 * a flip) missed the first frame it was shown on: the record vanished for about 14 ms as it reached the platter. With
 * the sheets already held by a laid-out element the layer paints at once. An `Image` per sheet, decoded, does not do it
 * (checked in the app), and a mask is fetched apart from a picture, so both are held.
 */
export function SheetsReady() {
  return <div className="sheets-ready" aria-hidden style={{ backgroundImage: all, maskImage: all }} />;
}
