import { useEffect, useRef } from "react";

import { CloseKey } from "../../components/CloseKey";
import { ErrorText } from "../../components/ErrorText";
import { Panel } from "../../components/Panel";
import { PixelButton } from "../../components/PixelButton";
import { panelRects } from "../turntable/scene/layout";
import "../update/update.css";
import { LOG_OUT_TEXTS as TEXTS } from "./logOutTexts";
import "./settings.css";

/** What the page asks: what to do with the shelf, whether to delete it, or whether to try that again. */
export type LogOutPage = "choice" | "ask" | "failed";

export interface LogOutViewProps {
  page: LogOutPage;
  /** While the deletion runs the keys stay in place and do nothing. */
  deleting: boolean;
  /** Logs out and deletes nothing. */
  onKeep: () => void;
  /** Goes on to the question; it deletes nothing yet. */
  onDelete: () => void;
  /** The yes to the question, also after a failure. */
  onConfirm: () => void;
  /** Back from the question to the choice. */
  onCancel: () => void;
  /** Back to Settings, as Escape does. */
  onClose: () => void;
}

/**
 * The page of "Log out", over the device on the `settings` rect and in the place
 * of Settings, as the pages about updates are: one sentence and two keys, the
 * lit one being the one that loses nothing. Presentational. Nothing scrolls.
 * Focus lands on the heading of each page, never on a key, so Enter pressed
 * twice does not delete, and neither does a double click.
 */
export function LogOutView({ page, deleting, onKeep, onDelete, onConfirm, onCancel, onClose }: LogOutViewProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const asks = page !== "choice";
  useEffect(() => title.current?.focus(), [asks]);
  const key = (label: string, press: () => void, lit = false) => (
    <PixelButton
      className={lit ? "update__lit" : undefined}
      aria-disabled={deleting || undefined}
      // The page changes under the pointer, so the second click of a double one would answer what nobody has read.
      onClick={deleting ? undefined : (event) => event.detail <= 1 && press()}
    >
      {label}
    </PixelButton>
  );

  return (
    <Panel rect={panelRects.settings} className="settings update" role="region" aria-labelledby="log-out-heading">
      <h2 id="log-out-heading" ref={title} tabIndex={-1}>
        {asks ? TEXTS.askHeading : TEXTS.heading}
      </h2>
      <p role="status" className={page === "failed" ? "update__alert" : undefined}>
        {page === "failed" ? <ErrorText>{TEXTS.failed}</ErrorText> : asks ? TEXTS.ask : TEXTS.choice}
      </p>
      <div className="update__keys">
        {key(asks ? TEXTS.cancel : TEXTS.keep, asks ? onCancel : onKeep, true)}
        {asks ? key(page === "failed" ? TEXTS.tryAgain : TEXTS.confirm, onConfirm) : key(TEXTS.delete, onDelete)}
      </div>
      <CloseKey name={TEXTS.close} disabled={deleting} onClick={onClose} />
    </Panel>
  );
}
