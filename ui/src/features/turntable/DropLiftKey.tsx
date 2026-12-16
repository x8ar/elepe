import { useState } from "react";

import { FocusRing } from "../../components/FocusRing";
import { placed } from "../../components/placed";
import { layers } from "./scene/layout";

/** What the key does now, and the words it is named by. */
export interface Transport {
  label: string;
  /** What the display says while the command is out: it answers in about two seconds (G3 F26). */
  pending: string;
  /** Does it. A command that takes time hands back a promise, and the pending cue lasts until it settles. */
  run: () => void | Promise<unknown>;
}

export interface DropLiftKeyProps {
  /** The action of the current state, or null when there is nothing to drop or lift. */
  transport: Transport | null;
  /** The device is out of reach (the sleeve is out): the key takes no focus or press. */
  inert?: boolean;
  /** Draws the pressed frame for a moment, to point at the key (R2-D7). It presses nothing. */
  pulsing?: boolean;
  /**
   * A load, an eject or a disc change is running (R3-8): the key is `aria-disabled`, not `disabled`, so it stays in the
   * tab order and keeps focus; it sends no command and shows no pressed frame. It is the one kept control that is not
   * inert while the record leaves.
   */
  disabled?: boolean;
}

/**
 * The big start/stop key on the chassis, the one Drop/Lift control (G3 D1). It
 * is a real button outside the decorative scene, drawn from the `keys` sheet:
 * the idle frame, and the pressed frame while it is held by the pointer or by
 * Enter or Space, or while it pulses (it is the same button then: only the frame changes). It is named by the current transport copy ("Drop the needle",
 * "Lift the needle", "Resume"). With nothing to drop or lift (no record, or the
 * side has run out) it is only drawn, as art: not a control, not in the tab order.
 */
export function DropLiftKey({ transport, inert, pulsing = false, disabled = false }: DropLiftKeyProps) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);

  if (transport === null) {
    return <span className="drop-lift placed" aria-hidden="true" style={placed(layers.keyStartStop)} />;
  }
  return (
    <FocusRing rect={layers.keyStartStop} inert={inert}>
      <button
        type="button"
        className="drop-lift"
        aria-label={transport.label}
        aria-disabled={disabled ? true : undefined}
        style={{ "--frame": !disabled && (pressed || pulsing) ? 1 : 0 } as React.CSSProperties}
        onClick={() => {
          if (!disabled) void transport.run();
        }}
        onPointerDown={() => !disabled && setPressed(true)}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
        onKeyDown={(event) => !disabled && (event.key === " " || event.key === "Enter") && setPressed(true)}
        onKeyUp={release}
        onBlur={release}
      />
    </FocusRing>
  );
}
