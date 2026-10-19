import type { Phase } from "../../../ipc/bindings/Phase";

/** 33 and a third revolutions per minute, in revolutions per second. */
export const REVOLUTIONS_PER_SECOND = 100 / 180;
/** Seconds from a stop to full speed. */
export const SPIN_UP_S = 0.7;
/** Seconds from full speed to a stop. */
export const SPIN_DOWN_S = 0.9;

/**
 * The platter: `speed` is the fraction of full speed (0 to 1) and `phase` is
 * the angle in revolutions, kept within [0, 1).
 */
export interface Spin {
  speed: number;
  phase: number;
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
  const phase = (spin.phase + covered * REVOLUTIONS_PER_SECOND) % 1;
  return { speed, phase };
}
