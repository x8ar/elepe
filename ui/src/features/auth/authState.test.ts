import type { IpcError } from "../../ipc/bindings/IpcError";
import { stateFromFailure, stateFromSnapshot } from "./authState";

describe("stateFromSnapshot", () => {
  it.each([
    ["logged_out", "logged_out"],
    ["missing_client_id", "missing_client_id"],
  ] as const)("maps %s to %s", (state, kind) => {
    expect(stateFromSnapshot({ state })).toEqual({ kind });
  });

  it("LoggedIn carries the account and None maps to no name", () => {
    expect(stateFromSnapshot({ state: "logged_in", account: "Fixture Listener" })).toEqual({
      kind: "connected",
      account: "Fixture Listener",
    });
    expect(stateFromSnapshot({ state: "logged_in", account: null })).toEqual({
      kind: "connected",
      account: null,
    });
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
      message: "Spotify could not be reached.",
      retryable: true,
    });
  });
});
