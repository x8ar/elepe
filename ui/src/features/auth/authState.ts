import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { ErrorCode } from "../../ipc/bindings/ErrorCode";
import type { IpcError } from "../../ipc/bindings/IpcError";
import type { LoginMoment } from "../../ipc/bindings/LoginMoment";

/** Every state the auth area can be in. Rust is the source of truth. */
export type AuthViewState =
  | { kind: "loading" }
  | { kind: "logged_out" }
  /** Spotify rejected the login that was in use. */
  | { kind: "ended" }
  /** Spotify no longer knows the saved Client ID. */
  | { kind: "unknown_client_id" }
  /** A connection under way, at the step last heard of: none yet right after the press. */
  | { kind: "connecting"; step?: LoginMoment }
  /** `account` is the signed-in account's name, or null when it could not be read. */
  | { kind: "connected"; account: string | null }
  | { kind: "missing_client_id" }
  /** `logout` says that what failed is a log out, so the session is still there. */
  | { kind: "error"; code: ErrorCode; message: string; retryable: boolean; logout?: true };

/** Maps what the backend reports to a UI state. */
export function stateFromSnapshot(snapshot: AuthSnapshot): AuthViewState {
  switch (snapshot.state) {
    case "logged_in":
      return { kind: "connected", account: snapshot.account };
    case "logged_out":
      return { kind: snapshot.ended ? "ended" : "logged_out" };
    case "client_id_unknown":
      return { kind: "unknown_client_id" };
    case "missing_client_id":
      return { kind: "missing_client_id" };
  }
}

/** Whether the session is connected, or undefined while that is not known. */
export function isConnected(state: AuthViewState): boolean | undefined {
  if (state.kind === "loading" || state.kind === "error") return undefined;
  return state.kind === "connected";
}

/** How the connection was lost. */
export type LostSession = "ended" | "logged_out" | "unknown_client_id";

/** How the connection is lost, or null while it is not, or while that is not known. */
export function lostSession({ kind }: AuthViewState): LostSession | null {
  return kind === "ended" || kind === "logged_out" || kind === "unknown_client_id" ? kind : null;
}

/** Maps a failed command to a UI state. */
export function stateFromFailure(error: IpcError): AuthViewState {
  switch (error.code) {
    case "MISSING_CLIENT_ID":
      return { kind: "missing_client_id" };
    case "CLIENT_ID_UNKNOWN":
      return { kind: "unknown_client_id" };
    default:
      return { kind: "error", code: error.code, message: error.message, retryable: error.retryable };
  }
}
