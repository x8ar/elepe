import {
  displayLine,
  LIFT_FIRST_DESCRIPTION,
  LIFT_FIRST_TEXT,
  spoken,
  titleLine,
  type DisplayLineSources,
} from "./displayLine";
import { describeFault } from "./turntableState";

const phase = { text: "Playing side A" };

const sources = (over: Partial<DisplayLineSources> = {}): DisplayLineSources => ({
  fault: null,
  volumeFault: null,
  notice: null,
  hint: null,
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

describe("displayLine and the lift-first hint (R2-D7)", () => {
  it("has the copy: the line ends in a full stop and the bay's description does not", () => {
    expect(LIFT_FIRST_TEXT).toBe("Lift the needle first.");
    expect(LIFT_FIRST_DESCRIPTION).toBe("Lift the needle first");
  });

  it("a hint shows in row 2 as a polite notice: kind notice, not urgent", () => {
    const line = displayLine(sources({ hint: LIFT_FIRST_TEXT }));

    expect(line).toEqual({ kind: "notice", text: "Lift the needle first.", urgent: false });
    expect("title" in line).toBe(false);
    expect(spoken(line)).toBe("Lift the needle first.");
  });

  it("a fault, a volume failure and a notice outrank the hint and the hint outranks the phase line", () => {
    const all = sources({
      fault: "no_device",
      volumeFault: "rate_limited",
      notice: "Blank.",
      hint: LIFT_FIRST_TEXT,
    });
    expect(displayLine(all).kind).toBe("fault");
    expect(displayLine({ ...all, fault: null }).kind).toBe("volume");
    expect(displayLine({ ...all, fault: null, volumeFault: null })).toMatchObject({
      kind: "notice",
      text: "Blank.",
      urgent: true,
    });
    expect(displayLine({ ...all, fault: null, volumeFault: null, notice: null })).toMatchObject({
      kind: "notice",
      text: LIFT_FIRST_TEXT,
      urgent: false,
    });
    expect(displayLine({ ...all, fault: null, volumeFault: null, notice: null, hint: null }).kind).toBe(
      "phase",
    );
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

describe("displayLine when the connection is lost with a record on", () => {
  const rows = [
    ["ended", "Your login ended."],
    ["logged_out", "You are logged out."],
    ["unknown_client_id", "Set up Spotify again."],
  ] as const;

  it.each(rows)("%s takes both rows, above every other source", (lost, title) => {
    const line = displayLine(
      sources({ lost, fault: "no_device", volumeFault: "rate_limited", notice: "Blank.", hint: "Lift." }),
    );

    expect(line).toEqual({
      kind: "session",
      title,
      text: "Put the record back.",
      explanation: `${title} Put the record back.`,
      urgent: true,
    });
  });

  it.each(rows)("%s also outranks a pause that did not arrive", (lost, title) => {
    expect(displayLine(sources({ lost, fault: "pause_will_retry" }))).toMatchObject({ title });
  });

  it("changes nothing while the session is not lost", () => {
    expect(displayLine(sources({ lost: null }))).toEqual({ kind: "phase", ...phase });
  });

  it("tells the fault of a lost login in the same words, so it is said once", () => {
    const fault = displayLine(sources({ fault: "logged_out" }));
    const session = displayLine(sources({ lost: "ended" }));

    expect(spoken(fault)).toBe(spoken(session));
  });
});
