# Listening History Specification

## Purpose

Persist recent plays and a log of albums heard in full.

## Requirements

### Requirement: Recently-played polling

The system MUST poll recently-played periodically and at startup, resuming from a persisted cursor, and persist each play once.

#### Scenario: Resume
- GIVEN a stored cursor
- WHEN the app starts
- THEN only plays after the cursor are fetched

#### Scenario: Duplicate
- GIVEN a play already stored
- WHEN it is returned again
- THEN no second record is created

### Requirement: Heard in full

An album MUST be logged as heard in full only when every side of its set was played to completion, from its first track to runout with no forward jump, while the record stayed on the platter. Pausing and resuming at the same place MUST NOT disqualify a side. A side once played through MUST keep counting for that placement even if it is replayed partially. The order in which the sides are played MUST NOT matter. Partial listens and needle-lift skips MUST NOT qualify.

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

### Requirement: Gap tolerance

The 50-item cap MUST NOT cause errors; gaps are accepted and the cursor MUST still advance.

#### Scenario: Cap reached
- GIVEN 50 items returned
- WHEN polling completes
- THEN the cursor advances to the newest item

### Requirement: History paging

The history view MUST show its entries in pages and MUST NOT scroll (see "No scrolling" in the app-shell spec). The page size MUST be the number of entries that fully fit the history panel at the current scale, and the panel MUST offer previous and next keys, disabled at the first and last page. Each page change MUST be keyboard operable, and the current position MUST be shown as "Page N of M" and announced to screen readers when it changes. Long entry text MUST use the marquee or ellipsis rule. An empty history MUST show an empty state with no paging keys. (Previously: the list scrolled inside the panel.) (G3 round 2, 2026-12-12) The time column of an entry MUST be sized per group on a page: the "Heard in full" entries of a page reserve only the width of their own widest date, and the play entries reserve only the width of their own widest play time, so a heard-in-full title is not cut to make room for the longer play-time format.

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

### Requirement: Persistence and migrations

History MUST survive restarts. Schema changes MUST be additive, applied by embedded migrations.

#### Scenario: Restart
- GIVEN stored plays
- WHEN the app restarts
- THEN they are present
