import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { render } from "@testing-library/react";

import { layers } from "./scene/layout";
import { PlateGlass } from "./PlateGlass";
import { snapshot } from "./testFixtures";
import type { AlbumSidesView, TurntableViewState } from "./turntableState";

// The plate beside the Drop/Lift key (R2-D4): a decorative glass over the
// chassis' plate face, with the side counter drawn in the plate font.

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type RecordState = Extract<TurntableViewState, { kind: "record" }>;

const SIDE_MS = 15 * 60_000 + 8_000; // 15:08
const minutes = (m: number, s = 0) => (m * 60 + s) * 1000;

const album = (durations: number[]): AlbumSidesView => ({
  album_id: "a1",
  title: "Alpha",
  artists: ["First Artist"],
  image_url: null,
  sides: durations.map((duration_ms, index) => ({
    label: String.fromCharCode(65 + index),
    disc: Math.floor(index / 2) + 1,
    blank: duration_ms === 0,
    duration_ms,
    tracks: duration_ms === 0 ? [] : [{ title: "One long track", duration_ms }],
  })),
});

const record = (
  over: Partial<RecordState["snapshot"]> = {},
  sides: AlbumSidesView | null = album([SIDE_MS, 400_000]),
): RecordState => ({ kind: "record", snapshot: snapshot(over), at: 0, sides, notice: null });

const playingAt = (sideMs: number) =>
  record({ phase: "playing", side: 0, track: 0, track_ms: sideMs, side_ms: sideMs });
const cued = () => record({ phase: "cued", side: 0, track: null, track_ms: null, side_ms: null });
const needleUp = (sideMs: number) =>
  record({ phase: "needle_up", side: 0, track: 0, track_ms: sideMs, side_ms: sideMs });
const runout = () => record({ phase: "runout", side: 0, track: 0, track_ms: null, side_ms: null });

/** The plate for a state; `now` is where the estimate of a playing side starts from `at` 0. */
function plate(state: TurntableViewState, now = 0) {
  const { container } = render(<PlateGlass state={state} now={now} />);
  return {
    plate: container.querySelector<HTMLElement>(".plate")!,
    text: container.querySelector<HTMLElement>(".plate__text")!,
    container,
  };
}

describe("the plate is a decorative layer on the speedPlate rect", () => {
  let remove = () => {};
  beforeEach(() => {
    const style = document.createElement("style");
    style.textContent = ["../../components/atoms.css", "../../components/crt.css", "./turntable.css"]
      .map(read)
      .join("\n");
    document.head.append(style);
    remove = () => style.remove();
  });
  afterEach(() => remove());

  it("is aria-hidden, not focusable, takes no pointer events and sits on the speedPlate rect", () => {
    const { plate: root } = plate(playingAt(17_000));
    const { x, y, w, h } = layers.speedPlate;

    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root).toHaveClass("placed");
    expect(["--x", "--y", "--w", "--h"].map((name) => root.style.getPropertyValue(name))).toEqual(
      [x, y, w, h].map(String),
    );
    expect(root.querySelectorAll("a, button, input, select, textarea, [tabindex]")).toHaveLength(0);
    expect(root.tabIndex).toBe(-1);
    expect(getComputedStyle(root).pointerEvents).toBe("none");
  });

  it("holds the CRT lines, the plate-frame glints and the text, back to front", () => {
    const { plate: root } = plate(playingAt(17_000));
    const [crt, frame, text, ...rest] = [...root.children] as HTMLElement[];

    expect(rest).toHaveLength(0);
    expect([crt, frame, text].map((el) => el?.className.split(" ")[0])).toEqual([
      "plate__crt",
      "scene__layer",
      "plate__text",
    ]);
    expect(frame).toHaveClass("plate__frame");
    expect(frame).toHaveAttribute("data-layer", "plate-frame");
    const z = [crt, frame, text].map((el) => Number(getComputedStyle(el!).zIndex));
    expect(z[0]).toBeLessThan(z[1]!);
    expect(z[1]).toBeLessThan(z[2]!);
  });

  it("draws the frame sprite over the plate's own box", () => {
    const { plate: root } = plate(cued());
    const frame = root.querySelector<HTMLElement>(".plate__frame")!;
    const { w, h } = layers.speedPlate;

    expect([frame.style.getPropertyValue("--x"), frame.style.getPropertyValue("--y")]).toEqual(["0", "0"]);
    expect([frame.style.getPropertyValue("--w"), frame.style.getPropertyValue("--h")]).toEqual([String(w), String(h)]);
    expect(frame).toHaveAttribute("aria-hidden", "true");
  });
});

