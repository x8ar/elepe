# App Shell Specification

## Purpose

Window, interaction and visual behavior of the app. The visual system is defined by the approved design brief (`design/brief/brand.md`); this spec states only what a user can observe.

## Requirements

### Requirement: Vocabulary

User-facing text MUST use "shelf", "side", "needle" and "runout", and MUST NOT use "playlist".

#### Scenario: Labels
- GIVEN any user-facing string
- WHEN the strings are audited
- THEN none contain "playlist"

### Requirement: Frameless window

The app MUST run in a frameless window with its own top bar. The window MUST be movable by dragging the top bar. Minimize and close MUST always be visible and reachable by keyboard. The area outside the device body SHOULD be transparent. If a window capability is unsupported on the platform, it MUST degrade to a working opaque window that keeps every control. (Previously: frameless, movable and closable, with opaque degradation only.)

#### Scenario: Unsupported capability
- GIVEN transparency is unavailable
- WHEN the app launches
- THEN a usable opaque window appears with the top bar, minimize and close

#### Scenario: Drag and controls
- GIVEN the window is open
- WHEN the user drags the top bar
- THEN the window moves
- AND minimize and close are visible and operable by keyboard alone

### Requirement: Always on top

The top bar MUST offer an always-on-top toggle, off by default. Toggling it MUST take effect immediately and be reachable by keyboard.

#### Scenario: Default and toggle
- GIVEN a first launch
- WHEN the window opens
- THEN always-on-top is off
- AND activating the toggle keeps the window above other windows until it is toggled off

### Requirement: Integer scaling

Everything the app draws MUST be shown at a whole-number multiple of its base art size (about 200 x 300), using the largest multiple that fits the display. Art MUST NOT be blurred or smoothed at fractional OS scaling (125%, 150%).

#### Scenario: Fractional OS scaling
- GIVEN Windows scaling is 125% or 150%
- WHEN the window is shown
- THEN every art pixel maps to a whole number of screen pixels
- AND edges are crisp

#### Scenario: Small display
- GIVEN the display fits only the 1x size
- WHEN the app launches
- THEN it is shown at 1x, not at a fractional scale

### Requirement: Palette restriction

The device (chassis, controls, display, UI art) MUST use only four tones: `#1c211d`, `#4b5747`, `#8e9a82`, `#dde3cf`. Album covers MUST be the only other colours, shown crisp at their real resolution, never pixelated or recoloured.

#### Scenario: Device colours
- GIVEN the app's art files (sprites)
- WHEN their pixels are checked
- THEN every opaque pixel is one of the four tones
- AND live text and album covers are outside this check

#### Scenario: Cover exception
- GIVEN a cover is visible
- WHEN its region is sampled
- THEN it keeps its source colours and is not pixelated

### Requirement: Legibility

All text MUST be live text rendered by the app, never baked into art. Text MUST use only these pairs: `mist` on `ink`, `mist` on `shade`, `ink` on `sage`, `ink` on `mist` (WCAG AA, at least 4.5:1). Text MUST NOT be distorted, blurred, dithered or placed under the CRT effect. Characters missing from the main font MUST render in a fallback font. An accessible-font toggle MUST switch text to Atkinson Hyperlegible. A focus ring visible on every surface MUST mark the focused control.

#### Scenario: Contrast
- GIVEN any text on screen
- WHEN its colours are measured
- THEN the ratio is at least 4.5:1

#### Scenario: Non-Latin title
- GIVEN a title in Cyrillic, Greek or CJK
- WHEN it is shown
- THEN every character is rendered, none as a missing glyph

#### Scenario: Accessible font
- GIVEN the accessible font is off
- WHEN the user turns it on
- THEN all interface text uses Atkinson Hyperlegible

### Requirement: Turntable motion reflects state

The turntable MUST show motion only for real playback state. The platter MUST turn only while a side is playing and slow to a stop at runout. The pixel-art record MUST NOT be rotated live; its turning MUST be shown by pre-drawn frames (strobe dots, sheen). The centre label, which shows the album cover, MUST rotate smoothly at 33 1/3 rpm while playing. The tonearm angle MUST follow side progress. With the needle lifted, the arm MUST be raised and the target light on.

#### Scenario: Playing
- GIVEN a side is playing
- WHEN the screen is observed
- THEN the strobe dots move, the centre label rotates and the arm angle advances with progress

#### Scenario: Paused
- GIVEN the needle is lifted
- WHEN the screen is observed
- THEN the platter is still, the arm is raised and the target light is on

#### Scenario: Runout
- GIVEN a side ends
- WHEN the runout state shows
- THEN the platter slows to a stop and the arm rests in the runout groove

### Requirement: Reduced motion and flash limit

With `prefers-reduced-motion`, every animation MUST become an instant state change. No element MUST flash more than three times per second.

#### Scenario: Reduced motion
- GIVEN reduced motion is requested
- WHEN the needle drops
- THEN the arm and platter change state instantly

### Requirement: Title marquee

The track title MUST scroll only when it overflows its display, in whole-pixel steps, pausing at the start of each pass, and the user MUST be able to pause it. The full title MUST remain the accessible name. Under reduced motion, a truncated title MUST be shown with the full text on focus or hover.

#### Scenario: Fits
- GIVEN a title that fits
- WHEN it is shown
- THEN it does not move

#### Scenario: Overflow
- GIVEN a long title
- WHEN it is shown
- THEN it scrolls and the user can pause it

### Requirement: Optional CRT effect

A CRT effect MAY be offered; it MUST be off by default, MUST apply to the display panel only, and MUST NOT cover text. Under reduced motion it MUST stay off unless the user enables it explicitly, and even then it MUST be static (no flicker or animated part).

#### Scenario: Default
- GIVEN a first launch
- WHEN the display is shown
- THEN no CRT effect is applied

#### Scenario: Enabled
- GIVEN the user enables the effect
- WHEN text is shown on the display
- THEN the text is unaffected by the effect

#### Scenario: Reduced motion
- GIVEN reduced motion is requested and the user enables the effect
- WHEN the display is shown
- THEN the effect is static, with no flicker

### Requirement: Listening history access

The listening history MUST be reached from the shelf through a "History" key that swaps the collection for the history in the same area, and back. It MUST NOT be offered while a record is on the platter.

#### Scenario: Open history
- GIVEN the shelf is shown
- WHEN the user presses "History"
- THEN the history replaces the collection, and a key returns to the shelf

### Requirement: Display preferences persist

The always-on-top, accessible-font and CRT choices MUST survive an app restart.

#### Scenario: Restart
- GIVEN the user enabled the accessible font
- WHEN the app is closed and opened again
- THEN the accessible font is still active

### Requirement: Observable states

The UI MUST expose distinct states: logged out, loading, shelf (empty / populated / stale), side idle, playing, runout (awaiting flip), no device, and error.

#### Scenario: Runout
- GIVEN a side ends
- WHEN the state changes
- THEN the runout state is shown until the user flips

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
