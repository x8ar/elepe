# App Shell Specification

## Purpose

Window, interaction and visual behavior of the app. The visual system is defined by the approved design brief (`design/brief/brand.md`); this spec states only what a user can observe.

Art rows and columns are counted from 0 at the top left of the device. A range "rows 20 to 294" includes both ends.

## Requirements

### Requirement: Vocabulary

User-facing text MUST use "shelf", "side", "needle" and "runout", and MUST NOT use "playlist".

#### Scenario: Labels
- GIVEN any user-facing string
- WHEN the strings are audited
- THEN none contain "playlist"

### Requirement: Frameless window

The app MUST run in a frameless window with its own top bar. The window MUST be movable by dragging the top bar. Minimize and close MUST always be visible and reachable by keyboard. The area outside the device body SHOULD be transparent. If a window capability is unsupported on the platform, it MUST degrade to a working opaque window that keeps every control. (Previously: frameless, movable and closable, with opaque degradation only.)

Until the device is on the page, the page MUST be `ink`. Text MUST NOT sit on the area outside the device body.

#### Scenario: Unsupported capability
- GIVEN transparency is unavailable
- WHEN the app launches
- THEN a usable opaque window appears with the top bar, minimize and close
- AND the corners outside the device body are `ink`

#### Scenario: Drag and controls
- GIVEN the window is open
- WHEN the user drags the top bar
- THEN the window moves
- AND minimize and close are visible and operable by keyboard alone

#### Scenario: Clear corners around the device
- GIVEN transparency is supported and the device is drawn
- WHEN the window is observed with something else behind it
- THEN what is behind the window shows through the clear corner pixels
- AND the device body lets nothing through

#### Scenario: Launch before the device is drawn
- GIVEN transparency is supported
- WHEN the page paints its first frame and the device is not on it yet
- THEN the whole window is `ink`
- AND from then on the window is not see-through, except in the corner squares of the device

### Requirement: Settings panel

The top bar MUST offer a settings button, placed left of the always-on-top toggle. The top bar's only buttons MUST be the settings button, the always-on-top toggle, minimize and close. Activating the settings button MUST open a settings panel over the display. The panel has one size, with or without a record on the platter: columns 10 to 189 and rows 20 to 294, with its right and bottom edges in `mist` (`#dde3cf`). While it is open, nothing of the deck MUST show in the margins beside it: the actions strip, the outline of its keys included, and the shadow of the sleeve back are not drawn, and the lines behind the sleeve back do not show. The one thing that shows beside it is the dimming lines of a load or an eject that is running. The panel MUST hold the accessible-font toggle, the CRT toggle and the session block (the signed-in account name and a "Log out" key), and SHOULD be where later settings are added. The session block MUST NOT appear anywhere else on the device (in particular not above the shelf). The panel MUST also hold a "Window size" row between the CRT toggle and the session block (G3 round 2, 2026-12-12): a key built like the toggle rows (the same key, the label on the left and, on the right, the multiple the window has now, for example "3x", in the default key tone), which is a button and not a switch, whose accessible name includes that multiple. Every control in the panel, including "Log out", MUST be operable by keyboard, and "Log out" MUST be visible as soon as the panel opens and MUST take effect with a single activation (click, tap, or Enter/Space on the focused key) with no intermediate step. The panel content MUST fit its box without scrolling (see "No scrolling"). The settings button MUST be reachable by keyboard and MUST expose its state with `aria-expanded`. Escape MUST close the panel, and closing it MUST return focus to the settings button. When the panel is open over the sleeve back, one Escape press MUST close only the panel and MUST NOT act on anything under it, a question the sleeve back is asking included; the next press acts on the sleeve back. While a load, an eject or a disc change runs, the open panel MUST be drawn above the trip's lines and the shelf, whole and undimmed (G3 round 3, 2026-12-15, R3-8). (Previously: the panel held only the accessible-font and CRT toggles, and the session block sat above the shelf.)

The panel MUST also hold a key that opens the log folder of the running copy (see "Opening the log folder" in the local log specification). The key MUST be reachable and operable by keyboard, MUST be present in every state in which the panel can be opened, signed in or not, and MUST NOT close the panel or change playback. When the folder cannot be opened, a short failure line MUST show inside the panel, in a place kept for it, so that showing or clearing it moves no key or other element. The line SHOULD be announced to screen readers as a polite status. The key's label, its place in the panel and the wording of the failure line are approved by the maintainer; this specification does not fix them.

#### Scenario: Open and close
- GIVEN the settings panel is closed
- WHEN the user activates the settings button by keyboard
- THEN the panel opens over the display with the accessible-font and CRT toggles and the session block
- AND the button reports `aria-expanded="true"`

#### Scenario: Session block in settings
- GIVEN a signed-in user and the settings panel is open
- WHEN the panel is observed
- THEN it shows the signed-in account name and a "Log out" key
- AND the account name and "Log out" are shown nowhere outside the panel

#### Scenario: Log out by keyboard
- GIVEN the settings panel is open
- WHEN the user focuses "Log out" with the keyboard and activates it once
- THEN the user is logged out as in "Logout"
- AND "Log out" was visible on opening, with no scrolling, paging or confirmation step

#### Scenario: Escape
- GIVEN the settings panel is open
- WHEN the user presses Escape
- THEN the panel closes, the button reports `aria-expanded="false"` and focus returns to it

#### Scenario: Window size row (G3 round 2, 2026-12-12)
- GIVEN the settings panel is open and the window is shown at 3x
- WHEN the panel is observed
- THEN a "Window size" row sits between "CRT effect" and the session block, with "3x" on its right
- AND the row looks like the "Accessible font" and "CRT effect" rows (the same key, the label left, the value right, not lit) and its accessible name includes "3x"
- AND at 2x, 3x and 4x, in both faces, the panel's rows, "Close" included, fit its box without scrolling

#### Scenario: Window size by keyboard (G3 round 2, 2026-12-12)
- GIVEN the settings panel is open and focus is on the "Window size" row
- WHEN the user presses Enter or Space
- THEN the window takes the next size that fits (see "Integer scaling"), the row shows it and focus stays on the row
- AND a polite status says the new size

#### Scenario: Nothing to choose (G3 round 2, 2026-12-12)
- GIVEN no more than one multiple is offered (the display fits only 2x, or only 1x)
- WHEN the panel is open
- THEN the row shows the multiple the window has, is `aria-disabled`, keeps focus when pressed and changes nothing

#### Scenario: The panel is above the trip's dither (G3 round 3, 2026-12-15, R3-8)
- GIVEN a load or an eject is running and its dimming lines are on screen
- WHEN the listener opens the settings panel, at any scale from 2x to 4x
- THEN on every tick the panel and every key in it are drawn above the lines and the shelf, with no line over its box, and its keys are operable
- AND the top bar is still never dimmed

#### Scenario: One size with and without a record
- GIVEN the platter is empty, or a record is on it in any phase, at 2x, 3x or 4x and in either face
- WHEN the settings panel is open
- THEN it covers columns 10 to 189 and rows 20 to 294, with its right and bottom edges in `#dde3cf`
- AND no key or part of the deck under those rows and columns can be seen, focused or activated

#### Scenario: A record arrives while the panel is open
- GIVEN the settings panel is open with the platter empty and focus on one of its rows
- WHEN a record arrives on the platter
- THEN the panel keeps its size and focus does not move

#### Scenario: Bare margins
- GIVEN a record is on the platter and no load, eject or disc change is running
- WHEN the settings panel is open and the pixels beside it are read, on rows 20 to 294
- THEN columns 0 to 9 and 190 to 199 match the bare chassis, column 9 included

#### Scenario: Over the sleeve back
- GIVEN the sleeve back is open and the settings button is pressed by pointer
- WHEN the panel opens
- THEN focus is on the "Settings" heading
- AND columns 0 to 9 and 190 to 199 match the bare chassis, with no line and no shadow of the sleeve
- AND no part of the sleeve back shows

#### Scenario: Closing over the sleeve back
- GIVEN the settings panel is open over the sleeve back
- WHEN the panel is closed
- THEN the sleeve back is still open, with its lines and its shadow as before
- AND focus is on the settings button

#### Scenario: Escape over the sleeve back
- GIVEN the settings panel is open over the sleeve back, with or without a question asked on it
- WHEN the listener presses Escape once
- THEN only the panel closes, focus returns to the settings button and the sleeve back is unchanged, its question still asked
- AND a second press cancels the question, or closes the sleeve when none is asked

#### Scenario: A trip's lines still show beside the panel
- GIVEN a load, an eject or a disc change that dims the device is running
- WHEN the settings panel is open
- THEN the trip's dimming lines show beside the panel as they do around any part of the device, and nothing is drawn over the panel

#### Scenario: Open the log folder by keyboard
- GIVEN the settings panel is open, signed in or not
- WHEN the user focuses the log key with the keyboard and presses Enter or Space
- THEN the log folder of the running copy opens
- AND the panel stays open and nothing plays

#### Scenario: The folder cannot be opened
- GIVEN the log folder cannot be opened
- WHEN the user activates the log key
- THEN a short failure line shows inside the panel
- AND every key and row stays at the same place, and focus stays on the log key

#### Scenario: The log key fits
- GIVEN the settings panel is open at 2x, 3x and 4x, in both faces, with the failure line shown and without it
- WHEN the panel is observed
- THEN all its rows, the log key and "Close" included, fit its box without scrolling

### Requirement: Always on top

The top bar MUST offer an always-on-top toggle, off by default. Toggling it MUST take effect immediately and be reachable by keyboard. While the box for a screen that did not appear or stopped working is open, the window MUST NOT be kept above it.

#### Scenario: Default and toggle
- GIVEN a first launch
- WHEN the window opens
- THEN always-on-top is off
- AND activating the toggle keeps the window above other windows until it is toggled off

### Requirement: Integer scaling

Everything the app draws MUST be shown at a whole-number multiple of its base art size (200 x 300, confirmed at gate G1), using the largest multiple that fits the display, unless the listener chose a smaller one in Settings (G3 round 2, 2026-12-12): the window then takes the smaller of the chosen multiple and the largest that fits. The multiples offered MUST be every whole multiple from 2x up to the largest that fits, never above 4x; 1x MUST NOT be offered while 2x fits. Art MUST NOT be blurred or smoothed at fractional OS scaling (125%, 150%).

#### Scenario: Fractional OS scaling
- GIVEN Windows scaling is 125% or 150%
- WHEN the window is shown
- THEN every art pixel maps to a whole number of screen pixels
- AND edges are crisp

#### Scenario: Zoom lost after a restore or a monitor change
- GIVEN the window was minimised and restored, or moved to a monitor with another scale
- WHEN the webview no longer has the zoom that cancels the OS scaling (its device pixel ratio is not 1)
- THEN the shell puts the zoom back on every resize that has a size and on every move, and leaves it alone while the window is minimised
- AND until it does, the art scale is read from the device width so every art pixel still maps to a whole number of device pixels

#### Scenario: Small display
- GIVEN the display fits only the 1x size
- WHEN the app launches
- THEN it is shown at 1x, not at a fractional scale

#### Scenario: Work area changes with no scale change (G3 round 2, 2026-12-12)
- GIVEN the window is placed and shown, and the work area of its monitor grows or shrinks (for example a resolution change) with no change of the OS scale factor
- WHEN the window next takes focus or is next moved
- THEN the window takes the largest whole multiple that fits the new work area, and the zoom is put back for the new size
- AND when that multiple is the one already shown, no resize is requested
- AND no re-fit happens while the window is minimised or while a scale change still awaits its resize
- AND when the listener chose a size, the multiple taken is the smaller of that choice and the largest that fits (G3 round 2, 2026-12-12)

#### Scenario: Choosing a size (G3 round 2, 2026-12-12)
- GIVEN the largest multiple that fits is 3x and the window is shown at 3x
- WHEN the user activates "Window size" in Settings
- THEN the window takes 2x, with the zoom put back for the new size, and the row shows "2x"
- AND activating it again takes 3x (the largest first, wrapping), and 1x is never offered
- AND choosing the largest multiple is remembered as no choice at all, so a larger display later gives the larger window

#### Scenario: The sizes offered (G3 round 2, 2026-12-12)
- GIVEN the work area of the display the window is on
- WHEN the sizes offered are read
- THEN they are every whole multiple from 2x up to the largest that fits, largest first (4x, 3x, 2x on a display that fits 4x), and never above 4x
- AND when only 1x fits none is offered and the window stays at 1x

#### Scenario: A smaller monitor and back (G3 round 2, 2026-12-12)
- GIVEN the listener chose 4x and the window is shown at 4x
- WHEN the window is on a monitor, or a work area, that fits only 2x, and later on one that fits 4x again (at the next focus or move)
- THEN it is shown at 2x on the smaller one and at 4x again on the larger one
- AND the choice itself is never changed by the smaller monitor

#### Scenario: A larger size stays on screen (G3 round 2, 2026-12-13)
- GIVEN the window is shown low or far right on its monitor, so a larger size would put part of it past the work area
- WHEN the window takes the larger size (a choice in Settings, or a re-fit on focus or move)
- THEN the window is moved just far enough that all of it is inside the work area, before it grows, and the top bar can still drag it
- AND a window that stays inside the work area is not moved
- AND a window larger than the work area has its top left at the top left of the work area

### Requirement: Palette restriction

The device (chassis, controls, display, UI art) MUST use only four tones: `#1c211d`, `#4b5747`, `#8e9a82`, `#dde3cf`. Album covers and the centre labels derived from them MUST be the only other colours. A cover MUST be shown crisp at its real resolution, never pixelated or recoloured; a derived label MUST use only colours extracted from its own cover, under a wear of black or white grains at 7 % at most (2026-12-17, R4-8), and MUST have crisp edges.

#### Scenario: Device colours
- GIVEN the app's art files (sprites)
- WHEN their pixels are checked
- THEN every opaque pixel is one of the four tones
- AND live text and album covers are outside this check

#### Scenario: Cover exception
- GIVEN a cover is visible
- WHEN its region is sampled
- THEN it keeps its source colours and is not pixelated

#### Scenario: Derived label colours
- GIVEN a record with a centre label is on the platter
- WHEN the label region is sampled
- THEN every colour in it was extracted from that album's cover or is such a colour under a grain of the wear (2026-12-17, R4-8)
- AND its edges are crisp, not pixelated

#### Scenario: The wear adds no colour of its own (2026-12-17, R4-8)
- GIVEN a record with a derived label of any of the twelve designs
- WHEN the colours of its design are read
- THEN every one is a colour of the palette
- AND the only other marks are the grains of the wear, black or white at 7 % at most, with nothing blurred

### Requirement: Legibility

