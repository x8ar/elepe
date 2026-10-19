import { hashSeed, mulberry32 } from "./seed";

describe("hashSeed", () => {
  it("is FNV-1a over the UTF-8 bytes of the id", () => {
    expect(hashSeed("")).toBe(0x811c9dc5);
    expect(hashSeed("a")).toBe(0xe40c292c);
    expect(hashSeed("foobar")).toBe(0xbf9cf968);
  });

  it("is an unsigned 32-bit integer and the same every time", () => {
    const seed = hashSeed("4aawyAB9vmqN3uQ7FjRGTy");
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(2 ** 32);
    expect(hashSeed("4aawyAB9vmqN3uQ7FjRGTy")).toBe(seed);
  });

  it("hashes non-ASCII ids by their UTF-8 bytes", () => {
    expect(hashSeed("Elepé")).not.toBe(hashSeed("Elepe"));
  });
});

describe("mulberry32", () => {
  const take = (seed: number, n = 8) => {
    const next = mulberry32(seed);
    return Array.from({ length: n }, () => next());
  };

  it("gives numbers in [0, 1)", () => {
    for (const value of take(123, 1000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("gives the same sequence for the same seed", () => {
    expect(take(hashSeed("a1"))).toEqual(take(hashSeed("a1")));
  });

  it("gives different sequences for different ids", () => {
    expect(take(hashSeed("a1"))).not.toEqual(take(hashSeed("a2")));
  });

  it("matches the reference implementation", () => {
    // First value of mulberry32 with seed 1, from the reference algorithm.
    expect(take(1, 1)[0]).toBeCloseTo(0.6270739405881613, 12);
  });
});
