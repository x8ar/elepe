# Turntable Playback Specification

## Purpose

Play one side at a time, wait at runout, and gate skipping behind a deliberate gesture.

## Requirements

### Requirement: Play a side

Playing a side MUST send exactly that side's track URIs, in order. An album context MUST NOT be the side's queue: the side MUST always play from its own URIs, so that the player stops by itself after the last one. The only permitted use of an album context is one priming request, made only under "The needle lands where it was dropped", and never as the request that plays the side. A playback port MUST isolate the player from the domain.
(Previously: "MUST NOT use an album context" with no exception.)

#### Scenario: Start side B
- GIVEN an album packed into A and B
- WHEN the user drops the needle on side B
- THEN only side B's tracks are requested, in order

#### Scenario: A primed side still plays from its own URIs
- GIVEN the player started another track of the side than the one requested, and a priming request was made
- WHEN the side is sent again
- THEN that request carries exactly the side's track URIs, in order, and no album context
- AND the tracks of other sides are not requested

### Requirement: No autoplay

The app MUST NOT start playback on open, login, shelf load, or restart.

#### Scenario: Open app
- GIVEN the app launches
- WHEN startup completes
- THEN no playback request has been issued

### Requirement: Clock

The system MUST maintain a side-position clock from player progress and timestamp, corrected by polling, with polling adapted near the last track's end and on rate limiting. In the last 2 seconds of the side (the tail), a reading on the last track that does not move the clock forward, such as progress that is frozen or that dips back a little, MUST NOT pull the clock back: the player reports the tail that way, and it is not a seek. Outside the tail every reading corrects the clock, so a seek back is followed.

#### Scenario: Drift
- GIVEN the local clock differs from the polled progress
- WHEN a poll arrives
- THEN the clock is corrected

#### Scenario: Frozen progress in the tail does not hold the clock back
- GIVEN side A is playing its last track and the clock is inside the last 2 seconds of the side
- WHEN a poll reports the last track playing with progress frozen, or a few hundred milliseconds behind the clock
- THEN the clock is not pulled back
- AND the clock keeps advancing toward the side's end

#### Scenario: A seek back outside the tail is followed
- GIVEN side A is playing its last track and the clock is more than 2 seconds before the side's end
- WHEN a poll reports progress well behind the clock
- THEN the clock is corrected to the reported progress

### Requirement: Runout

When the last track of a side ends, the system MUST enter a runout state and wait. It MUST NOT continue to another side or other content until the user flips.

