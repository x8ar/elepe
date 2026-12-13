import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

import type { Preferences } from "../../ipc/bindings/Preferences";
import { preferencesApi } from "../../ipc/client";
import { applyToRoot, startPreferences } from "./startPreferences";

afterEach(() => {
  clearMocks();
  document.documentElement.removeAttribute("data-font");
  document.documentElement.removeAttribute("data-crt");
});

function backend(stored: Preferences | "fail") {
  const sent: string[] = [];
  mockIPC((command, payload) => {
    sent.push(command);
    if (command === "preferences_get") {
      return stored === "fail" ? Promise.reject(new Error("no backend")) : stored;
    }
    if (command === "preferences_set") {
      return (payload as { preferences: Preferences }).preferences;
    }
    throw new Error(`unexpected command ${command}`);
  });
  return sent;
}

describe("applyToRoot", () => {
  it("writes the pixel font and the CRT effect for the defaults", () => {
    applyToRoot(document.documentElement, {
      alwaysOnTop: false,
      accessibleFont: false,
      crt: true,
      windowScale: null,
    });

    expect(document.documentElement).toHaveAttribute("data-font", "pixel");
    expect(document.documentElement).toHaveAttribute("data-crt", "on");
  });

  it("writes the accessible font and no CRT effect when they are chosen", () => {
    applyToRoot(document.documentElement, {
      alwaysOnTop: true,
      accessibleFont: true,
      crt: false,
      windowScale: null,
    });

    expect(document.documentElement).toHaveAttribute("data-font", "accessible");
    expect(document.documentElement).toHaveAttribute("data-crt", "off");
  });
});

describe("startPreferences", () => {
  it("loads before it returns, so the root attributes are in place for the first render", async () => {
    backend({ alwaysOnTop: false, accessibleFont: false, crt: true, windowScale: null });

    const store = await startPreferences(preferencesApi, document.documentElement);

    expect(store.getState().crt).toBe(true);
    expect(document.documentElement).toHaveAttribute("data-font", "pixel");
    expect(document.documentElement).toHaveAttribute("data-crt", "on");
  });

  it("applies the saved choices to the root", async () => {
    backend({ alwaysOnTop: true, accessibleFont: true, crt: false, windowScale: null });

    await startPreferences(preferencesApi, document.documentElement);

    expect(document.documentElement).toHaveAttribute("data-font", "accessible");
    expect(document.documentElement).toHaveAttribute("data-crt", "off");
  });

  it("keeps the defaults, with the CRT effect on, when the preferences cannot be loaded", async () => {
    backend("fail");

    const store = await startPreferences(preferencesApi, document.documentElement);

    expect(store.getState()).toEqual({
      alwaysOnTop: false,
      accessibleFont: false,
      crt: true,
      windowScale: null,
    });
    expect(document.documentElement).toHaveAttribute("data-font", "pixel");
    expect(document.documentElement).toHaveAttribute("data-crt", "on");
  });

  it("updates the root attributes when a choice changes later", async () => {
    const sent = backend({
      alwaysOnTop: false,
      accessibleFont: false,
      crt: true,
      windowScale: null,
    });
    const store = await startPreferences(preferencesApi, document.documentElement);

    await store.update({ accessibleFont: true });
    expect(document.documentElement).toHaveAttribute("data-font", "accessible");
    await store.update({ crt: false });

    expect(document.documentElement).toHaveAttribute("data-crt", "off");
    expect(sent).toEqual(["preferences_get", "preferences_set", "preferences_set"]);
  });
});
