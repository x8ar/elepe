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

From runout, the user MAY flip to the next side, which MUST begin playing only on an explicit action. Flip MUST remain the primary affordance at runout; choosing another side or track (see below) is the alternative. The Flip key MUST show the visible label "Flip" and MUST have the accessible name "Flip: turn the record over".

#### Scenario: Flip key name
- GIVEN the Flip key is shown
- WHEN its visible label and accessible name are read
- THEN the label is "Flip" and the accessible name is "Flip: turn the record over"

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

While the needle is up, the user MAY put any side of the album's set on the platter, including a side of another disc, by turning the record over or swapping discs. The currently loaded side MAY be re-chosen. The same applies at runout, where the needle rests in the runout groove and requires no confirmation because nothing is playing. Choosing a side MUST leave the needle up, cued at the first track of that side, and MUST NOT start playback. The app MUST NOT present side choice as a track list across sides or as a queue; before a side chosen mid-side is confirmed it MAY show the tracks of that one side to read, never as a list across sides.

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

### Requirement: The record keeps the sides it was pressed with (G3 round 4, 2026-12-16, R4-5)

While an album is on the platter, its sides MUST be the ones it was pressed with at the load, wherever the app shows or offers them: the side letters, the rings, the track list of each side, the side keys on the back of the sleeve, the side counter and the sides that the Flip key and the side choice move between. A refresh of the shelf that changes how the album would be packed (for example, because it brings the release discs of an album stored without them, see "Local cache" in the album-shelf spec) MUST NOT change them. Playback is unaffected: a side plays the track URIs it was pressed with. After the record leaves the platter (an eject), the album MUST have its new sides everywhere. The platter is not saved: closing the app puts the record back, so nothing is carried over a restart.

#### Scenario: A refresh does not change the sides of the record on the platter
- GIVEN an album stored without disc numbers is on the platter, pressed on sides A and B as one release disc
- WHEN a refresh stores its disc numbers, which would pack the stored album on sides A to D
- THEN the platter still shows sides A and B, with their letters, rings and track lists, and the side keys on the back of the sleeve are still A and B
- AND the side that plays, and the one Flip offers at runout, are those of the pressing, and no track of another packing is requested

#### Scenario: After the eject the new sides are served
- GIVEN the album above, whose refresh landed while it was on the platter
- WHEN the record is put back in its sleeve and the album is opened or loaded again
- THEN its sides are A to D, as packed from the disc numbers
- AND history rows written earlier under the old side letters are left as they are

#### Scenario: Sides read before the record is pressed are replaced by the pressed ones
- GIVEN a load has started and the sides of the album were read before the record was pressed, and a refresh lands in between
- WHEN the load has finished and the record is on the platter
- THEN what the app shows and offers is the sides the record was pressed with, not the earlier read
- AND an equal answer changes nothing on screen

### Requirement: Needle lift

Skipping within a side MUST only be possible through a deliberate needle-lift gesture that requires confirmation friction. Single accidental inputs MUST NOT skip. Pause and resume MUST remain available through the Drop/Lift key (see "Layout spacing" in the app-shell spec).

#### Scenario: Accidental click
- GIVEN a side playing
- WHEN a single ordinary click occurs on the skip affordance
- THEN no skip happens

#### Scenario: Confirmed lift
- GIVEN a side playing
- WHEN the user completes the needle-lift gesture
- THEN the chosen position is played

### Requirement: Volume control

The deck MUST offer a volume fader styled as part of the turntable: a horizontal fader set in the chassis, left of the sleeve bay and above the keys (exact geometry belongs to design). It MUST set the volume of the active Spotify Connect device, from 0 to 100 percent, through the Web API player volume endpoint (scope `user-modify-playback-state`, already requested). The fader MUST reflect the device volume read from playback state, including changes made outside Elepé. While the user drags, the system MUST send at most a bounded rate of requests (debounce or throttle) and MUST always send the final value. The fader MUST be a slider: role `slider`, `aria-valuenow` from 0 to 100, arrow keys step the value, Page Up and Page Down apply a larger step, Home and End jump to 0 and 100, with the visible focus ring required elsewhere in the app. When there is no active device, or the device reports that it does not support volume, the fader MUST be disabled and MUST say why in accessible text; it MUST NOT show a made-up value. (G3 round 2, 2026-12-12) A turntable state that has not yet seen the player (no poll has answered since the session began) MUST be reported as "volume not seen yet", which is not "no device": it MUST NOT overwrite a volume the fader already knows and MUST NOT disable the fader. Only a poll that finds no player MAY report "no device". The fader MUST read the volume again when the record on the platter changes, to a record or to none (load, eject, disc change), while the user is logged in. (G3 round 2, R2-8b, 2026-12-12) When no device is active, the fader MUST read and set the volume of the device that dropping the needle would start the side on (the same choice), so its level is known from launch (it is first seen when a record is on the platter, because the shelf, the history and the open sleeve hide the deck and the fader, G3 round 3, 2026-12-15), and MUST report "no device" only when there is no such device. The fader MUST also read the volume again when the needle goes down on a side, while the user is logged in. (G3 round 2, R2-8c, 2026-12-13) With no active device, the level shown for the chosen device MUST be the last level seen for that same device in this session (read while it was active, or set from the fader), and the device list's own level only for a device not yet seen active. (G3 round 2, 2026-12-13) The fader MUST take a polled level only when it differs from the previous polled level it received: the driver polls lazily while a side plays, so every command answer and state event between polls repeats a cached level, and a repeated level MUST NOT move the fader off a level it already shows, whether that level was read or set from the fader. A level that differs from the previous poll (for example one changed inside Spotify) MUST still be shown. While the user is not logged in, the app MUST NOT read the volume at all: the fader MUST be disabled with the accessible reason "Log in to control the volume" and the display MUST show no message for it. A failed first volume read, whatever the error, MUST NOT leave the fader in a checking state: it MUST settle into a disabled state with an accessible reason, or into a usable state on the next successful read. If a volume request fails, the fader MUST restore the last confirmed value and MUST surface the failure through the same state reporting as "Device and error handling"; the failure notice MUST fit its box without scrolling (see "No scrolling" in the app-shell spec). Volume MUST be independent of the skip-friction rules: changing it is not a skip and needs no confirmation.

