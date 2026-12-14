import {
  MARQUEE_MIN_GAP,
  MARQUEE_PAUSE_MS,
  MARQUEE_STEP_MS,
  marqueeOffset,
  passSteps,
} from "./marqueeSteps";

describe("marquee constants", () => {
  it("moves 20 steps a second and rests 1.5 s at each pass start", () => {
    expect(1000 / MARQUEE_STEP_MS).toBe(20);
    expect(MARQUEE_PAUSE_MS).toBe(1500);
  });
});

describe("passSteps", () => {
  it("is the text width plus the gap to its repeat, rounded up to a whole art pixel", () => {
    expect(passSteps(40)).toBe(40 + MARQUEE_MIN_GAP);
    expect(passSteps(40.2)).toBe(Math.ceil(40.2 + MARQUEE_MIN_GAP));
  });
});

describe("marqueeOffset", () => {
  const steps = 48;
  const cycle = MARQUEE_PAUSE_MS + steps * MARQUEE_STEP_MS;

  it("holds at 0 for the whole pause", () => {
    expect(marqueeOffset(0, steps)).toBe(0);
    expect(marqueeOffset(MARQUEE_PAUSE_MS - 1, steps)).toBe(0);
    expect(marqueeOffset(MARQUEE_PAUSE_MS, steps)).toBe(0);
  });

  it("then advances one art pixel per step", () => {
    expect(marqueeOffset(MARQUEE_PAUSE_MS + MARQUEE_STEP_MS, steps)).toBe(1);
    expect(marqueeOffset(MARQUEE_PAUSE_MS + 10 * MARQUEE_STEP_MS, steps)).toBe(10);
    expect(marqueeOffset(MARQUEE_PAUSE_MS + 10 * MARQUEE_STEP_MS + 49, steps)).toBe(10);
  });

  it("ends the pass one step short of the full length and starts the next with a pause", () => {
    expect(marqueeOffset(cycle - 1, steps)).toBe(steps - 1);
    expect(marqueeOffset(cycle, steps)).toBe(0);
    expect(marqueeOffset(cycle + MARQUEE_PAUSE_MS - 1, steps)).toBe(0);
    expect(marqueeOffset(cycle + MARQUEE_PAUSE_MS + MARQUEE_STEP_MS, steps)).toBe(1);
  });
});
