// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { create } from "fontkit";

import { paginate, type PageGroup } from "./components/paging";
import { MARK_RATIO, markHeight } from "./components/SpotifyMark";
import { boxWidth } from "./features/auth/ClientIdBox";
import { LOGO_ROWS } from "./features/auth/GuideView";
import { SKETCH_HEIGHT } from "./features/auth/SpotifySketch";
import { pageFor, type Screen, type ScreenPage } from "./features/auth/screenFor";
import { isBoxFailure, SETTINGS_LINE, SETTINGS_ROW, SKETCH_WORDS } from "./features/auth/setupTexts";
import { historyCapacity, historyGroups, PANEL_INNER_HEIGHT } from "./features/history/historyPaging";
import { shortPlayedAt, type HeardAlbumEntry, type PlayEntry } from "./features/history/historyState";
import { crateLayout, PANEL_INNER_WIDTH, SLEEVE_AIR, sleeveCapacity } from "./features/shelf/crateLayout";
import { PAUSED_EMPTY_TEXT, PAUSED_STATUS_TEXT } from "./features/shelf/ShelfView";
import { displayInner, displayRows } from "./features/turntable/displayLayout";
import { QUESTION_CONSEQUENCE, sideQuestion } from "./features/turntable/SleeveBack";
import { CONNECT_FIRST_TEXT, IDLE_TEXT, LIFT_FIRST_DESCRIPTION, LIFT_FIRST_TEXT, LOADING_TEXT, LOST_SESSION_ROWS } from "./features/turntable/displayLine";
import { actionsRect } from "./features/turntable/scene/layout";
import {
  bottomRegion,
  CARD_INNER_HEIGHT,
  HEADER_HEIGHT,
  MAX_SIDE_ROWS,
  sideKeyPages,
  sleeveBackLayout,
} from "./features/turntable/sleeveBackLayout";
import { snapshot, fourSides } from "./features/turntable/testFixtures";
import { headingFor } from "./features/turntable/TurntableView";
import {
  describeFault,
  type FaultCode,
  type TurntableSnapshot,
  type TurntableViewState,
} from "./features/turntable/turntableState";
import { layers, panelRects } from "./features/turntable/scene/layout";
import { settingsInner, settingsRows } from "./features/window/settingsLayout";
import {
  KEY_SIDE_CHROME,
  keyWidth as drawnKeyWidth,
  textMetrics,
  wrapLines,
  type Face,
  type TextMetrics,
} from "./features/window/textMetrics";
import { ERROR_CODES } from "./ipc/errors";
import type { SideView } from "./ipc/bindings/SideView";
import { PLATE_GLYPHS } from "../scripts/art/sheets/glyphs.mjs";
import plateFrame from "../scripts/art/sheets/plate-frame.mjs";
import { frameReader } from "../scripts/art/sheets/testkit";
import { inkWidth, plateLayout, plateText } from "./features/turntable/plateCounter";

// The layout tests of "No scrolling": for every scale from 2x to 4x and both
// faces, with the most the app can be asked to show, every view's rows add up
// to at most the box `layout.json` gives it, every block of wrapped text fits,
// and every row of keys fits the panel (172 art px) or the strip (84). It is
// pure arithmetic over the text metrics, the same arithmetic the views page by;
// `scripts` measure nothing here, a browser harness does that.

const CASES = [2, 3, 4].flatMap((scale) =>
  (["pixel", "accessible"] as Face[]).map((face) => ({
    name: `${scale}x ${face}`,
    scale,
    m: textMetrics(scale, face),
  })),
);
// The panel inner box (R3-7): the 180 x 231 `shelf` rect less the border and
// padding, 4 art px on each side, the one box of the crate, the open sleeve, the
// history and the gate; and the turntable's own sleeve back, which keeps the
// 180 x 170 `sleeveBack` rect and so its 162 (G3 F1). Literals on purpose: the
// constants the views read must agree with them.
const WIDTH = 172;
const HEIGHT = 223;
const BACK_HEIGHT = 162;
/** The first row under the crate's face: the shelf panel (rows 64 to 294) less its bottom border, exclusive. */
const FACE_END = 294;
/** The width of the actions strip, in art pixels: the design's table says 84. */
const STRIP = 84;
/** The width of an icon key: its 7 art px glyph, 3 of padding and 1 of border on each side. */
const ICON_KEY = 15;

const ALBUMS = 200;
const PLAYS = 50;
const HEARD = 12;
const TRACKS_PER_SIDE = 24;
const SIDES = 12;

const keyWidth = (m: TextMetrics, label: string) => m.width(label) + KEY_SIDE_CHROME;
/** The width of a row: its boxes and the gap between each. */
const rowWidth = (m: TextMetrics, widths: number[]) =>
  widths.reduce((sum, w) => sum + w, 0) + (widths.length - 1) * m.gap;
/** The height of a page: a heading for each group on it, `groupGap` more for each group after the first, and a row for each entry. */
const pageHeight = (page: PageGroup<unknown>[], rows: { heading: number; row: number; groupGap?: number }) =>
  page.reduce(
    (sum, group, at) => sum + rows.heading + (at > 0 ? (rows.groupGap ?? 0) : 0) + group.items.length * rows.row,
    0,
  );
const countItems = (pages: PageGroup<unknown>[][]) =>
  pages.reduce((sum, page) => sum + page.reduce((n, group) => n + group.items.length, 0), 0);

