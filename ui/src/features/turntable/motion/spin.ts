import type { Phase } from "../../../ipc/bindings/Phase";

/** 33 and a third revolutions per minute, in revolutions per second. */
export const REVOLUTIONS_PER_SECOND = 100 / 180;
/** Seconds from a stop to full speed. */
export const SPIN_UP_S = 0.7;
/** Seconds from full speed to a stop. */
export const SPIN_DOWN_S = 0.9;

/**
 * The platter: `speed` is the fraction of full speed (0 to 1), `phase` is the
 * angle in revolutions, kept within [0, 1), and `turn` is the parity (0 or 1) of
 * the whole turns made since the record started. `phase` wraps at 1, so the
 * things that happen once in two turns (the arm's shadow float, R2-D6) read it.
 */
export interface Spin {
  speed: number;
  phase: number;
  turn: 0 | 1;
}

/** The platter turns only while the record plays. */
export function targetSpeed(phase: Phase): 0 | 1 {
  return phase === "playing" ? 1 : 0;
}

/**
 * Moves the platter on by `dtS` seconds: the speed ramps linearly towards the
 * target (up in 0.7 s, down in 0.9 s) and the phase gains the distance the
 * ramp covers, so the result does not depend on the frame rate.
 */
export function stepSpin(spin: Spin, target: 0 | 1, dtS: number): Spin {
  if (!(dtS > 0)) return spin;
  const rate = target > spin.speed ? 1 / SPIN_UP_S : 1 / SPIN_DOWN_S;
  const gap = Math.abs(target - spin.speed);
  const delta = Math.min(gap, rate * dtS);
  const signed = target > spin.speed ? delta : -delta;
  const speed = delta === gap ? target : spin.speed + signed;
  // Time spent ramping covers the mean speed; the rest runs at the target.
  const ramp = delta / rate;
  const covered = ((spin.speed + speed) / 2) * ramp + speed * (dtS - ramp);
  // The unwrapped angle: its whole part is the turns made in this step, all of them,
  // so a long frame that crosses several turns counts each.
  const total = spin.phase + covered * REVOLUTIONS_PER_SECOND;
  const phase = total % 1;
  const turn = ((spin.turn + Math.floor(total)) % 2) as 0 | 1;
  return { speed, phase, turn };
}
