# Delta for turntable-playback

## ADDED Requirements

### Requirement: Reading when the window gets the focus

When the app window gets the focus and the listener is logged in, the app MUST read the player once, at most once every 5 seconds. That one read MUST serve both the turntable and the volume fader: while a side plays, or at the runout while its watch runs, it is a read of the turntable that also brings the volume, and otherwise, or during the first seconds after a drop while the app checks where the needle landed, only the volume is read. The 5 second limit covers both. The read MUST respect every wait on reads: during a wait nothing is sent, and nothing is sent later only because the window got the focus. The read MUST NOT start playback. While a record is cued or the needle is up, it MUST NOT change the needle, the side, the track or the player; only the fader may change.

#### Scenario: A change made in Spotify shows on return
- GIVEN a side is playing and the listener has paused it from Spotify
- WHEN the listener gives the window the focus
- THEN the player is read at once, without waiting for the next periodic read
- AND the needle goes up

#### Scenario: Ten focus events make one read
- GIVEN a side is playing and no read was asked for by a focus in the last 5 seconds
- WHEN the window gets the focus ten times within 5 seconds
- THEN exactly 1 read is made because of the focus
- AND the fader shows the volume that read brought

#### Scenario: Cued or needle up changes only the fader
- GIVEN a record is cued or the needle is up, and music is playing from Spotify
- WHEN the window gets the focus
- THEN only the volume is read and the fader shows its level
- AND the needle does not move and no request is sent that changes the player

#### Scenario: A focus during a wait sends nothing
- GIVEN Spotify has asked the app to wait before it reads again
- WHEN the window gets the focus before the wait ends
- THEN no request is sent

### Requirement: A press does not wait behind a read

A press of the listener that asks something of the player MUST be sent without waiting for a read of the player that is in progress, except while that read is renewing the login, which the press needs too. The answer of a read that a press has overtaken MUST NOT be used to change what the turntable shows.

#### Scenario: A lift during a slow read
- GIVEN a side is playing and a read of the player has not been answered yet
- WHEN the listener lifts the needle
- THEN the pause is sent without waiting for that answer
- AND when the answer arrives, the needle stays up

### Requirement: An end nobody saw

The end of a side is not seen in three cases: the computer slept while the side was playing and the first read after it woke comes once the side has ended; the read that finds the side over does not show it stopped or stuck at its end (there is no player, the player has no item, or its item is not on the side) and no read saw the side playing in the last 90 seconds, the drop of the needle counting as one; or the player could not be read for 5 minutes after the end, or after the computer woke if that was later. A side whose end was not seen MUST NOT count as played through. A sleep of more than about a minute MUST be recognised whether or not the system clock counts the time slept; a shorter one MAY pass as a late read.

After the side's end, failed reads MUST be spaced out, up to 30 seconds apart, and MUST stop 5 minutes after the end, or after the computer woke if that was later. The needle then rests in the runout, and nothing is sent to the player. A side whose end is read within those 5 minutes MUST be judged as in "Runout", also when earlier reads failed or were refused.

After a sleep, a player that shows the side paused, as "Runout" defines a pause seen late, MUST lift the needle at that place, and the side MAY go on. In every other case where the end was slept through, the needle rests in the runout and the side MUST NOT count as played through.

#### Scenario: A side slept through is not counted
- GIVEN side A is playing and the computer sleeps in the middle of it
- WHEN it wakes after the side would have ended and the read shows a clean stop, or no active player
- THEN runout is signalled
- AND the side is not counted as played through

#### Scenario: A side paused during a sleep can go on
- GIVEN side A is playing and the computer sleeps in the middle of it
- WHEN it wakes after the side would have ended and the player shows a track of the side paused before the last 2 seconds of the side
- THEN the needle goes up at that place
- AND the side can resume

