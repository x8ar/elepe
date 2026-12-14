import { useEffect, useRef } from "react";

import type { AuthViewState } from "./authState";
import "./auth.css";
import { PixelButton } from "../../components/PixelButton";

export interface AuthViewProps {
  state: AuthViewState;
  /** Starts the browser login (connect, or try again after a denial). */
  onLogin: () => void;
  onLogout: () => void;
  /** Asks the backend for the session state again (after a failure). */
  onRetry: () => void;
}

/** What the connected session block says under its heading (its height is the crate's `sessionRows`). */
export const CONNECTED_BODY = "Your shelf can now be loaded.";

export interface Panel {
  heading: string;
  /** Block text: it wraps, and its lines are counted by `wrapLines`, so it is a plain string. */
  body: string;
  /** `alert` interrupts assistive technology; `status` is announced politely. */
  role: "status" | "alert" | null;
  action?: { label: string; run: () => void };
}

/** Pure description of what each state shows. */
export function panelFor(state: AuthViewState, props: AuthViewProps): Panel {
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
        body: "Elepé needs your Spotify account to show your shelf.",
        role: null,
        action: { label: "Connect to Spotify", run: props.onLogin },
      };
    case "connecting":
      return {
        heading: "Waiting for your browser",
        body: "Approve Elepé in the Spotify page that just opened. This can take a few minutes.",
        role: "status",
      };
    case "connected":
      return {
        heading: "Connected to Spotify",
        body: CONNECTED_BODY,
        role: null,
        action: { label: "Log out", run: props.onLogout },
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
 * The Spotify session panel. Presentational: it renders a state and reports
 * intents through callbacks, and never talks to the backend itself. Every state
 * but `connected` is a gate: it takes the place of the shelf in the panel
 * (`data-gate`), with its heading, a block of text and at most one key.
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
      headingRef.current?.focus();
    }
  }, [state.kind]);

  const panel = panelFor(state, props);
  return (
    <section
      className="auth"
      aria-labelledby="auth-heading"
      data-state={state.kind}
      data-gate={state.kind === "connected" ? undefined : "true"}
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
