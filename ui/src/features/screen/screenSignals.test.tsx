import { act, StrictMode, useLayoutEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

import { ScreenReady } from "./ScreenReady";
import { tellScreenFailed } from "./screenSignals";

interface Sent {
  command: string;
  payload: unknown;
}

function backend(answer: () => unknown = () => null) {
  const sent: Sent[] = [];
  mockIPC((command, payload) => {
    sent.push({ command, payload });
    return answer();
  });
  return sent;
}

/** React reads this to know that a test drives it with `act`. */
const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const READY = { command: "screen_ready", payload: {} };
const FAILED = { command: "screen_failed", payload: {} };

let root: Root | undefined;

/** A root made as `main.tsx` makes it. */
function screenRoot(): Root {
  root = createRoot(document.createElement("div"), { onUncaughtError: tellScreenFailed });
  return root;
}

/** Draws `tree` and waits for its effects. */
async function draw(tree: ReactNode) {
  const made = screenRoot();
  await act(async () => made.render(tree));
}

/** A screen that cannot be drawn. */
function Broken(): never {
  throw new Error("the planted text of a broken screen");
}

beforeEach(() => {
  react.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  clearMocks();
  vi.restoreAllMocks();
});

it("says the screen is ready after the first commit and not before", async () => {
  const sent = backend();
  const seen: number[] = [];
  function Probe() {
    seen.push(sent.length);
    useLayoutEffect(() => {
      seen.push(sent.length);
    }, []);
    return <p>the screen</p>;
  }

  await draw(
    <>
      <Probe />
      <ScreenReady />
    </>,
  );

  expect(seen).toEqual([0, 0]);
  expect(sent).toEqual([READY]);
});

it("says it once when the effect runs a second time, as in StrictMode", async () => {
  const sent = backend();

  await draw(
    <StrictMode>
      <ScreenReady />
    </StrictMode>,
  );

  expect(sent).toEqual([READY]);
});

it("says failed and not ready when the tree throws while drawing", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const sent = backend();

  // Without `act`, which would throw the error here and not call the handler.
  react.IS_REACT_ACT_ENVIRONMENT = false;

  screenRoot().render(
    <>
      <Broken />
      <ScreenReady />
    </>,
  );

  await vi.waitFor(() => expect(sent).toContainEqual(FAILED));
  // Time for an effect to run, had one been left.
  await new Promise((done) => setTimeout(done));
  expect(sent).toEqual([FAILED]);
});

it("sends failed with no text and keeps the error in the console", () => {
  const console_ = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const sent = backend();
  const error = new Error("the planted text of an uncaught error");

  tellScreenFailed(error);

  expect(sent).toEqual([FAILED]);
  expect(console_).toHaveBeenCalledWith(error);
});

it("swallows a call that is rejected", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const sent = backend(() => {
    throw new Error("refused");
  });

  await draw(<ScreenReady />);
  await act(async () => tellScreenFailed(new Error("broken")));

  // A rejection nobody handles would fail the run.
  expect(sent).toEqual([READY, FAILED]);
});