#### Scenario: A player that is gone after refused reads does not count
- GIVEN side A was last seen playing more than 90 seconds ago, because reads were refused, and the clock has reached its end
- WHEN a read finds no active player
- THEN runout is signalled
- AND the side is not counted as played through

#### Scenario: A player that is gone right after the side was seen playing counts
- GIVEN side A was seen playing within the last 90 seconds and its clock has reached its end
- WHEN a read finds no active player
- THEN runout is signalled and the side is counted as played through

#### Scenario: Every read fails after the end
- GIVEN side A has reached its end and every read of the player fails
- WHEN 5 minutes pass
- THEN the reads are spaced further apart, up to 30 seconds, and stop 5 minutes after the end
- AND the needle rests in the runout, the side is not counted as played through and nothing is sent to the player

#### Scenario: A side read when it ended still counts
- GIVEN side A was played with no forward jump and some reads were refused while it played or right after its end
- WHEN a read within 5 minutes of the end shows that the side ended
- THEN the side is counted as played through

### Requirement: Presses while Spotify asks to slow down

A wait that Spotify asks for after refusing anything other than a press, such as a read of the shelf, of the history or of the player, MUST NOT hold back play, pause or volume. A press is the listener's own play, pause or volume, with every request it needs, including the read of shuffle and repeat made before the first side played on a record.

A request of a press that is refused with a request to slow down MUST NOT be repeated automatically. When a request of a press is refused with a request to slow down, the rest of the requests of that press MUST NOT be sent, and presses MUST wait as long as Spotify asks. A press made during that wait MUST be answered at once with "Too many requests. Wait a moment.", or, when it is a pause, with the message of "A pause that does not arrive"; it MUST NOT be sent, and MUST NOT take effect later. The only thing tried again by itself is a pause, as in "A pause that does not arrive".

#### Scenario: A refused read does not block a press
- GIVEN a read of the player, of the shelf or of the history was refused with a request to wait 60 seconds
- WHEN the listener drops the needle, lifts it or moves the fader before the 60 seconds pass
- THEN the request is sent

#### Scenario: A refused press is answered at once and nothing starts later
- GIVEN a drop was refused with a request to wait 20 seconds
- WHEN the listener drops the needle again before the wait ends
- THEN "Too many requests. Wait a moment." is shown at once and nothing is sent
- AND when the wait ends, nothing starts by itself

#### Scenario: A refused press is not repeated
- GIVEN no wait is running
- WHEN a request of a press is refused with a request to slow down
- THEN that request is not sent again
- AND the remaining requests of that press are not sent

#### Scenario: The read before the first side is part of the press
- GIVEN a wait on reads is running and no side has been played on the record
- WHEN the listener drops the needle
- THEN shuffle and repeat are read and the side is requested
- AND the listener's settings are still handed back when the record is taken off

### Requirement: A pause that does not arrive

When the pause of a lift, or of taking the record off, does not reach Spotify, including when it is not sent because presses are waiting, the system MUST remember it, MUST say so on the display and MUST try it again.

Before each new try the system MUST read the player once, and MUST send the pause only if a track of that side is still playing. If the side is no longer playing, the pause is no longer owed. A read that fails sends no pause. A pause that failed because no device is active is not owed, since nothing is sounding. One that failed because the login or Premium is missing MUST NOT be tried again, and the message says so. The system MUST try no more than once per wait: it waits as long as Spotify asked; when Spotify gave no wait, it tries after 5 seconds and then every 30 seconds; a quota refusal with no wait counts as one hour. A wait of zero seconds counts as no wait.

A new drop of the needle that reaches the player MUST cancel the owed pause; a drop that fails MUST NOT, because the old side may still be sounding. Taking the record off or putting on another MUST NOT cancel it. Taking the record off while a pause is owed MUST bring the next try forward to that moment, with the same read before it, unless Spotify has asked to wait. The system MUST give the pause up when that side would have ended, counted from where the needle was. When the wait outlasts the side, the system will not try again and MUST say so.

