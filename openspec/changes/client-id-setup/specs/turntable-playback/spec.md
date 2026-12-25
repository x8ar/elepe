# Delta for Turntable Playback

## MODIFIED Requirements

### Requirement: A pause that does not arrive

When the pause of a lift, or of taking the record off, does not reach Spotify, including when it is not sent because presses are waiting, the system MUST remember it, MUST say so on the display and MUST try it again.

Before each new try the system MUST read the player once, and MUST send the pause only if a track of that side is still playing. If the side is no longer playing, the pause is no longer owed. A read that fails sends no pause. A pause that failed because no device is active is not owed, since nothing is sounding. One that failed because the login or Premium is missing MUST NOT be tried again, and the message says so. The system MUST try no more than once per wait: it waits as long as Spotify asked; when Spotify gave no wait, it tries after 5 seconds and then every 30 seconds; a quota refusal with no wait counts as one hour. A wait of zero seconds counts as no wait.

A new drop of the needle that reaches the player MUST cancel the owed pause; a drop that fails MUST NOT, because the old side may still be sounding. Taking the record off or putting on another MUST NOT cancel it. Taking the record off while a pause is owed MUST bring the next try forward to that moment, with the same read before it, unless Spotify has asked to wait. The system MUST give the pause up when that side would have ended, counted from where the needle was. When the wait outlasts the side, the system will not try again and MUST say so.

The display MUST show these two rows, each fitting its row in the pixel face and in the accessible face, with a record on the platter or without one. The one exception is a lost connection with a record on: the rows of "During a side" in the app-shell specification come first, and these two rows show once the record is back, if they still hold:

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

#### Scenario: The connection is lost while a pause is owed
- GIVEN a record on the platter and a pause that did not arrive
- WHEN the login ends
- THEN the display says that the login ended and to put the record back
- AND once the record is back the display reads "Spotify did not pause." while that still holds
