# App Shell Specification

## Purpose

Window and interaction behavior of the app.

> NOTE: Visual design (colors, fonts, layout, sizes, pixel art, window chrome details) is PENDING the user's design brief and will be added in a later change or spec update. This spec covers behavior and vocabulary only.

## Requirements

### Requirement: Vocabulary

User-facing text MUST use "shelf", "side", "needle" and "runout", and MUST NOT use "playlist".

#### Scenario: Labels
- GIVEN any user-facing string
- WHEN the strings are audited
- THEN none contain "playlist"

### Requirement: Frameless window

The app MUST run in a frameless window that remains movable and closable. If a window capability is unsupported on the platform, it MUST degrade to a working opaque window.

#### Scenario: Unsupported capability
- GIVEN transparency is unavailable
- WHEN the app launches
- THEN a usable window appears

### Requirement: Observable states

The UI MUST expose distinct states: logged out, loading, shelf (empty / populated / stale), side idle, playing, runout (awaiting flip), no device, and error.

#### Scenario: Runout
- GIVEN a side ends
- WHEN the state changes
- THEN the runout state is shown until the user flips

### Requirement: Calm interaction

Opening the app MUST present state without playing audio. Playing, flipping and needle lift MUST require explicit user action.

#### Scenario: Launch
- GIVEN a stored session
- WHEN the window opens
- THEN the shelf shows and nothing plays

### Requirement: Needle-lift gesture

Needle lift MUST be a deliberate confirm-style gesture with friction, distinct from normal controls, and keyboard-accessible.

#### Scenario: Keyboard
- GIVEN focus on the needle control
- WHEN the confirm sequence is completed by keyboard
- THEN the lift occurs

### Requirement: Token isolation

The UI layer MUST access Spotify only through app commands and MUST NOT receive tokens.

#### Scenario: Inspection
- GIVEN the webview context
- WHEN its stored data is inspected
- THEN no token is present
