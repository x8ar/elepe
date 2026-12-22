# Delta for listening-history

## MODIFIED Requirements

### Requirement: Heard in full

An album MUST be logged as heard in full only when every side of its set was played to completion, from its first track to runout with no forward jump, while the record stayed on the platter. Pausing and resuming at the same place MUST NOT disqualify a side. A side paused before its last 2 seconds MUST NOT count as played to completion because of that pause, however late the system sees it, even after the side's clock has reached its end. A side whose end was not seen MUST NOT count (see "Runout" and "An end nobody saw" in the turntable-playback spec). A side once played through MUST keep counting for that placement even if it is replayed partially. The order in which the sides are played MUST NOT matter. Partial listens and needle-lift skips MUST NOT qualify.

#### Scenario: Complete
- GIVEN all sides of an album played through
- WHEN the last runout occurs
- THEN the album is logged with a date

#### Scenario: Sides out of order
- GIVEN a double LP whose sides were each played through in the order C, D, A, B
- WHEN side B reaches runout
- THEN the album is logged as heard in full

#### Scenario: Record put back
- GIVEN sides A and B played through
- WHEN the record is put back before sides C and D are played
- THEN the album is not logged as heard in full

#### Scenario: Skipped
- GIVEN a needle lift skipped a track
- WHEN the album ends
- THEN it is not logged as heard in full

#### Scenario: Needle dropped mid-side
- GIVEN the needle was dropped on a track other than the first of a side
- WHEN that side reaches runout
- THEN that side does not count as played to completion
- AND the album is not logged as heard in full

#### Scenario: A pause seen late does not count the side
- GIVEN every other side was played through, and the last one is paused from Spotify in the middle
- WHEN the pause is first seen after the side's clock has reached its end
- THEN the album is not logged as heard in full
- AND it is logged if the listener then resumes the side and plays it to its runout

#### Scenario: A side slept through does not count
- GIVEN every other side was played through, and the computer sleeps in the middle of the last one
- WHEN it wakes after the side would have ended and the player does not show the side paused
- THEN the album is not logged as heard in full

#### Scenario: An end that could not be read does not count
- GIVEN every other side was played through, and every read fails for 5 minutes after the end of the last one
- WHEN the needle rests in the runout
- THEN the album is not logged as heard in full
