// @vitest-environment node
import type { UpdateProblem } from "../../ipc/bindings/UpdateProblem";
import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { pageFor } from "./updatePage";
import { NEWS } from "./updateTexts";

const at = (change: Partial<UpdateSnapshot>): UpdateSnapshot => ({
  phase: "idle",
  installed: "1.1.0",
  offered: null,
  received: null,
  total: null,
  problem: null,
  news: false,
  ...change,
});
const offered = (change: Partial<UpdateSnapshot> = {}) => at({ phase: "offered", offered: "1.2.0", ...change });
const GITHUB = "Elepé asks GitHub when you open it and once a day.";

describe("the notice", () => {
  it("offers the version with its three choices and Close", () => {
    expect(pageFor("notice", offered())).toEqual({
      heading: "New version ready",
      version: "1.2.0",
      body: "Elepé closes, updates and opens again by itself. Your shelf and history are kept.",
      keys: ["updateNow", "notNow", "skip"],
      close: true,
    });
  });

  it.each<[UpdateProblem, string]>([
    ["sidePlaying", "A side is playing. Lift the needle, then update."],
    ["timedOut", "The new version did not arrive. Check your internet and try again."],
    ["unreachable", "The new version did not arrive. Check your internet and try again."],
    ["badAnswer", "The new version did not arrive. Check your internet and try again."],
    ["tooLarge", "The new version did not arrive. Check your internet and try again."],
    ["badSignature", "The new version failed its safety check. Nothing was changed."],
    ["wrongVersion", "The new version failed its safety check. Nothing was changed."],
    ["playerSilent", "Spotify did not answer. Try again in a moment."],
    ["historyNotWritten", "Your history could not be saved, so Elepé did not update. Try again."],
    ["notSaved", "The update could not start. Check your disk space and try again."],
    ["notLaunched", "The update could not start. Check your disk space and try again."],
    ["unknown", "The update could not start. Check your disk space and try again."],
  ])("%s takes the place of the text and leaves the choices", (problem, body) => {
    expect(pageFor("notice", offered({ problem }))).toMatchObject({
      body,
      alert: true,
      keys: ["updateNow", "notNow", "skip"],
      close: true,
    });
  });

  it("keeps the offer while a look is under way", () => {
    expect(pageFor("notice", offered({ phase: "looking" })).heading).toBe("New version ready");
  });

  it("shows how much has arrived when the size is known", () => {
    const page = pageFor("notice", offered({ phase: "downloading", received: 4_000_000, total: 10_000_000 }));

    expect(page).toEqual({
      heading: "Getting it ready",
      version: "1.2.0",
      body: "Elepé will close and open again by itself.",
      progress: 40,
      note: "4 of 10 MB",
      keys: [],
      close: true,
    });
  });

  it.each([
    [null, null],
    [4_000_000, null],
    [4_000_000, 0],
  ])("tells no amount for %s of %s bytes", (received, total) => {
    const page = pageFor("notice", offered({ phase: "downloading", received, total }));

    expect(page.progress).toBeNull();
    expect(page.note).toBeUndefined();
  });

  it("never tells more than the whole", () => {
    const page = pageFor("notice", offered({ phase: "downloading", received: 12_000_000, total: 10_000_000 }));

    expect([page.progress, page.note]).toEqual([100, "10 of 10 MB"]);
  });

  it("has no key at all while it installs", () => {
    expect(pageFor("notice", offered({ phase: "installing" }))).toEqual({
      heading: "Updating",
      version: "1.2.0",
      body: "Elepé will close and open again by itself.",
      progress: 100,
      keys: [],
      close: false,
    });
  });

  it("is the Updates page when the offer is gone", () => {
    expect(pageFor("notice", at({ phase: "upToDate" })).heading).toBe("Updates");
  });
});

describe("the Updates page", () => {
  it.each([
    ["upToDate", null, "You have the newest version.", undefined],
    ["looking", null, "Looking for a new version...", undefined],
    ["idle", "unreachable", "GitHub did not answer.", true],
    ["upToDate", "timedOut", "GitHub did not answer.", true],
    ["idle", null, undefined, undefined],
  ] as const)("%s with the problem %s", (phase, problem, body, alert) => {
    const page = pageFor("updates", at({ phase, problem }));

    expect([page.heading, page.version, page.body, page.alert]).toEqual(["Updates", "1.1.0", body, alert]);
    expect([page.note, page.keys, page.close]).toEqual([GITHUB, ["look", "news"], true]);
  });

  it("says that a copy with no source does not look, and has no key to look", () => {
    const page = pageFor("updates", at({ phase: "off" }));

    expect([page.body, page.note, page.keys]).toEqual(["This copy does not look for updates.", undefined, ["news"]]);
  });

  it("has no news key in a version that ships none", () => {
    expect(pageFor("updates", at({ installed: "9.9.9" })).keys).toEqual(["look"]);
  });

  it("is the notice while a version is on offer or on its way", () => {
    for (const phase of ["offered", "downloading", "installing"] as const) {
      expect(pageFor("updates", offered({ phase }))).toEqual(pageFor("notice", offered({ phase })));
    }
  });
});

describe("the news", () => {
  it("are the points of the installed version", () => {
    expect(pageFor("news", offered())).toEqual({
      heading: "What's new",
      version: "1.1.0",
      items: [
        "Set up Spotify inside Elepé, step by step.",
        "Your shelf opens with far fewer requests to Spotify.",
        "Uninstalling keeps your shelf and history.",
        "Elepé tells you when a new version is ready.",
      ],
      keys: ["notes"],
      close: true,
    });
  });

  it("say when the full notes did not open", () => {
    expect(pageFor("news", offered(), true)).toMatchObject({
      body: "Your browser did not open. Try again.",
      alert: true,
      keys: ["notes"],
    });
  });

  it("are at most four short points a version", () => {
    for (const [version, items] of Object.entries(NEWS)) {
      expect(items.length, version).toBeGreaterThan(0);
      expect(items.length, version).toBeLessThanOrEqual(4);
      for (const item of items) expect(item.length, item).toBeLessThanOrEqual(56);
    }
  });
});
