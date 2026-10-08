import { invoke } from "@tauri-apps/api/core";

import type { AuthSnapshot } from "./bindings/AuthSnapshot";
import { IpcFailure, toIpcError } from "./errors";

/**
 * Calls a backend command and normalises any rejection into an `IpcFailure`.
 * This is the only place the UI touches `invoke`; views never import it.
 */
async function call<T>(command: string): Promise<T> {
  try {
    return await invoke<T>(command);
  } catch (raw) {
    throw new IpcFailure(toIpcError(raw));
  }
}

/** The Spotify session commands. None of them ever returns a token. */
export const authApi = {
  status: () => call<AuthSnapshot>("auth_status"),
  login: () => call<AuthSnapshot>("auth_login"),
  logout: () => call<AuthSnapshot>("auth_logout"),
};
