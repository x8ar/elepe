import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { logApi as defaultLogApi, releaseApi, windowApi as defaultWindowApi } from "../../ipc/client";
import type { WindowSizes } from "../../ipc/bindings/WindowSizes";
import type { AuthStore } from "../auth/authStore";
import { clientIdRow, type ClientIdRow, type SetupStore } from "../auth/setupStore";
import { SETTINGS_LINE } from "../auth/setupTexts";
import { keyFor, useKeyWord } from "../update/updateKey";
import { pageFor, type UpdateKey, type UpdatePageName } from "../update/updatePage";
import type { UpdateStore } from "../update/updateStore";
import { HEADINGS } from "../update/updateTexts";
import { UPDATE_PANEL_ID, UpdateView } from "../update/UpdateView";
import type { PreferencesStore } from "../preferences/preferencesStore";
import { isEscapePress } from "./escape";
import { LogOutView, type LogOutPage } from "./LogOutView";
import { SettingsView, SETTINGS_PANEL_ID } from "./SettingsView";
import { useTextMetrics } from "./TextMetricsContext";
import { TopBarView } from "./TopBarView";
import { nextWindowScale } from "./windowSize";

/** The window controls the top bar calls. */
export interface WindowControls {
  minimize(): Promise<void>;
  close(): Promise<void>;
  /** The window sizes the display offers, largest first. */
  sizes(): Promise<WindowSizes>;
}

/** The log calls Settings makes. */
export interface LogControls {
  /** Shows the log folder in the file manager. */
  openFolder(): Promise<void>;
}

export interface TopBarContainerProps {
  /** The display preferences; the pin is `alwaysOnTop`. */
  preferences: PreferencesStore;
  /** The one session store of the app, shared with the shelf's gate. */
  auth: AuthStore;
  /** The set up over that store: the Client ID row opens its box. */
  setup: Pick<SetupStore, "openChange">;
  /** Whether a record is on the platter, with the session screen behind it. */
  recordOn: boolean;
  /** The Client ID row closed the panel for the session screen, which takes focus. */
  onShowSession: () => void;
  /**
   * Whether the settings panel is open. `App` owns it, so it can make the
   * device content behind the panel `inert` while it is.
   */
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  /** Where updates stand: the key left of the gear, the Updates row and the pages. */
  updates: UpdateStore;
  /**
   * The pages about updates that are open, the one on show last; the ones under
   * it are where Close goes back to. `App` owns them, as it does `settingsOpen`.
   */
  updatePages: readonly UpdatePageName[];
  onUpdatePagesChange: (pages: readonly UpdatePageName[]) => void;
  /** A deletion of everything ended, also with a failure that may have deleted a part: what was read is out of date. */
  onDeletionEnd?: () => void;
  /** Replaces the real window controls; tests pass fakes. */
  windowApi?: WindowControls;
  /** Replaces the real log calls; tests pass fakes. */
  logApi?: LogControls;
}

/**
 * Connects the top bar to the window and the preferences store, and the
 * settings panel to the preferences and the session. The open state of the
 * panel is `App`'s (it is also what makes the device inert): Escape and the
 * panel's Close key close it and put focus back on the settings button. While
 * the panel is open Escape is its own: nothing under it hears the key.
 *
 * "Log out" opens a page in the place of Settings, and logs nobody out by
 * itself. Keeping the shelf logs out; deleting everything asks first. Both
 * close the panel without moving focus, so the gate that appears takes it.
 * Close and Escape go back to Settings, on the Log out row. While the deletion
 * runs nothing closes the page. A session that ends by itself closes it, and
 * deletes nothing.
 *
 * The Window size key shows the multiple the window has (`useTextMetrics().scale`,
 * which is `innerWidth / 200`), never the stored choice, because a smaller
 * monitor can force less than was chosen. The sizes on offer come from the
 * backend (the one source of truth) and are asked for when the panel opens,
 * when the art scale changes while it is open and after each choice. A press
 * sends the next one through the preferences; when they cannot be read, or
 * there is nothing to choose, the key is `aria-disabled`.
 *
 * The "Spotify Client ID" row changes nothing by itself. While connected, or
 * with a record on, the panel stays and a line says what to do first. Otherwise
 * the panel closes on the session screen: on the connection under way, or on the
 * box to change the ID. It never plays, logs out or opens a browser.
 *
 * A page about updates takes the place of Settings while it shows, and Settings
 * is back when it closes, if it was opened from there. Its Close and Escape go
 * back a page, and focus to what opened it, or to the gear when that key is
 * gone. While the update installs nothing closes it.
 *
 * "Open log folder" says nothing when it works. A failure shows a line until
 * the next press or until the panel closes. The Client ID row uses the same
 * line, so each of the two takes what the other said.
 *
 * "Full notes on GitHub" shows the page of this version in the browser. It says
 * something only when the browser did not open, until the next press or until
 * the page closes.
 */
