import { createSender } from "./sender";

afterEach(() => vi.useRealTimers());

/** A send whose answer the test settles by hand. */
function manualSend() {
  const calls: number[] = [];
  const settles: (() => void)[] = [];
  const send = (value: number) => {
    calls.push(value);
    return new Promise<void>((resolve) => settles.push(resolve));
  };
  return { send, calls, settle: () => settles.shift()?.() };
}

describe("createSender", () => {
  it("sends the first value at once", () => {
    vi.useFakeTimers();
    const { send, calls } = manualSend();
    createSender(send).push(30);
    expect(calls).toEqual([30]);
  });

  it("keeps one request in flight and sends only the latest value after it", async () => {
    vi.useFakeTimers();
    const { send, calls, settle } = manualSend();
    const sender = createSender(send);
    sender.push(30);
    sender.push(40);
    sender.push(50);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toEqual([30]);

    settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([30, 50]);
  });

  it("sends at most one request per 250 ms", async () => {
    vi.useFakeTimers();
    const { send, calls, settle } = manualSend();
    const sender = createSender(send);
    sender.push(10);
    settle();
    await vi.advanceTimersByTimeAsync(100);
    sender.push(20);
    sender.push(25);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual([10]);

    await vi.advanceTimersByTimeAsync(50);
    expect(calls).toEqual([10, 25]);
  });

  it("always sends the final value, whatever the pace", async () => {
    vi.useFakeTimers();
    const { send, calls, settle } = manualSend();
    const sender = createSender(send);
    for (let value = 1; value <= 20; value += 1) {
      sender.push(value);
      settle();
      await vi.advanceTimersByTimeAsync(30);
    }
    await vi.advanceTimersByTimeAsync(1_000);
    settle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.at(-1)).toBe(20);
    expect(calls.length).toBeLessThanOrEqual(4);
  });

  it("drops the queued value when cancelled", async () => {
    vi.useFakeTimers();
    const { send, calls, settle } = manualSend();
    const sender = createSender(send);
    sender.push(30);
    sender.push(60);
    sender.cancel();
    settle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toEqual([30]);
  });
});