The last track MUST be left to play to its end: the system MUST NOT pause it while it plays on the side before the side's end. The system MUST decide the runout from the side-position clock, using the player's report only as a guard, so that it recognises every shape the end of a side takes: the player stops by itself (including back on the side's first track at progress 0), the player reports no active player or no item, or the player keeps "playing" the last track with its progress frozen near its end.

- A player that is not playing while the clock is in the tail or past the side's end MUST be a runout, with no pause request sent, because playback has already stopped.
- A player that still reports the last track playing, with its progress inside the tail, once the clock is 1.5 seconds past the side's end (the grace), MUST be a runout, and the system MUST pause it, because playback has not stopped by itself.
- A player that reports no active player, or no item while not playing, while the clock is in the tail or past the side's end MUST be a runout, not a fault, with no pause request sent. Before the tail it is not a runout: no active player lifts the needle as a missing device, and no item while playing is an item not on the side.
- A player that is playing an item that is not on the side MUST be paused at the first poll that sees it, at any time and with no grace.
- A pause made by the listener before the tail MUST be a pause, on any track including the last: the needle goes up and the side MAY resume. A stop inside the tail cannot be told apart from the end and MUST be the runout.
- A side that reaches runout MUST count as played through when the clock puts the needle at the end of the side, whatever progress the player reports after it stops. A side whose needle was moved forward past the drift tolerance MUST NOT count as played through.

#### Scenario: Side ends
- GIVEN side A is playing its last track
- WHEN that track ends and the player stops by itself
- THEN runout is signalled
- AND no pause request is sent
- AND nothing plays until the user flips

#### Scenario: The last track plays to its end
- GIVEN side A is playing its last track and the clock is before the side's end
- WHEN polls keep reading that track playing on the side
- THEN no pause request is sent
- AND the track keeps playing until it ends

#### Scenario: Frozen progress in the tail is not yet a runout
- GIVEN side A is playing its last track, and the player reports it playing with progress frozen about 1 second before its end
- WHEN the clock has not yet reached 1.5 seconds past the side's end
- THEN runout is not signalled
- AND no pause request is sent

#### Scenario: A clean stop back on the first track is the runout and is played through
- GIVEN side A of several tracks is playing its last track and the clock has reached the tail
- WHEN the player reports it is not playing, with the side's first track as the item and progress 0
- THEN runout is signalled, not a pause on an earlier track
- AND no pause request is sent
- AND the side is counted as played through, from the clock and not from the reported progress

#### Scenario: A player stuck at the end is paused after the grace
- GIVEN side A is playing its last track, and the player keeps reporting that track as playing with progress frozen inside the tail
- WHEN the clock reaches 1.5 seconds past the side's end
- THEN runout is signalled
- AND playback is paused
- AND the side is counted as played through

#### Scenario: Spotify continues
- GIVEN Spotify auto-continues after the URI list, so that an item not on the side is playing
- WHEN a poll sees that item
- THEN the app pauses it at that poll
- AND runout is signalled

#### Scenario: A listener's pause on the last track lifts the needle
- GIVEN side A is playing its last track and the clock is before the tail
- WHEN the listener pauses playback from Spotify
- THEN the needle goes up, as on any other track
- AND runout is not signalled
- AND the side can resume with its run intact

#### Scenario: A pause near the start is not a runout
- GIVEN side A is playing its first track, so that the clock is far from the side's end
- WHEN the player reports it is not playing, with progress 0 on the first track
- THEN the needle goes up
- AND runout is not signalled

#### Scenario: A pause inside the tail counts as the runout
- GIVEN side A is playing its last track and the clock is inside the last 2 seconds of the side
- WHEN the player reports it is not playing
- THEN runout is signalled
- AND no pause request is sent

#### Scenario: No active player at the end is the runout, not a fault
- GIVEN side A is playing its last track and the clock is in the tail or past the side's end
- WHEN the player read reports no active player
- THEN runout is signalled
- AND no fault is shown
- AND no pause request is sent
- AND the side is counted as played through

#### Scenario: No item at the end is the runout
- GIVEN side A is playing its last track and the clock is in the tail or past the side's end
- WHEN the player reports no item and is not playing
- THEN runout is signalled
- AND no pause request is sent

#### Scenario: No active player before the tail still lifts the needle
- GIVEN side A is playing and the clock is before the tail
- WHEN the player read reports no active player
- THEN the needle goes up with a missing-device fault
- AND runout is not signalled

#### Scenario: No item while playing before the tail is an item not on the side
- GIVEN side A is playing and the clock is before the tail
- WHEN the player reports it is playing with no item
- THEN the app pauses it at that poll

#### Scenario: Something that starts after a clean stop is paused again
- GIVEN runout was signalled after the player stopped by itself, and no pause was sent
- WHEN a later poll sees the player playing
- THEN the app pauses it
- AND the side stays in runout

#### Scenario: A seek forward is not played through
- GIVEN side A is playing and the listener seeks forward beyond the drift tolerance
- WHEN the side later reaches runout by the clock
- THEN runout is signalled
- AND the side is not counted as played through

#### Scenario: A seek into the tail behaves like the natural end
- GIVEN side A is playing its last track
- WHEN the listener seeks into the last 2 seconds of the side and the track then ends
- THEN runout is signalled as in "Side ends"
- AND nothing plays until the user flips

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

With the needle up, the user MAY choose any track of the side on the platter as the needle drop position. Choosing a track MUST NOT start playback. The drop MUST play only the chosen side's URIs, in order, starting at the chosen track, and an album context MUST NOT be the side's queue. The only permitted use of an album context is the one priming request described in "The needle lands where it was dropped". Lifting the needle from a playing side MUST keep the needle-lift confirmation friction unchanged.
(Previously: "MUST NOT use an album context" with no exception.)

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

#### Scenario: A primed drop starts on the chosen track
- GIVEN the user chose the third track of side C and dropped the needle
- AND the player started another track of side C
- WHEN the system corrects the landing
- THEN the priming request names the chosen track
- AND the side request that follows starts at the chosen track, with side C's URIs only

### Requirement: The record keeps the sides it was pressed with (G3 round 4, 2026-12-16, R4-5)

While an album is on the platter, its sides MUST be the ones it was pressed with at the load, wherever the app shows or offers them: the side letters, the rings, the track list of each side, the side keys on the back of the sleeve, the side counter and the sides that the Flip key and the side choice move between. A change to the stored tracks of the album that changes how it would be packed (for example, because a check at use or a refresh brings the release discs of an album stored without them, see "Local cache" in the album-shelf spec) MUST NOT change them. Playback is unaffected: a side plays the track URIs it was pressed with. After the record leaves the platter (an eject), the album MUST have its new sides everywhere. The platter is not saved: closing the app puts the record back, so nothing is carried over a restart.

#### Scenario: A refresh does not change the sides of the record on the platter
- GIVEN an album stored without disc numbers is on the platter, pressed on sides A and B as one release disc
- WHEN a refresh runs and the listener opens the album's sleeve, while the provider would report disc numbers that pack the album on sides A to D
- THEN the platter still shows sides A and B, with their letters, rings and track lists, and the side keys on the back of the sleeve are still A and B
- AND the side that plays, and the one Flip offers at runout, are those of the pressing, and no track of another packing is requested

#### Scenario: After the eject the new sides are served
- GIVEN the album above, last checked more than 10 minutes ago
- WHEN the record is put back in its sleeve, the album is opened or loaded again and its check succeeds
- THEN its sides are A to D, as packed from the disc numbers
- AND history rows written earlier under the old side letters are left as they are

#### Scenario: Sides read before the record is pressed are replaced by the pressed ones
- GIVEN a load has started and the sides of the album were read before the record was pressed, and the stored tracks change in between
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
### Requirement: The needle lands where it was dropped

After every start of a side, the system MUST check which track the player started, and MUST correct a wrong start at most once. A start is a drop from a cued track, a resume from needle up, and the side request that follows a correction. The check MUST be quiet: while it finds the right track, or while it cannot tell, the system MUST NOT send any playback request beyond reading the player. The check MUST NOT start playback by itself: a correction exists only as the follow-up of a drop or a resume the listener asked for.

How a read is judged, by the track the player reports:

- **Right**: the player is playing the requested track. A track URI that appears more than once on the side is judged by URI, so any of its positions is right.
- **Wrong**: the player is playing another track of the same side. Only this reading counts as wrong.
- **Inconclusive**: the player reports a track that is not on the side (often the track that played before the drop, shown for up to about a second after the request), reports no track, is paused, or the read fails.

Timing, flagged tunable:

- The first read happens shortly after the side request has returned, within about 300 ms.
- While reads are inconclusive, the system reads again about every 250 ms.
- The system gives up about 2 s after the request returned. If no read was right or wrong by then, it sends nothing more, and the normal polling of the clock takes over.

Every bound counts from when a request returned, not from when it was sent. (Rationale, first live gate run, 2026-12-18: the side request took 1.2 to 1.7 s, so a bound counted from the send left only about 0.5 s of reads.)

A wrong start is corrected in two steps:

1. A priming request: the player is asked to play the requested track's album as a context, at the requested track and at the requested position. A drop primes at the start of the track; a resume primes at the position it resumes from. After it, shuffle and repeat MUST be turned off again, as they are for every start of a side, because the context can bring shuffle back.
2. The side request again: exactly the side's URIs, in order, from the same track. It continues the requested track where the latest read that showed it playing places it, so the listener does not hear it start over; if no read showed it, it starts at the same position as the priming request. (Rationale, first live gate run, 2026-12-18: the right track had played about 1 s when the side request restarted it from the start.) The system sends it when a read shows the requested track playing, no sooner than about 300 ms after the priming request returned and no later than about 1.5 s after it returned, even if no read has shown the requested track by then.

If the side request that follows a correction is again read as wrong, or the priming request is rejected, the system MUST accept it: the side plays on as the player started it, the system writes a warning to its log, it MUST NOT show the listener a fault, and it MUST NOT prime or send again for that start.

A listener's lift, an eject, or the choice of another side or track made before the check or the correction is complete MUST cancel it: nothing more is sent for that start. A corrected landing MUST NOT count as a skip by the listener: neither the wrong track briefly reported nor the side request of the correction, including the position it continues from, is a forward jump, and a run that began on the first track and was corrected keeps being "played through".

#### Scenario: Right landing sends nothing extra
- GIVEN side A is cued at its third track
- WHEN the user drops the needle and the player reports the third track playing
- THEN no playback request is sent beyond the drop's own side request and the reads of the player
- AND no priming request is made

#### Scenario: A wrong start on the side is corrected once
- GIVEN side A is cued at its sixth track
- WHEN the user drops the needle and the player reports the first track of side A playing
- THEN the system makes one priming request for the sixth track, using the album as context
- AND then sends the side request again, with side A's URIs in order, starting at the sixth track
- AND the sixth track is the one the player plays and the one the deck shows

#### Scenario: The side request continues where the primed track had got to
- GIVEN a priming request was made and a read then showed the requested track playing, about a second in
- WHEN the side request is sent again
- THEN it starts at the requested track at about that position, not at its start
- AND the next reading of the player does not make the run a skip

#### Scenario: Without a right read the side request keeps the start position
- GIVEN a priming request was made and no read showed the requested track before the latest time to send again
- WHEN the side request is sent again
- THEN it starts at the same position as the priming request

#### Scenario: A slow request still leaves the full time to read
- GIVEN the side request took about 1.5 s to return and every read reports an item that is not on the side
- WHEN the system reads the player
- THEN it reads about every 250 ms until about 2 s after the request returned
- AND only then gives up

#### Scenario: Shuffle and repeat are off again after a prime
- GIVEN a priming request was made and the player came back with shuffle on
- WHEN the correction is complete
- THEN shuffle and repeat are off
- AND they were turned off after the priming request, before the side request that follows it

#### Scenario: The side still stops by itself after a correction
- GIVEN a wrong start on side A was corrected
- WHEN the last track of side A ends
- THEN playback is stopped and runout is signalled, as in "Runout"
- AND no track of another side is heard

#### Scenario: A corrected landing is not a skip
- GIVEN side A is cued at its first track and no skip has been recorded for the run
- WHEN the user drops the needle, the player starts another track of side A, and the system corrects it
- THEN the run is not recorded as skipped
- AND, if the first track plays through, it counts as "played through"

#### Scenario: A stale read of another item is inconclusive
- GIVEN the user dropped the needle and the player still reports the item that played before the drop, which is not on the side
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made
- AND the system reads again about 250 ms later

#### Scenario: A stale read that then turns wrong is corrected
- GIVEN the player reports an item that is not on the side for the first reads after the drop
- WHEN a later read, before the give-up bound, shows another track of the side playing
- THEN the system corrects the landing once, as for any wrong start

#### Scenario: A paused read is inconclusive
- GIVEN the player reports a track of the side, but paused
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made

#### Scenario: A read with no track is inconclusive
- GIVEN the player reports no track, or the read of the player fails
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made
- AND no fault is shown for the failed read

#### Scenario: Giving up leaves the normal poll in charge
- GIVEN every read for about 2 s after the request returned was inconclusive
- WHEN the give-up bound is reached
- THEN the system makes no priming request and sends nothing more for that start
- AND the clock goes on being corrected by its normal polling

#### Scenario: A duplicate URI on the side counts as right
- GIVEN the requested track's URI appears twice on the side
- WHEN the player reports that URI playing
- THEN the landing is right and no priming request is made

#### Scenario: The correction also fails
- GIVEN a wrong start was corrected, with one priming request and one side request
- WHEN the player is read again and still plays another track of the side
- THEN the system accepts it and the side plays on
- AND a warning is written to the log
- AND no fault is shown to the listener
- AND no second priming request and no further side request is made for that start

#### Scenario: The priming request is rejected
- GIVEN a wrong start and a priming request that the player rejects
- WHEN the rejection is handled
- THEN the system does not retry the priming request
- AND a warning is written to the log and no fault is shown for the rejection
- AND the side plays on as the player started it

#### Scenario: A resume is corrected at the same position
- GIVEN the needle was lifted 50 s into the fourth track of side A and is dropped again to resume
- WHEN the player reports another track of side A playing
- THEN the priming request names the fourth track at that same position
- AND the side request that follows starts at the fourth track, continuing from where the read puts it, or at that same position when no read showed it

#### Scenario: A lift cancels the check
- GIVEN the user dropped the needle and the landing check has not finished
- WHEN the user lifts the needle
- THEN no priming request and no further side request is sent for that start

#### Scenario: A lift cancels the correction
- GIVEN a priming request was made and the side request has not yet been sent
- WHEN the user lifts the needle, or ejects the record, or chooses another side or track
- THEN the side request is not sent
- AND nothing plays that the listener did not ask for

#### Scenario: Nothing is checked without a start
- GIVEN the needle is up
- WHEN the app opens, the shelf loads, or a side or track is chosen
- THEN the player is not read for a landing and no priming request is made