const sides: SideView[] = Array.from({ length: SIDES }, (_, index) => ({
  label: String.fromCharCode(65 + index),
  disc: Math.floor(index / 2) + 1,
  blank: false,
  duration_ms: TRACKS_PER_SIDE * 200_000,
  tracks: Array.from({ length: TRACKS_PER_SIDE }, (_, n) => ({
    title: `Track ${n + 1} with a title long enough to need a marquee`,
    duration_ms: 200_000,
  })),
}));

const entry = (n: number) => ({
  key: `k${n}`,
  title: `Title ${n} that is long enough to need a marquee`,
  artists: "An Artist, Another Artist",
  at: "2026-10-08T15:04:05.000Z",
  when: "Oct 8, 2026, 3:04 PM",
  short: "Dec 28, 2025",
});
const heard: HeardAlbumEntry[] = Array.from({ length: HEARD }, (_, n) => entry(n));
const plays: PlayEntry[] = Array.from({ length: PLAYS }, (_, n) => entry(100 + n));
const EMPTY = { albums: "", plays: "" };

const FAULTS: FaultCode[] = [
  "no_device",
  "premium_required",
  "logged_out",
  "rate_limited",
  "quota_exceeded",
  "unreachable",
  "unexpected",
  "pause_will_retry",
  "pause_given_up",
];

/** The longest messages the backend sends for a failure (src-tauri/src/commands/error.rs). */
const LONG_MESSAGES = [
  "A Spotify setting is wrong. Fix it, then restart Elepé.",
  "Spotify asked Elepé to slow down. Try again in a little while.",
  "That album is not on your shelf. Choose another one.",
  "Elepé could not use your login. Restart your computer.",
  "Elepé could not get ready. Restart your computer and try again.",
  "Ten minutes passed. Try again when you are ready.",
];

describe("each view's row budget fits its layout.json box", () => {
  it.each(CASES)("the display: two lines and the progress bar fit its inner box at $name", ({ m }) => {
    const rows = displayRows(m);

    expect(rows.total).toBeLessThanOrEqual(displayInner().h);
    expect(rows.title + rows.line + rows.progress).toBe(rows.total);
  });

  it.each(CASES)("the crate shows one cover of $name's square at a time, whatever the shelf holds", ({ m }) => {
    const layout = crateLayout(m);
    const { cover } = layout;

    // 200 albums are 200 pages of one cover: the count never reaches the layout
    expect(ALBUMS).toBe(200);
    expect(cover).toBeGreaterThan(0);
    expect(cover).toBeLessThanOrEqual(WIDTH);
    // every row of the face, the status line last, ends above the panel's bottom border (row 294)
    expect(layout.statusY + m.line).toBeLessThanOrEqual(FACE_END);
    expect(layout.keyRowsY[1] + m.key + 1).toBeLessThanOrEqual(layout.statusY);
  });

  it.each(CASES)("the lowest space of the crate holds the status line at $name", ({ m }) => {
    expect(crateLayout(m).spaces[3]).toBeGreaterThanOrEqual(m.line);
  });

  it("the rejected 110 px cover at 2x and 4x would squeeze the space over the counter to a few pixels, against the 13 it has (R3-9)", () => {
    for (const face of ["pixel", "accessible"] as const) {
      const m = textMetrics(2, face);
      // 229 less the two lines with their gap of 3, 6 + 110 + 4 for the cover with its sleeves behind and its ledge, the key
      // rows, the 7 over the sleeves and the 8 under the ledge: what is left for the lowest space and the one at the top
      const free = 229 - 2 * m.line - 3 - (6 + 110 + 4) - (2 * m.key + 8 + 2) - 7 - 8;
      // the status line keeps its L + 3 in the lowest space, and the top has the rest
      const top = free - Math.max(free - 13, m.line + 3);

      expect(top, face).toBeLessThan(5);
      expect(crateLayout(m).cover).toBeLessThan(110);
      expect(crateLayout(m).spaces[0]).toBe(13);
    }
  });

  it.each(CASES)("the open sleeve pages 12 sides of 24 tracks without a page past its capacity at $name", ({ m }) => {
    const capacity = sleeveCapacity(m);
    // a heading costs its line and 2 px of air under it, a group after the first on a page 2 px more above it (R5-2, R5-4)
    const rows = { heading: m.line + SLEEVE_AIR, row: m.entry, groupGap: SLEEVE_AIR };
    const groups = sides.map((side) => ({
      key: side.label,
      items: side.tracks.map((_, n) => `${side.label}${n}`),
    }));
    const pages = paginate(groups, capacity, rows);

    // title, artists, pager row and one key row, four gaps, and the two air rows under the page (R5-4)
    expect(2 * m.line + 2 * m.key + 4 * m.gap + 2 * SLEEVE_AIR + capacity).toBe(HEIGHT);
    expect(capacity).toBeGreaterThanOrEqual(m.line + SLEEVE_AIR + m.entry);
    expect(pages.length).toBeGreaterThan(1);
    expect(countItems(pages)).toBe(SIDES * TRACKS_PER_SIDE);
    for (const page of pages) expect(pageHeight(page, rows)).toBeLessThanOrEqual(capacity);
  });

  it.each(CASES)("the back of the sleeve fits 12 sides and a 24-track side at $name", ({ m }) => {
    const layout = sleeveBackLayout(sides, m);
    const rows = { heading: 0, row: m.entry };
    const pages = paginate([{ key: "A", items: sides[0]!.tracks }], layout.capacity, rows);
    const sideKeys = layout.sideRows * m.key + (layout.sideRows - 1) * m.gap;
    // the paging keys of the sides sit in the row of the side keys: paging costs no row
    const sidesBlock = sideKeys;

    expect(layout.rows).toBeLessThanOrEqual(MAX_SIDE_ROWS);
    for (const discs of layout.pages) expect(discs.length).toBeGreaterThan(0);
    expect(layout.pages.flat().length).toBe(SIDES / 2);
    // header, side keys, track heading, tracks and the reserved bottom region fit the card's inner box (G3 P4)
    const stacked = HEADER_HEIGHT + sidesBlock + m.line + bottomRegion(m) + 3 * m.gap + layout.capacity;
    expect(stacked).toBeLessThanOrEqual(CARD_INNER_HEIGHT);
    expect(CARD_INNER_HEIGHT).toBeLessThanOrEqual(BACK_HEIGHT);
    expect(layout.capacity).toBeGreaterThanOrEqual(m.entry);
    expect(countItems(pages)).toBe(TRACKS_PER_SIDE);
    for (const page of pages) expect(pageHeight(page, rows)).toBeLessThanOrEqual(layout.capacity);
  });

  it.each(CASES)("the history pages 50 plays and 12 albums, with or without a problem line, at $name", ({ m }) => {
    for (const problem of [null, { message: "x", retryable: false }, { message: "x", retryable: true }]) {
      const capacity = historyCapacity(m, problem);
      const rows = { heading: m.line, row: m.entry };
      const pages = paginate(historyGroups(heard, plays, EMPTY), capacity, rows);
      const around =
        2 * m.key + m.line + 3 * m.gap + (problem ? m.line + m.gap : 0) + (problem?.retryable ? m.key + m.gap : 0);

      expect(around + capacity, `${m.line}`).toBe(HEIGHT);
      expect(capacity).toBeGreaterThanOrEqual(m.line + m.entry);
      expect(countItems(pages)).toBe(HEARD + PLAYS);
      for (const page of pages) expect(pageHeight(page, rows)).toBeLessThanOrEqual(capacity);
    }
  });

  it.each(CASES)("the settings panel's rows, Log out and Close included, fit its rect at $name", ({ m }) => {
    expect(settingsRows(m, true)).toBeLessThanOrEqual(settingsInner().h);
    expect(settingsRows(m, false)).toBeLessThanOrEqual(settingsInner().h);
  });

  // `settingsRows` counts two lines for it.
  it.each(CASES)("each line of the Client ID row takes at most two lines of the settings panel at $name", ({ m }) => {
    for (const line of Object.values(SETTINGS_LINE)) expect(wrapLines(line, settingsInner().w, m), line).toBeLessThanOrEqual(2);
  });

  it.each(CASES)("the strip holds a row of keys at $name", ({ m }) => {
    expect(m.key).toBeLessThanOrEqual(actionsRect.h);
  });

  it("notices if a page overflows its capacity (the check itself)", () => {
    const rows = { heading: 10, row: 12 };
    const pages = paginate([{ key: "A", items: [1, 2, 3, 4] }], 10, rows);

    // one entry per page whatever the capacity: the page is taller than 10, and the check sees it
    expect(pages).toHaveLength(4);
    expect(pageHeight(pages[0]!, rows)).toBeGreaterThan(10);
  });
});

