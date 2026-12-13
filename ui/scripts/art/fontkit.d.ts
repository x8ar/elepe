// The part of `fontkit` (which ships no types) that the font tests read.
declare module "fontkit" {
  export interface Glyph {
    id: number;
    name: string;
    advanceWidth: number;
    path: { commands: { command: string; args: number[] }[] };
  }

  export interface Font {
    familyName: string;
    unitsPerEm: number;
    ascent: number;
    descent: number;
    numGlyphs: number;
    characterSet: number[];
    head: { created: number[]; modified: number[] };
    getGlyph(id: number): Glyph;
    glyphForCodePoint(codePoint: number): Glyph;
  }

  export function create(buffer: Uint8Array): Font;
}
