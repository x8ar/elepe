import { REVOLUTIONS_PER_SECOND, SPIN_DOWN_S, SPIN_UP_S, stepSpin, targetSpeed, type Spin } from "./spin";

describe("targetSpeed", () => {
  it("is 1 only while playing", () => {
    expect(targetSpeed("playing")).toBe(1);
    expect(targetSpeed("idle")).toBe(0);
    expect(targetSpeed("cued")).toBe(0);
    expect(targetSpeed("needle_up")).toBe(0);
    expect(targetSpeed("runout")).toBe(0);
  });
});

describe("stepSpin", () => {
  it("runs at 33 and a third rpm at full speed", () => {
    expect(REVOLUTIONS_PER_SECOND).toBeCloseTo(100 / 180, 10);
  });

  it("ramps linearly up to full speed in 0.7 s", () => {
    const half = stepSpin({ speed: 0, phase: 0, turn: 0 }, 1, SPIN_UP_S / 2);
    expect(half.speed).toBeCloseTo(0.5, 10);
    const full = stepSpin({ speed: 0, phase: 0, turn: 0 }, 1, SPIN_UP_S);
    expect(full.speed).toBe(1);
  });

  it("ramps linearly down to a stop in 0.9 s", () => {
    const half = stepSpin({ speed: 1, phase: 0, turn: 0 }, 0, SPIN_DOWN_S / 2);
    expect(half.speed).toBeCloseTo(0.5, 10);
    const stopped = stepSpin({ speed: 1, phase: 0, turn: 0 }, 0, SPIN_DOWN_S);
    expect(stopped.speed).toBe(0);
  });

  it("never passes the target speed", () => {
    expect(stepSpin({ speed: 0.9, phase: 0, turn: 0 }, 1, 5).speed).toBe(1);
    expect(stepSpin({ speed: 0.1, phase: 0, turn: 0 }, 0, 5).speed).toBe(0);
  });

  it("advances the phase by speed times time, in revolutions", () => {
    const spin = stepSpin({ speed: 1, phase: 0, turn: 0 }, 1, 0.5);
    expect(spin.phase).toBeCloseTo(0.5 * REVOLUTIONS_PER_SECOND, 10);
  });

  it("integrates the ramp, so the frame rate does not change the phase", () => {
    const run = (steps: number) => {
      let spin: Spin = { speed: 0, phase: 0, turn: 0 };
      for (let i = 0; i < steps; i++) spin = stepSpin(spin, 1, SPIN_UP_S / steps);
      return spin.phase;
    };
    expect(run(1)).toBeCloseTo(run(70), 10);
    expect(run(7)).toBeCloseTo((SPIN_UP_S / 2) * REVOLUTIONS_PER_SECOND, 10);
  });

  it("keeps the phase within one revolution", () => {
    const spin = stepSpin({ speed: 1, phase: 0.99, turn: 0 }, 1, 1);
    expect(spin.phase).toBeGreaterThanOrEqual(0);
    expect(spin.phase).toBeLessThan(1);
  });

  it("does not move a stopped record", () => {
    expect(stepSpin({ speed: 0, phase: 0.25, turn: 0 }, 0, 1)).toEqual({ speed: 0, phase: 0.25, turn: 0 });
  });

  it("ignores a zero or negative time step", () => {
    const spin: Spin = { speed: 0.5, phase: 0.3, turn: 0 };
    expect(stepSpin(spin, 1, 0)).toEqual(spin);
    expect(stepSpin(spin, 1, -1)).toEqual(spin);
  });
});

describe("stepSpin turn parity (R2-D6)", () => {
  const TURN_S = 1 / REVOLUTIONS_PER_SECOND;
  const FULL: Spin = { speed: 1, phase: 0, turn: 0 };
  /** Runs `seconds` at full speed in frames of `frameS`. */
  const run = (seconds: number, frameS: number, from: Spin = FULL): Spin => {
    let spin = from;
    const frames = Math.round(seconds / frameS);
    for (let i = 0; i < frames; i++) spin = stepSpin(spin, 1, frameS);
    return spin;
  };

  it("a whole turn flips the parity: one turn gives 1, two turns give 0", () => {
    expect(stepSpin(FULL, 1, TURN_S).turn).toBe(1);
    expect(stepSpin(FULL, 1, 2 * TURN_S).turn).toBe(0);
    expect(stepSpin({ ...FULL, turn: 1 }, 1, TURN_S).turn).toBe(0);
  });

  it("stays on the same turn until the phase wraps", () => {
    const spin = stepSpin(FULL, 1, 0.9 * TURN_S);
    expect(spin.turn).toBe(0);
    expect(spin.phase).toBeCloseTo(0.9, 10);
  });

  it("a long frame that crosses several turns counts all of them", () => {
    expect(stepSpin(FULL, 1, 3.5 * TURN_S).turn).toBe(1);
    expect(stepSpin(FULL, 1, 4.5 * TURN_S).turn).toBe(0);
    expect(stepSpin(FULL, 1, 5.5 * TURN_S).turn).toBe(1);
    expect(stepSpin(FULL, 1, 4.5 * TURN_S).phase).toBeCloseTo(0.5, 10);
  });

  it("does not depend on the frame rate: the same time at 60 Hz and at 10 Hz gives the same turn and phase", () => {
    for (const seconds of [1.5 * TURN_S, 2.5 * TURN_S, 5.5 * TURN_S]) {
      const fast = run(seconds, 1 / 60);
      const slow = run(seconds, 1 / 10);
      expect(slow.turn).toBe(fast.turn);
      expect(slow.phase).toBeCloseTo(fast.phase, 6);
    }
  });

  it("counts a ramp from a standstill too, so the parity follows the distance covered", () => {
    // Spinning up for 0.7 s covers 0.35 s at full speed: less than a turn.
    expect(run(SPIN_UP_S, 0.01, { speed: 0, phase: 0, turn: 0 }).turn).toBe(0);
    const later = stepSpin({ speed: 0, phase: 0, turn: 0 }, 1, SPIN_UP_S + 1.5 * TURN_S);
    expect(later.turn).toBe(1);
  });

  it("a stopped platter keeps its phase and its turn", () => {
    expect(stepSpin({ speed: 0, phase: 0.25, turn: 1 }, 0, 5)).toEqual({ speed: 0, phase: 0.25, turn: 1 });
  });

  it("a platter that is slowing down counts the turns it still makes", () => {
    const down = stepSpin({ speed: 1, phase: 0.9, turn: 0 }, 0, SPIN_DOWN_S / 2);
    expect(down.turn).toBe(1);
    expect(down.phase).toBeLessThan(0.5);
  });

  it("the phase stays within [0, 1) and the turn is 0 or 1 over many frames", () => {
    let spin: Spin = { speed: 0, phase: 0, turn: 0 };
    for (let i = 0; i < 2000; i++) {
      spin = stepSpin(spin, 1, 1 / 60 + (i % 7) / 100);
      expect(spin.phase).toBeGreaterThanOrEqual(0);
      expect(spin.phase).toBeLessThan(1);
      expect([0, 1]).toContain(spin.turn);
    }
  });
});