All text MUST be live text rendered by the app, never baked into art. Text MUST use only these pairs: `mist` on `ink`, `mist` on `shade`, `ink` on `sage`, `ink` on `mist` (WCAG AA, at least 4.5:1). One more pair MUST be used only for the dimmed word in the drawings of the guide: `sage` on `ink` (5.5:1). That word is decorative and hidden from a screen reader, like the rest of its drawing. Text MUST NOT be distorted, blurred, dithered or placed under the CRT effect. The one exception is the dimming lines of a record trip and of the sleeve back, which cross the text they cover: behind the sleeve back that is the side counter, never the display. The CRT effect MUST stay below text: text sits on top of it and is never covered by it. Characters missing from the main font MUST render in a fallback font. An accessible-font toggle in the settings panel MUST switch text to Atkinson Hyperlegible. A focus ring visible on every surface MUST mark the focused control. (G3 round 2, 2026-12-12) The side counter on the speed plate is live text too: it MUST use a pixel font generated from the plate's own glyphs (the digits, ":" and "/"), `mist` on `shade`, and MUST NOT be baked into the chassis art.

#### Scenario: Contrast
- GIVEN any text on screen that no dimming line crosses
- WHEN its colours are measured
- THEN the ratio is at least 4.5:1

#### Scenario: No colour fringes
- GIVEN text on the device, the top bar or the settings panel
- WHEN a crop of it is scanned pixel by pixel in the browser that draws the window
- THEN every edge pixel is a blend of the text tone and the tone under it (grayscale antialiasing), none has a colour of its own

#### Scenario: Non-Latin title
- GIVEN a title in Cyrillic, Greek or CJK
- WHEN it is shown
- THEN every character is rendered, none as a missing glyph

#### Scenario: Accessible font
- GIVEN the accessible font is off
- WHEN the user turns it on in the settings panel
- THEN all interface text uses Atkinson Hyperlegible

#### Scenario: Side counter on the plate (G3 round 2, 2026-12-12)
- GIVEN a side is playing, cued, lifted or at its runout
- WHEN the speed plate is read
- THEN the counter ("0:17/15:08": the elapsed time, a slash and the side's length, minutes with no leading zero) is live text in the plate's own pixel font, `mist` on `shade`, in one row, and never part of the chassis art
- AND the counter is laid out in a box as wide as the worst case of the side on the platter (its length written twice, or the elapsed time alone from 100 minutes), the box is centred in the glass and the text is right-aligned inside it, so the length never moves while the elapsed time grows and a side under ten minutes is centred at every elapsed time (G3 round 2, decided 2026-12-13)
- AND the widest counter ("15:08/15:08", 39 art px) fits the 43 art px glass with at least 2 art px of air on each side, at every scale from 1x to 4x
- AND with a side of 100 minutes or more the plate shows the elapsed time alone

#### Scenario: The counter is not announced (G3 round 2, 2026-12-12)
- GIVEN a side is playing and the counter changes every second
- WHEN a screen reader is in use
- THEN the plate is hidden from assistive technology and no live region changes on a tick
- AND the clock is read as "0:17 of 15:08" from text that follows the display's heading, which is not a live region
### Requirement: Turntable motion reflects state

The turntable MUST show motion only for real playback state. The platter MUST turn only while a side is playing and slow to a stop at runout. The pixel-art record MUST NOT be rotated live; its turning MUST be shown by pre-drawn frames (strobe dots, sheen). The record itself MUST stay minimal: a plain dark disc, a subtle sheen and one ring per track boundary of the side on the platter (so the rings carry information), without dense groove texture. (G3 round 3, 2026-12-15, R3-1 and R3-2) Every record MUST have a see-through hole at its centre, cut through its centre label too, and the spindle MUST be a fixed part of the platter and never part of the record: it is drawn on the empty platter, seen through the hole of the seated record, and never moves, turns or flips with the record (see "The spindle belongs to the machine"). The record MUST carry the rings of its side wherever it is shown, in flight too (see "Record trips: load, eject and disc change"). The strobe dots MUST be 2 x 2 art pixels each. The centre label (see "Cover-derived centre label") MUST turn at 33 1/3 rpm while playing, in 15 degree steps (24 a turn) on the platter's own step clock, so that every change of the strobe falls on a label step and the label never moves between steps (G3 round 2, 2026-12-13, replacing "rotate smoothly"). The tonearm angle MUST follow side progress. The arm's shadow MUST be a contiguous shadow touching the arm in every state (playing, paused, lifted, runout), never with a gap between arm and shadow. (G3 round 2, 2026-12-13, R2-D12, replacing "the same contiguous shadow in every state ... the raised state MUST NOT be conveyed by the shadow") The shadow is the seated B2 frame, except in two cases: while a side plays it floats (R2-D6, below), and while the needle is up it shows the ground shadow of the lifted arm (R2-D12, below; G3 round 2, 2026-12-13, amended at the 5.68e art gate, replacing "the 1 px lifted frame"). (G3 round 2, 2026-12-13) The first change a shadow makes is a float while a side plays: no more often than once every two turns of the platter (about 3.6 s) the shadow lifts 1 px as if the arm rose a hair, for no less time than the approved prototype, stays contiguous with the arm, and settles; the arm itself never moves, and the float is absent with the needle up, cued, at runout, during any motion sequence and under reduced motion. With the needle lifted, the arm MUST be raised, shown by the cue lever and the target light being on. (G3 round 2, 2026-12-13, R2-D12, adding to the sentence above) The raised arm MUST also be seen: with the needle up at a groove pose (poses 0 to 32), the arm's headshell end rises 1 px toward the light (up and to the left, opposite to the shadow's step) with the pivot fixed, the shadow stays on the ground and is the seated arm's silhouette swept by offsets 0, 1 and 2 (toward (2, 2)) minus the lifted arm's pixels, contiguous with the lifted arm, so that near the pivot it equals the seated B2 shadow and at the headshell the only separation is the arm's own 1 px rise, and the stylus groove pose does not change (G3 round 2, 2026-12-13, amended at the 5.68e art gate: this replaces "the shadow shows the 1 px lifted frame"; the R2-D6 float is unchanged, a seated arm over the stretched shadow of offsets 1 to 3). No needle-up shadow pixel MAY lie beyond offset 2 of the seated silhouette, so the shadow is never thicker than that (G3 round 2, 2026-12-13, amended at the 5.68e art gate). The rise is shown during the platter's spin-down after Lift and the arm settles back to its seated frames on Drop, each step held for at least as long as in the approved prototype; under reduced motion each look appears at once, with no transition. By default the lifted look exists only in that state: in runout (needle down), cued at rest, and on the swing and rest poses the arm and its shadow are seated, and a lifted arm that swings back to rest settles to its seated frame first (default, vetoable at the live check). The float and the lift never stack. The trips of the record, which put it on the platter, take it back to its sleeve and change it for the other disc of a double album, are specified in "Record trips: load, eject and disc change" below (G3 round 2, 2026-12-13, R2-D2 and R2-D3).

#### Scenario: Playing
- GIVEN a side is playing
- WHEN the screen is observed
- THEN the strobe dots move, the centre label rotates and the arm angle advances with progress

#### Scenario: Paused
- GIVEN the needle is lifted
- WHEN the screen is observed
- THEN the platter is still, the arm is raised and the target light is on
- AND the raised state is conveyed by the cue lever and the target light (G3 round 2, 2026-12-13, R2-D12: and by the lifted arm and shadow of "The needle lift is seen on the arm and its shadow", with the needle up at a groove pose)

#### Scenario: Eject keeps the record whole (amended, G3 round 2, 2026-12-13, R2-D3; amended again, G3 round 3, 2026-12-15, R3-1 and R3-3)
- GIVEN a record is on the platter and the arm has swung to rest
- WHEN it is put back in its sleeve
- THEN the record keeps its centre label, the vector label, on every tick from the lift until it is in the sleeve, and the arm, its shadow and the arm base stay drawn on every tick of the eject, except where the returning shelf's cells cover them in the last 6 ticks
- AND its rings travel with it: it carries the rings of its side on every tick it is shown, from the lift, while it shrinks, travels and goes into the sleeve (G3 round 3: they no longer leave on the lift)
- AND the shelf panel, and with it the covering of the arm's area, come back only once the cover has reached its place in the crate, over the last 6 ticks and cell by cell, as in "The shelf dissolves and returns cell by cell"
- AND (history) it read "the record slides out with its centre label, its rings and its cover, and the arm, its shadow and the arm base stay drawn, until the slide is over; the shelf panel ... appear only then", then on 2026-12-13 "the rings leave on the lift" (from `59-load-eject.gif`); the maintainer decided on 2026-12-15 that the rings travel, and the rest of the scenario is unchanged in intent
- AND the order and the timing of the eject are those of "The eject is the load in reverse"

#### Scenario: Arm shadow is the same in every state (amended by R2-D12, G3 round 2, 2026-12-13)
- GIVEN the arm is shown playing, paused, lifted and at runout
- WHEN the arm shadow is compared across those states
- THEN it is a contiguous shadow, touching the arm, in each state, and the seated B2 frame except in two cases
- AND while a side plays it floats, as in "The arm's shadow floats while a side plays"
- AND while the needle is up at a groove pose it shows the ground shadow under the lifted arm, as in "The needle lift is seen on the arm and its shadow" (G3 round 2, 2026-12-13, amended at the 5.68e art gate; it was the 1 px lifted frame)
- AND no gap between arm and shadow marks any state
- AND (history) G3 P2 read "the same shadow in every state" and "the raised state MUST NOT be conveyed by the shadow"; both are replaced by this scenario

#### Scenario: The label turns in steps with the strobe (G3 round 2, 2026-12-13)
- GIVEN a side is playing at full speed
- WHEN the centre label is observed over one turn of the platter
- THEN its angle changes 24 times, each time by 15 degrees, and never between those instants
- AND every change of the strobe falls on one of those steps (one strobe change for every two label steps)
- AND the sheen changes on the same step clock and the rings never change
- AND the label is still the vector label, clipped by the label ring at every step
- AND under reduced motion the label is still

#### Scenario: The arm's shadow floats while a side plays (G3 round 2, 2026-12-13)
- GIVEN a side is playing and no motion sequence runs
- WHEN the arm is observed over two turns of the platter
- THEN the shadow lifts 1 px at most once, on the platter's step clock, for no less time than the approved prototype, and settles, while the arm stays exactly on its groove pose
- AND in the lifted frame no background pixel lies between the arm's outline and its shadow
- AND the lifted shadow stays inside the shadow's box, shade off the platter and ink on it
- AND with the needle up, cued, at runout, during a load, flip, disc change or swing, or under reduced motion, the shadow does not float (with the needle up it shows the steady needle-up ground shadow of "The needle lift is seen on the arm and its shadow", G3 round 2, 2026-12-13, R2-D12, amended at the 5.68e art gate)

#### Scenario: The needle lift is seen on the arm and its shadow (G3 round 2, 2026-12-13)
- GIVEN a side is playing at a groove pose from 0 to 32 and the platter spins down after Lift
- WHEN the needle is lifted
- THEN during the spin-down the headshell end rises 1 px toward the light (up and to the left) and no tube pixel moves by more than 1 px, with the pivot and base pixels unchanged
- AND the shadow is the ground shadow (G3 round 2, 2026-12-13, amended at the 5.68e art gate, replacing "the 1 px lifted frame"): the seated arm's silhouette swept by offsets 0, 1 and 2 minus the lifted arm's pixels, so it fills every pixel the lifted headshell vacates, holds none under the lifted arm, and no background pixel lies between the lifted arm's outline and its shadow
- AND no needle-up shadow pixel lies beyond offset 2 of the seated silhouette, and at the headshell the only separation between arm and shadow is the arm's own 1 px rise (G3 round 2, 2026-12-13, amended at the 5.68e art gate)
- AND the stylus groove pose is the same as when playing at that progress, the cue lever and the target light change as before, and the lifted arm and shadow stay inside the arm frame, the shadow's box and both shadow clips
- AND each step of the rise is held for at least as long as in the approved prototype `70-needle-arm.gif`

#### Scenario: Drop settles the arm (G3 round 2, 2026-12-13)
- GIVEN the needle is up at a groove pose and the arm shows its lifted look
- WHEN the needle is dropped
- THEN the arm and its shadow settle back to their seated frames, each step held for at least as long as in the approved prototype
- AND the stylus groove pose does not change and no step leaves a gap between arm and shadow

#### Scenario: The lifted look under reduced motion (G3 round 2, 2026-12-13)
- GIVEN reduced motion is requested
- WHEN the needle is lifted and then dropped
- THEN the lifted arm and shadow appear at once on Lift and the seated ones at once on Drop, with no transition frame

#### Scenario: No lifted look in runout, cued at rest or on the swing (G3 round 2, 2026-12-13)
- GIVEN the arm is in runout (pose 33, needle down), cued at rest (pose 34), or on a swing pose (35 to 37)
- WHEN the arm and its shadow are observed
- THEN they are the seated frames and the lifted look does not show (default, vetoable at the live check)
- AND a lifted arm whose side then swings to rest settles to its seated frame before the first swing pose

#### Scenario: The float and the lift never stack (G3 round 2, 2026-12-13)
- GIVEN a side is playing and its shadow floats, then the needle is lifted, and later dropped
- WHEN the state changes between playing and needle up, in either direction
- THEN with the needle up the arm is the lifted frame over the R2-D12 ground shadow (offsets 0 to 2), held steadily, and never a float cycle (the stretched shadow of offsets 1 to 3) on top of it
- AND while playing the arm is seated and only the shadow floats
- AND no needle-up shadow pixel lies beyond offset 2 of the seated silhouette (G3 round 2, 2026-12-13, amended at the 5.68e art gate)
#### Scenario: A same-disc side change flips the record in place (G3 round 2, 2026-12-13)
- GIVEN side A is playing or has run out and the listener asks for side B of the same disc
- WHEN the needle has returned to rest and the record changes
- THEN the record lifts 2 px with a shadow in 2 frames, squashes through 100 %, 70 % and 35 % of its width to an edge, widens through 35 % and 70 % to 100 % showing side B, and drops in 2 frames, in about 1.3 s or a little longer, with each squash step held for at least 2 ticks of the 12 fps clock (no step is shorter than in the approved prototype)
- AND the shadow is `ink` and stays still at the record's seat on every tick of the flip while only the record rises and drops, so that what shows of it below the record is the lift, plus, on the edge frame, the one row by which the edge's body ends above its shadow (2026-12-21, flip-shadow)
- AND the rings seen before the edge are those of side A and the rings seen after it are those built from side B's own track durations, never side A's rings mirrored
- AND the centre label stays the vector label at full resolution, squashed by a scale of its width and clipped by the squashed label ring's hole, and is hidden on the edge frame
- AND the record, its rings and its label ring are whole art pixels in the four tones on every frame
- AND the record's hole squashes with it, and the spindle behind it is drawn on every frame at the same place and in the same pixels, never squashed, moved or flipped (G3 round 3, 2026-12-15, R3-2)
- AND the arm's pose and lever do not change during the flip
- AND a change to another disc is never a flip: it is the disc change of "A disc change keeps the sleeve in the bay" (G3 round 2, 2026-12-13, R2-D3; it read "a change to another disc still slides the record to the bay and back")

