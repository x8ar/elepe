import type { IpcError } from "../../ipc/bindings/IpcError";
import { isConnected, lostSession, stateFromFailure, stateFromSnapshot } from "./authState";

const at = { revision: 1, login: null };

describe("stateFromSnapshot", () => {
  it.each([
    [{ state: "logged_out", ended: false }, "logged_out"],
    [{ state: "logged_out", ended: true }, "ended"],
    [{ state: "client_id_unknown" }, "unknown_client_id"],
    [{ state: "missing_client_id" }, "missing_client_id"],
  ] as const)("maps %o to %s", (session, kind) => {
    expect(stateFromSnapshot({ ...at, ...session })).toEqual({ kind });
  });

  it("LoggedIn carries the account and None maps to no name", () => {
    expect(stateFromSnapshot({ ...at, state: "logged_in", account: "Fixture Listener" })).toEqual({
      kind: "connected",
      account: "Fixture Listener",
    });
    expect(stateFromSnapshot({ ...at, state: "logged_in", account: null })).toEqual({
      kind: "connected",
      account: null,
    });
  });
});

describe("isConnected", () => {
  it.each([
    [{ kind: "connected", account: null }, true],
    [{ kind: "logged_out" }, false],
    [{ kind: "ended" }, false],
    [{ kind: "unknown_client_id" }, false],
    [{ kind: "connecting" }, false],
    [{ kind: "denied" }, false],
    [{ kind: "missing_client_id" }, false],
    // Neither says where the session stands.
    [{ kind: "loading" }, undefined],
    [{ kind: "error", code: "UNEXPECTED", message: "No luck.", retryable: true }, undefined],
  ] as const)("of %o is %s", (state, expected) => {
    expect(isConnected(state)).toBe(expected);
  });
});

describe("lostSession, what a record on the platter has to say of the session", () => {
  it.each([
    [{ kind: "ended" }, "ended"],
    [{ kind: "logged_out" }, "logged_out"],
    [{ kind: "unknown_client_id" }, "unknown_client_id"],
    [{ kind: "connected", account: null }, null],
    // Not yet checked, or not known: nothing is claimed.
    [{ kind: "loading" }, null],
    [{ kind: "error", code: "UNEXPECTED", message: "No luck.", retryable: true }, null],
    [{ kind: "connecting" }, null],
  ] as const)("of %o is %s", (state, expected) => {
    expect(lostSession(state)).toBe(expected);
  });
});

describe("stateFromFailure", () => {
  it("shows a denial as its own recoverable state", () => {
    const error: IpcError = {
      code: "LOGIN_DENIED",
      message: "Access was not granted.",
      retryable: true,
    };

    expect(stateFromFailure(error)).toEqual({ kind: "denied" });
  });

  it("shows a missing client ID as its own state", () => {
    const error: IpcError = {
      code: "MISSING_CLIENT_ID",
      message: "Set it.",
      retryable: false,
    };

    expect(stateFromFailure(error)).toEqual({ kind: "missing_client_id" });
  });

  it("keeps the message and retry hint of any other failure", () => {
    const error: IpcError = {
      code: "NETWORK",
      message: "Spotify could not be reached.",
      retryable: true,
    };

    expect(stateFromFailure(error)).toEqual({
      kind: "error",
      code: "NETWORK",
      message: "Spotify could not be reached.",
      retryable: true,
    });
  });
});
