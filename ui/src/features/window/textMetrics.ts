import { TEXT_AREA_ART_HEIGHT, textSize } from "./textSize";

/** Which of the two faces the text is set in: the preference `accessibleFont`. */
export type Face = "pixel" | "accessible";

/** The advance width of U+0020 to U+00FF in one face, in font units. */
export interface FaceAdvances {
  unitsPerEm: number;
  /** The advance of every digit drawn with tabular figures; absent in a face that has none. */
  tabularDigit?: number;
  /** Index `i` is the character `U+0020 + i`. */
  advances: number[];
}

/** One key's border and padding, top and bottom, in art pixels (`.pixel-button`). */
export const KEY_CHROME = 4;

/** A key's border and padding to the left and right of its label, in art pixels (`.pixel-button`). */
export const KEY_SIDE_CHROME = 6;

/** A panel's border and padding on each side, in art pixels (`.panel`): its inner box is the rect less twice this. */
export const PANEL_EDGE = 4;

/** An entry's air above its text and the one-pixel rule below it. */
export const ENTRY_CHROME = 2;

/** The space between two rows or blocks, in art pixels. */
export const GAP = 2;

/**
 * The width of a key that holds the word `text`, in whole art pixels: the word rounded up and the
 * key's border and padding. A key as wide as its word would end at a fraction of an art pixel (the
 * Flip key at 22.667), so its edge would fall between device pixels; rounded up it lands on the grid.
 */
export function keyWidth(text: string, m: Pick<TextMetrics, "width">): number {
  return Math.ceil(m.width(text)) + KEY_SIDE_CHROME;
}

/** The first character of the advance tables. */
const FIRST = 0x20;

// The tables come from the shipped fonts: edit nothing between the markers.
// BEGIN GENERATED ADVANCES (ui/scripts/text-metrics.mjs; run `pnpm -C ui metrics`, do not edit)
export const ADVANCES: Record<Face, FaceAdvances> = {
  pixel: {
    unitsPerEm: 1000,
    advances: [
      380, 266, 304, 494, 646, 760, 570, 152, 380, 380, 418, 532, 190, 380, 190, 418,
      570, 494, 646, 608, 684, 570, 646, 570, 646, 646, 266, 228, 532, 532, 532, 532,
      836, 608, 646, 684, 684, 608, 570, 684, 684, 228, 608, 608, 570, 760, 646, 684,
      608, 760, 646, 646, 608, 684, 608, 912, 608, 532, 684, 342, 418, 342, 418, 532,
      266, 570, 570, 532, 570, 532, 380, 608, 570, 380, 342, 532, 380, 760, 570, 532,
      570, 570, 456, 494, 380, 532, 494, 760, 494, 532, 570, 418, 228, 418, 570, 1000,
      1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
      1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
      380, 266, 532, 570, 570, 532, 228, 570, 304, 798, 418, 532, 494, 0, 608, 342,
      380, 532, 418, 418, 266, 608, 532, 190, 342, 304, 380, 532, 760, 760, 836, 532,
      608, 608, 608, 608, 608, 608, 836, 684, 608, 608, 608, 608, 228, 228, 228, 228,
      684, 646, 684, 684, 684, 684, 684, 494, 684, 684, 684, 684, 684, 532, 608, 570,
      570, 570, 570, 570, 570, 570, 912, 532, 532, 532, 532, 532, 380, 380, 380, 380,
      532, 570, 532, 532, 532, 532, 532, 532, 532, 532, 532, 532, 532, 532, 570, 532,
    ],
  },
  accessible: {
    unitsPerEm: 1000,
    tabularDigit: 639,
    advances: [
      280, 281, 301, 655, 594, 927, 705, 160, 300, 300, 433, 602, 205, 368, 205, 377,
      648, 402, 549, 574, 614, 583, 598, 510, 615, 598, 205, 205, 553, 602, 553, 520,
      780, 626, 619, 656, 673, 567, 548, 710, 690, 414, 510, 627, 539, 820, 689, 727,
      601, 753, 618, 596, 558, 690, 589, 840, 623, 595, 607, 315, 377, 315, 552, 396,
      268, 526, 566, 500, 564, 539, 311, 560, 546, 278, 254, 490, 239, 841, 546, 552,
      566, 576, 340, 471, 324, 536, 441, 654, 461, 429, 460, 319, 233, 319, 555, 1000,
      1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
      1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
      280, 281, 500, 586, 580, 595, 233, 530, 425, 798, 371, 562, 602, 348, 798, 382,
      352, 579, 382, 383, 268, 555, 508, 235, 291, 256, 381, 562, 826, 812, 868, 520,
      626, 626, 626, 626, 626, 626, 998, 656, 567, 567, 567, 567, 414, 414, 414, 414,
      712, 689, 727, 727, 727, 727, 727, 528, 727, 690, 690, 690, 690, 595, 576, 597,
      526, 526, 526, 526, 526, 526, 874, 500, 539, 539, 539, 539, 278, 278, 278, 278,
      567, 546, 552, 552, 552, 552, 552, 602, 552, 536, 536, 536, 536, 429, 566, 429,
    ],
  },
};
// END GENERATED ADVANCES