#### Scenario: A same-disc side change under reduced motion (G3 round 2, 2026-12-13)
- GIVEN reduced motion is requested
- WHEN the listener changes to the other side of the same disc
- THEN the new side, with its own rings, is on the platter at once, with no lift, squash or drop

#### Scenario: Runout
- GIVEN a side ends
- WHEN the runout state shows
- THEN the platter slows to a stop and the arm rests in the runout groove

#### Scenario: Track rings
- GIVEN a side of four tracks is on the platter
- WHEN the record is observed
- THEN exactly three rings mark the boundaries between its tracks
- AND no other groove texture is drawn

#### Scenario: The spindle is on the empty platter and shows through the seated record (G3 round 3, 2026-12-15, R3-2)
- GIVEN the platter is empty, at any scale from 2x to 4x and in either face
- WHEN the platter is observed
- THEN the spindle cap is drawn at the platter's centre, in the four tones
- AND when a record is seated the same cap shows through its hole, 5 art px wide as it does today, in the same pixels as on the empty platter

#### Scenario: Every record has a see-through hole (G3 round 3, 2026-12-15, R3-2)
- GIVEN a record on any tick on which it is drawn: seated, coming out of the sleeve, growing, landing, lifting, shrinking, going into the sleeve, or squashed in a flip
- WHEN the pixels inside its central hole are read
- THEN each is the pixel that would be drawn at that place if the disc were absent (the spindle when the hole is over the platter, otherwise what really lies behind the disc), never a pixel of the disc, its rings or its label
- AND while a trip's dither is on screen, the hole of a disc in flight shows what lies behind it dithered like the rest, and the hole of the full-size record on its seat shows the spindle undithered, from the first tick it is there, the hole being part of the record's own pixels
- AND the vector label is cut by the hole and not painted over it
- AND in flight the hole is the same share of the disc's width as the seated hole is of the full disc, and never less than 3 art px wide, at every size used

#### Scenario: The spindle never moves (G3 round 3, 2026-12-15, R3-2)
- GIVEN a side is playing, the label turns in steps, the strobe changes, or the record is flipped or tripped
- WHEN the spindle's pixels are compared from tick to tick
- THEN its place, size and shape are identical on every tick, and its pixels are too except where a trip's dither covers the empty platter: the spindle does not turn, flip, squash or travel with the record

### Requirement: Record trips: load, eject and disc change (G3 round 2, 2026-12-13, R2-D2 and R2-D3)

Putting a record on the platter (a load), putting it back in its sleeve (an eject) and changing to a side of the other disc of a double album (a disc change) MUST each be a visible trip of the record, drawn on the art grid in whole art pixels (at 2x, 3x and 4x and in either face), on the 12 fps step clock that every motion of the app shares, with the arm at rest throughout. No trip MAY run on a faster clock: 24 fps was shown and rejected (G3 round 3, 2026-12-15, R3-4). A load MUST dim the device body below the top bar by an ordered `ink` dither that deepens gradually while the shelf panel dissolves into the deck cell by cell, bring the cover from its place in the crate to the bay, wait there for the record's data, let the record come out of the sleeve at the sleeve's size, grow it to its full size while it travels to the platter with a shadow, drop it, and clear the dither gradually (G3 round 3, 2026-12-15, R3-3). An eject MUST be the exact reverse of the load, tick for tick, after the arm's existing swing to rest, and MUST end on the shelf with the cover where it lands (R3-5 and R3-6). A disc change MUST keep the sleeve in the bay, with no cover trip and no dimming: the record lifts, shrinks and goes into the sleeve, and the record of the other disc comes out, grows and drops, with the same exit, growth and landing as a load. The centre label MUST be visible on every tick on which the disc is drawn, and the record MUST carry the rings of its side on every tick on which it is drawn, at the disc's own scale, as 1 art px lines, at every size; on a disc change the leaving disc carries the leaving side's rings until it is in the sleeve and the arriving disc carries the new side's from its first tick (G3 round 3, 2026-12-15, R3-1; it read "the rings MUST be drawn only while the record is seated"). The moving cover, the bay's cover and the record MUST never be dithered (R3-3). Every duration, hold and tempo of these trips MUST be no shorter than in the approved reference `93-trip-final-12fps.gif` and its plan (a floor: longer is allowed, shorter fails), while the counts of steps stay exact (G3 round 3, 2026-12-15, R3-4; the reference was the approved prototype `59-load-eject.gif`, which is superseded wherever it differs): a load is 6 ticks of dimming in, 8 of cover travel, a hold of at least 3, 8 of exit from the sleeve, 14 of growth and rise, 2 of landing and 6 of dimming out, which is at least 47 ticks (about 3.9 s); an eject has the same ticks in reverse order; and a disc change is 2 x (2 + 14 + 8) ticks. Under reduced motion each trip MUST show its final state at once, with no dither, no dissolve and no trip. (Previously: a record slid out of the bay and back in about half a second, over the cover, with its rings drawn until it was in the sleeve, and a change to another disc slid the record to the bay and back; amended by G3 round 3: a load took 31 ticks, dimming in two steps with a growth of 6 ticks, and the rings appeared on the landing and left on the lift.)

#### Scenario: The load brings the cover to the bay (amended, G3 round 3, 2026-12-15, R3-3 and R3-5)
- GIVEN the shelf shows an album and the platter is empty
- WHEN the listener puts the album on the turntable
- THEN the device body below the top bar dims in over 6 ticks, and the shelf panel dissolves into the deck over the same 6 ticks, so that it is gone on the sixth (it read "dims in two steps, and the shelf panel is gone from the first of them"; see "The shelf dissolves and returns cell by cell")
- AND the cover then travels from its place in the crate to its place in the bay in 8 steps, each at a whole-art-pixel position and size, with a 1 px `ink` border outside its picture, and the album with no cover image travels as a bordered box in the same way
- AND the sleeve waits in the bay for at least 3 ticks and until the record's data is ready, and the record does not start to come out before it
- AND the cover in the bay is the real cover ("Sleeve keeps the cover")

#### Scenario: The record comes out and travels to the platter (amended, G3 round 3, 2026-12-15, R3-4)
- GIVEN the sleeve is in the bay and the record's data is ready
- WHEN the record comes out
- THEN it leaves the sleeve through the edge that faces the platter, at the sleeve's size, drawn behind the cover, in 8 steps of equal length (linear, 82 art px in all, unchanged by round 3), so that only the part past that edge shows and nothing of it shows over the cover, until it is clear of the sleeve
- AND it then grows to its full size in 14 steps (it read 6), each a whole disc of its own size, pre-drawn like the record and never scaled at run time (never the full record scaled), and travels to the platter, drawn above the cover and with a shadow of its own shape, 2 px below it
- AND it drops on the platter in 2 steps as the shadow closes 2 px, 1 px and then none, and the dimming then clears over 6 ticks (it read "in two steps")
- AND the record, its shadow and the cover's border are in the four device tones, with no blur and no alpha, and the cover keeps its own colours

#### Scenario: The exit and the growth are one smooth line (G3 round 3, 2026-12-15, R3-4)
- GIVEN a load or a disc change, at any scale from 2x to 4x
- WHEN the disc's centre is followed from the first tick of the exit to the last tick of the landing
- THEN the growth leaves the sleeve with some of the exit's sideways speed and eases into the platter, with no pause and no jump at the hand-off between the exit and the growth
- AND no tick of the growth moves the disc by more than 13.5 art px (about 1.3 times the exit's step of about 10 art px), so that no tick looks much faster than the exit
- AND the disc never shrinks from one tick to the next on a load, and every size it takes is one that has its own pre-drawn disc

#### Scenario: The label is visible all the way
- GIVEN a record with a derived label comes out of its sleeve in a load or a disc change, or goes into it in an eject or a disc change, at any scale from 1x to 4x
- WHEN every tick on which the disc is drawn is observed, from the first to the last
- THEN the centre label is shown on every one of them, as the vector label, never rasterised or pixelated
- AND on each tick the label is at the size of that disc's label hole, and no label colour is drawn outside the interior of that disc's label ring
- AND while the disc is still partly in the sleeve, the label is cut off with the disc by the sleeve's edge, so it shows only where the disc shows and never over the cover
- AND the label is cut by the record's central hole on every one of those ticks (G3 round 3, 2026-12-15, R3-2; see "Every record has a see-through hole")

#### Scenario: The rings travel with the record (amended, G3 round 3, 2026-12-15, R3-1)
- GIVEN a load, then an eject, of a record whose side has several tracks
- WHEN every tick on which the disc is drawn is observed, at any scale from 2x to 4x
- THEN on every one of them the disc carries the rings of its side, 1 art px lines at the disc's own scale, whatever its size: while it comes out, grows, travels and lands, while it is seated, and in the eject from the lift until it is in the sleeve
- AND no ring appears at the landing or goes at the lift, and while the disc is still partly in the sleeve its rings are cut off with it by the sleeve's edge
- AND no two rings touch: a side with so many tracks that its rings cannot keep a clear pixel between them at a small size MAY show fewer rings in flight (neighbours merged), never on the full-size record
- AND when the side's tracks are not yet known on a tick (the wait for the record's data ran out), the disc flies without rings and they appear when the data arrives
- AND (history) it read "no ring is drawn while the record comes out, grows, travels or lands ... in the eject the rings are drawn up to the lift", which the maintainer reversed on 2026-12-15

#### Scenario: A disc change carries each side's rings (G3 round 3, 2026-12-15, R3-1)
- GIVEN a disc change from a side of one disc to a side of the other
- WHEN every tick of the change is observed
- THEN the leaving disc carries the leaving side's rings on every tick until it is in the sleeve
- AND the arriving disc carries the new side's own rings from its first tick, never the leaving side's

#### Scenario: The dither stays below the top bar (amended, G3 round 3, 2026-12-15, R3-3)
- GIVEN a load or an eject is running
- WHEN any tick is sampled, at any scale from 2x to 4x
- THEN no dithered pixel lies inside the top bar, and the wordmark, settings, pin, minimize and close keys are never dimmed, and minimize and close stay visible and operable
- AND below the top bar the dimming is an ordered `ink` pattern (Bayer 4 x 4) that goes in over 6 ticks through levels 1, 3, 4, 5, 7 and 8 of 16 and clears over 6 ticks through 7, 5, 4, 3, 1 and 0 of 16 (an eject runs them in the reverse order), in whole art pixels, in the four tones, with no alpha and no blur (it read "at 25 % and then 50 %")
- AND the dither covers the rest of the device body, including the keys, the fader and the plate, and the moving cover, the bay's cover and the record are drawn above it and are never dithered on any tick, so that there is no jump at the hand-off from the crate's cover to the moving cover or from the moving cover to the bay's cover
- AND only the cover's and the record's own pixels escape the dither: everything else under it, the deck, the strobe band around the record and, in flight, what shows through the record's hole, is dithered like the rest
- AND the open settings panel is drawn above the dither (see "The panel is above the trip's dither")

#### Scenario: The shelf dissolves and returns cell by cell (G3 round 3, 2026-12-15, R3-3)
- GIVEN a load starts from the shelf
- WHEN the 6 ticks of dimming in are observed
- THEN the shelf panel is drawn with the same Bayer 4 x 4 matrix at levels 13, 11, 8, 5, 3 and 0 of 16, so that it dissolves into the deck cell by cell and is gone on the sixth tick, in whole art pixels, in the four tones, with no alpha and no blur
- AND the cover does not move during the dissolve and is not dithered on any tick
- AND in an eject the shelf comes back the same way, at levels 0, 3, 5, 8, 11 and 13 of 16 over the last 6 ticks, around the cover that has already reached its place and does not move, and is whole at the rest state that follows
- AND the text of the display does not dissolve: it switches whole from one line to the next on the tick that its real phase changes
- AND on an eject the deck stays drawn as it was (the key strip, the counter on the plate and the Drop key), with nothing new announced and the strip not operable, until the returning shelf covers it: nothing on the deck vanishes by itself during a trip, and only the text of the display switches with the state (G3 round 3, 2026-12-15)

#### Scenario: The display tells the truth on every tick
- GIVEN a load, an eject or a disc change is running
- WHEN the display is read on any tick
- THEN it shows the real phase line of that moment, not a frozen line

#### Scenario: The eject is the load in reverse (amended, G3 round 3, 2026-12-15, R3-3 and R3-4)
- GIVEN a record is on the platter and the arm has swung to rest
- WHEN it is put back in its sleeve
- THEN the trip is the load run backwards, tick for tick: the dimming comes in, the record lifts, shrinks and travels to the sleeve's edge, goes into the sleeve, the sleeve holds, the cover rises to its place in the crate, and the dimming clears as the shelf returns around the cover
- AND each step is no shorter than its twin in the load, and the number of ticks of each step is the load's (2, 14 and 8 for the lift, the shrink and the entry into the sleeve, a hold of at least 3, 8 for the cover and 6 for the dimming)
- AND the arm, its shadow and its base are unchanged on every tick, and the shelf panel does not begin to return until the cover has reached its place in the crate, and is whole at the rest state that follows the last tick of the eject (it read "shown by the last tick")

#### Scenario: The cover stays where it lands (G3 round 3, 2026-12-15, R3-5)
- GIVEN an eject is running and the shelf is about to return
- WHEN every tick from the cover's arrival to the rest state is observed, at any scale from 2x to 4x
- THEN a cover is drawn on every tick, at the same box on every tick from its arrival on: no tick is without a cover
- AND the shelf appears around it without any slide, fade or change of size of the cover, the crate or any other part of the shelf: the crate does not play an entrance motion when it is shown again (it slid in 8 px)
- AND the cover's picture on the last tick of the eject and at rest is exactly the same pixels

#### Scenario: Both ends of the cover trip match the crate (G3 round 3, 2026-12-15, R3-5)
- GIVEN the crate shows an album's cover on the shelf, and for an eject the album is on the shelf (otherwise see "The album is no longer on the shelf")
- WHEN a load starts from it and when an eject ends on it
- THEN the moving cover's picture is exactly the crate's picture (the crate's cover button less its 1 px border) and the 1 px `ink` ring is outside it, on the first tick of the load and on the last tick of the eject
- AND the crate's own cover before the load and after the eject occupies the same pixels as the moving cover on those ticks, so neither end has a step of 1 px in position or size (it was the button's border box, 1 px larger on each side)

