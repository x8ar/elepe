import { IpcFailure, toIpcError } from "./errors";

describe("toIpcError", () => {
  it("passes a well-formed backend error through unchanged", () => {
    const sent = { code: "LOGIN_DENIED", message: "Access was not granted.", retryable: true };

    expect(toIpcError(sent)).toEqual(sent);
  });

  it("unwraps the error carried by an IpcFailure", () => {
    const sent = { code: "NETWORK", message: "Spotify could not be reached.", retryable: true };

    expect(toIpcError(new IpcFailure(sent as never))).toEqual(sent);
  });

  it.each([
    "RATE_LIMITED",
    "QUOTA_EXCEEDED",
    "NOT_FOUND",
    "STORAGE",
    "NOT_ALLOWED",
    "NOTHING_TO_PLAY",
    "UNKNOWN_TARGET",
    "TURNTABLE_STOPPED",
    "NO_DEVICE",
    "PREMIUM_REQUIRED",
    "VOLUME_UNSUPPORTED",
    "CLIENT_ID_UNKNOWN",
    "CLIENT_ID_EMPTY",
    "CLIENT_ID_SHAPE",
    "CLIENT_ID_NOT_SAVED",
  ])(
    "recognises the shelf, turntable and volume error code %s",
    (code) => {
      const sent = { code, message: "Fixed copy.", retryable: false };

      expect(toIpcError(sent)).toEqual(sent);
    },
  );

  it.each([
    ["a string", "boom with C:\\secret\\path"],
    ["an Error", new Error("internal detail")],
    ["null", null],
    ["an object with the wrong shape", { code: 7, message: "x" }],
    ["an unknown code", { code: "SOMETHING_NEW", message: "x", retryable: false }],
  ])("replaces %s with a generic UNEXPECTED error", (_label, raw) => {
    const error = toIpcError(raw);

    expect(error.code).toBe("UNEXPECTED");
    expect(error.retryable).toBe(false);
    expect(error.message).toBe("Something went wrong.");
  });
});
