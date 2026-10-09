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

### Requirement: Persistence and migrations

History MUST survive restarts. Schema changes MUST be additive, applied by embedded migrations.

#### Scenario: Restart
- GIVEN stored plays
- WHEN the app restarts
- THEN they are present
