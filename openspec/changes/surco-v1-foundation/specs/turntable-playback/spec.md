# Turntable Playback Specification

## Purpose

Play one side at a time, wait at runout, and gate skipping behind a deliberate gesture.

## Requirements

### Requirement: Play a side

Playing a side MUST send exactly that side's track URIs, in order, and MUST NOT use an album context. A playback port MUST isolate the player from the domain.

#### Scenario: Start side B
- GIVEN an album packed into A and B
- WHEN the user drops the needle on side B
- THEN only side B's tracks are requested, in order

### Requirement: No autoplay

The app MUST NOT start playback on open, login, shelf load, or restart.

#### Scenario: Open app
- GIVEN the app launches
- WHEN startup completes
- THEN no playback request has been issued

### Requirement: Clock

The system MUST maintain a side-position clock from player progress and timestamp, corrected by polling, with polling adapted near the last track's end and on rate limiting.

#### Scenario: Drift
- GIVEN the local clock differs from the polled progress
- WHEN a poll arrives
- THEN the clock is corrected

### Requirement: Runout

When the last track of a side ends, the system MUST pause playback, enter a runout state, and wait. It MUST NOT continue to another side or other content until the user flips.

#### Scenario: Side ends
- GIVEN side A is playing its last track
- WHEN that track ends
- THEN playback is paused and runout is signalled
- AND nothing plays until the user flips

#### Scenario: Spotify continues
- GIVEN Spotify auto-continues after the URI list
- WHEN runout is detected
- THEN the app pauses it

### Requirement: Flip

From runout, the user MAY flip to the next side, which MUST begin playing only on an explicit action.

#### Scenario: Last side
- GIVEN runout on the final side
- WHEN the user views controls
- THEN no next side is offered

### Requirement: Needle lift

Skipping within a side MUST only be possible through a deliberate needle-lift gesture that requires confirmation friction. Single accidental inputs MUST NOT skip. Pause and resume MUST remain available.

#### Scenario: Accidental click
- GIVEN a side playing
- WHEN a single ordinary click occurs on the skip affordance
- THEN no skip happens

#### Scenario: Confirmed lift
- GIVEN a side playing
- WHEN the user completes the needle-lift gesture
- THEN the chosen position is played

### Requirement: Device and error handling

If no Spotify device is available, Premium is missing, or the player is unreachable, the system MUST report the specific state and MUST NOT silently fail.

#### Scenario: No device
- GIVEN the Spotify desktop client is closed
- WHEN the user plays a side
- THEN a "no device" state is reported
