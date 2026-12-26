# Delta for App Shell

## ADDED Requirements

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

## MODIFIED Requirements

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
