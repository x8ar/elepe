# Listening History Specification

## Purpose

Persist recent plays and a log of albums heard in full.

## Requirements

### Requirement: Recently-played polling

The system MUST poll recently-played periodically and at startup, resuming from a persisted cursor, and persist each play once. While the quota pause for the recently played tracks is running (see "Quota pause" in the album-shelf spec), the system MUST NOT poll, at startup or periodically, and MUST leave the cursor as it is.

#### Scenario: Resume
- GIVEN a stored cursor
- WHEN the app starts
- THEN only plays after the cursor are fetched

#### Scenario: Duplicate
- GIVEN a play already stored
- WHEN it is returned again
- THEN no second record is created

#### Scenario: The poll at startup is skipped during its pause
- GIVEN a kept quota pause for the recently played tracks with time left
- WHEN the app starts
- THEN no request for recently played tracks is made
- AND the stored history is shown and the cursor is unchanged

#### Scenario: Polling resumes after the pause
- GIVEN the quota pause for the recently played tracks has ended
- WHEN the next poll is due
- THEN the plays after the stored cursor are fetched

#### Scenario: Another kind of pause does not stop the poll
- GIVEN a quota pause for the list of saved albums only
- WHEN the app starts
- THEN recently played tracks are requested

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
### Requirement: Gap tolerance

The 50-item cap MUST NOT cause errors; gaps are accepted and the cursor MUST still advance.

#### Scenario: Cap reached
- GIVEN 50 items returned
- WHEN polling completes
- THEN the cursor advances to the newest item

### Requirement: History paging

The history view MUST show its entries in pages and MUST NOT scroll (see "No scrolling" in the app-shell spec). The page size MUST be the number of entries that fully fit the history panel at the current scale, and the panel (the full-height panel of the shelf since G3 round 3, 2026-12-15, so a page holds more entries than before) MUST offer previous and next keys, disabled at the first and last page. Each page change MUST be keyboard operable, and the current position MUST be shown as "Page N of M" and announced to screen readers when it changes. Long entry text MUST use the marquee or ellipsis rule. An empty history MUST show an empty state with no paging keys. (Previously: the list scrolled inside the panel.) (G3 round 2, 2026-12-12) The time column of an entry MUST be sized per group on a page: the "Heard in full" entries of a page reserve only the width of their own widest date, and the play entries reserve only the width of their own widest play time, so a heard-in-full title is not cut to make room for the longer play-time format. That width MUST be the width the text takes as it is drawn, digits included, so that no date or time passes the end of its line, in either face. (G3 round 2, 2026-12-12) The short time of a play on screen MUST be as short as its age allows: the 24-hour time alone ("12:27") for a play from today, the month and day ("Dec 12") for an earlier day of the current year, and the month, day and year ("Dec 12, 2025") for another year, "today" and "the current year" being those of the listener's time zone. The date shown for an album heard in full is unchanged. The full date and time of every entry MUST stay in its accessible text. When the history could not be read, the "Try again" key MUST be as wide as its own text needs (the words and the key's border and padding), not as wide as the column that holds it.

#### Scenario: Page size fits the panel
- GIVEN more entries than fit the history panel
- WHEN the history is shown at any scale from 1x to 4x
- THEN only whole entries that fit the panel are shown, and no scrollbar appears
- AND "Page 1 of M" is shown with M greater than 1

#### Scenario: Next and previous
- GIVEN the history is on page 1 of 3
- WHEN the user activates the next key by keyboard
- THEN page 2 is shown and "Page 2 of 3" is announced to screen readers
- AND the previous key is enabled; on page 3 the next key is disabled

#### Scenario: Empty history
- GIVEN no recorded plays
- WHEN the history is shown
- THEN an empty state is shown and no paging keys are offered

#### Scenario: Time column per group (G3 round 2, 2026-12-12)
- GIVEN a page that holds both "Heard in full" entries and play entries
- WHEN the page is shown at any scale from 2x to 4x
- THEN the "Heard in full" rows reserve the width of their own widest date, not the width of a play time
- AND the play rows reserve the width of their own widest play time
- AND a page with a single group reserves the width of that group only

#### Scenario: Dates end on their line
- GIVEN a page with dates of both groups, dates made of wide and of narrow digits included
- WHEN it is shown at 2x, 3x and 4x, in the pixel face and in the accessible face
- THEN no date or time passes the right end of its line

#### Scenario: Try again takes its own width
- GIVEN the history could not be read and "Try again" is shown
- WHEN the key is measured at 2x, 3x and 4x, in either face
- THEN it is as wide as its words and the key's border and padding need, in whole art pixels, and narrower than the column that holds it

#### Scenario: Short play time (G3 round 2, 2026-12-12)
- GIVEN the date is Dec 12, 2026 in the listener's time zone and a play was made at 12:27 that day
- WHEN the history shows the play at any scale from 2x to 4x, in either face
- THEN its time column reads "12:27", with no date
- AND a play of an earlier day of 2026 reads "Dec 11", and a play of 2025 reads "Dec 12, 2025", with no time
- AND the entry stays on one line and its time column is no wider than "Mmm 28, 2025"
- AND the full date and time of the play, such as "Dec 12, 2026, 12:27 PM", is in the entry's accessible text
- AND the day that counts as today is the listener's own: a play at 00:30 on Dec 13 in Tokyo is today there, whatever the day is in UTC

### Requirement: Persistence and migrations

History MUST survive restarts. Schema changes MUST be additive, applied by embedded migrations. A schema change on an existing database MUST be made only after a checked copy of it has been kept, and it MUST either complete or leave the history as it was (see the database safety specification).

#### Scenario: Restart
- GIVEN stored plays
- WHEN the app restarts
- THEN they are present

#### Scenario: A schema change keeps the history
- GIVEN an older database with plays and albums heard in full
- WHEN the app starts and changes the schema
- THEN every entry is present
- AND a copy with the old schema holds every entry too

#### Scenario: A schema change that cannot be made
- GIVEN an older database whose copy or schema change fails
- WHEN the app starts
- THEN the app closes after its box, and every entry is still in the database