/** What the layout needs to know about the text at one scale and face. Lengths are art pixels. */
export interface TextMetrics {
  /** The height of one line of text. */
  line: number;
  /** A key: a line, a border and a padding. */
  key: number;
  /** A list entry: a line, air and a rule. */
  entry: number;
  /** The space between rows. */
  gap: number;
  /** The width of `text` in one line; a character outside the tables is one em. */
  width(text: string): number;
  /** The width of `text` as it is drawn with tabular figures (`tabular-nums`, as on a time or a date). */
  tabularWidth(text: string): number;
}

/**
 * The text metrics at art scale `scale` for `face`: the line from rule T-B
 * (`textSize`), the key, entry and gap built on it, and a width function over
 * the advance tables. Pure arithmetic, never a DOM measurement.
 */
export function textMetrics(scale: number, face: Face): TextMetrics {
  const size = textSize(scale, TEXT_AREA_ART_HEIGHT * scale);
  const fontPx = face === "pixel" ? size.fontSize : size.accessibleFontSize;
  const line = face === "pixel" ? size.linePixel : size.lineAccessible;
  const { unitsPerEm, tabularDigit, advances } = ADVANCES[face];
  const perUnit = fontPx / unitsPerEm / scale;
  const measure = (text: string, digit?: number) => {
    let total = 0;
    for (const character of text) {
      const tabular = digit !== undefined && character >= "0" && character <= "9";
      const units = tabular ? digit : (advances[character.codePointAt(0)! - FIRST] ?? unitsPerEm);
      total += units * perUnit;
    }
    return total;
  };

  return {
    line,
    key: line + KEY_CHROME,
    entry: line + ENTRY_CHROME,
    gap: GAP,
    width: (text) => measure(text),
    tabularWidth: (text) => measure(text, tabularDigit),
  };
}

/** The lines of one paragraph (no line break inside) in a box `boxWidth` wide. */
function paragraphLines(paragraph: string, boxWidth: number, m: TextMetrics): number {
  const space = m.width(" ");
  let lines = 1;
  let used = 0;
  for (const word of paragraph.split(" ")) {
    if (word === "") continue;
    const width = m.width(word);
    if (used > 0 && used + space + width > boxWidth) {
      lines += 1;
      used = 0;
    }
    used += (used > 0 ? space : 0) + width;
    // A word wider than the box is broken over as many lines as it needs.
    while (used > boxWidth) {
      lines += 1;
      used -= boxWidth;
    }
  }
  return lines;
}

/**
 * How many lines `text` takes in a box `boxWidth` art pixels wide, wrapping at
 * spaces and at line breaks. An empty text takes none; a box that holds
 * nothing takes an endless number.
 */
export function wrapLines(text: string, boxWidth: number, m: TextMetrics): number {
  if (text === "") return 0;
  if (!(boxWidth > 0)) return Number.POSITIVE_INFINITY;
  return text
    .split("\n")
    .reduce((total, paragraph) => total + paragraphLines(paragraph, boxWidth, m), 0);
}
