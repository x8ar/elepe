import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type { AuthSnapshot } from "./bindings/AuthSnapshot";

/** Event the backend emits after a login or logout. */
export const AUTH_CHANGED_EVENT = "auth://changed";

/**
 * Calls `handler` whenever the Spotify session changes. Resolves to the
 * function that stops listening.
 */
export function onAuthChanged(handler: (snapshot: AuthSnapshot) => void): Promise<UnlistenFn> {
  return listen<AuthSnapshot>(AUTH_CHANGED_EVENT, (event) => handler(event.payload));
}
