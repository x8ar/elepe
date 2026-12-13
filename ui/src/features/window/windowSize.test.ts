import { nextWindowScale } from "./windowSize";

describe("nextWindowScale", () => {
  it("from the largest it moves to the next smaller one", () => {
    expect(nextWindowScale([4, 3, 2], 4)).toEqual({ windowScale: 3 });
  });

  it("in the middle it moves down", () => {
    expect(nextWindowScale([4, 3, 2], 3)).toEqual({ windowScale: 2 });
  });

  it("from the smallest it wraps to the largest, stored as automatic", () => {
    expect(nextWindowScale([4, 3, 2], 2)).toEqual({ windowScale: null });
  });

  it("with 3x and 2x on offer the cycle is 3x, 2x, 3x", () => {
    expect(nextWindowScale([3, 2], 3)).toEqual({ windowScale: 2 });
    expect(nextWindowScale([3, 2], 2)).toEqual({ windowScale: null });
  });

  it("a list of one or none has nothing to cycle", () => {
    expect(nextWindowScale([2], 2)).toBeNull();
    expect(nextWindowScale([], 2)).toBeNull();
    expect(nextWindowScale([], 1)).toBeNull();
  });

  it("a multiple that is not on offer (1x, or a stale list) restarts from the largest", () => {
    expect(nextWindowScale([3, 2], 1)).toEqual({ windowScale: null });
    expect(nextWindowScale([3, 2], 4)).toEqual({ windowScale: null });
  });

  it("an unsorted list reads largest first", () => {
    expect(nextWindowScale([2, 4, 3], 4)).toEqual({ windowScale: 3 });
    expect(nextWindowScale([2, 4, 3], 3)).toEqual({ windowScale: 2 });
    expect(nextWindowScale([2, 4, 3], 2)).toEqual({ windowScale: null });
  });

  it("never changes the list it was given", () => {
    const multiples = [2, 4, 3];

    nextWindowScale(multiples, 4);

    expect(multiples).toEqual([2, 4, 3]);
  });
});
