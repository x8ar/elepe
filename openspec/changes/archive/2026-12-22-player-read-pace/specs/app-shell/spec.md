# Delta for app-shell

## MODIFIED Requirements

### Requirement: Observable states

The UI MUST expose distinct states: logged out, loading, shelf (empty / populated / stale), side idle, playing, runout (awaiting flip), no device, and error. With no record on the platter, the display MUST NOT ask for a record while Spotify is not connected: once the session has been checked and it is not connected, its rows are "The platter is empty" and "Connect to Spotify first.". While the session is still being checked at launch, the rows are those of a connected listener. While a pause that did not reach Spotify is still to be told (see "A pause that does not arrive" in the turntable-playback spec), its two rows MUST take the place of these.

#### Scenario: Runout
- GIVEN a side ends
- WHEN the state changes
- THEN the runout state is shown until the user flips

#### Scenario: A command in flight
- GIVEN the Drop/Lift key is pressed and the command takes seconds to answer
- WHEN the first 100 ms have passed
- THEN the second row of the display already says "Lowering the needle…" or "Lifting the needle…" (and a polite status says it)
- AND the cue goes when the command settles, so a refusal or the new state is what is read

#### Scenario: Idle display copy (G3 round 2, 2026-12-12)
- GIVEN no record is on the platter and Spotify is connected
- WHEN the display is read at any scale from 2x to 4x, in either face
- THEN the first row says that the platter is empty and the second row says "Put a record on."
- AND the second row fits its box without a marquee

#### Scenario: Not connected
- GIVEN no record is on the platter and the session has been checked and is not connected
- WHEN the display is read at 2x, 3x and 4x, in either face
- THEN the first row says "The platter is empty" and the second row says "Connect to Spotify first."
- AND both rows fit 171 art px with no marquee

#### Scenario: The session is still being checked
- GIVEN the app has just opened and the session check has not answered
- WHEN the display is read
- THEN it shows the same text as before this change, and "Connect to Spotify first." is never shown to a listener whose session turns out to be connected

#### Scenario: The session connects
- GIVEN the display says "Connect to Spotify first." and focus is on a control that is still there afterwards, or on the display's heading
- WHEN the session connects
- THEN the second row says "Put a record on."
- AND focus does not move

#### Scenario: Row 2 holds the heading alone (G3 round 2, 2026-12-12)
- GIVEN a record is on the platter in any phase
- WHEN display row 2 is read at any scale from 2x to 4x, in either face
- THEN it holds the heading alone ("Playing side A", "Needle up on side A", "Side A has run out" or "Side A on the platter"), which fits the row with no marquee
- AND the display carries no clock: the side time is on the speed plate

#### Scenario: Side counter by state (G3 round 2, 2026-12-12)
- GIVEN the turntable in each state
- WHEN the counter on the speed plate is read
- THEN with no record, while loading and on a blank side the plate is empty
- AND a cued side shows "0:00/15:08" and a lifted needle the frozen position
- AND a playing side shows the elapsed time, which moves once a second and keeps moving under reduced motion (a clock is information, not decoration)
- AND the runout shows "15:08/15:08"

#### Scenario: A pause that did not arrive, with no record on
- GIVEN the listener took the record off and its pause did not reach Spotify
- WHEN the display is read with no record on the platter
- THEN the first row says "Spotify did not pause." and the second row says "Elepé will try again." or "Pause it in Spotify."
- AND when there is nothing more to tell of that pause, the rows of the empty platter come back
