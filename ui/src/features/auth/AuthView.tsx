import { useEffect, useRef, type CSSProperties } from "react";

import type { AuthViewState } from "./authState";
import "./auth.css";
import { PixelButton } from "../../components/PixelButton";
import { PANEL_INNER_HEIGHT } from "../history/historyPaging";

export interface AuthViewProps {
  state: AuthViewState;
  /** Starts the browser login (connect, or try again after a denial). */
  onLogin: () => void;
  /** Does again what failed. */
  onRetry: () => void;
  /** Cancels the login under way. */
  onCancel: () => void;
}

/** Every state that is a gate: all of them but `connected`, which the settings panel shows. */
export type GateState = Exclude<AuthViewState, { kind: "connected" }>;

export interface Panel {
  heading: string;
  /** Block text: it wraps, and its lines are counted by `wrapLines`, so it is a plain string. */
  body: string;
  /** `alert` interrupts assistive technology; `status` is announced politely. */
  role: "status" | "alert" | null;
  action?: { label: string; run: () => void };
}

/** Pure description of what each state shows. */
export function panelFor(state: GateState, props: AuthViewProps): Panel {
  switch (state.kind) {
    case "loading":
      return {
        heading: "Spotify",
        body: "Checking your Spotify session…",
        role: "status",
      };
    case "logged_out":
      return {
        heading: "Connect to Spotify",
        body: "Connect your account to see your shelf.",
        role: null,
        action: { label: "Connect to Spotify", run: props.onLogin },
      };
    case "ended":
      return {
        heading: "Connect again",
        body: "Spotify ends your login every six months. Your shelf is safe.",
        role: null,
        action: { label: "Connect to Spotify", run: props.onLogin },
      };
    case "unknown_client_id":
      return {
        heading: "Set up again",
        body: "Spotify no longer knows your Client ID. Your shelf is safe.",
        role: null,
        // Until the setup exists, the key asks Spotify again; no browser would help.
        action: { label: "Try again", run: props.onRetry },
      };
    case "connecting":
      return {
        heading: "Waiting for you",
        body: "Approve Elepé in your browser, then come back.",
        role: "status",
        action: { label: "Cancel", run: props.onCancel },
      };

    case "denied":
      return {
        heading: "Access not granted",
        body: "Spotify access was not granted, so nothing was changed. You can try again whenever you like.",
        role: "alert",
        action: { label: "Try again", run: props.onLogin },
      };
    case "missing_client_id":
      return {
        heading: "Spotify client ID needed",
        body: "Set ELEPE_SPOTIFY_CLIENT_ID to the client ID of your Spotify app, then restart Elepé. The README explains how to create the app.",
        role: null,
      };
    case "error":
      return {
        heading: "Spotify problem",
        body: state.message,
        role: "alert",
        action: state.retryable ? { label: "Try again", run: props.onRetry } : undefined,
      };
  }
}

/**
 * The Spotify session gate. Presentational: it renders a state and reports
 * intents through callbacks, and never talks to the backend itself. Every state
 * but `connected` is a gate: it takes the place of the shelf in the panel
 * (`data-gate`), with its heading, a block of text and at most one key. While
 * it waits for the browser, the key rests at the bottom of the panel. A
 * connected session draws nothing here: the account name and "Log out" live in
 * the settings panel only.
 */
export function AuthView(props: AuthViewProps) {
  const { state } = props;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousKind = useRef(state.kind);

  // The action that was just used usually disappears with the state change.
  // Moving focus to the new heading keeps keyboard and screen reader users in
  // place instead of dropping them at the top of the page.
  useEffect(() => {
    if (previousKind.current !== state.kind) {
      previousKind.current = state.kind;
      // Behind the settings panel the device is inert and takes no focus.
      if (!headingRef.current?.closest("[inert]")) headingRef.current?.focus();
    }
  }, [state.kind]);

  if (state.kind === "connected") return null;
  const panel = panelFor(state, props);
  return (
    <section
      className="auth"
      aria-labelledby="auth-heading"
      data-state={state.kind}
      data-gate="true"
      style={{ "--panel-h": PANEL_INNER_HEIGHT } as CSSProperties}
    >
      <h2 id="auth-heading" className="auth__heading" ref={headingRef} tabIndex={-1}>
        {panel.heading}
      </h2>
      <p className="auth__body" role={panel.role ?? undefined}>
        {panel.body}
      </p>
      {panel.action && (
        <PixelButton className="auth__action" onClick={panel.action.run}>
          {panel.action.label}
        </PixelButton>
      )}
    </section>
  );
}
