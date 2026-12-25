import type { AuthSnapshot } from "../../ipc/bindings/AuthSnapshot";
import type { IpcError } from "../../ipc/bindings/IpcError";

/** Every state the auth area can be in. Rust is the source of truth. */
export type AuthViewState =
  | { kind: "loading" }
  | { kind: "logged_out" }
  | { kind: "connecting" }
  /** `account` is the signed-in account's name, or null when it could not be read. */
  | { kind: "connected"; account: string | null }
  | { kind: "denied" }
  | { kind: "missing_client_id" }
  | { kind: "error"; message: string; retryable: boolean };

/** Maps what the backend reports to a UI state. */
export function stateFromSnapshot(snapshot: AuthSnapshot): AuthViewState {
  switch (snapshot.state) {
    case "logged_in":
      return { kind: "connected", account: snapshot.account };
    // An unknown client ID gets its own screen when its words arrive.
    case "logged_out":
    case "client_id_unknown":
      return { kind: "logged_out" };
    case "missing_client_id":
      return { kind: "missing_client_id" };
  }
}

/** Whether the session is connected, or undefined while that is not known. */
export function isConnected(state: AuthViewState): boolean | undefined {
  if (state.kind === "loading" || state.kind === "error") return undefined;
  return state.kind === "connected";
}

/** Maps a failed command to a UI state. */
export function stateFromFailure(error: IpcError): AuthViewState {
  switch (error.code) {
    case "LOGIN_DENIED":
      return { kind: "denied" };
    case "MISSING_CLIENT_ID":
      return { kind: "missing_client_id" };
    default:
      return { kind: "error", message: error.message, retryable: error.retryable };
  }
}
