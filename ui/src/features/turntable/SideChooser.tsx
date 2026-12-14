import type { CSSProperties } from "react";

import { PixelButton } from "../../components/PixelButton";
import { formatDuration } from "../shelf/format";
import { useTextMetrics } from "../window/TextMetricsContext";
import { sideKeyWidth } from "./sleeveBackLayout";
import type { AlbumSidesView, SideView } from "./turntableState";

export interface SideChooserProps {
  sides: AlbumSidesView;
  /** The side on the platter. */
  current: number | null;
  /** Reports the side pressed, and the button, so a caller can return focus to it. */
  onChoose: (index: number, trigger: HTMLButtonElement) => void;
  /** The discs to show (a page of the side keys); every disc when not given. */
  show?: number[];
}

interface Disc {
  disc: number;
  sides: { side: SideView; index: number }[];
}

/** The sides in the order they come, one entry per disc. */
function byDisc(sides: SideView[]): Disc[] {
  const discs: Disc[] = [];
  sides.forEach((side, index) => {
    const last = discs.at(-1);
    if (last?.disc === side.disc) last.sides.push({ side, index });
    else discs.push({ disc: side.disc, sides: [{ side, index }] });
  });
  return discs;
}

/** What a side key is called: its letter is all it shows, so the name carries the rest. */
const nameOf = (side: SideView) =>
  side.blank ? `Side ${side.label}, blank` : `Side ${side.label} ${formatDuration(side.duration_ms)}`;

/**
 * Where the listener puts another side on the platter: one group per disc,
 * each side a key that shows its letter. Buttons, not radios, so moving around
 * with the keyboard never chooses; only pressing does.
 */
export function SideChooser({ sides, current, onChoose, show }: SideChooserProps) {
  const { metrics } = useTextMetrics();
  return (
    <div
      className="turntable__choose turntable__choose--sides"
      style={{ "--side-key": sideKeyWidth(sides.sides, metrics) } as CSSProperties}
    >
      <h3 className="sr-only">Choose a side</h3>
      {byDisc(sides.sides)
        .filter(({ disc }) => !show || show.includes(disc))
        .map(({ disc, sides: onDisc }) => (
          <div key={disc} role="group" aria-label={`Disc ${disc}`} className="turntable__disc">
            {onDisc.map(({ side, index }) => (
              <PixelButton
                key={side.label}
                className="turntable__side"
                disabled={side.blank}
                aria-label={nameOf(side)}
                aria-current={index === current ? "true" : undefined}
                onClick={(event) => onChoose(index, event.currentTarget)}
              >
                {side.label}
              </PixelButton>
            ))}
          </div>
        ))}
    </div>
  );
}
