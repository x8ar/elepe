# Delta for App Shell

Art rows and columns are counted from 0 at the top left of the device. A range "rows 20 to 294" includes both ends.

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Settings panel

The top bar MUST offer a settings button, placed left of the always-on-top toggle. The top bar's only buttons MUST be the settings button, the always-on-top toggle, minimize and close. Activating the settings button MUST open a settings panel over the display. The panel has one size, with or without a record on the platter: columns 10 to 189 and rows 20 to 294, with its right and bottom edges in `mist` (`#dde3cf`). While it is open, nothing of the deck MUST show in the margins beside it: the actions strip, the outline of its keys included, and the shadow of the sleeve back are not drawn, and the lines behind the sleeve back do not show. The one thing that shows beside it is the dimming lines of a load or an eject that is running. The panel MUST hold the accessible-font toggle, the CRT toggle and the session block (the signed-in account name and a "Log out" key), and SHOULD be where later settings are added. The session block MUST NOT appear anywhere else on the device (in particular not above the shelf). The panel MUST also hold a "Window size" row between the CRT toggle and the session block (G3 round 2, 2026-12-12): a key built like the toggle rows (the same key, the label on the left and, on the right, the multiple the window has now, for example "3x", in the default key tone), which is a button and not a switch, whose accessible name includes that multiple. Every control in the panel, including "Log out", MUST be operable by keyboard, and "Log out" MUST be visible as soon as the panel opens and MUST take effect with a single activation (click, tap, or Enter/Space on the focused key) with no intermediate step. The panel content MUST fit its box without scrolling (see "No scrolling"). The settings button MUST be reachable by keyboard and MUST expose its state with `aria-expanded`. Escape MUST close the panel, and closing it MUST return focus to the settings button. When the panel is open over the sleeve back, one Escape press MUST close only the panel and MUST NOT act on anything under it, a question the sleeve back is asking included; the next press acts on the sleeve back. While a load, an eject or a disc change runs, the open panel MUST be drawn above the trip's lines and the shelf, whole and undimmed (G3 round 3, 2026-12-15, R3-8). (Previously: the panel held only the accessible-font and CRT toggles, and the session block sat above the shelf.)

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

### Requirement: Legibility

All text MUST be live text rendered by the app, never baked into art. Text MUST use only these pairs: `mist` on `ink`, `mist` on `shade`, `ink` on `sage`, `ink` on `mist` (WCAG AA, at least 4.5:1). Text MUST NOT be distorted, blurred, dithered or placed under the CRT effect. The one exception is the dimming lines of a record trip and of the sleeve back, which cross the text they cover: behind the sleeve back that is the side counter, never the display. The CRT effect MUST stay below text: text sits on top of it and is never covered by it. Characters missing from the main font MUST render in a fallback font. An accessible-font toggle in the settings panel MUST switch text to Atkinson Hyperlegible. A focus ring visible on every surface MUST mark the focused control. (G3 round 2, 2026-12-12) The side counter on the speed plate is live text too: it MUST use a pixel font generated from the plate's own glyphs (the digits, ":" and "/"), `mist` on `shade`, and MUST NOT be baked into the chassis art.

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

### Requirement: Observable states

The UI MUST expose distinct states: logged out, loading, shelf (empty / populated / stale), side idle, playing, runout (awaiting flip), no device, and error. With no record on the platter, the display MUST NOT ask for a record while Spotify is not connected: once the session has been checked and it is not connected, its rows are "The platter is empty" and "Connect to Spotify first.". While the session is still being checked at launch, the rows are those of a connected listener.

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
