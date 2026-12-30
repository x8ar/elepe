import { useEffect, useRef, type CSSProperties } from "react";

import { CloseKey } from "../../components/CloseKey";
import { ErrorText } from "../../components/ErrorText";
import { Panel } from "../../components/Panel";
import { PixelButton } from "../../components/PixelButton";
import { panelRects } from "../turntable/scene/layout";
import "../window/settings.css";
import "./update.css";
import type { UpdateKey, UpdatePage } from "./updatePage";
import { CLOSE_NAMES, KEYS } from "./updateTexts";

/** The inside of the bar, in art pixels: the panel's inner width less the bar's border and padding. */
const BAR_WIDTH = 168;

/** The id of the panel, so the key of the top bar can name what it controls. */
export const UPDATE_PANEL_ID = "update-panel";

export interface UpdateViewProps {
  page: UpdatePage;
  onKey: (key: UpdateKey) => void;
  /** Closes the page, as Escape does. */
  onClose: () => void;
}

/**
 * A page about updates, over the device on the `settings` rect, as the settings
 * panel is: the notice with its choices, the progress, the Updates page or the
 * news. Presentational: `pageFor` says what it holds. Nothing scrolls. Focus
 * lands on the heading when the page opens, and again when the key that had it
 * leaves with a change of the page.
 */
export function UpdateView({ page, onKey, onClose }: UpdateViewProps) {
  const { heading, version, body, alert, hint, items, progress, note, keys, close } = page;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) title.current?.focus();
  }, [page]);

  return (
    <Panel
      rect={panelRects.settings}
      id={UPDATE_PANEL_ID}
      className="settings update"
      role="region"
      aria-labelledby="update-heading"
    >
      <div className="update__head">
        <h2 id="update-heading" ref={title} tabIndex={-1}>
          {heading}
        </h2>
        <span>{version}</span>
      </div>
      {items && (
        <ul className="update__items">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {/* It is there, empty, before it says anything, so that a screen reader hears it. */}
      <p role="status" className={body ? (alert ? "update__alert" : undefined) : "sr-only"}>
        {alert && !hint && body ? <ErrorText>{body}</ErrorText> : body}
      </p>
      {progress !== undefined && (
        <div
          className="update__bar"
          role="progressbar"
          aria-label={heading}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress ?? undefined}
        >
          <div style={{ "--w": Math.round(((progress ?? 0) / 100) * BAR_WIDTH) } as CSSProperties} />
        </div>
      )}
      {note && <p>{note}</p>}
      {keys.length > 0 && (
        <div className="update__keys">
          {keys.map((key) => (
            <PixelButton key={key} className={key === "updateNow" ? "update__lit" : undefined} onClick={() => onKey(key)}>
              {KEYS[key]}
            </PixelButton>
          ))}
        </div>
      )}
      {close && <CloseKey name={items ? CLOSE_NAMES.news : CLOSE_NAMES.updates} onClick={onClose} />}
    </Panel>
  );
}
