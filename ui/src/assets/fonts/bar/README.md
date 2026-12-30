# Bar Letters

`bar-letters.otf` is the font of the word beside the update key in the top bar.
It is generated from the glyphs in `ui/scripts/art/sheets/glyphs.mjs`
(`BAR_GLYPHS`) by `ui/scripts/art/fonts.mjs`: do not edit the file. Run
`pnpm -C ui font` to write it again, and `pnpm -C ui font:check` (also run by
CI) fails when the committed bytes differ from a fresh build.

It holds only the letters of "Update" and "What's new": 7 art pixels over the
line and 2 under it, 100 font units to the pixel, 900 to the em. Another word,
or another language, needs its letters drawn first.

The font carries no third-party font data, so there is no licence file.