describe("what the plate draws", () => {
  it('draws "0:17/15:08" for a record playing at 0:17 of 15:08', () => {
    expect(plate(playingAt(17_000)).text).toHaveTextContent("0:17/15:08");
  });

  it('draws "0:00/15:08" cued, the frozen position with the needle up and "15:08/15:08" at the runout', () => {
    expect(plate(cued()).text).toHaveTextContent("0:00/15:08");
    expect(plate(needleUp(321_000)).text).toHaveTextContent("5:21/15:08");
    expect(plate(runout()).text).toHaveTextContent("15:08/15:08");
  });

  it("draws nothing with no record, while loading or on a blank side", () => {
    for (const state of [
      { kind: "idle", notice: null } as TurntableViewState,
      { kind: "loading" } as TurntableViewState,
      record({ phase: "cued", side: 1 }, album([SIDE_MS, 0])),
    ]) {
      expect(plate(state).text).toBeEmptyDOMElement();
    }
  });

  it("draws the elapsed time alone for a side of 100 minutes or more", () => {
    const long = album([100 * 60_000 + 5_000]);

    expect(plate(record({ phase: "runout", side: 0 }, long)).text).toHaveTextContent(/^100:05$/);
    expect(plate(record({ phase: "cued", side: 0, track: 0, track_ms: 0, side_ms: 0 }, long)).text).toHaveTextContent(/^0:00$/);
  });
});

describe("where the counter sits (R2-D4, centred box)", () => {
  /** The glass column the text starts at, as the component hands it to the stylesheet. */
  const startsAt = (state: TurntableViewState, now = 0) => plate(state, now).text.style.getPropertyValue("--text-x");

  it("starts the text where the layout puts it: right-aligned in the centred box of the side's worst case", () => {
    // "15:08/15:08" is 39 px: the box starts at column 2. "0:00/15:08" is 35 px, so it starts 4 px later.
    expect(startsAt(cued())).toBe("6");
    expect(startsAt(playingAt(minutes(10, 0)))).toBe("2");
    expect(startsAt(runout())).toBe("2");
  });

  it("follows the clock: the text grows to the left as the minutes gain a digit, and the end stays put", () => {
    expect(startsAt(playingAt(minutes(9, 59)))).toBe("6");
    expect(startsAt(playingAt(minutes(10, 0)))).toBe("2");
  });

  it("centres a side under ten minutes whatever the elapsed time", () => {
    const short = album([4 * 60_000 + 48_000]);
    const at = (phase: "cued" | "runout") => startsAt(record({ phase, side: 0, side_ms: 0, track_ms: 0 }, short));

    // "4:48/4:48" is 31 px: 6 px in from each side, for the cued and the runout reading alike.
    expect(at("cued")).toBe("6");
    expect(at("runout")).toBe("6");
  });

  it("centres the elapsed time alone of a side of 100 minutes on its own worst case", () => {
    const long = album([100 * 60_000 + 5_000]);

    expect(startsAt(record({ phase: "runout", side: 0 }, long))).toBe("11");
    expect(startsAt(record({ phase: "cued", side: 0, track: 0, track_ms: 0, side_ms: 0 }, long))).toBe("19");
  });

  it("sets nothing when the plate has nothing to say", () => {
    expect(startsAt({ kind: "idle", notice: null })).toBe("");
  });
});