export function TopBarContainer({
  preferences,
  auth,
  setup,
  recordOn,
  onShowSession,
  settingsOpen,
  onSettingsOpenChange,
  updates,
  updatePages,
  onUpdatePagesChange,
  onDeletionEnd,
  windowApi = defaultWindowApi,
  logApi = defaultLogApi,
}: TopBarContainerProps) {
  const { alwaysOnTop: pinned, accessibleFont, crt } = useSyncExternalStore(
    preferences.subscribe,
    preferences.getState,
  );
  const session = useSyncExternalStore(auth.subscribe, auth.getState);
  const { scale } = useTextMetrics();
  const settingsButton = useRef<HTMLButtonElement>(null);
  const [multiples, setMultiples] = useState<readonly number[]>([]);
  const [choices, setChoices] = useState(0);
  const [logFolderFailed, setLogFolderFailed] = useState(false);
  /** Counts the presses of the log key and the closings, so only the latest press can report. */
  const logAttempt = useRef(0);
  /** What the Client ID row was pressed about, when it could only say why not. */
  const [refused, setRefused] = useState<ClientIdRow | null>(null);
  const row = clientIdRow(session.kind, recordOn);

  const update = useSyncExternalStore(updates.subscribe, updates.getState);
  const pageName = update && updatePages.at(-1);
  const [notesFailed, setNotesFailed] = useState(false);
  /** Counts the presses of the notes key and the pages opened, so only the latest press can report. */
  const notesAttempt = useRef(0);
  const page = update && pageName ? pageFor(pageName, update, notesFailed) : null;
  const keyKind = keyFor(update);
  const word = useKeyWord(keyKind, page !== null);
  const updateButton = useRef<HTMLButtonElement>(null);
  const updatesRow = useRef<HTMLButtonElement>(null);
  /** Where focus goes once the last page has closed. */
  const focusAfter = useRef<"opener" | "gear" | null>(null);
  const openPage = (name: UpdatePageName) => {
    notesAttempt.current += 1;
    setNotesFailed(false);
    onUpdatePagesChange([...updatePages, name]);
    if (name === "news") void updates.newsSeen();
  };
  const closePage = (focus: "opener" | "gear" = "opener") => {
    focusAfter.current = focus;
    onUpdatePagesChange(updatePages.slice(0, -1));
  };
  useEffect(() => {
    if (updatePages.length > 0 || focusAfter.current === null) return;
    const key = focusAfter.current === "opener" ? updateButton.current : null;
    focusAfter.current = null;
    (updatesRow.current ?? key ?? settingsButton.current)?.focus();
  }, [updatePages]);
  const onPageKey: Record<UpdateKey, () => void> = {
    updateNow: () => void updates.start(),
    // The key of the bar goes with the offer, so focus does not go back to it.
    notNow: () => {
      closePage("gear");
      void updates.notNow();
    },
    skip: () => {
      closePage("gear");
      void updates.skip();
    },
    look: () => void updates.look(),
    news: () => openPage("news"),
    notes: () => {
      const attempt = ++notesAttempt.current;
      setNotesFailed(false);
      void releaseApi.openNotes().catch(() => {
        if (attempt === notesAttempt.current) setNotesFailed(true);
      });
    },
  };

  const [logOut, setLogOut] = useState<LogOutPage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const logOutRow = useRef<HTMLButtonElement>(null);
  /** Whether the page has just gone back to Settings, and focus with it. */
  const backFromLogOut = useRef(false);
  const closeLogOut = () => {
    backFromLogOut.current = true;
    setLogOut(null);
  };
  useEffect(() => {
    if (logOut !== null || !backFromLogOut.current) return;
    backFromLogOut.current = false;
    logOutRow.current?.focus();
  }, [logOut]);
  // A failed deletion is told, and can be tried again, also when the session has ended meanwhile.
  const sessionNeeded = logOut !== "failed" && session.kind !== "connected";
  if (logOut !== null && !deleting && (!settingsOpen || sessionNeeded)) setLogOut(null);
  const deleteEverything = async () => {
    setDeleting(true);
    const deleted = await auth.deleteEverything();
    setDeleting(false);
    onDeletionEnd?.();
    if (deleted) onSettingsOpenChange(false);
    else setLogOut("failed");
  };
  const canClosePage = (page?.close ?? true) && !deleting;

  useEffect(() => {
    if (!settingsOpen) return;
    let current = true;
    windowApi
      .sizes()
      // An answer that is not a list (a backend that does not know the command) offers nothing.
      .then((sizes) => current && setMultiples(Array.isArray(sizes.multiples) ? sizes.multiples : []))
      // The window has nothing to report to the listener: the key is just disabled.
      .catch(() => current && setMultiples([]));
    return () => {
      current = false;
    };
  }, [settingsOpen, scale, choices, windowApi]);

  // Closing the panel, however it closes, forgets both lines, a failure still on its way included.
  useEffect(() => {
    if (!settingsOpen) return;
    return () => {
      logAttempt.current += 1;
      setLogFolderFailed(false);
      setRefused(null);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen && updatePages.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Settings is the top layer: on `window`, in the capture phase, this runs before every other Escape
      // listener and stops the event there. A repeat is swallowed too, though it closes nothing.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!isEscapePress(event)) return;
      if (updatePages.length > 0) {
        if (!canClosePage) return;
        focusAfter.current = "opener";
        onUpdatePagesChange(updatePages.slice(0, -1));
        return;
      }
      if (logOut !== null) {
        if (!deleting) closeLogOut();
        return;
      }
      onSettingsOpenChange(false);
      settingsButton.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [settingsOpen, onSettingsOpenChange, updatePages, onUpdatePagesChange, canClosePage, logOut, deleting]);

  // A line that no longer applies goes, and does not come back by itself.
  if (refused !== null && refused !== row) setRefused(null);

  const logOutShown = settingsOpen && page === null ? logOut : null;
  const settingsShown = settingsOpen && page === null && logOutShown === null;

  // A control the window refuses has nothing to report to the user: the window
  // is simply still there.
  const ignoreFailure = () => undefined;

  return (
    <>
      <TopBarView
        pinned={pinned}
        settingsOpen={settingsShown}
        settingsControls={settingsShown ? SETTINGS_PANEL_ID : undefined}
        settingsButtonRef={settingsButton}
        onToggleSettings={() => {
          if (!canClosePage) return;
          // Settings opens on its heading, whatever page was left before.
          focusAfter.current = null;
          setLogOut(null);
          onUpdatePagesChange([]);
          onSettingsOpenChange(!settingsShown);
        }}
        updateButtonRef={updateButton}
        update={
          keyKind
            ? {
                kind: keyKind,
                open: page !== null,
                controls: page ? UPDATE_PANEL_ID : undefined,
                word: word !== null,
                onPress: () => {
                  if (!canClosePage) return;
                  onSettingsOpenChange(false);
                  if (page) {
                    focusAfter.current = "opener";
                    onUpdatePagesChange([]);
                  } else openPage(keyKind === "news" ? "news" : "notice");
                },
              }
            : undefined
        }
        onTogglePin={() => void preferences.update({ alwaysOnTop: !pinned })}
        onMinimize={() => void windowApi.minimize().catch(ignoreFailure)}
        onClose={() => void windowApi.close().catch(ignoreFailure)}
      />
      {settingsShown && (
        <SettingsView
          accessibleFont={accessibleFont}
          crt={crt}
          windowScale={scale}
          windowSizeCanChange={multiples.length > 1 && multiples.includes(scale)}
          session={session.kind === "connected" ? { account: session.account } : null}
          onToggleAccessibleFont={() => void preferences.update({ accessibleFont: !accessibleFont })}
          onToggleCrt={() => void preferences.update({ crt: !crt })}
          onCycleWindowSize={() => {
            const change = nextWindowScale(multiples, scale);
            if (change) void preferences.update(change).then(() => setChoices((n) => n + 1));
          }}
          onLogOut={() => setLogOut("choice")}
          logOutRowRef={logOutRow}
          onClientId={() => {
            if (row === "connected" || row === "record") {
              logAttempt.current += 1;
              setLogFolderFailed(false);
              return setRefused(row);
            }
            onSettingsOpenChange(false);
            if (row === "change") setup.openChange();
            onShowSession();
          }}
          clientIdLine={refused === "connected" || refused === "record" ? SETTINGS_LINE[refused] : null}
          updates={update}
          onUpdates={() => update && openPage("updates")}
          updatesRowRef={updatesRow}
          logFolderFailed={logFolderFailed}
          onOpenLogFolder={() => {
            const attempt = ++logAttempt.current;
            setLogFolderFailed(false);
            setRefused(null);
            void logApi.openFolder().catch(() => {
              if (attempt === logAttempt.current) setLogFolderFailed(true);
            });
          }}
          onClose={() => {
            onSettingsOpenChange(false);
            settingsButton.current?.focus();
          }}
        />
      )}
      {logOutShown && (
        <LogOutView
          page={logOutShown}
          deleting={deleting}
          onKeep={() => {
            onSettingsOpenChange(false);
            void auth.logout();
          }}
          onDelete={() => setLogOut("ask")}
          onConfirm={() => void deleteEverything()}
          onCancel={() => setLogOut("choice")}
          onClose={closeLogOut}
        />
      )}
      {page && pageName && (
        <UpdateView key={pageName} page={page} onKey={(key) => onPageKey[key]()} onClose={() => closePage()} />
      )}
      <p role="status" className="sr-only">
        {word && (word === "news" ? HEADINGS.news : HEADINGS.offer)}
      </p>
    </>
  );
}
