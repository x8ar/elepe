import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

import type { AlbumSidesView } from "./bindings/AlbumSidesView";
import type { AuthSnapshot } from "./bindings/AuthSnapshot";
import type { HeardAlbumView } from "./bindings/HeardAlbumView";
import type { LoginAnswer } from "./bindings/LoginAnswer";
import type { PlayedTrack } from "./bindings/PlayedTrack";
import type { Preferences } from "./bindings/Preferences";
import type { ShelfSnapshot } from "./bindings/ShelfSnapshot";
import type { TurntableSnapshot } from "./bindings/TurntableSnapshot";
import type { UpdateAnswer } from "./bindings/UpdateAnswer";
import type { UpdateSnapshot } from "./bindings/UpdateSnapshot";
import type { VolumeView } from "./bindings/VolumeView";
import type { WindowSizes } from "./bindings/WindowSizes";
import { IpcFailure, toIpcError } from "./errors";

/**
 * Calls a backend command and normalises any rejection into an `IpcFailure`.
 * This is the only place the UI touches `invoke`; views never import it.
 */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (raw) {
    throw new IpcFailure(toIpcError(raw));
  }
}

/** The Spotify session commands. None of them ever returns a token. */
export const authApi = {
  status: () => call<AuthSnapshot>("auth_status"),
  /** Connects with the Client ID in force, or with `clientId` as entered. */
  login: (clientId?: string) =>
    call<LoginAnswer>("auth_login", clientId === undefined ? undefined : { clientId }),
  cancel: () => call<void>("auth_login_cancel"),
  logout: () => call<AuthSnapshot>("auth_logout"),
  /** Deletes the shelf, the history and their copies, and logs out. A failure leaves the session as it was. */
  deleteEverything: () => call<AuthSnapshot>("auth_delete_everything"),
};

/** The shelf commands. */
export const shelfApi = {
  /** The cached shelf, without touching Spotify. */
  list: () => call<ShelfSnapshot>("shelf_list"),
  /** Refreshes the shelf from Spotify. */
  sync: () => call<ShelfSnapshot>("shelf_sync"),
  /** An album pressed onto sides. */
  sides: (albumId: string) => call<AlbumSidesView>("album_sides", { albumId }),
};

/** The turntable commands. Every one answers with the turntable as it is afterwards. */
export const turntableApi = {
  state: () => call<TurntableSnapshot>("turntable_state"),
  /** Puts an album from the shelf on the platter. Starts nothing. */
  load: (albumId: string) => call<TurntableSnapshot>("turntable_load", { albumId }),
  /**
   * Lowers the needle where it was lifted, or at the cued track of the side on
   * the platter. Choosing where is `chooseSide` and `chooseTrack`.
   */
  dropNeedle: () => call<TurntableSnapshot>("turntable_drop_needle"),
  /** Puts a side on the platter, cued at its first track. Starts nothing. */
  chooseSide: (side: number) => call<TurntableSnapshot>("turntable_choose_side", { side }),
  /** Cues a track of the side on the platter. Starts nothing. */
  chooseTrack: (track: number) => call<TurntableSnapshot>("turntable_choose_track", { track }),
  liftNeedle: () => call<TurntableSnapshot>("turntable_lift_needle"),
  /** Turns the record to its next side after a runout. */
  flip: () => call<TurntableSnapshot>("turntable_flip"),
  /** Puts the record back in its sleeve. */
  eject: () => call<TurntableSnapshot>("turntable_eject"),
};

/** The volume of the active Spotify device. It is not a turntable action: nothing here skips. */
export const volumeApi = {
  /**
   * Reads the level. `focus` says the window just got it: the app then looks at
   * the player, at most once every few seconds, and answers `null` when there
   * is nothing new to show.
   */
  get: (focus?: boolean) => call<VolumeView | null>("volume_get", focus ? { focus } : undefined),
  /** Sets the level (0 to 100) and answers the level that was sent. */
  set: (percent: number) => call<VolumeView>("volume_set", { percent }),
};

/** The listening history commands. Read only: nothing here can start sound. */
export const historyApi = {
  /** The latest plays, newest first. */
  recent: (limit: number) => call<PlayedTrack[]>("history_recent", { limit }),
  /** The albums heard in full, newest first. */
  albums: () => call<HeardAlbumView[]>("history_albums"),
};

/** Elepé's own pages on GitHub. The backend holds the addresses: nothing here names one. */
export const elepePagesApi = {
  openTerms: () => call<void>("terms_of_use_open"),
  openPrivacy: () => call<void>("privacy_page_open"),
};

/** Spotify's pages. The backend holds the address: nothing here names one. */
export const spotifyPagesApi = {
  openDashboard: () => call<void>("spotify_dashboard_open"),
  /** The page of an album, by its Spotify ID. */
  openAlbum: (albumId: string) => call<void>("spotify_album_open", { albumId }),
};

/** The page of this version on GitHub. The backend holds the address: nothing here names one. */
export const releaseApi = {
  openNotes: () => call<void>("release_notes_open"),
};

/** The log of this copy. The backend chooses the folder: nothing here names a path. */
export const logApi = {
  openFolder: () => call<void>("log_folder_open"),
};

/** What the screen says about itself. Neither call takes anything. */
export const screenApi = {
  ready: () => call<void>("screen_ready"),
  failed: () => call<void>("screen_failed"),
};

/**
 * Updates. A choice names a version and nothing else: the backend holds the
 * address, the key and the file.
 */
export const updateApi = {
  state: () => call<UpdateSnapshot>("update_state"),
  /** Looks now and answers when the look has ended. */
  check: () => call<UpdateSnapshot>("update_check"),
  /** The yes to `version`. Answers as soon as the download has started. */
  start: (version: string) => call<UpdateAnswer>("update_start", { version }),
  notNow: (version: string) => call<UpdateSnapshot>("update_not_now", { version }),
  skip: (version: string) => call<UpdateSnapshot>("update_skip", { version }),
  /** The listener opened the news of this version. */
  newsSeen: () => call<UpdateSnapshot>("update_news_seen"),
};

/** The display preferences. The backend owns the file and applies always-on-top itself. */
export const preferencesApi = {
  get: () => call<Preferences>("preferences_get"),
  /** Saves all four choices and answers what was stored. */
  set: (preferences: Preferences) => call<Preferences>("preferences_set", { preferences }),
};

/**
 * The window controls the top bar needs. The window is looked up when a control
 * is used, not when this module loads, so importing the client needs no window.
 */
export const windowApi = {
  minimize: () => getCurrentWindow().minimize(),
  close: () => getCurrentWindow().close(),
  /**
   * The window sizes the display offers, largest first. A read of an app
   * command: the webview still has no permission to resize the window itself.
   */
  sizes: () => call<WindowSizes>("window_sizes"),
};
