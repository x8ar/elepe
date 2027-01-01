# Elepé — Design Brief

> **Status:** approved on 2026-10-08, with two open questions (base window size, icon and wordmark) to settle with the first mockup. Amended on 2026-10-09 with the gate G1 round 1 decisions (sleeve back, crate shelf, derived label, minimal record, spacing). Amended on 2026-10-09 with the gate G1 round 2 decisions (base size confirmed, text size, CRT on by default, settings panel, lowercase wordmark); the icon is still open. Written from the inspiration in `references/` (kept local), the maintainer's notes, and market research (2026-10-08). Visual work starts only after this brief is approved.

## 1. Essence

- **Feeling:** a small, well-built record player on the desk. Calm, tactile, deliberate.
- **It is:** a physical device drawn in pixel art. A neutral sage instrument that frames the one thing that matters: the record and its cover.
- **It is not:** a playlist app, a Spotify skin, a Winamp clone, a collage of retro effects, or a toy.
- **Guiding rule:** the device is neutral; the record brings the colour. Album covers, and the centre labels derived from them, are the only full-colour elements on screen.

## 2. Inspiration

What each reference contributes, and what is deliberately left out. The images stay local, so the borrowed ideas are described in words.

| Reference | What we take from it | What we leave out |
|-----------|----------------------|-------------------|
| Technics SL-1200 MK2 (the physical anchor) | S-shaped tonearm with counterweight and headshell; strobe dots on the platter rim; the pop-up target light over the needle; the large Start/Stop key and the 33/45 keys; a metal-grey chassis with a dark platter | The pitch slider and any other control that would do nothing (Spotify cannot vary speed) |
| Restricted palettes (2-bit grayscale, "the internet raised you") | The technique: four tones from one hue family, Game Boy style | Their exact colours |
| Winamp "crystal" skin | The physical-device feel; glass highlights on the top-left and bottom-right edges of displays; bevelled controls | Soft gradients (highlights are drawn as hard pixel steps); the playlist and equalizer windows |
| Winamp classic | The scrolling marquee for the title on the display | Its layout and skin culture |
| Dithered pixel art (Godzilla) | Dithering as the shading technique for the chassis, sleeves and static art | Live dithering on moving or rotating surfaces (it flickers) |
| CRT pixel-art UI | A subtle, static screen effect on the inner display only: `ink` scanlines below the text, on by default and easy to turn off | Barrel distortion on text; flicker; anything drawn over text |
| Geist Pixel | Pixel type that stays defined and readable | Chunky, hard-to-read bitmap fonts |
| Poolsuite FM | Proof that a throwback design can be the product; restraint and small footprint | Its outlined buttons (we use bevels) and its Miami colours |
| Yellow and magenta halftone | Nothing for v1 | The palette (breaks the four-tone budget) and the halftone (a print technique, not pixel) |
| Winamp equalizer | An idea for later: a simple equalizer drawn as turntable or amplifier knobs (post-v1, recorded in the proposal's Out of Scope) | Anything in v1 |

Market notes that shape this brief:

- No Windows Spotify client enforces vinyl sides or flipping (closest: Spinny, a CD widget; a 2015 Rainmeter skin).
- Listeners ask for albums in order, intentional listening and a history of what they finished.
- Stylized players are criticized for hidden window controls and poor legibility. Pixel-art players are praised when a readable font is available and the CRT filter can be turned off.

## 3. Window

- **Art grid:** everything is drawn on a pixel grid and shown only at whole-number scales (2x, 3x, 4x). The window picks the largest integer scale that fits the display, so pixels never blur at 125% or 150% Windows scaling.
- **Base size at 1x (art pixels):** 200 × 300, portrait, roughly the proportion of a record player seen from above with the sleeve beside it. Confirmed at gate G1 (2026-10-09).
- **Frame:** frameless, with the device's own top bar. Minimize and close are always visible and keyboard reachable. The window can be dragged by the top bar.
- **Corners and transparency:** the device body has stepped pixel corners; the area outside the body is transparent.
- **Spacing:** at least 3 to 4 art pixels of air between any text area and its border, and between top-bar buttons.
- **Sleeve bay:** about 90 × 90 art pixels; the keys beside it are smaller but stay readable and well spaced.
- **Display:** only the title (marquee), the time and notices. The track list lives on the back of the sleeve (section 6, screen 04).
- **Lines behind the sleeve back:** while the sleeve is out, one-art-pixel `shade` lines cross the background on every even row, the side counter and the empty bay included, so the deck does not look usable. The display, the sleeve and the platter stay clear, and the lines take no click. They come in with the sleeve (one row in four on its first step, one row in two after) and leave the same way; under reduced motion they appear and go at once. When the sleeve is followed by an action that draws its own lines ("Put back in the sleeve", a side of another disc, or the record taken off from elsewhere), they stay whole until that action's lines are whole, so the background does not blink. The wait is short: if the record is still on 1.5 s after the request, or the action does not run, they go: the deck is never left lined with the sleeve in the bay.
- **Top bar:** the wordmark, then a settings button, the always-on-top pin, minimize and close. No other buttons.
- **Always on top:** optional, off by default, toggled from the top bar.
- **Settings panel:** the settings button opens a panel over the display, the platter and everything under them, the volume fader and the keys included. It has one size, with or without a record on the platter, and nothing of the deck shows beside it. It holds the accessible-font toggle and the CRT toggle, and is where later settings go (for example custom designs). Escape closes it, and only it: what is under the panel stays as it was.
- **Preferences:** always on top, the accessible font and the CRT effect are remembered across restarts.
- **Wordmark:** live text, all lowercase: "elepé". The one exception is the heading of the welcome page, "Welcome to" and the small logo, drawn as a sprite (the 24 px app icon and "elepé"; approved 2027-01-01). Wherever the app shows its name to users (wordmark, window title), it is written in lowercase.

## 4. Palette

One hue family (sage), four tones. Every pixel of the device uses one of these four; dithering mixes neighbours to suggest in-between tones.

| Token | Hex | Used for |
|-------|-----|----------|
| `ink` | `#1c211d` | Outlines, the platter, text on light surfaces, the darkest shadow |
| `shade` | `#4b5747` | Shadows, pressed keys, the display background |
| `sage` | `#8e9a82` | The chassis body, idle keys |
| `mist` | `#dde3cf` | Highlights, glass glints, text on dark surfaces |

Contrast (WCAG 2.x):

| Pair | Ratio | Use |
|------|-------|-----|
| `mist` on `ink` | 12.4 | Body text on the display |
| `mist` on `shade` | 5.8 | Text on the display background |
| `ink` on `sage` | 5.5 | Labels on the chassis and keys |
| `ink` on `mist` | 12.4 | Text on light panels |
| `sage` on `ink` | 5.5 | Dimmed words on a dark ground |
| `sage` on `shade`, `mist` on `sage`, `ink` on `shade` | 2.1–2.6 | Never for text; shading and borders only |

- **The one exception:** album covers keep their own colours, and so do the centre labels derived from them (at most 3 colours extracted from the cover).
- **Focus ring:** a two-pixel `mist` and `ink` outline, visible on every surface.

## 5. Typography

| Role | Font | Size at 1x | License |
|------|------|------------|---------|
| Interface and display text | Geist Pixel (Square), bundled from the `geist` npm package (v1.7.2), not from Google Fonts | (1000 / 38) × k device px, see the text size rule below | OFL |
| Fallback for other scripts | GNU Unifont (16 px bitmap, covers nearly all of the Basic Multilingual Plane, including CJK, Cyrillic and Greek) | Same grid size | OFL 1.1 (dual-licensed with GPL-2.0+ and the font embedding exception since 13.0.04) |
| Accessible mode (toggle) | Atkinson Hyperlegible | Same cap height as the pixel font | OFL |

- A single pixel family for everything. Times and side lengths use its tabular figures; a second mono font would add noise.
- Coverage, checked on the bundled `GeistPixel-Square.woff2` (420 code points): complete Basic Latin and Latin-1, 113 of 128 Latin Extended-A. That covers Spanish and most Western European titles (Í, á, Ñ, é, ó, ö, ß, Ç, Œ, ł, ő, curly quotes, dashes and the ellipsis). It has no Cyrillic, Greek or CJK, so titles in those scripts fall back to the fallback font.
- The play, pause and back symbols (▶ ⏸ ◀) are not in the font. Interface icons are drawn as pixel art anyway, never typed as characters.
- Text is never distorted, blurred, dithered or placed under the CRT effect. The CRT scanlines sit below the text.
- Text size (set at gate G1): Geist Pixel Square is drawn on a 38-unit grid (1000 units per em), so one font pixel cannot equal one art pixel without blurring at odd scales. The text is rendered at (1000 / 38) × k device px, where k is the largest whole number of at least 1 whose cap height (19k device px) fits the text area. Every glyph edge lands on a whole device pixel. Atkinson Hyperlegible is sized to the same cap height.

## 6. Screens and states

| # | State | Description |
|---|-------|-------------|
| 01 | Connect (first run) | The device is closed, its display asks to connect Spotify. One key: Connect |
| 02 | Spotify not open | The display explains that the Spotify app must be open to play; nothing else changes |
| 03 | Shelf | A crate the listener flips through: one large cover at a time, like digging in a record-store bin; covers in full colour |
| 04 | Sleeve | The chosen album: the cover in the bay and "Put on the turntable". Pressing the sleeve pulls it out and turns it over: its back lists the sides grouped by disc, with the tracks of each side (04b) |
| 05 | Turntable — cued | Record on the platter, tonearm on its rest, sides and grooves to choose |
| 06 | Turntable — playing | Platter turning (strobe dots move), tonearm on the record, marquee shows the title |
| 07 | Needle up | Tonearm lifted, target light on, platter still; choosing another place asks first |
| 08 | Runout | Needle in the runout groove; "Turn the record over" (or "Put on side C") first |
| 09 | Last side | No flip; the sides and "Put back in the sleeve" remain |
| 10 | Back to the sleeve | The record slides back; the shelf returns |
| 11 | Listening history | "Heard in full" and "Recently played", read like liner notes on the device |
| 12 | Offline / session expired | The display states the problem and the one action that fixes it |

## 7. Motion and sound

| Moment | Behavior |
|--------|----------|
| Record slides out of sleeve | Short horizontal slide in whole-pixel steps |
| Needle drop / lift | The tonearm swings and lowers in a few frames; the target light turns on when lifted |
| Sleeve pull-out | Pressing the sleeve in the bay pulls it out, enlarged over the device, and turns it over to its back; a choice (or closing) returns it to the bay. One fluid motion the listener can follow; instant under reduced motion |
| Platter turning | The strobe dots and the vinyl sheen animate as pre-drawn frames; the pixel-art record does not rotate live. The centre label (a stylized, crisp derivative of the cover) rotates smoothly at 33⅓ rpm |
| Record flip | The record lifts, turns over and settles in a few frames |
| Runout | The needle rests in the runout groove; the strobe dots slow to a stop |
| Marquee | Only when the title overflows; whole-pixel steps; a pause at the start of each pass; can be paused |
| CRT effect | On by default, can be turned off in the settings panel; display panel only; one `ink` scanline every other art row, below the text; always static (no flicker) |

- **The record:** minimal. A plain dark disc, a subtle sheen and one ring per track boundary of the side on the platter, so the rings carry information. No dense groove texture. The strobe dots are 2 × 2 art pixels, few and spaced.
- **The centre label:** a derivative of the cover, not the cover: a printed, screen-printed-style label with crisp edges (never pixelated, so the smooth rotation stays clean), built from at most 3 colours extracted from the cover (the dominant colour plus one or two that contrast with it, never a rainbow). A small set of archetypes inspired by real labels (split, rings, rim, rays (five), stripes (three vertical), halftone, band, horizon, diagonal, segments (eight parts around a circle), mono (one colour with a fine darker line, chosen for near-monochrome covers) and lines (lower-half stripes thickening toward the rim), as approved by the maintainer in design/art/mockup/label-archetypes-draft-2.png; no side letter or other text; generic, no brand imitation and no symbol or figure, so that it suits any cover) is picked deterministically from a seed, the album id, and coloured from the cover palette: diversity with consistency, the same album always gets the same label. The sleeve keeps the real crisp cover.
- **Reduced motion:** with `prefers-reduced-motion`, every animation becomes an instant state change, the centre label stops, the marquee shows a truncated title with the full text on focus or hover. The CRT effect is always static, so it needs no change.
- **Accessibility:** the full title is always the accessible name; moving copies are hidden from assistive technology. Nothing flashes more than three times per second.
- **Sound:** none in v1. Needle and crackle sounds belong to a later milestone.

## 8. Vocabulary

UI words: shelf, sleeve, side, needle, runout, flip, press. Never "playlist" or "queue".

| Concept | Exact UI text |
|---------|---------------|
| Load a record | Put on the turntable |
| Start playing | Drop the needle |
| Pause | Lift the needle |
| Continue | Resume |
| Flip, same disc | Turn the record over |
| Flip, next disc | Put on side C |
| Unload | Put back in the sleeve |
| Albums finished | Heard in full |
| Plays from Spotify | Recently played |

## 9. Later milestones

This brief is the visual system for every version: palette, type, materials, controls and motion rules apply as they are. Each later feature gets its screens designed when its milestone starts, inside these rules. What the system already decides for them:

| Feature (milestone) | How it fits the system |
|---------------------|------------------------|
| Inner sleeve with lyrics, synced from LRCLIB (M3) | A paper insert slid out of the sleeve: `ink` text on `mist`, Geist Pixel. The current line is marked by weight or a `shade` bar, never by colour. Line changes follow the marquee rules: whole-pixel steps, and instant under reduced motion |
| Generated pressings: Graveyard and mood records from Last.fm (M2/M3) | A pressing is a record, so it may carry colour (vinyl colour, label, cover) under the guiding rule. The device stays sage |
| History import from Spotify's export (M2) | A device task shown on the display with a pixel progress bar, never a modal web form |
| Crackle and needle sounds (M3) | Optional, off by default, with one volume control. They follow the record's state, never decoration on every click |
| Equalizer (post-v1) | Knobs drawn as the SL-1200's and amplifier controls, in the four tones |

## 10. Open questions

- [x] Album covers are shown at their real resolution, crisp, inside the pixel device. They are never pixelated or recoloured: the record is the star, and the device adapts to it. Many covers carry fine type that pixelation would ruin.
- [x] Fallback font for non-Latin titles: GNU Unifont, used under its OFL 1.1 license.
- [x] Base window size: 200 × 300 art pixels, confirmed at gate G1 (2026-10-09).
- [x] The wordmark: live text, all lowercase, "elepé" (gate G1, 2026-10-09).
- [ ] The app icon. Programmatic concepts were rejected at gate G1; it will be made from generated references, quantized to the four tones with `quantize.mjs` and retouched by the maintainer.
