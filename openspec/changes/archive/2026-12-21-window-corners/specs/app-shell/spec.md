# Delta for App Shell

## MODIFIED Requirements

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
