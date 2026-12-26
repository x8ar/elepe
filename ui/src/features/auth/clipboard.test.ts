import { copyText } from "./clipboard";

/** Puts `clipboard` where the web view keeps its own, for one test. */
function install(clipboard: { writeText: (text: string) => Promise<void> } | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("copyText", () => {
  it("writes exactly the text given, at once, so that it stays inside the key press", async () => {
    const written: string[] = [];
    install({ writeText: (text) => Promise.resolve(void written.push(text)) });

    const done = copyText("http://127.0.0.1:8898/callback");

    expect(written).toEqual(["http://127.0.0.1:8898/callback"]);
    await expect(done).resolves.toBe(true);
  });

  it("is an ordinary 'not copied' when the clipboard refuses", async () => {
    install({ writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) });

    await expect(copyText("x")).resolves.toBe(false);
  });

  it("is the same when there is no clipboard at all", async () => {
    install(undefined);

    await expect(copyText("x")).resolves.toBe(false);
  });
});
