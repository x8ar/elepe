# GNU Unifont (vendored)

`unifont-18.0.01.otf` is GNU Unifont 18.0.01, the Basic Multilingual Plane build, from
<https://unifoundry.com/pub/unifont/unifont-18.0.01/font-builds/>. It is the fallback face for
characters the main pixel face lacks (Cyrillic, Greek, CJK). The webview downloads it from the app
itself, and only when a glyph needs it.

The font files are dual-licensed under the SIL Open Font License 1.1 and the GNU GPL v2 or later with
the font embedding exception. This app uses them under the OFL; its text is in `OFL-1.1.txt` (copied
from the Unifont 18.0.01 source package). The font is used unmodified.

To update: replace the `.otf` with the new release's build, update the file name in
`ui/src/styles/base.css` and in `ui/src/styles/fonts.test.ts`, and replace the licence text if it changed.