#### Scenario: Drag sets volume
- GIVEN a device is active and reports volume 40
- WHEN the user drags the fader to 75 in quick successive moves
- THEN requests are sent at no more than the bounded rate
- AND the final request sets the device volume to 75

#### Scenario: External change is reflected
- GIVEN the fader shows 40
- WHEN a poll reports the device volume as 20 after a change made outside Elepé
- THEN the fader shows 20 and `aria-valuenow` is 20
- AND no volume request is issued by Elepé

#### Scenario: Keyboard step
- GIVEN the fader has focus at 50
- WHEN the user presses the right arrow, then Page Up, then End
- THEN the value moves by one step, then by the larger step, then to 100
- AND each change is sent as a volume request within the bounded rate

#### Scenario: Device without volume support
- GIVEN the active device reports that it does not support volume
- WHEN the deck is shown
- THEN the fader is disabled and its accessible text states that this device cannot change volume
- AND no value is invented

#### Scenario: No active device
- GIVEN no Spotify device is active and none is available to start a side on (amended by R2-8b)
- WHEN the deck is shown
- THEN the fader is disabled and its accessible text states that no device is available

#### Scenario: Load and eject keep a known volume (G3 round 2, 2026-12-12)
- GIVEN the user is logged in and the fader shows a volume read from the active device
- WHEN a record is loaded, or ejected, before any poll has seen the player since the session began
- THEN the turntable state carries "volume not seen yet", not "no device", and the fader keeps its value and stays usable
- AND "No device available" is never shown for the load or the eject
- AND the fader reads the volume again at the load and at the eject, so its value is current without waiting for the next poll

#### Scenario: A poll that finds no player still reports no device (G3 round 2, 2026-12-12)
- GIVEN the user is logged in and a poll finds no player
- WHEN the turntable state is reported
- THEN it carries "no device" and the fader is disabled with the accessible reason that no device is available

#### Scenario: Idle device level shown at launch (G3 round 2, R2-8b, 2026-12-12)
- GIVEN the user is logged in, no Spotify device is active, and a device is available to start a side on that reports volume 40
- WHEN the app opens
- THEN the fader holds 40 and is enabled, with no record on the platter and nothing playing, so it shows 40 as soon as it is on screen (G3 round 3, 2026-12-15: with no record the shelf, the history or the open sleeve covers the deck, so it is not visible or operable until a record is on the platter)
- AND when the fader is visible and moved, it sets that device's volume, without starting playback
- AND "No device available" is not shown

#### Scenario: Volume re-read when the needle drops (G3 round 2, R2-8b, 2026-12-12)
- GIVEN the user is logged in and a record is on the platter with the needle up
- WHEN the needle goes down and the side starts playing
- THEN the fader reads the volume again at once, without waiting for a poll or a window focus
- AND the fader shows the level of the device the side plays on

#### Scenario: With the needle up the fader keeps the level last seen on the device (G3 round 2, 2026-12-13)
- GIVEN the user is logged in and a device is the only one, and while it was active the player reported its volume as 61
- AND the device list, read while no device is active, reports 34 for it
- WHEN the needle is lifted and no device is active
- THEN the fader keeps showing 61 and does not jump to 34
- AND a level set from the fader with the needle up is the one shown next, not the list's
- AND a device that has not yet been seen active shows the level the list reports for it

#### Scenario: A stale polled level does not move the fader (G3 round 2, 2026-12-13)
- GIVEN the fader showed 74, the level the last poll carried, and the user then set 44 from the fader
- WHEN the needle is lifted and dropped again and each answer still carries the cached poll of 74
- THEN the fader keeps showing 44 and the cap does not jump to 74
- AND a poll that carries a level different from the previous poll is shown
- AND a read at mount, focus, platter change or needle drop still sets the fader to the level it reads

#### Scenario: Logged out
- GIVEN the user is not logged in
- WHEN the deck is shown
- THEN no volume read is issued
- AND the fader is disabled with the accessible reason "Log in to control the volume"
- AND the display shows no volume message

#### Scenario: Failed first read never sticks
- GIVEN the user is logged in and the first volume read fails with an error other than "no device"
- WHEN the failure is handled
- THEN the fader is not left in a checking state
- AND it is disabled with an accessible reason, or is usable again after a later successful read

#### Scenario: Request failure rolls back
- GIVEN the last confirmed volume is 40
- WHEN the user sets 80 and the request fails
- THEN the fader returns to 40
- AND the failure is reported as a specific state, not silently
- AND the notice fits its box, with no scrollbar

#### Scenario: Volume is not a skip
- GIVEN a side is playing
- WHEN the user changes the volume
- THEN no needle-lift confirmation is requested and playback position is unchanged

### Requirement: Device and error handling

If no Spotify device is available, Premium is missing, or the player is unreachable, the system MUST report the specific state and MUST NOT silently fail.

#### Scenario: No device
- GIVEN the Spotify desktop client is closed
- WHEN the user plays a side
- THEN a "no device" state is reported
