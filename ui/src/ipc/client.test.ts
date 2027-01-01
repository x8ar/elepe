import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";

import { sides, snapshot } from "../features/turntable/testFixtures";
import {
  authApi,
  elepePagesApi,
  historyApi,
  logApi,
  preferencesApi,
  releaseApi,
  screenApi,
  shelfApi,
  spotifyPagesApi,
  turntableApi,
  updateApi,
  volumeApi,
  windowApi,
} from "./client";
import { IpcFailure } from "./errors";

interface Sent {
  command: string;
  payload: unknown;
}

function backend(answer: () => unknown = () => snapshot({ phase: "cued" })) {
  const sent: Sent[] = [];
  mockIPC((command, payload) => {
    sent.push({ command, payload });
    return answer();
  });
  return sent;
}

afterEach(() => clearMocks());

describe("authApi", () => {
  it("cancels the login under way without arguments", async () => {
    const sent = backend(() => null);

    await authApi.cancel();

    expect(sent).toEqual([{ command: "auth_login_cancel", payload: {} }]);
  });

  it("logs in with the Client ID in force, or with the one entered, as typed", async () => {
    const sent = backend(() => null);

    await authApi.login();
    await authApi.login("  as typed ");

    expect(sent).toEqual([
      { command: "auth_login", payload: {} },
      { command: "auth_login", payload: { clientId: "  as typed " } },
    ]);
  });
});

describe("screenApi", () => {
  it("says ready and failed without arguments", async () => {
    const sent = backend(() => null);

    await screenApi.ready();
    await screenApi.failed();

    expect(sent).toEqual([
      { command: "screen_ready", payload: {} },
      { command: "screen_failed", payload: {} },
    ]);
  });
});

describe("updateApi", () => {
  it("asks for the state and for a look, and tells that the news were seen, without arguments", async () => {
    const sent = backend(() => null);

    await updateApi.state();
    await updateApi.check();
    await updateApi.newsSeen();

    expect(sent).toEqual([
      { command: "update_state", payload: {} },
      { command: "update_check", payload: {} },
      { command: "update_news_seen", payload: {} },
    ]);
  });

  it("sends a choice with its version and nothing else", async () => {
    const sent = backend(() => null);

    await updateApi.start("1.2.0");
    await updateApi.notNow("1.2.0");
    await updateApi.skip("1.2.0");

    expect(sent).toEqual([
      { command: "update_start", payload: { version: "1.2.0" } },
      { command: "update_not_now", payload: { version: "1.2.0" } },
      { command: "update_skip", payload: { version: "1.2.0" } },
    ]);
  });
});

describe("shelfApi", () => {
  it("asks for the sides of an album by id and returns the cover as sent", async () => {
    const sent = backend(() => sides);

    const result = await shelfApi.sides("a1");

    expect(sent).toEqual([{ command: "album_sides", payload: { albumId: "a1" } }]);
    expect(result.image_url).toBe("https://i.scdn.co/image/a1");
  });

  it("keeps an album without a cover as null", async () => {
    backend(() => ({ ...sides, image_url: null }));

    expect((await shelfApi.sides("a1")).image_url).toBeNull();
  });
});

