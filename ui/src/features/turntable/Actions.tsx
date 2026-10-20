import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Where the turntable's action buttons go: the strip under the platter, not
 * the display. The phase views render their text and their buttons together
 * and in order; the buttons go through this slot so the text stays in the
 * display and the buttons land on the device.
 */
export const ActionsSlot = createContext<HTMLElement | null>(null);

/** Renders its children in the actions strip (nothing until the strip exists). */
export function Actions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlot);
  return slot ? createPortal(children, slot) : null;
}
