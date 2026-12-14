# Plate Digits

`plate-digits.otf` is the font of the side counter on the speed plate (R2-D4).
It is generated from the plate glyphs in `ui/scripts/art/sheets/glyphs.mjs`
(`PLATE_GLYPHS`) by `ui/scripts/art/plate-font.mjs`: do not edit the file. Run
`pnpm -C ui font` to write it again, and `pnpm -C ui font:check` (also run by
CI) fails when the committed bytes differ from a fresh build.

It holds the characters `0` to `9`, `:` and `/` only. Each lit pixel of a
glyph is one square contour of 100 font units, 500 units to the em (the glyphs
are 5 art pixels tall), and the header dates are fixed, so the bytes do not
depend on the clock.

The font carries no third-party font data, so there is no licence file. The
tool that writes it, `opentype.js` (MIT), is a development dependency and is
not shipped.
