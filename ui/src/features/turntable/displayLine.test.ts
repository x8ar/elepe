import { displayLine, spoken, titleLine, type DisplayLineSources } from "./displayLine";
import { describeFault } from "./turntableState";

const phase = { text: "Playing side A" };

const sources = (over: Partial<DisplayLineSources> = {}): DisplayLineSources => ({
  fault: null,
  volumeFault: null,
  notice: null,
  phase,
  ...over,
});

describe("displayLine, the second row of the display", () => {
  it("is the phase line alone, with no clock, when nothing is wrong (the clock is on the plate)", () => {
    expect(displayLine(sources())).toEqual({ kind: "phase", ...phase });
    expect(Object.keys(displayLine(sources())).sort()).toEqual(["kind", "text"]);
  });

  it("the turntable fault wins over the volume failure, the notice and the phase line, in that order", () => {
    const all = sources({ fault: "no_device", volumeFault: "rate_limited", notice: "Blank." });
    expect(displayLine(all).kind).toBe("fault");

    expect(displayLine({ ...all, fault: null }).kind).toBe("volume");
    expect(displayLine({ ...all, fault: null, volumeFault: null }).kind).toBe("notice");
    expect(displayLine({ ...all, fault: null, volumeFault: null, notice: null }).kind).toBe(
      "phase",
    );
  });

  it("a fault takes both rows: what happened is the title, what to do is the line", () => {
    const copy = describeFault("no_device");
    expect(displayLine(sources({ fault: "no_device" }))).toEqual({
      kind: "fault",
      title: copy.message,
      text: copy.todo,
      explanation: copy.explanation,
      urgent: true,
    });

    const slow = describeFault("rate_limited");
    expect(displayLine(sources({ volumeFault: "rate_limited" }))).toEqual({
      kind: "volume",
      title: slow.message,
      text: slow.todo,
      explanation: slow.explanation,
      urgent: false,
    });
  });

  it("a notice and the phase keep the record's title in the first row", () => {
    expect("title" in displayLine(sources({ notice: "That side is blank." }))).toBe(false);
    expect("title" in displayLine(sources())).toBe(false);
  });

  it("is spoken as the full explanation of a fault, and as itself otherwise", () => {
    const copy = describeFault("no_device");
    expect(spoken(displayLine(sources({ fault: "no_device" })))).toBe(copy.explanation);
    expect(spoken(displayLine(sources({ volumeFault: "rate_limited" })))).toBe(
      describeFault("rate_limited").explanation,
    );
    expect(spoken(displayLine(sources({ notice: "That side is blank." })))).toBe("That side is blank.");
    expect(spoken(displayLine(sources()))).toBe(phase.text);
  });

  it("a notice is urgent and says what it was given", () => {
    expect(displayLine(sources({ notice: "That side is blank." }))).toEqual({
      kind: "notice",
      text: "That side is blank.",
      urgent: true,
    });
  });
});

describe("titleLine, the first row of the display", () => {
  const album = { title: "Alpha", artists: ["First Artist", "Second Artist"] };

  it("with no record is the heading text", () => {
    expect(titleLine("The platter is empty", null)).toBe("The platter is empty");
  });

  it("is the track title while playing", () => {
    expect(titleLine("Playing side A", { album, playing: "Opening" })).toBe("Opening");
  });

  it("is the album title and its artists otherwise", () => {
    expect(titleLine("Side A on the platter", { album, playing: null })).toBe(
      "Alpha - First Artist, Second Artist",
    );
    expect(titleLine("Side A on the platter", { album: { ...album, artists: [] }, playing: null })).toBe(
      "Alpha",
    );
  });

  it("says a record is on the platter when its sides are not known", () => {
    expect(titleLine("Side A on the platter", { album: null, playing: null })).toBe(
      "A record is on the platter.",
    );
  });
});
