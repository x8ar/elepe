import { invoke } from "@tauri-apps/api/core";

import type { AlbumSidesView } from "./bindings/AlbumSidesView";
import type { AuthSnapshot } from "./bindings/AuthSnapshot";
import type { ShelfSnapshot } from "./bindings/ShelfSnapshot";
import { IpcFailure, toIpcError } from "./errors";

/**
 * Calls a backend command and normalises any rejection into an `IpcFailure`.
 * This is the only place the UI touches `invoke`; views never import it.
 */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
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

/** The shelf commands. */
export const shelfApi = {
  /** The cached shelf, without touching Spotify. */
  list: () => call<ShelfSnapshot>("shelf_list"),
  /** Refreshes the shelf from Spotify. */
  sync: () => call<ShelfSnapshot>("shelf_sync"),
  /** An album pressed onto sides. */
  sides: (albumId: string) => call<AlbumSidesView>("album_sides", { albumId }),
};
