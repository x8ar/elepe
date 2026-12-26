import type { ErrorCode } from "./bindings/ErrorCode";
import type { IpcError } from "./bindings/IpcError";

/** A rejected command, carrying the typed error the backend sent. */
export class IpcFailure extends Error {
  readonly error: IpcError;

  constructor(error: IpcError) {
    super(error.message);
    this.name = "IpcFailure";
    this.error = error;
  }
}

/** Every code the backend can send. The record type makes a new code a compile error here. */
const KNOWN_CODES: Record<ErrorCode, true> = {
  MISSING_CLIENT_ID: true,
  INVALID_CONFIG: true,
  CLIENT_ID_UNKNOWN: true,
  CLIENT_ID_EMPTY: true,
  CLIENT_ID_SHAPE: true,
  CLIENT_ID_NOT_SAVED: true,
  LOGIN_IN_PROGRESS: true,
  LOGIN_PORT_UNAVAILABLE: true,
  BROWSER_UNAVAILABLE: true,
  LOGIN_TIMEOUT: true,
  LOGIN_REJECTED: true,
  LOGIN_DENIED: true,
  SPOTIFY_REJECTED: true,
  LOGGED_OUT: true,
  NETWORK: true,
  CREDENTIAL_STORE: true,
  RATE_LIMITED: true,
  QUOTA_EXCEEDED: true,
  NOT_FOUND: true,
  STORAGE: true,
  NOT_ALLOWED: true,
  NOTHING_TO_PLAY: true,
  UNKNOWN_TARGET: true,
  TURNTABLE_STOPPED: true,
  NO_DEVICE: true,
  PREMIUM_REQUIRED: true,
  VOLUME_UNSUPPORTED: true,
  UNEXPECTED: true,
};

/** The same codes as a list, for what has to be checked against each of them. */
export const ERROR_CODES = Object.keys(KNOWN_CODES) as ErrorCode[];

const FALLBACK: IpcError = {
  code: "UNEXPECTED",
  message: "Something went wrong.",
  retryable: false,
};

function isIpcError(raw: unknown): raw is IpcError {
  if (typeof raw !== "object" || raw === null) return false;
  const { code, message, retryable } = raw as Record<string, unknown>;
  return (
    typeof code === "string" &&
    Object.hasOwn(KNOWN_CODES, code) &&
    typeof message === "string" &&
    typeof retryable === "boolean"
  );
}

/**
 * Normalises anything a rejected `invoke` can throw into an `IpcError`.
 * Unrecognised values collapse to a generic error so that stray text, such
 * as a path or an internal message, is never shown.
 */
export function toIpcError(raw: unknown): IpcError {
  if (raw instanceof IpcFailure) return raw.error;
  return isIpcError(raw) ? raw : FALLBACK;
}
