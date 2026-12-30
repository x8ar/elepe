import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";

import { snapshot } from "../features/turntable/testFixtures";
import { onAuthChanged, onTurntableState, onUpdateState } from "./events";

beforeEach(() => mockIPC(() => undefined, { shouldMockEvents: true }));
afterEach(() => clearMocks());

describe("onAuthChanged", () => {
  it("hands the new session snapshot to the handler", async () => {
    const seen: string[] = [];
    await onAuthChanged((snapshot) => seen.push(snapshot.state));

    await emit("auth://changed", { state: "logged_in", account: null });
    await emit("auth://changed", { state: "logged_out" });

    expect(seen).toEqual(["logged_in", "logged_out"]);
  });

  it("hands over the revision and why there is no session, as sent", async () => {
    const handler = vi.fn();
    await onAuthChanged(handler);
    const rejected = { revision: 2, login: null, state: "logged_out", ended: true };

    await emit("auth://changed", rejected);

    expect(handler).toHaveBeenCalledWith(rejected);
  });

  it("stops delivering after the returned unlisten function is called", async () => {
    const handler = vi.fn();
    const unlisten = await onAuthChanged(handler);
    await emit("auth://changed", { state: "logged_in", account: null });

    unlisten();
    await emit("auth://changed", { state: "logged_out" });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores other events", async () => {
    const handler = vi.fn();
    await onAuthChanged(handler);

    await emit("something://else", { state: "logged_in", account: null });

    expect(handler).not.toHaveBeenCalled();
  });
});

describe("onTurntableState", () => {
  it("hands each turntable snapshot to the handler", async () => {
    const seen: string[] = [];
    await onTurntableState((shot) => seen.push(shot.phase));

    await emit("turntable://state", snapshot({ phase: "playing" }));
    await emit("turntable://state", snapshot({ phase: "runout" }));

    expect(seen).toEqual(["playing", "runout"]);
  });

  it("stops delivering after the returned unlisten function is called", async () => {
    const handler = vi.fn();
    const unlisten = await onTurntableState(handler);
    await emit("turntable://state", snapshot());

    unlisten();
    await emit("turntable://state", snapshot({ phase: "runout" }));

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not mix up the session and the turntable", async () => {
    const handler = vi.fn();
    await onTurntableState(handler);

    await emit("auth://changed", { state: "logged_in", account: null });

    expect(handler).not.toHaveBeenCalled();
  });
});

describe("onUpdateState", () => {
  it("hands each update snapshot to the handler, as sent", async () => {
    const handler = vi.fn();
    await onUpdateState(handler);
    const downloading = {
      phase: "downloading",
      installed: "1.1.0",
      offered: "1.2.0",
      received: 10,
      total: null,
      problem: null,
      news: false,
    };

    await emit("update://state", downloading);

    expect(handler).toHaveBeenCalledWith(downloading);
  });

  it("stops delivering after the returned unlisten function is called", async () => {
    const handler = vi.fn();
    const unlisten = await onUpdateState(handler);
    await emit("update://state", { phase: "idle" });

    unlisten();
    await emit("update://state", { phase: "looking" });

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
