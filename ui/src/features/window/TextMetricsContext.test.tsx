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
afterEach(() => {
  window.innerWidth = originalWidth;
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
});