describe("the panel inner box (G3 F1, R3-7)", () => {
  it("is 172 x 223 for the crate, the open sleeve, the history and the gate, and 172 x 162 for the sleeve back", () => {
    expect([PANEL_INNER_WIDTH, PANEL_INNER_HEIGHT]).toEqual([WIDTH, HEIGHT]);
    expect([layers.shelf.w - 8, layers.shelf.h - 8]).toEqual([WIDTH, HEIGHT]);
    expect([layers.sleeveBack.w - 8, layers.sleeveBack.h - 8]).toEqual([WIDTH, BACK_HEIGHT]);
    expect(CARD_INNER_HEIGHT).toBe(157);
  });

  it.each(CASES)("every view fits its panel inner box at $name: 172 x 223, and the sleeve back 162", ({ m }) => {
    const sleeve = sleeveBackLayout(sides, m);
    const rows = {
      sleeve: 2 * m.line + 2 * m.key + 4 * m.gap + 2 * SLEEVE_AIR + sleeveCapacity(m),
      history: 2 * m.key + m.line + 3 * m.gap + historyCapacity(m, null),
      back:
        HEADER_HEIGHT +
        sleeve.sideRows * m.key +
        (sleeve.sideRows - 1) * m.gap +
        m.line +
        bottomRegion(m) +
        3 * m.gap +
        sleeve.capacity,
    };

    for (const [view, height] of Object.entries(rows)) {
      expect(height, `${view} at ${m.line}`).toBeLessThanOrEqual(view === "back" ? BACK_HEIGHT : HEIGHT);
    }
    // the crate is laid out on the 229 px face and has its own test above; the open sleeve and the history use the whole
    // box, so a stale 162 shows
    expect(rows.sleeve).toBe(HEIGHT);
    expect(rows.history).toBe(HEIGHT);
  });

  it.each(CASES)("the crate cover is 146 - 4L at $name", ({ m }) => {
    expect(crateLayout(m).cover).toBe(146 - 4 * m.line);
  });

  it("the crate cover is 90 / 110 / 90 at 2x / 3x / 4x pixel and 86 / 106 / 86 accessible", () => {
    expect([2, 3, 4].map((n) => crateLayout(textMetrics(n, "pixel")).cover)).toEqual([90, 110, 90]);
    expect([2, 3, 4].map((n) => crateLayout(textMetrics(n, "accessible")).cover)).toEqual([86, 106, 86]);
  });

  it("the capacities and the entries per page are those of the table in design.md R3-7", () => {
    const at = (scale: number, face: Face) => textMetrics(scale, face);
    const capacities = (face: Face) =>
      [2, 3, 4].map((scale) => [sleeveCapacity(at(scale, face)), historyCapacity(at(scale, face), null)]);

    // 2x, 3x and 4x pixel: open sleeve 147, 167, 147 and history 167, 182, 167 (the sleeve was 131, 156, 131 before R5-4: it
    // gives up a key row and a gap and takes 2 + 2 px of air, so L + 2 more)
    expect(capacities("pixel")).toEqual([
      [147, 167],
      [167, 182],
      [147, 167],
    ]);
    // accessible: 143, 163, 143 and 164, 179, 164 (it was 126, 151, 126); both are 203 - 4L
    expect(capacities("accessible")).toEqual([
      [143, 164],
      [163, 179],
      [143, 164],
    ]);
  });

  it("history holds 9 entries per page at 2x and 15 at 3x in the pixel face, 8 and 14 in the accessible one", () => {
    const first = (scale: number, face: Face = "pixel") => {
      const m = textMetrics(scale, face);
      const items = Array.from({ length: 50 }, (_, n) => n);
      const pages = paginate([{ key: "plays", items }], historyCapacity(m, null), {
        heading: m.line,
        row: m.entry,
      });
      return pages[0]![0]!.items.length;
    };

    expect(first(2)).toBe(9);
    expect(first(3)).toBe(15);
    expect(first(4)).toBe(9);
    expect(first(2, "accessible")).toBe(8);
    expect(first(3, "accessible")).toBe(14);
    expect(first(4, "accessible")).toBe(8);
  });

  it("Settings is 275 high, ends where the shelf panel does, and its rows, Close included, fit in both faces", () => {
    const settings = panelRects.settings;

    expect(settings.h).toBe(275);
    expect(settings.y + settings.h).toBe(layers.shelf.y + layers.shelf.h);
    expect(settingsInner().h).toBe(267);
    for (const { m } of CASES) {
      expect(settingsRows(m, true)).toBeLessThanOrEqual(settings.h - 8);
    }
  });
});

