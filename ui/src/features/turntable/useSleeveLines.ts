import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { nextHold, type Hold } from "./motion/sleeveHold";
import type { LineLevel } from "./motion/sleeveSteps";

/** How long an eject may take to take the record off before the lines go anyway: the longest wait of a load. */
export const HOLD_LIMIT_MS = 1500;
/**
 * What is left once the eject has answered and the record is still on: it failed, or was refused or dropped. Not 0, as
 * the state the backend pushes may arrive just after the answer.
 */
const SETTLED_MS = 250;

export interface SleeveLinesInput {
  /** The level of the sleeve step on screen (`linesFor`). */
  step: LineLevel;
  /** The sleeve is out of the bay. */
  sleeveOut: boolean;
  /** The sleeve is asked to be open. */
  wanted: boolean;
  /** A record is on the platter. */
  onPlatter: boolean;
  /** The deck is still drawn for a record (`useShownRecord`). */
  shown: boolean;
  /** A trip runs, or a disc change waits for the sleeve (`Motion.tripping`). */
  tripping: boolean;
  /** Puts the record back. A promise it returns is its answer. */
  onEject: () => unknown;
}

export interface SleeveLines {
  /** The level of the lines behind the sleeve back. */
  level: LineLevel;
  /** "Put back": ejects at once with the sleeve in the bay, else when it gets there. */
  putBack: () => void;
}

/** The hold as it was last rendered. */
interface Kept {
  hold: Hold;
  /** The sleeve was out. */
  out: boolean;
  /** Counts the ejects the hold has sent, so that the answer or the limit of an earlier one says nothing. */
  send: number;
  /** The last of them whose time passed. */
  expired: number;
}

/**
 * The level of the lines behind the sleeve back: the one of the sleeve's step, unless an action that draws lines of its
 * own is following the sleeve (`nextHold`). Then they stay whole, and once the sleeve is in the bay `held`, until
 * `SleeveLines` hands over to the trip's.
 */
export function useSleeveLines({ step, sleeveOut, wanted, onPlatter, shown, tripping, onEject }: SleeveLinesInput): SleeveLines {
  const [kept, setKept] = useState<Kept>({ hold: "none", out: false, send: 0, expired: 0 });
  // Worked out in the render, so the sleeve and its lines change in one frame.
  const hold = nextHold(kept.hold, {
    onPlatter,
    wanted,
    sleeveOut,
    wasOut: kept.out,
    shown,
    changingDisc: tripping,
    timedOut: kept.expired === kept.send,
  });
  if (hold !== kept.hold || sleeveOut !== kept.out) {
    const send = hold === "sent" && kept.hold !== "sent" ? kept.send + 1 : kept.send;
    setKept({ ...kept, hold, out: sleeveOut, send });
  }

  const eject = useRef(onEject);
  useLayoutEffect(() => {
    eject.current = onEject;
  });
  // The call of the last send, so that an effect run twice calls once.
  const call = useRef<{ send: number; answer: unknown }>(null);
  const sending = kept.hold === "sent" ? kept.send : null;
  useEffect(() => {
    if (sending === null) return;
    let live = true;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const expire = () => setKept((current) => ({ ...current, expired: sending }));
    const limit = setTimeout(expire, HOLD_LIMIT_MS);
    if (call.current?.send !== sending) call.current = { send: sending, answer: eject.current() };
    const settled = () => {
      if (live) settling = setTimeout(expire, SETTLED_MS);
    };
    const { answer } = call.current;
    if (answer instanceof Promise) answer.then(settled, settled);
    return () => {
      live = false;
      clearTimeout(limit);
      clearTimeout(settling);
    };
  }, [sending]);

  const putBack = () => {
    if (sleeveOut) setKept((current) => ({ ...current, hold: "waiting" }));
    else void onEject();
  };

  if (hold === "waiting" || (hold === "changing" && sleeveOut)) return { level: "whole", putBack };
  return { level: hold === "none" ? step : "held", putBack };
}