#### Scenario: A disc change keeps the sleeve in the bay (amended, G3 round 3, 2026-12-15, R3-1 and R3-4)
- GIVEN a side of the first disc of a double album is on the platter, playing, run out or cued, and the listener asks for a side of the other disc
- WHEN the needle has returned to rest and the change starts
- THEN the record lifts with a shadow, shrinks and goes into the sleeve, which stays in the bay, and the record of the other disc then comes out of the same sleeve, grows and drops on the platter, with the exit, growth and landing of the load and the steps of the eject, in 48 ticks or more (2 x (2 + 14 + 8); it read 32)
- AND there is no dimming and no cover trip on any tick, and the shelf panel is not shown
- AND the outgoing disc carries the outgoing side's rings until it is in the sleeve, and the arriving disc carries the new side's own rings from its first tick (it read "drawn until the lift ... from the landing"), as in "A disc change carries each side's rings"
- AND the record is never squashed or shown edge-on: its width equals its height on every tick, which tells a disc change from the flip of "A same-disc side change flips the record in place"

#### Scenario: The arm stays at rest through every trip
- GIVEN the arm is at rest
- WHEN a load, an eject (after its swing to rest) or a disc change runs
- THEN the arm's pose, its lever, its shadow and the arm base are the same on every tick as before the trip began
- AND where the cells of the dissolving or returning shelf cover the deck (G3 round 3, 2026-12-15, R3-3), they cover the arm like the rest of the deck, and never change it

#### Scenario: The record stays visible against what lies under it
- GIVEN a record leaves the platter or comes back to it, in an eject, a disc change or a load
- WHEN the real chassis is observed on every tick of the trip
- THEN the disc, its shadow and the cover's border can each be told from the pixels under them, the empty platter, the empty bay, the cover and the plate included
- AND the look of the empty platter and the empty bay while the disc is away is the one the maintainer approves at the live check

#### Scenario: A trip replaced by another leaves nothing behind
- GIVEN a load, an eject or a disc change is on any tick of its trip
- WHEN another transition replaces it, such as an eject, another load or a side change
- THEN no dither, cover, disc or shadow of the replaced trip remains on screen beyond what the new state itself draws
- AND an eject that comes before the record has landed has nothing to show: the shelf is back at once and whole, with its cover in the crate's place and no dimming or dissolve left, and no tick without a cover (G3 round 3, 2026-12-15, R3-5)
- AND when the last trip ends the screen shows only the rest state of what is then loaded: one seated record, with its spindle seen through its hole, or the empty platter with its spindle, and the shelf

#### Scenario: Reduced motion shows the final state at once (amended, G3 round 3, 2026-12-15)
- GIVEN reduced motion is requested
- WHEN a record is loaded, ejected or changed to the other disc
- THEN the final state appears at once: after a load the record is on the platter with its rings, the label and its hole over the spindle, and the cover in the bay; after an eject the shelf, whole and showing the album that was on the platter, with the cover in the crate's place, and the empty platter with its spindle; after a disc change the new side's disc with its own rings
- AND there is no dimming, no dissolve, no cover trip, no disc in flight, no lift and no shadow on any tick
- AND focus is on a key that is visible in that final state

#### Scenario: A trip starts on the shelf (G3 round 3, 2026-12-15, R3-6)
- GIVEN the album's open sleeve is shown (the sleeve view of the shelf, which has no cover of its own) and the listener puts the album on the turntable from it
- WHEN the load starts
- THEN the open sleeve is closed first: before the first tick of the trip the shelf is shown with the album's cover in the crate, and the trip starts from that cover as in "Both ends of the cover trip match the crate"
- AND no tick of the load shows the open sleeve
- AND when the load ends, and when an eject ends, focus is on a key that is visible on that rest state, never on a key that is gone or hidden under the shelf

#### Scenario: An eject always returns to the crate (G3 round 3, 2026-12-15, R3-6)
- GIVEN a record is on the platter, and the crate was left on another album, or the album's open sleeve is shown, or the listening history is shown, or the app has just restarted with that record on the platter
- WHEN the record is put back in its sleeve
- THEN the eject runs as in "The eject is the load in reverse" and ends on the crate, showing the album that was on the platter, with the open sleeve closed and the history closed
- AND the cover travels to the crate's place and stays there as in "The cover stays where it lands", whichever album the crate was on before
- AND focus lands on a key that is visible on the shelf, never on a key hidden under it, and nothing plays

#### Scenario: The album is no longer on the shelf (G3 round 3, 2026-12-15, R3-6)
- GIVEN a record is on the platter and its album is no longer on the shelf
- WHEN the record is put back in its sleeve
- THEN the eject runs in full and the sleeve still travels to the crate's place, and the crate shows what it showed before, without adding the album
- AND at the end of the eject the crate's own cover replaces the sleeve's in one visible swap, which the maintainer accepted (the box and the ring are the same, only the picture differs)
- AND no tick is without a cover and no error is shown
- AND when the shelf is empty the sleeve gives way to the empty-shelf message instead

#### Scenario: Drop is unavailable during a trip (G3 round 3, 2026-12-15, R3-8)
- GIVEN a load, an eject or a disc change is running
- WHEN the Drop/Lift key is read and then pressed, by pointer or by Enter or Space
- THEN it is `aria-disabled`, stays focusable and keeps focus, and pressing it changes nothing: the trip is not cut, replaced or popped to its end, and no command is sent
- AND when the trip ends the key is available again as the turntable's state allows

#### Scenario: Nothing on the deck cuts or restarts a trip (2026-12-17)
- GIVEN a load, an eject or a disc change is running
- WHEN the sleeve in the bay, "Flip" or "Put back in the sleeve" is pressed, once or over and over, by pointer or by keyboard
- THEN each is `aria-disabled`, keeps its look and its focus, and does nothing: no sleeve comes out over the dither and no command is sent
- AND the trip ends on time, and then each works again as the turntable's state allows
- AND a load that has left its hold never goes back to it, also when the sides of the album arrive after the longest wait
- AND no tick of a trip is drawn again after the one that follows it
- AND "Put back in the sleeve" pressed while the sleeve is on its way back to the bay ejects once it is there, not before

#### Scenario: The timing is a floor (amended, G3 round 3, 2026-12-15, R3-4)
- GIVEN the load and the eject of the approved reference `93-trip-final-12fps.gif` with its plan, and the steps of the disc change, which are the load's and the eject's own
- WHEN a load, an eject and a disc change are timed on the 12 fps clock
- THEN no step is held for fewer ticks than the same step of the reference, and no whole trip is shorter than the reference's
- AND the counts of steps stay those of the reference: 6 dimming ticks in with their levels in order, 8 cover positions, a hold of at least 3, 8 exit positions, 14 growth sizes, 2 landing ticks and 6 dimming ticks out; a load is at least 47 ticks (about 3.9 s), an eject the same ticks in reverse, and a disc change at least 2 x (2 + 14 + 8) ticks
- AND a step held longer than the reference's is allowed
- AND `59-load-eject.gif` no longer sets any floor where it differs from the reference

### Requirement: Cover-derived centre label

The centre label MUST be a stylized derivative of the cover, not the cover itself: a printed, screen-printed-style label with crisp edges, built from at most 3 colours extracted from the cover (the most salient colour, by area weighted by chroma, plus a colour that contrasts with it in lightness and optionally one more distinct colour, never a rainbow) (G3 round 2, 2026-12-13, R2-D13, replacing "the dominant colour plus one or two that contrast with it"). The extraction MUST be deterministic (no randomness: the same cover always gives the same colours); a vivid accent that covers a fair share of the cover MUST be able to lead over a larger neutral field; and a chromatic colour MUST be shown as its lit, saturated part, so that the shadows inside a coloured area do not darken it. (G3 round 4, 2026-12-16, R4-2) The palette MUST also follow the hue families of the cover. The colours of the cover are grouped by hue, ignoring lightness: a colour with almost no chroma (below 0.05) belongs to no family; a colour joins the first family, in order of salience, whose head (its first and most salient colour) is less than 45 degrees away in hue, the shortest way round and so also across 0 degrees, and otherwise starts a family of which it is the head; and a family counts only if it covers at least 6 % of the cover. A cover of three or more families MUST have as its palette the head of each of its three most salient families, most salient first, so that the first colour leads as the head of the most salient family (a grey that was the most salient colour then leaves the palette, as decided in G3 round 4, Q2). A cover of two families, one of which has no colour among the palette's colours, MUST keep the first and second colours and take that family's head as the third colour, also when it had no third colour. Any other cover, in particular one of shades of one colour (one family) or a grey one (none), MUST keep the palette it had, with the same colours. No minimum distance is imposed between the heads of different families, and the palette is as deterministic as above. (It read: the palette never took a hue family into account.) Its style MUST be generated deterministically from a seed (the album id) by choosing one of twelve label archetypes (2026-12-17, R4-9; it read sixteen: quadrants, sunrise, crescent and thirds are removed) inspired by real vinyl labels (split, rings, rim, rays (five), stripes (three vertical), halftone, band, mono (one colour with a fine darker line, chosen for near-monochrome covers, that is, covers where nothing on them contrasts with the leading colour) and lines (lower-half stripes thickening toward the rim), as approved by the maintainer in design/art/mockup/label-archetypes-draft-2.png, and three more approved on 2026-12-16 as drawn on sheet `97-designs.png`: horizon (a field across the lower part of the disc with a thin band above its edge), diagonal (two strips at 45 degrees, one on each side of the centre) and segments (eight parts of 45 degrees in two alternating colours around a central circle; 2026-12-17, R4-9, it read twelve parts of 30); no side letter or other text; generic, with no imitation of any brand and no symbol or figure, so that a design suits any cover) and picking its colours from the cover palette. (G3 round 4, 2026-12-16, R4-1) The leading colour of the palette MUST be on every label. Of the twelve, rings, band, horizon, diagonal and segments are three-colour designs, split, rim, rays, stripes, halftone and lines are two-colour designs, and mono is chosen for a monochrome palette, always, and for no other. A palette of three colours in two or more families MUST take a three-colour design only; a palette of three colours in one family or none MAY take a three-colour or a two-colour design; a palette of fewer than three colours MUST take a two-colour design. A three-colour design MUST show all three colours of the palette. A two-colour design MUST use the first two colours of the palette, so that it always holds the leading colour, and keeps two colours. The colour roles within a design stay seeded by the album id. (It read: a two-colour design took any two of the three colours, so the leading colour could be missing.) The same album MUST always get the same label, and different albums SHOULD get varied labels. The sleeve MUST keep showing the real, crisp cover. The label is drawn as vectors so that its edges stay crisp at every angle (G3 round 2, 2026-12-13: it turns in 15 degree steps, see "Turntable motion reflects state", and it MUST NOT be rasterised or downscaled to the art grid, also while it squashes with the record in a same-disc flip), and it MUST be clipped to the inside of the label ring on the art pixel grid, so that no label pixel is ever drawn past the ring, whatever its angle. (G3 round 2, 2026-12-12) That guarantee MUST hold at every integer scale from 1x to 4x, while the record is still and while it turns, as drawn by the live webview and not only in a test raster; the clip and the turning label MUST be painted together so that turning the label cannot lose the clip. (G3 round 3, 2026-12-15, R3-2) The label MUST also be cut by the record's central hole, which is see-through: the label is never painted over the hole, so that what really lies behind the record (the spindle, on the platter) shows through it, on every tick the label is drawn, seated, in flight and squashed. (G3 round 4, 2026-12-16, R4-3 and R4-4) The circles of the fully round designs, rim, rings and mono, MUST be centred exactly on the centre of the label: no off-centre inner circle and no dash mark is ever drawn on them (both were rejected by the maintainer). Every label, of any design, MUST also carry a very faint wear (2026-12-17, R4-8; it read: rim, rings and mono only, in opaque tones 20 % darker): tiny, irregular, repeated grains (4 scuffs, each of a few grains and a few specks), black on a light field and white on a field too dark to darken (a luminance below 32 of 255, from 0.299 R + 0.587 G + 0.114 B, of the colour that shows at the centre of the grain). On rim, rings and mono, which look the same at every turn without it, black is at 7 % and white at 3.15 %; on every other design they are at 4 % and 1.8 %, fainter still. Grains that overlap MUST NOT add up. The wear MUST be deterministic from the album id, MUST change neither the design nor the colour roles that the album id gives, MUST lie wholly inside the label (no grain reaches the ring), MUST be gathered unevenly, so that the label's turn can be read, MUST NOT be text, and MUST be drawn as part of the vector label (never rasterised or downscaled), so that it turns, squashes and scales with the label at every size of a trip and is cut by the label ring and by the hole like the rest of the label. The label on the back of the sleeve is the same print, wear included; the band on it has no wear. (It read: no design was worn.)

#### Scenario: Same album, same label
- GIVEN an album id and its cover
- WHEN the label is generated twice, in different sessions
- THEN both labels are identical, the wear included (G3 round 4, 2026-12-16)

#### Scenario: Variety
- GIVEN many albums with different ids, over palettes of every kind (monochrome, fewer than three colours, three colours in one family, three colours in several families)
- WHEN their labels are generated
- THEN more than one archetype appears
- AND all twelve designs appear, and no design is chosen for more than 25 % of the albums (2026-12-17, R4-9; it read sixteen)

#### Scenario: Leading colour on every label (G3 round 4, 2026-12-16, R4-1)
- GIVEN 200 album ids, each with a palette of every kind (monochrome, two colours, three colours in one family, three colours in several families)
- WHEN their labels are generated
- THEN the first colour of the palette is on every label, as that colour
- AND a two-colour design holds exactly the palette's first two colours and a three-colour design all three

#### Scenario: A cover of several colours shows three (G3 round 4, 2026-12-16, R4-1 and R4-2)
- GIVEN a cover with three hue families that each cover at least 6 % of it (for example a red, a blue and a yellow)
- WHEN its palette and label are generated
- THEN the palette is the head of each of the three families, the most salient first
- AND the label is a three-colour design that shows all three, never a two-colour design

#### Scenario: A cover whose lead is grey and that has three families (G3 round 4, 2026-12-16, Q2)
- GIVEN a cover whose most salient colour is a grey and that has three hue families
- WHEN its palette is generated
- THEN the palette is the three family heads, the grey is not in it, and the head of the most salient family is the first colour and leads
- AND the label holds that leading colour

