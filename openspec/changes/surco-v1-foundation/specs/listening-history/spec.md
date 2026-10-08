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

An album MUST be logged as heard in full only when every track of a side set was played to completion in order. Partial listens and needle-lift skips MUST NOT qualify.

#### Scenario: Complete
- GIVEN all sides of an album played through
- WHEN the last runout occurs
- THEN the album is logged with a date

#### Scenario: Skipped
- GIVEN a needle lift skipped a track
- WHEN the album ends
- THEN it is not logged as heard in full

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
