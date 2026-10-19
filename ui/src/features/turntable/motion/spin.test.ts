import { REVOLUTIONS_PER_SECOND, SPIN_DOWN_S, SPIN_UP_S, stepSpin, targetSpeed } from "./spin";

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
    const half = stepSpin({ speed: 0, phase: 0 }, 1, SPIN_UP_S / 2);
    expect(half.speed).toBeCloseTo(0.5, 10);
    const full = stepSpin({ speed: 0, phase: 0 }, 1, SPIN_UP_S);
    expect(full.speed).toBe(1);
  });

  it("ramps linearly down to a stop in 0.9 s", () => {
    const half = stepSpin({ speed: 1, phase: 0 }, 0, SPIN_DOWN_S / 2);
    expect(half.speed).toBeCloseTo(0.5, 10);
    const stopped = stepSpin({ speed: 1, phase: 0 }, 0, SPIN_DOWN_S);
    expect(stopped.speed).toBe(0);
  });

  it("never passes the target speed", () => {
    expect(stepSpin({ speed: 0.9, phase: 0 }, 1, 5).speed).toBe(1);
    expect(stepSpin({ speed: 0.1, phase: 0 }, 0, 5).speed).toBe(0);
  });

  it("advances the phase by speed times time, in revolutions", () => {
    const spin = stepSpin({ speed: 1, phase: 0 }, 1, 0.5);
    expect(spin.phase).toBeCloseTo(0.5 * REVOLUTIONS_PER_SECOND, 10);
  });

  it("integrates the ramp, so the frame rate does not change the phase", () => {
    const run = (steps: number) => {
      let spin = { speed: 0, phase: 0 };
      for (let i = 0; i < steps; i++) spin = stepSpin(spin, 1, SPIN_UP_S / steps);
      return spin.phase;
    };
    expect(run(1)).toBeCloseTo(run(70), 10);
    expect(run(7)).toBeCloseTo((SPIN_UP_S / 2) * REVOLUTIONS_PER_SECOND, 10);
  });

  it("keeps the phase within one revolution", () => {
    const spin = stepSpin({ speed: 1, phase: 0.99 }, 1, 1);
    expect(spin.phase).toBeGreaterThanOrEqual(0);
    expect(spin.phase).toBeLessThan(1);
  });

  it("does not move a stopped record", () => {
    expect(stepSpin({ speed: 0, phase: 0.25 }, 0, 1)).toEqual({ speed: 0, phase: 0.25 });
  });

  it("ignores a zero or negative time step", () => {
    const spin = { speed: 0.5, phase: 0.3 };
    expect(stepSpin(spin, 1, 0)).toEqual(spin);
    expect(stepSpin(spin, 1, -1)).toEqual(spin);
  });
});
