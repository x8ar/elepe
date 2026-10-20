import { capPosition, clampPercent, cx, keyStep, valueFromColumn } from "./fader";

describe("fader geometry", () => {
  it("puts the cap centre on the slot ends at 0 and 100", () => {
    expect(cx(0)).toBe(19);
    expect(cx(100)).toBe(81);
    expect(cx(40)).toBe(44);
  });

  it("lands a multiple of ten on its tick (the ticks are at 19 + round(6.2 i))", () => {
    for (let i = 0; i <= 10; i += 1) expect(cx(10 * i)).toBe(19 + Math.round(6.2 * i));
  });

  it("rounds and clamps the value first", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(49.6)).toBe(50);
    expect(cx(250)).toBe(81);
  });

  it("places the cap from its anchor: left is the centre minus 4, top 239", () => {
    expect(capPosition(0)).toEqual({ x: 15, y: 239 });
    expect(capPosition(100)).toEqual({ x: 77, y: 239 });
  });

  it("inverts a pointer column and clamps beyond the slot", () => {
    expect(valueFromColumn(19)).toBe(0);
    expect(valueFromColumn(81)).toBe(100);
    expect(valueFromColumn(0)).toBe(0);
    expect(valueFromColumn(199)).toBe(100);
  });

  it("returns to the same column for every column of the slot", () => {
    for (let column = 19; column <= 81; column += 1) {
      expect(cx(valueFromColumn(column))).toBe(column);
    }
  });
});

describe("keyStep", () => {
  it.each([
    ["ArrowRight", 40, 45],
    ["ArrowUp", 40, 45],
    ["ArrowLeft", 40, 35],
    ["ArrowDown", 40, 35],
    ["PageUp", 40, 50],
    ["PageDown", 40, 30],
    ["Home", 40, 0],
    ["End", 40, 100],
    ["ArrowRight", 98, 100],
    ["ArrowLeft", 3, 0],
  ])("%s from %i gives %i", (key, from, to) => {
    expect(keyStep(key, from)).toBe(to);
  });

  it("ignores other keys", () => {
    expect(keyStep("a", 40)).toBeNull();
    expect(keyStep("Enter", 40)).toBeNull();
  });
});
