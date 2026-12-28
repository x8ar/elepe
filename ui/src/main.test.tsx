import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const app = vi.hoisted(() => ({ breaks: false }));

vi.mock("./App", () => ({
  App: () => {
    if (app.breaks) throw new Error("broken");
    return <p>the screen</p>;
  },
}));

/** Runs `main.tsx` as the window does and gives the screen signals it sent. */
async function launch() {
  const sent: string[] = [];
  mockWindows("main");
  mockIPC((command) => {
    if (command.startsWith("screen_")) sent.push(command);
    // The saved choices do not load, so the defaults are used.
    else throw new Error("no backend");
    return null;
  });
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await import("./main");
  return sent;
}

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

describe("main", () => {
  it("tells the app that the screen is ready", async () => {
    app.breaks = false;

    const sent = await launch();

    await vi.waitFor(() => expect(sent).toEqual(["screen_ready"]));
  });

  it("tells the app that the screen failed, and not that it is ready", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    app.breaks = true;

    const sent = await launch();

    await vi.waitFor(() => expect(sent).toEqual(["screen_failed"]));
  });
});