describe("turntableApi", () => {
  it("reads the turntable", async () => {
    const sent = backend();

    const result = await turntableApi.state();

    expect(result.phase).toBe("cued");
    expect(sent).toEqual([{ command: "turntable_state", payload: {} }]);
  });

  it("puts a record on the platter by album id", async () => {
    const sent = backend();

    await turntableApi.load("a1");

    expect(sent).toEqual([{ command: "turntable_load", payload: { albumId: "a1" } }]);
  });

  it("chooses a side by index", async () => {
    const sent = backend();

    await turntableApi.chooseSide(2);

    expect(sent).toEqual([{ command: "turntable_choose_side", payload: { side: 2 } }]);
  });

  it("chooses a track by index, and index 0 is a real choice", async () => {
    const sent = backend();

    await turntableApi.chooseTrack(0);
    await turntableApi.chooseTrack(3);

    expect(sent).toEqual([
      { command: "turntable_choose_track", payload: { track: 0 } },
      { command: "turntable_choose_track", payload: { track: 3 } },
    ]);
  });

  it.each([
    ["dropNeedle", "turntable_drop_needle"],
    ["liftNeedle", "turntable_lift_needle"],
    ["flip", "turntable_flip"],
    ["eject", "turntable_eject"],
  ] as const)("%s sends %s without arguments", async (method, command) => {
    const sent = backend();

    await turntableApi[method]();

    expect(sent).toEqual([{ command, payload: {} }]);
  });

  it("turns a rejected command into a typed failure", async () => {
    backend(() =>
      Promise.reject({
        code: "NOT_ALLOWED",
        message: "The turntable cannot do that right now.",
        retryable: false,
      }),
    );

    const failure = await turntableApi.flip().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
    expect((failure as IpcFailure).error.code).toBe("NOT_ALLOWED");
  });
});

describe("historyApi", () => {
  const play = { title: "Song", artists: ["Band"], played_at: "2023-11-14T22:13:20.000Z" };
  const heard = {
    album_id: "lp",
    title: "Record",
    artists: ["Band"],
    completed_at: "2023-11-14T22:13:20.000Z",
  };

  it("asks for the latest plays with the limit and returns them as sent", async () => {
    const sent = backend(() => [play]);

    const result = await historyApi.recent(25);

    expect(result).toEqual([play]);
    expect(sent).toEqual([{ command: "history_recent", payload: { limit: 25 } }]);
  });

  it("asks for the albums heard in full without arguments, and an unnamed one stays unnamed", async () => {
    const unnamed = { ...heard, album_id: "gone", title: null, artists: [] };
    const sent = backend(() => [heard, unnamed]);

    const result = await historyApi.albums();

    expect(result).toEqual([heard, unnamed]);
    expect(result[1]?.title).toBeNull();
    expect(sent).toEqual([{ command: "history_albums", payload: {} }]);
  });

  it("turns a rejected command into a typed failure", async () => {
    backend(() =>
      Promise.reject({
        code: "STORAGE",
        message: "The saved data could not be read or written.",
        retryable: false,
      }),
    );

    const failure = await historyApi.recent(10).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
    expect((failure as IpcFailure).error.code).toBe("STORAGE");
  });
});

describe("preferencesApi", () => {
  const chosen = { alwaysOnTop: true, accessibleFont: false, crt: true, windowScale: null };

  it("reads the preferences without arguments", async () => {
    const sent = backend(() => chosen);

    const result = await preferencesApi.get();

    expect(result).toEqual(chosen);
    expect(sent).toEqual([{ command: "preferences_get", payload: {} }]);
  });

  it("sends the whole preferences under the name the command expects", async () => {
    const sent = backend(() => ({ ...chosen, crt: false }));

    const result = await preferencesApi.set({ ...chosen, crt: false });

    expect(result).toEqual({ ...chosen, crt: false });
    expect(sent).toEqual([
      { command: "preferences_set", payload: { preferences: { ...chosen, crt: false } } },
    ]);
  });

  it("preferences set sends the window size with the other choices", async () => {
    const sent = backend(() => ({ ...chosen, windowScale: 3 }));

    const result = await preferencesApi.set({ ...chosen, windowScale: 3 });

    expect(result.windowScale).toBe(3);
    expect(sent).toEqual([
      { command: "preferences_set", payload: { preferences: { ...chosen, windowScale: 3 } } },
    ]);
  });

  it("turns a rejected command into a typed failure", async () => {
    backend(() =>
      Promise.reject({
        code: "STORAGE",
        message: "Your display preferences could not be saved.",
        retryable: true,
      }),
    );

    const failure = await preferencesApi.set(chosen).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
    expect((failure as IpcFailure).error.retryable).toBe(true);
  });
});

