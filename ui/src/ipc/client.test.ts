import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

import { snapshot } from "../features/turntable/testFixtures";
import { turntableApi } from "./client";
import { IpcFailure } from "./errors";

interface Sent {
  command: string;
  payload: unknown;
}

function backend(answer: () => unknown = () => snapshot({ phase: "cued" })) {
  const sent: Sent[] = [];
  mockIPC((command, payload) => {
    sent.push({ command, payload });
    return answer();
  });
  return sent;
}

afterEach(() => clearMocks());

describe("turntableApi", () => {
  it("reads the turntable", async () => {
    const sent = backend();

    const result = await turntableApi.state();

    expect(result.phase).toBe("cued");
    expect(sent).toEqual([{ command: "turntable_state", payload: {} }]);
  });

  it("puts a record on the platter by album id", async () => {
    const sent = backend();

    await turntableApi.load("a1");

    expect(sent).toEqual([{ command: "turntable_load", payload: { albumId: "a1" } }]);
  });

  it("drops the needle where the side facing up starts when no target is given", async () => {
    const sent = backend();

    await turntableApi.dropNeedle();

    expect(sent).toEqual([
      {
        command: "turntable_drop_needle",
        payload: { side: null, track: null },
      },
    ]);
  });

  it("drops the needle on a named side and track", async () => {
    const sent = backend();

    await turntableApi.dropNeedle({ side: 1, track: 2 });

    expect(sent).toEqual([{ command: "turntable_drop_needle", payload: { side: 1, track: 2 } }]);
  });

  it("keeps a track of side 0 distinct from no track", async () => {
    const sent = backend();

    await turntableApi.dropNeedle({ side: 0, track: 0 });

    expect(sent[0]?.payload).toEqual({ side: 0, track: 0 });
  });

  it("chooses a side by index", async () => {
    const sent = backend();

    await turntableApi.chooseSide(2);

    expect(sent).toEqual([{ command: "turntable_choose_side", payload: { side: 2 } }]);
  });

  it("chooses a track by index, and index 0 is a real choice", async () => {
    const sent = backend();

    await turntableApi.chooseTrack(0);
    await turntableApi.chooseTrack(3);

    expect(sent).toEqual([
      { command: "turntable_choose_track", payload: { track: 0 } },
      { command: "turntable_choose_track", payload: { track: 3 } },
    ]);
  });

  it.each([
    ["liftNeedle", "turntable_lift_needle"],
    ["flip", "turntable_flip"],
    ["eject", "turntable_eject"],
  ] as const)("%s sends %s without arguments", async (method, command) => {
    const sent = backend();

    await turntableApi[method]();

    expect(sent).toEqual([{ command, payload: {} }]);
  });

  it("turns a rejected command into a typed failure", async () => {
    backend(() =>
      Promise.reject({
        code: "NOT_ALLOWED",
        message: "The turntable cannot do that right now.",
        retryable: false,
      }),
    );

    const failure = await turntableApi.flip().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
    expect((failure as IpcFailure).error.code).toBe("NOT_ALLOWED");
  });
});
