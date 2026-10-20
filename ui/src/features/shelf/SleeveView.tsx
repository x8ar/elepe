import { useEffect, useRef } from "react";

import { formatDuration } from "./format";
import type { SleeveState } from "./shelfState";
import { PixelButton } from "../../components/PixelButton";

export interface SleeveViewProps {
  state: SleeveState;
  onClose: () => void;
  /** Puts the album on the turntable. Without it the sleeve only shows its sides. */
  onPutOnTurntable?: (albumId: string) => void;
}

/**
 * One album pressed onto its sides. Presentational: it renders a state and
 * reports the wish to close through a callback.
 */
export function SleeveView({ state, onClose, onPutOnTurntable }: SleeveViewProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isOpen = state.kind === "open";
  const shown = state.kind !== "closed";

  // Keyboard users land on the sleeve when it opens.
  useEffect(() => {
    if (isOpen) titleRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!shown) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown, onClose]);

  switch (state.kind) {
    case "closed":
      return null;
    case "loading":
      return (
        <p className="sleeve" role="status">
          Opening the sleeve…
        </p>
      );
    case "error":
      return (
        <div className="sleeve">
          <p role="alert">{state.message}</p>
          <PixelButton className="sleeve__close" onClick={onClose}>
            Close sleeve
          </PixelButton>
        </div>
      );
    case "open": {
      const { sides } = state;
      return (
        <section className="sleeve" aria-labelledby="sleeve-title">
          <h3 id="sleeve-title" className="sleeve__title" ref={titleRef} tabIndex={-1}>
            {sides.title}
          </h3>
          <p className="sleeve__artists">{sides.artists.join(", ")}</p>
          {sides.sides.map((side) => {
            const headingId = `side-${side.label}`;
            return (
              <section key={side.label} className="side" aria-labelledby={headingId}>
                <h4 id={headingId} className="side__heading">
                  Side {side.label}
                  {!side.blank && <span className="side__time"> {formatDuration(side.duration_ms)}</span>}
                </h4>
                {side.blank ? (
                  <p className="side__blank">Side {side.label} is blank.</p>
                ) : (
                  <ol aria-labelledby={headingId} className="side__tracks">
                    {side.tracks.map((track, index) => (
                      <li key={index}>
                        <span>{track.title}</span>
                        <span className="side__time">{formatDuration(track.duration_ms)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            );
          })}
          {onPutOnTurntable &&
            sides.sides.some((side) => !side.blank && side.tracks.length > 0) && (
              <button
                type="button"
                className="sleeve__close"
                onClick={() => onPutOnTurntable(sides.album_id)}
              >
                Put on the turntable
              </button>
            )}
          <PixelButton className="sleeve__close" onClick={onClose}>
            Close sleeve
          </PixelButton>
        </section>
      );
    }
  }
}