describe("every block's wrapLines fits", () => {
  const SCREENS: Screen[] = [
    { kind: "loading" },
    { kind: "checking" },
    { kind: "waiting" },
    { kind: "connect" },
    { kind: "ended" },
    { kind: "unknown_client_id" },
    { kind: "terms" },
    { kind: "terms", noBrowser: true },
    { kind: "start" },
    ...([1, 2, 3, 4] as const).map((step): Screen => ({ kind: "step", step })),
    ...([1, 2] as const).map((page): Screen => ({ kind: "help", page })),
    ...([undefined, "yes", "no"] as const).flatMap((copied): Screen[] => [
      { kind: "help", page: 1, copied },
      { kind: "help", page: 1, noBrowser: true, copied },
    ]),
    ...([undefined, "yes", "no"] as const).flatMap((copied): Screen[] => [
      { kind: "step", step: 3, copied },
      { kind: "step", step: 1, noBrowser: true, copied },
    ]),
    ...[false, true].flatMap((change): Screen[] => [
      { kind: "box", failure: null, change },
      ...ERROR_CODES.filter(isBoxFailure).map((failure): Screen => ({ kind: "box", failure, change })),
    ]),
    ...ERROR_CODES.map((code): Screen => ({ kind: "failure", code, again: "connect" })),
    { kind: "failure", code: "CREDENTIAL_STORE", again: "logout" },
  ];

  /** The height of a page of the session screen, block by block: 5 art px between blocks. */
  const height = ({ body, band, note, copy, box, keys, second, lit, foot, logo }: ScreenPage, m: TextMetrics) =>
    (logo ? Math.max(m.line, LOGO_ROWS) : m.line) +
    5 +
    // a band takes 3 art px at each side and 2 above and below
    wrapLines(body, band ? WIDTH - 6 : WIDTH, m) * m.line +
    (band ? 4 : 0) +
    (note ? 5 + wrapLines(note, WIDTH, m) * m.line : 0) +
    // the slip: its rows, 2 art px of padding and 1 of border around them
    (copy ? 5 + copy.length * m.line + 6 : 0) +
    // the box: two lines and 6 art px
    (box ? 5 + 2 * m.line + 6 : 0) +
    (keys ? 5 + 1 + m.key + 1 : 0) +
    // a second row of keys, 4 under the first
    (second ? 4 + m.key : 0) +
    // "Copied" stands under the row when two keys share it
    (copy && keys!.length > 1 ? 5 + m.line : 0) +
    // the drawing: 66, over the bottom keys
    (lit ? 5 + SKETCH_HEIGHT : 0) +
    (foot ? 5 + m.key + 1 : 0);

  it.each(CASES)("every page of the session screen fits the panel, its heading and keys on one row, at $name", ({ m }) => {
    for (const screen of SCREENS) {
      const page = pageFor(screen);
      const name = `${page.heading}: ${page.body}`;

      expect(height(page, m), name).toBeLessThanOrEqual(HEIGHT);
      // the heading and "3 of 5" share one row
      const count = page.step ? 4 + m.width(`${page.step} of ${page.of ?? 5}`) : 0;
      // the logo takes the place of the name, 71 art px wide
      const words = page.logo ? m.width(page.heading.replace("Elepé", "")) + 71 : m.width(page.heading);
      expect(words + count, name).toBeLessThanOrEqual(WIDTH);
      // the two keys of a row under the text, 4 art px apart
      const under = (page.keys ?? []).reduce((sum, key) => sum + keyWidth(m, key.label) + 4, -4);
      expect(under, name).toBeLessThanOrEqual(WIDTH);
      const next = (page.second ?? []).reduce((sum, key) => sum + keyWidth(m, key.label) + 4, -4);
      expect(next, name).toBeLessThanOrEqual(WIDTH);
      // "Copied" stands beside a key that has its row to itself
      if (page.copy && page.keys!.length === 1) expect(under + 4 + m.width("Copied"), name).toBeLessThanOrEqual(WIDTH);
      // a row of the slip is never wrapped
      for (const row of page.copy ?? []) expect(m.width(row) + 6, row).toBeLessThanOrEqual(WIDTH);
      // the keys of a bottom row, 4 art px apart at least
      const bottom = [page.foot?.left, ...(page.foot?.right ?? [])].filter((key) => key !== undefined);
      const row = bottom.reduce((sum, key) => sum + keyWidth(m, key.label) + 4, -4);
      expect(row, name).toBeLessThanOrEqual(WIDTH);
      for (const key of [...(page.keys ?? []), ...(page.second ?? []), ...bottom]) {
        expect(keyWidth(m, key.label), key.label).toBeLessThanOrEqual(WIDTH);
      }
    }
  });

  it.each(CASES)("the words of each drawing stay inside it at $name", ({ m }) => {
    for (const rows of Object.values(SKETCH_WORDS)) {
      // they start at 70 of the 172, and their rows fit the 66 with 1 above and below
      for (const row of rows) expect(70 + m.width(row), row).toBeLessThanOrEqual(WIDTH);
      expect(rows.length * m.line + 2, rows.join()).toBeLessThanOrEqual(SKETCH_HEIGHT);
    }
  });

  /** The rows a text takes when it breaks between any two characters, as the box does. */
  const brokenRows = (text: string, width: number, m: TextMetrics) =>
    [...text].reduce(
      ({ rows, used }, character) => {
        const next = used + m.width(character);
        return next > width ? { rows: rows + 1, used: m.width(character) } : { rows, used: next };
      },
      { rows: 1, used: 0 },
    ).rows;

  it.each(CASES)("a whole Client ID takes the two rows of the box, inside the panel, at $name", ({ m }) => {
    const inner = boxWidth(m) - 6;
    const widest = [..."0123456789abcdefABCDEF"].sort((a, b) => m.width(b) - m.width(a))[0]!;

    expect(boxWidth(m)).toBeLessThanOrEqual(WIDTH);
    expect(brokenRows("0123456789abcdef0123456789abcdef", inner, m)).toBe(2);
    expect(brokenRows(widest.repeat(32), inner, m)).toBe(2);
  });

  it.each(CASES)("the shelf, history and sleeve messages, worst case, fit the panel at $name", ({ m }) => {
    const lines = (text: string) => wrapLines(text, WIDTH, m) * m.line;
    const stale = "Showing your saved shelf. It has not been refreshed yet.";
    const empty = "Your shelf is empty. Save an album in Spotify and it will appear here.";
    const nothing =
      "Nothing has been played yet. Albums you hear in full and the tracks you play will appear here.";
    const worst = LONG_MESSAGES[0]!;

    // an empty shelf: a status line, Try again, the copy and the History key
    expect(lines(stale) + m.key + lines(empty) + m.key + 3 * m.gap).toBeLessThanOrEqual(HEIGHT);
    // a shelf that failed to load: the message, Try again and the History key
    expect(lines(worst) + 2 * m.key + 2 * m.gap).toBeLessThanOrEqual(HEIGHT);
    // the history with nothing in it, or that could not be read: Back, heading, copy, Try again
    expect(m.key + m.line + lines(nothing) + 3 * m.gap).toBeLessThanOrEqual(HEIGHT);
    expect(m.key + m.line + lines(worst) + m.key + 3 * m.gap).toBeLessThanOrEqual(HEIGHT);
    // a sleeve that could not open: the message and Close
    expect(lines(worst) + m.key + m.gap).toBeLessThanOrEqual(HEIGHT);
  });

  it.each(CASES)("the empty shelf of a quota pause fits the panel, with both keys, at $name", ({ m }) => {
    // the paragraph wraps and stays still; over it the turntable's Try again, under it the History key
    const lines = wrapLines(PAUSED_EMPTY_TEXT, WIDTH, m);

    expect(lines).toBeGreaterThan(0);
    expect(lines * m.line + 2 * m.key + 3 * m.gap).toBeLessThanOrEqual(HEIGHT);
  });

  it("counts a long copy over more lines in a narrower box (the check itself)", () => {
    const m = textMetrics(2, "accessible");

    expect(wrapLines(LONG_MESSAGES[0]!, WIDTH, m)).toBeGreaterThan(wrapLines(LONG_MESSAGES[0]!, 2 * WIDTH, m));
  });
});

