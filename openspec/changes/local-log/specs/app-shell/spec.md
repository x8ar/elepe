# Delta for App Shell

## MODIFIED Requirements

### Requirement: Settings panel

The top bar MUST offer a settings button, placed left of the always-on-top toggle. The top bar's only buttons MUST be the settings button, the always-on-top toggle, minimize and close. Activating the settings button MUST open a settings panel over the display. The panel MUST hold the accessible-font toggle, the CRT toggle and the session block (the signed-in account name and a "Log out" key), and SHOULD be where later settings are added. The session block MUST NOT appear anywhere else on the device (in particular not above the shelf). The panel MUST also hold a "Window size" row between the CRT toggle and the session block (G3 round 2, 2026-12-12): a key built like the toggle rows (the same key, the label on the left and, on the right, the multiple the window has now, for example "3x", in the default key tone), which is a button and not a switch, whose accessible name includes that multiple. Every control in the panel, including "Log out", MUST be operable by keyboard, and "Log out" MUST be visible as soon as the panel opens and MUST take effect with a single activation (click, tap, or Enter/Space on the focused key) with no intermediate step. The panel content MUST fit its box without scrolling (see "No scrolling"). The settings button MUST be reachable by keyboard and MUST expose its state with `aria-expanded`. Escape MUST close the panel, and closing it MUST return focus to the settings button. While a load, an eject or a disc change runs, the open panel MUST be drawn above the trip's dither and the dissolve of the shelf, whole and undimmed (G3 round 3, 2026-12-15, R3-8). (Previously: the panel held only the accessible-font and CRT toggles, and the session block sat above the shelf.)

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
- GIVEN a load, an eject or a disc change is running and the dither is on screen
- WHEN the listener opens the settings panel, at any scale from 2x to 4x
- THEN on every tick the panel and every key in it are drawn above the dither and the dissolving shelf, with no dithered or dissolved pixel over its box, and its keys are operable
- AND the top bar is still never dimmed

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