#### Scenario: Two families and one is missing (G3 round 4, 2026-12-16, R4-2)
- GIVEN a cover of two families (for example a red and a blue) whose palette of colours held no blue
- WHEN its palette is generated
- THEN the first and second colours are as before and the blue family's head is the third colour, also when the palette had only two colours

#### Scenario: Shades of one colour keep their palette (G3 round 4, 2026-12-16, R4-2)
- GIVEN a cover of one blue in three shades, and a grey cover
- WHEN their palettes are generated
- THEN each has the same colours as before this change, with one family and with none
- AND the blue cover's label may be a three-colour or a two-colour design

#### Scenario: Hues 44 and 46 degrees apart (G3 round 4, 2026-12-16, R4-2)
- GIVEN a cover with two colours 44 degrees apart in hue, and another with two 46 degrees apart, each pair also tried with its two hues on either side of 0 degrees
- WHEN their families are counted
- THEN the 44 degree pair is one family and the 46 degree pair is two, also when the pair spans 0 degrees

#### Scenario: A small family does not count (G3 round 4, 2026-12-16, R4-2)
- GIVEN a cover with a hue that covers less than 6 % of it
- WHEN its families are counted
- THEN that hue is not a family and does not change the palette

#### Scenario: Three colours in two families get a three-colour design (G3 round 4, 2026-12-16, R4-1)
- GIVEN many album ids with a palette of three colours in two families
- WHEN their labels are generated
- THEN every label is a three-colour design (rings, band, horizon, diagonal or segments), none is a two-colour design

#### Scenario: The new designs (2026-12-17, R4-9; it read six)
- GIVEN a palette of three colours and an album id for each of horizon, diagonal and segments
- WHEN the label is generated
- THEN horizon and diagonal are drawn as in the approved sheet `97-designs.png`, and segments as there but with eight parts of 45 degrees around its circle
- AND the nine older designs that stay are drawn exactly as before, apart from the wear

#### Scenario: A removed design leaves the other albums alone (2026-12-17, R4-9)
- GIVEN an album whose label was not quadrants, sunrise, crescent or thirds
- WHEN its label is generated with the twelve designs
- THEN it has the design and the colours it had
- AND an album whose label was one of those four has horizon, diagonal, band or segments, in that order

#### Scenario: Round designs are centred (G3 round 4, 2026-12-16, R4-3)
- GIVEN a label of rim, rings or mono
- WHEN its circles are read
- THEN each is centred exactly on the centre of the label, with no off-centre inner circle and no dash mark

#### Scenario: The second record of an album has its own label (G3 round 4, 2026-12-16, R4-7)

- GIVEN an album of three or four sides
- WHEN side A or B is on the platter
- THEN the label is the album's label, the same on both sides
- AND when side C or D is on the platter, the label is the second record's, the same on both sides
- AND the second record's label is the same design with its colours in other places, made only of the colours of the first
- AND for the designs `split` and `rays`, and for no other, it is another design with the same colours, because moving their colours would give the same label turned

#### Scenario: The label changes with the record, never in sight (G3 round 4, 2026-12-16, R4-7)

- GIVEN side A on the platter and an album of four sides
- WHEN the listener chooses side C
- THEN the record that leaves keeps its own label until it is in the sleeve
- AND the record that comes out carries the second record's label from its first tick
- AND when the listener turns a record over, its label does not change

#### Scenario: A round label shows its turn (G3 round 4, 2026-12-16, R4-4)
- GIVEN a record whose label is rim, rings or mono is on the platter and turns in 15 degree steps
- WHEN the label is observed at two steps
- THEN the grains of the wear are at different places, so the two views differ, whereas without wear a round design would look the same at every step
- AND the grains are tiny irregular marks, never text, and no label colour lies outside the label ring or inside the hole

#### Scenario: Every design is worn (2026-12-17, R4-8; it read: only the round designs)
- GIVEN labels of all twelve designs, for both records
- WHEN they are generated
- THEN each carries the wear, at 7 % black and 3.15 % white on rim, rings and mono and at 4 % and 1.8 % on the other nine

#### Scenario: The wear is subtle and bounded (G3 round 4, 2026-12-16, R4-4)
- GIVEN 1,000 album ids
- WHEN their wear is generated
- THEN each has 4 scuffs and between 4 and 32 grains, with a grain's radius between 0.0143 and 0.0299 of the label's radius and a speck's between 0.0072 and 0.0117
- AND the grains together cover never more than 2 % of the disc, and 0.6 to 0.9 % on average over the ids
- AND the scuffs are gathered unevenly: for every id some sector of at least 176 degrees holds no scuff centre, and the length of the area-weighted mean direction of the wear, 0 for an even spread and 1 for a single point, has a median of at least 0.35 over the ids and is at least 0.2 for 90 % of them

#### Scenario: Black on light and white on dark (2026-12-17, R4-8)
- GIVEN a design with light and dark fields
- WHEN its grains are drawn
- THEN each is drawn once, black where the colour at its centre has a luminance of 32 or more and white where it is darker
- AND two grains that overlap are no stronger where they meet, and none reaches the label ring

#### Scenario: The same print on the sleeve back (G3 round 4, 2026-12-16, R4-4)
- GIVEN a record is on the platter and the back of its sleeve is shown
- WHEN the label on the card is compared with the one on the platter
- THEN they are the same label, wear included
- AND the card's band, drawn from the palette's colours in order, has no wear

#### Scenario: Sleeve keeps the cover
- GIVEN a record with a derived label is on the platter
- WHEN the sleeve in the bay is observed
- THEN it shows the real cover, not the label

#### Scenario: No label pixel past the ring (G3 round 2, 2026-12-12)
- GIVEN a record with a derived label is on the platter, at any scale from 1x to 4x
- WHEN the label is observed while the record is still, and at several angles while it turns
- THEN no label colour is drawn outside the interior of the label ring, on any pixel
- AND the check is made on the rendered webview, not on a stand-in raster
- AND no label colour is drawn inside the record's central hole, whose pixels are those of the spindle behind it (G3 round 3, 2026-12-15, R3-2)

#### Scenario: Vivid accent leads (G3 round 2, 2026-12-13, R2-D13)
- GIVEN a cover with a vivid accent over a large neutral field
- WHEN its palette is extracted
- THEN the accent is the first colour
- AND the second colour is the qualifying colour with the largest lightness difference from it

#### Scenario: Accent not darkened by its shadows (G3 round 2, 2026-12-13, R2-D13)
- GIVEN a cover whose accent area has lit and shaded parts
- WHEN its palette is extracted
- THEN the accent's colour is drawn from its lit, saturated part, not the average of the whole area

#### Scenario: Deterministic palette (G3 round 2, 2026-12-13, R2-D13)
- GIVEN one cover
- WHEN its palette is extracted twice, in different sessions
- THEN both palettes have identical colours

### Requirement: Track list on the back of the sleeve

The track list MUST live on the back of the sleeve, not on the display. Pressing or tapping the sleeve in the bay MUST pull it out, enlarged over the device, and turn it over to show its back. The back MUST be a paper card in the label colours that shows one side at a time, the side on the platter (the record's title and artist, then that side's tracks with their times), and MUST offer a key per side (A, B, C, D, grouped by disc) that puts that side on the platter, every side key the same whole number of art pixels wide, so that the groups of keys are equal too; it MUST NOT scroll. While the sleeve is out, the bay MUST be empty, including during the pull-out. Choosing a side or a track happens there, under the same rules as today: unconfirmed when cued or at runout, and with the confirmation gesture mid-side with the needle up. The confirmation to change side MUST be two static rows ("Put side B on the platter?" and "You lose your place.", with the actual side letter in the first row; the second row read "You lose your place on side A." before G3 round 2, 2026-12-12, and did not fit at 2x), with no marquee and no pause key inside the question. While that question is asked, the list MUST show the tracks of the side asked for (to read, not to press), so that the listener sees what is on it before confirming; Cancel or Escape puts the list of the side on the platter back. (G3 round 2, 2026-12-12) When the side asked for has more tracks than one page holds, the question's key row MUST carry the paging keys `<` and `>` before Confirm and Cancel, so the whole side can be read before confirming; the page position MUST be announced to screen readers and MUST NOT be drawn, and the question's rows and key row MUST keep the room reserved for them. While the sleeve is out, the rest of the device (fader, actions strip and keys) MUST be inert, and a click on the moving sleeve box MUST close the sleeve (or reverse the motion) rather than pass through, focus MUST stay inside the back of the sleeve, and Escape MUST close the sleeve from anywhere. The settings panel, opened from the top bar by pointer, is the one thing that goes over the sleeve: while it is open, focus and Escape are its own, and closing it leaves the sleeve open with focus on the settings button (see "Settings panel"). After a choice (or when the listener closes the sleeve) the sleeve MUST return to the bay. The pull-out and turn-over MUST read as one fluid, legible motion, so the listener always understands what happened. Under reduced motion it MUST be an instant change. The back of the sleeve MUST be operable by keyboard and exposed to screen readers (the side shown as a group, its tracks as buttons, the side keys as buttons). The display MUST keep only the title (marquee) and notices (the side time moved to the speed plate in G3 round 2, 2026-12-12); while a turntable fault or a volume failure shows, it MUST use its two rows as one message: row 1 states what happened and row 2 what to do, both static and fitting their rows, and the record title MUST return when the fault clears. (G3 round 2, 2026-12-12) While a side plays, the sleeve in the bay MUST stay a button, announced as not available (`aria-disabled`) with the description "Lift the needle first"; pressing it MUST NOT pull the sleeve out, MUST show "Lift the needle first." in the second row of the display for 3 seconds as a polite status (not an alert), and MUST show the Drop/Lift key's pressed frame for 2 frames (a pulse, never more than three a second, none under reduced motion) to point at the key that lifts the needle. (Previously: the back listed all sides with their tracks at once.)

#### Scenario: Open the sleeve
- GIVEN a record is cued
- WHEN the user presses the sleeve in the bay
- THEN the sleeve is enlarged over the device and shows its back as a paper card in the label colours, with one side's tracks and a key per side
- AND the bay is empty, including during the pull-out
- AND focus moves into the back of the sleeve
- AND the fader, actions strip and keys are inert

#### Scenario: Lift the needle first (G3 round 2, 2026-12-12)
- GIVEN a side is playing
- WHEN the user presses the sleeve in the bay, by pointer or by Enter or Space
- THEN the sleeve does not open, and the bay stays a focusable button with the description "Lift the needle first"
- AND display row 2 says "Lift the needle first." for 3 seconds, in a polite status and not an alert, and then returns to the heading
- AND the Drop/Lift key shows its pressed frame for 2 frames, never more than three times a second however fast the bay is pressed
- AND under reduced motion the key does not pulse and the text still shows
- AND a fault, a volume failure or a notice in row 2 is not replaced by the hint

#### Scenario: One side at a time
- GIVEN the back of the sleeve is shown for a four-side set with side A cued
- THEN only the tracks of side A are listed, with a key for each of the four sides
- AND no part of the card scrolls
- WHEN the user presses the key for side C
- THEN side C is put on the platter under the choosing rules above and the sleeve returns to the bay

#### Scenario: Click on the moving box and Escape
- GIVEN the sleeve is pulled out, or is moving, and the settings panel is closed
- WHEN the user clicks the moving sleeve box, or presses Escape wherever focus is
- THEN the sleeve closes (or reverses) and nothing behind it is activated
- AND focus lands on a visible control

#### Scenario: Choose and return
- GIVEN the back of the sleeve is shown and the record is cued
- WHEN the user chooses a track
- THEN the track is cued without a confirmation
- AND the sleeve returns to the bay

#### Scenario: Mid-side confirmation
- GIVEN the needle is lifted mid-side
- WHEN the user chooses another track on the back of the sleeve
- THEN the confirmation gesture is required before the needle moves

#### Scenario: Change-side confirmation
- GIVEN the needle is lifted mid-side on side A
- WHEN the user chooses side B on the back of the sleeve
- THEN two static rows ask "Put side B on the platter?" and "You lose your place." (G3 round 2, 2026-12-12; the second row read "You lose your place on side A.")
- AND no marquee or pause key appears inside the question, and Confirm is the first key reached by Tab when the side asked for fits one page (when it has more pages the paging keys come first, see "A paged side asked for")
- AND the list shows the tracks of side B under the question, under a heading that names side B
- AND Cancel puts the tracks of side A back

#### Scenario: A paged side asked for (G3 round 2, 2026-12-12)
- GIVEN the needle is lifted mid-side on side A and side B has more tracks than one page holds
- WHEN the user chooses side B on the back of the sleeve
- THEN the question's key row holds `<`, `>`, Confirm and Cancel, in that order, and the list shows the first page of side B
- AND `<` is disabled on the first page and `>` on the last, both named "Previous page" and "Next page" and both still reached by Tab
- AND pressing `>` shows the next page of side B and "Page 2 of M" is announced to screen readers, not drawn
- AND Confirm still puts side B on the platter, whatever page is shown, and Cancel or Escape puts the tracks of side A back
- AND a new question starts on the first page of the side asked for

#### Scenario: A side key with the record cued
- GIVEN the record is cued (or at runout) and the back of the sleeve is shown
- WHEN the user presses the key for another side
- THEN that side is put on the platter at once, with no question and no preview

#### Scenario: Reduced motion
- GIVEN reduced motion is requested
- WHEN the user opens or closes the sleeve
- THEN the change is instant, with no pull-out or turn-over animation

#### Scenario: Display content
- GIVEN any state with a record loaded
- WHEN the display is observed
- THEN it shows the title, the time and notices, and no track list

#### Scenario: Fault on the display
- GIVEN a turntable fault (for example no device) or a volume failure is showing
- WHEN the display is observed
- THEN row 1 states what happened ("No device found") and row 2 what to do ("Open Spotify on a device")
- AND both rows are static and fit their rows without scrolling
- AND when the fault clears, the record title returns

### Requirement: Crate shelf