describe("every key row fits 172 or 84 px", () => {
  const PAGE_STATUS = "Page 99 of 99";

  it.each(CASES)("the keys of the panel fit 172 art px at $name", ({ m, scale }) => {
    const key = (label: string) => keyWidth(m, label);
    const logo = Math.ceil((markHeight(scale) * MARK_RATIO) / scale);
    const rows: [string, number[]][] = [
      ["crate row 1", [key("<"), key(">"), key("History"), key("Try again")]],
      ["crate row 2", [key("Put on the turntable")]],
      ["sleeve keys", [key("Close"), key("Put it on"), logo]],
      ["history back", [key("Back to the shelf")]],
      ["pager", [key("<"), m.width(PAGE_STATUS), key(">")]],
      ["sides pager", [key("<"), m.width("Sides 9 of 9"), key(">")]],
      ["back pager keys", [key("<"), key(">"), key("Close"), logo]],
      ["confirm", [key("Cancel"), key("Confirm")]],
      // the paged question's key row: the paging keys before Cancel and Confirm (G3 round 2, R2-2; R5-12)
      ["question keys", [key("<"), key(">"), key("Cancel"), key("Confirm")]],
      ["accessible font off", [key("Accessible font Off")]],
      ["accessible font on", [key("Accessible font On")]],
      ["crt off", [key("CRT effect Off")]],
      ["crt on", [key("CRT effect On")]],
      ["log out", [key("Log out")]],
      ["client id", [key(SETTINGS_ROW)]],
      ["close settings", [key("Close")]],
    ];

    for (const [name, widths] of rows) expect(rowWidth(m, widths), name).toBeLessThanOrEqual(WIDTH);
  });

  it.each(CASES)("the side keys of 12 sides, a disc to a row, fit 172 art px at $name", ({ m }) => {
    const letters = sides.map((side) => keyWidth(m, side.label));

    expect(rowWidth(m, [Math.max(...letters), Math.max(...letters)])).toBeLessThanOrEqual(WIDTH);
    expect(sleeveBackLayout(sides, m).rows).toBeLessThanOrEqual(MAX_SIDE_ROWS);
  });

  // A pin (R2-D11): a record has at most four sides, A to D, and `sideKeyWidth`
  // already counts those letters, so no code changed; this holds the line.
  it.each(CASES)("a four-side record lays its side keys on one row and one page at $name", ({ m }) => {
    const four = sides.slice(0, 4);

    expect(sideKeyPages(four, m)).toEqual({ pages: [[1, 2]], rows: 1 });
    expect(sleeveBackLayout(four, m).rows).toBe(1);
  });

  it.each(CASES)("the keys of the strip fit 84 art px at $name", ({ m }) => {
    const key = (label: string) => keyWidth(m, label);
    const rows: [string, number[]][] = [
      ["play and back", [ICON_KEY, ICON_KEY]],
      ["pause", [ICON_KEY]],
      ["flip and back", [key("Flip"), ICON_KEY]],
      ["another disc and back", [key("Side D"), ICON_KEY]],
    ];

    for (const [name, widths] of rows) expect(rowWidth(m, widths), name).toBeLessThanOrEqual(STRIP);
  });
});

