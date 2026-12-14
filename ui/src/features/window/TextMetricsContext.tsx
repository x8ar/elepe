import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";

import type { PreferencesStore } from "../preferences/preferencesStore";
import { artScale } from "./artScale";
import { textMetrics, type Face, type TextMetrics } from "./textMetrics";

/** The art scale and face the text is set at, and the metrics that follow from them. */
export interface TextMetricsValue {
  scale: number;
  face: Face;
  metrics: TextMetrics;
}

/** The value for one scale and face (tests inject one with a provider). */
export function textMetricsValue(scale: number, face: Face): TextMetricsValue {
  return { scale, face, metrics: textMetrics(scale, face) };
}

/** What a view gets when nothing provides metrics: the usual 3x, pixel face. */
export const DEFAULT_TEXT_METRICS = textMetricsValue(3, "pixel");

/**
 * The text metrics the views lay out with. `App` provides them from the art
 * scale and the font preference, so views stay presentational and a test can
 * inject a fixed value.
 */
export const TextMetricsContext = createContext<TextMetricsValue>(DEFAULT_TEXT_METRICS);

export function useTextMetrics(): TextMetricsValue {
  return useContext(TextMetricsContext);
}

const subscribeToResize = (listener: () => void) => {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
};

/** Provides the metrics of the window's art scale and the saved font choice, following both. */
export function TextMetricsProvider({
  preferences,
  children,
}: {
  preferences: PreferencesStore;
  children: ReactNode;
}) {
  const scale = useSyncExternalStore(subscribeToResize, () => artScale(window.innerWidth));
  const accessible = useSyncExternalStore(
    preferences.subscribe,
    () => preferences.getState().accessibleFont,
  );
  const face: Face = accessible ? "accessible" : "pixel";
  const value = useMemo(() => textMetricsValue(scale, face), [scale, face]);
  return <TextMetricsContext.Provider value={value}>{children}</TextMetricsContext.Provider>;
}