The display MUST show these two rows, each fitting its row in the pixel face and in the accessible face, with a record on the platter or without one:

| When | Row 1 | Row 2 |
|---|---|---|
| It will be tried again | "Spotify did not pause." | "Elepé will try again." |
| The wait outlasts the side | "Spotify did not pause." | "Pause it in Spotify." |

A screen reader MUST hear "Spotify did not stop the side, so the music may still be playing. You can pause it in Spotify.", and, when the pause will be tried again, also that Elepé will try again. The message MUST go away when the pause arrives, when a read before a try shows that the side is no longer playing, when the side would have ended or when the needle goes down again. Once the pause is not to be tried again the player is not read for it, so stopping the side from Spotify does not take the message away.

A pause that the system sends by itself at the runout and that does not arrive MUST NOT be sent again before 30 seconds have passed and any wait Spotify asked for has ended, and never after the runout watch has ended. The same message MUST be shown for it: that Elepé will try again while the watch can still send it, and "Pause it in Spotify." once it cannot. It MUST go away when a read shows that nothing plays, or when the listener turns the record over, chooses a side or takes the record off; a change of volume does not take it away. After the watch the player is not read, so until then the message stays. A pause refused because no device is active shows nothing, since nothing is sounding.

It is accepted that a side the listener starts again from Spotify during the wait is paused once, and that a song starting between the read and the pause may be paused.

#### Scenario: A refused pause is tried again after the wait
- GIVEN the pause of a lift was refused with a request to wait 20 seconds
- WHEN the wait ends and the read shows a track of that side still playing
- THEN the pause is sent once
- AND no pause was sent before the wait ended

#### Scenario: No wait given
- GIVEN the pause of a lift did not reach Spotify and no wait was given
- WHEN each try fails and the side keeps playing
- THEN it is tried after 5 seconds and then every 30 seconds

#### Scenario: Other music at the retry is left alone
- GIVEN a pause is owed and the listener has put on other music from Spotify
- WHEN the wait ends and the player is read
- THEN no pause is sent
- AND the message goes away

#### Scenario: A new drop cancels the owed pause
- GIVEN a pause is owed
- WHEN the listener drops the needle and the side starts
- THEN the owed pause is not sent afterwards
- AND the message goes away

#### Scenario: Taking the record off keeps the owed pause
- GIVEN a pause is owed for side A
- WHEN the listener takes the record off and puts on another, without dropping the needle
- THEN the player is read as the record is taken off, and the pause is sent if side A is still playing
- AND if it does not arrive, it is still owed for side A and the message is shown, also while no record is on the platter

#### Scenario: Given up when the side would have ended
- GIVEN a pause is owed for a side that had 3 minutes left
- WHEN 3 minutes pass without the pause arriving
- THEN it is not tried again

#### Scenario: A wait longer than the side
- GIVEN the pause of a lift was refused with a wait longer than what was left of the side
- WHEN the message is shown
- THEN its rows read "Spotify did not pause." and "Pause it in Spotify."
- AND the pause is not tried again

#### Scenario: A failed pause at the runout is not repeated every second
- GIVEN a player stuck at the end of a side and a pause at the runout that fails
- WHEN time passes
- THEN the display reads "Spotify did not pause." and "Elepé will try again."
- AND the pause is not sent again within 30 seconds
- AND it is not sent after the runout watch has ended, when row 2 becomes "Pause it in Spotify."

## MODIFIED Requirements

### Requirement: Clock

The system MUST maintain a side-position clock from player progress and timestamp, corrected by polling, with polling adapted near the last track's end and on rate limiting. While a side plays, the periodic reads of the player MUST be no more than 30 seconds apart when nothing refuses them, MUST become closer near the side's end, and MUST include one read 1.5 seconds after the clock reaches the end. A pause or a skip made in Spotify MAY therefore take up to 30 seconds to show. While nothing is on the platter, or the record is cued or the needle is up, the system MUST NOT read the player periodically, other than before each try of an owed pause. In the last 2 seconds of the side (the tail), a reading on the last track that does not move the clock forward, such as progress that is frozen or that dips back a little, MUST NOT pull the clock back: the player reports the tail that way, and it is not a seek. Outside the tail every reading corrects the clock, so a seek back is followed.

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

