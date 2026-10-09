import { formatDuration } from "../shelf/format";
import type { AlbumSidesView, SideView } from "./turntableState";

export interface SideChooserProps {
  sides: AlbumSidesView;
  /** The side on the platter. */
  current: number | null;
  /** Reports the side pressed, and the button, so a caller can return focus to it. */
  onChoose: (index: number, trigger: HTMLButtonElement) => void;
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

/**
 * Where the listener puts another side on the platter: one group per disc,
 * each side a button. Buttons, not radios, so moving around with the keyboard
 * never chooses; only pressing does.
 */
export function SideChooser({ sides, current, onChoose }: SideChooserProps) {
  return (
    <div className="turntable__choose">
      <h3 className="turntable__subheading">Choose a side</h3>
      {byDisc(sides.sides).map(({ disc, sides: onDisc }) => (
        <div key={disc} role="group" aria-label={`Disc ${disc}`} className="turntable__disc">
          {onDisc.map(({ side, index }) => (
            <button
              key={side.label}
              type="button"
              className="turntable__side"
              disabled={side.blank}
              aria-current={index === current ? "true" : undefined}
              onClick={(event) => onChoose(index, event.currentTarget)}
            >
              Side {side.label}
              {side.blank ? (
                ", blank"
              ) : (
                <>
                  {" "}
                  <span className="turntable__time">{formatDuration(side.duration_ms)}</span>
                </>
              )}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