When the platter is empty and no record is loaded, the shelf MUST be a crate the listener flips through: one large cover at a time, like digging in a record-store bin. Flipping MUST be operable by keyboard, and the current album MUST be announced to screen readers. The cover, the flip keys and the "Put on the turntable" key MUST all be visible at once, without scrolling. (G3 round 3, 2026-12-15, R3-7) The shelf panel MUST take the whole body of the device (the history and the shelf's open sleeve take the same full-height panel, see "Layout spacing"): it starts at art row 64, directly under the display, and runs to the end of the body (231 art px high), so that no part of the deck (the volume fader, the Drop/Lift key, the plate, the bay, the cue lever and the target light) shows under it, over it or at its edge, and those parts are inert while it is shown (apart from the cells through which the deck shows while the shelf dissolves or returns in a trip, see "The shelf dissolves and returns cell by cell"). From top to bottom the panel MUST hold two centred lines (the counter "Album 1 of 32", and the title with the artists, apart so that few of them have to move; 2026-12-17, R3-9, it was one announce line), the cover at its present size (110 art px with its border at 3x) and two rows of keys. The keys MUST sit close under the ledge (8 art px), the keys of a row MUST show panel between their outlines, and the free space MUST lie at the edges of the panel (it was equal space above, between and below the three groups). Two sleeves MUST show behind the cover, 3 art px and 6 art px above it and 3 and 6 art px narrower on each side, each with a lit top edge, and a thin ledge, 4 art px high (an `ink` outline with `mist` and `sage` lines), MUST sit under the cover, 10 art px wider on each side than the cover (it is where the crate flip of slice 5j-7 drops the front sleeve). The sleeves behind SHOULD be honest at the ends of the crate: as many as there are albums after the current one, up to two, so none behind the last album; if that is not done, the two sleeves are constant. The status and error lines MUST keep a place in the panel. (Previously: no statement about everything fitting; the session block above the shelf pushed "Put on the turntable" out of view; and the lower deck showed below the panel, and the cue lever and the target light over it.)

#### Scenario: Flip through the crate
- GIVEN the shelf is shown with several albums
- WHEN the user presses the next or previous key
- THEN the next or previous cover is shown, one at a time

#### Scenario: Everything visible at once
- GIVEN the shelf is shown with an album selected, at any scale from 2x to 4x
- WHEN the panel is observed
- THEN the cover, the flip keys and "Put on the turntable" are all fully inside the panel
- AND no scrolling is needed to reach any of them

#### Scenario: The shelf takes the whole body (G3 round 3, 2026-12-15, R3-7)
- GIVEN the shelf is shown at rest with an album selected, at any scale from 2x to 4x and in either face
- WHEN the panel and the deck are observed
- THEN the panel spans from art row 64 to the end of the body, 231 art px high
- AND no pixel of the volume fader, the Drop/Lift key, the plate, the bay, the cue lever or the target light shows under it, over it or at its edge, and none of them can be focused or activated while the shelf is shown
- AND the cover, the flip keys, "History" and "Put on the turntable" are all fully inside the panel, with no scrolling

#### Scenario: The cover, the sleeves behind it and the ledge (G3 round 3, 2026-12-15, R3-7)
- GIVEN the shelf is shown with at least two albums after the selected one
- WHEN the cover group is observed
- THEN the cover is at its present size, two sleeves show behind it, 3 art px and 6 art px above it and 3 and 6 art px narrower on each side, each with a lit top edge, and a ledge 4 art px high (an `ink` outline with `mist` and `sage` lines) sits under the cover, 10 art px wider than it on each side
- AND everything in the group is in the four device tones apart from the cover's own colours, with no blur and no alpha

#### Scenario: No sleeve behind the last album (G3 round 3, 2026-12-15, R3-7)
- GIVEN the crate is flipped to the last album, and then to the one before it
- WHEN the cover group is observed
- THEN no sleeve shows behind the last album's cover and one shows behind the cover before it (as many sleeves as there are albums after the current one, up to two), and the sleeves behind are otherwise as above
- AND if the crate does not keep count, it shows its two sleeves behind every cover, never a different number from one album to the next

#### Scenario: The counter on a line of its own (2026-12-17, R3-9)
- GIVEN the shelf is shown at any scale from 2x to 4x and in either face
- WHEN the space over the cover is observed
- THEN the counter is one centred line and "title, artists" is the next, in `mist` on `shade`, and a line moves only when it does not fit by itself
- AND screen readers hear one sentence for an album, "Album 1 of 32: title, artists"

#### Scenario: Keys close to the ledge and a place for the status line (2026-12-17, R3-9; it was "Even spacing and a place for the status line")
- GIVEN the shelf is shown at any scale from 2x to 4x
- WHEN the key rows are measured
- THEN the outline of the first row is 8 art px under the ledge, which reads as equal to the space between the album's line and the sleeves behind the cover (7 art px), 2 art px of panel show between the outlines of two keys of a row, and the space under the second row is the largest of the panel
- AND the status or error line has its own place in that space: showing or clearing a status or an error moves no other element and fits without scrolling

#### Scenario: Keyboard
- GIVEN the crate has focus
- WHEN the user uses the keyboard alone
- THEN they can flip through the albums and choose one

### Requirement: Layout spacing

Text areas MUST keep at least 3 art pixels of air between the text and the border of the area that holds it, and top-bar buttons MUST be at least 3 art pixels apart. Text and keys MUST NOT touch: at least one clear art row MUST lie between a line of text and the ink edge of a key under it. The sleeve bay MUST be about 90 x 90 art pixels (frame included) and the keys MUST stay readable and well spaced beside it. The speed marking MUST be a plate that is not interactive (there are no 33 or 45 keys) and carries the side counter (G3 round 2, 2026-12-12; it was an engraved "33 1/3" plate), centred between the Drop/Lift key and the bay with equal air on both sides, and the big start/stop key on the chassis MUST be the Drop/Lift control; there MUST be no separate floating play/pause key. Every panel other than the three full-height ones named below and the settings panel (that is, the sleeve back) MUST end above the fader row, with a few art pixels of air, so it never covers the fader. The three exceptions are the shelf, the history and the shelf's open sleeve (G3 round 3, 2026-12-15, R3-7, widened by the maintainer's answer): each is the same full-height panel, from art row 64 to the end of the body (231 art px high), and hides the deck, the fader included, as in "Crate shelf"; the three show only while no record is on the platter, and the history and the open sleeve show more entries or tracks per page than before and still page, never scroll (it read "every panel (shelf, history, open sleeve, sleeve back, settings) MUST end above the fader row"). The settings panel has one size, with or without a record on the platter: it covers the fader and runs down to the same last row as the full-height panels (see "Settings panel"). The fader MUST be inert only while a modal (the settings panel, or the sleeve while it is out) is open or while one of the three full-height panels hides it, and MUST NOT be operable under any of them (it read "operable while the shelf or history panel is open"); any control a panel covers, such as the actions strip, MUST be hidden and inert while that panel is shown, and no part of the scene MUST show at a panel edge.

#### Scenario: Air around text
- GIVEN the layout geometry
- WHEN every text area is measured against its container
- THEN each side has at least 3 art pixels of air
- AND adjacent top-bar buttons are at least 3 art pixels apart

#### Scenario: The login key does not touch the text
- GIVEN the login screen, at 2x, 3x and 4x and in either face
- WHEN the space between the text and the key under it is measured
- THEN at least one clear art row lies between the text and the key's ink edge

#### Scenario: Panels end above the fader (amended, G3 round 3, 2026-12-15, R3-7)
- GIVEN a record is on the platter and the sleeve back is open, at any scale from 2x to 4x
- WHEN the panel's bottom edge is measured against the fader row
- THEN the panel ends above the fader, with air between them
- AND the actions strip and the fader cannot be focused or activated until the panel closes
- AND the settings panel does not end above the fader: it covers it, with a record on the platter or without one
- AND the shelf, the history and the shelf's open sleeve do not end above the fader either: each takes the whole body and hides the deck, see "The history and the open sleeve take the whole body"

#### Scenario: The history and the open sleeve take the whole body (G3 round 3, 2026-12-15, R3-7)
- GIVEN no record is on the platter and the history, or the shelf's open sleeve, is shown, at any scale from 2x to 4x and in either face
- WHEN the panel and the deck are observed
- THEN the panel spans from art row 64 to the end of the body, 231 art px high, the same as the shelf panel
- AND no pixel of the volume fader, the Drop/Lift key, the plate, the bay, the cue lever or the target light shows under it, over it or at its edge, and the fader cannot be focused or activated
- AND the history shows more whole entries per page, and the open sleeve more tracks per page, than they did when they ended above the fader, with no scrollbar and nothing cut off without a way to reach it
- AND the settings panel, opened over any of them, covers it down to the same last row, so that none of its keys shows below Settings (2026-12-17, R3-9)

#### Scenario: Speed plate and Drop/Lift key
- GIVEN a record is cued on the platter
- WHEN the chassis controls are observed
- THEN the speed plate is shown with the side counter (G3 round 2, 2026-12-12; it showed an engraved "33 1/3") and cannot be focused or activated
- AND the big start/stop key drops or lifts the needle, and no other play/pause key exists

#### Scenario: Plate centred between the key and the bay (G3 round 2, 2026-12-12)
- GIVEN the layout geometry
- WHEN the plate is measured between ink outlines
- THEN there are 5 art px of air between the Drop/Lift key and the plate and 5 between the plate and the bay (the `speedPlate` rect is `{ x: 49, y: 262, w: 46, h: 16 }`)
- AND the plate is centred vertically on the key's ink rows, and its air to the volume fader block stays at least 3 art px

#### Scenario: Plate glass (G3 round 2, 2026-12-12)
- GIVEN the speed plate is shown
- WHEN its layers are read back to front
- THEN they are the chassis plate face (ink outline, `shade` face, a `sage` lip on its bottom row and right column), the CRT lines when the effect is on, the two corner glints of the `plate-frame` sprite and the live counter
- AND the counter stays on glass rows 4 to 8 and the glints on rows 1 to 3 and 10 to 12, so they never overlap
- AND no other sunk part of the chassis changes its lip

#### Scenario: Keys on the art grid
- GIVEN any key that holds one word, at any scale from 2x to 4x and in either face
- WHEN its width is measured in art pixels
- THEN it is a whole number, at least the word and the key's border and padding
- AND a panel that pages shows no paging keys for a single page, only "Page 1 of 1"

#### Scenario: Pager and rows at rest
- GIVEN a panel that pages (history, the open sleeve, the back of the sleeve)
- WHEN the listener moves from page to page
- THEN the pager row (and Close below it) stays at the same y on every page
- AND there are at least 2 art pixels between the content and the pager row, and between the Back key and the heading under it

#### Scenario: Close keys
- GIVEN the settings panel, the shelf's open sleeve or the back of the sleeve is shown
- WHEN its Close key is read
- THEN the visible label is "Close" on all of them and it is the last key of the panel
- AND its accessible name starts with that word and says more only where the window's own Close key is on screen with the panel ("Close settings", "Close sleeve")

#### Scenario: The open sleeve's one key row and its air (G3 round 5, 2026-12-17, R5-1 to R5-4)
- GIVEN the shelf's open sleeve is shown for an album with at least one playable side
- WHEN its keys are read
- THEN they are one row: "Put it on" at the left (accessible name "Put it on the turntable") and "Close" at the right (accessible name "Close sleeve"), the last key of the panel, each as wide as its word, like the pager's keys above them
- AND with no playable side, or with no way to put the album on the turntable, the row holds "Close" alone, still at the right
- AND the crate's own key keeps its name "Put on the turntable"
- AND the side heading reads "Side A 15:08", with a space between the side and its time
- AND 2 art pixels of air lie under every side heading, above every side heading that follows another side on the same page, between the pager row and the key row (on top of the gap between them) and between the key row and the bottom of the panel, at every scale and in both faces
- AND the page holds what the layout's arithmetic allows (the capacity less the heading and its air), never a measurement of the DOM, and no track is dropped: what does not fit goes to the next page

#### Scenario: Key families
- GIVEN the actions strip and the back of the sleeve are shown
- WHEN their keys are compared
- THEN the strip's keys, word or icon, are mist on shade
- AND the card's keys are ink on mist, the side in use in sage, and a key that is off flat in shade
- AND the second row of the display is one tone, mist, for its heading and its text

#### Scenario: Hover
- GIVEN any key that can be pressed
- WHEN the pointer is over it
- THEN its face goes to ink with mist text, a face no other state uses, and the press (swapped edges, same face) is told apart from it
- AND a key that is off shows no hover

### Requirement: Reduced motion and flash limit

With `prefers-reduced-motion`, every animation MUST become an instant state change. No element MUST flash more than three times per second.

#### Scenario: Reduced motion
- GIVEN reduced motion is requested
- WHEN the needle drops
- THEN the arm and platter change state instantly

### Requirement: Title marquee

The track title MUST scroll only when it overflows its display, in whole-pixel steps, pausing at the start of each pass, and the user MUST be able to pause it. The full title MUST remain the accessible name. Under reduced motion, and for a line that is clipped instead of moving (the display rows at scale 1), a truncated title MUST be shown with its full text, wrapped over more than one line if need be, in a panel on focus or hover, and the line MUST be a tab stop while its text is truncated. A paused title MUST show a small pause glyph in the palette; a pause key MUST NOT appear inside a question. A title that moves MUST move in whole-pixel steps driven by elapsed time, so that steps land one frame apart.

#### Scenario: Fits
- GIVEN a title that fits
- WHEN it is shown
- THEN it does not move

#### Scenario: Overflow
- GIVEN a long title
- WHEN it is shown
- THEN it scrolls and the user can pause it

### Requirement: No scrolling

No surface of the app MUST scroll: the window, the display, the panels (shelf, history, settings), the sleeve back and the actions strip MUST never show a scrollbar and MUST NOT respond to wheel, touch or keyboard scrolling. Content that would exceed its box MUST be paged with device keys, as the crate already flips one cover at a time, or, for a single line of text, shown with the marquee or ellipsis behavior of "Title marquee". Notices MUST fit their box, either as copy short enough to fit or as a single line using the marquee. The marquee moves text inside a fixed box and is not scrolling of the box. The fit guarantee holds at every integer scale from 2x to 4x and with the accessible font on. At 1x (only on a monitor whose work area is under 400 x 600 physical px) nothing scrolls either, but text that does not fit its box MAY be clipped with an ellipsis. The rule MUST be test-checkable: the styles contain no `overflow` (or `overflow-x`/`overflow-y`) value of `auto`, `scroll` or `overlay`, and in the layout tests no rendered content is taller or wider than the box that holds it.

#### Scenario: No scrollbar at any scale
- GIVEN any screen (logged out, shelf, history, settings, sleeve back, playing, runout, error)
- WHEN it is shown at 1x, 2x, 3x and 4x
- THEN no scrollbar is visible on the window, display, any panel or the actions strip
- AND wheel, touch and keyboard scroll inputs move nothing
- AND at 2x, 3x and 4x every text fits its box; at 1x text that does not fit ends in an ellipsis

#### Scenario: Excess content is paged or truncated
- GIVEN content with more items or longer text than its box holds
- WHEN it is shown
- THEN the items are paged with prev/next keys, or a single line of text uses the marquee or ellipsis
- AND nothing is cut off without a way to reach it