#### Scenario: A quiet side is read few times
- GIVEN a 22 minute side on which nothing happens outside Elepé and the window does not get the focus
- WHEN it plays from the drop to its end
- THEN at most 52 reads of the player are made, never more than 30 seconds apart
- AND the end is read 1.5 seconds after the clock reaches it

### Requirement: Runout

When the last track of a side ends, the system MUST enter a runout state and wait. It MUST NOT continue to another side or other content until the user flips.

The last track MUST be left to play to its end: the system MUST NOT pause it while it plays on the side before the side's end. The system MUST decide the runout from the side-position clock, using the player's report only as a guard, so that it recognises every shape the end of a side takes: the player stops by itself (including back on the side's first track at progress 0), the player reports no active player or no item, or the player keeps "playing" the last track with its progress frozen near its end.

- A player that is not playing while the clock is in the tail or past the side's end MUST be a runout, with no pause request sent, because playback has already stopped. The one exception is a pause seen late: a player on a track of the side, at a position before the last 2 seconds of the side, and not in the clean-stop shape (the side's first track at progress 0), MUST be read as a pause, however far the clock has got.
- A player that still reports the last track playing, with its progress inside the tail, once the clock is 1.5 seconds past the side's end (the grace), MUST be a runout, and the system MUST pause it, because playback has not stopped by itself.
- A player that reports no active player, or no item while not playing, while the clock is in the tail or past the side's end MUST be a runout, not a fault, with no pause request sent. Before the tail it is not a runout: no active player lifts the needle as a missing device, and no item while playing is an item not on the side.
- A player that is playing an item that is not on the side MUST be paused at the first poll that sees it, with no grace, while the side plays and, at the runout, until the runout watch ends.
- The runout watch lasts 5 minutes from the end of the side, or from the runout when it was signalled before the clock reached the end. Time the computer slept counts. After the watch the system MUST NOT read the player periodically and MUST NOT pause an item that is not on the side, also when the read is the first one that sees the end. A read made then, such as on the window getting the focus, MUST only refresh what the app shows. The next side that ends starts its own 5 minutes.
- A pause made by the listener before the tail MUST be a pause, on any track including the last, also when the system sees it after the clock has reached the tail or the end: the needle goes up and the side MAY resume. A stop inside the last 2 seconds of the side cannot be told apart from the end and MUST be the runout.
- A side that reaches runout MUST count as played through when the clock puts the needle at the end of the side and its end was seen (see "An end nobody saw"), whatever progress the player reports after it stops. A side whose needle was moved forward past the drift tolerance MUST NOT count as played through.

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
- WHEN the player reports it is not playing, at a position inside those 2 seconds
- THEN runout is signalled
- AND no pause request is sent

#### Scenario: No active player at the end is the runout, not a fault
- GIVEN side A is playing its last track and the clock is in the tail or past the side's end, and a read saw the side playing in the last 90 seconds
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
- WHEN a later poll, within 5 minutes of the side's end, sees the player playing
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

#### Scenario: A pause seen after the clock's end is still a pause
- GIVEN side A was paused from Spotify in the middle, and no read saw it before the clock reached the side's end
- WHEN a read shows that track of the side not playing, at its paused position
- THEN the needle goes up at that position
- AND runout is not signalled and the side is not counted as played through

#### Scenario: Music that starts 4 minutes after the end is paused
- GIVEN runout was signalled at the end of side A
- WHEN other music starts 4 minutes after the end
- THEN the app pauses it