describe("windowApi", () => {
  beforeEach(() => mockWindows("main"));

  it("window sizes call window_sizes and answer the list", async () => {
    const sent = backend(() => ({ multiples: [3, 2] }));

    const result = await windowApi.sizes();

    expect(result).toEqual({ multiples: [3, 2] });
    expect(sent).toEqual([{ command: "window_sizes", payload: {} }]);
  });

  it("a refused window sizes call is a typed failure", async () => {
    mockIPC(() => Promise.reject({ code: "UNEXPECTED", message: "x", retryable: false }));

    const failure = await windowApi.sizes().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
  });

  it.each([
    ["minimize", "plugin:window|minimize"],
    ["close", "plugin:window|close"],
  ] as const)("%s asks the main window with %s", async (method, command) => {
    const sent = backend(() => null);

    await windowApi[method]();

    expect(sent).toEqual([{ command, payload: { label: "main" } }]);
  });
});

describe("volumeApi", () => {
  it("reads the volume", async () => {
    const sent = backend(() => ({ state: "level", percent: 40 }));

    expect(await volumeApi.get()).toEqual({ state: "level", percent: 40 });
    expect(sent).toEqual([{ command: "volume_get", payload: {} }]);
  });

  it("marks the read the window's focus asks for, and passes on that there is nothing", async () => {
    const sent = backend(() => null);

    expect(await volumeApi.get(true)).toBeNull();
    expect(sent).toEqual([{ command: "volume_get", payload: { focus: true } }]);
  });

  it("sets the volume by percent", async () => {
    const sent = backend(() => ({ state: "level", percent: 75 }));

    await volumeApi.set(75);

    expect(sent).toEqual([{ command: "volume_set", payload: { percent: 75 } }]);
  });

  it("rejects with the typed error the backend sent", async () => {
    mockIPC(() => Promise.reject({ code: "NO_DEVICE", message: "x", retryable: false }));

    const failure = await volumeApi.set(10).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IpcFailure);
    expect((failure as IpcFailure).error.code).toBe("NO_DEVICE");
  });
});

describe("elepePagesApi", () => {
  it("opens the terms of use and the privacy page with no argument: the backend holds the addresses", async () => {
    const sent = backend(() => null);

    await elepePagesApi.openTerms();
    await elepePagesApi.openPrivacy();

    expect(sent).toEqual([
      { command: "terms_of_use_open", payload: {} },
      { command: "privacy_page_open", payload: {} },
    ]);
  });
});

describe("spotifyPagesApi", () => {
  it("opens Spotify's page with no argument: the backend holds the address", async () => {
    const sent = backend(() => null);

    await spotifyPagesApi.openDashboard();

    expect(sent).toEqual([{ command: "spotify_dashboard_open", payload: {} }]);
  });

  it("opens an album by its ID and names no address", async () => {
    const sent = backend(() => null);

    await spotifyPagesApi.openAlbum("a1");

    expect(sent).toEqual([{ command: "spotify_album_open", payload: { albumId: "a1" } }]);
  });

  it("rejects with the backend's failure", async () => {
    backend(() => {
      throw { code: "BROWSER_UNAVAILABLE", message: "x", retryable: true };
    });

    const failure = await spotifyPagesApi.openDashboard().catch((error: unknown) => error);

    expect((failure as IpcFailure).error.code).toBe("BROWSER_UNAVAILABLE");
  });
});

describe("releaseApi", () => {
  it("opens the notes with no argument: the backend holds the address", async () => {
    const sent = backend(() => null);

    await releaseApi.openNotes();

    expect(sent).toEqual([{ command: "release_notes_open", payload: {} }]);
  });
});

describe("logApi", () => {
  it("opens the log folder with no argument: the backend chooses the folder", async () => {
    const sent = backend(() => null);

    await logApi.openFolder();

    expect(sent).toEqual([{ command: "log_folder_open", payload: {} }]);
  });

  it("rejects with the backend's failure", async () => {
    backend(() => {
      throw { code: "UNEXPECTED", message: "Log folder did not open.", retryable: true };
    });

    await expect(logApi.openFolder()).rejects.toBeInstanceOf(IpcFailure);
  });
});