#### Scenario: Notice fits
- GIVEN a notice is shown on the display or in the actions strip (for example a volume failure)
- WHEN it is measured against its box
- THEN it fits inside the box, as short copy or as a one-line marquee
- AND no part of the box scrolls

#### Scenario: Styles rule
- GIVEN the app's stylesheets
- WHEN they are checked
- THEN no declaration sets `overflow`, `overflow-x` or `overflow-y` to `auto`, `scroll` or `overlay`

#### Scenario: Layout bounds
- GIVEN the layout tests render each screen with long titles, many albums and many history entries
- WHEN every content element is measured against its containing box
- THEN none exceeds the box in height or width

#### Scenario: The side question pages, no scroll (G3 round 2, 2026-12-12)
- GIVEN the needle is lifted mid-side and the user asks for another side whose tracks need more than one page
- WHEN the question is shown at any scale from 2x to 4x, in either face
- THEN both rows of the question fit one row each of the card with no marquee, and its key row (`<`, `>`, Confirm, Cancel) fits the panel's 172 art px
- AND the tracks of the side asked for are reached by paging with the question's own keys, with no scrollbar and nothing cut off without a way to reach it
- AND the question, its key row and the list take no more room than the reserved bottom region and the list, so asking never moves the list

### Requirement: Optional CRT effect

The display panel MUST show a CRT effect, on by default, that the user can turn off from the settings panel. It MUST apply to the display panel and, since G3 round 2 (2026-12-12), to the glass of the speed plate's counter, and to nothing else, and MUST stay below text, never above it. It MUST always be static (no flicker or animated part), so reduced motion needs no special case. (Previously: optional, off by default, and off under reduced motion unless enabled.)

#### Scenario: Default
- GIVEN a first launch
- WHEN the display is shown
- THEN the CRT effect is applied to the display panel and the plate glass only (G3 round 2, 2026-12-12; it was the display panel only)

#### Scenario: Text above the effect
- GIVEN the effect is on
- WHEN text is shown on the display
- THEN the text sits on top of the effect and is unaffected by it

#### Scenario: Turned off
- GIVEN the effect is on
- WHEN the user turns it off in the settings panel
- THEN no CRT effect is applied

#### Scenario: The plate follows the effect (G3 round 2, 2026-12-12)
- GIVEN the effect is on
- WHEN the speed plate is shown
- THEN its glass has CRT lines one device row thick on every other art row, counted from the top of the glass, behind the counter and the glints
- AND when the user turns the effect off the plate's lines go with the display's, and the counter, the glints and the plate face stay

#### Scenario: Reduced motion
- GIVEN reduced motion is requested and the effect is on
- WHEN the display is shown
- THEN the effect is static, the same as without reduced motion

### Requirement: Listening history access

The listening history MUST be reached from the shelf through a "History" key that swaps the collection for the history, and back. The history panel MUST take the whole body, the same full-height panel as the shelf (art row 64 to the end of the body, 231 art px high): no part of the deck shows under it and the fader is not operable under it, there being no record on the platter then, and it shows more entries per page than before (G3 round 3, 2026-12-15, R3-7; it read "in the same area", and the panel ended above the fader row). It MUST NOT be offered or shown while a record is on the platter: a record that arrives while it is open closes it, and an eject always ends with it closed (see "An eject always returns to the crate"). The history is paged, never scrolled (see "History paging" in the listening-history spec and "No scrolling").

#### Scenario: Open history
- GIVEN the shelf is shown
- WHEN the user presses "History"
- THEN the history replaces the collection, and a key returns to the shelf
- AND the history panel spans from art row 64 to the end of the body like the shelf, no deck part shows under it, and the fader is not operable while it is open (G3 round 3, 2026-12-15)

### Requirement: Display preferences persist

The always-on-top, accessible-font and CRT choices, and the window size choice (G3 round 2, 2026-12-12), MUST survive an app restart.

A choice MUST change only when the listener changes it.

The preferences file is a JSON object, and the app MUST read each of the four choices on its own:

- A missing key MUST give the default of that choice.
- A value that the app does not understand MUST give the default of that choice. It MUST NOT change what is read for the other three.
- A window size that is a whole number outside 2x to 4x, negative or too large for a window, MUST be read as no choice. A number that JSON readers cannot hold at all (such as `1e400`) makes the file one that is not understood.
- A window size that is neither a whole number nor empty (`null`) is a value that the app does not understand.
- A key that the app does not know MUST NOT be used.

A missing file MUST give the defaults and MUST NOT be treated as a problem.

Later versions depend on this rule: the preferences file stays a JSON object, and a key never changes its meaning. A new meaning gets a new key.

#### Scenario: Restart
- GIVEN the user enabled the accessible font
- WHEN the app is closed and opened again
- THEN the accessible font is still active

#### Scenario: Window size restart (G3 round 2, 2026-12-12)
- GIVEN the user chose 2x on a display that fits 3x
- WHEN the app is closed and opened again
- THEN the window opens at 2x
- AND a preferences file saved before this choice existed opens at the largest that fits and keeps its other choices
- AND a stored size outside 2x to 4x is read as no choice

#### Scenario: Always on top is not understood
- GIVEN a file with a text in `alwaysOnTop`, the accessible font on, the CRT effect off and a window size of 2x
- WHEN the app starts
- THEN always on top is off
- AND the accessible font is on, the CRT effect is off and the window size is 2x

#### Scenario: The accessible font is not understood
- GIVEN a file with a number in `accessibleFont`, always on top on, the CRT effect off and a window size of 2x
- WHEN the app starts
- THEN the accessible font is off
- AND always on top is on, the CRT effect is off and the window size is 2x

#### Scenario: The CRT choice is not understood
- GIVEN a file with `"crt": "soft"`, always on top on, the accessible font on and a window size of 2x
- WHEN the app starts
- THEN the CRT effect is on
- AND always on top is on, the accessible font is on and the window size is 2x

#### Scenario: The window size is not understood
- GIVEN a file with a text or a number with a fraction in `windowScale`, always on top on, the accessible font on and the CRT effect off
- WHEN the app starts
- THEN no window size is chosen
- AND always on top is on, the accessible font is on and the CRT effect is off

#### Scenario: A whole number that is no window size
- GIVEN a file with a window size of 1, 7, -1 or a number too large to be any size, and the CRT effect off
- WHEN the app starts
- THEN no window size is chosen and the CRT effect is off

#### Scenario: A key is missing
- GIVEN a file that holds only the accessible font, on
- WHEN the app starts
- THEN the accessible font is on
- AND always on top is off, the CRT effect is on and no window size is chosen

#### Scenario: A first launch
- GIVEN there is no preferences file
- WHEN the app starts
- THEN the defaults are in force and no problem is reported

### Requirement: Observable states

The UI MUST expose distinct states: logged out, loading, shelf (empty / populated / stale), side idle, playing, runout (awaiting flip), no device, and error. With no record on the platter, the display MUST NOT ask for a record while Spotify is not connected: once the session has been checked and it is not connected, its rows are "The platter is empty" and "Connect to Spotify first.". While the session is still being checked at launch, the rows are those of a connected listener. While a pause that did not reach Spotify is still to be told (see "A pause that does not arrive" in the turntable-playback spec), its two rows MUST take the place of these.

#### Scenario: Runout
- GIVEN a side ends
- WHEN the state changes
- THEN the runout state is shown until the user flips

#### Scenario: A command in flight
- GIVEN the Drop/Lift key is pressed and the command takes seconds to answer
- WHEN the first 100 ms have passed
- THEN the second row of the display already says "Lowering the needle…" or "Lifting the needle…" (and a polite status says it)
- AND the cue goes when the command settles, so a refusal or the new state is what is read

#### Scenario: Idle display copy (G3 round 2, 2026-12-12)
- GIVEN no record is on the platter and Spotify is connected
- WHEN the display is read at any scale from 2x to 4x, in either face
- THEN the first row says that the platter is empty and the second row says "Put a record on."
- AND the second row fits its box without a marquee

#### Scenario: Not connected
- GIVEN no record is on the platter and the session has been checked and is not connected
- WHEN the display is read at 2x, 3x and 4x, in either face
- THEN the first row says "The platter is empty" and the second row says "Connect to Spotify first."
- AND both rows fit 171 art px with no marquee

#### Scenario: The session is still being checked
- GIVEN the app has just opened and the session check has not answered
- WHEN the display is read
- THEN it shows the same text as before this change, and "Connect to Spotify first." is never shown to a listener whose session turns out to be connected

#### Scenario: The session connects
- GIVEN the display says "Connect to Spotify first." and focus is on a control that is still there afterwards, or on the display's heading
- WHEN the session connects
- THEN the second row says "Put a record on."
- AND focus does not move

#### Scenario: Row 2 holds the heading alone (G3 round 2, 2026-12-12)
- GIVEN a record is on the platter in any phase
- WHEN display row 2 is read at any scale from 2x to 4x, in either face
- THEN it holds the heading alone ("Playing side A", "Needle up on side A", "Side A has run out" or "Side A on the platter"), which fits the row with no marquee
- AND the display carries no clock: the side time is on the speed plate

#### Scenario: Side counter by state (G3 round 2, 2026-12-12)
- GIVEN the turntable in each state
- WHEN the counter on the speed plate is read
- THEN with no record, while loading and on a blank side the plate is empty
- AND a cued side shows "0:00/15:08" and a lifted needle the frozen position
- AND a playing side shows the elapsed time, which moves once a second and keeps moving under reduced motion (a clock is information, not decoration)
- AND the runout shows "15:08/15:08"

#### Scenario: A pause that did not arrive, with no record on
- GIVEN the listener took the record off and its pause did not reach Spotify
- WHEN the display is read with no record on the platter
- THEN the first row says "Spotify did not pause." and the second row says "Elepé will try again." or "Pause it in Spotify."
- AND when there is nothing more to tell of that pause, the rows of the empty platter come back

### Requirement: The playing track is named and announced

While a side plays, the first row of the display and the "Now playing" announcement to screen readers MUST name the track shown as "The track shown follows the side's clock" in the turntable-playback spec defines it, and MUST change with it without any action of the listener. Each change of track MUST be announced once; two tracks in a row with the same title MAY be announced as one. While the track shown stays the same, including through a correction of the clock that keeps it, it MUST NOT be announced again. While a notice takes the rows of the display, the notice stays; when the title returns, it MUST name the track shown at that moment.

#### Scenario: The title moves on at a boundary
- GIVEN side A is playing its first track, which lasts 200 seconds, and no read of the player is due before 215 s
- WHEN the side's clock reaches 200 s
- THEN the first row names the second track

#### Scenario: A screen reader hears a change of track once
- GIVEN a screen reader is on and side A plays two tracks of 200 and 240 seconds
- WHEN the clock reaches 200 s and a read at 215 s confirms the second track
- THEN "Now playing:" with the second track is announced exactly once

#### Scenario: A small correction announces nothing
- GIVEN the second track has just been announced and the clock is at 200.5 s
- WHEN a reading puts the clock at 199.5 s
- THEN the first row still names the second track
- AND nothing is announced, then or when the clock reaches 200 s again

#### Scenario: A seek back is announced once
- GIVEN the second track is named and the clock is at 205 s
- WHEN a reading puts the clock at 195 s
- THEN the first row names the first track and it is announced once

#### Scenario: Tracks passed during a sleep are not announced
- GIVEN side A was playing its first track when the computer went to sleep
- WHEN it wakes with the side's clock inside the third track
- THEN the first row names the third track and it is announced once
- AND the second track is not announced

### Requirement: Calm interaction

Opening the app MUST present state without playing audio. Playing, flipping and needle lift MUST require explicit user action. The app MUST produce no sound in v1.

#### Scenario: Launch
- GIVEN a stored session
- WHEN the window opens
- THEN the shelf shows and nothing plays

### Requirement: Skip friction

Lifting the needle MUST be a plain pause. Moving the needle to another place mid-side (another track or side, with the needle lifted partway through a side) MUST require a deliberate confirm gesture, distinct from normal controls and keyboard-accessible. At runout and while cued, choosing MUST NOT ask for confirmation.

#### Scenario: Keyboard
- GIVEN the needle lifted mid-side and a track chosen
- WHEN the confirm sequence is completed by keyboard
- THEN the needle is placed on the chosen track

### Requirement: Token isolation

The UI layer MUST access Spotify only through app commands and MUST NOT receive tokens.

#### Scenario: Inspection
- GIVEN the webview context
- WHEN its stored data is inspected
- THEN no token is present

### Requirement: Lines behind the sleeve back

While the sleeve is out, the background behind it MUST be crossed by dimming lines, so that the deck does not look usable. The lines are `shade` (`#4b5747`), one art row high, opaque and unblended, in whole art pixels, on every even art row from 18 to 296, across columns 1 to 198; row 296 stops at columns 2 and 197, inside the ink of the rounded corners. The odd rows between them are left as they were. No line MUST fall on rows 0 to 17, below row 296, on columns 0 and 199, on a clear pixel of the window, on the display (columns 10 to 189, rows 20 to 59), on the sleeve or on the platter's own pixels (so the record stays clear while the sleeve moves). The empty bay and the side counter MUST be lined. The lines follow the step of the sleeve that is on screen, out of the 8 steps at 12 per second of its motion: on step 1 out, and on the same step as the last one back, they are interlaced (only the even rows that are multiples of 4, one row in four); on steps 2 to 8 and at rest they are whole (every even row, one row in two); with the sleeve in the bay there are none. Under reduced motion they MUST appear whole at once and go at once. The lines MUST NOT take pointer events, MUST be hidden from assistive technology and MUST NOT cause any announcement. While the sleeve is at rest and the platter is still they MUST be still.

The one exception to the step rule is an action that follows the sleeve and draws dimming lines of its own: "Put back in the sleeve" pressed while the sleeve returns, or a record taken off from elsewhere while the sleeve is out. The lines MUST stay whole until that action's own lines are whole, so they neither go nor thin out in between. This wait MUST be bounded: once the eject was called, a record still on the platter 1.5 s later, or 250 ms after the eject was answered if that comes first, ends it and the lines go. An eject that takes the record off later than that draws its own lines again. If that action does not run, or motion is reduced, the lines MUST go with the sleeve: they MUST NOT stay on the deck with no sleeve out and no such action under way. An action that draws no lines of its own, such as a flip or a disc change, follows the step rule.

#### Scenario: The lines at rest
- GIVEN the sleeve back is at rest, at 2x, 3x or 4x, in either face, with the CRT effect on or off
- WHEN the pixels are read
- THEN column 5 is `#4b5747` on every even row from 18 to 296 and `#8e9a82` on the odd rows between them
- AND no line falls on rows 0 to 17, on columns 0 and 199, on columns 10 to 189 of rows 20 to 59, or on the sleeve
- AND every even row of the side counter and of the empty bay is `#4b5747` too, so the lines cross the counter's digits and both edges