#### Scenario: Music that starts after 6 minutes is left alone
- GIVEN runout was signalled at the end of side A
- WHEN other music starts 6 minutes after the end and the window then gets the focus
- THEN the player is read and no pause request is sent
- AND the needle stays in the runout

#### Scenario: A night at the runout
- GIVEN runout was signalled at the end of a side and the window does not get the focus
- WHEN 8 hours pass
- THEN at most 11 reads of the player are made from the read that signals the runout on, all within 5 minutes of the end of the side

#### Scenario: The next side has its own watch
- GIVEN the watch after side A has ended
- WHEN the listener flips, drops the needle and side B reaches runout
- THEN other music that starts within 5 minutes of the end of side B is paused

### Requirement: Volume control

The deck MUST offer a volume fader styled as part of the turntable: a horizontal fader set in the chassis, left of the sleeve bay and above the keys (exact geometry belongs to design). It MUST set the volume of the active Spotify Connect device, from 0 to 100 percent, through the Web API player volume endpoint (scope `user-modify-playback-state`, already requested). The fader MUST reflect the device volume read from playback state, including changes made outside Elepé. While the user drags, the system MUST send at most a bounded rate of requests (debounce or throttle) and MUST always send the final value. The fader MUST be a slider: role `slider`, `aria-valuenow` from 0 to 100, arrow keys step the value, Page Up and Page Down apply a larger step, Home and End jump to 0 and 100, with the visible focus ring required elsewhere in the app. When there is no active device, or the device reports that it does not support volume, the fader MUST be disabled and MUST say why in accessible text; it MUST NOT show a made-up value. (G3 round 2, 2026-12-12) A turntable state that has not yet seen the player (no poll has answered since the session began) MUST be reported as "volume not seen yet", which is not "no device": it MUST NOT overwrite a volume the fader already knows and MUST NOT disable the fader. Only a poll that finds no player MAY report "no device". The fader MUST read the volume again when the record on the platter changes, to a record or to none (load, eject, disc change), while the user is logged in. (G3 round 2, R2-8b, 2026-12-12) When no device is active, the fader MUST read and set the volume of the device that dropping the needle would start the side on (the same choice), so its level is known from launch (it is first seen when a record is on the platter, because the shelf, the history and the open sleeve hide the deck and the fader, G3 round 3, 2026-12-15), and MUST report "no device" only when there is no such device. The fader MUST also read the volume again when the needle goes down on a side, while the user is logged in. (G3 round 2, R2-8c, 2026-12-13) With no active device, the level shown for the chosen device MUST be the last level seen for that same device in this session (read while it was active, or set from the fader), and the device list's own level only for a device not yet seen active. (G3 round 2, 2026-12-13) The fader MUST take a polled level only when it differs from the previous polled level it received: the driver polls lazily while a side plays, so every command answer and state event between polls repeats a cached level, and a repeated level MUST NOT move the fader off a level it already shows, whether that level was read or set from the fader. A level that differs from the previous poll (for example one changed inside Spotify) MUST still be shown. When the window gets the focus, the fader MUST NOT make a read of its own besides the one of "Reading when the window gets the focus", and the level that read brings MUST set the fader even when it repeats the previous polled level. While the user is not logged in, the app MUST NOT read the volume at all: the fader MUST be disabled with the accessible reason "Log in to control the volume" and the display MUST show no message for it. A failed first volume read, whatever the error, MUST NOT leave the fader in a checking state: it MUST settle into a disabled state with an accessible reason, or into a usable state on the next successful read. A volume read that the app makes by itself and that is refused because of a wait MUST keep the level the fader shows and MUST NOT be told as a failure. If any other volume request fails, the fader MUST restore the last confirmed value and MUST surface the failure through the same state reporting as "Device and error handling"; the failure notice MUST fit its box without scrolling (see "No scrolling" in the app-shell spec). Volume MUST be independent of the skip-friction rules: changing it is not a skip and needs no confirmation.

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
