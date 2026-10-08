import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type { AuthSnapshot } from "./bindings/AuthSnapshot";
import type { TurntableSnapshot } from "./bindings/TurntableSnapshot";

/** Event the backend emits after a login or logout. */
export const AUTH_CHANGED_EVENT = "auth://changed";

/**
 * Calls `handler` whenever the Spotify session changes. Resolves to the
 * function that stops listening.
 */
export function onAuthChanged(handler: (snapshot: AuthSnapshot) => void): Promise<UnlistenFn> {
  return listen<AuthSnapshot>(AUTH_CHANGED_EVENT, (event) => handler(event.payload));
}

/** Event the backend emits after every turntable command and poll. */
export const TURNTABLE_STATE_EVENT = "turntable://state";

/**
 * Calls `handler` with the turntable as it is, whenever it changes. Resolves
 * to the function that stops listening.
 */
export function onTurntableState(
  handler: (snapshot: TurntableSnapshot) => void,
): Promise<UnlistenFn> {
  return listen<TurntableSnapshot>(TURNTABLE_STATE_EVENT, (event) => handler(event.payload));
}