describe("the history's Try again key (alone, and over the lists)", () => {
  const css = readFileSync(fileURLToPath(new URL("./features/history/history.css", import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

  it.each(CASES)("is as wide as its words in whole art px, narrower than the column that holds it, at $name", ({ m }) => {
    // Both columns that hold it (the panel and the pager's region) would stretch it without this.
    expect(css).toMatch(/\.history__action\s*\{[^}]*align-self:\s*flex-start/);

    const width = drawnKeyWidth("Try again", m);
    expect(Number.isInteger(width)).toBe(true);
    expect(width).toBeGreaterThanOrEqual(keyWidth(m, "Try again"));
    expect(width).toBeLessThan(WIDTH);
  });
});

describe("every history entry fits one line", () => {
  /** The 24-hour times of today the screen can show, the widest digits among them. */
  const TODAY = new Date("2026-12-12T16:00:00Z");
  const MONTHS = Array.from({ length: 12 }, (_, month) =>
    new Date(Date.UTC(2025, month, 28, 12, 30)).toISOString(),
  );
  /** The gap between title and time, and the room left for a title, in art px. */
  const ENTRY_GAP = 2;
  const TITLE_ROOM = 20;

  it.each(CASES)(
    "every history entry stays one line at $name: the widest short time, the 2 art px gap and 20 art px for a title fit 172",
    ({ m }) => {
      const forms = [
        ...MONTHS.map((at) => shortPlayedAt(at, "UTC", TODAY)),
        ...["2026-12-12T23:59:00Z", "2026-12-12T20:08:00Z", "2026-12-12T09:27:00Z"].map((at) =>
          shortPlayedAt(at, "UTC", TODAY),
        ),
      ];
      const widest = Math.max(...forms.map((form) => Math.ceil(m.tabularWidth(form))));

      // twelve dates of another year, and the times of today, none longer than "Mmm 28, 2025"
      expect(forms.slice(0, 12).every((form) => /^[A-Z][a-z]{2} 28, 2025$/.test(form))).toBe(true);
      expect(widest + ENTRY_GAP + TITLE_ROOM, forms.join(" | ")).toBeLessThanOrEqual(WIDTH);
    },
  );

  it.each(CASES)("every date of a year, this one or another, fits its row as it is drawn at $name", ({ m }) => {
    const days = Array.from({ length: 365 }, (_, day) => new Date(Date.UTC(2025, 0, 1 + day, 12)).toISOString());
    // Seen from the same year a date has no year ("Nov 11"); seen from a later one it does ("Nov 11, 2025").
    const dates = ["2025-12-31T23:00:00Z", "2026-12-12T16:00:00Z"].flatMap((now) =>
      days.map((at) => shortPlayedAt(at, "UTC", new Date(now))),
    );

    expect(dates).toContain("Nov 11, 2025");
    for (const date of dates) {
      expect(Math.ceil(m.tabularWidth(date)) + ENTRY_GAP + TITLE_ROOM, date).toBeLessThanOrEqual(WIDTH);
    }
  });
});

describe("the question's rows", () => {
  /** The side letters the question can name: A to X, the most a record of twelve discs has. */
  const LETTERS = Array.from({ length: 24 }, (_, index) => String.fromCharCode(65 + index));

  it.each(CASES)("the second row of the question fits one row of the card at $name, so it runs no marquee", ({ m }) => {
    expect(m.width(QUESTION_CONSEQUENCE), QUESTION_CONSEQUENCE).toBeLessThanOrEqual(WIDTH);
  });

  it.each(CASES)("the paged question keeps the room reserved: its two rows, its key row and two gaps equal the bottom region at $name", ({ m }) => {
    // a pin: the bottom region was reserved at 2L + 2G + K for this very question
    expect(2 * m.line + m.key + 2 * m.gap).toBe(bottomRegion(m));
  });

  it.each(CASES)("the first row of the side question fits one row at $name for every side letter A to X", ({ m }) => {
    for (const letter of LETTERS) {
      expect(m.width(sideQuestion(letter)), sideQuestion(letter)).toBeLessThanOrEqual(WIDTH);
    }
  });
});

describe("the display's two rows", () => {
  it.each(CASES)("every fault message and todo fits one row without moving at $name", ({ m }) => {
    for (const fault of FAULTS) {
      const { message, todo } = describeFault(fault);

      expect(m.width(message), `${fault} message`).toBeLessThanOrEqual(displayInner().w);
      expect(m.width(todo), `${fault} todo`).toBeLessThanOrEqual(displayInner().w);
    }
  });

  it.each(CASES)("both rows of each lost connection fit one row, so neither moves, at $name", ({ m }) => {
    const pairs = Object.values(LOST_SESSION_ROWS);

    expect(pairs).toHaveLength(3);
    for (const text of pairs.flat()) expect(m.width(text), text).toBeLessThanOrEqual(displayInner().w);
  });

  it.each(CASES)("every idle and loading row 2 fits one row, so it runs no marquee, at $name", ({ m }) => {
    for (const text of [IDLE_TEXT, LOADING_TEXT]) {
      expect(m.width(text), text).toBeLessThanOrEqual(displayInner().w);
    }
  });

  it.each(CASES)("both rows of an empty platter while not connected fit 171 art px at $name, so neither runs a marquee", ({ m }) => {
    expect(displayInner().w).toBe(171);
    for (const text of [headingFor({ kind: "idle", notice: null }).text, CONNECT_FIRST_TEXT]) {
      expect(m.width(text), text).toBeLessThanOrEqual(displayInner().w);
    }
  });

  it.each(CASES)("the hint fits row 2 at $name, so it runs no marquee", ({ m }) => {
    expect(m.width(LIFT_FIRST_TEXT), LIFT_FIRST_TEXT).toBeLessThanOrEqual(displayInner().w);
  });

  it("the vocabulary check passes on the hint copy: it says needle and never queue or playlist", () => {
    for (const copy of [LIFT_FIRST_TEXT, LIFT_FIRST_DESCRIPTION]) {
      expect(copy).toMatch(/needle/i);
      expect(copy).not.toMatch(/playlist|queue/i);
    }
  });

  it.each(CASES)("every phase line fits row 2 at $name, so the heading runs no marquee", ({ m }) => {
    const record = (phase: TurntableSnapshot["phase"], side: number): TurntableViewState => ({
      kind: "record",
      snapshot: snapshot({ phase, side }),
      at: 0,
      sides: fourSides,
      notice: null,
    });
    const states: TurntableViewState[] = [
      ...["cued", "playing", "needle_up", "runout"].flatMap((phase) =>
        [0, 1, 2, 3].map((side) => record(phase as TurntableSnapshot["phase"], side)),
      ),
      { kind: "loading" },
      { kind: "idle", notice: null },
      { kind: "stopped", message: "It stopped." },
      { kind: "error", message: "It failed.", retryable: true },
    ];
    const headings = states.map((state) => headingFor(state).text);

    expect(headings).toContain("Playing side D");
    expect(headings).toContain("Needle up on side D");
    expect(headings).toContain("Side D has run out");
    expect(headings).toContain("Side D on the platter");
    for (const text of headings) expect(m.width(text), text).toBeLessThanOrEqual(displayInner().w);
  });
});

describe("the crate's status line during a quota pause", () => {
  it.each(CASES)("fits without moving at $name", ({ m }) => {
    expect(m.width(PAUSED_STATUS_TEXT), PAUSED_STATUS_TEXT).toBeLessThanOrEqual(WIDTH);
  });
});

describe("at 1x nothing scrolls and the display rows clip with an ellipsis", () => {
  const css = (path: string) =>
    readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("the display rows clip with an ellipsis and no box scrolls", () => {
    const m = textMetrics(1, "pixel");
    const message = describeFault("no_device").message;

    // two lines of the smallest crisp size do not fit the display, and a fault is wider than a row
    expect(displayRows(m).total).toBeGreaterThan(displayInner().h);
    expect(m.width(message)).toBeGreaterThan(displayInner().w);
    // what does not fit ends in an ellipsis on one line ...
    expect(css("./components/marquee.css")).toMatch(/text-overflow:\s*ellipsis/);
    expect(css("./components/marquee.css")).toMatch(/white-space:\s*nowrap/);
    // ... and every box that holds it clips instead of scrolling
    expect(css("./components/atoms.css")).toMatch(/\.display__body\s*\{[^}]*overflow:\s*hidden/);
    expect(css("./components/atoms.css")).toMatch(/\.display\s*\{[^}]*overflow:\s*hidden/);
    expect(css("./components/atoms.css")).toMatch(/\.panel\s*\{[^}]*overflow:\s*hidden/);
    expect(css("./styles/device.css")).toMatch(/\.device\s*\{[^}]*overflow:\s*hidden/);
  });

  it("the panels still page at 1x: every page holds at least one entry and none is lost", () => {
    const m = textMetrics(1, "pixel");
    const pages = paginate(historyGroups(heard, plays, EMPTY), historyCapacity(m, null), {
      heading: m.line,
      row: m.entry,
    });

    expect(countItems(pages)).toBe(HEARD + PLAYS);
    for (const page of pages) expect(page.reduce((n, group) => n + group.items.length, 0)).toBeGreaterThanOrEqual(1);
  });
});

describe("the side counter on the plate (R2-D4)", () => {
  // The glass is the `speedPlate` rect less the outline: 1 art px at the top and left, 2 at the bottom and right.
  const { speedPlate } = layers;
  const GLASS = { x: 1, y: 1, w: speedPlate.w - 3, h: speedPlate.h - 3 };
  const css = readFileSync(fileURLToPath(new URL("./features/turntable/turntable.css", import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const textRule = /\.plate__text\s*\{([^}]*)\}/.exec(css)![1]!;
  const art = (property: string) =>
    Number(new RegExp(`${property}:\\s*calc\\((\\d+) \\* var\\(--px, 1px\\)\\)`).exec(textRule)![1]);
  const TOP = art("top");

  const font = create(readFileSync(fileURLToPath(new URL("./assets/fonts/plate/plate-digits.otf", import.meta.url))));
  /** The art px a string advances in the plate font, one pixel of air after every glyph included. */
  const advance = (text: string) =>
    [...text].reduce((sum, char) => sum + font.glyphForCodePoint(char.codePointAt(0)!).advanceWidth / 100, 0);
  /** The lit width: the last glyph's air after it is not ink. */
  const ink = (text: string) => advance(text) - 1;
  const clock = (ms: number, total = ms) => ({ elapsedMs: ms, totalMs: total });
  const minutes = (m: number, s = 0) => (m * 60 + s) * 1000;
  /** The free glass columns at each end of what the plate draws, from the layout the component uses. */
  const air = (elapsed: number, total: number) => {
    const state = clock(elapsed, total);
    const left = plateLayout(state)!.textX;
    return [left, GLASS.w - left - ink(plateText(state))] as const;
  };

  it("measures the way the font does: the layout's widths are the font's advances, less the last glyph's air", () => {
    for (const text of ["", "0", ":", "/", "0:17", "4:48/4:48", "15:08/15:08", "99:59/99:59", "100:00", "9999:59"]) {
      expect(inkWidth(text), text).toBe(text === "" ? 0 : ink(text));
    }
  });

  it('the worst counter, "15:08/15:08", is 39 art px and leaves 2 art px each side in the 43 px glass', () => {
    expect(GLASS.w).toBe(43);
    expect(ink("15:08/15:08")).toBe(39);
    expect(air(minutes(15, 8), minutes(15, 8))).toEqual([2, 2]);
    expect(advance("15:08/15:08")).toBe(
      [..."15:08/15:08"].reduce((sum, char) => sum + (PLATE_GLYPHS as Record<string, string[]>)[char]![0]!.length + 1, 0),
    );
  });

  it.each([
    ["99:59/99:59", minutes(99, 59), minutes(99, 59)],
    ["0:00/99:59", 0, minutes(99, 59)],
    ["999:59 alone", minutes(999, 59), minutes(999, 59)],
    ["9999:59 alone", minutes(9999, 59), minutes(9999, 59)],
    ["0:00 of 100 minutes, alone", 0, minutes(100)],
  ])("every counter the plate can draw fits the glass, centred on its worst case: %s", (_name, elapsed, total) => {
    const [left, right] = air(elapsed, total);

    expect(plateText(clock(elapsed, total)).length).toBeGreaterThan(0);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeGreaterThanOrEqual(0);
  });

  it("a side shows both numbers up to 99:59 and still fits: the worst of it leaves 2 px at each end of 39", () => {
    expect(air(minutes(99, 59), minutes(99, 59))).toEqual([2, 2]);
  });

  it("a side of 100 minutes or more shows the elapsed time alone, which is what keeps it in the glass", () => {
    expect(plateText(clock(0, minutes(100)))).toBe("0:00");
    expect(ink("100:00/100:00")).toBeGreaterThan(GLASS.w);
  });

  it.each([1, 2, 3, 4])("the plate text is 5 art px tall, a whole number of device px at %ix", (scale) => {
    expect(textRule).toMatch(/font-size:\s*calc\(5 \* var\(--px, 1px\)\)/);
    expect(5 * scale).toBe(Math.round(5 * scale));
    for (const rows of Object.values(PLATE_GLYPHS as Record<string, string[]>)) expect(rows).toHaveLength(5);
    expect(font.unitsPerEm).toBe(500);
    expect(font.ascent).toBe(500);
  });

  it("the text rows 4 to 8 never meet the glint rows 1 to 3 and 10 to 12", () => {
    const first = TOP - GLASS.y;
    const textRows = Array.from({ length: 5 }, (_, i) => first + i);
    const canvas = plateFrame.draw({ layers });
    const glintRows = new Set(
      frameReader(canvas, speedPlate.w, 0)
        .opaque()
        .map((point) => Number(point.split(",")[1]) - GLASS.y),
    );

    expect(textRows).toEqual([4, 5, 6, 7, 8]);
    expect([...glintRows].sort((a, b) => a - b)).toEqual([1, 2, 3, 10, 11, 12]);
    for (const row of textRows) expect(glintRows.has(row), `row ${row}`).toBe(false);
    expect(textRows.at(-1)! + 1 + GLASS.y).toBeLessThanOrEqual(speedPlate.h - 2);
  });
});
