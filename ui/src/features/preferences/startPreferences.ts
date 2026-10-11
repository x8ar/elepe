import type { Preferences } from "../../ipc/bindings/Preferences";
import {
  createPreferencesStore,
  type PreferencesApi,
  type PreferencesStore,
} from "./preferencesStore";

/**
 * Mirrors the choices onto the root element, where the style sheets read them:
 * `data-font` is `pixel` or `accessible`, `data-crt` is `on` or `off`.
 */
export function applyToRoot(root: HTMLElement, preferences: Preferences): void {
  root.setAttribute("data-font", preferences.accessibleFont ? "accessible" : "pixel");
  root.setAttribute("data-crt", preferences.crt ? "on" : "off");
}

/**
 * Loads the saved preferences and puts them on `root` before anything is
 * rendered, so the first frame already has the right font and effect. Later
 * changes reach the root as they are made.
 */
export async function startPreferences(
  api: PreferencesApi,
  root: HTMLElement,
): Promise<PreferencesStore> {
  const store = createPreferencesStore(api);
  await store.load();
  applyToRoot(root, store.getState());
  store.subscribe(() => applyToRoot(root, store.getState()));
  return store;
}
