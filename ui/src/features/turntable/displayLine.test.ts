import { displayLine, titleLine, type DisplayLineSources } from "./displayLine";
import { describeFault } from "./turntableState";

const phase = { text: "Playing side A", time: "1:06 of 15:00" };

const sources = (over: Partial<DisplayLineSources> = {}): DisplayLineSources => ({
  fault: null,
  volumeFault: null,
  notice: null,
  phase,
  ...over,
});

describe("displayLine, the second row of the display", () => {
  it("is the phase line, with its time, when nothing is wrong", () => {
    expect(displayLine(sources())).toEqual({ kind: "phase", ...phase });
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

  it("the fault joins message and todo, and keeps whether it is urgent", () => {
    const copy = describeFault("no_device");
    expect(displayLine(sources({ fault: "no_device" }))).toEqual({
      kind: "fault",
      text: `${copy.message} ${copy.todo}`,
      urgent: true,
    });

    const slow = describeFault("rate_limited");
    expect(displayLine(sources({ volumeFault: "rate_limited" }))).toEqual({
      kind: "volume",
      text: `${slow.message} ${slow.todo}`,
      urgent: false,
    });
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
