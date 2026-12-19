# Delta for Turntable Playback

## MODIFIED Requirements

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
