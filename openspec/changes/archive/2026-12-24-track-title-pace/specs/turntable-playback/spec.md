# Delta for turntable-playback

## ADDED Requirements

### Requirement: The track shown follows the side's clock

While a side plays, the track shown MUST be the one at the position of the side's clock (see "Clock"). It MUST move on when the clock reaches the start of the next track, without waiting for a read of the player. Moving on MUST NOT make any request and MUST NOT change when any read is made. It MUST go on while reads fail, are refused or are suspended. When the clock has passed several starts at once, as after a sleep, the track shown MUST be the one at the clock's position, without showing the tracks in between. A track with no length MUST NOT be shown.

A reading of the player corrects the clock as "Clock" says. When a reading moves the clock back by no more than 3 seconds, to a place before the start of the track shown, the track shown MUST stay until the clock reaches that start again: the earlier track MUST NOT come back. When a reading moves the clock back by more than 3 seconds, the track shown MUST follow it at once. A reading that puts the clock in a later track MUST be followed at once. An answer that arrives late and tells of a moment before the start of the track shown MUST NOT bring the earlier track back either, unless it moves the clock back by more than 3 seconds. A lift, a runout or taking the record off MUST end this hold, so that the track then shown is the one where the needle really is.

The track shown MUST NOT move on while the needle is up, past the last track of the side, or while the app is still checking or correcting where the needle landed (see "The needle lands where it was dropped"). When that check ends and the side plays on, the track shown MUST catch up with the clock at once.

The track shown follows the side's clock and not the sound. Before the first read after the needle goes down, it MAY move on early by up to the time the start request took. A pause or a seek made in Spotify is only known at the next read, so until then the track shown MAY move on although the music has not.

The scenarios below use side A with three tracks of 200, 240 and 180 seconds: the second starts at 200 s, the third at 440 s and the side ends at 620 s.

#### Scenario: A boundary with no read
- GIVEN side A is playing, the clock is at 190 s and the next read is due at 215 s
- WHEN the clock reaches 200 s
- THEN the track shown is the second one
- AND no request is made at that moment

#### Scenario: The reads of a whole side are unchanged
- GIVEN side A plays from the drop to its end with nothing happening outside Elepé
- WHEN the track shown moves on at 200 s and at 440 s
- THEN the reads of the player are as many, and at the same instants, as if the track shown had moved only with the reads

#### Scenario: A reading 1 s behind does not bring the old track back
- GIVEN the second track is shown and the clock is at 200.5 s
- WHEN a reading puts the clock at 199.5 s
- THEN the clock is corrected to 199.5 s
- AND the second track is still shown, then and when the clock reaches 200 s again

#### Scenario: A step back of exactly 3 s is held
- GIVEN the second track is shown and the clock is at 202 s
- WHEN a reading puts the clock at 199 s
- THEN the second track is still shown

#### Scenario: A step back of more than 3 s is followed
- GIVEN the second track is shown and the clock is at 202 s
- WHEN a reading puts the clock at 198.9 s
- THEN the first track is shown at once

#### Scenario: A reading 10 s behind is followed
- GIVEN the second track is shown and the clock is at 205 s
- WHEN a reading puts the clock at 195 s
- THEN the first track is shown at once
- AND the second track is shown again when the clock reaches 200 s

#### Scenario: A skip forward made in Spotify
- GIVEN the first track is shown and the listener skips in Spotify to 10 s into the third track
- WHEN the next read of the player arrives
- THEN the third track is shown

#### Scenario: A lift ends the hold
- GIVEN the second track is still shown after a reading put the clock at 199 s
- WHEN the listener lifts the needle before the clock reaches 200 s again
- THEN the first track is shown
- AND a resume starts in the first track

#### Scenario: The needle is up over a boundary
- GIVEN the listener lifted the needle at 198 s
- WHEN 30 seconds pass
- THEN the first track is still shown

#### Scenario: A sleep over two boundaries
- GIVEN side A is playing with the clock at 150 s
- WHEN the computer sleeps for 5 minutes and wakes with the clock at 450 s
- THEN the third track is shown, without waiting for a read
- AND the second track is not shown

#### Scenario: A track with no length is never shown
- GIVEN the second track of side A has no length, so that the third starts at 200 s
- WHEN the clock reaches 200 s
- THEN the third track is shown
- AND the second track has not been shown

#### Scenario: A boundary during a landing check
- GIVEN the needle is dropped to resume at 199 s and the landing check is still running when the clock passes 200 s
- WHEN the check has not ended
- THEN the first track is still shown
- AND the second track is shown as soon as the check ends and leaves the side playing

#### Scenario: A landing check that sends the side again
- GIVEN the needle is dropped to resume at 199 s
- WHEN the landing check finds the second track, takes it for a wrong landing and sends the side again from the first
- THEN the first track is shown all along
- AND the second one is shown when the clock reaches 200 s in the new start

#### Scenario: Reads suspended by the quota
- GIVEN side A is playing and reads of the player are suspended for one hour from 100 s
- WHEN the clock reaches 200 s and then 440 s
- THEN the second and then the third track are shown
- AND no read of the player is made

#### Scenario: The last track
- GIVEN the third track is shown and no runout has been signalled
- WHEN the clock reaches 620 s
- THEN the third track is still shown
- AND the runout is decided as in "Runout"

#### Scenario: A pause made in Spotify that has not been read
- GIVEN the listener pauses from Spotify at 190 s and no read sees it before 200 s
- WHEN the clock reaches 200 s
- THEN the second track is shown
- AND when the next read shows the pause at 190 s, the needle goes up and the first track is shown