#### Scenario: In and out by steps
- GIVEN the sleeve is in the bay and motion is not reduced
- WHEN the sleeve is pulled out and later closed
- THEN step 1 shows one line in four rows, steps 2 to 8 and the rest show one line in two, and the bay shows none
- AND closing shows the same steps backwards: whole lines, then one line in four on the last step back, then none

#### Scenario: Reversed halfway
- GIVEN the sleeve is on a step of its way out, or of its way back
- WHEN the listener reverses it
- THEN the sleeve turns back from that step and on every frame the lines are those of the step on screen

#### Scenario: Reduced motion
- GIVEN reduced motion is requested
- WHEN the sleeve is opened and later closed
- THEN the whole lines are there on the first frame with the sleeve back and gone on the first frame without it
- AND no frame shows one line in four rows

#### Scenario: The record is clear while the sleeve moves
- GIVEN a record is on the platter
- WHEN any step of the pull-out or of the return is observed
- THEN no line is drawn on the platter's own pixels, spindle included

#### Scenario: Still at rest
- GIVEN the sleeve back is at rest and the platter has stopped
- WHEN the screen is recorded for 5 seconds
- THEN the scene is not repainted

#### Scenario: The background takes no action
- GIVEN the sleeve back is at rest
- WHEN the listener clicks a lined part of the background
- THEN nothing happens, and a screen reader is told nothing about the lines

#### Scenario: "Put back in the sleeve" while the sleeve returns
- GIVEN the sleeve is on its way back to the bay
- WHEN the listener presses "Put back in the sleeve"
- THEN the lines stay whole, through the last step back and with the sleeve in the bay, until the lines of the eject's trip are whole
- AND no frame from the press to those whole lines shows fewer lines on the background outside the sleeve, whose cover stays clear in the bay

#### Scenario: The request is taken back
- GIVEN "Put back in the sleeve" was pressed while the sleeve was returning
- WHEN the sleeve is opened again before it reaches the bay
- THEN nothing is ejected, the sleeve goes out again and the lines follow the step rule, also on a later close

#### Scenario: The record leaves on its own
- GIVEN the sleeve back is out or moving, with or without a waiting "Put back in the sleeve"
- WHEN the record is removed from the platter from elsewhere
- THEN the sleeve goes at once and the lines stay whole until the lines of the eject's trip are whole
- AND under reduced motion, where no trip runs, the lines go in the same frame as the sleeve

#### Scenario: The action that was to follow does not run
- GIVEN the lines are staying on for a "Put back in the sleeve" that is waiting or was sent
- WHEN the eject fails, is refused, is not answered or never starts
- THEN the lines leave at most 250 ms after the answer, or 1.5 s after the call when there is none, and the deck is never left lined with no sleeve out and no trip running

#### Scenario: A flip or a disc change after the sleeve
- GIVEN the listener chose a side in the sleeve back that needs a flip or a disc change
- WHEN the sleeve returns and the change runs
- THEN the lines leave by the step rule and are gone before the change starts
- AND the flip or disc change shows no dimming lines

#### Scenario: A side starts from elsewhere
- GIVEN the sleeve back is open
- WHEN a side starts playing from another device or app
- THEN the sleeve goes at once and the lines go with it in the same frame, with no interlaced step
- AND the display shows the new state
### Requirement: A save keeps what the listener did not change

A save MUST start from what the file holds at that moment. It MUST write:

- each choice that the listener changed since the last save that worked, or since the start when none has worked
- each of the four keys that the file lacks, with the choice in force

Every other key and value in the file MUST keep its meaning, including keys that the app does not know and values that it does not understand. A value that the app does not understand MUST be replaced only when the listener changes that very choice. The spacing, the order of keys and the way a number is written MAY change.

When there is no file at the save, the app MUST write a new one with the four choices in force.

A save that fails MUST NOT undo the choice for the session, and the change MUST go out with the next save that works.

The app MUST NOT replace the file with a half written one. A crash of the app during a save MUST leave the old content or the new content. The one exception is a file that is not understood at all: a crash, or a last step that fails, may leave it only under the name it was kept aside with, and the next start then gives the defaults, as that file would. The app MUST ask the system to write the new content to the disk before it puts it in the place of the old file. This specification does not promise what a disk keeps after a power cut.

#### Scenario: An unknown key is kept
- GIVEN a file with the four choices and a key that the app does not know
- WHEN the listener turns always on top on
- THEN the file holds always on top on
- AND it still holds the unknown key with the same value

#### Scenario: A value not understood is kept when another choice changes
- GIVEN a file with `"crt": "soft"`
- WHEN the listener turns always on top on
- THEN the file still holds `"crt": "soft"`
- AND it holds always on top on

#### Scenario: A value not understood is replaced when that choice changes
- GIVEN a file with `"crt": "soft"`, so the CRT effect is on
- WHEN the listener turns the CRT effect off
- THEN the file holds the CRT effect off

#### Scenario: A window size out of range is kept when another choice changes
- GIVEN a file with a window size of 7
- WHEN the listener turns the accessible font on
- THEN the file still holds a window size of 7

#### Scenario: A window size out of range is replaced when the size changes
- GIVEN a file with a window size of 7
- WHEN the listener chooses 2x
- THEN the file holds a window size of 2x

#### Scenario: A missing key is added
- GIVEN a file that lacks the CRT key
- WHEN the listener turns always on top on
- THEN the file holds always on top on and the CRT effect on

#### Scenario: The file is gone at the save
- GIVEN the file was read at start and then removed
- WHEN the listener changes a choice
- THEN a new file holds the four choices in force

#### Scenario: A failed save goes out with the next one
- GIVEN the save of the accessible font, turned on, failed
- AND the accessible font stayed on for the session
- WHEN the listener turns always on top on and that save works
- THEN the file holds the accessible font on and always on top on

#### Scenario: A failed write leaves the old file
- GIVEN a good preferences file
- AND the new content cannot be written
- WHEN the listener changes a choice
- THEN the file is unchanged
- AND the save is reported as failed

#### Scenario: A save replaces the whole file
- GIVEN a good preferences file
- WHEN a save works
- THEN the file is a complete JSON object with the new choice
- AND no temporary file is left next to it

### Requirement: A preferences file that is broken or cannot be read

A broken or unreadable preferences file MUST NOT stop the app.

**Not understood at all.** A file that is not JSON, is cut short or is not a JSON object MUST give the defaults. Before a save writes a new file over it, the app MUST keep it aside, unchanged, as `preferences.unreadable.json` in the same folder. The new file MUST hold the four choices in force. When it cannot be kept aside, the save MUST fail and the file MUST stay as it was. Only one is kept: a later one replaces it.

**Cannot be read.** A file that exists and cannot be read MUST give the defaults for the session, and the app MUST NOT replace it. A save MUST read it again. If it can be read then, the save MUST follow "A save keeps what the listener did not change", and the choices the listener did not change MUST take force at the next start, not during the session. If it still cannot be read, nothing MUST be written, the save MUST be reported as failed and the choice MUST hold for the session.

**Held for a moment.** When another program holds the file, the app MUST try again for a short time, at most 250 ms in all, before it gives up, both to read the file and to put the new file in its place. It MUST NOT wait to read a file that it has no permission to read.

#### Scenario: A broken file gives the defaults
- GIVEN a preferences file that is not JSON, is cut short, or holds a list, a number or a text in place of an object
- WHEN the app starts
- THEN the app opens with the defaults
- AND the file is unchanged

#### Scenario: A broken file is kept aside
- GIVEN a preferences file that is not JSON, is cut short or is not an object
- WHEN the listener turns the accessible font on
- THEN `preferences.unreadable.json` holds the old content, unchanged
- AND the preferences file holds the four choices in force, with the accessible font on

#### Scenario: Keeping aside fails
- GIVEN a broken preferences file
- AND it cannot be kept aside
- WHEN the listener changes a choice
- THEN the preferences file is unchanged
- AND the choice holds for the session and the save is reported as failed

#### Scenario: A second broken file
- GIVEN `preferences.unreadable.json` holds an earlier broken file
- AND the preferences file is broken again
- WHEN the listener changes a choice
- THEN `preferences.unreadable.json` holds the second broken content

#### Scenario: A good file that could not be read at start
- GIVEN a file with the accessible font on and the CRT effect off could not be read at start
- AND it can be read now
- WHEN the listener turns always on top on
- THEN the file holds always on top on, the accessible font on and the CRT effect off
- AND the accessible font and the CRT effect in force do not change until the next start

#### Scenario: A later save after a failed start read
- GIVEN the same session, after that save
- WHEN the listener chooses a window size of 2x
- THEN the file still holds the accessible font on and the CRT effect off

#### Scenario: Still unreadable at the save
- GIVEN the file could not be read at start and still cannot be read
- WHEN the listener turns always on top on
- THEN nothing is written and the file is unchanged
- AND always on top holds for the session and the save is reported as failed

#### Scenario: A file held for a moment at start
- GIVEN another program holds the file and lets it go within the wait
- WHEN the app starts
- THEN the saved choices are in force

#### Scenario: A file held for a moment at a save
- GIVEN another program holds the file and lets it go within the wait
- WHEN the listener changes a choice
- THEN the choice is saved

#### Scenario: A file held longer than the wait
- GIVEN another program holds the file for longer than the wait
- WHEN the app starts
- THEN the app opens with the defaults and the file is unchanged

#### Scenario: No permission to read
- GIVEN the app has no permission to read the file
- WHEN the app starts
- THEN the app opens with the defaults without waiting
### Requirement: What the session screen shows

The session screen MUST take the place of the shelf whenever the listener is not connected, and MUST show which of these states applies. The guide, the box, the waiting page and the failures are those of the spotify-setup specification.

| State | The screen MUST say | Key |
|---|---|---|
| No Client ID | The guide | As the guide says |
| The login ended while Elepé was using it | To connect again, that Spotify ends the login every six months and that the shelf is safe | Connect to Spotify |
| Not connected for another reason | To connect the account to see the shelf | Connect to Spotify |
| Spotify no longer knows the Client ID | So, and that the shelf is safe | Set up again |
| A connection is under way | What it is waiting for | Cancel |

Connecting from either of the two connect screens MUST NOT ask for the Client ID. Connecting again MUST NOT play anything.

#### Scenario: The login ends on the shelf
- GIVEN the listener is connected and the shelf is shown
- WHEN Spotify rejects the login
- THEN the screen says to connect again, that Spotify ends the login every six months and that the shelf is safe, with a key that connects

#### Scenario: The login had ended at start
- GIVEN a stored login that Spotify rejects
- WHEN the app starts
- THEN the same screen shows and nothing plays

#### Scenario: Never connected
- GIVEN a saved Client ID and no stored login
- WHEN the app starts
- THEN the connect screen shows, not the guide and not the ended login text

#### Scenario: Connect again
- GIVEN the ended login screen
- WHEN the listener presses its key and approves
- THEN the shelf shows with no question about the Client ID

### Requirement: A login that ends with a record on the platter

When the connection is lost while a record is on the platter, so that the session screen is hidden behind it, the two rows of the display MUST read:

| State | Row 1 | Row 2 |
|---|---|---|
| The login ended | "Your login ended." | "Put the record back." |
| Logged out by hand | "You are logged out." | "Put the record back." |
| Spotify no longer knows the Client ID | "Set up Spotify again." | "Put the record back." |

This holds with the side playing, the needle up, cued or at the runout. The rows MUST NOT tell the listener to press a key that is not on screen. Each row MUST fit without moving at 2x, 3x and 4x in both faces, and a screen reader MUST be told once. Putting the record back MUST work without a login, and MUST lead to the screen that has the key. A pause that cannot be sent MUST be told as "A pause that does not arrive" in the turntable-playback specification says.

#### Scenario: During a side
- GIVEN a side is playing
- WHEN Spotify rejects the login
- THEN the display says the login ended and to put the record back
- AND no play command is sent

#### Scenario: Needle up
- GIVEN a record is on the platter with the needle up
- WHEN the listener drops the needle and Spotify rejects the login
- THEN the display says the login ended and to put the record back

#### Scenario: Put the record back
- GIVEN the display says the login ended
- WHEN the listener puts the record back
- THEN the screen that says to connect again shows with its key, and focus is on a visible control

#### Scenario: An unknown Client ID with a record on
- GIVEN a record is on the platter
- WHEN Spotify answers that it no longer knows the Client ID
- THEN the display reads "Set up Spotify again." and "Put the record back."
- AND once the record is back the screen says that Spotify no longer knows the Client ID, with "Set up again"

#### Scenario: Logged out by hand with a record on
- GIVEN a record is on the platter
- WHEN the listener logs out in Settings
- THEN the display reads "You are logged out." and "Put the record back.", and does not say that the login ended

### Requirement: Spotify Client ID row in Settings

The settings panel MUST hold a row "Spotify Client ID", present in every state in which the panel can be opened and reachable and operable by keyboard. The row and the panel MUST NOT show the Client ID. It MUST NOT change playback.

| State | Activating the row MUST |
|---|---|
| Not connected, no record on the platter, no connection under way | Close Settings and open the box for the Client ID, whose page says to paste the new one and that the shelf stays |
| Connected | Keep the panel open and say to log out first |
| A record is on the platter and not connected | Keep the panel open and say to put the record back first |
| A connection is under way | Close Settings and show that connection, which has Cancel |

The box opened from the row MUST have a key that leaves it without changing anything. The line that the row shows MUST have a place kept for it, so that showing or clearing it moves nothing, and SHOULD be announced as a polite status. The panel with the row and its line MUST fit without scrolling at 2x, 3x and 4x in both faces. The row MUST stand after the account and "Log out", or after "Window size" when the listener is not connected, with its line under it.

#### Scenario: Change while not connected
- GIVEN the listener is not connected and no record is on the platter
- WHEN they activate the row
- THEN Settings closes, the box shows empty and focus is on its page's heading
- AND leaving it changes neither the saved Client ID nor the login

#### Scenario: Connected
- GIVEN the listener is connected
- WHEN they activate the row
- THEN a line says to log out first, the panel stays open and nothing changes

#### Scenario: A record is on and not connected
- GIVEN the login ended with a record on the platter
- WHEN the listener activates the row
- THEN a line says to put the record back first

#### Scenario: A connection is under way
- GIVEN the app waits for the browser
- WHEN the listener activates the row
- THEN Settings closes, the waiting page shows and the wait goes on

#### Scenario: The panel fits
- GIVEN the panel at 2x, 3x and 4x, in both faces, with the line shown and without it
- THEN every row, "Close" included, fits its box
