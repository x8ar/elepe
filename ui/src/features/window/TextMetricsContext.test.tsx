import { act, render, screen } from "@testing-library/react";

import type { Preferences } from "../../ipc/bindings/Preferences";
import { createPreferencesStore, DEFAULT_PREFERENCES } from "../preferences/preferencesStore";
import {
  TextMetricsContext,
  TextMetricsProvider,
  textMetricsValue,
  useTextMetrics,
} from "./TextMetricsContext";

function Probe() {
  const { scale, face, metrics } = useTextMetrics();
  return <p>{`${scale} ${face} line ${metrics.line} key ${metrics.key}`}</p>;
}

function storeWith(preferences: Preferences) {
  return createPreferencesStore({
    get: () => Promise.resolve(preferences),
    set: (next) => Promise.resolve(next),
  });
}

const originalWidth = window.innerWidth;
const originalRatio = window.devicePixelRatio;
afterEach(() => {
  window.innerWidth = originalWidth;
  window.devicePixelRatio = originalRatio;
});

function resizeTo(width: number) {
  window.innerWidth = width;
  act(() => void window.dispatchEvent(new Event("resize")));
}

describe("TextMetricsContext", () => {
  it("defaults to the 3x pixel metrics, with no provider", () => {
    render(<Probe />);

    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();
  });

  it("lets a test inject a fixed value", () => {
    render(
      <TextMetricsContext.Provider value={textMetricsValue(2, "accessible")}>
        <Probe />
      </TextMetricsContext.Provider>,
    );

    expect(screen.getByText("2 accessible line 15 key 19")).toBeInTheDocument();
  });

  it("provides the metrics of the art scale of the window and the font preference", async () => {
    window.innerWidth = 800;
    const preferences = storeWith({ ...DEFAULT_PREFERENCES, accessibleFont: true });
    await preferences.load();
    render(
      <TextMetricsProvider preferences={preferences}>
        <Probe />
      </TextMetricsProvider>,
    );

    expect(screen.getByText("4 accessible line 15 key 19")).toBeInTheDocument();
  });

  it("follows the window when it is resized to another scale", () => {
    window.innerWidth = 400;
    render(
      <TextMetricsProvider preferences={storeWith(DEFAULT_PREFERENCES)}>
        <Probe />
      </TextMetricsProvider>,
    );
    expect(screen.getByText("2 pixel line 14 key 18")).toBeInTheDocument();

    resizeTo(600);

    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();
  });

  it("follows the font preference when it changes", async () => {
    window.innerWidth = 600;
    const preferences = storeWith(DEFAULT_PREFERENCES);
    render(
      <TextMetricsProvider preferences={preferences}>
        <Probe />
      </TextMetricsProvider>,
    );
    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();

    await act(() => preferences.update({ accessibleFont: true }));

    expect(screen.getByText("3 accessible line 10 key 14")).toBeInTheDocument();
  });

  it("reads the scale from the device width while the webview zoom is lost", () => {
    // 3x at 125%: the window is 600 device px, the page reads 480 CSS px.
    window.innerWidth = 480;
    window.devicePixelRatio = 1.25;
    render(
      <TextMetricsProvider preferences={storeWith(DEFAULT_PREFERENCES)}>
        <Probe />
      </TextMetricsProvider>,
    );

    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();
  });

  it("follows the zoom being lost and put back", () => {
    window.innerWidth = 600;
    render(
      <TextMetricsProvider preferences={storeWith(DEFAULT_PREFERENCES)}>
        <Probe />
      </TextMetricsProvider>,
    );
    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();

    // The zoom is lost at 125%: 2x is a 400 device px window, 320 CSS px.
    window.devicePixelRatio = 1.25;
    resizeTo(320);
    expect(screen.getByText("2 pixel line 14 key 18")).toBeInTheDocument();

    window.devicePixelRatio = 1;
    resizeTo(600);
    expect(screen.getByText("3 pixel line 9 key 13")).toBeInTheDocument();
  });
});
