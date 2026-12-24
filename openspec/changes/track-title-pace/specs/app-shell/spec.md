# Delta for app-shell

## ADDED Requirements

### Requirement: The playing track is named and announced

While a side plays, the first row of the display and the "Now playing" announcement to screen readers MUST name the track shown as "The track shown follows the side's clock" in the turntable-playback spec defines it, and MUST change with it without any action of the listener. Each change of track MUST be announced once; two tracks in a row with the same title MAY be announced as one. While the track shown stays the same, including through a correction of the clock that keeps it, it MUST NOT be announced again. While a notice takes the rows of the display, the notice stays; when the title returns, it MUST name the track shown at that moment.

#### Scenario: The title moves on at a boundary
- GIVEN side A is playing its first track, which lasts 200 seconds, and no read of the player is due before 215 s
- WHEN the side's clock reaches 200 s
- THEN the first row names the second track

#### Scenario: A screen reader hears a change of track once
- GIVEN a screen reader is on and side A plays two tracks of 200 and 240 seconds
- WHEN the clock reaches 200 s and a read at 215 s confirms the second track
- THEN "Now playing:" with the second track is announced exactly once

#### Scenario: A small correction announces nothing
- GIVEN the second track has just been announced and the clock is at 200.5 s
- WHEN a reading puts the clock at 199.5 s
- THEN the first row still names the second track
- AND nothing is announced, then or when the clock reaches 200 s again

#### Scenario: A seek back is announced once
- GIVEN the second track is named and the clock is at 205 s
- WHEN a reading puts the clock at 195 s
- THEN the first row names the first track and it is announced once

#### Scenario: Tracks passed during a sleep are not announced
- GIVEN side A was playing its first track when the computer went to sleep
- WHEN it wakes with the side's clock inside the third track
- THEN the first row names the third track and it is announced once
- AND the second track is not announced
