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

From runout, the user MAY flip to the next side, which MUST begin playing only on an explicit action. Flip MUST remain the primary affordance at runout; choosing another side or track (see below) is the alternative.

#### Scenario: Flip from runout
- GIVEN runout on side A of an album packed into A and B
- WHEN the user flips
- THEN side B is on the platter with the needle up
- AND nothing plays until the needle is dropped

#### Scenario: Last side
- GIVEN runout on the final side
- WHEN the user views controls
- THEN no next side is offered by flip
- AND the earlier sides remain choosable as in "Choose a side"

### Requirement: Choose a side

While the needle is up, the user MAY put any side of the album's set on the platter, including a side of another disc, by turning the record over or swapping discs. The currently loaded side MAY be re-chosen. The same applies at runout, where the needle rests in the runout groove and requires no confirmation because nothing is playing. Choosing a side MUST leave the needle up, cued at the first track of that side, and MUST NOT start playback. The app MUST NOT present side choice as a track list across sides or as a queue.

#### Scenario: Other disc
- GIVEN a double LP (A, B, C, D) with side A cued and the needle up
- WHEN the user swaps to side C
- THEN side C is on the platter, cued at its first track, needle up
- AND no playback request has been issued

#### Scenario: Choose from runout
- GIVEN runout on side B of a four-side set
- WHEN the user chooses side A
- THEN side A is on the platter, needle up, and nothing plays

#### Scenario: Not while playing
- GIVEN a side playing
- WHEN the user attempts to choose another side without lifting the needle
- THEN the side is not changed and playback continues

### Requirement: Choose a track

With the needle up, the user MAY choose any track of the side on the platter as the needle drop position. Choosing a track MUST NOT start playback. The drop MUST play only the chosen side's URIs, in order, starting at the chosen track, and MUST NOT use an album context. Lifting the needle from a playing side MUST keep the needle-lift confirmation friction unchanged.

#### Scenario: Drop mid-side
- GIVEN side C of a double LP on the platter with the needle up
- WHEN the user chooses its third track and drops the needle
- THEN only side C's URIs are requested, starting at the third track
- AND tracks of other sides are not requested

#### Scenario: Choice does not play
- GIVEN a side on the platter with the needle up
- WHEN the user chooses a side or track
- THEN no playback request is issued until the explicit needle drop

#### Scenario: Single-side album
- GIVEN an album packed into one side with the needle up
- WHEN the user chooses a track
- THEN the drop position is that track and the side choice is unchanged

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
